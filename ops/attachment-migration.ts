import type {
  PrismaClient,
  RequestAttachment,
  AttachmentTransition,
  SecurityPolicy,
} from '@prisma/client';
import { Client } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, statfs, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { KeyRegistry } from '../apps/api/src/app/security/keys';
import {
  configuredProfile,
  validateProfile,
} from '../apps/api/src/app/security/profile';
import {
  encryptedFormat,
  originalLimit,
  overhead,
  openAttachment,
  seal,
  rewrap,
} from '../apps/api/src/app/security/envelope';
import { inspectFiles } from './security-core';

type Action = 'inspect' | 'migrate' | 'rewrap' | 'reencrypt' | 'reconcile';
type StopPoint = 'afterWrite' | 'afterSwitch' | 'beforeSwitch' | 'afterRemove';
type Hooks = {
  pause?: (step: StopPoint, attachment: RequestAttachment) => Promise<void>;
};
const reserve = 16 * 1024 * 1024;
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const name =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([0-9a-f-]{36})(?:\.(?:png|jpe?g|gif|webp|heic|txt|docx|odt|pdf)|-([0-9a-f]{64})(?:-([0-9a-f]{64}))?\.ocw)?$/i;
function stop(): never {
  throw Error(
    'Storage, integrity or concurrent change prevents this operation',
  );
}
function ifMissing(error: NodeJS.ErrnoException) {
  if (error.code !== 'ENOENT') throw error;
  return null;
}

async function objectPath(root: string, key: string) {
  const path = resolve(root, key);
  const match = key.match(name);
  if (
    !match ||
    dirname(dirname(path)) !== root ||
    !(await lstat(dirname(path))).isDirectory()
  )
    stop();
  return path;
}
async function load(root: string, key: string) {
  const path = await objectPath(root, key);
  const handle = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      stat.size > originalLimit + overhead ||
      stat.nlink !== 1
    )
      stop();
    const data = await handle.readFile();
    if (data.length !== stat.size) stop();
    return data;
  } finally {
    await handle.close();
  }
}
async function syncParent(path: string) {
  const dir = await open(dirname(path), 'r');
  try {
    await dir.sync();
  } finally {
    await dir.close();
  }
}
async function writeNew(root: string, key: string, bytes: Buffer) {
  const path = await objectPath(root, key);
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(bytes);
    await file.sync();
  } finally {
    await file.close();
  }
  await syncParent(path);
}
function unchanged(a: RequestAttachment) {
  return {
    id: a.id,
    requestId: a.requestId,
    storageKey: a.storageKey,
    storageFormat: a.storageFormat,
    sizeBytes: a.sizeBytes,
    mimeType: a.mimeType,
    fileName: a.fileName,
    uploadedById: a.uploadedById,
    kekVersion: a.kekVersion,
    wrappedKey: a.wrappedKey,
  };
}
function wanted(
  action: Action,
  row: RequestAttachment,
  keys: KeyRegistry,
  only?: string,
) {
  if (action === 'reencrypt')
    return row.id === only && row.storageFormat === encryptedFormat;
  if (action === 'migrate') return row.storageFormat === 'plain-v1';
  return (
    action === 'rewrap' &&
    row.storageFormat === encryptedFormat &&
    row.kekVersion !== keys.require('files').id
  );
}
async function inventory(
  db: PrismaClient,
  root: string,
  keys: KeyRegistry,
  policy: SecurityPolicy,
) {
  if (!(await lstat(root)).isDirectory()) stop();
  const rows = await db.requestAttachment.findMany({ orderBy: { id: 'asc' } });
  const journal = await db.attachmentTransition.findMany({
    orderBy: { createdAt: 'asc' },
  });
  const stats = await inspectFiles(root, rows, keys);
  const live = new Set(rows.map((r) => r.storageKey));
  const pending = new Set(
    journal.map((j) => (j.switched ? j.oldStorageKey : j.newStorageKey)),
  );
  const required = [
    ...new Set(
      rows.flatMap((r) =>
        r.kekVersion && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,39}$/.test(r.kekVersion)
          ? [r.kekVersion]
          : [],
      ),
    ),
  ].sort();
  const target = keys.active('files')?.id;
  let unreferenced = 0,
    unexpected = 0,
    invalid = 0;
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[a-f0-9-]{36}$/i.test(entry.name)) {
      unexpected++;
      continue;
    }
    for (const child of await readdir(resolve(root, entry.name), {
      withFileTypes: true,
    })) {
      const key = entry.name + '/' + child.name;
      if (!child.isFile() || !name.test(key)) unexpected++;
      else if (!live.has(key) && !pending.has(key)) unreferenced++;
    }
  }
  for (const row of rows) {
    try {
      if (row.storageKey.split('/')[0].toLowerCase() !== row.requestId) stop();
      const bytes = await load(root, row.storageKey);
      openAttachment(keys, policy.installationId, row, bytes).fill(0);
    } catch {
      invalid++;
    }
  }
  const rewrap = rows.filter(
    (r) => r.kekVersion && r.kekVersion !== target,
  ).length;
  return {
    rows,
    journal,
    report: {
      ...stats,
      invalid,
      unreferenced,
      unexpected,
      required,
      target,
      rewrap,
      pendingNew: journal.filter((j) => !j.switched).length,
      pendingOld: journal.filter((j) => j.switched).length,
      complete:
        policy.encryptFiles &&
        !!target &&
        !invalid &&
        !journal.length &&
        !stats.plain &&
        !unreferenced &&
        !unexpected &&
        !rewrap,
    },
  };
}

