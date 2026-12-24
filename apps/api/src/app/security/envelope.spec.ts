import { randomBytes, randomUUID } from 'node:crypto';
import { KeyRegistry } from './keys';
import { openAttachment, originalLimit, rewrap, seal } from './envelope';
const random = () => randomBytes(32).toString('base64url');
const first = random(),
  second = random();
const old = new KeyRegistry({ JWT_SECRET: random(), ATTACHMENT_KEK: first });
const rotated = new KeyRegistry({
  JWT_SECRET: random(),
  ATTACHMENT_KEK_RING: JSON.stringify([
    { id: '1', value: first, state: 'previous' },
    { id: '2', value: second, state: 'active' },
  ]),
});
const installation = randomUUID();
const row = {
  id: randomUUID(),
  requestId: randomUUID(),
  uploadedById: randomUUID(),
  mimeType: 'application/pdf',
  fileName: 'Test – Ü.pdf',
  sizeBytes: 4096,
};
const bytes = randomBytes(row.sizeBytes);
describe('versioned attachment envelope', () => {
  it('uses independent nonces and DEKs and rewraps without rewriting the payload', () => {
    const a = seal(old, installation, row, bytes),
      b = seal(old, installation, row, bytes);
    expect(a.data.length).toBe(bytes.length + 28);
    expect(a.data.includes(bytes)).toBe(false);
    expect(a.data.subarray(0, 12).equals(b.data.subarray(0, 12))).toBe(false);
    expect(a.metadata.wrappedKey).not.toEqual(b.metadata.wrappedKey);
    const original = { ...row, ...a.metadata };
    const updated = { ...row, ...rewrap(rotated, original) };
    expect(updated.kekVersion).toBe('2');
    expect(updated.wrappedKey).not.toEqual(original.wrappedKey);
    expect(
      openAttachment(rotated, installation, updated, a.data).equals(bytes),
    ).toBe(true);
    expect(
      openAttachment(old, installation, original, a.data).equals(bytes),
    ).toBe(true);
    expect(() => openAttachment(old, installation, updated, a.data)).toThrow();
  });
  it('requires an authenticated complete payload, original context and the exact KEK', () => {
    const a = seal(old, installation, row, bytes);
    const original = { ...row, ...a.metadata };
    for (const patch of [
      { requestId: randomUUID() },
      { uploadedById: randomUUID() },
      { id: randomUUID() },
      { storageFormat: 'unknown' },
      { storageFormat: 'plain-v1' },
      { mimeType: 'text/plain' },
      { fileName: 'b.pdf' },
      { sizeBytes: 0 },
      { kekVersion: '2' },
      { wrappedKey: randomBytes(40) },
    ])
      expect(() =>
        openAttachment(
          rotated,
          installation,
          { ...original, ...patch },
          a.data,
        ),
      ).toThrow();
    expect(() =>
      openAttachment(rotated, randomUUID(), original, a.data),
    ).toThrow();
    for (const i of [0, 11, 12, a.data.length - 17, a.data.length - 1]) {
      const modified = Buffer.from(a.data);
      modified[i] ^= 1;
      expect(() =>
        openAttachment(rotated, installation, original, modified),
      ).toThrow();
    }
    expect(() =>
      openAttachment(rotated, installation, original, a.data.subarray(1)),
    ).toThrow();
  });
  it('allows only declared plain objects, including the original 10 MiB limit', () => {
    const meta = {
      ...row,
      wrappedKey: null,
      kekVersion: null,
      storageFormat: 'plain-v1',
    };
    expect(openAttachment(old, installation, meta, bytes)).toBe(bytes);
    expect(() =>
      seal(new KeyRegistry({ JWT_SECRET: random() }), installation, row, bytes),
    ).toThrow();
    const full = Buffer.alloc(originalLimit);
    const a = seal(old, installation, { ...row, sizeBytes: full.length }, full);
    expect(
      openAttachment(
        old,
        installation,
        { ...row, ...a.metadata, sizeBytes: full.length },
        a.data,
      ).equals(full),
    ).toBe(true);
    expect(() =>
      seal(
        old,
        installation,
        { ...row, sizeBytes: originalLimit + 1 },
        Buffer.alloc(originalLimit + 1),
      ),
    ).toThrow();
  });
});
