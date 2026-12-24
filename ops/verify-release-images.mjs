// Standalone trusted verifier. No repository dependencies, keys or downloaded scripts.
// Cosign enforces certificate, identity, subject integrity and transparency-log policy.
// We additionally bind both OCI subjects to the same approved source, version and builder.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { strict as assert } from 'node:assert';

export const repository = 'patrickschiller/openclockwork';
export const origin = 'https://github.com/' + repository;
const workflow = origin + '/.github/workflows/release.yml';
const issuer = 'https://token.actions.githubusercontent.com';
const platform = 'linux/amd64';
const digestPattern = /^sha256:[a-f0-9]{64}$/;
export const components = ['api', 'web'];

export function policy(version, revision) {
  assert.match(version, /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  const [major, minor] = version.split('.').map(Number);
  assert.ok(
    major > 2 || (major === 2 && minor >= 10),
    'Pre-signing releases require an independently recorded previous digest',
  );
  assert.match(revision, /^[0-9a-f]{40}$/);
  const ref = 'refs/tags/v' + version;
  return { version, revision, ref, identity: workflow + '@' + ref };
}

export function execute(tool, args) {
  return execFileSync(tool, args, {
    encoding: 'utf8',
    timeout: 180000,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}
function inspect(subject, format, run) {
  return JSON.parse(
    run('docker', [
      'buildx',
      'imagetools',
      'inspect',
      '--format',
      '{{json .' + format + '}}',
      subject,
    ]),
  );
}
export function describe(component, digest, source, run = execute) {
  assert.ok(components.includes(component));
  assert.match(digest, digestPattern);
  const image = 'ghcr.io/' + repository + '-' + component;
  const index = inspect(image + '@' + digest, 'Manifest', run);
  assert.equal(index.digest, digest, 'Index resolution changed');
  assert.ok(Array.isArray(index.manifests));
  const targets = index.manifests.filter(
    (m) =>
      m.platform?.architecture !== 'unknown' || m.platform?.os !== 'unknown',
  );
  assert.equal(targets.length, 1, 'Exactly one supported image is required');
  assert.equal(targets[0].platform?.os, 'linux');
  assert.equal(targets[0].platform?.architecture, 'amd64');
  const manifest = targets[0].digest;
  assert.match(manifest, digestPattern);
  assert.notEqual(manifest, digest);
  const config = inspect(image + '@' + manifest, 'Image', run);
  assert.equal(config.os, 'linux');
  assert.equal(config.architecture, 'amd64');
  const labels = config.config.Labels;
  for (const [label, expected] of Object.entries({
    version: source.version,
    revision: source.revision,
    source: origin,
    title: 'OpenClockwork ' + component,
  })) {
    assert.equal(
      labels['org.opencontainers.image.' + label],
      expected,
      'OCI label: ' + label,
    );
  }
  return { component, image, platform, index: digest, manifest };
}
export function provenance(subject, source, invocation) {
  return {
    buildDefinition: {
      buildType: workflow + '#docker-buildx-v1',
      externalParameters: { repository: origin, ref: source.ref, ...subject },
      resolvedDependencies: [
        {
          uri: 'git+' + origin + '.git@' + source.ref,
          digest: { gitCommit: source.revision },
        },
      ],
    },
    runDetails: {
      builder: { id: source.identity },
      metadata: { invocationId: invocation },
    },
  };
}
function identities(source) {
  return [
    '--certificate-identity',
    source.identity,
    '--certificate-oidc-issuer',
    issuer,
    '--certificate-github-workflow-repository',
    repository,
    '--certificate-github-workflow-sha',
    source.revision,
    '--certificate-github-workflow-ref',
    source.ref,
    '--certificate-github-workflow-trigger',
    'push',
  ];
}
function statements(raw) {
  assert.ok(raw.trim(), 'Empty Cosign result');
  return raw
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const envelope = JSON.parse(line);
      assert.equal(envelope.payloadType, 'application/vnd.in-toto+json');
      assert.ok(envelope.signatures?.length);
      return JSON.parse(
        Buffer.from(envelope.payload, 'base64').toString('utf8'),
      );
    });
}
function verifySubject(subject, digest, source, run) {
  const flags = identities(source);
  const ref = subject.image + '@' + digest;
  const signatures = JSON.parse(
    run('cosign', ['verify', ...flags, '--output', 'json', ref]),
  );
  assert.ok(Array.isArray(signatures) && signatures.length);
  for (const item of signatures) {
    assert.equal(item.critical.image['docker-manifest-digest'], digest);
    assert.ok(
      [subject.image, ref].includes(item.critical.identity['docker-reference']),
    );
  }
  for (const [kind, type] of [
    ['slsaprovenance1', 'https://slsa.dev/provenance/v1'],
    ['spdxjson', 'https://spdx.dev/Document'],
  ]) {
    const raw = run('cosign', [
      'verify-attestation',
      ...flags,
      '--type',
      kind,
      ref,
    ]);
    const records = statements(raw);
    assert.ok(records.length);
    for (const stmt of records) {
      assert.ok(
        [
          'https://in-toto.io/Statement/v0.1',
          'https://in-toto.io/Statement/v1',
        ].includes(stmt._type),
      );
      assert.equal(stmt.predicateType, type);
      assert.deepEqual(stmt.subject, [
        { name: subject.image, digest: { sha256: digest.slice(7) } },
      ]);
      const evidence = stmt.predicate;
      if (kind === 'slsaprovenance1') {
        const id = evidence.runDetails.metadata.invocationId;
        assert.match(
          id,
          /^https:\/\/github\.com\/patrickschiller\/openclockwork\/actions\/runs\/[1-9]\d*\/attempts\/[1-9]\d*$/,
        );
        const wanted = provenance(subject, source, id);
        assert.equal(
          evidence.runDetails.builder.id,
          wanted.runDetails.builder.id,
        );
        assert.deepEqual(evidence.buildDefinition, wanted.buildDefinition);
      } else {
        assert.match(evidence.spdxVersion, /^SPDX-2\.[23]$/);
        assert.equal(evidence.SPDXID, 'SPDXRef-DOCUMENT');
        assert.equal(evidence.name, subject.image + '@' + subject.manifest);
        assert.ok(
          Array.isArray(evidence.packages) &&
            evidence.packages.some((p) => p.name && p.SPDXID && p.versionInfo),
          'Missing component inventory',
        );
      }
    }
  }
}

export function verifyPair(version, revision, pins = {}, options = {}) {
  const source = policy(version, revision);
  const run = options.run ?? execute;
  const tagged = options.candidate !== true;
  const result = {
    version,
    revision,
    identity: source.identity,
    issuer,
    images: {},
  };
  for (const component of components) {
    const image = 'ghcr.io/' + repository + '-' + component;
    const digest = tagged
      ? inspect(image + ':' + version, 'Manifest', run).digest
      : pins[component];
    if (pins[component] !== undefined)
      assert.equal(digest, pins[component], 'Changed image tag: ' + component);
    const subject = describe(component, digest, source, run);
    for (const d of [digest, subject.manifest])
      verifySubject(subject, d, source, run);
    result.images[component] = subject;
  }
  assert.notEqual(result.images.api.index, result.images.web.index);
  assert.notEqual(result.images.api.manifest, result.images.web.manifest);
  if (tagged)
    for (const { image, index } of Object.values(result.images)) {
      assert.equal(
        inspect(image + ':' + version, 'Manifest', run).digest,
        index,
        'Image tag moved during verification',
      );
    }
  return result;
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    assert.ok([4, 6].includes(process.argv.length));
    const [version, revision, api, web] = process.argv.slice(2);
    console.log(
      JSON.stringify(verifyPair(version, revision, { api, web }), null, 2),
    );
  } catch {
    console.error(
      'Release NOT verified. Check exact version, trusted commit, both index pins, registry, Cosign identity and evidence. Keep the last known good pair.',
    );
    process.exitCode = 1;
  }
}
