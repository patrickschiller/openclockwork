import {
  type ExecutionContext,
  type ExceptionFilter,
  type ArgumentsHost,
  Catch,
  HttpException,
  CanActivate,
  Global,
  Injectable,
  Module,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { APP_GUARD, APP_FILTER } from '@nestjs/core';
import { HashQueueFull } from './passwords';
import type { SecurityPolicy } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { assertRestrictedRole } from '../prisma/runtime-role';
import { KeyRegistry } from './keys';
import {
  configuredProfile,
  validateProfile,
  requiredVersions,
} from './profile';

@Catch(HashQueueFull)
class PasswordCapacityFilter implements ExceptionFilter<HashQueueFull> {
  catch(_error: HashQueueFull, host: ArgumentsHost) {
    const response = host
      .switchToHttp()
      .getResponse<import('express').Response>();
    response.setHeader('Retry-After', '5');
    response.status(503).json({
      code: 'AUTH_TEMPORARILY_BUSY',
      message: 'Please retry later',
    });
  }
}

@Injectable()
export class SecurityConfig implements OnModuleInit, CanActivate {
  readonly keys = new KeyRegistry(process.env);
  readonly profile = configuredProfile(process.env);
  private state!: SecurityPolicy;
  constructor(private readonly db: PrismaService) {}
  get policy() {
    return this.state;
  }
  async onModuleInit() {
    const row = await this.db.securityPolicy.findUniqueOrThrow({
      where: { id: 1 },
    });
    validateProfile(row, this.profile, this.keys);
    if (this.profile.restrictedRole) await assertRestrictedRole(this.db);
    if (row.keyManifest || row.encryptFiles) {
      const issues = await requiredVersions(this.db, this.keys);
      if (issues.length)
        throw new Error('Missing required key versions: ' + issues.join(', '));
    }
    this.state = row;
  }

  // A stale replica must not serve requests after an activation or emergency
  // cutover. No automatic downgrade if mounted settings disappear on restart.
  async assertCurrent() {
    const current = await this.db.securityPolicy.findUnique({
      where: { id: 1 },
      select: { revision: true },
    });
    if (!current || current.revision !== this.state?.revision)
      throw new ServiceUnavailableException(
        'Security configuration changed; restart required',
      );
  }
  async canActivate(context: ExecutionContext) {
    await this.assertCurrent();
    if (context.getType() === 'http') {
      const req = context
        .switchToHttp()
        .getRequest<import('express').Request>();
      const res = context
        .switchToHttp()
        .getResponse<import('express').Response>();
      if (/^\/api\/(?:auth|attachments|terminals)(?:\/|$)/.test(req.path))
        res.setHeader('Cache-Control', 'private, no-store');
      if (
        this.state.browserOrigin &&
        (req.headers.origin || req.headers['sec-fetch-site']) &&
        /^\/api\/(?:auth\/(?:login|refresh)|terminals\/pair)\/?$/i.test(
          req.path,
        )
      ) {
        throw new HttpException(
          {
            code: 'BROWSER_UPDATE_REQUIRED',
            message: 'Reload the current web application',
          },
          426,
        );
      }
    }
    return true;
  }
}
@Global()
@Module({
  providers: [
    SecurityConfig,
    { provide: APP_GUARD, useExisting: SecurityConfig },
    { provide: APP_FILTER, useClass: PasswordCapacityFilter },
  ],
  exports: [SecurityConfig],
})
export class SecurityModule {}
