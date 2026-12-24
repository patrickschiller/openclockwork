import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Employee, Prisma } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { PrismaService } from '../prisma/prisma.service';
import type { JwtUser } from '../auth/jwt.strategy';
import { SecurityConfig } from './security.module';

export function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
export function recoveryDigest(employeeId: string, code: string) {
  return digest('ocw/recovery/v1:' + employeeId + ':' + code);
}
function denied(): never {
  throw new UnauthorizedException({
    code: 'FACTOR_DENIED',
    message: 'Verification unsuccessful',
  });
}
// Only a successfully issued, short-lived next step is not a failed factor.
// Distinguish it by type, never by client-supplied response fields.
export class FactorStepRequired extends UnauthorizedException {}
const lifetime = 120000;
export type FactorContext = {
  transport: 'browser';
  binding: string;
  challengeId?: string;
  assertion?: unknown;
  recoveryCode?: string;
  demo: boolean;
};

export async function readyForRole(
  tx: Prisma.TransactionClient,
  employeeId?: string,
) {
  const policy = await tx.securityPolicy.findUniqueOrThrow({
    where: { id: 1 },
  });
  if (!policy.adminMfa) return true;
  if (employeeId && policy.browserOrigin) {
    const ready = await tx.employee.findFirst({
      where: {
        id: employeeId,
        recoveryRequired: false,
        mfaConfirmedAt: { not: null },
        recoveryVerifiedAt: { not: null },
        passkeys: {
          some: {
            rpId: new URL(policy.browserOrigin).hostname,
            lastUsedAt: { not: null },
          },
        },
        recoveryCodes: { some: { emergency: false } },
      },
      select: { id: true },
    });
    return !!ready;
  }
  return false;
}
export async function assertReadyForRole(
  tx: Prisma.TransactionClient,
  employeeId?: string,
) {
  if (await readyForRole(tx, employeeId)) return;
  throw new ConflictException({
    code: 'MFA_SETUP_REQUIRED',
    message:
      'Enroll and test a passkey and recovery codes before assigning this role',
  });
}
@Injectable()
export class FactorsService {
  constructor(
    private readonly db: PrismaService,
    private readonly security: SecurityConfig,
  ) {}
  private rp() {
    const origin = this.security.policy.browserOrigin;
    if (!origin || this.security.profile.demo)
      throw new ForbiddenException('Passkeys unavailable');
    return { origin, id: new URL(origin).hostname };
  }
  private binding(value: string) {
    return digest(
      JSON.stringify([
        this.security.policy.installationId,
        this.rp().origin,
        value,
      ]),
    );
  }
  private async issue(
    employee: Employee,
    purpose: string,
    binding: string,
    challenge: string,
  ) {
    const now = Date.now();
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'auth-employee:' + employee.id}, 0))`;
      if (
        !(await tx.employee.findFirst({
          where: {
            id: employee.id,
            isActive: true,
            authVersion: employee.authVersion,
          },
        }))
      )
        denied();
      await tx.factorTransaction.deleteMany({
        where: { expiresAt: { lte: new Date(now) } },
      });
      if (
        (await tx.factorTransaction.count({
          where: { employeeId: employee.id },
        })) >= 10
      )
        denied();
      return (
        await tx.factorTransaction.create({
          data: {
            employeeId: employee.id,
            purpose,
            binding: this.binding(binding),
            authVersion: employee.authVersion,
            challenge,
            expiresAt: new Date(now + lifetime),
          },
        })
      ).id;
    });
  }
  private async claim(
    id: string,
    purpose: string,
    binding: string,
    employeeId?: string,
  ) {
    const where = {
      id,
      purpose,
      binding: this.binding(binding),
      employeeId,
      expiresAt: { gt: new Date() },
    };
    const challenge = await this.db.factorTransaction.findFirst({
      where,
      include: { employee: true },
    });
    if (
      !challenge ||
      (await this.db.factorTransaction.deleteMany({ where })).count !== 1 ||
      challenge.authVersion !== challenge.employee.authVersion ||
      !challenge.employee.isActive ||
      !challenge.employee.email
    )
      denied();
    return challenge;
  }
  async authenticate(employee: Employee, context?: FactorContext) {
    if (!context || context.demo || this.security.profile.demo) denied();
    const rp = this.rp();
    if (context.recoveryCode) {
      const flow = await this.recover(
        employee,
        context.recoveryCode,
        context.binding,
      );
      // A recovery authorization can only create a new credential; never a session.
      throw new FactorStepRequired({ code: 'REGISTER_REPLACEMENT', ...flow });
    }
    if (employee.recoveryRequired) denied();
    if (!context.challengeId && !context.assertion) {
      const credentials = await this.db.webPasskey.findMany({
        where: { employeeId: employee.id, rpId: rp.id },
        select: { id: true },
      });
      if (!credentials.length) denied();
      const options = await generateAuthenticationOptions({
        rpID: rp.id,
        timeout: lifetime,
        userVerification: 'required',
        allowCredentials: credentials,
      });
      const challengeId = await this.issue(
        employee,
        'authenticate',
        context.binding,
        options.challenge,
      );
      throw new FactorStepRequired({
        code: 'FACTOR_REQUIRED',
        options,
        challengeId,
      });
    }
    if (!context.challengeId || !context.assertion) denied();
    const flow = await this.claim(
      context.challengeId,
      'authenticate',
      context.binding,
      employee.id,
    );
    const assertion = context.assertion as AuthenticationResponseJSON;
    if (
      typeof assertion.id !== 'string' ||
      assertion.id.length > 2048 ||
      flow.authVersion !== employee.authVersion
    )
      denied();
    const credential = await this.db.webPasskey.findFirst({
      where: { id: assertion.id, employeeId: employee.id, rpId: rp.id },
    });
    if (!credential) denied();
    const result = await verifyAuthenticationResponse({
      response: assertion,
      expectedChallenge: flow.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      requireUserVerification: true,
      credential: {
        id: credential.id,
        publicKey: Uint8Array.from(credential.publicKey),
        counter: Number(credential.counter),
      },
    }).catch(denied);
    if (!result.verified || !result.authenticationInfo.userVerified) denied();
    const updated = await this.db.webPasskey.updateMany({
      where: {
        id: credential.id,
        employeeId: employee.id,
        counter: credential.counter,
      },
      data: {
        counter: result.authenticationInfo.newCounter,
        lastUsedAt: new Date(),
      },
    });
    if (!updated.count) denied();
    return true;
  }
  private async fresh(user: JwtUser, refresh: string) {
    if (!user.sessionId) denied();
    const session = await this.db.authSession.findFirst({
      where: {
        id: user.sessionId,
        employeeId: user.id,
        transport: 'browser',
        revokedAt: null,
        refreshTokenHash: digest(refresh),
        expiresAt: { gt: new Date() },
        createdAt: { gt: new Date(Date.now() - 300000) },
      },
      include: { employee: true },
    });
    if (
      !session ||
      !session.employee.isActive ||
      !session.employee.email ||
      session.employee.authVersion !== user.authVersion ||
      (session.employee.mfaConfirmedAt && !session.factorVerified) ||
      session.employee.recoveryRequired
    )
      denied();
    return session.employee;
  }
  async start(user: JwtUser, refresh: string) {
    const employee = await this.fresh(user, refresh);
    if (!user.sessionId) denied();
    return this.registration(employee, 'register', user.sessionId);
  }
  private async registration(
    employee: Employee,
    purpose: 'register' | 'replace',
    binding: string,
  ) {
    const rp = this.rp();
    const existing = await this.db.webPasskey.findMany({
      where: { employeeId: employee.id, rpId: rp.id },
      select: { id: true },
    });
    if (existing.length >= 8 && purpose === 'register')
      throw new ConflictException('Credential limit reached');
    if (!employee.email) denied();
    const options = await generateRegistrationOptions({
      rpID: rp.id,
      rpName: 'OpenClockwork',
      userName: employee.email,
      userID: Uint8Array.from(Buffer.from(this.binding(employee.id), 'hex')),
      authenticatorSelection: {
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: lifetime,
      attestationType: 'none',
      excludeCredentials: existing,
    });
    return {
      options,
      challengeId: await this.issue(
        employee,
        purpose,
        binding,
        options.challenge,
      ),
    };
  }
  async finish(
    id: string,
    attestation: unknown,
    binding: string,
    user?: JwtUser,
    refresh?: string,
  ) {
    const rp = this.rp();
    if (user) await this.fresh(user, refresh ?? '');
    const flow = await this.claim(
      id,
      user ? 'register' : 'replace',
      user ? (user.sessionId ?? denied()) : binding,
      user?.id,
    );
    const registration = await verifyRegistrationResponse({
      response: attestation as RegistrationResponseJSON,
      expectedChallenge: flow.challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.id,
      requireUserVerification: true,
    }).catch(denied);
    if (!registration.verified || !registration.registrationInfo.userVerified)
      denied();
    const { credential } = registration.registrationInfo;
    const employeeId = flow.employeeId;
    const codes = Array.from({ length: 10 }, () =>
      randomBytes(20).toString('base64url'),
    );
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'auth-employee:' + employeeId}, 0))`;
      const settings = await tx.installationSettings.findUnique({
        where: { id: 1 },
      });
      if (settings?.mode === 'Solo' && settings.ownerEmployeeId !== employeeId)
        denied();
      if (
        user &&
        !(await tx.authSession.findFirst({
          where: {
            id: user.sessionId,
            employeeId,
            transport: 'browser',
            revokedAt: null,
            expiresAt: { gt: new Date() },
            refreshTokenHash: digest(refresh ?? ''),
          },
        }))
      )
        denied();
      const changed = await tx.employee.updateMany({
        where: {
          id: employeeId,
          isActive: true,
          authVersion: flow.authVersion,
          email: flow.employee.email,
          recoveryRequired: !user,
        },
        data: {
          mfaConfirmedAt: new Date(),
          recoveryRequired: false,
          recoveryVerifiedAt: null,
          authVersion: { increment: 1 },
        },
      });
      if (!changed.count) denied();
      if (!user) await tx.webPasskey.deleteMany({ where: { employeeId } });
      await tx.webPasskey.create({
        data: {
          id: credential.id,
          employeeId,
          counter: credential.counter,
          publicKey: Uint8Array.from(credential.publicKey),
          rpId: rp.id,
        },
      });
      await tx.webRecoveryCode.deleteMany({ where: { employeeId } });
      await tx.webRecoveryCode.createMany({
        data: codes.map((code) => ({
          hash: recoveryDigest(employeeId, code),
          employeeId,
        })),
      });
      await tx.factorTransaction.deleteMany({ where: { employeeId } });
      await tx.authSession.updateMany({
        where: { employeeId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.accountSecurityEvent.create({
        data: {
          employeeId,
          kind: user ? 'PasskeyRegistered' : 'FactorsReplaced',
        },
      });
    });
    return { codes };
  }
  async confirmBackup(user: JwtUser, code: string, refresh: string) {
    if (!user.factorVerified) denied();
    await this.fresh(user, refresh);
    await this.db.$transaction(async (tx) => {
      const employeeId = user.id;
      const changed = await tx.employee.updateMany({
        where: {
          id: employeeId,
          authVersion: user.authVersion,
          recoveryVerifiedAt: null,
          recoveryRequired: false,
        },
        data: { recoveryVerifiedAt: new Date() },
      });
      if (!changed.count) denied();
      const used = await tx.webRecoveryCode.deleteMany({
        where: {
          employeeId,
          emergency: false,
          hash: recoveryDigest(employeeId, code),
        },
      });
      if (
        !used.count ||
        !(await tx.webRecoveryCode.count({
          where: { employeeId, emergency: false },
        }))
      )
        denied();
      await tx.accountSecurityEvent.create({
        data: { employeeId, kind: 'RecoveryTested' },
      });
    });
    return { verified: true };
  }
  private async recover(employee: Employee, code: string, binding: string) {
    const employeeId = employee.id;
    const account = await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'auth-employee:' + employeeId}, 0))`;
      const now = new Date();
      const changed = await tx.webRecoveryCode.deleteMany({
        where: {
          employeeId,
          hash: recoveryDigest(employeeId, code),
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      });
      if (changed.count !== 1) denied();
      const updated = await tx.employee.updateMany({
        where: {
          id: employeeId,
          isActive: true,
          authVersion: employee.authVersion,
          passwordHash: employee.passwordHash,
          email: employee.email,
        },
        data: {
          authVersion: { increment: 1 },
          recoveryRequired: true,
          recoveryVerifiedAt: null,
        },
      });
      if (!updated.count) denied();
      await tx.authSession.updateMany({
        where: { employeeId, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.factorTransaction.deleteMany({ where: { employeeId } });
      await tx.accountSecurityEvent.create({
        data: { employeeId, kind: 'RecoveryStarted' },
      });
      return tx.employee.findUniqueOrThrow({ where: { id: employeeId } });
    });
    return this.registration(account, 'replace', binding);
  }
  async status(user: JwtUser) {
    const employeeId = user.id;
    const account = await this.db.employee.findUniqueOrThrow({
      where: { id: employeeId },
      select: {
        mfaConfirmedAt: true,
        recoveryVerifiedAt: true,
        passkeys: { select: { createdAt: true, lastUsedAt: true, rpId: true } },
        _count: { select: { recoveryCodes: { where: { emergency: false } } } },
      },
    });
    const events = await this.db.accountSecurityEvent.findMany({
      where: { employeeId },
      take: 5,
      orderBy: { occurredAt: 'desc' },
      select: { kind: true, occurredAt: true },
    });
    return {
      enabled: !!account.mfaConfirmedAt,
      confirmed: !!account.recoveryVerifiedAt,
      credentials: account.passkeys,
      codesRemaining: account._count.recoveryCodes,
      events,
      ...(user.role === 'HRAdmin'
        ? {
            controls: {
              strongPasswords: this.security.policy.strongPasswords,
              restrictedRole: this.security.policy.restrictedRole,
              protectedFiles: this.security.policy.encryptFiles,
              adminMfa: this.security.policy.adminMfa,
              managedKeys: !!this.security.policy.keyManifest,
              unmigrated: await this.db.requestAttachment.count({
                where: { storageFormat: 'plain-v1' },
              }),
            },
          }
        : {}),
    };
  }
}
