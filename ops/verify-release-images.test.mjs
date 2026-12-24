import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  origin,
  policy,
  provenance,
  verifyPair,
} from './verify-release-images.mjs';
import { promote } from './release-proof.mjs';

const version = '2.10.0';
const revision = '1'.repeat(40);
const digest = (c) => 'sha256:' + c.repeat(64);
const pins = { api: digest('a'), web: digest('b') };
const hardware = { api: digest('c'), web: digest('d') };
const identity =
  'https://github.com/patrickschiller/openclockwork/.github/workflows/release.yml@refs/tags/v2.10.0';
const issuer = 'https://token.actions.githubusercontent.com';
const invocation = origin + '/actions/runs/3124/attempts/1';

function fixture(change = '') {
  let count = 0,
    tags = 0;
  function run(binary, args) {
    const ref = args.at(-1);
    const component = ref.includes('-api') ? 'api' : 'web';
    const image = 'ghcr.io/patrickschiller/openclockwork-' + component;
    const manifest = hardware[component],
      index = pins[component];
    const d = ref.split('@')[1];
    const subject = {
      image,
      component,
      index,
      manifest,
      platform: 'linux/amd64',
    };
    const altered = component === 'web';
    if (binary === 'docker') {
      if (!d) {
        tags++;
        return JSON.stringify({
          digest:
            altered && (change === 'tag' || (change === 'race' && tags > 2))
              ? digest('e')
              : index,
        });
      }
      if (args[4] === '{{json .Manifest}}')
        return JSON.stringify({
          digest: index,
          manifests: [
            {
              digest: manifest,
              platform: {
                architecture:
                  altered && change === 'architecture' ? 'arm64' : 'amd64',
                os: 'linux',
              },
            },
            {
              digest: digest('9'),
              platform: { architecture: 'unknown', os: 'unknown' },
            },
          ],
        });
      return JSON.stringify({
        os: 'linux',
        architecture: 'amd64',
        config: {
          Labels: {
            'org.opencontainers.image.title': 'OpenClockwork ' + component,
            'org.opencontainers.image.version': version,
            'org.opencontainers.image.revision': revision,
            'org.opencontainers.image.source':
              altered && change === 'source' ? 'https://example.test' : origin,
          },
        },
      });
    }
    assert.equal(binary, 'cosign');
    count++;
    // Simulate the CLI trust boundary, never skip it in the actual executable.
    const expected = {
      '--certificate-identity': identity,
      '--certificate-oidc-issuer': issuer,
      '--certificate-github-workflow-repository':
        'patrickschiller/openclockwork',
      '--certificate-github-workflow-ref': 'refs/tags/v2.10.0',
      '--certificate-github-workflow-sha': revision,
      '--certificate-github-workflow-trigger': 'push',
    };
    for (const [k, v] of Object.entries(expected)) {
      const signer = altered && change === k ? 'wrong' : v;
      if (args.indexOf(k) < 1 || args[args.indexOf(k) + 1] !== signer)
        throw Error('Identity not verified: ' + k);
    }
    if (args[0] === 'verify') {
      if (altered && change === 'unsigned') throw Error('unsigned');
      return JSON.stringify([
        {
          critical: {
            image: { 'docker-manifest-digest': d },
            identity: { 'docker-reference': image },
          },
        },
      ]);
    }
    assert.equal(args[0], 'verify-attestation');
    const build = args[args.indexOf('--type') + 1] === 'slsaprovenance1';
    if (altered && change === 'missing' && !build && d === manifest) return '';
    const evidence = build
      ? provenance(subject, policy(version, revision), invocation)
      : {
          spdxVersion: 'SPDX-2.3',
          name: image + '@' + manifest,
          SPDXID: 'SPDXRef-DOCUMENT',
          packages: [
            {
              name: 'example',
              SPDXID: 'SPDXRef-example',
              versionInfo: '0.0.1',
            },
          ],
        };
    if (altered && build) {
      if (change === 'builder') evidence.runDetails.builder.id = 'wrong';
      if (change === 'commit')
        evidence.buildDefinition.resolvedDependencies[0].digest.gitCommit =
          '0'.repeat(40);
      if (change === 'platform')
        evidence.buildDefinition.externalParameters.manifest = index;
    } else if (altered) {
      if (change === 'sbom') evidence.packages = [];
      if (change === 'swapped') evidence.name = image + '@' + index;
    }
    const stmt = {
      _type: 'https://in-toto.io/Statement/v0.1',
      predicate: evidence,
      predicateType: build
        ? 'https://slsa.dev/provenance/v1'
        : 'https://spdx.dev/Document',
      subject: [
        {
          name: image,
          digest: {
            sha256:
              altered && change === 'subject' ? index.slice(7) : d.slice(7),
          },
        },
      ],
    };
    return JSON.stringify({
      payloadType: 'application/vnd.in-toto+json',
      payload: Buffer.from(JSON.stringify(stmt)).toString('base64'),
      signatures: [{ sig: 'synthetic' }],
    });
  }
  return { run, total: () => count };
}
test('checks both indices and both linux/amd64 manifests with 12 distinct signature/attestation checks', () => {
  const io = fixture();
  const report = verifyPair(version, revision, pins, io);
  assert.equal(io.total(), 12);
  for (const name of ['api', 'web']) {
    assert.equal(report.images[name].index, pins[name]);
    assert.equal(report.images[name].manifest, hardware[name]);
  }
  assert.throws(() => policy('2.9.0', revision));
  assert.throws(() => policy('2.10.0-rc.3', revision));
});
for (const what of [
  'source',
  'architecture',
  'unsigned',
  'subject',
  'builder',
  'platform',
  'commit',
  'missing',
  'swapped',
  'sbom',
  'race',
  'tag',
  '--certificate-identity',
  '--certificate-oidc-issuer',
  '--certificate-github-workflow-repository',
  '--certificate-github-workflow-ref',
  '--certificate-github-workflow-sha',
  '--certificate-github-workflow-trigger',
]) {
  test('refuses incomplete or mismatched pair: ' + what, () =>
    assert.throws(() => verifyPair(version, revision, pins, fixture(what))),
  );
}
test('immutable publication: checks both first, refuses drift/ambiguous errors and never updates an existing tag', async () => {
  for (const scenario of ['occupied', 'unavailable', 'fresh', 'retry']) {
    const writes = [];
    const images = {};
    const registries = {};
    for (const name of ['api', 'web']) {
      const bytes = Buffer.from('index:' + name);
      const index =
        'sha256:' + createHash('sha256').update(bytes).digest('hex');
      images[name] = { image: name, index };
      let published = scenario === 'retry';
      registries[name] = async (ref, options) => {
        if (ref === index)
          return new Response(bytes, {
            headers: {
              'content-type': 'application/vnd.oci.image.index.v1+json',
            },
          });
        assert.equal(ref, version);
        if (options) {
          assert.equal(options.headers['If-None-Match'], '*');
          writes.push(name);
          published = true;
          return new Response(null, {
            status: 201,
            headers: { 'docker-content-digest': index },
          });
        }
        if (published) return new Response(bytes);
        if (name === 'web' && scenario === 'occupied')
          return new Response('someone else');
        if (name === 'web' && scenario === 'unavailable')
          return new Response(null, { status: 503 });
        return Response.json(
          { errors: [{ code: 'MANIFEST_UNKNOWN' }] },
          { status: 404 },
        );
      };
    }
    const gate = () => promote({ version, images }, (name) => registries[name]);
    if (['occupied', 'unavailable'].includes(scenario))
      await assert.rejects(gate);
    else await gate();
    assert.deepEqual(writes, scenario === 'fresh' ? ['api', 'web'] : []);
  }
});
test('release-only workflow pins actions, excludes latest and scopes OIDC to the dedicated job', () => {
  const src = readFileSync(
    new URL('../.github/workflows/release.yml', import.meta.url),
    'utf8',
  );
  assert.match(src, /on:\s+push:\s+tags:/);
  assert.doesNotMatch(src, /pull_request|:latest\b|type=raw,value=latest/);
  assert.equal(src.match(/id-token: write/g)?.length, 1);
  assert.ok(
    src
      .split('  sign-images:')[1]
      .split('  verify-and-promote:')[0]
      .includes('id-token: write'),
  );
  for (const match of src.matchAll(/uses: ([^ \n]+)/g))
    assert.match(match[1], /@[0-9a-f]{40}$/);
});
