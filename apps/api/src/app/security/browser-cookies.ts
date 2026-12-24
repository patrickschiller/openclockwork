import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { createHmac, randomBytes } from 'node:crypto';
import { SecurityConfig } from './security.module';
import { sameSecret } from './keys';

const purposeCookies = {
  login: 'flow',
  replacement: 'flow',
  refresh: 'refresh',
  logout: 'refresh',
  factor: 'refresh',
  pair: 'flow',
  handover: 'flow',
  confirm: 'device',
  kiosk: 'device',
} as const;
type Purpose = keyof typeof purposeCookies;
type Kind = (typeof purposeCookies)[Purpose];
const csrfValidity = 5 * 60 * 1000;
const cookies = {
  flow: '__Host-ocw-flow',
  refresh: '__Host-ocw-refresh',
  device: '__Host-ocw-device',
};
const settings = {
  secure: true,
  httpOnly: true,
  sameSite: 'strict',
  path: '/',
} as const;

@Injectable()
export class BrowserCookies {
  constructor(private readonly security: SecurityConfig) {}
  read(req: Request, kind: Kind) {
    const matches = (req.headers.cookie ?? '')
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.startsWith(cookies[kind] + '='));
    if (matches.length !== 1) return null;
    const value = matches[0].slice(cookies[kind].length + 1);
    return /^[a-zA-Z0-9._-]{16,8192}$/.test(value) ? value : null;
  }
  write(res: Response, kind: Kind, value: string) {
    const maxAge =
      kind === 'refresh'
        ? 604800000
        : kind === 'flow'
          ? csrfValidity
          : 365 * 86400000;
    res.cookie(cookies[kind], value, { ...settings, maxAge });
  }
  clear(res: Response, kind: Kind) {
    res.clearCookie(cookies[kind], settings);
  }
  private assertOrigin(req: Request) {
    const origin = this.security.policy.browserOrigin;
    if (!origin) throw new NotFoundException();
    // The operator, never an X-Forwarded-* header, supplies the public origin.
    if (
      req.headers.host !== new URL(origin).host ||
      ((req.method !== 'GET' || req.headers.origin !== undefined) &&
        req.headers.origin !== origin) ||
      (req.headers['sec-fetch-site'] &&
        req.headers['sec-fetch-site'] !== 'same-origin')
    )
      throw new ForbiddenException('Wrong browser origin');
  }
  private proof(purpose: Purpose, token: string, until: number) {
    const key = this.security.keys.require('jwt').value;
    const tag = createHmac('sha256', key)
      .update(
        JSON.stringify([
          'ocw/csrf/v1',
          this.security.policy.installationId,
          this.security.policy.browserOrigin,
          purpose,
          token,
          until,
        ]),
      )
      .digest('base64url');
    return String(until) + '.' + tag;
  }
  context(req: Request, res: Response) {
    this.assertOrigin(req);
    if (req.headers['x-ocw-context'] !== '1')
      throw new ForbiddenException('Browser context required');
    let flow = this.read(req, 'flow');
    if (!flow) {
      flow = randomBytes(32).toString('base64url');
      this.write(res, 'flow', flow);
    }
    const until = Date.now() + csrfValidity;
    const proofs: Partial<Record<Purpose, string>> = {};
    for (const purpose of Object.keys(purposeCookies) as Purpose[]) {
      const kind = purposeCookies[purpose];
      const token = kind === 'flow' ? flow : this.read(req, kind);
      if (token) proofs[purpose] = this.proof(purpose, token, until);
    }
    return { proofs };
  }
  check(req: Request, purpose: Purpose) {
    this.assertOrigin(req);
    const token = this.read(req, purposeCookies[purpose]);
    const proof = req.headers['x-ocw-csrf'];
    const until = typeof proof === 'string' ? Number(proof.split('.')[0]) : 0;
    if (
      !token ||
      typeof proof !== 'string' ||
      !Number.isSafeInteger(until) ||
      until <= Date.now() ||
      until > Date.now() + csrfValidity ||
      !sameSecret(proof, this.proof(purpose, token, until))
    )
      throw new ForbiddenException({
        code: 'BROWSER_CONTEXT_INVALID',
        message: 'Valid session-bound browser proof required',
      });
    return token;
  }
  demo(req: Request) {
    return (
      this.security.profile.demo ||
      req.headers['x-openclockwork-demo'] === 'true'
    );
  }
  requireFactors(req: Request) {
    if (this.demo(req))
      throw new ForbiddenException(
        'Shared demo accounts cannot manage factors',
      );
    return this.check(req, 'factor');
  }
}
