// Deliberately local. Random names, loopback only; no customer config/volumes.
import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  mkdtemp,
  readFile,
  writeFile,
  rm,
  chmod,
  mkdir,
} from 'node:fs/promises';
import https from 'node:https';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { io } from 'socket.io-client';
import { probe } from './tls-probe.mjs';

const openssl = process.env.OCW_OPENSSL || 'openssl';
const root = await mkdtemp(join(tmpdir(), 'ocw-tls-'));
const image =
  'nginx/nginx-unprivileged:1.30.9-alpine@sha256:46616058d7d2fc49ef4c690a474cff668ad5a97e161e1e76b71d66a764c24330';
const pgImage =
  'postgres:16-alpine@sha256:aa6cb33cf4c19c765cefcf48d96176258800870a9a1e930ad126200f9d825139';
const api = process.env.OCW_TEST_API_IMAGE,
  web = process.env.OCW_TEST_WEB_IMAGE;
const id = 'ocw-tls-' + randomBytes(8).toString('hex');
const services = new Set();
let phase = 'initial checks';
function shell(binary, args, env = {}, fail = true, input) {
  const r = spawnSync(binary, args, {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 90000,
    input,
  });
  if (r.status !== 0 && fail)
    throw new Error('Failure during ' + phase + ' (exit ' + r.status + ')');
  return r;
}
function docker(args, env, fail, input) {
  return shell('docker', args, env, fail, input);
}
function result(args) {
  return docker(args).stdout.trim();
}
function envKeys(env) {
  return Object.keys(env).flatMap((k) => ['-e', k]);
}
const random = () => randomBytes(32).toString('hex');
async function port() {
  const s = createServer();
  await new Promise((resolve) => s.listen(0, '127.0.0.1', resolve));
  const port = s.address().port;
  await new Promise((resolve) => s.close(resolve));
  return port;
}
function start(name, container, args, env = {}, cmd = []) {
  const user = id + '-' + name;
  const networks =
    name === 'edge'
      ? ['--network', id, '--network', id + '-front']
      : ['--network', id, '--network-alias', name];
  docker(
    [
      'run',
      '--pull',
      'never',
      '--rm',
      '--detach',
      ...networks,
      '--name',
      user,
      ...envKeys(env),
      ...args,
      container,
      ...cmd,
    ],
    env,
  );
  services.add(user);
}
function stop(name) {
  const user = id + '-' + name;
  if (services.has(user)) {
    docker(['rm', '-f', user], {}, false);
    services.delete(user);
  }
}
async function waitReady(check) {
  for (let i = 0; i < 60; i++) {
    if (await check()) return;
    await delay(350);
  }
  throw Error('Readiness failed during ' + phase);
}
async function certificate(folder, dns, foreign = false) {
  await mkdir(folder, { mode: 0o755 });
  await chmod(folder, 0o755);
  const ca = join(root, foreign ? 'foreign.crt' : 'ca.crt'),
    issuer = join(root, foreign ? 'foreign.key' : 'ca.key');
  const key = join(folder, 'privkey.pem');
  const csr = join(root, dns + '.csr');
  const ext = join(root, dns + '.ext');
  await writeFile(
    ext,
    'subjectAltName=DNS:' +
      dns +
      '\nsubjectKeyIdentifier=hash\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n',
  );
  shell(openssl, [
    'req',
    '-new',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    key,
    '-out',
    csr,
    '-subj',
    '/CN=' + dns,
  ]);
  shell(openssl, [
    'x509',
    '-req',
    '-days',
    '1',
    '-in',
    csr,
    '-CA',
    ca,
    '-CAkey',
    issuer,
    '-CAcreateserial',
    '-out',
    join(folder, 'fullchain.pem'),
    '-extfile',
    ext,
  ]);
  // The host-side lab directory is 0700, only these ephemeral leaves are mounted.
  for (const name of ['privkey.pem', 'fullchain.pem'])
    await chmod(join(folder, name), 0o644);
}
function request(
  port,
  ca,
  path,
  {
    method = 'GET',
    headers = {},
    body,
    servername = 'localhost',
    ecdhCurve,
  } = {},
) {
  const started = performance.now();
  let elapsed;
  return new Promise((ok, fail) => {
    const req = https.request(
      {
        hostname: 'localhost',
        family: 4,
        port,
        ca,
        method,
        path,
        servername,
        agent: false,
        timeout: 6000,
        ...(ecdhCurve
          ? { ecdhCurve, minVersion: 'TLSv1.3', maxVersion: 'TLSv1.3' }
          : {}),
        headers: { 'Content-Type': 'application/json', ...headers },
      },
      (res) => {
        const list = [];
        res.on('data', (v) => list.push(v));
        res.on('end', () => {
          let data;
          try {
            data = JSON.parse(Buffer.concat(list));
          } catch {
            /* no body */
          }
          ok({
            status: res.statusCode,
            data,
            elapsed,
            cookies: res.headers['set-cookie'] ?? [],
            cache: res.headers['cache-control'] ?? '',
          });
        });
      },
    );
    req.on('socket', (socket) =>
      socket.once('secureConnect', () => {
        elapsed = performance.now() - started;
      }),
    );
    req.on('error', fail);
    req.on('timeout', () => req.destroy());
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
async function exportsOverTLS(port, ca, key, profile) {
  let expected;
  for (const group of ['X25519MLKEM768', 'X25519']) {
    const samples = [];
    let rejected = 0;
    const refusal = profile === 'strict' && group === 'X25519';
    for (let i = 0; i < 10; i++) {
      const call = request(port, ca, '/api/erp/timeentries', {
        headers: { 'X-Api-Key': key },
        ecdhCurve: group,
      });
      if (refusal) {
        await assert.rejects(call, (err) =>
          /handshake failure/i.test(err.message),
        );
        rejected++;
        continue;
      }
      const result = await call;
      assert.equal(result.status, 200);
      assert.ok(Number.isFinite(result.elapsed));
      assert.ok(result.data !== undefined);
      if (!expected) expected = result.data;
      else assert.deepEqual(result.data, expected);
      samples.push(result.elapsed);
    }
    samples.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        profile,
        client: 'erp',
        group,
        total: 10,
        success: samples.length,
        expectedRejections: rejected,
        medianMs: samples.length
          ? Number(((samples[4] + samples[5]) / 2).toFixed(2))
          : null,
        maxMs: samples.length ? Number(samples.at(-1).toFixed(2)) : null,
      }),
    );
  }
}
async function contract(port, ca, secret, legacy) {
  const origin = 'https://localhost:' + port;
  const ctx = async (cookie = '') =>
    request(port, ca, '/api/auth/browser/context', {
      headers: { Cookie: cookie, 'X-OCW-Context': '1' },
    });
  const post = async (path, cookie, proof, body = {}, headers = {}) =>
    request(port, ca, '/api/' + path, {
      method: 'POST',
      headers: {
        Origin: origin,
        Cookie: cookie,
        'X-OCW-CSRF': proof,
        'X-Forwarded-Host': 'other.example.test',
        'X-Forwarded-Proto': 'http',
        ...headers,
      },
      body,
    });
  const getCookie = (res, name) =>
    res.cookies
      .find((c) => c.startsWith('__Host-ocw-' + name + '='))
      ?.split(';')[0];
  const profile = await request(port, ca, '/runtime-security.json');
  assert.equal(profile.status, 200);
  assert.match(profile.cache, /no-store/);
  assert.equal(profile.cookies.length, 0);
  assert.equal(profile.data.version, '2.10.0');
  assert.equal(profile.data.protectedBrowser, true);
  assert.deepEqual(
    profile.data,
    (await request(port, ca, '/api/auth/browser/profile')).data,
  );
  const a = await ctx();
  assert.equal(a.status, 200);
  await assert.rejects(
    request(port, ca, '/api/health', { servername: 'other.example.test' }),
  );
  assert.equal(
    (
      await request(port, ca, '/api/auth/browser/context', {
        headers: { Host: 'other.example.test', 'X-OCW-Context': '1' },
      })
    ).status,
    421,
  );
  const credentials = { email: 'tls@example.test', password: secret };
  assert.equal(
    (
      await post(
        'auth/browser/login',
        getCookie(a, 'flow'),
        a.data.proofs.login,
        credentials,
        { Origin: 'https://other.example.test' },
      )
    ).status,
    403,
  );
  const login = await post(
    'auth/browser/login',
    getCookie(a, 'flow'),
    a.data.proofs.login,
    credentials,
  );
  assert.equal(login.status, 200);
  assert.equal(login.data.refreshToken, undefined);
  const cookie = getCookie(login, 'refresh');
  assert.ok(
    cookie &&
      login.cookies.some(
        (v) =>
          v.includes('Secure') &&
          v.includes('HttpOnly') &&
          v.includes('SameSite=Strict'),
      ),
  );
  const b = await ctx(cookie);
  const renewed = await post(
    'auth/browser/refresh',
    cookie,
    b.data.proofs.refresh,
  );
  assert.equal(renewed.status, 200);
  await new Promise((resolve, reject) => {
    const socket = io(origin, {
      transports: ['websocket'],
      ca,
      auth: { token: renewed.data.accessToken },
      extraHeaders: { Origin: origin },
      reconnection: false,
      timeout: 5000,
    });
    const timeout = setTimeout(() => {
      socket.close();
      reject(Error('WebSocket timeout'));
    }, 6000);
    socket.on('connect_error', () => {
      clearTimeout(timeout);
      socket.close();
      reject(Error('WebSocket refused'));
    });
    socket.on('connect', async () => {
      await delay(400);
      const live = socket.connected;
      clearTimeout(timeout);
      socket.close();
      live ? resolve() : reject(Error('Socket disconnected'));
    });
  });
  const c = await ctx();
  const handover = await post(
    'terminals/browser/handover',
    getCookie(c, 'flow'),
    c.data.proofs.handover,
    {},
    { Authorization: 'Bearer ' + legacy },
  );
  assert.equal(handover.status, 204);
  const device = getCookie(handover, 'device');
  const d = await ctx(device);
  assert.equal(
    (await post('terminals/browser/confirm', device, d.data.proofs.confirm))
      .status,
    204,
  );
  assert.equal(
    (
      await request(port, ca, '/api/terminals/kiosk', {
        headers: { Cookie: device, 'X-OCW-CSRF': d.data.proofs.kiosk },
      })
    ).status,
    200,
  );
  console.log(
    'PASS external host/port, injected headers, cookies, refresh, WebSocket upgrade and device-only kiosk',
  );
}

