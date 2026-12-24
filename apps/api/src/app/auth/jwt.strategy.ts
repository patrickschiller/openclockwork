import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { SecurityConfig } from '../security/security.module';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export type TokenType = 'access' | 'refresh';

export interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
  /** Server-side session family for tokens issued after session rotation. */
  sid?: string;
  /** Token type — guards against using a refresh-token as an access-token. */
  typ: TokenType;
  ver?: number;
  exp?: number;
}

export interface JwtUser {
  id: string;
  email: string;
  role: Role;
  authVersion?: number;
  sessionId?: string;
  factorVerified?: boolean;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly security: SecurityConfig,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      algorithms: ['HS256'],
      secretOrKeyProvider: (
        _req: unknown,
        token: string,
        done: (err: Error | null, key?: string) => void,
      ) => {
        try {
          done(null, security.keys.jwtSecret(token));
        } catch {
          done(new UnauthorizedException());
        }
      },
    });
  }

  async validate(payload: JwtPayload): Promise<JwtUser> {
    // Passport already verified the signature. Pre-session credentials are
    // a retired authorization class, not an alternative to a live family.
    // Preserve the forbidden response for signed legacy role claims.
    if (
      payload?.sub &&
      payload.typ === undefined &&
      payload.sid === undefined
    ) {
      throw new ForbiddenException('Session-bound credentials required');
    }
    if (
      !payload?.sub ||
      !payload.sid ||
      payload.typ !== 'access' ||
      !Number.isFinite(payload.exp)
    ) {
      throw new UnauthorizedException('Invalid access token');
    }
    const employee = await this.prisma.employee.findUnique({
      where: { id: payload.sub },
    });
    if (
      !employee?.isActive ||
      !employee.email ||
      (payload.ver ?? 0) !== employee.authVersion
    )
      throw new UnauthorizedException('Session no longer valid');
    const session = await this.prisma.authSession.findFirst({
      where: {
        id: payload.sid,
        employeeId: employee.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true, factorVerified: true },
    });
    if (
      !session ||
      employee.recoveryRequired ||
      ((employee.mfaConfirmedAt ||
        (this.security.policy.adminMfa && employee.role === 'HRAdmin')) &&
        !session.factorVerified)
    )
      throw new UnauthorizedException('Session no longer valid');
    return {
      id: employee.id,
      email: employee.email,
      role: employee.role,
      authVersion: payload.ver ?? 0,
      sessionId: session.id,
      factorVerified: session.factorVerified,
    };
  }
}
