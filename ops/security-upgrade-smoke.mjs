// Real Docker images, synthetic accounts only. No caller-supplied DB, host,
// volume, registry token or production config. Neither project nor host ports
// are reused. The legacy schema and API are provided by the original images.
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { io } from 'socket.io-client';
import { chromium } from '@playwright/test';

const pg =
  'postgres:16-alpine@sha256:aa6cb33cf4c19c765cefcf48d96176258800870a9a1e930ad126200f9d825139';
const legacy = {
  api: 'ghcr.io/patrickschiller/openclockwork-api@sha256:f6891f2519558f4b5814a02212d9ee3b3853908c53a58cb97c4455d9efd00f4a',
  web: 'ghcr.io/patrickschiller/openclockwork-web@sha256:156495a12dffa9605663a0c3c5a815d6a5d8f4d64b71214c51c3b28655238b4f',
};
const candidate = {
  api: process.env.OCW_TEST_API_IMAGE,
  web: process.env.OCW_TEST_WEB_IMAGE,
};
const backup = process.env.OCW_TEST_BACKUP_IMAGE;
const random = () => randomBytes(32).toString('base64url');
const hash = (data) => createHash('sha384').update(data).digest('hex');
const appPath = '/app/data/attachments';
const secretKeys = [
  'JWT_SECRET',
  'TERMINAL_QR_SECRET',
  'ERP_API_KEY',
  'CRON_API_KEY',
];
const testFile = Buffer.from(
  '%PDF-1.4\n% Synthetic upgrade fixture\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
);
const email = 'owner@example.invalid';
let step = 'initial checks';

