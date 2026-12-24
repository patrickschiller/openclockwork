// Release-only entry point: never run from a pull request or local build.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  components,
  describe,
  execute,
  origin,
  policy,
  repository,
  provenance,
  verifyPair,
} from './verify-release-images.mjs';

function sign(pins, source) {
  const dir = mkdtempSync(join(tmpdir(), 'release-evidence-'));
  const invocation =
    origin +
    '/actions/runs/' +
    process.env.GITHUB_RUN_ID +
    '/attempts/' +
    process.env.GITHUB_RUN_ATTEMPT;
  try {
    for (const component of components) {
      const subject = describe(component, pins[component], source);
      const target = subject.image + '@' + subject.manifest;
      const inventory = JSON.parse(
        execute('syft', [
          'scan',
          'registry:' + target,
          '-q',
          '-o',
          'spdx-json',
          '--source-name',
          target,
        ]),
      );
      assert.ok(inventory.packages?.length);
      // The exact name, rather than a tool-specific sanitized filename, binds the inventory to the platform.
      inventory.name = target;
      const build = join(dir, component + '-provenance.json');
      const sbom = join(dir, component + '-spdx.json');
      writeFileSync(
        build,
        JSON.stringify(provenance(subject, source, invocation)),
        { flag: 'wx' },
      );
      writeFileSync(sbom, JSON.stringify(inventory), { flag: 'wx' });
      for (const digest of [subject.index, subject.manifest]) {
        const ref = subject.image + '@' + digest;
        execute('cosign', ['sign', '--yes', ref]);
        for (const [kind, path] of [
          ['slsaprovenance1', build],
          ['spdxjson', sbom],
        ]) {
          execute('cosign', [
            'attest',
            '--yes',
            '--predicate',
            path,
            '--type',
            kind,
            ref,
          ]);
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const accept =
  'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json';
const request = (url, options) =>
  fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    ...options,
  });
async function registry(image) {
  const name = image.slice('ghcr.io/'.length);
  const scope = encodeURIComponent('repository:' + name + ':pull,push');
  const auth =
    'Basic ' +
    Buffer.from(
      process.env.GITHUB_ACTOR + ':' + process.env.GHCR_TOKEN,
    ).toString('base64');
  const reply = await request(
    'https://ghcr.io/token?service=ghcr.io&scope=' + scope,
    { headers: { Authorization: auth } },
  );
  assert.equal(reply.status, 200);
  const token = (await reply.json()).token;
  assert.ok(token);
  const url = 'https://ghcr.io/v2/' + name + '/manifests/';
  return (ref, options = {}) =>
    request(url + ref, {
      ...options,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: accept,
        ...options.headers,
      },
    });
}
const hash = (bytes) =>
  'sha256:' + createHash('sha256').update(bytes).digest('hex');
async function absent(call, version, expected) {
  const r = await call(version);
  if (r.status === 404) {
    const body = await r.json();
    assert.equal(
      body.errors?.[0]?.code,
      'MANIFEST_UNKNOWN',
      'Not a confirmed unused tag',
    );
    return true;
  }
  assert.equal(r.status, 200, 'Cannot establish tag state');
  assert.equal(
    hash(Buffer.from(await r.arrayBuffer())),
    expected,
    'Refusing to overwrite an existing version',
  );
  return false;
}
// Publication is serialized in CI. Registry ACLs must prevent other publishing
// principals. OCI does not offer a transaction spanning two repositories.
export async function promote(pair, getRegistry = registry) {
  const operations = [];
  for (const component of components) {
    const { index, image } = pair.images[component];
    const call = await getRegistry(image);
    const r = await call(index);
    assert.equal(r.status, 200);
    const bytes = Buffer.from(await r.arrayBuffer());
    assert.equal(hash(bytes), index);
    const mediaType = r.headers.get('content-type')?.split(';')[0];
    assert.ok(accept.split(', ').includes(mediaType));
    await absent(call, pair.version, index);
    operations.push(async () => {
      if (await absent(call, pair.version, index)) {
        const published = await call(pair.version, {
          method: 'PUT',
          body: bytes,
          headers: { 'Content-Type': mediaType, 'If-None-Match': '*' },
        });
        assert.equal(published.status, 201);
        assert.equal(published.headers.get('docker-content-digest'), index);
      }
      assert.equal(await absent(call, pair.version, index), false);
    });
  }
  for (const apply of operations) await apply();
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const {
    GITHUB_REF: ref,
    GITHUB_REPOSITORY: repo,
    GITHUB_SHA: commit,
    GITHUB_EVENT_NAME: event,
    GITHUB_WORKFLOW_REF: workflow,
    GITHUB_ACTIONS: ci,
    API_DIGEST: api,
    WEB_DIGEST: web,
  } = process.env;
  const source = policy(ref?.slice(11), commit);
  assert.equal(ci, 'true');
  assert.equal(repo, repository);
  assert.equal(event, 'push');
  assert.equal(source.ref, ref);
  assert.equal('https://github.com/' + workflow, source.identity);
  const pins = { api, web };
  if (process.argv[2] === 'sign') sign(pins, source);
  else if (process.argv[2] === 'promote') {
    const candidate = verifyPair(source.version, commit, pins, {
      candidate: true,
    });
    await promote(candidate);
    console.log(
      JSON.stringify(verifyPair(source.version, commit, pins), null, 2),
    );
  } else throw Error('Unsupported release step');
}