async function internalLinks(caFile, owner) {
  const dbLeaf = join(root, 'db');
  const appLeaf = join(root, 'app');
  const badLeaf = join(root, 'invalid');
  const foreign = join(root, 'foreign.crt');
  await certificate(dbLeaf, 'securedb');
  await certificate(appLeaf, 'secureapi');
  await certificate(badLeaf, 'another');
  shell(openssl, [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-keyout',
    join(root, 'foreign.key'),
    '-out',
    foreign,
    '-subj',
    '/CN=Foreign CA',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
  ]);
  await chmod(foreign, 0o644);
  phase = 'certificate-authenticated database';
  start(
    'securedb',
    pgImage,
    [
      '--tmpfs',
      '/var/lib/postgresql/data',
      '-v',
      dbLeaf + ':/lab:ro',
      '--entrypoint',
      'sh',
    ],
    {
      POSTGRES_USER: 'owner',
      POSTGRES_PASSWORD: owner,
      POSTGRES_DB: 'openclockwork_test_ssl',
    },
    [
      '-ec',
      'cp /lab/privkey.pem /tmp/key; chown postgres:postgres /tmp/key; chmod 600 /tmp/key; exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/lab/fullchain.pem -c ssl_key_file=/tmp/key',
    ],
  );
  await waitReady(
    () =>
      docker(
        [
          'exec',
          id + '-securedb',
          'pg_isready',
          '-U',
          'owner',
          '-d',
          'openclockwork_test_ssl',
          '-h',
          '127.0.0.1',
        ],
        {},
        false,
      ).status === 0,
  );
  for (const [host, ca, expected] of [
    ['securedb', caFile, true],
    [id + '-securedb', caFile, false],
    ['securedb', foreign, false],
  ]) {
    const env = {
      DATABASE_URL:
        'postgresql://owner:' +
        owner +
        '@' +
        host +
        ':5432/openclockwork_test_ssl?schema=public&sslmode=require&sslaccept=strict&sslcert=/tmp/trust.crt&connect_timeout=4',
    };
    const args = [
      'run',
      '--rm',
      '--pull',
      'never',
      '--network',
      id,
      '-v',
      ca + ':/tmp/trust.crt:ro',
      ...envKeys(env),
      api,
    ];
    for (const cmd of [
      ['./node_modules/.bin/prisma', 'migrate', 'deploy'],
      [
        'node',
        '-e',
        "const db=new (require('@prisma/client').PrismaClient)();db.$queryRawUnsafe('SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()').then(([r])=>{if(!r.ssl)throw Error('plaintext')}).finally(()=>db.$disconnect())",
      ],
    ]) {
      const r = docker([...args, ...cmd], env, false);
      const tlsFailure =
        /certificate|TLS connection|SSL error|P1011|invalid peer/i.test(
          r.stderr + r.stdout,
        );
      if (
        expected ? !r.status && r.status !== null : r.status !== 0 && tlsFailure
      )
        continue;
      throw Error(
        phase +
          ' ' +
          cmd[0] +
          ' expected ' +
          (expected ? 'trusted' : 'certificate rejection') +
          ' got ' +
          r.status +
          ' TLS error: ' +
          tlsFailure,
      );
    }
  }
  console.log(
    'PASS Prisma runtime and migration engines: verified TLS, name and CA',
  );
  stop('securedb');
  phase = 'authenticated HTTPS API upstream';
  const proxyConfig = join(root, 'upstream.conf');
  await writeFile(
    proxyConfig,
    'server { listen 8443 ssl; ssl_certificate /lab/fullchain.pem; ssl_certificate_key /lab/privkey.pem; location / { proxy_pass http://api:3000; } }',
  );
  await chmod(proxyConfig, 0o644);
  const apiProxy = (folder) =>
    start('secureapi', image, [
      '-v',
      folder + ':/lab:ro',
      '-v',
      proxyConfig + ':/etc/nginx/conf.d/default.conf:ro',
    ]);
  const webReady = () =>
    docker(
      [
        'exec',
        id + '-secureweb',
        'curl',
        '-fsS',
        'http://127.0.0.1:8080/api/health',
      ],
      {},
      false,
    ).status === 0;
  const upstream = 'https://secureapi:8443';
  const trust = '/etc/ssl/certs/ca-certificates.crt';
  const containerArgs = ['-v', caFile + ':' + trust + ':ro'];
  apiProxy(appLeaf);
  start('secureweb', web, containerArgs, { API_UPSTREAM: upstream });
  await waitReady(webReady);
  // Exercise the running proxy again after a certificate replacement, not just curl.
  const replace = async (folder) => {
    for (const name of ['privkey.pem', 'fullchain.pem']) {
      await writeFile(join(appLeaf, name), await readFile(join(folder, name)));
    }
    docker(['exec', id + '-secureapi', 'nginx', '-s', 'reload']);
    await delay(500);
  };
  const certCheck = () =>
    docker(
      [
        'exec',
        id + '-secureweb',
        'curl',
        '--noproxy',
        '*',
        '--cacert',
        trust,
        '-fsS',
        upstream + '/api/health',
      ],
      {},
      false,
    ).status;
  assert.equal(certCheck(), 0);
  const initial = join(root, 'original');
  await mkdir(initial);
  for (const name of ['privkey.pem', 'fullchain.pem'])
    await writeFile(join(initial, name), await readFile(join(appLeaf, name)));
  await replace(badLeaf);
  assert.equal(certCheck(), 60);
  assert.equal(
    result([
      'exec',
      id + '-secureweb',
      'curl',
      '-s',
      '-o',
      '/dev/null',
      '-w',
      '%{http_code}',
      'http://127.0.0.1:8080/api/health',
    ]),
    '502',
  );
  await certificate(join(root, 'untrusted'), 'secureapi', true);
  await replace(join(root, 'untrusted'));
  assert.equal(certCheck(), 60);
  assert.equal(
    result([
      'exec',
      id + '-secureweb',
      'curl',
      '-s',
      '-o',
      '/dev/null',
      '-w',
      '%{http_code}',
      'http://127.0.0.1:8080/api/health',
    ]),
    '502',
  );
  await replace(initial);
  await waitReady(webReady);
  console.log(
    'PASS web startup client and running nginx: valid TLS, incorrect name, wrong CA, recovery',
  );
  stop('secureweb');
  stop('secureapi');
}

