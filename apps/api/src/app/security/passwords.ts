import * as argon2 from 'argon2';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';

const parameters = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;
const pending: Array<() => void> = [];
let workers = 0;
export class HashQueueFull extends Error {}
async function bounded<T>(fn: () => Promise<T>) {
  if (workers >= 4) {
    if (pending.length >= 64)
      throw new HashQueueFull('Password processing busy');
    await new Promise<void>((resolve) => pending.push(resolve));
  } else workers++;
  try {
    return await fn();
  } finally {
    const next = pending.shift();
    if (next) next();
    else workers--;
  }
}
export function passwordAllowed(
  input: string,
  strong: boolean,
  use: 'self' | 'hr' | 'bootstrap',
) {
  const points = [...input].length;
  if (/[\ud800-\udfff]/u.test(input)) return false;
  if (strong) return points >= 15 && points <= 128;
  if (use === 'bootstrap') return points >= 16 && points <= 128;
  return use === 'hr'
    ? points >= 8 && points <= 120
    : points >= 12 && points <= 72;
}
export function hashPassword(value: string) {
  return bounded(() =>
    argon2.hash(value, { ...parameters, salt: randomBytes(16) }),
  );
}
let dummy: Promise<string> | undefined;
export function isBcrypt(hash: string) {
  return /^\$2[ab]\$\d\d\$/.test(hash);
}
export function canUpgrade(value: string, hash: string) {
  return (
    isBcrypt(hash) &&
    Buffer.byteLength(value, 'utf8') < 72 &&
    !value.includes('\0') &&
    !/[\ud800-\udfff]/u.test(value)
  );
}
export async function verifyPassword(value: string, hash?: string | null) {
  // Unknown accounts still incur an Argon2id verification. Never promote a
  // bcrypt suffix or treat one algorithm's encoded hash as another's input.
  if (!hash)
    dummy ??= hashPassword(randomBytes(32).toString('base64url')).catch((e) => {
      dummy = undefined;
      throw e;
    });
  const target = hash || (await dummy);
  if (!target) return false;
  return bounded(async () => {
    try {
      const match = isBcrypt(target)
        ? await bcrypt.compare(value, target)
        : target.startsWith('$argon2id$') &&
          (await argon2.verify(target, value));
      return !!hash && match;
    } catch {
      return false;
    }
  });
}
