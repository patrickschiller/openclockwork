import { Transform } from 'class-transformer';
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
import {
  type Request,
  type Prisma,
  RequestEventKind,
  RequestStatus,
  WorkflowState,
} from '@prisma/client';

import {
  DurationWarningDto,
  durationWarning,
} from '../time-entries/duration-warning';

const REQUEST_TYPES = [
  'Vacation',
  'HomeOffice',
  'SpecialLeave',
  'TimeAdjustment',
] as const;

/**
 * Output-only type list: CorrectionPrompt requests are created exclusively via
 * POST /api/requests/correction-prompts and can never be created directly.
 */
const REQUEST_OUTPUT_TYPES = [...REQUEST_TYPES, 'CorrectionPrompt'] as const;

// Keep JSON types intact despite the application's implicit conversion:
// e.g. false and an empty string must not act as revision 0.
const rawField = () =>
  Transform(
    ({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key],
  );

export const ZONED_INSTANT =
  /T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

export class CreateCorrectionPromptDto {
  @ApiProperty({
    format: 'uuid',
    description:
      'Direct report of the current manager, or another employee for HR.',
  })
  @rawField()
  @IsUUID()
  employeeId!: string;

  @ApiProperty({
    format: 'uuid',
    description: 'Closed, non-voided target time entry of the employee.',
  })
  @rawField()
  @IsUUID()
  targetTimeEntryId!: string;

  @ApiProperty({ minimum: 0 })
  @rawField()
  @IsInt()
  @Min(0)
  expectedTargetRevision!: number;

  @ApiProperty({
    minLength: 1,
    maxLength: 2000,
    description: 'Non-blank reason; stored trimmed.',
  })
  @rawField()
  @IsString()
  @Matches(/\S/)
  @MaxLength(2000)
  reason!: string;

  @ApiPropertyOptional({
    format: 'date-time',
    description:
      'Optional non-binding suggestion; only valid together with suggestedTo.',
  })
  @IsOptional()
  @rawField()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(ZONED_INSTANT)
  suggestedFrom?: string;

  @ApiPropertyOptional({
    format: 'date-time',
    description:
      'Optional non-binding suggestion end; must follow suggestedFrom.',
  })
  @IsOptional()
  @rawField()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(ZONED_INSTANT)
  suggestedTo?: string;
}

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

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    format: 'uuid',
    description:
      'Pending CorrectionPrompt this TimeAdjustment answers. Only valid for TimeAdjustment; the target id and revision must match the prompt exactly.',
  })
  @IsOptional()
  @IsUUID()
  correctionPromptId?: string | null;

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
    maxLength: 200,
    description:
      'For approvals over 24 elapsed hours, return the displayed durationWarning.confirmation after individual review. Missing or stale confirmations return 409.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  durationConfirmation?: string;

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
  @ApiPropertyOptional() hrDirect?: boolean;
  @ApiPropertyOptional({ type: DurationWarningDto })
  durationWarning?: DurationWarningDto;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  targetTimeEntryId!: string | null;
  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  expectedTargetRevision!: number | null;
  @ApiProperty({
    type: 'object',
    nullable: true,
    additionalProperties: true,
    description:
      'Server-captured original booking. Prompts include only id, revision, clockIn, clockOut and status; adjustments also retain their break-policy snapshot.',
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
  @ApiProperty({ enum: REQUEST_OUTPUT_TYPES })
  type!: string;
  @ApiProperty({ enum: RequestStatus })
  status!: string;
  @ApiProperty({ enum: WorkflowState })
  workflowState!: string;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  suggestedFrom!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  suggestedTo!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  correctionPromptId!: string | null;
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
    durationWarning:
      r.type === 'TimeAdjustment'
        ? durationWarning(
            r.id,
            r.updatedAt.toISOString(),
            r.workflowState,
            r.from,
            r.to,
          )
        : undefined,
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
    ...(r.hrDirect ? { hrDirect: true } : {}),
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
    suggestedFrom: r.suggestedFrom ? r.suggestedFrom.toISOString() : null,
    suggestedTo: r.suggestedTo ? r.suggestedTo.toISOString() : null,
    correctionPromptId: r.correctionPromptId ?? null,
  };
}

export class RequestEventDto {
  @ApiPropertyOptional() hrDirect?: boolean;
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ format: 'uuid' })
  requestId!: string;
  @ApiProperty({ format: 'date-time' })
  at!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  actorId!: string | null;
  @ApiProperty({ enum: RequestEventKind })
  kind!: string;
  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
}
