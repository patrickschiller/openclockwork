# OpenClockwork security operations (2.10)

This guide describes a self-hosted **operator** procedure, not an unattended
migration. The database, file volume, exact image pair, private configuration
and separately held keys together form the recovery unit. Work on an isolated
copy first. Do not mount the signing key, backup repository password, or
database owner's credentials into the running application.

## Attachments: new writes, old files and key replacement

The document API and access rules are unchanged. Only attachments on special
leave requests are accepted. Original names, types, sizes, uploader and links
are still visible in PostgreSQL. There is **no** application encryption of
ordinary database fields. Encrypt data disks (including PostgreSQL WAL and
temporary files), host swap, snapshots, downloads and exported reports
separately. A compromised running API with access to the keys can read files.

- Existing rows become explicit `plain-v1` metadata. Nothing rewrites the
  volume on startup. The only other supported format is `aes256gcm-kw-v1`.
- Generate **32 independent random bytes** per installation and KEK version;
  encode as unpadded base64url. Supply via `ATTACHMENT_KEK_FILE` or the
  corresponding versioned ring. Store a separate protected recovery copy
  *before* enabling `OCW_ENCRYPT_ATTACHMENTS=true`.
- Each new object uses a new random AES-256 data key, AES-GCM with a fresh
  12-byte nonce and 16-byte tag, and AES-256-KW for the data key. The database
  holds the wrapped key and KEK ID, not the clear key. The file is
  `nonce || ciphertext || tag`. Authenticated context binds the format,
  installation ID, request ID, attachment ID, uploader, original byte count,
  MIME type and name. Do not change these fields by hand. The API authenticates
  the complete file before serving bytes, with up to four concurrent transfers
  per API process and a 10 MiB **original** limit. Never reinterpret a failed
  verification as a legacy file.
- First enable the new-writes profile using the activation procedure. Verify a
  pilot upload and its authorized byte-for-byte download. Confirm an earlier
  plain attachment still downloads. Inspect all objects and record the
  `plain`, `plainBytes`, `reserveBytes`, `freeBytes`, `required`,
  `missing`, `invalid`, `unreferenced` and `unexpected` counts. Do not
  proceed on errors. Forecast is all remaining bytes + envelope overhead +
  10% + 16 MiB. Provide additional site-specific filesystem headroom.
- Use the **maintenance** container with this release's source tools, matching
  settings, keys and file volume. Stop every writer, including schedulers and
  other replicas. Use a recoverable encrypted backup. While the API runs, use
  only the read-only inspection; changing a flag is not an implicit migration.
  The operator identity needs journal access, never the API role.

For a Compose installation, preserve the project, private settings and
all current overlays. Use the existing `oc` function. Inspect using the
regular read-only mount. **Only for the offline file commands** append
`docker-compose.attachment-migration.yml` last; this switches just the
one-shot service to the attachment CLI and a writable file volume. Never
leave that overlay enabled for preflight, activation or ordinary startup.
If the function embeds other Compose options, place the extra `-f` before
the subcommand.

```sh
oc run --rm --no-deps --entrypoint node security --import tsx ops/attachments.ts inspect
oc -f docker-compose.attachment-migration.yml run --rm --no-deps security migrate --batch=1 --writers-stopped --restore-tested
```

Equivalent commands **inside** a properly configured maintenance environment:

```sh
node --import tsx ops/attachments.ts inspect
node --import tsx ops/attachments.ts migrate --batch=1 --writers-stopped --restore-tested
node --import tsx ops/attachments.ts migrate --batch=25 --writers-stopped --restore-tested
node --import tsx ops/attachments.ts reconcile --batch=25 --writers-stopped --restore-tested
node --import tsx ops/attachments.ts inspect
```

