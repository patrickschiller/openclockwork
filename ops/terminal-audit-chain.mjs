import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
} from 'node:fs';
import { isAbsolute } from 'node:path';

function secret(env, name) {
  const path = env[name + '_FILE'];
  if (!path) return env[name] || undefined;
  if (env[name] || !isAbsolute(path)) throw Error('Ambiguous audit source');
  const fd = openSync(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const info = fstatSync(fd);
    if (
      !info.isFile() ||
      info.size > 65536 ||
      (info.mode & 0o077) !== 0 ||
      info.nlink !== 1
    )
      throw Error('Protected audit file required');
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}
export function auditKeys(env = process.env) {
  const active = secret(env, 'TERMINAL_AUDIT_KEY');
  const ring = secret(env, 'TERMINAL_AUDIT_KEY_RING');
  const prior = secret(env, 'TERMINAL_AUDIT_PREVIOUS_KEYS');
  let keys = JSON.parse(prior ?? '{}');
  if (!keys || Array.isArray(keys) || typeof keys !== 'object')
    throw new Error('Invalid audit key map');
  if (ring) {
    const list = JSON.parse(ring);
    if (
      active ||
      env.TERMINAL_AUDIT_KEY_VERSION ||
      !Array.isArray(list) ||
      list.filter((k) => k.state === 'active').length !== 1
    )
      throw Error('Ambiguous audit ring');
    for (const entry of list) {
      if (
        !['active', 'previous', 'next', 'revoked'].includes(entry.state) ||
        typeof entry.id !== 'string'
      )
        throw Error('Invalid audit state');
      if (['next', 'revoked'].includes(entry.state)) continue;
      if (Object.hasOwn(keys, entry.id))
        throw Error('Duplicate audit key version');
      keys = { ...keys, [entry.id]: entry.value };
    }
  }
  if (active) {
    const version = env.TERMINAL_AUDIT_KEY_VERSION || '1';
    if (Object.hasOwn(keys, version))
      throw Error('Duplicate audit key version');
    keys = { ...keys, [version]: active };
  }
  for (const [version, key] of Object.entries(keys)) {
    if (
      !/^[A-Za-z0-9_.-]{1,40}$/.test(version) ||
      typeof key !== 'string' ||
      key.length < 32
    )
      throw new Error('Invalid audit key');
  }
  return keys;
}

export function canonicalEvent(row) {
  return JSON.stringify({
    format: 1,
    sequence: String(row.sequence),
    keyVersion: row.keyVersion,
    id: row.id,
    occurredAt: new Date(row.occurredAt).toISOString(),
    event: row.event,
    result: row.result,
    method: row.method ?? null,
    action: row.action ?? null,
    employeeId: row.employeeId ?? null,
    actorId: row.actorId ?? null,
    terminalId: row.terminalId ?? null,
    deviceId: row.deviceId ?? null,
    terminalName: row.terminalName ?? null,
    locationLabel: row.locationLabel ?? null,
    timeEntryId: row.timeEntryId ?? null,
  });
}

export function verifyAudit(snapshot, keys, anchor) {
  if (snapshot.format !== 1 || !Array.isArray(snapshot.events))
    throw new Error('Invalid audit snapshot');
  let previousHash = '0'.repeat(64);
  let sequence = 0n;
  for (const row of snapshot.events) {
    if (
      !/^[1-9][0-9]*$/.test(String(row.sequence)) ||
      BigInt(row.sequence) !== sequence + 1n
    )
      throw new Error('Audit sequence gap');
    if (
      row.previousHash !== previousHash ||
      row.canonicalPayload !== canonicalEvent(row)
    )
      throw new Error('Audit payload/link mismatch');
    const key = Object.hasOwn(keys, row.keyVersion)
      ? keys[row.keyVersion]
      : undefined;
    if (!key) throw new Error('Missing historical audit key');
    const expected = createHmac('sha256', key)
      .update(`${previousHash}\n${row.canonicalPayload}`)
      .digest();
    if (
      !/^[a-f0-9]{64}$/.test(row.hash) ||
      !timingSafeEqual(expected, Buffer.from(row.hash, 'hex'))
    )
      throw new Error('Audit HMAC mismatch');
    sequence += 1n;
    previousHash = row.hash;
  }
  const head = { sequence: sequence.toString(), hash: previousHash };
  if (JSON.stringify(snapshot.head) !== JSON.stringify(head))
    throw new Error('Audit head mismatch');
  if (anchor) {
    if (
      anchor.format !== 1 ||
      anchor.database !== snapshot.database ||
      !/^[0-9]+$/.test(anchor.head?.sequence ?? '')
    )
      throw new Error('Invalid audit anchor');
    const anchoredSequence = BigInt(anchor.head.sequence);
    const anchoredEvent = snapshot.events.find(
      (event) => String(event.sequence) === anchor.head.sequence,
    );
    const anchoredHash =
      anchoredSequence === 0n ? '0'.repeat(64) : anchoredEvent?.hash;
    if (anchoredSequence > sequence || anchoredHash !== anchor.head.hash)
      throw new Error('Audit differs from external anchor');
  }
  return head;
}

export function snapshotDigest(content) {
  return createHash('sha256').update(content).digest('hex');
}
