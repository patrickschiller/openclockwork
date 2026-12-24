// Compare an air-gapped OCI transfer with an independently authenticated
// online decision. This tool neither accepts tags nor establishes trust in
// the decision itself. It never contacts a registry or executes image code.
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  components,
  repository,
  origin,
  policy,
} from './verify-release-images.mjs';

const pattern = /^sha256:[0-9a-f]{64}$/;
async function checked(path, descriptor, parse = true) {
  // Read only regular local files; never dereference external OCI URLs.
  const fp = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await fp.stat();
    assert.ok(stat.isFile() && stat.nlink === 1);
    if (descriptor?.size !== undefined)
      assert.equal(stat.size, descriptor.size);
    if (parse) assert.ok(stat.size <= 16 * 1024 * 1024);
    const hash = createHash('sha256');
    const data = [];
    let size = 0;
    for await (const chunk of fp.createReadStream({ autoClose: false })) {
      size += chunk.length;
      assert.ok(size <= stat.size);
      hash.update(chunk);
      if (parse) data.push(chunk);
    }
    assert.equal(size, stat.size);
    const digest = 'sha256:' + hash.digest('hex');
    if (descriptor) assert.equal(digest, descriptor.digest);
    return {
      digest,
      size,
      json: parse ? JSON.parse(Buffer.concat(data).toString('utf8')) : null,
    };
  } finally {
    await fp.close();
  }
}

async function checkLayout(dir, image, decision) {
  for (const path of [dir, join(dir, 'blobs'), join(dir, 'blobs', 'sha256')]) {
    assert.ok((await lstat(path)).isDirectory());
  }
  async function blob(desc, parse = true) {
    assert.match(desc.digest, pattern);
    assert.ok(Number.isSafeInteger(desc.size) && desc.size >= 0);
    assert.ok(!desc.urls && !desc.data);
    return (
      await checked(
        join(dir, 'blobs', 'sha256', desc.digest.slice(7)),
        desc,
        parse,
      )
    ).json;
  }
  const header = await checked(join(dir, 'oci-layout'));
  assert.equal(header.json.imageLayoutVersion, '1.0.0');
  const root = await checked(join(dir, 'index.json'));
  let index = root.json;
  assert.equal(index.schemaVersion, 2);
  if (root.digest !== image.index) {
    assert.equal(index.manifests.length, 1);
    const main = index.manifests[0];
    assert.equal(main.digest, image.index);
    index = await blob(main);
  }
  assert.equal(index.schemaVersion, 2);
  assert.ok(Array.isArray(index.manifests) && index.manifests.length > 0);
  let targets = 0;
  let layers = 0;
  for (const entry of index.manifests) {
    const manifest = await blob(entry);
    assert.equal(manifest.schemaVersion, 2);
    assert.ok(Array.isArray(manifest.layers) && manifest.layers.length > 0);
    const config = await blob(manifest.config);
    for (const layer of manifest.layers) {
      await blob(layer, false);
      layers++;
    }
    if (
      entry.platform?.os === 'unknown' &&
      entry.platform?.architecture === 'unknown'
    ) {
      // BuildKit attestation images are in the signed index but not runnable.
      assert.notEqual(entry.digest, image.manifest);
      continue;
    }
    targets++;
    assert.equal(entry.digest, image.manifest);
    for (const platform of [entry.platform, config]) {
      assert.equal(platform.os, 'linux');
      assert.equal(platform.architecture, 'amd64');
    }
    const labels = config.config.Labels;
    for (const [key, value] of Object.entries({
      source: origin,
      revision: decision.revision,
      version: decision.version,
      title: 'OpenClockwork ' + image.component,
    })) {
      assert.equal(labels['org.opencontainers.image.' + key], value);
    }
  }
  assert.equal(targets, 1);
  return {
    image: image.image,
    index: image.index,
    manifest: image.manifest,
    layers,
  };
}

export async function verifyTransfer(root, approvedReportDigest) {
  assert.match(approvedReportDigest, pattern);
  assert.ok((await lstat(root)).isDirectory());
  const { json: decision } = await checked(join(root, 'pair.json'), {
    digest: approvedReportDigest,
  });
  const expected = policy(decision.version, decision.revision);
  assert.equal(decision.identity, expected.identity);
  assert.equal(decision.issuer, 'https://token.actions.githubusercontent.com');
  assert.deepEqual(Object.keys(decision.images).sort(), [...components].sort());
  const images = [];
  const digests = new Set();
  for (const component of components) {
    const image = decision.images[component];
    assert.equal(image.component, component);
    assert.equal(image.platform, 'linux/amd64');
    assert.equal(image.image, 'ghcr.io/' + repository + '-' + component);
    for (const digest of [image.index, image.manifest]) {
      assert.match(digest, pattern);
      assert.ok(!digests.has(digest));
      digests.add(digest);
    }
    images.push(await checkLayout(join(root, component), image, decision));
  }
  return {
    contentMatchesApprovedReport: true,
    signaturesReverifiedOffline: false,
    version: decision.version,
    revision: decision.revision,
    images,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    assert.equal(process.argv.length, 4);
    console.log(
      JSON.stringify(
        await verifyTransfer(resolve(process.argv[2]), process.argv[3]),
        null,
        2,
      ),
    );
  } catch {
    console.error(
      'Image transfer NOT verified. Keep the last known good pair. Use the independent approval hash, not a checksum from the transfer.',
    );
    process.exitCode = 1;
  }
}
