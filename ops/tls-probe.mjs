// An opt-in functional check of one owned endpoint. No HTTP, client secrets,
// endpoint identity, session data or OpenSSL transcripts in the report.
import { spawnSync } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
const hybrid = 'X25519MLKEM768';
function measure(
  endpoint,
  groups,
  { binary, ca, reconnect = false, brief = false, version = '1_3' },
) {
  const start = performance.now();
  const result = spawnSync(
    binary,
    [
      's_client',
      '-connect',
      endpoint.authority,
      '-servername',
      endpoint.name,
      '-verify_return_error',
      '-verify_hostname',
      endpoint.name,
      '-tls' + version,
      '-groups',
      groups,
      ...(ca ? ['-CAfile', ca, '-no-CApath', '-no-CAstore'] : []),
      ...(reconnect ? ['-reconnect'] : ['-no_ticket']),
      ...(brief ? ['-brief'] : []),
    ],
    { input: '', encoding: 'utf8', timeout: 15000, maxBuffer: 2 * 1024 * 1024 },
  );
  const ms = Math.round(performance.now() - start);
  const output = (result.stdout ?? '') + '\n' + (result.stderr ?? '');
  const protocols = brief
    ? [...output.matchAll(/^(Protocol version): (TLSv1\.[23])$/gm)]
    : [...output.matchAll(/^(New|Reused), (TLSv1\.[23]),/gm)];
  const selected = [
    ...output.matchAll(
      /^(?:Negotiated TLS1\.3 group|(?:Server|Peer) Temp Key):\s*([a-z0-9-]+)/gim,
    ),
  ].map((m) => m[1].toUpperCase());
  const reused = brief
    ? null
    : protocols.filter((p) => p[1] === 'Reused').length;
  const rejected =
    result.status !== 0 &&
    /alert (?:handshake failure|protocol version)/i.test(output) &&
    !protocols.some((p) => p[2] === 'TLSv1.3' && selected.length);
  const verified =
    result.status === 0 &&
    /Verify return code: 0 \(ok\)|Verification: OK/.test(output) &&
    protocols.length > 0 &&
    (!brief ||
      [...output.matchAll(/^Verification: OK$/gm)].length === protocols.length);
  const group =
    verified &&
    !reused &&
    selected.length === protocols.length &&
    selected.every((s) => s === selected[0])
      ? selected[0]
      : 'unknown';
  return {
    verified,
    rejected,
    protocol: verified ? protocols[0][2] : 'unknown',
    group,
    handshakes: protocols.length,
    reused,
    ms,
  };
}
export function probe({
  profile,
  name,
  port = 443,
  authorized = false,
  ca,
  binary = 'openssl',
  client = 'probe',
}) {
  if (
    !['baseline', 'pilot', 'strict', 'unknown'].includes(profile) ||
    !['probe', 'erp', 'api', 'web', 'websocket', 'pwa', 'kiosk'].includes(
      client,
    )
  )
    throw Error('profile');
  if (profile === 'unknown') return { profile, client, status: 'unverified' };
  if (
    !authorized ||
    typeof name !== 'string' ||
    !/^[a-z0-9][a-z0-9.-]{0,251}[a-z0-9]$/.test(name) ||
    name.includes('..') ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    (ca && !isAbsolute(ca))
  )
    throw Error('target');
  const opts = { binary, ca };
  const endpoint = { name, authority: name + ':' + port };
  const fresh = measure(endpoint, hybrid + ':X25519', opts);
  const classical = measure(endpoint, 'X25519', opts);
  // The full transcript distinguishes New/Reused, but reports the negotiated
  // group for the first handshake only. Brief mode reports each selected
  // group without the session flag. Require both independent series.
  const resume = measure(endpoint, hybrid + ':X25519', {
    ...opts,
    reconnect: true,
  });
  const repeat = measure(endpoint, hybrid + ':X25519', {
    ...opts,
    reconnect: true,
    brief: true,
  });
  const tls12 = measure(endpoint, 'X25519', { ...opts, version: '1_2' });
  const hybridConfirmed =
    fresh.verified &&
    fresh.protocol === 'TLSv1.3' &&
    fresh.group === hybrid &&
    !fresh.reused;
  const consistent =
    resume.verified &&
    resume.handshakes > 1 &&
    resume.reused === 0 &&
    repeat.handshakes === resume.handshakes &&
    repeat.verified &&
    repeat.group === hybrid;
  const passes =
    hybridConfirmed &&
    consistent &&
    (profile === 'pilot'
      ? classical.verified && classical.group === 'X25519'
      : profile === 'strict'
        ? classical.rejected && tls12.rejected
        : false);
  const status =
    profile === 'baseline'
      ? fresh.verified && fresh.group !== 'unknown'
        ? 'measured'
        : 'unverified'
      : passes
        ? 'verified'
        : 'blocked';
  return {
    profile,
    client,
    status,
    fresh,
    classical,
    tls12,
    resume,
    repeat,
    hybridConfirmed,
    certificateSignature: 'separate',
    otherHops: 'unverified',
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const [profile, name, port, confirmation, ...extra] = process.argv.slice(2);
    if (extra.length) throw Error('arguments');
    const result = probe({
      profile,
      name,
      port: Number(port),
      authorized: confirmation === '--owned-endpoint',
      binary: process.env.OCW_OPENSSL,
      ca: process.env.OCW_TRUSTED_CA,
      client: process.env.OCW_CLIENT_CLASS,
    });
    console.log(JSON.stringify(result, null, 2));
    if (!['measured', 'verified'].includes(result.status)) process.exitCode = 2;
  } catch {
    console.error(
      'Expected profile, one approved DNS name, port and --owned-endpoint.',
    );
    process.exitCode = 1;
  }
}
