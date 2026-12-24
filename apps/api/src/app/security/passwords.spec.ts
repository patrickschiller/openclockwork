import * as bcrypt from 'bcrypt';
import {
  passwordAllowed,
  HashQueueFull,
  hashPassword,
  verifyPassword,
  canUpgrade,
} from './passwords';

describe('web password formats and policies', () => {
  it('uses independent salts and verifies the whole password', async () => {
    const password = '🌍'.repeat(128);
    const a = await hashPassword(password),
      b = await hashPassword(password);
    expect(a).not.toEqual(b);
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(password, a)).toBe(true);
    expect(await verifyPassword(password + 'x', a)).toBe(false);
    expect(await verifyPassword(password, null)).toBe(false);
    expect(await verifyPassword(password, 'unrecognized')).toBe(false);
  });
  it('bounds queued work, refuses excess requests and recovers after draining', async () => {
    const value = 'fixture value without a shared credential';
    const encoded = await hashPassword(value);
    const results = await Promise.allSettled(
      Array.from({ length: 72 }, () => verifyPassword(value, encoded)),
    );
    expect(
      results.filter((x) => x.status === 'fulfilled' && x.value),
    ).toHaveLength(68);
    expect(
      results.filter(
        (x) => x.status === 'rejected' && x.reason instanceof HashQueueFull,
      ),
    ).toHaveLength(4);
    expect(await verifyPassword(value, encoded)).toBe(true);
  }, 30000);
  it.each([71, 72, 73])(
    'uses bytes not characters for the legacy boundary: %i',
    async (bytes) => {
      const pw = '🗝'.repeat(17) + 'a'.repeat(bytes - 68);
      const legacy = await bcrypt.hash(pw, 4);
      expect(await verifyPassword(pw, legacy)).toBe(true);
      expect(canUpgrade(pw, legacy)).toBe(bytes === 71);
    },
  );
  it.each(['self', 'hr', 'bootstrap'] as const)(
    'uses Unicode scalar count in strong %s policy',
    (use) => {
      for (const n of [14, 15, 128, 129])
        expect(passwordAllowed('😃'.repeat(n), true, use)).toBe(
          n === 15 || n === 128,
        );
      expect(passwordAllowed('a'.repeat(15) + '\ud800', true, use)).toBe(false);
      const [min, max] =
        use === 'self' ? [12, 72] : use === 'hr' ? [8, 120] : [16, 128];
      for (const n of [min - 1, min, max, max + 1])
        expect(passwordAllowed('x'.repeat(n), false, use)).toBe(
          n === min || n === max,
        );
    },
  );
});