async function clean(
  db: PrismaClient,
  root: string,
  keys: KeyRegistry,
  policy: SecurityPolicy,
  j: AttachmentTransition,
  hooks: Hooks,
) {
  const a = await db.requestAttachment.findUnique({
    where: { id: j.attachmentId },
  });
  const key = j.switched ? j.oldStorageKey : j.newStorageKey;
  const digest = j.newStorageKey.match(name)?.[3];
  if (
    !digest ||
    j.oldStorageKey.split('/')[0] !== j.newStorageKey.split('/')[0]
  )
    stop();
  if (await db.requestAttachment.count({ where: { storageKey: key } })) stop();
  const path = await objectPath(root, key);
  const existing = await lstat(path).catch(ifMissing);
  if (existing) {
    const remove = await load(root, key);
    if (j.switched) {
      if (
        !a ||
        a.storageKey !== j.newStorageKey ||
        a.storageFormat !== encryptedFormat
      )
        stop();
      const target = await load(root, a.storageKey);
      if (hash(target) !== digest) stop();
      const plain = openAttachment(keys, policy.installationId, a, target);
      // For a full DEK replacement the previous bytes are already encrypted.
      // Keep a digest of those exact ciphertext bytes only (never of plaintext).
      const oldDigest = j.newStorageKey.match(name)?.[4];
      if (oldDigest ? hash(remove) !== oldDigest : !plain.equals(remove))
        stop();
    } else if (hash(remove) !== digest) stop();
    const current = await lstat(path);
    if (
      current.ino !== existing.ino ||
      current.dev !== existing.dev ||
      current.nlink !== 1 ||
      !current.isFile()
    )
      stop();
    await unlink(path);
    await syncParent(path);
  }
  if (a) await hooks.pause?.('afterRemove', a);
  await db.attachmentTransition.delete({ where: { id: j.id } });
}