function docker(args, { env = {}, input, allowed = false } = {}) {
  const r = spawnSync('docker', args, {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    input,
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (!allowed && r.status !== 0)
    throw Error(
      'Local container operation failed at ' +
        step +
        ' (' +
        args[0] +
        ', status ' +
        r.status +
        ')',
    );
  return r;
}
const output = (args, opts) => docker(args, opts).stdout.trim();
const variables = (env) => Object.keys(env).flatMap((name) => ['-e', name]);
async function wait(check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await delay(350);
  }
  throw Error('Readiness timeout: ' + step);
}
function immutable(image) {
  return image.includes('@')
    ? image.split('@')[1]
    : output(['image', 'inspect', '--format', '{{.Id}}', image]);
}
for (const tag of [candidate.api, candidate.web, backup])
  assert.match(tag, /^[a-z0-9][a-z0-9._-]*:[a-z0-9._-]+$/);
assert.match(
  output(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']),
  /^unix:\/\//,
);
for (const img of [
  ...Object.values(legacy),
  ...Object.values(candidate),
  pg,
  backup,
]) {
  const id = output(['image', 'inspect', '--format', '{{.Id}}', img]);
  assert.match(id, /^sha256:[a-f0-9]{64}$/);
  if (Object.values(legacy).includes(img)) {
    assert.equal(
      output([
        'image',
        'inspect',
        '--format',
        '{{index .Config.Labels "org.opencontainers.image.revision"}}',
        img,
      ]),
      '917fd786ce1e407d5bddb830290c6badcde4c0e9',
    );
  }
}
async function run(profile) {
  const prefix = 'ocw-upgrade-' + randomBytes(8).toString('hex');
  const pin = profile === 'pin',
    solo = profile === 'solo';
  const network = prefix + '-local',
    recovery = prefix + '-recovery';
  const volumes = [],
    networks = [],
    services = new Set();
  const containers = (name) => prefix + '-' + name;
  const volume = (name) => prefix + '-' + name;
  const dbName = 'openclockwork_test_' + profile;
  const restoredName = 'openclockwork_test_restore_' + profile;
  const owner = random(),
    restricted = random(),
    password = random();
  const keys = Object.fromEntries(secretKeys.map((k) => [k, random()]));
  if (pin)
    Object.assign(keys, {
      TERMINAL_AUDIT_KEY: random(),
      TERMINAL_PIN_PEPPER: random(),
    });
  const base = {
    ...keys,
    TERMINAL_CHALLENGE_TTL_SECONDS: '60',
    API_CORS_ORIGINS: 'https://demo.example.test',
    TZ: 'Europe/Berlin',
    ATTACHMENTS_DIR: appPath,
  };
  const source = (restore = false) =>
    'postgresql://owner:' +
    owner +
    '@' +
    (restore ? 'ocw-restore-db' : 'db') +
    ':5432/' +
    (restore ? restoredName : dbName) +
    '?schema=public';
  const appUrl = (restore = false) =>
    source(restore).replace('owner:' + owner, 'runtime:' + restricted);
  const admin = {
    ...base,
    DATABASE_URL: source(),
    TERMINAL_RUNTIME_DB_ROLE: 'runtime',
    TERMINAL_RUNTIME_DB_PASSWORD: restricted,
  };
  const operator = {
    ...base,
    DATABASE_URL: source(),
    OCW_WEB_VERSION: '2.10.0',
    OCW_RUNTIME_ROLE: 'runtime',
  };
  const mounted = (name, readOnly = false) => [
    '-v',
    volume(name) + ':' + appPath + (readOnly ? ':ro' : ''),
  ];
  const platform = (img) =>
    Object.values(legacy).includes(img) ? ['--platform', 'linux/amd64'] : [];
  let origin;
  function once(img, env, cmd, opts = {}) {
    const { net = network, args = [], input, allowed = false } = opts;
    return docker(
      [
        'run',
        '--rm',
        '--pull',
        'never',
        ...platform(img),
        '--network',
        net,
        ...variables(env),
        ...args,
        img,
        ...cmd,
      ],
      { env, input, allowed },
    );
  }
  function start(name, img, env, args = [], net = network) {
    docker(
      [
        'run',
        '-d',
        '--pull',
        'never',
        '--name',
        containers(name),
        ...platform(img),
        '--network',
        net,
        '--network-alias',
        name,
        ...variables(env),
        ...args,
        img,
      ],
      { env },
    );
    services.add(name);
  }
  function stop(name) {
    if (services.has(name)) {
      docker(['rm', '-f', containers(name)]);
      services.delete(name);
    }
  }
  async function database(restore = false) {
    const name = restore ? 'ocw-restore-db' : 'db';
    start(
      name,
      pg,
      {
        POSTGRES_USER: 'owner',
        POSTGRES_PASSWORD: owner,
        POSTGRES_DB: restore ? restoredName : dbName,
      },
      ['--tmpfs', '/var/lib/postgresql/data'],
      restore ? recovery : network,
    );
    await wait(
      () =>
        docker(
          [
            'exec',
            containers(name),
            'pg_isready',
            '-h',
            '127.0.0.1',
            '-U',
            'owner',
            '-d',
            restore ? restoredName : dbName,
          ],
          { allowed: true },
        ).status === 0,
    );
  }
  function sql(input, restore = false) {
    return output(
      [
        'exec',
        '-i',
        containers(restore ? 'ocw-restore-db' : 'db'),
        'psql',
        '-X',
        '--set=ON_ERROR_STOP=on',
        '-qAt',
        '-U',
        'owner',
        '-d',
        restore ? restoredName : dbName,
      ],
      { input },
    );
  }
  function state(restore = false) {
    // Hash only inside the test process. Compare ALL original columns,
    // excluding only the new profile fields in the affected tables.
    return hash(
      sql(
        [
          [
            'Employee',
            ['mfaConfirmedAt', 'recoveryRequired', 'recoveryVerifiedAt'],
          ],
          ['EmployeeLeaveAllowance'],
          ['Project'],
          ['Activity'],
          ['Request'],
          ['RequestEvent'],
          ['TimeEntry'],
          ['TimeEntryAudit'],
          ['InstallationBranding'],
          ['InstallationSettings'],
          ['ShiftPlan'],
          ['ShiftPlanAssignment'],
          ['RequestAttachment', ['kekVersion', 'storageFormat', 'wrappedKey']],
          ['Terminal'],
          ['TerminalCredential'],
          ['TerminalAuditEvent'],
          [
            'TerminalDevice',
            ['cookieOnly', 'pendingTokenHash', 'pendingExpiresAt'],
          ],
        ]
          .map(
            ([table, extra = []]) =>
              'SELECT jsonb_agg(to_jsonb(t)' +
              extra.map((col) => " - '" + col + "'").join('') +
              ' ORDER BY id) FROM "' +
              table +
              '" t;',
          )
          .join('\n'),
        restore,
      ),
    );
  }
  function snapshot() {
    const dump = output([
      'exec',
      containers('db'),
      'pg_dump',
      '--no-acl',
      '--no-owner',
      '-U',
      'owner',
      dbName,
    ]).replace(/^\\(?:un)?restrict .*$/gm, '');
    const files = once(
      candidate.api,
      {},
      [
        'sh',
        '-ec',
        'cd ' + appPath + '; find . -type f -exec sha384sum {} \\; | sort',
      ],
      { args: mounted('source', true) },
    );
    return hash(dump + '\n' + files.stdout);
  }
  function security(env, options = [], exit = 0, command = 'preflight') {
    const r = once(
      candidate.api,
      env,
      ['node', '--import', 'tsx', 'ops/security.ts', command, ...options],
      {
        args: [
          ...mounted('source', true),
          '--read-only',
          '--tmpfs',
          '/tmp:rw,noexec,nosuid,nodev,size=16m',
        ],
        allowed: true,
      },
    );
    for (const value of [
      ...Object.values(keys),
      owner,
      restricted,
      password,
      email,
      'test-file.pdf',
      'postgresql:',
    ]) {
      assert.ok(
        !(r.stdout + r.stderr).includes(value),
        'Private value found in report',
      );
    }
    assert.equal(r.status, exit, step + ': ' + command);
    return r.status === 1 ? undefined : JSON.parse(r.stdout);
  }
  async function application(images, env, restored = false) {
    const net = restored ? recovery : network;
    const apiId = restored ? 'restored-api' : 'api',
      webId = restored ? 'restored-web' : 'web';
    start(
      apiId,
      images.api,
      env,
      [
        ...mounted(restored ? 'restored' : 'source'),
        ...(restored ? ['--network-alias', 'api'] : []),
      ],
      net,
    );
    await wait(
      () =>
        docker(
          [
            'exec',
            containers(apiId),
            'wget',
            '-qO-',
            'http://127.0.0.1:3000/api/health',
          ],
          { allowed: true },
        ).status === 0,
    );
    start(webId, images.web, {}, ['-p', '127.0.0.1::8080'], net);
    origin = 'http://' + output(['port', containers(webId), '8080/tcp']);
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
    await wait(() =>
      fetch(origin + '/api/health').then(
        (v) => v.ok,
        () => false,
      ),
    );
    const health = await request('health');
    assert.equal(health.version, images === legacy ? '2.9.0' : '2.10.0');
    assert.ok((await fetch(origin + '/')).ok);
  }
  function halt() {
    stop('peer');
    stop('web');
    stop('api');
    stop('restored-web');
    stop('restored-api');
  }
  async function request(
    path,
    {
      method = 'GET',
      data,
      token,
      headers = {},
      status = 200,
      bytes = false,
      endpoint = origin,
    } = {},
  ) {
    const reqHeaders = {
      ...headers,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    };
    const body =
      data instanceof FormData
        ? data
        : data !== undefined
          ? JSON.stringify(data)
          : undefined;
    if (typeof body === 'string')
      reqHeaders['Content-Type'] = 'application/json';
    const response = await fetch(endpoint + '/api/' + path, {
      method,
      headers: reqHeaders,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    assert.equal(
      response.status,
      status,
      step + ': ' + method + ' ' + path.split('/')[0],
    );
    if (bytes) return Buffer.from(await response.arrayBuffer());
    const raw = await response.text();
    return raw ? JSON.parse(raw) : null;
  }
  const post = (path, data, token, status = 201, endpoint = origin) =>
    request(path, { method: 'POST', data, token, status, endpoint });
  const login = () => post('auth/login', { email, password }, null, 200);
  const exportERP = (key = base.ERP_API_KEY, status = 200) =>
    request('erp/timeentries', { headers: { 'X-Api-Key': key }, status });
  const cron = (key = base.CRON_API_KEY, status = 200) =>
    request('cron/expire-carryovers', {
      method: 'POST',
      headers: { 'X-Cron-Key': key },
      status,
    });
  const auth = (token, status = 200) => request('auth/me', { token, status });
  const download = async (id, token) =>
    assert.ok(
      testFile.equals(
        await request('attachments/' + id, { token, bytes: true }),
      ),
    );
  const paired = (code, endpoint) =>
    post(
      'terminals/pair',
      { pairingCode: code, deviceName: 'Synthetic browser' },
      undefined,
      201,
      endpoint,
    );
  const kiosk = (token) => request('terminals/kiosk', { token });
  const challenge = async (token) =>
    (await post('terminals/kiosk/challenge', {}, token)).payload;
  const identify = async (device, code, status = 201, endpoint = origin) =>
    post(
      'terminals/kiosk/identify',
      {
        method: 'PIN',
        challengePayload: await challenge(device),
        personalNo: 'EMP',
        pin: code,
      },
      device,
      status,
      endpoint,
    );
  const migrate = (img) =>
    once(img, admin, [
      'sh',
      '-ec',
      './node_modules/.bin/prisma migrate deploy' +
        (pin || img === candidate.api
          ? ' && node ops/configure-terminal-runtime.mjs'
          : ''),
    ]);
  const initDir = (name) =>
    once(candidate.api, {}, ['true'], { args: mounted(name) });
  const backupPath = '/app/data/audit';
  const archiveArgs = ['-v', volume('escrow') + ':' + backupPath];
  const receipt = backupPath + '/receipts/v290.json';
  const envBackup = {
    ...base,
    DATABASE_URL: source(),
    RESTIC_REPOSITORY: backupPath + '/repo',
    RESTIC_PASSWORD_FILE: backupPath + '/pw',
    OCW_KEY_ESCROW_ID: 'escrow-v290',
    OCW_PRIVATE_CONFIG_ID: 'private-v290',
    OCW_SOURCE_VERSION: '2.9.0',
    OCW_API_DIGEST: immutable(legacy.api),
    OCW_WEB_DIGEST: immutable(legacy.web),
    OCW_DB_DIGEST: immutable(pg),
    ...(pin
      ? {
          OCW_RUNTIME_ROLE: 'runtime',
          OCW_AUDIT_ANCHOR: backupPath + '/anchor',
        }
      : {}),
  };
  const audit = (mode, file, anchor, env = base) =>
    once(
      candidate.api,
      { ...env, DATABASE_URL: source() },
      [
        'node',
        'ops/terminal-audit.mjs',
        mode,
        backupPath + '/' + file,
        ...(anchor ? [backupPath + '/' + anchor] : []),
      ],
      { args: archiveArgs },
    );
  async function restore() {
    step = profile + ' isolated restore';
    await database(true);
    if (pin)
      sql(
        "CREATE ROLE runtime LOGIN PASSWORD '" +
          restricted +
          "' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;",
        true,
      );
    const db = source(true);
    const env = { ...envBackup, DATABASE_URL: db, E2E_DATABASE_URL: db };
    const r = once(
      backup,
      env,
      ['restore', receipt, '--isolated', '--keys-restored'],
      { net: recovery, args: [...mounted('restored'), ...archiveArgs] },
    );
    assert.ok(JSON.parse(r.stdout).isolatedRestore);
  }

  // A tab loaded from the genuine 2.9 image before maintenance can keep
  // its JavaScript after cutover. Forward only its API calls; do not mock,
  // patch or replace the old bundle, responses or container version gates.
  let socket, browser, oldTab;
  async function keepTab() {
    const initial = origin;
    browser = await chromium.launch();
    oldTab = await browser.newPage({
      locale: 'de-DE',
      serviceWorkers: 'block',
    });
    oldTab.setDefaultTimeout(12000);
    await oldTab.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== initial) return route.abort();
      if (origin !== initial && url.pathname.startsWith('/api/')) {
        const response = await route.fetch({
          url: origin + url.pathname + url.search,
          maxRedirects: 0,
        });
        return route.fulfill({ response });
      }
      return route.continue();
    });
    oldTab.on('pageerror', (error) =>
      console.warn('2.9 client error', error.name),
    );
    await oldTab.goto(initial);
    await oldTab.locator('#email').waitFor();
    assert.equal(
      await oldTab.evaluate(
        async () => (await (await fetch('/api/health')).json()).version,
      ),
      '2.9.0',
    );
  }
  async function useTab() {
    assert.equal(
      await oldTab.evaluate(
        async () => (await (await fetch('/api/health')).json()).version,
      ),
      '2.10.0',
    );
    await oldTab.locator('#email').fill(email);
    await oldTab.locator('#password').fill(password);
    const response = oldTab.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/auth/login',
    );
    await oldTab.locator('button[type=submit]').click();
    assert.equal((await response).status(), 200);
    await oldTab.waitForFunction(() =>
      ['accessToken', 'refreshToken', 'user'].every(
        (k) => !!localStorage.getItem('openclockwork.' + k),
      ),
    );
    const account = oldTab.getByRole('button', { name: 'Kontomenü öffnen' });
    await account.click();
    const logout = oldTab.waitForResponse(
      (r) => new URL(r.url()).pathname === '/api/auth/logout',
    );
    await oldTab.getByText('Abmelden', { exact: true }).click();
    assert.ok((await logout).ok());
    await oldTab.waitForFunction(() =>
      ['accessToken', 'refreshToken', 'user'].every(
        (k) => !localStorage.getItem('openclockwork.' + k),
      ),
    );
    await browser.close();
    browser = undefined;
    console.log(
      'PASS team: unmodified 2.9.0 JavaScript retained through maintenance, 2.10.0 compatibility login, profile and logout',
    );
  }
  try {
    step = profile + ' resources';
    const subnet =
      '10.' + (180 + (randomBytes(1)[0] % 50)) + '.' + randomBytes(1)[0] + '.';
    for (const [id, n] of [
      [network, 0],
      [recovery, 32],
    ]) {
      docker(['network', 'create', '--subnet', subnet + n + '/27', id]);
      networks.push(id);
    }
    for (const name of ['source', 'restored', 'escrow']) {
      const id = volume(name);
      assert.notEqual(
        docker(['volume', 'inspect', id], { allowed: true }).status,
        0,
      );
      docker(['volume', 'create', id]);
      volumes.push(id);
      initDir(name);
    }
    await database();
    step = profile + ' empty preflight';
    const blank = snapshot();
    const empty = security(operator);
    assert.equal(empty.source, 'empty');
    assert.equal(empty.activation, 'blocked');
    assert.equal(empty.checks.proxyTLS, 'unverified');
    assert.equal(snapshot(), blank);
    step = profile + ' install original release';
    migrate(legacy.api);
    const previousEnv = { ...base, DATABASE_URL: pin ? appUrl() : source() };
    await application(legacy, previousEnv);
    step = profile + ' seed';
    const seedEnv = {
      LAB_SOLO: solo ? 'true' : 'false',
      LAB_PW: password,
      LAB_EMAIL: email,
    };
    const seed = output(
      ['exec', '-i', ...variables(seedEnv), containers('api'), 'node', '-'],
      {
        env: seedEnv,
        input: String.raw`
const db=new (require('@prisma/client').PrismaClient)({log:[]});
const solo=process.env.LAB_SOLO==='true';
(async()=>{
  const common={firstName:'Synthetic',lastName:'Lab',timeModel:'Vollzeit',startDate:new Date('2024-01-01'),annualLeaveDays:28,weeklyHours:40,overtimeOpeningBalanceMinutes:17};
  const user=await db.employee.create({data:{...common,personalNo:'TEST',email:process.env.LAB_EMAIL,role:'HRAdmin',
    passwordHash:await require('bcrypt').hash(process.env.LAB_PW,10)}});
  const employeeId=user.id;
  const settings={mode:solo?'Solo':'Team',ownerEmployeeId:solo?employeeId:null,setupCompleted:true,quantityCaptureEnabled:true};
  await db.installationSettings.upsert({where:{id:1},create:settings,update:settings});
  if(solo)await db.soloPolicy.create({data:{employeeId,effectiveFrom:new Date('2024-01-01')}});
  const branding={name:'Test clock',accent:'#447799'};
  await db.installationBranding.upsert({where:{id:1},create:branding,update:branding});
  const project=await db.project.create({data:{name:'Example',code:'UPGRADE'}});
  const activity=await db.activity.create({data:{name:'Fixture',projectId:project.id,quantityUnit:'parts'}});
  await db.activity.create({data:{name:'Removal example',projectId:project.id}});
  const closed=await db.timeEntry.create({data:{employeeId,status:'Approved',quantity:7,quantityUnit:'parts',projectId:project.id,
    activityId:activity.id,clockIn:new Date(Date.now()-10_800_000),clockOut:new Date(Date.now()-7_200_000)}});
  await db.timeEntryAudit.create({data:{timeEntryId:closed.id,actorId:employeeId,action:'create',after:{revision:0}}});
  await db.timeEntry.create({data:{employeeId,clockIn:new Date(Date.now()-60_000)}});
  let request,other;
  if(!solo){
    other=await db.employee.create({data:{...common,personalNo:'EMP',role:'Employee'}});
    await db.employeeLeaveAllowance.create({data:{employeeId:other.id,year:2026,baseDays:28,carryOverDays:2}});
    const weekStart=new Date('2026-03-16');
    await db.shiftPlan.create({data:{weekStart,name:'Test shifts',status:'Active',revision:1,rows:[],
      assignments:{create:{employeeId:other.id,validFrom:weekStart,validUntil:new Date('2026-03-22'),snapshot:{label:'test'}}}}});
    request=await db.request.create({data:{employeeId,type:'SpecialLeave',status:'Submitted',workflowState:'PendingManager',
      from:new Date('2026-04-15'),to:new Date('2026-04-15'),calculatedDays:1,reason:'Synthetic document'}});
  }
  console.log(JSON.stringify({employeeId,request:request?.id,other:other?.id}));
})().finally(()=>db.$disconnect());
`,
      },
    );
    const ids = JSON.parse(seed);
    const legacyUser = await login();
    const token = legacyUser.accessToken;
    const tokenHeader = (jwt) =>
      JSON.parse(Buffer.from(jwt.split('.')[0], 'base64url'));
    assert.equal(tokenHeader(token).kid, undefined);
    let device, pinValue, attachment, erpBefore, terminalId;
    if (!solo) {
      const form = new FormData();
      form.set(
        'file',
        new Blob([testFile], { type: 'application/pdf' }),
        'test-file.pdf',
      );
      attachment = (
        await post('requests/' + ids.request + '/attachments', form, token)
      ).id;
      await download(attachment, token);
      if (pin)
        pinValue = (
          await post(
            'employees/' + ids.other + '/terminal-credentials/pin/reset',
            {},
            token,
          )
        ).pin;
      terminalId = (
        await post(
          'terminals',
          {
            name: 'Clock',
            displayText: 'Synthetic',
            locationLabel: 'Lab',
            allowedAuthMethods: pin ? ['QR', 'PIN'] : ['QR'],
            timeZone: 'Europe/Berlin',
            enforceGeofence: false,
            isActive: true,
          },
          token,
        )
      ).id;
      const ticket = await post(
        'terminals/' + terminalId + '/pairing',
        {},
        token,
      );
      device = (await paired(ticket.pairingCode)).deviceToken;
      await kiosk(device);
      erpBefore = await exportERP();
      assert.ok(erpBefore.length);
      await cron();
    }
    step = profile + ' backup';
    halt();
    const before = state();
    if (pin) {
      audit('export', 'old.json');
      audit('anchor', 'old.json', 'anchor');
      assert.notEqual(sql('SELECT count(*) FROM "TerminalAuditEvent";'), '0');
    }
    once(
      backup,
      envBackup,
      [
        '-ec',
        'umask 077; mkdir -p /app/data/audit/repo /app/data/audit/receipts; node -e "process.stdout.write(require(\'node:crypto\').randomBytes(32).toString(\'hex\'))" > "$RESTIC_PASSWORD_FILE"; restic --no-cache init',
      ],
      { args: [...archiveArgs, '--entrypoint', 'sh'] },
    );
    once(
      backup,
      envBackup,
      ['create', receipt, '--writers-stopped', '--keys-escrowed'],
      { args: [...mounted('source', true), ...archiveArgs] },
    );
    await restore();
    assert.equal(state(true), before);
    await application(
      legacy,
      { ...base, DATABASE_URL: pin ? appUrl(true) : source(true) },
      true,
    );
    const restored = await login();
    if (!solo) await download(attachment, restored.accessToken);
    if (profile === 'team') await keepTab();
    else halt();
    console.log(
      'PASS ' +
        profile +
        ' real 2.9.0 images, read-only empty DB, encrypted set, isolated rehearsal and version-matched login',
    );
    step = profile + ' baseline checks';
    const initial = snapshot();
    const report = security(operator);
    assert.equal(report.source, '2.9 schema');
    assert.equal(report.pending.length, 2);
    assert.equal(report.files.plain, solo ? 0 : 1);
    assert.equal(report.activation, 'blocked');
    assert.equal(report.checks.restore, 'unverified');
    assert.ok(
      security({ ...operator, ERP_API_KEY: 'obsolete' }, []).warnings.includes(
        'erp',
      ),
    );
    security({ ...operator, OCW_WEB_VERSION: '2.9.0' }, [], 2);
    security({ ...operator, JWT_SECRET_FILE: '/unmounted' }, [], 1);
    assert.equal(initial, snapshot(), 'Preflight changed the source');
    assert.equal(state(), before);
    step = profile + ' additive upgrade';
    migrate(candidate.api);
    assert.equal(state(), before, 'Unmodified 2.9 fields after migration');
    assert.equal(
      sql(
        'SELECT count(*) FROM "RequestAttachment" WHERE "storageFormat"=\'plain-v1\';',
      ),
      solo ? '0' : '1',
    );
    assert.equal(
      security(operator, ['--restore-tested', '--require-activation']).checks
        .protectedRole,
      'ready',
    );
    const runtime = { ...base, DATABASE_URL: appUrl() };
    await application(candidate, runtime);
    assert.equal(
      (await request('auth/browser/profile')).protectedBrowser,
      false,
    );
    await auth(token);
    const firstNew = await post(
      'auth/refresh',
      { refreshToken: legacyUser.refreshToken },
      null,
      200,
    );
    assert.equal(tokenHeader(firstNew.accessToken).kid, '1');
    assert.equal(tokenHeader(firstNew.refreshToken).kid, '1');
    const current = (await login()).accessToken;
    assert.equal(
      sql(
        'SELECT left("passwordHash",10) FROM "Employee" WHERE "personalNo"=\'TEST\';',
      ),
      '$argon2id$',
    );
    if (oldTab) {
      await useTab();
      stop('restored-web');
      stop('restored-api');
    }
    let liveQr, pairing;
    if (!solo) {
      await download(attachment, current);
      assert.deepEqual(await exportERP(), erpBefore);
      await cron();
      assert.equal(
        sql(
          'SELECT count(*) FROM "Employee" WHERE email IS NULL AND "passwordHash" IS NULL;',
        ),
        '1',
      );
      if (pin) await identify(device, pinValue);
      liveQr = (await kiosk(device)).challenge;
      // Use a separate terminal so creating the pending code cannot revoke the paired one.
      const id = (
        await post(
          'terminals',
          {
            name: 'Other',
            displayText: 'Other',
            locationLabel: 'Lab',
            timeZone: 'Europe/Berlin',
            enforceGeofence: false,
            isActive: true,
          },
          current,
        )
      ).id;
      pairing = await post('terminals/' + id + '/pairing', {}, current);
    }
    console.log(
      'PASS ' +
        profile +
        ' unchanged snapshots, health, profile, legacy no-kid bearer, refresh and bcrypt migration',
    );
    halt();

    step = profile + ' hardening';
    const next = {
      ...base,
      OCW_HARDEN_KEYS: 'true',
      OCW_STRONG_PASSWORDS: 'true',
      OCW_ENCRYPT_ATTACHMENTS: 'true',
      ATTACHMENT_KEK: random(),
      OCW_RESTRICTED_RUNTIME: 'true',
      ...(pin ? { OCW_ARCHIVED_AUDIT_IDS: '1' } : {}),
    };
    const future = {};
    const until = new Date(Date.now() + 3600000).toISOString();
    for (const [purpose, value] of Object.entries(keys)) {
      delete next[purpose];
      future[purpose] = random();
      const old = {
        id: '1',
        value,
        state: 'previous',
        ...(!['TERMINAL_AUDIT_KEY', 'TERMINAL_PIN_PEPPER'].includes(purpose)
          ? { until }
          : {}),
      };
      next[purpose + '_RING'] = JSON.stringify([
        old,
        { id: '2', value: future[purpose], state: 'active' },
      ]);
    }
    const operate = (env) => ({
      ...env,
      DATABASE_URL: source(),
      OCW_RUNTIME_ROLE: 'runtime',
      OCW_WEB_VERSION: '2.10.0',
    });
    const flags = ['--writers-stopped', '--restore-tested'];
    security(operate(next), flags, 0, 'activate');
    security(operate({ ...next, ATTACHMENT_KEK: random() }), [], 2);
    security(operate({ ...next, OCW_STRONG_PASSWORDS: undefined }), [], 2);
    const hardened = { ...next, DATABASE_URL: appUrl() };
    const files = (op) =>
      once(
        candidate.api,
        operate(next),
        [
          'node',
          '--import',
          'tsx',
          'ops/attachments.ts',
          op,
          '--batch=2',
          ...flags,
        ],
        { args: mounted('source') },
      );
    if (!solo) {
      files('migrate');
      assert.equal(
        sql('SELECT "storageFormat" FROM "RequestAttachment";'),
        'aes256gcm-kw-v1',
      );
      assert.equal(JSON.parse(files('migrate').stdout).processed, 0);
    }
    const invalid = once(candidate.api, runtime, ['node', 'dist/main.js'], {
      args: mounted('source'),
      allowed: true,
    });
    assert.ok(
      invalid.status !== null && invalid.status !== 0,
      'Old profile must not start',
    );
    await application(candidate, hardened);
    step = profile + ' rotation';
    await auth(current);
    const rotated = await post(
      'auth/refresh',
      { refreshToken: firstNew.refreshToken },
      null,
      200,
    );
    assert.equal(tokenHeader(rotated.accessToken).kid, '2');
    assert.equal((await request('auth/browser/profile')).strongPasswords, true);
    if (!solo) {
      assert.deepEqual(await exportERP(), erpBefore);
      assert.deepEqual(await exportERP(future.ERP_API_KEY), erpBefore);
      await exportERP(future.CRON_API_KEY, 401);
      await cron();
      await cron(future.CRON_API_KEY);
      await cron(future.ERP_API_KEY, 401);
      await download(attachment, rotated.accessToken);
      await kiosk(device);
      let peer = origin;
      if (pin) {
        start('peer', candidate.api, hardened, [
          ...mounted('source'),
          '-p',
          '127.0.0.1::3000',
        ]);
        peer = 'http://' + output(['port', containers('peer'), '3000/tcp']);
        assert.match(peer, /^http:\/\/127\.0\.0\.1:\d+$/);
        await wait(() =>
          fetch(peer + '/api/health').then(
            (v) => v.ok,
            () => false,
          ),
        );
        await request('terminals/kiosk', { token: device, endpoint: peer });
      }
      assert.ok((await paired(pairing.pairingCode, peer)).deviceToken);
      assert.ok(
        Date.parse(liveQr.expiresAt) > Date.now(),
        'Pre-switch QR must still be live for this check',
      );
      const qr = await post(
        'terminals/scan',
        { qrPayload: liveQr.payload },
        rotated.accessToken,
        201,
        peer,
      );
      assert.equal(qr.action, 'clock-out');
      if (pin) {
        const id = await identify(device, pinValue, 201, peer);
        const booked = await post(
          'terminals/kiosk/book',
          { grant: id.grant, action: 'clock-in' },
          device,
        );
        assert.equal(booked.code, 'TERMINAL_BOOKED');
        assert.equal(
          sql(
            'SELECT "keyVersion" FROM "TerminalAuditEvent" ORDER BY sequence DESC LIMIT 1;',
          ),
          '2',
        );
        const replacement = await post(
          'employees/' + ids.other + '/terminal-credentials/pin/reset',
          {},
          rotated.accessToken,
        );
        await identify(device, pinValue, 401, peer);
        await identify(device, replacement.pin, 201, peer);
        assert.equal(
          sql('SELECT "pepperVersion" FROM "TerminalCredential";'),
          '2',
        );
        audit('export', 'after.json', null, next);
        audit('verify', 'after.json', 'anchor', next);
        audit('anchor', 'after.json', 'new-anchor', next);
        const oldWithLatest = once(
          candidate.api,
          { ...next, DATABASE_URL: source() },
          [
            'node',
            'ops/terminal-audit.mjs',
            'verify',
            backupPath + '/old.json',
            backupPath + '/new-anchor',
          ],
          { args: archiveArgs, allowed: true },
        );
        assert.ok(oldWithLatest.status !== null && oldWithLatest.status !== 0);
        console.log(
          'PASS pin both API replicas: active device, previous QR, pairing and PIN, HR reset, new audit key and external anchor',
        );
      }
    }
    const oldFamily = rotated.accessToken;
    const revoked = { ...next };
    for (const k of [
      'JWT_SECRET',
      'ERP_API_KEY',
      'CRON_API_KEY',
      'TERMINAL_QR_SECRET',
    ]) {
      revoked[k + '_RING'] = JSON.stringify([
        { id: '1', state: 'revoked' },
        { id: '2', state: 'active', value: future[k] },
      ]);
    }
    step = profile + ' incident';
    socket = io(origin, {
      transports: ['websocket'],
      auth: { token: oldFamily },
      reconnection: false,
      timeout: 6000,
    });
    await wait(() => socket.connected);
    await delay(400);
    assert.ok(socket.connected);
    // No writers. The remaining idle replica must fail closed on revision change.
    security(operate(revoked), flags, 1, 'activate');
    security(operate(revoked), [...flags, '--incident'], 0, 'activate');
    await request('health', { status: 503 });
    await wait(() => !socket.connected);
    halt();
    await application(candidate, { ...revoked, DATABASE_URL: appUrl() });
    await auth(oldFamily, 401);
    await post(
      'auth/refresh',
      { refreshToken: rotated.refreshToken },
      null,
      401,
    );
    if (!solo) {
      await exportERP(base.ERP_API_KEY, 401);
      await cron(base.CRON_API_KEY, 401);
      await kiosk(device);
    }
    const renewed = (await login()).accessToken;
    if (!solo) {
      await download(attachment, renewed);
      await request('attachments/' + attachment, {
        method: 'DELETE',
        token: renewed,
        status: 204,
      });
    }
    halt();
    console.log(
      'PASS ' +
        profile +
        ' versioned cutover, re-authentication, incident and stale replicas',
    );
    step = profile + ' return to 2.9';
    // Simulate post-cutover changes. Their presence requires a human
    // reconciliation, not automatic promotion of the restored environment.
    sql('UPDATE "Employee" SET "isActive"=false WHERE "personalNo"=\'TEST\';');
    once(candidate.api, { DATABASE_URL: source() }, [
      'node',
      '-e',
      `
      const db=new (require('@prisma/client').PrismaClient)({log:[]});
      (async()=>{
        const {id:employeeId}=await db.employee.findFirstOrThrow({where:{personalNo:'TEST'}});
        await db.timeEntry.create({data:{employeeId,status:'Approved',clockIn:new Date('2024-01-03T08:00Z'),clockOut:new Date('2024-01-03T09:00Z')}});
        await db.activity.deleteMany({where:{name:'Removal example'}});
      })().finally(()=>db.$disconnect());
    `,
    ]);
    const compare = (query, recent, recovered) => {
      assert.equal(sql(query), recent);
      assert.equal(sql(query, true), recovered);
    };
    compare(
      'SELECT count(*) FROM "TimeEntry" WHERE "clockIn"=TIMESTAMP \'2024-01-03 08:00:00\';',
      '1',
      '0',
    );
    compare('SELECT count(*) FROM "Employee" WHERE NOT "isActive";', '1', '0');
    compare(
      'SELECT count(*) FROM "Activity" WHERE name=\'Removal example\';',
      '0',
      '1',
    );
    if (!solo) compare('SELECT count(*) FROM "RequestAttachment";', '0', '1');
    assert.notEqual(state(), before);
    assert.equal(state(true), before);
    assert.notEqual(
      sql('SELECT count(*) FROM "AuthSession" WHERE "revokedAt" IS NOT NULL;'),
      '0',
    );
    if (pin)
      assert.notEqual(
        sql('SELECT count(*) FROM "TerminalAuditEvent";'),
        sql('SELECT count(*) FROM "TerminalAuditEvent";', true),
      );
    await application(
      legacy,
      { ...base, DATABASE_URL: pin ? appUrl(true) : source(true) },
      true,
    );
    if (!solo) {
      const restoredSession = await login();
      await download(attachment, restoredSession.accessToken);
      await kiosk(device);
      if (pin) await identify(device, pinValue);
    } else await login();
    halt();
    console.log(
      'PASS ' +
        profile +
        ' isolated return to old image pair; later bookings, blocks and deletions flagged, no promotion',
    );
  } finally {
    socket?.close();
    await browser?.close();
    for (const name of services)
      docker(['rm', '-f', containers(name)], { allowed: true });
    for (const id of networks) docker(['network', 'rm', id], { allowed: true });
    for (const id of volumes) docker(['volume', 'rm', id], { allowed: true });
  }
}
const profiles = ['solo', 'team', 'pin'];
const selected = process.env.OCW_TEST_UPGRADE_PROFILE;
if (selected) assert.ok(profiles.includes(selected));
for (const profile of selected ? [selected] : profiles) await run(profile);
