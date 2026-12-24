import test from 'node:test';
import { strict as assert } from 'node:assert';
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  verify,
} from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { archiveCommand, archiveProvider } from './terminal-archive.mjs';
import { canonicalEvent, snapshotDigest } from './terminal-audit-chain.mjs';
const binary = process.env.OCW_OPENSSL || 'openssl';
const secret = () => randomBytes(32).toString('base64url');
function append(data, key, id) {
  const row = {
    sequence: String(data.events.length + 1),
    keyVersion: id,
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
    event: 'Booking',
    result: 'SUCCESS',
    method: 'PIN',
    previousHash: data.head.hash,
  };
  row.canonicalPayload = canonicalEvent(row);
  row.hash = createHmac('sha256', key)
    .update(row.previousHash + '\n' + row.canonicalPayload)
    .digest('hex');
  data.head = { sequence: row.sequence, hash: row.hash };
  data.events.push(row);
}
test('missing provider cannot satisfy the archive profile', () => {
  assert.throws(() => archiveProvider({ OCW_OPENSSL: '/absent-ocw-openssl' }));
});
test('offline ML-DSA-65 needs independently trusted, exact signed evidence', async (t) => {
  // The optional provider is not a dependency of the API, PRs or PIN terminals.
  if (!process.env.OCW_TEST_ARCHIVE_PROVIDER) {
    t.skip('explicit offline provider check required');
    return;
  }
  assert.equal(archiveProvider().algorithm, 'ML-DSA-65');
  const work = await mkdtemp(join(tmpdir(), 'archive-lab-'));
  const path = (name) => join(work, name);
  const generate = async (id) => {
    execFileSync(binary, [
      'genpkey',
      '-algorithm',
      'ML-DSA-65',
      '-out',
      path(id + '.key'),
    ]);
    const publicKey = path(id + '.pub');
    execFileSync(binary, [
      'pkey',
      '-in',
      path(id + '.key'),
      '-pubout',
      '-out',
      publicKey,
    ]);
    return {
      id,
      publicKey,
      state: 'active',
      notBefore: '2020-01-01T00:00:00Z',
      notAfter: '2100-01-01T00:00:00Z',
      sha384: createHash('sha384')
        .update(await readFile(publicKey))
        .digest('hex'),
    };
  };
  try {
    const first = await generate('first'),
      second = await generate('second');
    const data = {
      format: 1,
      database: 'openclockwork_test',
      events: [],
      head: { sequence: '0', hash: '0'.repeat(64) },
    };
    const one = secret(),
      two = secret();
    const env = {
      OCW_OPENSSL: binary,
      PATH: process.env.PATH,
      OCW_ARCHIVE_TRUST: path('trust'),
      OCW_EXPECTED_INSTALLATION: randomUUID(),
      OCW_ARCHIVE_PRIVATE_KEY: path('first.key'),
      TERMINAL_AUDIT_KEY: one,
    };
    const trust = {
      format: 1,
      installation: env.OCW_EXPECTED_INSTALLATION,
      database: data.database,
      minimumSequence: '1',
      keys: [first],
    };
    const store = () => writeFile(env.OCW_ARCHIVE_TRUST, JSON.stringify(trust));
    await store();
    const archive = async (name) => {
      const content = JSON.stringify(data) + '\n';
      const anchor = {
        format: 1,
        database: data.database,
        anchoredAt: new Date().toISOString(),
        head: data.head,
        snapshotSha256: snapshotDigest(content),
      };
      await writeFile(path(name + '.json'), content);
      await writeFile(path(name + '.anchor'), JSON.stringify(anchor));
      return [
        path(name + '.json'),
        path(name + '.anchor'),
        path(name + '.proof'),
      ];
    };
    append(data, one, '1');
    const a = await archive('A');
    const evidence = await archiveCommand(env, ['sign', ...a, 'first']);
    const publicEnv = {
      ...env,
      OCW_ARCHIVE_PRIVATE_KEY: undefined,
      TERMINAL_AUDIT_KEY: undefined,
    };
    const signed = await archiveCommand(publicEnv, ['verify', ...a]);
    assert.equal(signed.chain, 'not-checked');
    assert.equal(signed.requiredProfile, false);
    assert.ok((await archiveCommand(env, ['audit', ...a])).requiredProfile);
    assert.deepEqual((await readdir(a[2])).sort(), [
      'manifest.json',
      'signature.bin',
    ]);
    const msg = await readFile(join(a[2], 'manifest.json'));
    const sig = await readFile(join(a[2], 'signature.bin'));
    if (Number(process.versions.node.split('.')[0]) >= 24)
      assert.ok(verify(null, msg, await readFile(first.publicKey), sig));
    assert.ok(!msg.includes(one) && !msg.includes('PRIVATE KEY'));
    await assert.rejects(
      archiveCommand({ ...env, OCW_ARCHIVE_PRIVATE_KEY: path('second.key') }, [
        'sign',
        a[0],
        a[1],
        path('foreign'),
        'first',
      ]),
    );
    await assert.rejects(
      archiveCommand({ ...env, OCW_EXPECTED_INSTALLATION: randomUUID() }, [
        'verify',
        ...a,
      ]),
    );
    await assert.rejects(
      archiveCommand({ ...env, OCW_OPENSSL: '/absent-ocw-openssl' }, [
        'audit',
        ...a,
      ]),
    );
    await assert.rejects(
      archiveCommand({ ...env, TERMINAL_AUDIT_KEY: two }, ['audit', ...a]),
    );
    await assert.rejects(
      archiveCommand(env, ['audit', a[0], a[1], path('absent')]),
    );
    for (const file of [
      a[0],
      a[1],
      join(a[2], 'manifest.json'),
      join(a[2], 'signature.bin'),
    ]) {
      const source = await readFile(file);
      await writeFile(file, Buffer.concat([source, Buffer.from('\n')]));
      await assert.rejects(archiveCommand(publicEnv, ['verify', ...a]));
      await writeFile(file, source);
    }
    const altered = Buffer.from(sig);
    altered[600] ^= 1;
    await writeFile(join(a[2], 'signature.bin'), altered);
    await assert.rejects(archiveCommand(publicEnv, ['verify', ...a]));
    await writeFile(join(a[2], 'signature.bin'), sig);
    append(data, two, '2');
    const b = await archive('B');
    Object.assign(env, {
      TERMINAL_AUDIT_KEY: two,
      TERMINAL_AUDIT_KEY_VERSION: '2',
      TERMINAL_AUDIT_PREVIOUS_KEYS: JSON.stringify({ 1: one }),
    });
    const old = await archiveCommand(env, ['legacy', b[0], a[1]]);
    assert.equal(old.signature, 'absent');
    assert.equal(old.anchor, 'prefix');
    await assert.rejects(archiveCommand(env, ['audit', b[0], a[1], a[2]]));
    await assert.rejects(
      archiveCommand(env, ['sign', b[0], a[1], b[2], 'first']),
    );
    first.state = 'retired';
    trust.keys.push(second);
    await store();
    await assert.rejects(archiveCommand(env, ['audit', ...a]));
    first.retained = [evidence.retention];
    await store();
    assert.equal(
      (await archiveCommand(env, ['audit', ...a])).signature,
      'verified-historical',
    );
    env.OCW_ARCHIVE_PRIVATE_KEY = path('second.key');
    await archiveCommand(env, ['sign', ...b, 'second']);
    assert.ok((await archiveCommand(env, ['audit', ...b])).requiredProfile);
    first.state = 'revoked';
    await store();
    await assert.rejects(archiveCommand(env, ['audit', ...a]));
    trust.minimumSequence = '3';
    await store();
    await assert.rejects(archiveCommand(env, ['verify', ...b]));
    trust.minimumSequence = '1';
    trust.keys = [{ ...first, state: 'active', id: 'second' }];
    await store();
    await assert.rejects(archiveCommand(env, ['verify', ...b]));
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
