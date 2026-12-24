import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';

// Bound buffered transfers *before* multipart parsing, through completion or disconnect.
@Injectable()
export class AttachmentCapacityGuard implements CanActivate {
  private active = 0;
  canActivate(context: ExecutionContext) {
    if (this.active >= 4)
      throw new ServiceUnavailableException('Attachment capacity reached');
    const res = context.switchToHttp().getResponse<Response>();
    this.active++;
    const release = () => {
      res.off('close', release);
      res.off('finish', release);
      this.active--;
    };
    res.once('close', release);
    res.once('finish', release);
    return true;
  }
}
