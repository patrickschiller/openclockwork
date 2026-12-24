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

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly security: SecurityConfig) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<RequestLike>();
    const raw = req.headers['x-api-key'];
    if (!this.security.keys.headerMatches('erp', raw)) {
      throw new UnauthorizedException('Invalid or missing X-Api-Key');
    }
    return true;
  }
}
