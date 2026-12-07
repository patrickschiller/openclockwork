import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsInt,
  Min,
  IsEnum,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
} from 'class-validator';
import type { Request, Prisma } from '@prisma/client';

const REQUEST_TYPES = [
  'Vacation',
  'HomeOffice',
  'SpecialLeave',
  'TimeAdjustment',
] as const;

export class CreateRequestDto {
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  targetTimeEntryId?: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  expectedTargetRevision?: number | null;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  employeeId!: string;

  @ApiProperty({ enum: REQUEST_TYPES })
  @IsEnum(REQUEST_TYPES)
  type!: (typeof REQUEST_TYPES)[number];

  @ApiProperty({ format: 'date-time', example: '2026-08-03T00:00:00.000Z' })
  @IsISO8601()
  from!: string;

  @ApiProperty({ format: 'date-time', example: '2026-08-07T00:00:00.000Z' })
  @IsISO8601()
  to!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string | null;
}

export class CreateVacationDto {
  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  targetTimeEntryId?: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  expectedTargetRevision?: number | null;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  employeeId!: string;

  @ApiProperty({ format: 'date-time' })
  @IsISO8601()
  from!: string;

  @ApiProperty({ format: 'date-time' })
  @IsISO8601()
  to!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  substituteId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string | null;

  @ApiPropertyOptional({
    default: false,
    description: 'Take the first day as a half-day',
  })
  @IsOptional()
  @IsBoolean()
  halfDayStart?: boolean;

  @ApiPropertyOptional({
    default: false,
    description: 'Take the last day as a half-day',
  })
  @IsOptional()
  @IsBoolean()
  halfDayEnd?: boolean;
}

/** Complete editable values. Request type and owner are immutable. */
export class UpdateDraftRequestDto extends OmitType(CreateVacationDto, [
  'employeeId',
] as const) {
  @ApiProperty({
    format: 'date-time',
    description:
      'updatedAt from the version being edited; stale writes return 409',
  })
  @IsISO8601()
  expectedUpdatedAt!: string;
}

export class TransitionDto {
  @ApiPropertyOptional({
    format: 'date-time',
    description:
      'Displayed updatedAt for this decision. When supplied, changed/resubmitted requests are rejected with 409; omitted for legacy clients only.',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  expectedUpdatedAt?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  actorId!: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;
}

export class ManagerApproveDto extends TransitionDto {
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresHrConfirmation?: boolean;
}

export class TransitionWithRequiredNoteDto {
  @ApiPropertyOptional({
    format: 'date-time',
    description:
      'Displayed updatedAt for this decision. When supplied, changed/resubmitted requests are rejected with 409; omitted for legacy clients only.',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  expectedUpdatedAt?: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  actorId!: string;

  @ApiProperty({ maxLength: 2000 })
  @IsString()
  @MaxLength(2000)
  note!: string;
}

export class BulkApproveDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  actorId!: string;

  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('all', { each: true })
  ids!: string[];

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresHrConfirmation?: boolean;
}

export class BulkRejectDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  actorId!: string;

  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('all', { each: true })
  ids!: string[];

  @ApiProperty({ maxLength: 2000 })
  @IsString()
  @MaxLength(2000)
  note!: string;
}

export interface BulkResult {
  id: string;
  ok: boolean;
  workflowState?: string;
  status?: string;
  error?: string;
}

export class VacationSearchQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  employeeId!: string;

  @ApiProperty({
    format: 'date',
    description:
      'First calendar day of the inclusive search range (up to 1830 days).',
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from!: string;

  @ApiProperty({
    format: 'date',
    description: 'Last calendar day of the search range.',
  })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to!: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 200, default: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Cursor returned as nextCursor for the same search.',
  })
  @IsOptional()
  @IsUUID()
  cursor?: string;
}

export class RequestDto {
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  targetTimeEntryId!: string | null;
  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  expectedTargetRevision!: number | null;
  @ApiProperty({
    type: 'object',
    nullable: true,
    additionalProperties: true,
    description:
      'Immutable server-captured original time-entry values, including id, revision, clockIn, clockOut and break-policy snapshot.',
  })
  targetTimeEntryBefore!: Prisma.JsonValue | null;

  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ format: 'uuid' })
  employeeId!: string;
  @ApiProperty()
  employeeName!: string;
  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
  @ApiProperty({ enum: REQUEST_TYPES })
  type!: string;
  @ApiProperty()
  status!: string;
  @ApiProperty()
  workflowState!: string;
  @ApiProperty({ format: 'date-time' })
  from!: string;
  @ApiProperty({ format: 'date-time' })
  to!: string;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
  @ApiProperty()
  requiresApproval!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  approverId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  currentApproverId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  substituteId!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  substituteAcceptedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  hrConfirmedAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  cancelledAt!: string | null;
  @ApiProperty()
  calculatedDays!: number;
  @ApiProperty()
  halfDayStart!: boolean;
  @ApiProperty()
  halfDayEnd!: boolean;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  decidedAt!: string | null;
  @ApiProperty({ type: String, nullable: true })
  decisionNote!: string | null;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class VacationSearchPageDto {
  @ApiProperty({ type: [RequestDto] })
  items!: RequestDto[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  nextCursor!: string | null;
}

export function toRequestDto(
  r: Request & { employee: { firstName: string; lastName: string } },
): RequestDto {
  return {
    id: r.id,
    targetTimeEntryId: r.targetTimeEntryId,
    expectedTargetRevision: r.expectedTargetRevision,
    targetTimeEntryBefore: r.targetTimeEntryBefore,
    employeeId: r.employeeId,
    employeeName: `${r.employee.firstName} ${r.employee.lastName}`,
    updatedAt: r.updatedAt.toISOString(),
    type: r.type,
    status: r.status,
    workflowState: r.workflowState,
    from: r.from.toISOString(),
    to: r.to.toISOString(),
    reason: r.reason,
    requiresApproval: r.requiresApproval,
    approverId: r.approverId,
    currentApproverId: r.currentApproverId,
    substituteId: r.substituteId,
    substituteAcceptedAt: r.substituteAcceptedAt
      ? r.substituteAcceptedAt.toISOString()
      : null,
    hrConfirmedAt: r.hrConfirmedAt ? r.hrConfirmedAt.toISOString() : null,
    cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
    calculatedDays: Number(r.calculatedDays),
    halfDayStart: r.halfDayStart,
    halfDayEnd: r.halfDayEnd,
    decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
    decisionNote: r.decisionNote,
    createdAt: r.createdAt.toISOString(),
  };
}

export interface RequestEventDto {
  id: string;
  requestId: string;
  at: string;
  actorId: string | null;
  kind: string;
  note: string | null;
}
