import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { RequestAttachment } from '@prisma/client';
import { decodeKek, type KeyRegistry, type KeyVersion } from './keys';

export const encryptedFormat = 'aes256gcm-kw-v1';
export const originalLimit = 10 * 1024 * 1024;
export const overhead = 12 + 16;
const wrapIv = Buffer.alloc(8, 0xa6); // RFC 3394 default initial value
type Identity = Pick<
  RequestAttachment,
  'id' | 'requestId' | 'sizeBytes' | 'mimeType' | 'fileName' | 'uploadedById'
>;
type Envelope = Identity &
  Pick<RequestAttachment, 'storageFormat' | 'wrappedKey' | 'kekVersion'>;
function fail(): never {
  throw new Error('Attachment version or integrity check failed');
}
function context(installation: string, row: Identity) {
  if (
    !installation ||
    !row.id ||
    !row.requestId ||
    !row.uploadedById ||
    !Number.isSafeInteger(row.sizeBytes) ||
    row.sizeBytes < 0 ||
    row.sizeBytes > originalLimit
  )
    fail();
  // Fixed schema; UUIDs come from PostgreSQL, never a request's path spelling.
  // Rotation changes the KEK reference and wrapped DEK only.
  return Buffer.from(
    JSON.stringify([
      'OpenClockwork/attachment',
      encryptedFormat,
      installation,
      row.requestId,
      row.id,
      row.uploadedById,
      row.sizeBytes,
      row.mimeType,
      row.fileName,
    ]),
    'utf8',
  );
}
function wrap(key: KeyVersion, dataKey: Buffer) {
  if (key.state !== 'active' || dataKey.length !== 32) fail();
  const kek = decodeKek(key.value);
  try {
    const cipher = createCipheriv('id-aes256-wrap', kek, wrapIv);
    const wrappedKey = Uint8Array.from(
      Buffer.concat([cipher.update(dataKey), cipher.final()]),
    );
    if (wrappedKey.length !== 40) fail();
    return { storageFormat: encryptedFormat, kekVersion: key.id, wrappedKey };
  } finally {
    kek.fill(0);
  }
}
function unwrap(keys: KeyRegistry, row: Envelope) {
  const key = row.kekVersion && keys.find('files', row.kekVersion);
  if (
    !key ||
    row.storageFormat !== encryptedFormat ||
    row.wrappedKey?.length !== 40
  )
    fail();
  const kek = decodeKek(key.value);
  try {
    const cipher = createDecipheriv('id-aes256-wrap', kek, wrapIv);
    const dataKey = Buffer.concat([
      cipher.update(row.wrappedKey),
      cipher.final(),
    ]);
    if (dataKey.length !== 32) fail();
    return dataKey;
  } finally {
    kek.fill(0);
  }
}
export function rewrap(keys: KeyRegistry, row: Envelope) {
  const dataKey = unwrap(keys, row);
  try {
    return wrap(keys.require('files'), dataKey);
  } finally {
    dataKey.fill(0);
  }
}

export function seal(
  keys: KeyRegistry,
  installation: string,
  row: Identity,
  bytes: Buffer,
) {
  const aad = context(installation, row);
  if (bytes.length !== row.sizeBytes) fail();
  const dataKey = randomBytes(32);
  try {
    const metadata = wrap(keys.require('files'), dataKey);
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', dataKey, nonce, {
      authTagLength: 16,
    });
    cipher.setAAD(aad);
    const data = Buffer.concat([
      nonce,
      cipher.update(bytes),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    return { data, metadata };
  } finally {
    dataKey.fill(0);
  }
}

export function openAttachment(
  keys: KeyRegistry,
  installation: string,
  row: Envelope,
  data: Buffer,
) {
  const aad = context(installation, row);
  if (row.storageFormat === 'plain-v1') {
    if (
      row.wrappedKey !== null ||
      row.kekVersion !== null ||
      data.length !== row.sizeBytes
    )
      fail();
    return data;
  }
  if (
    row.storageFormat !== encryptedFormat ||
    data.length !== row.sizeBytes + overhead
  )
    fail();
  const dataKey = unwrap(keys, row);
  let pending: Buffer | undefined;
  try {
    const cipher = createDecipheriv(
      'aes-256-gcm',
      dataKey,
      data.subarray(0, 12),
      { authTagLength: 16 },
    );
    cipher.setAAD(aad);
    cipher.setAuthTag(data.subarray(-16));
    pending = cipher.update(data.subarray(12, -16));
    // No readable stream or headers until the ENTIRE tag was verified.
    const end = cipher.final();
    if (end.length !== 0 || pending.length !== row.sizeBytes) fail();
    return pending;
  } catch {
    pending?.fill(0);
    return fail();
  } finally {
    dataKey.fill(0);
  }
}
