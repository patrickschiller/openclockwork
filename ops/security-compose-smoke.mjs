// Public runbook, disposable resources only. No live credentials or networks.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const random = () => randomBytes(32).toString('hex');
const api = process.env.OCW_TEST_API_IMAGE;
const web = process.env.OCW_TEST_WEB_IMAGE;
for (const image of [api, web])
  assert.match(image, /^[a-z0-9][a-z0-9._-]*:[a-z0-9._-]+$/);
assert(!process.env.DOCKER_HOST, 'Use the local Docker context');
const env = Object.fromEntries(
  ['HOME', 'PATH', 'DOCKER_CONFIG', 'TMPDIR', 'USER', 'DOCKER_CONTEXT'].flatMap(
    (k) => (process.env[k] ? [[k, process.env[k]]] : []),
  ),
);
function docker(args, input) {
  return spawnSync('docker', args, {
    env,
    input,
    encoding: 'utf8',
    timeout: 180000,
  });
}
assert.match(
  docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'])
    .stdout,
  /^unix:\/\//,
);
for (const image of [api, web, 'postgres:16-alpine'])
  assert.equal(docker(['image', 'inspect', image]).status, 0);
for (const mode of ['solo', 'team', 'pin']) {
  const name = 'ocw-lab-' + random().slice(0, 16);
  const dir = mkdtempSync(join(tmpdir(), 'compose-'));
  const config = join(dir, 'lab.env');
  const override = join(dir, 'isolated.yaml');
  const owner = random(),
    runtime = random(),
    secrets = [
      owner,
      runtime,
      random(),
      random(),
      random(),
      random(),
      random(),
      random(),
    ];
  const base = [
    'compose',
    '-p',
    name,
    '--env-file',
    config,
    '-f',
    'docker-compose.prod.yml',
  ];
  const oc = [
    ...base,
    '-f',
    mode === 'pin'
      ? 'docker-compose.terminal-pin.yml'
      : 'docker-compose.runtime-role.yml',
    '-f',
    override,
  ];
  let step = 'lab isolation';
  let owned = false;
  function compose(args, blocked = false, sensitive = false) {
    const { status, stdout, stderr } = docker([...oc, ...args]);
    for (const secret of secrets)
      assert(!(stdout + stderr).includes(secret), 'Secret in ' + step);
    if (status === null || (status === 0) === blocked) {
      // Only safe diagnostics, never the output from account bootstrap.
      if (!sensitive)
        console.error(
          stderr.replace(/postgresql:\S+/g, '[redacted]').slice(-460),
        );
      throw new Error(mode + ' / ' + step + ' failed, exit ' + status);
    }
    return stdout.trim();
  }
  const security = (...args) =>
    JSON.parse(compose(['run', '--rm', '--no-deps', 'security', ...args]));
  try {
    for (const suffix of ['db', 'attachments']) {
      assert.equal(
        docker(['volume', 'inspect', name + '-' + suffix]).status,
        1,
      );
    }
    assert.equal(docker(['network', 'inspect', name + '_default']).status, 1);
    let sample = readFileSync('.env.prod.example', 'utf8')
      .replaceAll('change-me-database-password', owner)
      .replaceAll('change-me-unique-runtime-password', runtime)
      .replace('change-me-long-random-jwt-secret', secrets[2])
      .replace('change-me-independent-terminal-qr-secret', secrets[3])
      .replace('change-me-erp-api-key', secrets[4])
      .replace('change-me-cron-api-key', secrets[5])
      .replace(
        /^OPENCLOCKWORK_DB_VOLUME=.*$/m,
        'OPENCLOCKWORK_DB_VOLUME=' + name + '-db',
      )
      .replace(
        /^OPENCLOCKWORK_ATTACHMENTS_VOLUME=.*$/m,
        'OPENCLOCKWORK_ATTACHMENTS_VOLUME=' + name + '-attachments',
      )
      .replace(/^WEB_PORT=.*$/m, 'WEB_PORT=0');
    sample +=
      '\nOPENCLOCKWORK_API_IMAGE=' +
      api +
      '\nOPENCLOCKWORK_WEB_IMAGE=' +
      web +
      '\n';
    if (mode === 'pin')
      sample +=
        'TERMINAL_PIN_PEPPER=' +
        secrets[6] +
        '\nTERMINAL_AUDIT_KEY=' +
        secrets[7] +
        '\n';
    writeFileSync(config, sample, { mode: 0o600 });
    writeFileSync(
      override,
      'networks:\n  default:\n    internal: true\n    ipam:\n      config:\n        - subnet: 10.186.' +
        randomBytes(1)[0] +
        '.0/27\n',
      { mode: 0o600 },
    );
    // Inspect the resolved config locally; never log it or include it in errors.
    const resolved = docker([...oc, 'config', '--format', 'json']);
    assert.equal(resolved.status, 0);
    const { services, volumes, networks } = JSON.parse(resolved.stdout);
    assert.deepEqual(
      Object.values(volumes)
        .map((v) => v.name)
        .sort(),
      [name + '-attachments', name + '-db'],
    );
    assert.equal(networks.default.name, name + '_default');
    assert.equal(services.api.image, api);
    assert.equal(services.migrate.image, api);
    assert.equal(services.migrate.restart, 'no');
    assert.equal(
      services.api.depends_on.migrate.condition,
      'service_completed_successfully',
    );
    assert.equal(
      services.migrate.environment.TERMINAL_RUNTIME_DB_ROLE,
      'openclockwork_runtime',
    );
    assert.match(
      services.migrate.command.at(-1),
      /^node ops\/migration-ownership\.mjs && .*prisma migrate deploy/,
    );
    assert.equal(services.web.image, web);
    assert(!JSON.stringify(services.api).includes(owner));
    assert(!JSON.stringify(services.web).includes(runtime));
    assert.equal(services.web.ports[0].host_ip, '127.0.0.1');
    owned = true;
    step = 'fresh-install overlay: no implicit jobs or writers';
    const staged = ['-f', 'docker-compose.fresh-install.yml'];
    const dbOnly = () => {
      assert.equal(compose([...staged, 'config', '--services']), 'db');
      compose([...staged, 'up', '-d', '--wait', '--pull', 'never']);
      assert.equal(compose([...staged, 'ps', '--all', '--services']), 'db');
    };
    dbOnly();
    if (mode === 'solo') {
      step = 'base stack refuses restricted login without the overlay';
      const guard = docker([
        ...base,
        '-f',
        override,
        'run',
        '--rm',
        '--no-deps',
        'migrate',
      ]);
      assert.equal(guard.status, 1);
      assert(guard.stderr.includes('runtime-role or PIN overlay'));
      assert(
        !secrets.some((value) => (guard.stderr + guard.stdout).includes(value)),
      );
    }
    step = 'read-only inspection';
    const blank = security('preflight');
    assert.equal(blank.source, 'empty');
    assert.equal(blank.activation, 'blocked');
    assert.equal(blank.volumes.database, name + '-db');
    assert.equal(blank.volumes.attachments, name + '-attachments');
    step = 'migration with owner';
    compose([...staged, 'run', '--rm', '--no-deps', 'migrate']);
    const migrated = security('preflight');
    assert.equal(migrated.checks.protectedRole, 'ready');
    assert.deepEqual(migrated.pending, []);
    assert.equal(migrated.currentRevision, 0);
    compose(
      [
        ...staged,
        'run',
        '--rm',
        '--no-deps',
        'security',
        'activate',
        '--empty-installation',
      ],
      true,
    );
    dbOnly();
    assert.equal(security('preflight').currentRevision, 0);
    step = 'no automatic activation';
    compose(
      ['run', '--rm', '--no-deps', 'security', 'activate', '--writers-stopped'],
      true,
    );
    compose(
      [
        'run',
        '--rm',
        '--no-deps',
        '-e',
        'JWT_SECRET=',
        'security',
        'preflight',
      ],
      true,
    );
    step = 'fresh activation';
    assert.equal(
      security('activate', '--empty-installation', '--writers-stopped')
        .revision,
      1,
    );
    step = 'redeploy cannot repeat fresh activation';
    dbOnly();
    compose(
      [
        ...staged,
        'run',
        '--rm',
        '--no-deps',
        'security',
        'activate',
        '--empty-installation',
        '--writers-stopped',
      ],
      true,
    );
    assert.equal(security('preflight').currentRevision, 1);
    step = 'start and wait';
    compose(['up', '-d', '--wait', '--wait-timeout', '125', '--pull', 'never']);
    const exec = (service, ...args) =>
      compose(['exec', '-T', service, ...args]);
    const probe = () =>
      JSON.parse(
        exec('web', 'curl', '-fsS', 'http://127.0.0.1:8080/api/health'),
      );
    const version = probe().version;
    assert.equal(version, '2.11.0');
    step = 'web profile relay and worker transition';
    const webAsset = (path) =>
      exec('web', 'curl', '-fsS', 'http://127.0.0.1:8080/' + path);
    const script = webAsset('runtime-config.js');
    assert.match(script, /securityRelay: true, demoMode: false/);
    assert.doesNotMatch(script, /\$\{(?:SUPPORT_URL|DEMO_MODE)\}/);
    assert.match(script, /shell-update\.json/);
    assert.ok(script.includes('webVersion: "' + version + '"'));
    const html = webAsset('');
    assert.match(html, /data-ocw-security="1"/);
    assert.ok(html.includes('data-ocw-version="' + version + '"'));
    assert.deepEqual(
      Object.keys(JSON.parse(webAsset('shell-update.json'))).sort(),
      ['de', 'en', 'sv'],
    );
    const liveProfile = JSON.parse(webAsset('runtime-security.json'));
    assert.equal(liveProfile.version, '2.11.0');
    assert.equal(liveProfile.protectedBrowser, true);
    step = 'role and bootstrap';
    exec(
      'api',
      'node',
      '-e',
      "if(process.env.MIGRATION_DATABASE_URL||process.env.POSTGRES_PASSWORD||!process.env.DATABASE_URL.includes('openclockwork_runtime:'))process.exit(1)",
    );
    const output = compose(
      [
        'exec',
        '-T',
        'api',
        'node',
        '--import',
        'tsx',
        'prisma/create-admin.ts',
        '--mode',
        mode === 'solo' ? 'Solo' : 'Team',
        '--personal-no',
        'TEST',
        '--first-name',
        'Synthetic',
        '--last-name',
        'User',
        '--email',
        'synthetic@example.test',
      ],
      false,
      true,
    );
    const password = output.match(/Initial password: (\S+)/)?.[1];
    assert.ok(password);
    secrets.push(password);
    const sql = (query) =>
      exec(
        'db',
        'psql',
        '-XAt',
        '-U',
        'openclockwork',
        '-d',
        'openclockwork',
        '-c',
        query,
      );
    assert.equal(
      sql(
        'SELECT count(*) FROM "Employee" WHERE "passwordHash" LIKE \'$argon2id$%\'',
      ),
      '1',
    );
    assert.equal(
      sql('SELECT mode FROM "InstallationSettings"'),
      mode === 'solo' ? 'Solo' : 'Team',
    );
    const validatePassword = (match, rejected) => {
      // Test secrets travel over stdin only. No plaintext on argv or in logs.
      const script = `
        const db=new (require('@prisma/client').PrismaClient)({log:[]});
        const argon2=require('argon2');
        (async()=>{
          const {match,rejected}=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
          const {passwordHash:h}=await db.employee.findFirstOrThrow();
          const accepted=h.startsWith('$argon2id$v=19$m=19456,t=2,p=1$') && await argon2.verify(h,match);
          if(!accepted||await argon2.verify(h,rejected))process.exitCode=1;
        })().catch(()=>process.exitCode=1).finally(()=>db.$disconnect());
      `;
      const r = docker(
        [...oc, 'exec', '-T', 'api', 'node', '-e', script],
        JSON.stringify({ match, rejected }),
      );
      assert.equal(
        r.status,
        0,
        'Generated password does not match the stored Argon2id credential',
      );
    };
    validatePassword(password, random());
    if (mode === 'solo') {
      const reset = compose(
        [
          'exec',
          '-T',
          'api',
          'node',
          '--import',
          'tsx',
          'prisma/reset-owner-password.ts',
          '--email',
          'synthetic@example.test',
        ],
        false,
        true,
      );
      const replacement = reset.match(/Recovery password: (\S+)/)?.[1];
      assert.ok(replacement && reset.split(replacement).length === 2);
      secrets.push(replacement);
      validatePassword(replacement, password);
    }
    step = 'maintenance and restart';
    compose(['stop', 'web', 'api']);
    const inventory = JSON.parse(
      compose([
        'run',
        '--rm',
        '--no-deps',
        '--entrypoint',
        'node',
        'security',
        '--import',
        'tsx',
        'ops/attachments.ts',
        'inspect',
      ]),
    );
    assert.equal(inventory.plain, 0);
    const files = [
      '-f',
      'docker-compose.attachment-migration.yml',
      'run',
      '--rm',
      '--no-deps',
      'security',
    ];
    assert.equal(JSON.parse(compose([...files, 'inspect'])).missing, 0);
    compose(
      [
        ...files,
        'migrate',
        '--batch=1',
        '--writers-stopped',
        '--restore-tested',
      ],
      true,
    );
    if (mode === 'team') {
      const kek = randomBytes(32).toString('base64url');
      secrets.push(kek);
      writeFileSync(
        config,
        sample.replace(
          'OCW_ENCRYPT_ATTACHMENTS=false',
          'OCW_ENCRYPT_ATTACHMENTS=true',
        ) +
          'ATTACHMENT_KEK=' +
          kek +
          '\n',
        { mode: 0o600 },
      );
      assert.equal(
        security('activate', '--writers-stopped', '--restore-tested').revision,
        2,
      );
      assert.equal(
        JSON.parse(
          compose([
            ...files,
            'migrate',
            '--batch=1',
            '--writers-stopped',
            '--restore-tested',
          ]),
        ).processed,
        0,
      );
    }
    compose(
      [
        'run',
        '--rm',
        '--no-deps',
        'security',
        'activate',
        '--empty-installation',
        '--writers-stopped',
      ],
      true,
    );
    compose(
      [
        'run',
        '--rm',
        '--no-deps',
        '-e',
        'OCW_BROWSER_ORIGIN=',
        'security',
        'preflight',
      ],
      true,
    );
    compose(
      [
        'run',
        '--rm',
        '--no-deps',
        '-e',
        'OCW_HARDEN_KEYS=false',
        'api',
        'node',
        'dist/main.js',
      ],
      true,
    );
    assert.equal(
      security('preflight', '--require-activation', '--restore-tested')
        .activation,
      'ready',
    );
    compose(['up', '-d', '--wait', '--wait-timeout', '125', '--pull', 'never']);
    assert.equal(probe().version, '2.11.0');
    assert.equal(sql('SELECT count(*) FROM "Employee"'), '1');
    compose(['logs', '--no-color', 'web', 'api', 'migrate']);
    console.log(
      'PASS',
      mode,
      'isolated fresh install, preflight, migration, activation, bootstrap, downgrade denied, restart',
    );
  } finally {
    if (owned) compose(['down', '--volumes', '--timeout', '3']);
    rmSync(dir, { recursive: true, force: true });
  }
}
