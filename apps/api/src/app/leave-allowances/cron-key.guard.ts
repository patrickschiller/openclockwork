import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { SecurityConfig } from '../security/security.module';

interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
}

/**
 * Header-based guard for unattended cron callers. Reads CRON_API_KEY from
 * config and compares against the `X-Cron-Key` request header used by
 * the scheduler for carry-over expiry.
 */
@Injectable()
export class CronKeyGuard implements CanActivate {
  constructor(private readonly security: SecurityConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<RequestLike>();
    const raw = req.headers['x-cron-key'];
    if (!this.security.keys.headerMatches('cron', raw)) {
      throw new UnauthorizedException('Invalid or missing X-Cron-Key');
    }
    return true;
  }
}
