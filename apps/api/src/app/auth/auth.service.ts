import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { ThemePreference, type Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  InstallationService,
  localDate,
} from '../installation/installation.service';
import type { JwtPayload } from './jwt.strategy';
import type {
  EmployeeProfile,
  LoginResponse,
  RefreshResponse,
} from './auth.dto';

const ACCESS_TTL = '15m';
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL = '7d';
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
const ACCOUNT_ATTEMPT_LIMIT = 5;
const SOURCE_ATTEMPT_LIMIT = 100;
// A fixed cost-10 bcrypt hash keeps unknown accounts on the same expensive
// password-verification path as production employee accounts.
const DUMMY_PASSWORD_HASH =
  '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

interface LoginLimitKey {
  key: string;
  limit: number;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly installation: InstallationService,
  ) {}

  async login(
    email: string,
    password: string,
    source: string,
  ): Promise<LoginResponse> {
    const normalizedEmail = email.trim().toLowerCase();
    const limitKeys = this.loginLimitKeys(normalizedEmail, source);
    const retryAfterSeconds = await this.reserveLoginAttempt(limitKeys);
    if (retryAfterSeconds !== null) {
      throw this.loginRateLimited(retryAfterSeconds);
    }
    const [employee, settings] = await Promise.all([
      this.prisma.employee.findUnique({ where: { email: normalizedEmail } }),
      this.installation.getSettings(),
    ]);
    const passwordMatches = await bcrypt.compare(
      password,
      employee?.passwordHash ?? DUMMY_PASSWORD_HASH,
    );
    const actorAllowed =
      employee?.isActive &&
      (settings.mode !== 'Solo' || settings.ownerEmployeeId === employee.id);
    if (
      !actorAllowed ||
      !employee.email ||
      !employee.passwordHash ||
      !passwordMatches
    ) {
      throw new UnauthorizedException('Invalid credentials');
    }
    await this.completeSuccessfulLogin(limitKeys);

    const sessionId = randomUUID();
    const issued = await this.issueTokenPair(sessionId, {
      sub: employee.id,
      email: employee.email,
      role: employee.role,
      ver: employee.authVersion,
    });
    await this.prisma.authSession.create({
      data: {
        id: sessionId,
        employeeId: employee.id,
        refreshTokenHash: issued.refreshTokenHash,
        expiresAt: issued.refreshExpiresAt,
      },
    });
    const showBirthdayGreeting =
      settings.mode === 'Team' && isBirthdayToday(employee.birthDate);
    return {
      ...issued.tokens,
      employee: this.toProfile(employee),
      showBirthdayGreeting,
    };
  }

  async getProfile(employeeId: string): Promise<EmployeeProfile> {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
    });
    if (!employee || !employee.isActive) {
      throw new UnauthorizedException('Account is no longer active');
    }
    return this.toProfile(employee);
  }

  async changePassword(
    employeeId: string,
    currentPassword: string,
    newPassword: string,
  ) {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
    });
    if (
      !employee?.isActive ||
      !employee.passwordHash ||
      !(await bcrypt.compare(currentPassword, employee.passwordHash))
    )
      throw new UnauthorizedException('Current password is incorrect');
    const passwordHash = await bcrypt.hash(newPassword, 10);
    const changed = await this.prisma.$transaction(async (tx) => {
      await this.lockEmployeeAuth(tx, employeeId);
      const result = await tx.employee.updateMany({
        where: { id: employeeId, passwordHash: employee.passwordHash },
        data: { passwordHash, authVersion: { increment: 1 } },
      });
      if (result.count) {
        await tx.authSession.updateMany({
          where: { employeeId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return result;
    });
    if (!changed.count)
      throw new UnauthorizedException(
        'Password already changed; sign in again',
      );
    return { changed: true };
  }

  async updateOwnProfile(
    employeeId: string,
    dto: { firstName: string; lastName: string; email: string },
  ): Promise<EmployeeProfile> {
    await this.installation.requireOwner(employeeId);
    const firstName = dto.firstName.trim(),
      lastName = dto.lastName.trim();
    if (!firstName || !lastName)
      throw new BadRequestException('A name is required');
    try {
      return this.toProfile(
        await this.prisma.employee.update({
          where: { id: employeeId },
          data: { firstName, lastName, email: dto.email.trim().toLowerCase() },
        }),
      );
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException('Email is already in use');
      throw error;
    }
  }

  async updatePreferences(
    employeeId: string,
    themePreference: ThemePreference,
  ): Promise<EmployeeProfile> {
    const updated = await this.prisma.employee
      .update({
        where: { id: employeeId },
        data: { themePreference },
      })
      .catch(() => {
        throw new NotFoundException('Employee not found');
      });
    return this.toProfile(updated);
  }

  private toProfile(employee: {
    id: string;
    email: string | null;
    firstName: string;
    lastName: string;
    role: string;
    themePreference: ThemePreference;
  }): EmployeeProfile {
    if (!employee.email)
      throw new UnauthorizedException('Account has no personal login');
    return {
      id: employee.id,
      email: employee.email,
      firstName: employee.firstName,
      lastName: employee.lastName,
      role: employee.role,
      themePreference: employee.themePreference,
    };
  }

  async refresh(refreshToken: string): Promise<RefreshResponse> {
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(refreshToken);
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
    if (payload.typ !== 'refresh' || !payload.sid || !payload.sub) {
      throw new UnauthorizedException('Invalid refresh token');
    }
    const employeeId = payload.sub;
    const sessionId = payload.sid;
    await this.installation.assertActorAccess(employeeId);
    const presentedHash = this.hash(refreshToken);
    const tokens = await this.prisma.$transaction(async (tx) => {
      await this.lockEmployeeAuth(tx, employeeId);
      await this.lockSession(tx, sessionId);
      const [session, employee] = await Promise.all([
        tx.authSession.findUnique({ where: { id: sessionId } }),
        tx.employee.findUnique({ where: { id: employeeId } }),
      ]);
      const now = new Date();
      const sessionMatches =
        session?.employeeId === employeeId &&
        !session.revokedAt &&
        session.expiresAt > now &&
        session.refreshTokenHash === presentedHash;
      const employeeMatches =
        employee?.isActive && (payload.ver ?? 0) === employee.authVersion;
      if (
        !sessionMatches ||
        !employeeMatches ||
        !employee.email ||
        !employee.passwordHash
      ) {
        // A validly signed token for an existing family that is no longer the
        // current token is a replay. Revoke the family so the token minted by
        // the winning rotation cannot be used either.
        if (session && !session.revokedAt) {
          await tx.authSession.update({
            where: { id: session.id },
            data: { revokedAt: now },
          });
        }
        return null;
      }
      const issued = await this.issueTokenPair(session.id, {
        sub: employee.id,
        email: employee.email,
        role: employee.role,
        ver: employee.authVersion,
      });
      await tx.authSession.update({
        where: { id: session.id },
        data: {
          refreshTokenHash: issued.refreshTokenHash,
          expiresAt: issued.refreshExpiresAt,
          lastRotatedAt: now,
        },
      });
      return issued.tokens;
    });
    if (!tokens) throw new UnauthorizedException('Invalid refresh token');
    return tokens;
  }

  async logout(refreshToken: string): Promise<void> {
    let payload: JwtPayload;
    try {
      // Logout remains useful when the short-lived access or refresh token has
      // just expired. Signature verification is still mandatory.
      payload = await this.jwt.verifyAsync<JwtPayload>(refreshToken, {
        ignoreExpiration: true,
      });
    } catch {
      return;
    }
    if (payload.typ !== 'refresh' || !payload.sid || !payload.sub) return;
    const employeeId = payload.sub;
    const sessionId = payload.sid;
    await this.prisma.$transaction(async (tx) => {
      await this.lockSession(tx, sessionId);
      await tx.authSession.updateMany({
        where: {
          id: sessionId,
          employeeId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    });
  }

  /**
   * Sign a fresh access + refresh token for the same identity. Both share
   * the same signing secret; they're disambiguated by the `typ` claim and
   * by their TTL. We rotate refresh tokens on every refresh so a leaked
   * pair has at most a 7-day window.
   */
  private async issueTokenPair(
    sessionId: string,
    base: Omit<JwtPayload, 'typ' | 'sid'>,
  ): Promise<{
    tokens: RefreshResponse;
    refreshTokenHash: string;
    refreshExpiresAt: Date;
  }> {
    // `jwtid` ensures every token has a unique string even when signed at the
    // same second with the same payload (otherwise login + immediate refresh
    // would mint identical access tokens).
    const accessToken = await this.jwt.signAsync(
      { ...base, sid: sessionId, typ: 'access' satisfies JwtPayload['typ'] },
      { expiresIn: ACCESS_TTL, jwtid: randomUUID() },
    );
    const refreshToken = await this.jwt.signAsync(
      { ...base, sid: sessionId, typ: 'refresh' satisfies JwtPayload['typ'] },
      { expiresIn: REFRESH_TTL, jwtid: randomUUID() },
    );
    return {
      tokens: { accessToken, refreshToken, expiresIn: ACCESS_TTL_SECONDS },
      refreshTokenHash: this.hash(refreshToken),
      refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    };
  }

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private loginLimitKeys(email: string, source: string): LoginLimitKey[] {
    return [
      {
        key: this.hash(`account:${email}`),
        limit: ACCOUNT_ATTEMPT_LIMIT,
      },
      {
        key: this.hash(`source:${source || 'unknown-peer'}`),
        limit: SOURCE_ATTEMPT_LIMIT,
      },
    ];
  }

  private async reserveLoginAttempt(
    keys: LoginLimitKey[],
  ): Promise<number | null> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockLoginKeys(tx, keys);
      const now = new Date();
      await tx.loginAttemptState.deleteMany({
        where: { expiresAt: { lte: now } },
      });
      const rows = await tx.loginAttemptState.findMany({
        where: { key: { in: keys.map(({ key }) => key) } },
      });
      const rowsByKey = new Map(rows.map((row) => [row.key, row]));
      const activeRetryAfter = rows.reduce((maximum, row) => {
        const remaining = row.lockedUntil
          ? row.lockedUntil.getTime() - now.getTime()
          : 0;
        return Math.max(maximum, remaining);
      }, 0);
      if (activeRetryAfter > 0) {
        return Math.max(1, Math.ceil(activeRetryAfter / 1000));
      }

      let retryAfter = 0;
      for (const { key, limit } of keys) {
        const current = rowsByKey.get(key);
        const reset =
          !current ||
          now.getTime() - current.windowStartedAt.getTime() >= LOGIN_WINDOW_MS;
        const attemptCount = reset ? 1 : current.attemptCount + 1;
        const windowStartedAt = reset ? now : current.windowStartedAt;
        const windowExpiresAt = windowStartedAt.getTime() + LOGIN_WINDOW_MS;
        const lockedUntil =
          attemptCount > limit
            ? new Date(Math.max(windowExpiresAt, now.getTime() + LOGIN_LOCK_MS))
            : reset
              ? null
              : current.lockedUntil;
        const expiresAt = new Date(
          Math.max(windowExpiresAt, lockedUntil?.getTime() ?? 0),
        );
        await tx.loginAttemptState.upsert({
          where: { key },
          create: {
            key,
            attemptCount,
            windowStartedAt,
            lockedUntil,
            expiresAt,
          },
          update: {
            attemptCount,
            windowStartedAt,
            lockedUntil,
            expiresAt,
          },
        });
        if (lockedUntil) {
          retryAfter = Math.max(
            retryAfter,
            lockedUntil.getTime() - now.getTime(),
          );
        }
      }
      return retryAfter > 0 ? Math.max(1, Math.ceil(retryAfter / 1000)) : null;
    });
  }

  private async completeSuccessfulLogin(keys: LoginLimitKey[]): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockLoginKeys(tx, keys);
      await tx.loginAttemptState.deleteMany({ where: { key: keys[0].key } });
      const source = await tx.loginAttemptState.findUnique({
        where: { key: keys[1].key },
      });
      const now = new Date();
      // Remove only this successful request's reservation. If other parallel
      // attempts already locked the source, preserving that lock takes priority.
      if (source && (!source.lockedUntil || source.lockedUntil <= now)) {
        if (source.attemptCount <= 1) {
          await tx.loginAttemptState.delete({ where: { key: source.key } });
        } else {
          await tx.loginAttemptState.update({
            where: { key: source.key },
            data: {
              attemptCount: { decrement: 1 },
              lockedUntil: null,
            },
          });
        }
      }
    });
  }

  private async lockLoginKeys(
    tx: Prisma.TransactionClient,
    keys: LoginLimitKey[],
  ): Promise<void> {
    for (const key of keys.map(({ key }) => key).sort()) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`auth-login:${key}`}, 0))`;
    }
  }

  private async lockEmployeeAuth(
    tx: Prisma.TransactionClient,
    employeeId: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`auth-employee:${employeeId}`}, 0))`;
  }

  private async lockSession(
    tx: Prisma.TransactionClient,
    sessionId: string,
  ): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`auth-session:${sessionId}`}, 0))`;
  }

  private loginRateLimited(retryAfterSeconds: number): HttpException {
    return new HttpException(
      {
        code: 'AUTH_LOGIN_RATE_LIMITED',
        message: 'Too many login attempts; try again later',
        retryAfterSeconds,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

/**
 * Birthday comparison for the post-login greeting. The stored birthDate is a
 * PostgreSQL calendar date, so month and day are read in UTC; `localDate()`
 * resolves the installation's calendar day (TZ-aware).
 */
function isBirthdayToday(birthDate: Date | null | undefined): boolean {
  if (!birthDate) return false;
  const today = localDate();
  const birthMonthDay = `${String(birthDate.getUTCMonth() + 1).padStart(2, '0')}-${String(birthDate.getUTCDate()).padStart(2, '0')}`;
  return today.slice(5, 10) === birthMonthDay;
}
