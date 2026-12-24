import {
  BadRequestException,
  ServiceUnavailableException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { JwtUser } from '../auth/jwt.strategy';
import { STORAGE_ADAPTER, type StorageAdapter } from './storage-adapter';
import { toAttachmentDto, type AttachmentDto } from './attachments.dto';

import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { SecurityConfig } from '../security/security.module';
import {
  originalLimit as MAX_SIZE_BYTES,
  openAttachment,
  overhead,
  seal,
} from '../security/envelope';

// Whitelist mirrors the extension whitelist in LocalFsStorageAdapter —
// validated *here* because the storage adapter must not know about HTTP.
const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/heic',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
]);

export interface AttachmentFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly security: SecurityConfig,
    @Inject(STORAGE_ADAPTER) private readonly storage: StorageAdapter,
  ) {}

  async upload(
    actor: JwtUser,
    requestId: string,
    file: AttachmentFile,
  ): Promise<AttachmentDto> {
    if (!file) throw new BadRequestException('No file provided');
    if (file.size > MAX_SIZE_BYTES) {
      throw new PayloadTooLargeException(
        `File exceeds the ${MAX_SIZE_BYTES} byte limit`,
      );
    }
    if (!ALLOWED_MIME.has(file.mimetype)) {
      throw new BadRequestException(`Unsupported MIME type "${file.mimetype}"`);
    }
    const request = await this.findAndAssertRequestAccess(
      actor,
      requestId,
      'write',
    );
    if (request.type !== 'SpecialLeave') {
      // Tighten the scope: today only Sonderurlaub needs Belege. Other
      // request types can opt-in later by relaxing this check.
      throw new BadRequestException(
        'Attachments are only supported for SpecialLeave requests',
      );
    }

    const metadata = {
      id: randomUUID(),
      requestId: request.id,
      fileName: Array.from(file.originalname).slice(0, 255).join(''),
      mimeType: file.mimetype,
      sizeBytes: file.size,
      uploadedById: actor.id,
    };
    const { policy, keys } = this.security;
    const encrypted = policy.encryptFiles
      ? seal(keys, policy.installationId, metadata, file.buffer)
      : null;
    const { storageKey } = await this.storage.put({
      requestId: request.id,
      fileName: encrypted ? 'object' : metadata.fileName,
      data: encrypted?.data ?? file.buffer,
    });
    // A DB commit with an uncertain outcome must never lose its file. The
    // operator's inventory reports unreferenced objects for reconciliation.
    await this.security.assertCurrent();
    await this.recheck(actor, request.id);
    const row = await this.prisma.requestAttachment.create({
      data: {
        ...metadata,
        ...encrypted?.metadata,
        storageKey,
      },
    });
    return toAttachmentDto(row);
  }

  async list(actor: JwtUser, requestId: string): Promise<AttachmentDto[]> {
    await this.findAndAssertRequestAccess(actor, requestId, 'read');
    const rows = await this.prisma.requestAttachment.findMany({
      where: { requestId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toAttachmentDto);
  }

  async download(
    actor: JwtUser,
    attachmentId: string,
  ): Promise<{ stream: NodeJS.ReadableStream; meta: AttachmentDto }> {
    const row = await this.prisma.requestAttachment.findUnique({
      where: { id: attachmentId },
    });
    if (!row)
      throw new NotFoundException(`Attachment ${attachmentId} not found`);
    await this.findAndAssertRequestAccess(actor, row.requestId, 'read');
    let data: Buffer;
    try {
      const stream = await this.storage.get(row.storageKey);
      const parts: Buffer[] = [];
      let size = 0;
      for await (const part of stream) {
        const chunk = Buffer.from(part);
        size += chunk.length;
        if (size > MAX_SIZE_BYTES + overhead) throw Error('Oversize object');
        parts.push(chunk);
      }
      data = openAttachment(
        this.security.keys,
        this.security.policy.installationId,
        row,
        Buffer.concat(parts),
      );
    } catch {
      throw new ServiceUnavailableException(
        'Attachment unreadable or integrity check failed',
      );
    }
    await this.security.assertCurrent();
    await this.recheck(actor, row.requestId);
    if (
      !(await this.prisma.requestAttachment.findFirst({
        where: {
          id: row.id,
          requestId: row.requestId,
          storageKey: row.storageKey,
          storageFormat: row.storageFormat,
          kekVersion: row.kekVersion,
          wrappedKey: row.wrappedKey,
          sizeBytes: row.sizeBytes,
          mimeType: row.mimeType,
          fileName: row.fileName,
          uploadedById: row.uploadedById,
        },
        select: { id: true },
      }))
    )
      throw new NotFoundException('Attachment changed');
    return { stream: Readable.from(data), meta: toAttachmentDto(row) };
  }

  private async recheck(actor: JwtUser, requestId: string) {
    const live = await this.prisma.authSession.findFirst({
      where: {
        id: actor.sessionId,
        employeeId: actor.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
        employee: {
          isActive: true,
          role: actor.role,
          authVersion: actor.authVersion,
          recoveryRequired: false,
        },
      },
      select: { id: true },
    });
    if (!actor.sessionId || !live) throw new ForbiddenException();
    return this.findAndAssertRequestAccess(actor, requestId, 'read');
  }

  async remove(actor: JwtUser, attachmentId: string): Promise<void> {
    const row = await this.prisma.requestAttachment.findUnique({
      where: { id: attachmentId },
    });
    if (!row)
      throw new NotFoundException(`Attachment ${attachmentId} not found`);
    const request = await this.findAndAssertRequestAccess(
      actor,
      row.requestId,
      'write',
    );
    // Don't let an employee delete attachments off an already-decided
    // request — that would erase audit trail. HRAdmin can still clean up.
    if (
      actor.role !== 'HRAdmin' &&
      (request.workflowState === 'Approved' ||
        request.workflowState === 'Rejected')
    ) {
      throw new ForbiddenException(
        'Attachments on a decided request can only be removed by an HRAdmin',
      );
    }
    await this.prisma.requestAttachment.delete({
      where: { id: attachmentId, storageKey: row.storageKey },
    });
    await this.storage.delete(row.storageKey);
  }

  /**
   * Access rules for both read and write:
   *   - owner of the request: read + write (until decided, see above)
   *   - currently-assigned approver: read + write
   *   - HRAdmin: read + write
   *   - everyone else: forbidden
   */
  private async findAndAssertRequestAccess(
    actor: JwtUser,
    requestId: string,
    _mode: 'read' | 'write',
  ) {
    const request = await this.prisma.request.findUnique({
      where: { id: requestId },
    });
    if (!request) throw new NotFoundException(`Request ${requestId} not found`);
    if (actor.role === 'HRAdmin') return request;
    if (actor.id === request.employeeId) return request;
    if (request.currentApproverId && actor.id === request.currentApproverId)
      return request;
    throw new ForbiddenException(
      'You may not access attachments on this request',
    );
  }
}
