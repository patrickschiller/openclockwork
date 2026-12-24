import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { KeyRegistry } from './keys';

function value() {
  return randomBytes(32).toString('base64url');
}
function fresh() {
  return {
    JWT_SECRET: value(),
    TERMINAL_QR_SECRET: value(),
    ERP_API_KEY: value(),
    CRON_API_KEY: value(),
    OCW_HARDEN_KEYS: 'true',
  };
}
const now = Date.parse('2026-12-22T20:00:00Z');
const until = new Date(now + 1000).toISOString();
describe('operator key contract', () => {
  it('preserves legacy bytes, including hexadecimal strings and spaces', () => {
    const hex = randomBytes(32).toString('hex');
    const registry = new KeyRegistry({
      JWT_SECRET: ' ' + hex,
      ERP_API_KEY: hex,
    });
    expect(registry.require('jwt').value).toBe(' ' + hex);
    expect(registry.headerMatches('erp', hex)).toBe(true);
    expect(registry.warnings.has('qr')).toBe(true);
  });
  it('accepts a protected file, not two sources or public files; never echoes secrets', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ocw-keys-'));
    const path = join(dir, 'key');
    const input = value();
    try {
      writeFileSync(path, input, { mode: 0o600 });
      const cfg = { ...fresh(), JWT_SECRET: undefined, JWT_SECRET_FILE: path };
      expect(new KeyRegistry(cfg).require('jwt').value).toBe(input);
      expect(() => new KeyRegistry({ ...cfg, JWT_SECRET: input })).toThrow(
        'ambiguous',
      );
      chmodSync(path, 0o644);
      expect(() => new KeyRegistry(cfg)).toThrow('private regular file');
      try {
        new KeyRegistry({ ...fresh(), JWT_SECRET: input, ERP_API_KEY: input });
        throw Error(input);
      } catch (e) {
        expect(String(e)).not.toContain(input);
      }
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
  it('fails closed on duplicate versions, missing and inappropriate values', () => {
    for (const bad of [
      { JWT_SECRET: '' },
      { CRON_API_KEY: 'change-me-' + value() },
      { ERP_API_KEY: 'weak' },
      { ATTACHMENT_KEK: randomBytes(31).toString('base64url') },
      { TERMINAL_QR_SECRET: 'x'.repeat(65) },
    ])
      expect(() => new KeyRegistry({ ...fresh(), ...bad })).toThrow();
    const p = value();
    expect(
      () =>
        new KeyRegistry({ ...fresh(), ERP_API_KEY: p, TERMINAL_PIN_PEPPER: p }),
    ).toThrow();
    const key = { id: '1', value: value(), state: 'active' };
    for (const list of [
      [key, key],
      [{ ...key, state: 'previous' }],
      [key, { ...key, id: '2' }],
      [{ ...key, id: '../../jwt' }],
    ])
      expect(
        () => new KeyRegistry({ JWT_SECRET_RING: JSON.stringify(list) }),
      ).toThrow();
  });
  it.each(['erp', 'cron'] as const)(
    'enforces the absolute %s deadline, not the other purpose',
    (p) => {
      const active = value(),
        old = value(),
        future = value();
      const field = p === 'erp' ? 'ERP_API_KEY' : 'CRON_API_KEY';
      const registry = new KeyRegistry(
        {
          ...fresh(),
          [field]: undefined,
          [field + '_RING']: JSON.stringify([
            { id: '1', state: 'previous', value: old, until },
            { id: '2', state: 'active', value: active },
            { id: '3', state: 'next', value: future },
            { id: '4', state: 'revoked' },
          ]),
        },
        now,
      );
      expect(registry.headerMatches(p, old, now + 999)).toBe(true);
      expect(registry.headerMatches(p, old, now + 1000)).toBe(false);
      expect(registry.headerMatches(p, active, now + 1000)).toBe(true);
      expect(registry.headerMatches(p, future, now)).toBe(false);
      expect(
        registry.headerMatches(p === 'erp' ? 'cron' : 'erp', old, now),
      ).toBe(false);
      expect(registry.manifest).not.toContain(active);
      expect(registry.revoked(p)).toEqual(['4']);
    },
  );
  it('never takes an algorithm, remote reference or filename from a JWT header', () => {
    const old = value(),
      current = value();
    const header = (fields: object) =>
      Buffer.from(
        JSON.stringify({ alg: 'HS256', typ: 'JWT', ...fields }),
      ).toString('base64url') + '.x.y';
    const keys = new KeyRegistry(
      {
        JWT_SECRET_RING: JSON.stringify([
          { id: '1', state: 'previous', until, value: old },
          { id: '2', state: 'active', value: current },
        ]),
      },
      now,
    );
    expect(keys.jwtSecret(header({}), now)).toBe(old);
    expect(() => keys.jwtSecret(header({}), now + 1000)).toThrow();
    expect(keys.jwtSecret(header({ kid: '2' }), now + 1000)).toBe(current);
    for (const bad of [
      { kid: null },
      { kid: 'other' },
      { kid: '../../x' },
      { alg: 'HS384' },
      { typ: 'other' },
      { jku: 'https://example.invalid' },
    ])
      expect(() => keys.jwtSecret(header(bad), now)).toThrow();
  });
});
