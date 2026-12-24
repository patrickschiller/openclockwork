// Optional, offline only. Never imported by the API or terminal booking path.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  auditKeys,
  snapshotDigest,
  verifyAudit,
} from './terminal-audit-chain.mjs';

const algorithm = 'ML-DSA-65';
const id = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sequence = /^(0|[1-9]\d*)$/;
const sha384 = (bytes) => createHash('sha384').update(bytes).digest('hex');
const canonical = (data) => Buffer.from(JSON.stringify(data) + '\n');
const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
const sameHead = (a, b) => a?.sequence === b?.sequence && a?.hash === b?.hash;
async function input(path, limit = 256 * 1024 * 1024, privateFile = false) {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    check(
      stat.isFile() && stat.size > 0 && stat.size <= limit,
      'Archive file invalid',
    );
    if (privateFile)
      check(
        !(stat.mode & 0o077 || stat.nlink !== 1),
        'Private file permissions invalid',
      );
    const bytes = await file.readFile();
    check(bytes.length === stat.size, 'File changed');
    return bytes;
  } finally {
    await file.close();
  }
}
function provider(env, args) {
  // Never pass HMAC, database or API credentials to the OpenSSL process.
  const result = spawnSync(env.OCW_OPENSSL || 'openssl', args, {
    timeout: 15000,
    maxBuffer: 16384,
    env: {
      PATH: env.PATH,
      ...(env.OPENSSL_CONF ? { OPENSSL_CONF: env.OPENSSL_CONF } : {}),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  check(result.status === 0, 'OpenSSL operation unavailable or failed');
  return result.stdout;
}
export function archiveProvider(env = process.env) {
  const version = provider(env, ['version'])
    .toString()
    .match(/^OpenSSL (\d+)\.(\d+)\./);
  check(
    version &&
      (Number(version[1]) > 3 ||
        (Number(version[1]) === 3 && Number(version[2]) >= 5)),
    'OpenSSL >=3.5 required',
  );
  check(
    /\bML-DSA-65\b/i.test(
      provider(env, ['list', '-signature-algorithms']).toString(),
    ),
    'ML-DSA-65 unavailable',
  );
  return { algorithm, available: true };
}
function date(value) {
  check(
    typeof value === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value) &&
      Number.isFinite(Date.parse(value)),
    'Invalid validity interval',
  );
  return Date.parse(value);
}
async function trusted(env, directory, database, keyId) {
  const path = env.OCW_ARCHIVE_TRUST;
  check(
    isAbsolute(path) && !resolve(path).startsWith(resolve(directory) + sep),
    'Use separate trusted configuration',
  );
  const trust = JSON.parse(await input(path, 1024 * 1024));
  check(
    trust.format === 1 &&
      uuid.test(trust.installation) &&
      trust.installation === env.OCW_EXPECTED_INSTALLATION &&
      trust.database === database &&
      Array.isArray(trust.keys) &&
      typeof trust.minimumSequence === 'string' &&
      sequence.test(trust.minimumSequence),
    'Installation or database mismatch',
  );
  const found = trust.keys.filter((k) => k.id === keyId);
  check(id.test(keyId) && found.length === 1, 'Unknown or ambiguous key');
  const key = found[0];
  check(
    ['active', 'retired'].includes(key.state) &&
      date(key.notBefore) < date(key.notAfter),
    'Untrusted or revoked key',
  );
  check(
    isAbsolute(key.publicKey) &&
      !resolve(key.publicKey).startsWith(resolve(directory) + sep),
    'Independent public key required',
  );
  const bytes = await input(key.publicKey, 16384);
  check(
    sha384(bytes) === key.sha384 &&
      bytes.toString().startsWith('-----BEGIN PUBLIC KEY-----'),
    'Wrong public key',
  );
  return { trust, key, bytes };
}
function build(snapshot, anchor, raw, anchorRaw, trust, keyId, signedAt) {
  const head = snapshot.head;
  check(
    snapshot.format === 1 &&
      anchor.format === 1 &&
      anchor.database === snapshot.database &&
      Array.isArray(snapshot.events) &&
      typeof head?.sequence === 'string' &&
      sequence.test(head.sequence) &&
      BigInt(head.sequence) >= BigInt(trust.minimumSequence) &&
      String(snapshot.events.length) === head.sequence &&
      /^[a-f0-9]{64}$/.test(head.hash) &&
      (snapshot.events.at(-1)?.hash ?? '0'.repeat(64)) === head.hash &&
      sameHead(anchor.head, head) &&
      anchor.snapshotSha256 === snapshotDigest(raw),
    'Exact anchored snapshot required',
  );
  return canonical({
    format: 'ocw-terminal-archive-v1',
    purpose: 'terminal-audit-exact-snapshot',
    installation: trust.installation,
    database: trust.database,
    algorithm,
    keyId,
    signedAt,
    sequence: head.sequence,
    head: head.hash,
    snapshotFormat: 1,
    anchorFormat: 1,
    snapshotSha384: sha384(raw),
    anchorSha384: sha384(anchorRaw),
  });
}
async function signed(env, command, dir, publicBytes, manifest, signature) {
  archiveProvider(env);
  const work = await mkdtemp(join(tmpdir(), 'ocw-archive-'));
  const temp = async (name, bytes) => {
    const dest = join(work, name);
    await writeFile(dest, bytes, { flag: 'wx', mode: 0o600 });
    return dest;
  };
  try {
    // One-shot ML-DSA requires a regular input. The private key never goes
    // into the working directory or the evidence bundle.
    const msg = await temp('manifest', manifest);
    const pub = await temp('verification.pem', publicBytes);
    const detail = provider(env, [
      'pkey',
      '-pubin',
      '-in',
      pub,
      '-noout',
      '-text_pub',
    ]).toString();
    check(/^ML-DSA-65 Public-Key:/im.test(detail), 'Unexpected key algorithm');
    if (command === 'sign') {
      const path = env.OCW_ARCHIVE_PRIVATE_KEY;
      check(
        isAbsolute(path) && !resolve(path).startsWith(resolve(dir) + sep),
        'Independent signer required',
      );
      const info = await lstat(path);
      check(
        info.isFile() && info.nlink === 1 && (info.mode & 0o077) === 0,
        'Private key must be protected',
      );
      const pass = env.OCW_ARCHIVE_PASSPHRASE_FILE;
      if (pass) {
        check(isAbsolute(pass), 'Absolute protected passphrase path required');
        const meta = await lstat(pass);
        check(
          meta.isFile() && meta.nlink === 1 && (meta.mode & 0o077) === 0,
          'Private passphrase file required',
        );
      }
      signature = provider(env, [
        'pkeyutl',
        '-sign',
        '-rawin',
        '-in',
        msg,
        '-inkey',
        path,
        ...(pass ? ['-passin', 'file:' + pass] : []),
      ]);
    }
    check(signature.length === 3309, 'Wrong signature length');
    const sig = await temp('signature', signature);
    provider(env, [
      'pkeyutl',
      '-verify',
      '-pubin',
      '-rawin',
      '-in',
      msg,
      '-inkey',
      pub,
      '-sigfile',
      sig,
    ]);
    return signature;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export async function archiveCommand(env, args) {
  const [command, file, anchorPath, out, keyId, ...extra] = args;
  if (command === 'provider' && args.length === 1) return archiveProvider(env);
  check(
    ['legacy', 'sign', 'verify', 'audit'].includes(command) &&
      file &&
      anchorPath &&
      !extra.length &&
      (command === 'legacy'
        ? args.length === 3
        : out &&
          (command === 'sign'
            ? args.length === 5 && !!keyId
            : args.length === 4)),
    'Invalid archive arguments',
  );
  const raw = await input(file),
    anchorRaw = await input(anchorPath, 65536);
  const snapshot = JSON.parse(raw),
    anchor = JSON.parse(anchorRaw);
  const hmac = command !== 'verify';
  if (hmac) verifyAudit(snapshot, auditKeys(env), anchor);
  if (command === 'legacy')
    return {
      chain: 'verified',
      anchor: sameHead(snapshot.head, anchor.head)
        ? anchor.snapshotSha256 === snapshotDigest(raw)
          ? 'exact'
          : 'head-only'
        : 'prefix',
      signature: 'absent',
      requiredProfile: false,
    };
  const path = join(out, 'manifest.json'),
    detached = join(out, 'signature.bin');
  const existing = command !== 'sign' ? await input(path, 8192) : undefined;
  const parsed = existing
    ? JSON.parse(existing)
    : { keyId, signedAt: new Date().toISOString() };
  const { trust, key, bytes } = await trusted(
    env,
    out,
    snapshot.database,
    parsed.keyId,
  );
  const manifest = build(
    snapshot,
    anchor,
    raw,
    anchorRaw,
    trust,
    parsed.keyId,
    parsed.signedAt,
  );
  check(!existing || manifest.equals(existing), 'Manifest byte mismatch');
  const timestamp = date(parsed.signedAt);
  const now = Date.now();
  check(
    timestamp >= date(key.notBefore) &&
      timestamp < date(key.notAfter) &&
      timestamp <= now,
    'Outside signer validity',
  );
  // A self-reported time is not a trusted timestamp. A retired or expired key
  // needs an independently retained exact evidence digest, not a backdated claim.
  const signature = existing ? await input(detached, 3309) : undefined;
  const historical = key.state === 'retired' || now >= date(key.notAfter);
  if (historical)
    check(
      signature &&
        Array.isArray(key.retained) &&
        key.retained.some(
          (entry) =>
            entry.manifest === sha384(manifest) &&
            entry.signature === sha384(signature),
        ),
      'Historical evidence requires independent retention',
    );
  const proof = await signed(env, command, out, bytes, manifest, signature);
  if (command === 'sign') {
    await mkdir(out, { mode: 0o700 });
    await writeFile(path, manifest, { flag: 'wx', mode: 0o600 });
    await writeFile(detached, proof, { flag: 'wx', mode: 0o600 });
  }
  return {
    algorithm,
    keyId: parsed.keyId,
    sequence: snapshot.head.sequence,
    anchor: 'exact',
    chain: hmac ? 'verified' : 'not-checked',
    signature: historical ? 'verified-historical' : 'verified',
    requiredProfile: hmac,
    timestamp: 'signer-asserted',
    retention: { manifest: sha384(manifest), signature: sha384(proof) },
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  archiveCommand(process.env, process.argv.slice(2))
    .then((r) => console.log(JSON.stringify(r)))
    .catch(() => {
      console.error(
        'Archive not accepted: check exact signed evidence, independent trust, historical keys and ML-DSA-65 provider.',
      );
      process.exitCode = 1;
    });
}