Repeat in batches (1–100). The reserve check before each file is at least
16 MiB after the new object, optionally higher with
`--min-free-bytes=134217728`. The process writes an exclusive new object,
syncs it, authenticates it and compares the bytes. A short conditional
transaction switches the reference and the recovery journal together. Only
then may the verified old file be unlinked. On interruption keep the volume
and keys intact. `reconcile` resolves recorded pending objects before another
batch. It never creates a deleted database record. Unexpected keys, partially
written objects, replaced content and conflicting references require manual
comparison with the backup. Never run a blanket file purge. Inventory reports
`pendingNew` (unswitched), `pendingOld` (switched), and unrelated orphan
objects separately. Only `complete: true` confirms no outstanding objects;
a successful single batch does not. Recheck access as owner, current approver,
HR and an unrelated account before reopening traffic.

For routine rotation first activate both KEKs (old `previous`, new `active`)
and back up both generations. Use the same maintenance conditions:

```sh
node --import tsx ops/attachments.ts rewrap --batch=25 --writers-stopped --restore-tested
node --import tsx ops/attachments.ts inspect
```

The payload and its path stay byte-identical; only the wrapped key and its
reference change. Test the old backup with the old KEK and a new backup with
the new KEK. Retain historical keys offline as long as any retained copy needs
them. After a **data key** compromise, rewrapping alone is insufficient:
use `reencrypt --id=<attachment-uuid> --batch=1 --writers-stopped --restore-tested`
with a safe active KEK for each affected object. This replaces the payload
and key; it cannot protect an already copied plaintext, old disk blocks or
an earlier backup. Handle retention, incidents and disposal separately.

## Encrypted generations and isolated recovery

