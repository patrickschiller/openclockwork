# Verify API and web as one release

For stable releases starting with 2.10.0, fail closed. A semantic tag, a green
check on a commit, the labels in an image, or a successful pull is **not**
sufficient. Do not start either service if only one image is verified. Record
both approved digests and the trusted source revision before the maintenance
window. Image signatures are conventional keyless Sigstore signatures, not
ML-DSA archive signatures and not encryption.

## Connected verification

Use a previously trusted copy of `ops/verify-release-images.mjs`, Node 20+,
Docker Buildx, and a separately verified installation of Cosign 3.1.7 with its
independent Sigstore trust roots. Do not run scripts supplied by an untrusted
mirror. Determine the full, lower-case, 40-character **commit** of the
approved annotated tag (not its tag-object ID) in a trusted checkout. Compare
it to your change approval, then run, on the verification host:

```sh
version=2.10.0
revision=$(git rev-parse "v$version^{commit}")
node ops/verify-release-images.mjs "$version" "$revision" > pair.json &&
  jq -r '.images[] | .image + "@" + .index' pair.json
```

This command is for an **actually published** release. Empty output, errors
and unexpected changes block the update. Compare the output with the
approved release record. On repeat, supply both previously recorded index
digests as the third and fourth arguments (API, web). Otherwise the first
run discovers the current mapping; it cannot tell you if a prior mapping
changed. The verifier checks the live tags again at the end. Use just the two
approved `image@sha256:…` references as `OPENCLOCKWORK_API_IMAGE` and
`OPENCLOCKWORK_WEB_IMAGE`, not floating tags. Confirm the effective Compose
images with `docker compose --env-file .env.prod -f docker-compose.prod.yml config --images`.
Repeat verification immediately before use; pull by digest. Keep the report
outside the installation, protected against modification.

The verifier expects one linux/amd64 platform per index. For the API and web,
both the index **and** the actual platform manifest must pass Cosign signature,
SLSA v1 provenance and SPDX JSON verification. The signed platform inventory
covers this one runtime image; the index is not itself a second filesystem.
It checks the exact issuer `https://token.actions.githubusercontent.com`,
repository `patrickschiller/openclockwork`, push, tag ref, SHA, and workflow
`https://github.com/patrickschiller/openclockwork/.github/workflows/release.yml@refs/tags/v<version>`.
The build definition records the source commit, invocation and platform pair.
This is a workflow assertion, **not** a claim of independent reproducibility,
a SLSA certification, vulnerability freedom or support for other platforms.
See [Cosign verification](https://docs.sigstore.dev/cosign/verifying/verify/)
and [SLSA provenance](https://slsa.dev/spec/v1.0/provenance).

## Offline, mirrors, and local builds

- Before disconnecting, verify online. Export both indices, their manifests,
  blobs and proofs (including certificates, signed attestations, inclusion
  evidence and timestamps). For example use `cosign save --dir <separate-path> <image>@<digest>`
  for **each** subject and a digest-preserving OCI export. Test that the
  chosen registry and transport preserve referrers. A Docker image tar alone
  does not carry the full proof, and a rewritten index is a different subject.
- Approve the exact export checksums and pair report via a separate trusted
  channel. Keep the offline verifier, verified roots and current revocation
  decisions independent of the media. Check the checksums in isolation and
  verify the digest of each imported OCI object and its dependencies. Use
  Cosign local-image verification with an independently supplied trusted root
  for signatures and both attestation types, with the **same** issuer, identity,
  SHA and predicate constraints. A local signature check alone is not the
  complete online pair verifier. If the offline tool cannot reproduce all
  checks, require an independently authenticated online report bound to the
  exact exported bytes and digests, or mark **unverified** and stop. No
  disconnected fallback is selected automatically.
- For a mirror verify the originals first, resolve the mirror's index **and**
  platform references and compare all four immutable digests. Pin the mirror
  paths by the identical index digests. If the mirror changes or rebuilds
  content it needs its own review, trusted publisher and build policy. Never
  relabel local results as upstream signatures. A local build, synthetic
  fixture, or CI candidate is not an approved release.

### Rehearse a transfer without contacting a registry

An authorized verification host can separately approve the hash of its
**successful** online pair report and the transport checksums of the four
proof archives. Deliver these approvals out-of-band. Use read-only, isolated
media. Preserve both OCI layouts as `transfer/api` and `transfer/web`, and the
exact original report as `transfer/pair.json`. Do not unpack an untrusted
archive on the application host. From trusted tooling, with the **independently
received** SHA-256 of that report (including the `sha256:` prefix), run:

```sh
node ops/verify-image-transfer.mjs transfer "$APPROVED_PAIR_SHA256"
```

This checks all reachable manifest, configuration and layer bytes of both
approved indices, not tags, filenames or a transport-generated replacement
index. It requires regular files, excludes foreign layers and refuses partial
transfers. An outer OCI index may refer to exactly one unchanged original
index. Preserve the release exporter's explicit
`oci-mediatypes=true,oci-artifact=false` and `provenance: mode=min`. This
keeps BuildKit evidence as additional manifests with separate config blobs.
The offline format deliberately rejects URLs and inline descriptor data,
including an embedded empty configuration. An [OCI artifact-mode
attestation](https://docs.docker.com/build/metadata/attestations/#oci-artifact-format)
may include that representation even when the runnable image is identical.
Do not rewrite the transferred descriptors or the signed index to accommodate
another format. Stop and use an approved, compatible build.
The explicit `signaturesReverifiedOffline: false` means this is an
integrity check **against a previously authorized online verification**, not
a fresh check of certificates, logs or revocations. Do not invent a report,
compute the approval hash from the received media, or accept an expired
approval. Without trustworthy approval, evidence archives or byte-preserving
import, stop. After import recheck the deployed registry's index and platform
digests and launch only by those index pins; ignore any other content.

## Last pre-signing reference

For a previously approved 2.9.0 restore **only**, compare against your own
escrow record and the following observed public references (source commit
`917fd786ce1e407d5bddb830290c6badcde4c0e9`). These are *not* newly signed
artifacts and not permission to downgrade a migrated database.

| ghcr.io/patrickschiller/ | Index digest | linux/amd64 manifest |
| --- | --- | --- |
| openclockwork-api | `sha256:f6891f2519558f4b5814a02212d9ee3b3853908c53a58cb97c4455d9efd00f4a` | `sha256:6833deb8238a0e06b4303f4c65be0c0767bc1a22dda2123c15b672f5beb15062` |
| openclockwork-web | `sha256:156495a12dffa9605663a0c3c5a815d6a5d8f4d64b71214c51c3b28655238b4f` | `sha256:ad57a747b4bacd296d424ab4538e1d2fddae41e39fbd286cda3b228293c97ab1` |

Inspect the archived references, for example with
`docker buildx imagetools inspect --format '{{json .Manifest}}' "<image>@<index>"`,
and check the platform image's version/revision against the record. Follow
[the complete restore plan](../UPGRADING.md); never disable verification of a
new release to recover an old one.
