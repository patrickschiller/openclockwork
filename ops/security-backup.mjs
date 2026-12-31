// Maintenance-only. No application container, integration or scheduler is
// started here. No pg_dump file, resolved Compose or secrets archive on disk.
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { constants } from 'node:fs';
import { lstat, open, readdir, readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { auditKeys, verifyAudit } from './terminal-audit-chain.mjs';
import safety from './db-target-safety.cjs';

const require = createRequire(import.meta.url);
const { KeyRegistry } = require('../apps/api/src/app/security/keys.ts');
const {
  openAttachment,
  originalLimit,
  overhead,
} = require('../apps/api/src/app/security/envelope.ts');
const release = '0.20.0';
const sha = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const label = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/;
const digest = /^sha256:[a-f0-9]{64}$/;
function check(value, why = 'prerequisites') {
  if (!value) throw Error('Backup/restore refused: ' + why);
}
function same(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}
function child(command, args, env, cwd) {
  const proc = spawn(command, args, {
    env,
    cwd,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  proc.stdin.on('error', () => {
    /* pipeline / exit code decides success */
  });
  const result = new Promise((ok, fail) => {
    proc.once('error', fail);
    proc.once('close', (code) =>
      code === 0 ? ok() : fail(Error('Producer or verification failed')),
    );
  });
  return { proc, result };
}
async function collect(proc, max = 4 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of proc.stdout) {
    size += chunk.length;
    if (size > max) {
      proc.kill();
      throw Error('Output limit reached');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
async function run(command, args, env, { input, cwd } = {}) {
  const { proc, result } = child(command, args, env, cwd);
  proc.stdin.end(input);
  const [out] = await Promise.all([collect(proc), result]);
  return out;
}
async function pipe(from, to) {
  const a = child(...from),
    b = child(...to);
  a.proc.stdin.end();
  const results = await Promise.allSettled([
    pipeline(a.proc.stdout, b.proc.stdin),
    a.result,
    b.result,
    collect(b.proc),
  ]);
  check(
    results.every((r) => r.status === 'fulfilled'),
    'pipeline',
  );
  return results[3].value;
}
function snapshotId(out) {
  const summary = JSON.parse(out.trim().split('\n').at(-1));
  check(
    summary.message_type === 'summary' && sha.test(summary.snapshot_id),
    'snapshot ID',
  );
  return summary.snapshot_id;
}
function postgres(env) {
  const url = new URL(env.DATABASE_URL);
  check(
    ['postgres:', 'postgresql:'].includes(url.protocol) &&
      url.hostname &&
      /^\/[a-z][a-z0-9_]*$/.test(url.pathname) &&
      !url.hash &&
      url.username &&
      url.password,
    'PostgreSQL connection',
  );
  const opt = url.searchParams;
  check(
    [...opt.keys()].every(
      (k) =>
        ['schema', 'sslmode', 'sslrootcert'].includes(k) &&
        opt.getAll(k).length === 1,
    ) && (opt.get('schema') ?? 'public') === 'public',
    'database options',
  );
  const ssl = opt.get('sslmode') ?? 'disable';
  check(
    ['disable', 'verify-full'].includes(ssl),
    'TLS must verify the database identity',
  );
  if (ssl === 'disable')
    check(
      ['localhost', '127.0.0.1', 'db', 'ocw-restore-db'].includes(url.hostname),
      'private database endpoint',
    );
  else check(isAbsolute(opt.get('sslrootcert') ?? ''), 'trusted CA file');
  return {
    PATH: env.PATH,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: url.pathname.slice(1),
    PGSSLMODE: ssl,
    ...(ssl === 'verify-full' ? { PGSSLROOTCERT: opt.get('sslrootcert') } : {}),
  };
}
async function dbClient(pg) {
  const ssl =
    pg.PGSSLMODE === 'disable'
      ? false
      : {
          rejectUnauthorized: true,
          ca: await readFile(pg.PGSSLROOTCERT, 'utf8'),
        };
  const client = new Client({
    host: pg.PGHOST,
    port: Number(pg.PGPORT),
    user: pg.PGUSER,
    password: pg.PGPASSWORD,
    database: pg.PGDATABASE,
    application_name: 'ocw-security-backup',
    ssl,
  });
  await client.connect();
  const res = await client.query(
    "SELECT current_database() AS name,current_schema() AS schema,current_setting('server_version_num') AS version",
  );
  const row = res.rows[0];
  if (
    row.name !== pg.PGDATABASE ||
    row.schema !== 'public' ||
    Math.floor(Number(row.version) / 10000) !== 16
  ) {
    await client.end();
    check(false, 'database identity/schema or major version');
  }
  return client;
}
async function regular(path, secret = false) {
  const s = await lstat(path);
  check(
    s.isFile() && s.nlink === 1 && (!secret || (s.mode & 0o077) === 0),
    'protected regular file',
  );
}
async function directory(path) {
  check(
    isAbsolute(path) &&
      resolve(path) !== sep &&
      (await lstat(path)).isDirectory(),
    'absolute directory',
  );
  return realpath(path);
}
function nested(a, b) {
  return a === b || a.startsWith(b + sep) || b.startsWith(a + sep);
}
async function settings(env, receipt) {
  check(
    isAbsolute(receipt) &&
      !env.RESTIC_PASSWORD &&
      !env.RESTIC_PASSWORD_COMMAND &&
      !env.RESTIC_REPOSITORY_FILE &&
      isAbsolute(env.RESTIC_PASSWORD_FILE ?? ''),
    'separate password file',
  );
  const repo = await directory(env.RESTIC_REPOSITORY);
  const root = await directory(env.ATTACHMENTS_DIR);
  const out = await directory(dirname(receipt));
  await regular(env.RESTIC_PASSWORD_FILE, true);
  check(
    (await lstat(env.RESTIC_PASSWORD_FILE)).size >= 32,
    'repository password',
  );
  const pwd = await realpath(env.RESTIC_PASSWORD_FILE);
  check(
    !nested(root, repo) &&
      ![root, repo].some((d) => nested(pwd, d) || nested(out, d)),
    'independent paths',
  );
  const restic = {
    PATH: env.PATH,
    RESTIC_REPOSITORY: repo,
    RESTIC_PASSWORD_FILE: pwd,
  };
  const pg = postgres(env);
  check(
    (await run('restic', ['version'], restic)).startsWith(
      'restic ' + release + ' ',
    ),
    'restic version',
  );
  for (const name of ['pg_dump', 'pg_restore'])
    check(
      /\b16\./.test(await run(name, ['--version'], pg)),
      'PostgreSQL 16 clients',
    );
  const images = {};
  for (const component of ['API', 'WEB', 'DB']) {
    const value = env['OCW_' + component + '_DIGEST'];
    check(digest.test(value), 'image digests');
    images[component] = value;
  }
  const {
    OCW_KEY_ESCROW_ID: escrow,
    OCW_PRIVATE_CONFIG_ID: config,
    OCW_SOURCE_VERSION: version,
  } = env;
  check(
    [escrow, config].every((v) => v && label.test(v)) &&
      /^2\.(9\.0|10\.[012]|11\.[01])$/.test(version),
    'vault references and version',
  );
  return { pg, root, restic, references: { escrow, config, version, images } };
}
// Bind the operator's supplied material even for 2.9 and unmanaged keys.
// Only this generation-specific commitment goes into the encrypted manifest;
// neither key material nor a verifier is ever added to the receipt or logs.
function escrowCheck(keys, generation) {
  return createHash('sha384')
    .update(keys.reconcile('ocw/backup/v1:' + generation, null))
    .digest('hex');
}
async function dbState(db, env, root, originalDatabase) {
  const role = (await db.query('SELECT current_user AS owner')).rows[0].owner;
  const runtime = env.OCW_RUNTIME_ROLE || role;
  check(label.test(role) && label.test(runtime), 'role names');
  const policy = (
    await db.query(
      'SELECT to_regclass(\'"SecurityPolicy"\') IS NOT NULL AS installed',
    )
  ).rows[0].installed
    ? (await db.query('SELECT * FROM "SecurityPolicy" WHERE id=1')).rows[0]
    : null;
  check(
    !!policy === ['2.10.0', '2.10.1', '2.10.2', '2.11.0', '2.11.1'].includes(env.OCW_SOURCE_VERSION),
    'schema version',
  );
  if (policy?.restrictedRole) check(role !== runtime, 'restricted role');
  if (role !== runtime) {
    const res = await db.query(
      "SELECT NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AND NOT pg_has_role(oid,current_user,'MEMBER') AND NOT has_schema_privilege(oid,current_schema(),'CREATE') AND NOT has_table_privilege(oid,'\"TerminalAuditEvent\"','UPDATE,DELETE,TRUNCATE') AND has_table_privilege(oid,'\"TerminalAuditEvent\"','INSERT') AS ok FROM pg_roles WHERE rolname=$1",
      [runtime],
    );
    check(res.rows[0]?.ok, 'runtime permissions');
  }
  const keys = new KeyRegistry(env);
  if (policy?.keyManifest)
    check(keys.manifest === policy.keyManifest, 'key generations');
  if (policy?.keyChecks || policy?.keyManifest)
    check(
      policy.keyChecks &&
        keys.reconcile(
          policy.installationId,
          policy.keyChecks,
          !policy.keyManifest,
        ) === policy.keyChecks,
      'approved key versions',
    );
  const pins = (
    await db.query(
      'SELECT DISTINCT "pepperVersion" AS id FROM "TerminalCredential" WHERE "revokedAt" IS NULL ORDER BY id',
    )
  ).rows;
  for (const p of pins) check(keys.find('pin', p.id), 'historical PIN pepper');
  const migrations = (
    await db.query(
      'SELECT migration_name,checksum,finished_at IS NOT NULL AS finished FROM "_prisma_migrations" WHERE rolled_back_at IS NULL ORDER BY migration_name',
    )
  ).rows;
  check(
    migrations.length && migrations.every((m) => m.finished),
    'migration history',
  );
  if (policy)
    check(
      !(await db.query('SELECT 1 FROM "AttachmentTransition" LIMIT 1'))
        .rowCount,
      'finish attachment journal',
    );
  const rows = (await db.query('SELECT * FROM "RequestAttachment" ORDER BY id'))
    .rows;
  const paths = new Set(rows.map((r) => r.storageKey));
  for (const entry of await readdir(root, { withFileTypes: true })) {
    check(
      entry.isDirectory() && uuid.test(entry.name.toLowerCase()),
      'attachment volume layout',
    );
    for (const file of await readdir(join(root, entry.name), {
      withFileTypes: true,
    })) {
      check(
        file.isFile() && paths.delete(entry.name + '/' + file.name),
        'unrelated or unreferenced object',
      );
    }
  }
  check(!paths.size, 'missing objects');
  const content = createHash('sha384');
  for (const row of rows) {
    if (!policy)
      Object.assign(row, {
        storageFormat: 'plain-v1',
        kekVersion: null,
        wrappedKey: null,
      });
    check(
      row.storageKey.split('/')[0].toLowerCase() === row.requestId,
      'attachment binding',
    );
    const file = join(root, row.storageKey);
    await regular(file);
    check(
      (await lstat(file)).size <= originalLimit + overhead,
      'attachment size',
    );
    const bytes = await readFile(file);
    const plain = openAttachment(
      keys,
      policy?.installationId || 'legacy-2.9',
      row,
      bytes,
    );
    content.update(row.id).update(createHash('sha384').update(plain).digest());
    plain.fill(0);
  }
  const events = (
    await db.query(
      'SELECT *, "occurredAt" AT TIME ZONE \'UTC\' AS "occurredAt" FROM "TerminalAuditEvent" ORDER BY sequence',
    )
  ).rows;
  const last = events.at(-1);
  const head = {
    sequence: String(last?.sequence ?? '0'),
    hash: last?.hash ?? '0'.repeat(64),
  };
  let anchorHash = null;
  if (events.length || env.OCW_AUDIT_ANCHOR) {
    await regular(env.OCW_AUDIT_ANCHOR);
    const bytes = await readFile(env.OCW_AUDIT_ANCHOR);
    const anchor = JSON.parse(bytes.toString('utf8'));
    const audit = auditKeys({
      TERMINAL_AUDIT_PREVIOUS_KEYS: env.TERMINAL_AUDIT_PREVIOUS_KEYS,
    });
    for (const k of keys.accepted('audit')) audit[k.id] = k.value;
    verifyAudit(
      { format: 1, database: originalDatabase, events, head },
      audit,
      anchor,
    );
    check(same(anchor.head, head), 'current external audit anchor required');
    anchorHash = createHash('sha384').update(bytes).digest('hex');
  }
  // Aggregate identity and permission evidence, never individual rows in logs.
  const tableCounts = {};
  const tables = (
    await db.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
    )
  ).rows;
  for (const { tablename } of tables) {
    check(/^[A-Za-z0-9_]+$/.test(tablename), 'schema name');
    tableCounts[tablename] = (
      await db.query('SELECT count(*)::text AS n FROM "' + tablename + '"')
    ).rows[0].n;
  }
  const identities = createHash('sha384');
  for (const sql of [
    'SELECT id,role,"isActive","authVersion",email,"passwordHash" FROM "Employee" ORDER BY id',
    'SELECT id,"employeeId","clockIn","clockOut",status FROM "TimeEntry" WHERE "clockOut" IS NULL ORDER BY id',
    'SELECT id,mode,"ownerEmployeeId",revision FROM "InstallationSettings" ORDER BY id',
    'SELECT id,"employeeId","currentApproverId","workflowState" FROM "Request" ORDER BY id',
    'SELECT id,"terminalId","tokenHash","revokedAt" FROM "TerminalDevice" ORDER BY id',
  ])
    identities.update(JSON.stringify((await db.query(sql)).rows));
  return {
    roles: { owner: role, runtime },
    migrations,
    tableCounts,
    identityDigest: identities.digest('hex'),
    objects: rows.length,
    objectDigest: content.digest('hex'),
    head,
    anchorHash,
    keys: JSON.parse(keys.manifest),
    peppers: pins.map((p) => p.id),
    installation: policy?.installationId ?? null,
    profile: policy
      ? {
          browserOrigin: policy.browserOrigin,
          strongPasswords: policy.strongPasswords,
          encryptFiles: policy.encryptFiles,
          adminMfa: policy.adminMfa,
          restrictedRole: policy.restrictedRole,
          revision: policy.revision,
        }
      : null,
  };
}
function publicConfig(env) {
  const origins = (env.API_CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const origin of origins)
    check(
      new URL(origin).origin === origin && /^https?:/.test(origin),
      'public origins',
    );
  const tz = env.TZ || 'UTC';
  new Intl.DateTimeFormat('en', { timeZone: tz });
  const ttl = [
    env.TERMINAL_CHALLENGE_TTL_SECONDS ?? '45',
    env.TERMINAL_PAIRING_TTL_SECONDS ?? '600',
  ];
  check(
    ttl.every((v) => /^\d{1,5}$/.test(v)),
    'terminal lifetimes',
  );
  return { origins, tz, ttl };
}
async function create(env, receipt, s) {
  try {
    await lstat(receipt);
    check(false, 'receipt exists');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const db = await dbClient(s.pg);
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    // Keep pg_dump's ACCESS SHARE compatible but refuse a live writer.
    const all = (
      await db.query(
        "SELECT quote_ident(tablename) AS t FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
      )
    ).rows;
    check(all.length, 'source tables');
    await db.query(
      'LOCK TABLE ' +
        all.map((x) => 'public.' + x.t).join(',') +
        ' IN SHARE MODE NOWAIT',
    );
    const state = await dbState(db, env, s.root, s.pg.PGDATABASE);
    const config = publicConfig(env);
    const generation = randomUUID();
    const keyConfirmation = escrowCheck(new KeyRegistry(env), generation);
    const backup = (part) => [
      'backup',
      '--json',
      '--no-cache',
      '--host',
      'ocw',
      '--tag',
      generation,
      '--tag',
      part,
    ];
    const database = snapshotId(
      await pipe(
        [
          'pg_dump',
          ['--format=custom', '--no-owner', '--no-acl', '--no-password'],
          s.pg,
        ],
        [
          'restic',
          [
            ...backup('postgres'),
            '--stdin',
            '--stdin-filename',
            'database.dump',
          ],
          s.restic,
        ],
      ),
    );
    // Restic intentionally refuses an empty selection. Persist a generation-
    // specific marker only after matching the empty volume and database.
    const emptyRoot =
      state.objects === 0 && (await readdir(s.root)).length === 0;
    const attachments = emptyRoot
      ? snapshotId(
          await run(
            'restic',
            [
              ...backup('attachments'),
              '--stdin',
              '--stdin-filename',
              'empty-root',
            ],
            s.restic,
            { input: generation },
          ),
        )
      : snapshotId(
          await run('restic', [...backup('attachments'), '.'], s.restic, {
            cwd: s.root,
          }),
        );
    const after = await dbState(db, env, s.root, s.pg.PGDATABASE);
    check(
      same(state, after) &&
        keyConfirmation === escrowCheck(new KeyRegistry(env), generation) &&
        (!emptyRoot || !(await readdir(s.root)).length),
      'source changed',
    );
    const body = JSON.stringify({
      format: 'ocw-backup-1',
      generation,
      createdAt: new Date().toISOString(),
      source: s.pg.PGDATABASE,
      restic: release,
      config,
      state,
      references: s.references,
      keyConfirmation,
      database,
      attachments,
      emptyRoot,
    });
    const manifest = snapshotId(
      await run(
        'restic',
        [...backup('manifest'), '--stdin', '--stdin-filename', 'manifest.json'],
        s.restic,
        { input: body },
      ),
    );
    await run('restic', ['check', '--read-data', '--no-cache'], s.restic);
    const readback = await run(
      'restic',
      ['dump', '--no-cache', manifest, '/manifest.json'],
      s.restic,
    );
    check(readback === body, 'manifest verification');
    await db.query('COMMIT');
    // Only the exclusive, independently retained receipt designates a complete set.
    const file = await open(
      receipt,
      constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
      0o400,
    );
    try {
      await file.writeFile(JSON.stringify({ generation, manifest }) + '\n');
      await file.sync();
    } finally {
      await file.close();
    }
    const parent = await open(dirname(receipt), 'r');
    try {
      await parent.sync();
    } finally {
      await parent.close();
    }
    return { generation, complete: true, restoreTested: false };
  } finally {
    await db.end();
  }
}

async function restore(env, receipt, s) {
  // The target must be explicit, disposable and independent. There is no
  // --force/--clean path. A partial target must be quarantined, never retried.
  const target = safety.assertE2eTarget(env);
  check(
    /^openclockwork_test_restore_[a-z0-9]+$/.test(target.databaseName) &&
      ['127.0.0.1', 'localhost', 'ocw-restore-db'].includes(s.pg.PGHOST),
    'isolated restore target',
  );
  check(!(await readdir(s.root)).length, 'nonempty volume');
  await regular(receipt);
  const { generation, manifest } = JSON.parse(await readFile(receipt, 'utf8'));
  check(uuid.test(generation) && sha.test(manifest), 'generation receipt');
  const db = await dbClient(s.pg);
  try {
    const empty = await db.query(
      "SELECT NOT EXISTS(SELECT FROM pg_class WHERE relnamespace='public'::regnamespace) AND NOT EXISTS(SELECT FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname NOT IN ('information_schema','public')) AND NOT EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace) AS ok",
    );
    check(empty.rows[0].ok, 'nonempty database');
    await run('restic', ['check', '--read-data', '--no-cache'], s.restic);
    const data = JSON.parse(
      await run(
        'restic',
        ['dump', '--no-cache', manifest, '/manifest.json'],
        s.restic,
      ),
    );
    check(
      data.format === 'ocw-backup-1' &&
        data.restic === release &&
        generation === data.generation &&
        sha.test(data.database) &&
        sha.test(data.attachments) &&
        data.source !== target.databaseName &&
        same(data.references, s.references) &&
        same(data.config, publicConfig(env)),
      'generation, versions, image pair or configuration',
    );
    const restoredKeys = new KeyRegistry(env);
    check(
      data.keyConfirmation === escrowCheck(restoredKeys, generation) &&
        same(data.state.keys, JSON.parse(restoredKeys.manifest)),
      'key versions',
    );
    check(
      data.state.roles.owner === s.pg.PGUSER &&
        data.state.roles.runtime === (env.OCW_RUNTIME_ROLE || s.pg.PGUSER),
      'roles',
    );
    if (data.state.roles.runtime !== s.pg.PGUSER) {
      const role = await db.query(
        'SELECT 1 FROM pg_roles WHERE rolname=$1 AND NOT rolsuper',
        [data.state.roles.runtime],
      );
      check(role.rowCount, 'prepare the separate isolated runtime role first');
    }
    await pipe(
      [
        'restic',
        ['dump', '--no-cache', data.database, '/database.dump'],
        s.restic,
      ],
      [
        'pg_restore',
        [
          '--dbname',
          s.pg.PGDATABASE,
          '--exit-on-error',
          '--single-transaction',
          '--no-owner',
          '--no-acl',
          '--no-password',
        ],
        s.pg,
      ],
    );
    if (data.state.roles.runtime !== s.pg.PGUSER) {
      // Never change a cluster-wide role/password when restoring into an isolated database.
      await run(process.execPath, ['ops/configure-terminal-runtime.mjs'], {
        PATH: env.PATH,
        DATABASE_URL: env.DATABASE_URL,
        TERMINAL_RUNTIME_DB_ROLE: data.state.roles.runtime,
        OCW_GRANT_EXISTING_ROLE: 'true',
      });
    }
    check(!(await readdir(s.root)).length, 'target changed');
    if (data.emptyRoot === true) {
      check(
        data.state.objects === 0 &&
          (await run(
            'restic',
            ['dump', '--no-cache', data.attachments, '/empty-root'],
            s.restic,
          )) === generation,
        'empty volume proof',
      );
    } else
      await run(
        'restic',
        [
          'restore',
          '--no-cache',
          data.attachments,
          '--target',
          s.root,
          '--verify',
          '--overwrite',
          'never',
        ],
        s.restic,
      );
    const actual = await dbState(db, env, s.root, data.source);
    check(same(data.state, actual), 'post-restore evidence');
    return {
      generation,
      isolatedRestore: true,
      complete: true,
      objects: actual.objects,
      audit: actual.anchorHash ? 'verified' : 'empty',
      productionRelease: false,
    };
  } finally {
    await db.end();
  }
}

export async function backupCommand(env, args) {
  const [action, receipt, ...flags] = args;
  const allowed =
    action === 'create'
      ? ['--writers-stopped', '--keys-escrowed']
      : ['--isolated', '--keys-restored'];
  check(
    ['create', 'restore'].includes(action) &&
      receipt &&
      flags.length === allowed.length &&
      allowed.every((f) => flags.includes(f)),
    'usage and confirmations',
  );
  const config = await settings(env, receipt);
  return action === 'create'
    ? create(env, receipt, config)
    : restore(env, receipt, config);
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  backupCommand(process.env, process.argv.slice(2))
    .then((r) => console.log(JSON.stringify(r)))
    .catch((error) => {
      console.error(
        error.message?.startsWith('Backup/restore refused: ')
          ? error.message
          : 'Backup or restore incomplete. Check protected configuration, producer status, keys and independent anchor.',
      );
      process.exitCode = 1;
    });
}
