# Transport profiles and the hybrid TLS pilot

**Existing deployments:** leave the current HTTPS endpoint intact until the
pilot is approved. HTTPS alone, an offered group, a server version, a working
certificate or an AES cipher name does not prove that the endpoints negotiated
a hybrid key exchange. `X25519MLKEM768` combines X25519 with ML-KEM-768 for
TLS 1.3 key agreement. The certificate signature authenticates the server and
a separate symmetric cipher protects records. This does not change the
certificate automatically, turn storage into end-to-end encryption or make
other network hops quantum-safe. See [FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)
and [TLS hybrid groups](https://www.rfc-editor.org/rfc/rfc10024.html).

## Inventory each hop before changing it

| Segment | Single host | Separate hosts |
| --- | --- | --- |
| Browser, ERP or kiosk → first HTTPS terminator | Measure this actual endpoint, including WebSocket upgrades | Same, separately for CDN and origin |
| Edge → web | Private HTTP on one Docker network or loopback | Authenticated TLS with checked DNS name and roots; otherwise out of scope |
| Web → API including Socket.IO | Private `http://api:3000` | `API_UPSTREAM=https://api.example.test:8443`, no path or credentials |
| API → PostgreSQL and migration → PostgreSQL | Private local network; not a claim of encrypted traffic | Require verified TLS independently for each client |
| Cron, audit and backup tools | Restrict host and network access | Test the actual driver or keep the remote link out of the protected profile |

Never expose the API or DB port independently. On a host proxy set
`WEB_BIND_ADDRESS=127.0.0.1`; if it is empty the legacy Compose configuration
publishes the web port on **all interfaces**. An edge container on the web
network should remove that host mapping. Use one canonical HTTPS authority per
deployment, including any non-default port. Forward the real public **Host**
with port, strip inbound `Forwarded` and `X-Forwarded-*`, and set trusted
values yourself. Do not select a cookie origin, RP ID, CORS or tenant from
forwarded headers. `API_CORS_ORIGINS` and `OCW_BROWSER_ORIGIN` must exactly
equal this origin for the protected browser. A separate public cross-origin
API is not this profile. Allow `/api/`, `/kiosk`, `/socket.io/`, long-lived
upgrades and 10 MiB files plus multipart overhead. Never cache or log request
bodies, cookies, full URLs, pairing links or authentication headers.

For a separate API, mount the trusted CA bundle read-only at
`/etc/ssl/certs/ca-certificates.crt` in the web container. Use the actual DNS
name as the upstream, including it in the server SAN. Both the startup curl
and nginx check trust and hostname. For PostgreSQL use a trusted CA file, e.g.
append `&sslmode=require&sslaccept=strict&sslcert=/run/trust/db-ca.pem` to
the Prisma URL containing `?schema=public`. Encode URL components. Mount
the CA on both clients. Enforce TLS at the server as well. For libpq
dump/restore tools use `PGSSLMODE=verify-full` and `PGSSLROOTCERT` with that
trusted CA; do not assume Prisma options configure libpq. Before admission
demonstrate a successful operation, rejection with a different name and a
foreign CA, and recovery after certificate renewal on every client. Never
use a trust-all flag or fall back to HTTP. Tested PostgreSQL/Prisma or web
certificate checks prove **endpoint authentication**, not hybrid exchange on
that hop. If a third-party terminator offers no reliable group evidence mark
the hop **unknown**.

## Reference pilot

Use Docker Compose 2.24.4+ (the overlay resets the published web ports), the
pinned nginx image in [the overlay](../docker-compose.hybrid-tls.yml) with
OpenSSL 3.5+ hybrid group support, and a client supporting the group. The
reference is for the same-host topology. Arrange renewal of a trusted leaf
certificate plus chain and key separately. Only let the edge's non-root user
read the mounted key; use a dedicated directory containing `fullchain.pem`
and `privkey.pem`. Never commit the directory or place it in a build context.
Use an isolated staging port/address and a separate test origin first.
Keep the old approved proxy configuration and certificate available.

**Certificate renewal:** Stage and validate a matching chain and private key
outside the served paths. Install them as a pair before reloading the proxy;
prefer atomic replacement with new files to overwriting the same inodes in
place. A rapid rewrite can leave the same file IDs and modification times,
so nginx can [reuse cached TLS objects on reload](https://nginx.org/en/docs/ngx_core_module.html#ssl_object_cache_inheritable).
Check the served leaf fingerprint, chain, name and a fresh handshake at each
edge and upstream. If an old certificate is still served, recreate the affected
container with the validated files and recheck before reopening traffic.
Never turn off peer verification as a workaround.

- In the protected deployment environment set `OCW_TLS_HOST` to the canonical
  lower-case DNS name, `OCW_TLS_PORT=443` or the explicit external port, and
  `OCW_TLS_BIND` to the intended interface (defaults to loopback). Set
  `OCW_TLS_CERT_DIR` to the absolute certificate directory.
- Set `OCW_TLS_PROFILE=pilot`, `OCW_TLS_EXCEPTION_OWNER` to a non-personal
  operations role and `OCW_TLS_PILOT_UNTIL` to a future Unix timestamp in
  seconds, at most 90 days. The pilot allows approved classical clients and
  TLS 1.2. Set an alert before expiry: an expired pilot stops serving, it
  does not silently extend the exception.
- Add `-f docker-compose.hybrid-tls.yml` last to the installation's usual
  Compose command, keeping the project name and volumes unchanged. Validate
  with `config --quiet`; check no direct web listener survives. Recreate
  the web/edge services in the approved change window. The entry script
  checks the exact nginx configuration before accepting traffic. Failure to
  load the named group blocks startup. Drain existing connections on change.
  Do not leave an alternate unprotected route active.
- Use the **actual** connection reports before and after the change. The
  supplied profiles disable early data, session cache and tickets. After a
  strict switch old sessions must establish a new hybrid connection. Do not
  infer the group of a resumed session from the last full handshake.

## Verify and decide

Run only against a single endpoint you administer and approved for the test,
from the relevant network. Use a recent OpenSSL client, e.g. set
`OCW_OPENSSL` to its absolute path and optionally `OCW_TRUSTED_CA` to a
trusted PEM file. Commands make TLS handshakes only, no HTTP or login.

```sh
node ops/tls-probe.mjs baseline time.example.test 443 --owned-endpoint
node ops/tls-probe.mjs pilot time.example.test 443 --owned-endpoint
node ops/tls-probe.mjs strict time.example.test 443 --owned-endpoint
```

Record date, class, segment, profile, negotiated group, fresh vs reused,
verified identity, successful/failed attempts, elapsed milliseconds and
functional result, not personal data, transcripts or session material.
`baseline` is measured only. `pilot` requires the reference hybrid negotiation
and a working classical control. `strict` requires hybrid and rejection of
both classical-only TLS 1.3 and TLS 1.2. Two reconnect series independently
check reuse and selected groups. Reuse/unknown, unexpected errors or
unavailable client support cannot certify strict operation. A proxy that
cannot supply evidence stays `unverified` (`node ops/tls-probe.mjs unknown`
exits nonzero). The probe is an OpenSSL reference, **not** evidence for a
specific browser even if the client-class label is changed.

Use this acceptance sheet per installation. Compare identical sample sizes
and timing conditions to the old profile, record latency and failure rate
separately from expected refusals. Approve local tolerances **before** testing.
Aggregate only, with no employee, terminal or IP identifiers.

| Client class | Required functional check | Baseline / pilot / strict, group, ms, failures/attempts |
| --- | --- | --- |
| Supported desktop browsers | Sign in, renew, sign out, attachment and language | pending per browser |
| Installed employee PWA | Upgrade, background/wake, offline logout, reload | pending |
| Safari and installed iPad kiosk separately | Preserve pairing, wake, QR/PIN, loss and renewal | pending |
| ERP and scheduler, current and classical | Same authenticated response, expiry, negative control | pending |
| WebSocket | Upgrade, reconnect, role loss and logout | pending |
| Changed proxy/load balancer | Certificate and Host, old sessions, rollback | pending |

Enable `OCW_TLS_PROFILE=strict` with `OCW_TLS_CLIENTS_APPROVED=yes` **only**
after all required client classes and network paths have evidence. Missing
hardware, unknown negotiation, a critical classical client, errors or a
latency regression block approval. A strict refusal is expected for a
classical control, not acceptable for a required client. Renew the explicitly
authorized pilot exception if warranted, or switch traffic back to the
previously checked HTTPS profile, with certificate and DNS checks still on.
Re-probe the exposed endpoint, test the functions above, record the downgrade
in protection, notify operations and remove the failed route. No HTTP fallback.

For an isolated rehearsal, build local matching API and web tags and run
`OCW_TEST_API_IMAGE=<local-tag> OCW_TEST_WEB_IMAGE=<local-tag> pnpm nx run api-e2e:test-security-tls`.
The test uses the pinned local proxy and PostgreSQL images, ephemeral trust
roots, random networks and a loopback port. This does not approve any real
device, production DNS, registry or external service.