let created = false;
try {
  assert.ok(
    [api, web].every((v) => v && /^[a-z0-9._-]+:[a-z0-9._-]+$/.test(v)),
    'Supply local API and web test image tags',
  );
  for (const item of [image, pgImage, api, web])
    result(['image', 'inspect', '--format', '{{.Id}}', item]);
  phase = 'private network';
  const subnet =
    '10.' + (180 + (randomBytes(1)[0] % 50)) + '.' + randomBytes(1)[0] + '.';
  docker(['network', 'create', '--subnet', subnet + '0/27', '--internal', id]);
  created = true;
  docker(['network', 'create', '--subnet', subnet + '32/27', id + '-front']);
  const edgePort = await port();
  const origin = 'https://localhost:' + edgePort;
  const data = join(root, 'edge');
  const caFile = join(root, 'ca.crt');
  shell(openssl, [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-keyout',
    join(root, 'ca.key'),
    '-out',
    caFile,
    '-subj',
    '/CN=OCW TLS Lab',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
  ]);
  await chmod(caFile, 0o644);
  await certificate(data, 'localhost');
  const ca = await readFile(caFile);
  const owner = random(),
    runtime = random();
  phase = 'database';
  start('db', pgImage, ['--tmpfs', '/var/lib/postgresql/data'], {
    POSTGRES_USER: 'owner',
    POSTGRES_PASSWORD: owner,
    POSTGRES_DB: 'openclockwork_test_tls',
  });
  await waitReady(
    () =>
      docker(
        [
          'exec',
          id + '-db',
          'pg_isready',
          '-U',
          'owner',
          '-d',
          'openclockwork_test_tls',
          '-h',
          '127.0.0.1',
        ],
        {},
        false,
      ).status === 0,
  );
  phase = 'restricted runtime and migration';
  const env = {
    JWT_SECRET: random(),
    TERMINAL_QR_SECRET: random(),
    ERP_API_KEY: random(),
    CRON_API_KEY: random(),
    API_CORS_ORIGINS: origin,
    OCW_BROWSER_ORIGIN: origin,
    OCW_STRONG_PASSWORDS: 'true',
    OCW_HARDEN_KEYS: 'true',
    OCW_RESTRICTED_RUNTIME: 'true',
  };
  const dbUrl = (user, pwd) =>
    'postgresql://' +
    user +
    ':' +
    pwd +
    '@db:5432/openclockwork_test_tls?schema=public';
  const maintenance = {
    ...env,
    DATABASE_URL: dbUrl('owner', owner),
    TERMINAL_RUNTIME_DB_ROLE: 'runtime',
    TERMINAL_RUNTIME_DB_PASSWORD: runtime,
  };
  docker(
    [
      'run',
      '--rm',
      '--pull',
      'never',
      '--network',
      id,
      ...envKeys(maintenance),
      api,
      'sh',
      '-ec',
      './node_modules/.bin/prisma migrate deploy && node ops/configure-terminal-runtime.mjs && node --import tsx ops/security.ts activate --empty-installation --writers-stopped',
    ],
    maintenance,
  );
  phase = 'restricted API';
  const runtimeEnv = { ...env, DATABASE_URL: dbUrl('runtime', runtime) };
  start('api', api, [], runtimeEnv);
  await waitReady(
    () =>
      docker(
        [
          'exec',
          id + '-api',
          'wget',
          '-qO-',
          'http://127.0.0.1:3000/api/health',
        ],
        {},
        false,
      ).status === 0,
  );
  const credentials = {
    TEST_PASS: random(),
    LEGACY: 'octd_' + randomBytes(32).toString('base64url'),
  };
  docker(
    ['exec', '-i', ...envKeys(credentials), id + '-api', 'node', '-'],
    credentials,
    true,
    "const db=new (require('@prisma/client').PrismaClient)();(async()=>{await db.employee.create({data:{email:'tls@example.test',firstName:'Test',lastName:'TLS',personalNo:'TLS',role:'HRAdmin',timeModel:'Vollzeit',startDate:new Date(),annualLeaveDays:30,weeklyHours:40,passwordHash:await require('argon2').hash(process.env.TEST_PASS)}});await db.terminal.create({data:{name:'Lab',displayText:'Test',locationLabel:'Lab',enforceGeofence:false,isActive:true,devices:{create:{tokenHash:require('node:crypto').createHash('sha256').update(process.env.LEGACY).digest('hex')}}}});})().finally(()=>db.$disconnect());",
  );
  await internalLinks(caFile, owner);
  phase = 'web';
  start('web', web, []);
  await waitReady(
    () =>
      docker(
        [
          'exec',
          id + '-web',
          'wget',
          '-qO-',
          'http://127.0.0.1:8080/api/health',
        ],
        {},
        false,
      ).status === 0,
  );
  const opts = {
    name: 'localhost',
    authorized: true,
    port: edgePort,
    ca: caFile,
    binary: openssl,
  };
  const edgeEnv = {
    OCW_TLS_PORT: String(edgePort),
    OCW_TLS_HOST: 'localhost',
    OCW_TLS_CLIENTS_APPROVED: 'yes',
    OCW_TLS_PILOT_UNTIL: String(Math.floor(Date.now() / 1000) + 3600),
    OCW_TLS_EXCEPTION_OWNER: 'test',
  };
  const mounts = [
    '-v',
    resolve('ops/tls') + ':/opt/ocw:ro',
    '-v',
    data + ':/run/ocw:ro',
    '--entrypoint',
    'sh',
  ];
  const edgeArgs = ['-p', '127.0.0.1:' + edgePort + ':8443', ...mounts];
  for (const profile of ['pilot', 'strict', 'pilot']) {
    phase = profile + ' edge';
    start('edge', image, edgeArgs, { ...edgeEnv, OCW_TLS_PROFILE: profile }, [
      '/opt/ocw/start.sh',
    ]);
    let failure;
    await waitReady(async () => {
      if (
        docker(
          ['inspect', id + '-edge', '--format', '{{.State.Running}}'],
          {},
          false,
        ).status !== 0
      )
        throw Error('Edge not running');
      return request(edgePort, ca, '/api/health').then(
        (r) => {
          failure = r.status;
          return r.status === 200;
        },
        (e) => {
          failure = e.code;
          return false;
        },
      );
    }).catch((error) => {
      console.warn('Edge health:', failure);
      throw error;
    });
    const status = probe({ ...opts, profile });
    console.log(JSON.stringify(status));
    assert.equal(status.status, 'verified');
    await exportsOverTLS(edgePort, ca, env.ERP_API_KEY, profile);
    if (profile === 'strict') {
      phase = 'HTTPS application contract';
      await contract(edgePort, ca, credentials.TEST_PASS, credentials.LEGACY);
    }
    stop('edge');
  }
  assert.equal(probe({ profile: 'unknown' }).status, 'unverified');
  for (const bad of [
    { OCW_TLS_PROFILE: 'strict', OCW_TLS_CLIENTS_APPROVED: 'no' },
    { OCW_TLS_PROFILE: 'pilot', OCW_TLS_PILOT_UNTIL: '1700000000' },
  ]) {
    const rejected = { ...edgeEnv, ...bad };
    assert.notEqual(
      docker(
        [
          'run',
          '--rm',
          '--pull',
          'never',
          '--network',
          id,
          ...mounts,
          ...envKeys(rejected),
          image,
          '/opt/ocw/start.sh',
        ],
        rejected,
        false,
      ).status,
      0,
    );
  }
  console.log(
    'PASS failed approvals, pilot expiry, strict/classical refusal, rollback to measured pilot',
  );
} finally {
  for (const service of services) docker(['rm', '-f', service], {}, false);
  if (created) docker(['network', 'rm', id, id + '-front'], {}, false);
  await rm(root, { recursive: true, force: true });
}
