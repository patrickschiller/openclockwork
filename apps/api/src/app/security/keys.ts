import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
} from 'node:fs';
import { isAbsolute } from 'node:path';
import { createHmac, timingSafeEqual } from 'node:crypto';

export const purposes = {
  jwt: 'JWT_SECRET',
  qr: 'TERMINAL_QR_SECRET',
  erp: 'ERP_API_KEY',
  cron: 'CRON_API_KEY',
  pin: 'TERMINAL_PIN_PEPPER',
  audit: 'TERMINAL_AUDIT_KEY',
  files: 'ATTACHMENT_KEK',
} as const;
export type Purpose = keyof typeof purposes;
type State = 'active' | 'previous' | 'next' | 'revoked';
export interface KeyVersion {
  id: string;
  state: State;
  value: string;
  until?: string;
}
const names = Object.keys(purposes) as Purpose[];
const idPattern = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/;
const day = 86_400_000;
const bounded = new Set<Purpose>(['jwt', 'qr', 'erp', 'cron']);
const optional = new Set<Purpose>(['pin', 'audit', 'files']);
function invalid(purpose: Purpose, reason = 'invalid source'): never {
  throw new Error('Key configuration: ' + purpose + ' — ' + reason);
}

// Read once at startup. Never resolve a path from an incoming token or identifier.
function source(env: NodeJS.ProcessEnv, name: string, purpose: Purpose) {
  const file = env[name + '_FILE'];
  const direct = env[name] || undefined;
  if (!file) return direct;
  if (direct || !isAbsolute(file))
    invalid(purpose, 'ambiguous or relative source');
  let fd: number | undefined;
  try {
    fd = openSync(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const stat = fstatSync(fd);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.size > 65536 ||
      (stat.mode & 0o077) !== 0 ||
      (process.getuid && ![0, process.getuid()].includes(stat.uid))
    )
      invalid(purpose);
    const value = readFileSync(fd, 'utf8');
    if (!value || value.includes('\0') || value.includes('\ufffd'))
      invalid(purpose);
    return value;
  } catch {
    return invalid(purpose, 'unable to read private regular file');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function sameSecret(left: string, right: string) {
  const a = Buffer.from(left),
    b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
function plausible(value: string) {
  if (
    value.includes('\0') ||
    /change[-_ ]?me|replace[-_ ]?me|placeholder|^<|[\r\n]/i.test(value)
  )
    return false;
  if (new Set(value).size < 8) return false;
  if (/^[0-9a-f]+$/i.test(value))
    return value.length >= 64 && value.length % 2 === 0;
  if (/^[A-Za-z0-9+/_-]+={0,2}$/.test(value))
    return Buffer.from(value, 'base64').length >= 32;
  return Buffer.byteLength(value) >= 32 && !/\s/.test(value);
}
export function decodeKek(value: string) {
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.length !== 32 || bytes.toString('base64url') !== value)
    invalid('files', 'expected 32 bytes in canonical base64url');
  return bytes;
}
function json(value: string, purpose: Purpose): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return invalid(purpose);
  }
}