async function transition(
  db: PrismaClient,
  root: string,
  keys: KeyRegistry,
  policy: SecurityPolicy,
  row: RequestAttachment,
  action: Action,
  space: number,
  hooks: Hooks,
) {
  const disk = await statfs(root);
  if (disk.bsize * disk.bavail < space + row.sizeBytes + overhead) stop();
  const before = await load(root, row.storageKey);
  const plain = openAttachment(keys, policy.installationId, row, before);
  if (action === 'rewrap') {
    const metadata = rewrap(keys, row);
    if (
      !plain.equals(
        openAttachment(
          keys,
          policy.installationId,
          { ...row, ...metadata },
          before,
        ),
      )
    )
      stop();
    const changed = await db.requestAttachment.updateMany({
      where: unchanged(row),
      data: metadata,
    });
    if (changed.count !== 1) stop();
    return;
  }
  const { metadata, data } = seal(keys, policy.installationId, row, plain);
  const newStorageKey =
    row.requestId +
    '/' +
    randomUUID() +
    '-' +
    hash(data) +
    (action === 'reencrypt' ? '-' + hash(before) : '') +
    '.ocw';
  const j = await db.attachmentTransition.create({
    data: {
      attachmentId: row.id,
      oldStorageKey: row.storageKey,
      newStorageKey,
    },
  });
  await writeNew(root, newStorageKey, data);
  await hooks.pause?.('afterWrite', row);
  const actual = await load(root, newStorageKey);
  if (
    !data.equals(actual) ||
    !openAttachment(
      keys,
      policy.installationId,
      { ...row, ...metadata },
      actual,
    ).equals(plain)
  )
    stop();
  await hooks.pause?.('beforeSwitch', row);
  if (!(await load(root, row.storageKey)).equals(before)) stop();
  const switched = await db.$transaction(async (tx) => {
    const same = await tx.securityPolicy.count({
      where: { id: 1, revision: policy.revision, encryptFiles: true },
    });
    if (!same) stop();
    const changed = await tx.requestAttachment.updateMany({
      where: unchanged(row),
      data: { storageKey: newStorageKey, ...metadata },
    });
    if (changed.count !== 1) stop();
    return tx.attachmentTransition.update({
      where: { id: j.id, switched: false },
      data: { switched: true },
    });
  });
  await hooks.pause?.('afterSwitch', row);
  await clean(db, root, keys, policy, switched, hooks);
}

export async function attachments(
  db: PrismaClient,
  env: NodeJS.ProcessEnv,
  args: string[],
  hooks: Hooks = {},
) {
  const [action, ...flags] = args as [Action, ...string[]];
  const option = (prefix: string) =>
    flags.find((f) => f.startsWith(prefix))?.slice(prefix.length);
  const batch = Number(option('--batch='));
  const space = Number(option('--min-free-bytes=') ?? reserve);
  const only = option('--id=');
  if (
    !['inspect', 'migrate', 'rewrap', 'reencrypt', 'reconcile'].includes(
      action,
    ) ||
    flags.some(
      (f) =>
        !/^--(?:batch=\d+|min-free-bytes=\d+|writers-stopped|restore-tested|id=[a-f0-9-]{36})$/.test(
          f,
        ),
    ) ||
    new Set(flags.map((f) => f.split('=')[0])).size !== flags.length
  )
    stop();
  const root = resolve(env.ATTACHMENTS_DIR || 'data/attachments');
  const keys = new KeyRegistry(env);
  const policy = await db.securityPolicy.findUniqueOrThrow({
    where: { id: 1 },
  });
  if (action === 'inspect') {
    if (flags.length) stop();
    return (await inventory(db, root, keys, policy)).report;
  }
  validateProfile(policy, configuredProfile(env), keys);
  if (
    !policy.encryptFiles ||
    !flags.includes('--writers-stopped') ||
    !flags.includes('--restore-tested') ||
    !Number.isSafeInteger(batch) ||
    batch < 1 ||
    batch > 100 ||
    !Number.isSafeInteger(space) ||
    space < reserve ||
    !!only !== (action === 'reencrypt')
  )
    stop();
  const lock = new Client({ connectionString: env.DATABASE_URL });
  await lock.connect();
  try {
    if (
      !(await lock.query('SELECT pg_try_advisory_lock(7261500) AS ok')).rows[0]
        .ok
    )
      stop();
    const latest = await db.securityPolicy.findUniqueOrThrow({
      where: { id: 1 },
    });
    if (policy.revision !== latest.revision) stop();
    const inv = await inventory(db, root, keys, policy);
    if (
      inv.report.invalid ||
      inv.report.unknown ||
      inv.report.missing ||
      inv.report.unreadable
    )
      stop();
    let remaining = batch;
    for (const j of inv.journal.slice(0, remaining)) {
      await clean(db, root, keys, policy, j, hooks);
      remaining--;
    }
    for (const row of inv.rows
      .filter((r) => wanted(action, r, keys, only))
      .slice(0, remaining)) {
      await transition(db, root, keys, policy, row, action, space, hooks);
      remaining--;
    }
    return {
      processed: batch - remaining,
      ...(await inventory(db, root, keys, policy)).report,
    };
  } finally {
    await lock.end();
  }
}
