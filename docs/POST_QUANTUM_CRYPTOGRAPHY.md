# Post-quantum cryptography in OpenClockwork

[Deutsch](POST_QUANTUM_CRYPTOGRAPHY.de.md) · [Install](INSTALLATION.md) · [Upgrade from 2.9.0](../UPGRADING.md#required-for-2100)

**An engineering reference for open-source projects · 2.10.0**

Suppose an employee sends HR a supporting document. How does it get
there? Who can read a copy of the stored file? Years later, how can an
independent reviewer check a particular terminal audit export? These are
different questions. Each calls for different keys, access rights and tests.

OpenClockwork supports two **optional** post-quantum mechanisms: hybrid
key agreement in TLS 1.3 and digital signatures for selected terminal audit
archives. That does not make the entire installation quantum-safe. This is
a guide to the implementation, not a certification or a measurement of any
particular deployment.

## 1. Decisions at a glance

| Process | Mechanism | Purpose | Effect of upgrading |
| --- | --- | --- | --- |
| HTTPS, WSS, ERP over HTTPS | X25519 + ML-KEM-768 | Establish shared key material for the connection | Existing proxy stays in control; check each connection |
| Traffic | Negotiated TLS record protection, e.g. AES-GCM | Confidentiality and integrity of records | No mandatory switch to one cipher suite |
| Uploaded documents | AES-256-GCM and AES-256-KW | Protect a file and manage its data key separately | Opt in; migrate old objects separately |
| Backups | Encrypted restic repository | Bind a PostgreSQL backup to the corresponding files and recovery evidence | Operator procedure, not a built-in schedule |
| Passwords and PINs | Argon2id; PINs also use HMAC-SHA-256 preprocessing | Store verifiers, not recoverable credentials | New passwords immediately; eligible bcrypt records after successful login |
| Personal sign-in | WebAuthn with user verification | Verify control and authorization of a registered passkey | Optional second factor in addition to a password |
| Sessions and kiosks | HS256, random tokens, purpose-bound HMAC proofs | Check, renew and revoke authorization | Activate the protected browser profile separately |
| Live terminal audit | HMAC-SHA-256 chain and external anchor | Check ordering and agreement with a recorded state | Existing chain is preserved |
| Frozen audit export | ML-DSA-65 over a defined manifest | Public verification without sharing a secret MAC key | Separate, optional offline step |
| API and web images | OCI digests, Cosign, provenance and SPDX | Check the publishing identity and contents of the pair | Conventional supply-chain protection, not ML-DSA image signing |

The two post-quantum additions are in **key agreement** and **archive
signing**. A signature does not hide a document. A password hash is not a
file encryption key.

## 2. Establish the connection: X25519MLKEM768

### Why start here?

Traffic can be recorded today. For records with a long confidentiality
lifetime, it matters whether a future advance could make recorded sessions
readable. That is why the reference profile changes **key agreement**.
ML stands for *module lattice*, not machine learning. A key encapsulation
mechanism (KEM) establishes a shared secret. It does not encode or encrypt
the PDF.

### What happens in the handshake?

1. A capable client offers the hybrid group. The key share for this group
   contains an ephemeral ML-KEM public encapsulation key and an X25519 share.
2. If the TLS terminator selects the group, it encapsulates a secret to
   the public key and returns the encapsulation and its X25519 share. The
   client decapsulates using the corresponding ephemeral private key.
3. The TLS implementation combines the two contributions as specified by
   the standard. The TLS key schedule derives the traffic keys. The server
   authenticates separately using its certificate. Application code does
   not implement a KEM or a custom combiner.
4. A negotiated symmetric AEAD suite protects the records. When the proxy
   decrypts them for forwarding, protection on that TLS hop ends. The same
   boundary applies to WSS after the HTTP upgrade.

The reference uses the standardized combination of classical X25519 and
ML-KEM-768 instead of inventing a protocol. The 768 names a parameter set;
it is not a key length comparable to the 256 in AES-256. Changing key
agreement does not require or imply post-quantum certificate signatures.

[Hybrid groups, RFC 10024](https://www.rfc-editor.org/rfc/rfc10024.html) ·
[TLS 1.3, RFC 9846](https://www.rfc-editor.org/rfc/rfc9846.html) ·
[ML-KEM, NIST FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)

### What is evidence of a hybrid connection?

| Profile | Allowed | What you can claim |
| --- | --- | --- |
| Existing installation | Whatever the operator has configured | Unknown group until measured |
| Pilot | Hybrid, classical X25519 or P-256; also TLS 1.2 | Count only sessions with a confirmed hybrid negotiation |
| Strict | TLS 1.3 and X25519MLKEM768 only | A classical-only control client must fail at the tested endpoint |

A pilot needs an owner and an expiry, at most 90 days ahead. The pilot
stops when the exception expires. Strict admission requires explicit
approval of the required clients. The reference disables tickets, the
session cache and early data. Recheck reconnects after changing policy.

For an **authorized test endpoint you operate**, with a suitable OpenSSL
client and trusted certificate, run the matching command in each phase:

```sh
node ops/tls-probe.mjs baseline time.example.test 443 --owned-endpoint
node ops/tls-probe.mjs pilot    time.example.test 443 --owned-endpoint
node ops/tls-probe.mjs strict   time.example.test 443 --owned-endpoint
```

Replace the example hostname. Record peer authentication, protocol version,
negotiated group, connection type and the expected rejection of the
classical control. A padlock, an AES cipher name or an OpenSSL version is
not evidence of the group. The probe tests its own client, not an iPad.
Classify the CDN, reverse proxy, web-to-API path and PostgreSQL separately.
Private HTTP inside a single-host Docker network is still HTTP.

[Profile selection](../ops/tls/start.sh) · [Proxy template](../ops/tls/edge.conf.template) ·
[Probe](../ops/tls-probe.mjs) · [Operations and rollback](HYBRID_TLS.md)

## 3. Store the document: AES-256-GCM and AES-256-KW

The connection is gone; the file remains. A copy of the attachment volume
alone should not disclose the original file. The application can decrypt
authorized downloads. This is **not end-to-end encryption** and it cannot
protect against control of the running server and its keys.

```mermaid
flowchart LR
  A[Authorized upload] --> B[AES-256-GCM]
  D[Random per-file DEK] --> B
  M[Installation and object identity as AAD] --> B
  B --> F[File: nonce, ciphertext, tag]
  D --> W[AES-256-KW]
  K[Separate KEK] --> W
  W --> DB[Database: wrapped DEK, KEK version, format]
```

- **Payload:** The `aes256gcm-kw-v1` format uses a fresh random 32-byte
  data encryption key (DEK) per object, a 12-byte nonce and a 16-byte
  authentication tag. Never repeat a nonce under a given key. The 28 bytes
  of overhead do not count against the 10 MiB plaintext limit.
- **Context:** Additional authenticated data (AAD) bind purpose, format,
  installation, request, attachment, uploader, size, media type and file
  name to the object. The server reconstructs these fields in a fixed order.
  AAD are **not** confidential. PostgreSQL metadata remain visible.
  Reassigning the bytes to another request must fail authentication.
- **Keys:** A separately held 256-bit key encryption key (KEK) protects the
  DEK using AES Key Wrap. Store the 40-byte wrapped DEK, the KEK version and
  format in the database, not the KEK. ML-KEM is unnecessary for this local
  operation: there is no remote recipient with whom to establish a secret.
- **Reads:** Check current authorization and authenticate the entire object
  before returning any bytes. A missing key or incorrect tag stops the
  download. Only explicit `plain-v1` records are treated as legacy plaintext;
  failed decryption never triggers plaintext fallback.

For routine KEK rotation, rewrap the DEK without rewriting the file.
For possible DEK disclosure, rewrapping alone is insufficient: use fresh
data keys and nonces to re-encrypt. This cannot recall old copies.
Existing plaintext files need their own restartable maintenance operation
with inventory, free-space checks, recovery preparation and content validation.

[AES-GCM, NIST SP 800-38D](https://csrc.nist.gov/pubs/sp/800/38/d/final) ·
[Key wrapping, NIST SP 800-38F](https://csrc.nist.gov/pubs/sp/800/38/f/final) ·
[Implementation](../apps/api/src/app/security/envelope.ts) ·
[Migration](../ops/attachment-migration.ts) · [Operations](SECURITY_OPERATIONS.md)

## 4. Recover the installation: encryption is only half the job

OpenClockwork does not automatically encrypt every database column.
Names, time entries and request metadata still need access controls and
protected storage. Even when every attachment is encrypted, a database
dump contains sensitive information.

The backup helper uses **restic 0.20.0** and PostgreSQL 16 clients.
Restic has its own repository format with AES-256-CTR and Poly1305-AES for
protected data. It does not use the attachment format or ML-KEM. Keep
the repository password, historical application keys and private
configuration under separate custody.

1. Quiesce writers. Record which database, files, image digests, key
   versions and external configuration belong together.
2. Stream the PostgreSQL dump directly into restic without a plaintext
   dump file. Record an empty attachment set explicitly.
3. Bind full snapshot IDs in an encrypted manifest. Accept the generation
   receipt only after verification. A surviving partial snapshot or a
   selection of `latest` is not a substitute.
4. Restore to an empty isolated target. Verify key bindings, grants,
   attachment content, running timers and external audit anchors. Reconcile
   later writes, deletions and revocations before reopening.

The procedure does not schedule itself. Old backups require the keys that
were current when they were produced. Reverting just the containers
cannot revert file formats or password verifiers.

[Restic format](https://restic.readthedocs.io/en/stable/100_references.html) ·
[Backup code](../ops/security-backup.mjs) ·
[Two-generation rehearsal](../ops/security-backup-smoke.mjs) ·
[Recovery procedure](SECURITY_OPERATIONS.md#encrypted-generations-and-isolated-recovery)

## 5. Protect accounts: verifiers, passkeys and sessions

### Passwords and terminal PINs

For new passwords the application uses **Argon2id** with a random 16-byte
salt, 19,456 KiB of memory, two iterations and parallelism one. The salt is
not secret. Treat these parameters as a starting point, not universal
values. Measure memory pressure and queue latency during concurrent logins
in the target container. The application bounds concurrent hashing work.

Replace an old bcrypt verifier only after successful authentication,
including required factors. At 72 UTF-8 bytes or more, and in other
ambiguous cases, use controlled password replacement. Do not silently
truncate or reinterpret a supplied suffix. A concurrent reset or account
lock must take precedence over a stale rehash.

Short PINs have different constraints. The API preprocesses each PIN with
a purpose-specific HMAC-SHA-256 using a separate versioned secret (pepper),
then derives an Argon2id verifier. Device binding, rate limits and lockouts
still matter. A PIN is not a web password.

[Argon2, RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html) ·
[OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) ·
[Password implementation](../apps/api/src/app/security/passwords.ts) ·
[PIN implementation](../apps/api/src/app/terminals/terminal-pin.service.ts)

### Personal passkeys

In 2.10.0 a passkey is **a second factor in addition to a password**.
Passkey-only sign-in is not included. In protected browser mode the server
checks a one-time challenge, expected origin, relying party ID, account
binding and user verification. The application never gets a fingerprint.
An authenticator confirms authorization, for example via Touch ID, a
device unlock code or a security key. A provider may synchronize passkeys
between personal devices.

Enrollment takes effect immediately, closes existing sessions and replaces
older recovery codes. A password with an unused recovery code authorizes
replacement enrollment only. Verify a recovery route before requiring
a second factor for HR or the Solo owner. Do not enroll personal credentials
on shared demo accounts.

[WebAuthn, W3C](https://www.w3.org/TR/webauthn-3/) ·
[Factor service](../apps/api/src/app/security/factors.service.ts) ·
[Recovery](ACCESS_OPERATIONS.md#passkeys-and-replacement-access)

### Browsers, devices and QR codes

- A JWT authenticated with **HS256** is not confidential. Do not put
  sensitive content in it. The protected web app holds short-lived access
  tokens in memory. Renewal uses a rotating Secure, HttpOnly,
  SameSite=Strict cookie. Exact origin checks, action-specific CSRF
  proofs and server-side revocation complement the cookie.
- A kiosk has its own authorization. During handover the same installed
  app first proves receipt of a device cookie. Only then is the old local
  value removed. A Safari tab and an installed app may have separate stores.
- A rotating QR challenge carries a short-lived opaque value derived with
  HMAC-SHA-256 from a terminal- and day-specific key and fresh randomness.
  The API checks the stored challenge, expiry and booking rules.
  HMAC on its own does not prevent replay.

[HS256, RFC 7518](https://www.rfc-editor.org/rfc/rfc7518.html) ·
[Cookie contract](../apps/api/src/app/security/browser-cookies.ts) ·
[Device transition](../apps/web/src/api/terminal-device.ts) ·
[QR implementation](../apps/api/src/app/terminals/terminals.service.ts)

## 6. Verify a terminal archive independently: ML-DSA-65

A local service records events as they happen. A reviewer should later be
able to check a particular export without access to any operational MAC
key. Separate three claims:

| Evidence | What it establishes | Limit |
| --- | --- | --- |
| HMAC-SHA-256 chain | Sequence, previous value and canonical events agree under the specified key versions. | A holder of the secret verifier key can generate MACs too. |
| Separately retained anchor | A particular head and snapshot were recorded outside the database. | An old valid anchor does not establish the latest head. |
| Detached ML-DSA-65 signature | A trusted signing key signed exactly the reconstructed manifest. | Not encryption, proof of correct working hours or a trusted timestamp. |

Preserve the exact snapshot and matching anchor bytes. At signing time the
separate tool validates the chain and requires an exact match. The manifest
binds format, purpose, installation and database identity, algorithm, key
ID, stated signing time, sequence, chain head and a SHA-384 digest of each
input file. OpenSSL signs the defined **manifest bytes** using ML-DSA-65.
The API does not need the private archive key.

Obtain the public key and its validity rules through an **independent trust
channel**. The verifier reconstructs the manifest from the supplied inputs.
Even reformatting the JSON changes the bound digest. For older evidence,
account for rotation, revocation and independently retained records. Protect
access to both the archive and its metadata. The public signature check does
not independently recompute the secret-key MAC chain.

[ML-DSA, NIST FIPS 204](https://csrc.nist.gov/pubs/fips/204/final) ·
[HMAC chain](../apps/api/src/app/terminals/terminal-audit.service.ts) ·
[Archive tool](../ops/terminal-archive.mjs) ·
[Key handling and operations (DE)](TERMINAL_AUTH_OPERATIONS.de.md)

## 7. Distribute software: two images, one approval

The release pipeline builds an OCI index and a Linux/AMD64 manifest for
each of the API and web components. Cosign uses a short-lived GitHub Actions
identity. Signatures, SLSA v1 provenance and SPDX inventories bind to the
specific digests. This is **conventional** supply-chain verification, not
a use of the ML-DSA archive key.

An administrator first identifies the approved commit independently.
Check the repository, workflow, issuer, tag, commit, platform and evidence
for **both** images. Pull the pair by the approved digests only after
verification. A version label alone is not integrity evidence. A valid
provenance statement does not promise that the source code is bug-free.

[Release workflow](../.github/workflows/release.yml) ·
[Verifier](../ops/verify-release-images.mjs) · [Instructions](VERIFY_IMAGES.md) ·
[Sigstore](https://docs.sigstore.dev/cosign/verifying/verify/)

## 8. What other projects can reuse

**Separate keys by purpose.** The [registry](../apps/api/src/app/security/keys.ts)
distinguishes JWT, QR, ERP, cron, PIN, audit and attachments. An ERP key
must not authorize a cron request. Keep the private archive key and backup
repository credentials separate. A key ID names one specific version of
key material; it is not the secret itself.

**Design migration and recovery together.** Explicitly version stored
formats. Read the old format first, then enable controlled new writes.
Planned rotation may permit a bounded overlap. Emergency revocation and
recovery are separate decisions. A historic decryption key has a different
lifetime from a web token. In replicated systems verify agreement across
processes before activation.

**Give each claim a negative control.** For example:

| Claim | Evidence to collect in an isolated test environment |
| --- | --- |
| No silent classical fallback | A hybrid connection succeeds and the strict profile refuses a classical client. |
| Only intact, correctly associated objects | Changing bytes or the request ID produces no partial download. Routine KEK replacement leaves the ciphertext unchanged. |
| A lost device can be replaced | Use a recovery credential once. Reject an old session and a second use. |
| A kiosk is not a user account | Close, restart, lock, wake and check one booking. After personal sign-in in Safari the kiosk still shows only the kiosk. |
| Archives can be checked independently | Accept an exact export under a trusted public key; reject a mismatched anchor or revoked key. |
| Upgrades are recoverable | Restore two generations with different keys separately and compare against expected state. |
| Releases are atomic for the consumer | Refuse the pair if either image lacks provenance. |

Reuse the **verification criteria**, not someone else's keys, TLS template
or cost parameters. [Reproducible release checks](../RELEASING.md) ·
[Rotation and incident handling](ACCESS_OPERATIONS.md)