This is a finite **maintenance job**, not an API feature or a cloud
subscription. Use PostgreSQL **16** clients against PostgreSQL 16, restic
**0.20.0**, and the matching 2.11.1 tools (also able to read a complete 2.9.0
database). `Dockerfile.backup` builds an optional helper from the independently
verified 2.10 API digest plus pinned PostgreSQL/restic stages. Build with
`--build-arg OCW_API_IMAGE=<verified-api-reference-with-digest>`. It is not a
third signed OpenClockwork image. The helper's entrypoint replaces
`node --import tsx ops/security-backup.mjs` below. For source use run the
commands from the root with frozen dependencies. Verify the tools with
`restic version`, `pg_dump --version` and `pg_restore --version`.
See [restic backup](https://restic.readthedocs.io/en/stable/040_backup.html)
and [restore](https://restic.readthedocs.io/en/stable/050_restore.html).

1. Provision three protected locations: the **existing** file volume,
   an independent mounted restic repository and a separate directory for
   trusted generation receipts. Keep a second copy off-host, preferably
   immutable, with separately controlled access and tested recovery. Mount
   repository credentials read-only from private storage, not inside the
   repository, source data or receipts. Create an independent random restic
   password, at least 32 bytes, in a regular 0600 file. Set
   `RESTIC_REPOSITORY`, `RESTIC_PASSWORD_FILE` and `ATTACHMENTS_DIR` to
   absolute paths. For a **new empty repo only** run `restic --no-cache init`.
   No plaintext database dump, tar staging area, backup password in argv, or
   resolved Compose file is needed.
2. Keep the original private configuration, exact Compose files and overrides,
   access to secrets, all active **and historical** KEKs, signing secrets,
   PIN peppers, HMAC verification keys, recovery credentials and independently
   anchored audit evidence **outside** this repository under separate encryption
   and access control. Verify recovery with a second authorized person. Identify
   the two protected sets by non-secret, immutable references
   `OCW_PRIVATE_CONFIG_ID` and `OCW_KEY_ESCROW_ID`, never the secrets themselves.
   Use only letters, digits, dot, underscore and hyphen, up to 63 characters.
   If a copy is missing or stale, stop. A backup password alone cannot recover
   application keys, and those keys cannot recover the backup password.
3. Supply the maintenance owner's `DATABASE_URL`, `OCW_RUNTIME_ROLE` for
   separate roles, the running application's exact key environment, `TZ`,
   `API_CORS_ORIGINS`, and the two terminal TTLs. The allowlisted public
   settings and profile are inside the encrypted manifest; private configuration
   is **not** bundled. Use only a local/private same-host DB or a fully verified
   connection. Set `OCW_SOURCE_VERSION` to `2.9.0`, `2.10.0`, `2.10.1`, `2.10.2`, `2.11.0` or `2.11.1` and set
   `OCW_API_DIGEST`, `OCW_WEB_DIGEST`, `OCW_DB_DIGEST` to the actual verified
   original image digests, including `sha256:`. These are operator inputs,
   not a signature check. For audit events export and verify the current
   **external** anchor first; supply its absolute path as `OCW_AUDIT_ANCHOR`
   and all verification versions including `TERMINAL_AUDIT_PREVIOUS_KEYS`.
   No signing private key belongs here.
4. Stop all application and integration writers and migrations. Resolve any
   unfinished attachment transition. This job takes PostgreSQL share locks,
   verifies references and contents, streams a custom-format dump to restic,
   stores a snapshot of the attachment root (or an encrypted, generation-bound
   empty marker if the database and volume both have zero files), checks both source inventories,
   records the immutable full snapshot IDs in an encrypted manifest, performs
   an authenticated full repository read and reads back the manifest. Allow
   sufficient time for a full check. Choose a **new** receipt path:

```sh
node --import tsx ops/security-backup.mjs create /receipts/GENERATION.json --writers-stopped --keys-escrowed
```

The encrypted manifest includes a per-generation check of the application
key material supplied during backup, including compatibility keys. A restore
rejects different bytes even under the same ID, before importing data. This
cannot prove that the correct historical secrets were supplied to the original
backup: verify escrow and exercise real login and decryption paths in isolation.

A successful receipt contains only the unique generation ID and manifest
snapshot ID. Retain the receipt independently and immutably. A failed producer
can leave partial snapshots in restic; **never** select `latest` or treat a
tag, command output without a verified receipt, missing snapshot or incomplete
set as a recovery point. Do not prune an individual component. Retention and
deletion apply to entire generations and their off-host copies. The check
does not authenticate a dishonest operator's supplied version or attest to
an independent copy. Never place unrelated files or secrets on the attachment
volume, including temporary database dumps.

### Restore rehearsal (never in-place)

- Build an isolated, disposable **PostgreSQL 16** cluster and encrypted file
  volume. No external traffic or web clients, no ERP, cron, mail or production
  secrets provider endpoints. Create only the empty target database and
  matching login roles. Pre-provision the restricted runtime role without
  ownership, memberships, CREATE or privileged flags. Do not point at a
  production server. The helper accepts only a standalone database named
  `openclockwork_test_restore_<lowercase-alphanumeric>` on loopback or the
  isolated Compose service `ocw-restore-db`. Use a separate cluster even if
  production uses the same role names.
- Set `NODE_ENV=maintenance`, `DATABASE_URL` and `E2E_DATABASE_URL` to the
  **same** isolated owner URL; unset the old `E2E_ADMIN_DATABASE_URL`. Set
  `ATTACHMENTS_DIR` to the new empty target. Restore the exact protected
  configuration and key set in isolation, using the original version, image
  digests, public settings, role names and references. Keep the trusted
  original anchor separate; its database identifier refers to the source.
- Run the helper against the independently retained receipt:

```sh
node --import tsx ops/security-backup.mjs restore /receipts/GENERATION.json --isolated --keys-restored
```

The restore never issues DROP, --clean or a production cutover. It verifies
the repository, streams into pg_restore under one transaction, reapplies
limited grants without changing role passwords, verifies restored files,
compares schema/row counts, identities, active timers, approval scope,
device revocations, document plaintext digests and HMAC/anchor evidence.
Quarantine failed targets and investigate; do not retry into a partially
restored target. On success, check application login, denied access, time
zone, balances, approvals, locks, PIN/QR and documents with the exact source
release in isolation. Compare operator logs for later writes, revocations and
deletions before any separate recovery decision. A positive rehearsal does
**not** authorize traffic. Test a new generation after every key change and
re-test a retained older generation with its historical keys.

Old dumps, mail exports, download directories, snapshots and unencrypted
backups do not become protected retroactively. Inventory and re-protect them
separately or dispose of them under the applicable retention and hold policy.
If a key is lost, do not rotate over the only copy: isolate the affected
generation and retrieve the separate escrow. There is no plaintext recovery
fallback.
