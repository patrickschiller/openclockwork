import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  renameSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { policy, origin, repository } from './verify-release-images.mjs';
import { verifyTransfer } from './verify-image-transfer.mjs';

const hash = (s) => 'sha256:' + createHash('sha256').update(s).digest('hex');
function layouts(t) {
  const dir = mkdtempSync(join(tmpdir(), 'oci-transfer-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const version = '2.10.0',
    revision = 'c'.repeat(40);
  const { identity } = policy(version, revision);
  const decision = {
    version,
    revision,
    identity,
    issuer: 'https://token.actions.githubusercontent.com',
    images: {},
  };
  const paths = {};
  for (const component of ['api', 'web']) {
    const base = join(dir, component);
    const layerRoot = join(base, 'blobs', 'sha256');
    mkdirSync(layerRoot, { recursive: true });
    const add = (name, value) => {
      const data = typeof value === 'string' ? value : JSON.stringify(value);
      const digest = hash(data);
      paths[component + name] = join(layerRoot, digest.slice(7));
      writeFileSync(paths[component + name], data);
      return { digest, size: Buffer.byteLength(data) };
    };
    const platform = { os: 'linux', architecture: 'amd64' };
    const labels = {
      'org.opencontainers.image.title': 'OpenClockwork ' + component,
      'org.opencontainers.image.version': version,
      'org.opencontainers.image.revision': revision,
      'org.opencontainers.image.source': origin,
    };
    const config = add('config', { ...platform, config: { Labels: labels } });
    const content = add('layer', 'example ' + component);
    const manifest = add('manifest', {
      schemaVersion: 2,
      config,
      layers: [content],
    });
    const main = { schemaVersion: 2, manifests: [{ ...manifest, platform }] };
    const index = add('index', main);
    writeFileSync(
      join(base, 'oci-layout'),
      JSON.stringify({ imageLayoutVersion: '1.0.0' }),
    );
    writeFileSync(
      join(base, 'index.json'),
      JSON.stringify(
        component === 'web' ? main : { schemaVersion: 2, manifests: [index] },
      ),
    );
    decision.images[component] = {
      image: 'ghcr.io/' + repository + '-' + component,
      component,
      platform: 'linux/amd64',
      index: index.digest,
      manifest: manifest.digest,
    };
  }
  writeFileSync(join(dir, 'pair.json'), JSON.stringify(decision));
  return { dir, paths, digest: hash(JSON.stringify(decision)), decision };
}
test('checks transferred index/manifest/config/layers against the separately authenticated online record, not an offline signature claim', async (t) => {
  const { dir, digest } = layouts(t);
  const result = await verifyTransfer(dir, digest);
  assert.equal(result.images.length, 2);
  assert.ok(result.contentMatchesApprovedReport);
  assert.equal(result.signaturesReverifiedOffline, false);
  await assert.rejects(verifyTransfer(dir, hash('an unrelated approval')));
});
for (const what of [
  'apiindex',
  'webmanifest',
  'apiconfig',
  'weblayer',
  'webroot',
  'missing',
  'symlink',
  'swap',
]) {
  test('unverified transfer: ' + what, async (t) => {
    const { dir, paths, digest } = layouts(t);
    if (what === 'webroot') writeFileSync(join(dir, 'web', 'index.json'), '{}');
    else if (what === 'swap') renameSync(paths.apilayer, paths.weblayer);
    else if (what === 'symlink') {
      renameSync(paths.apilayer, paths.apilayer + '.tmp');
      symlinkSync(paths.apilayer + '.tmp', paths.apilayer);
    } else if (what === 'missing') rmSync(paths.apilayer);
    else writeFileSync(paths[what], 'changed');
    await assert.rejects(verifyTransfer(dir, digest));
  });
}