export class KeyRegistry {
  private readonly rings = new Map<Purpose, KeyVersion[]>();
  readonly warnings = new Set<Purpose>();
  readonly versioned = new Set<Purpose>();
  readonly hardened: boolean;
  constructor(env: NodeJS.ProcessEnv, now = Date.now()) {
    this.hardened = env.OCW_HARDEN_KEYS === 'true';
    const used = new Map<string, Purpose>();
    for (const purpose of names) {
      const name = purposes[purpose];
      const raw = source(env, name, purpose);
      const encoded = source(env, name + '_RING', purpose);
      const previous =
        purpose === 'pin'
          ? source(env, 'TERMINAL_PIN_PREVIOUS_PEPPERS', purpose)
          : undefined;
      if (encoded && (raw || env[name + '_VERSION'] || previous))
        invalid(purpose, 'conflicting sources');
      if (encoded) this.versioned.add(purpose);
      const entries: unknown = encoded
        ? json(encoded, purpose)
        : raw
          ? [{ id: env[name + '_VERSION'] || '1', state: 'active', value: raw }]
          : [];
      if (
        !Array.isArray(entries) ||
        entries.length > 32 ||
        (encoded && !entries.length)
      )
        invalid(purpose);
      if (previous) {
        const prior = json(previous, purpose);
        if (!prior || Array.isArray(prior) || typeof prior !== 'object')
          invalid(purpose);
        for (const [id, value] of Object.entries(prior))
          entries.push({ id, value, state: 'previous' });
      }
      if (!entries.length) {
        if (!optional.has(purpose)) this.warnings.add(purpose);
        continue;
      }
      const seen = new Set<string>();
      const ring: KeyVersion[] = [];
      for (const row of entries) {
        if (
          !row ||
          typeof row !== 'object' ||
          Object.keys(row).some(
            (k) => !['id', 'state', 'value', 'until'].includes(k),
          )
        )
          invalid(purpose);
        const { id, state, value, until } = row;
        if (
          typeof id !== 'string' ||
          !idPattern.test(id) ||
          seen.has(id) ||
          ['constructor', 'prototype'].includes(id)
        )
          invalid(purpose, 'invalid or duplicate version');
        seen.add(id);
        if (!['active', 'previous', 'next', 'revoked'].includes(state))
          invalid(purpose);
        if (state === 'previous' && bounded.has(purpose)) {
          if (
            typeof until !== 'string' ||
            !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(until) ||
            !Number.isFinite(Date.parse(until)) ||
            (purpose === 'jwt' && Date.parse(until) > now + 7 * day)
          )
            invalid(purpose, 'invalid acceptance deadline');
        } else if (until !== undefined) invalid(purpose);
        if (state === 'revoked') {
          if (value !== undefined) invalid(purpose);
          ring.push({ id, state, value: '' });
          continue;
        }
        if (typeof value !== 'string' || !value) invalid(purpose);
        if (purpose === 'files') decodeKek(value);
        if (!plausible(value) || (purpose === 'qr' && value !== value.trim()))
          this.warnings.add(purpose);
        const material = purpose === 'qr' ? value.trim() : value;
        const equivalents = new Set([Buffer.from(material).toString('hex')]);
        if (/^[a-f0-9]{64}$/i.test(material))
          equivalents.add(material.toLowerCase());
        if (/^[A-Za-z0-9+/_-]{43}=?$/.test(material))
          equivalents.add(Buffer.from(material, 'base64').toString('hex'));
        for (const candidate of equivalents) {
          const other = used.get(candidate);
          if (other) {
            this.warnings.add(other);
            this.warnings.add(purpose);
          }
          used.set(candidate, purpose);
        }
        ring.push({ id, state, value: material, until });
      }
      if (ring.filter((k) => k.state === 'active').length !== 1)
        invalid(purpose, 'need exactly one issuer');
      this.rings.set(
        purpose,
        ring.sort((a, b) => a.id.localeCompare(b.id, 'en')),
      );
    }
    for (const purpose of this.warnings) {
      if (this.hardened || this.versioned.has(purpose) || purpose === 'files')
        invalid(purpose, 'missing, reused or unsuitable value');
    }
    if (env.OCW_REQUIRE_PIN === 'true') {
      for (const purpose of ['pin', 'audit'] as const) {
        const primary = this.require(purpose).value;
        if (
          primary.length < 32 ||
          (['jwt', 'qr', 'audit', 'pin'] as const).some(
            (p) => p !== purpose && this.active(p)?.value === primary,
          )
        )
          invalid(purpose);
      }
    }
    if (!this.active('jwt')) invalid('jwt', 'required');
    if (
      env.NODE_ENV === 'production' &&
      (this.active('qr')?.value.length ?? 0) < 32
    )
      invalid('qr', 'required in production (32 characters minimum)');
  }
  active(p: Purpose) {
    return this.rings.get(p)?.find((k) => k.state === 'active');
  }
  require(p: Purpose) {
    return this.active(p) ?? invalid(p, 'required');
  }
  accepted(p: Purpose, now = Date.now()) {
    return (this.rings.get(p) ?? []).filter(
      (k) =>
        k.state === 'active' ||
        (k.state === 'previous' && (!k.until || now < Date.parse(k.until))),
    );
  }
  find(p: Purpose, id: string, now = Date.now()) {
    return this.accepted(p, now).find((k) => k.id === id);
  }
  headerMatches(p: 'erp' | 'cron', value: unknown, now = Date.now()) {
    if (typeof value !== 'string' || value.length > 65536) return false;
    return this.accepted(p, now)
      .map((k) => sameSecret(k.value, value))
      .includes(true);
  }
  // 2.9 issued HS256 JWTs without kid. Only the original '1' is eligible.
  jwtSecret(token: string, now = Date.now()) {
    try {
      if (token.length > 16384) throw new Error();
      const parts = token.split('.');
      if (parts.length !== 3) throw new Error();
      const header = JSON.parse(
        Buffer.from(parts[0], 'base64url').toString('utf8'),
      );
      if (
        header.alg !== 'HS256' ||
        header.typ !== 'JWT' ||
        Object.keys(header).some((k) => !['alg', 'typ', 'kid'].includes(k))
      )
        throw new Error();
      const key = this.find(
        'jwt',
        header.kid === undefined ? '1' : header.kid,
        now,
      );
      if (key) return key.value;
    } catch {
      /* common refusal below */
    }
    throw new Error('Invalid signing key');
  }
  // Metadata is public. These checks are deliberately separate: they never
  // leave the policy row and cannot be reused across installations or purposes.
  bindings(installation: string, filesOnly = false) {
    const checks: Record<string, string> = {};
    for (const [purpose, ring] of this.rings) {
      if (filesOnly && purpose !== 'files') continue;
      for (const entry of ring) {
        if (entry.state === 'revoked') continue;
        checks[purpose + ':' + entry.id] = createHmac('sha256', entry.value)
          .update(
            JSON.stringify([
              'OpenClockwork/key-check/v1',
              installation,
              purpose,
              entry.id,
            ]),
          )
          .digest('base64url');
      }
    }
    return checks;
  }
  reconcile(installation: string, previous: string | null, filesOnly = false) {
    const checks = this.bindings(installation, filesOnly);
    if (previous) {
      const recorded = JSON.parse(previous) as Record<string, string>;
      for (const [name, value] of Object.entries(recorded)) {
        if (checks[name] === undefined) checks[name] = 'retired';
        else if (!sameSecret(value, checks[name]))
          throw Error(
            'Key version changed or retired; assign a new identifier',
          );
      }
    }
    return JSON.stringify(
      Object.fromEntries(
        Object.entries(checks).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      ),
    );
  }
  revoked(p: Purpose) {
    return (this.rings.get(p) ?? [])
      .filter((k) => k.state === 'revoked')
      .map((k) => k.id);
  }
  get manifest() {
    return JSON.stringify(
      names.flatMap((p) =>
        (this.rings.get(p) ?? []).map(({ id, state, until }) => ({
          purpose: p,
          id,
          state,
          until,
        })),
      ),
    );
  }
}
