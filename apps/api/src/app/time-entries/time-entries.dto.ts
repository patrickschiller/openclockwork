import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsDateString,
  IsBoolean,
  IsInt,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import type { Prisma, TimeEntry } from '@prisma/client';
import {
  availableTerminalPause,
  parseBreakRules,
  readTerminalCapture,
  summarize,
  type TerminalPause,
  type TerminalPauseAction,
  type TerminalStartFinding,
  type TimeSummary,
} from 'shared';
import { calculateCaptureSummaries } from './capture-summary';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class DailyBlockOptionDto {
  @ApiProperty()
  enabled!: boolean;

  @ApiProperty({
    description: 'Contractual net working minutes for one configured workday.',
  })
  dailyNetMinutes!: number;

  @ApiProperty({
    description:
      'Attendance minutes including the configured automatic break deduction.',
  })
  grossMinutes!: number;

  @ApiProperty()
  breakMinutes!: number;

  @ApiProperty()
  workdayCount!: number;
}

export class CreateDailyBlockDto {
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  billable?: boolean;

  @ApiProperty({ example: '2026-08-13', pattern: '^\\d{4}-\\d{2}-\\d{2}$' })
  @Matches(DATE_ONLY, { message: 'date must be YYYY-MM-DD' })
  date!: string;

  @ApiProperty({ example: '08:00', pattern: '^([01]\\d|2[0-3]):[0-5]\\d$' })
  @Matches(HHMM, { message: 'start must be HH:mm' })
  start!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  serviceOrderId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  activity?: string | null;
}

export class ClockInDto {
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  billable?: boolean;

  @ApiPropertyOptional({
    format: 'uuid',
    deprecated: true,
    description: 'Ignored. The employee identity is always taken from the JWT.',
  })
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: -90,
    maximum: 90,
  })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: -180,
    maximum: 180,
  })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  accuracyMeters?: number | null;

  /** Active project assigned to the employee; the whole entry books onto it. */
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  /**
   * Service order of the project. Mandatory when the project has ≥1 active
   * service order; must be omitted/null otherwise.
   */
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  serviceOrderId?: string | null;

  /** Customer-facing description of the work performed (Tätigkeit). */
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  activity?: string | null;
}

export class ClockOutDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Required in Solo mode. Pass the running timer ID in Team to reject a stale stop after a project switch.',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiPropertyOptional({ minimum: 0, description: 'Required in Solo mode.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  revision?: number;

  @ApiPropertyOptional({
    format: 'uuid',
    deprecated: true,
    description: 'Ignored. The employee identity is always taken from the JWT.',
  })
  @IsOptional()
  @IsUUID()
  employeeId?: string;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: -90,
    maximum: 90,
  })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: -180,
    maximum: 180,
  })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  accuracyMeters?: number | null;
}

/**
 * Retroactive booking-target update. At least one key must be present.
 * Sending projectId re-specifies the target completely (the conditional-
 * mandatory service-order rule applies when changing the target). Free text
 * and the structured activity can each be edited on their own.
 */
export class UpdateTimeEntryDto {
  // Reject an attempted unit override instead of silently stripping it.
  @Equals(undefined)
  quantityUnit?: never;

  @ApiPropertyOptional({
    type: 'integer',
    minimum: 1,
    maximum: 2147483647,
    nullable: true,
    description:
      'Optional quantity on a closed catalog segment. Null clears it; omission preserves it.',
  })
  @Transform(({ obj }) => obj.quantity)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  quantity?: number | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @ApiPropertyOptional({
    minimum: 0,
    description: 'Required for Solo entries; prevents lost updates.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  revision?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  billable?: boolean;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  serviceOrderId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  activity?: string | null;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'Active catalog activity of the effective project. Null clears it; omission preserves it unless the project changes.',
  })
  @IsOptional()
  @IsUUID()
  activityId?: string | null;
}

export class TimeEntryActivityOptionDto {
  @ApiPropertyOptional({ type: String, nullable: true }) quantityUnit?:
    | string
    | null;

  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class SplitTimeEntryDto {
  @ApiPropertyOptional({
    minimum: 0,
    description: 'Required for Solo entries.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  revision?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  billable?: boolean;

  /** Split point, strictly between clockIn and clockOut. */
  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  at!: string;

  /**
   * Project for the second segment. Omitted → inherits project, service
   * order, and activity of the original entry; explicit null → second
   * segment has no project.
   */
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  projectId?: string | null;

  /** Service order for the second segment (only with an explicit projectId). */
  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  serviceOrderId?: string | null;

  /** Activity for the second segment (only with an explicit projectId). */
  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  activity?: string | null;
}

/**
 * Retroactive project booking onto an already-clocked time range. The range
 * must be fully covered by the employee's closed, non-rejected entries.
 */
export class EntryRevisionDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  revision!: number;
}

export class BookProjectRangeDto {
  @ApiPropertyOptional({
    type: EntryRevisionDto,
    isArray: true,
    description:
      'Required for Solo. Exact IDs/revisions of all entries intersecting the range.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(1000)
  @ArrayUnique((entry: EntryRevisionDto) => entry.id)
  @ValidateNested({ each: true })
  @Type(() => EntryRevisionDto)
  revisions?: EntryRevisionDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  billable?: boolean;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  employeeId!: string;

  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  from!: string;

  @ApiProperty({ format: 'date-time' })
  @IsDateString()
  to!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  projectId!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  serviceOrderId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  activity?: string | null;
}

export class TimeSummaryDto implements TimeSummary {
  @ApiProperty()
  grossMinutes!: number;

  @ApiProperty()
  breakMinutes!: number;

  @ApiProperty()
  netMinutes!: number;
}

export class TerminalPauseDto implements TerminalPause {
  @ApiProperty({ format: 'date-time' })
  originalStart!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  originalEnd!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  correctedEnd!: string | null;

  @ApiProperty({ format: 'date-time' })
  assessedStart!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  assessedEnd!: string | null;

  @ApiProperty({ enum: ['fixed', 'short', 'actual'] })
  kind!: TerminalPause['kind'];

  @ApiProperty()
  outsideTolerance!: boolean;
}

export class TerminalCaptureDto {
  @ApiProperty({ format: 'date-time' })
  originalClockIn!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  originalClockOut!: string | null;

  @ApiProperty({ format: 'date-time' })
  assessedClockIn!: string;

  @ApiProperty({
    enum: ['early', 'ambiguous', 'late', 'clock-change'],
    nullable: true,
  })
  startFinding!: TerminalStartFinding | null;

  @ApiProperty({ type: [TerminalPauseDto] })
  pauses!: TerminalPauseDto[];

  @ApiProperty({ enum: ['pause-start', 'pause-end'], nullable: true })
  pauseAction!: TerminalPauseAction | null;
}

export class TimeEntryDto {
  @ApiProperty({ type: String, nullable: true })
  note!: string | null;

  @ApiProperty({ minimum: 0 })
  revision!: number;

  @ApiProperty()
  billable!: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  voidedAt!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  captureGroupId!: string | null;

  @ApiProperty({ type: String, enum: ['Solo', 'Team'], nullable: true })
  approvalMode!: string | null;

  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  employeeId!: string;

  @ApiProperty({ format: 'date-time' })
  clockIn!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  clockOut!: string | null;

  @ApiProperty({ enum: ['Manual', 'Pwa', 'Terminal', 'Erp', 'DailyBlock'] })
  source!: string;

  @ApiProperty({ enum: ['Open', 'Pending', 'Approved', 'Rejected'] })
  status!: string;

  @ApiProperty()
  requiresApproval!: boolean;

  @ApiProperty({ type: Number, nullable: true, minimum: -90, maximum: 90 })
  latitude!: number | null;

  @ApiProperty({ type: Number, nullable: true, minimum: -180, maximum: 180 })
  longitude!: number | null;

  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  accuracyMeters!: number | null;

  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  terminalDistanceMeters!: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 10,
    maximum: 1000,
    description:
      'Terminal geofence radius that was valid when clock-in was accepted.',
  })
  terminalRadiusMeters!: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 5,
    maximum: 500,
    description:
      'Terminal maximum GPS accuracy that was valid when clock-in was accepted.',
  })
  terminalMaxAccuracyMeters!: number | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  positionTimestamp!: string | null;

  @ApiProperty({ type: Number, nullable: true, minimum: -90, maximum: 90 })
  clockOutLatitude!: number | null;

  @ApiProperty({ type: Number, nullable: true, minimum: -180, maximum: 180 })
  clockOutLongitude!: number | null;

  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  clockOutAccuracyMeters!: number | null;

  @ApiProperty({ type: Number, nullable: true, minimum: 0 })
  clockOutTerminalDistanceMeters!: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 10,
    maximum: 1000,
    description:
      'Terminal geofence radius that was valid when clock-out was accepted.',
  })
  clockOutTerminalRadiusMeters!: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 5,
    maximum: 500,
    description:
      'Terminal maximum GPS accuracy that was valid when clock-out was accepted.',
  })
  clockOutTerminalMaxAccuracyMeters!: number | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  clockOutPositionTimestamp!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  terminalId!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  clockOutTerminalId!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  clockInChallengeId!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  clockOutChallengeId!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  projectId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  projectCode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  projectName!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  serviceOrderId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  serviceOrderNo!: string | null;

  @ApiProperty({ type: String, nullable: true })
  serviceOrderTitle!: string | null;

  @ApiProperty({ type: String, nullable: true })
  activity!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  activityId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  catalogActivityName!: string | null;
  @ApiPropertyOptional({ type: 'integer', nullable: true }) quantity?:
    | number
    | null;
  @ApiPropertyOptional({ type: String, nullable: true }) quantityUnit?:
    | string
    | null;

  @ApiProperty({ type: TimeSummaryDto, nullable: true })
  summary!: TimeSummary | null;

  @ApiPropertyOptional({ type: TerminalCaptureDto })
  terminalCapture?: TerminalCaptureDto;
}

export class SplitTimeEntryResult {
  @ApiProperty({ type: TimeEntryDto })
  first!: TimeEntryDto;
  @ApiProperty({ type: TimeEntryDto })
  second!: TimeEntryDto;
}

export class BookProjectRangeResult {
  /** All touched and created segments, ordered by clockIn. */
  @ApiProperty({ type: TimeEntryDto, isArray: true })
  entries!: TimeEntryDto[];
}

export const TIME_ENTRY_ALLOCATION_INCLUDE = {
  project: { select: { code: true, name: true } },
  serviceOrder: { select: { orderNo: true, title: true } },
  catalogActivity: { select: { name: true } },
} as const satisfies Prisma.TimeEntryInclude;

export type TimeEntryWithAllocation = Prisma.TimeEntryGetPayload<{
  include: typeof TIME_ENTRY_ALLOCATION_INCLUDE;
}>;

type TimeEntryWithRelations = TimeEntry & {
  project?: TimeEntryWithAllocation['project'];
  serviceOrder?: TimeEntryWithAllocation['serviceOrder'];
  catalogActivity?: TimeEntryWithAllocation['catalogActivity'];
};

export function toTerminalCaptureDto(
  e: Pick<TimeEntry, 'terminalCapture' | 'clockOut'>,
): TerminalCaptureDto | undefined {
  const capture = readTerminalCapture(e.terminalCapture);
  if (!capture) return undefined;
  return {
    originalClockIn: capture.originalClockIn,
    originalClockOut: capture.originalClockOut,
    assessedClockIn: capture.assessedClockIn,
    startFinding: capture.startFinding,
    pauses: capture.pauses,
    pauseAction: e.clockOut ? null : availableTerminalPause(capture),
  };
}

export function toTimeEntryDto(e: TimeEntryWithRelations): TimeEntryDto {
  const capture = toTerminalCaptureDto(e);
  return {
    note: e.note ?? null,
    revision: e.revision ?? 0,
    billable: e.billable ?? false,
    voidedAt: e.voidedAt?.toISOString() ?? null,
    captureGroupId: e.captureGroupId ?? null,
    approvalMode: e.approvalMode ?? null,
    id: e.id,
    employeeId: e.employeeId,
    clockIn: e.clockIn.toISOString(),
    clockOut: e.clockOut ? e.clockOut.toISOString() : null,
    source: e.source,
    status: e.status,
    requiresApproval: e.requiresApproval,
    latitude: e.latitude !== null ? Number(e.latitude) : null,
    longitude: e.longitude !== null ? Number(e.longitude) : null,
    accuracyMeters: e.accuracyMeters !== null ? Number(e.accuracyMeters) : null,
    terminalDistanceMeters:
      e.terminalDistanceMeters !== null
        ? Number(e.terminalDistanceMeters)
        : null,
    terminalRadiusMeters: e.terminalRadiusMeters ?? null,
    terminalMaxAccuracyMeters: e.terminalMaxAccuracyMeters ?? null,
    positionTimestamp: e.positionTimestamp?.toISOString() ?? null,
    clockOutLatitude:
      e.clockOutLatitude !== null ? Number(e.clockOutLatitude) : null,
    clockOutLongitude:
      e.clockOutLongitude !== null ? Number(e.clockOutLongitude) : null,
    clockOutAccuracyMeters:
      e.clockOutAccuracyMeters !== null
        ? Number(e.clockOutAccuracyMeters)
        : null,
    clockOutTerminalDistanceMeters:
      e.clockOutTerminalDistanceMeters !== null
        ? Number(e.clockOutTerminalDistanceMeters)
        : null,
    clockOutTerminalRadiusMeters: e.clockOutTerminalRadiusMeters ?? null,
    clockOutTerminalMaxAccuracyMeters:
      e.clockOutTerminalMaxAccuracyMeters ?? null,
    clockOutPositionTimestamp:
      e.clockOutPositionTimestamp?.toISOString() ?? null,
    terminalId: e.terminalId ?? null,
    clockOutTerminalId: e.clockOutTerminalId ?? null,
    clockInChallengeId: e.clockInChallengeId ?? null,
    clockOutChallengeId: e.clockOutChallengeId ?? null,
    projectId: e.projectId ?? null,
    projectCode: e.project?.code ?? null,
    projectName: e.project?.name ?? null,
    serviceOrderId: e.serviceOrderId ?? null,
    serviceOrderNo: e.serviceOrder?.orderNo ?? null,
    serviceOrderTitle: e.serviceOrder?.title ?? null,
    activity: e.activity ?? null,
    activityId: e.activityId ?? null,
    catalogActivityName: e.catalogActivity?.name ?? null,
    ...(capture ? { terminalCapture: capture } : {}),
    summary:
      e.clockOut && !e.voidedAt && e.status !== 'Rejected'
        ? capture
          ? (calculateCaptureSummaries([e]).get(e.id) ?? null)
          : summarize(e.clockIn, e.clockOut, parseBreakRules(e.breakRules))
        : null,
  };
}

export class ManualTimeEntryDto extends ClockInDto {
  @ApiProperty({
    format: 'date-time',
    description: 'Absolute instant with UTC Z or explicit offset.',
  })
  @IsDateString({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  clockIn!: string;

  @ApiProperty({
    format: 'date-time',
    description: 'Absolute instant with UTC Z or explicit offset.',
  })
  @IsDateString({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  clockOut!: string;
}

export class CorrectTimeEntryDto extends ManualTimeEntryDto {
  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  revision!: number;

  @ApiProperty({ maxLength: 500 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}

export class VoidTimeEntryDto {
  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  revision!: number;

  @ApiProperty({ maxLength: 500 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;
}

export class HrVoidTimeEntryDto extends VoidTimeEntryDto {
  // Preserve the submitted JSON types despite implicit DTO conversion.
  @Transform(({ obj }) => obj.revision)
  declare revision: number;

  @Transform(({ obj }) => obj.reason)
  declare reason: string;

  @Transform(({ obj }) => obj.confirmed)
  @ApiProperty({
    type: Boolean,
    description: 'Confirm cancellation of the entire original interval.',
  })
  @Equals(true)
  confirmed!: boolean;
}

export class ReviewTerminalCaptureDto {
  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  revision!: number;

  @ApiProperty({ maxLength: 500 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({ enum: ['use-original', 'confirm-assessed'] })
  @IsOptional()
  @IsIn(['use-original', 'confirm-assessed'])
  startDecision?: 'use-original' | 'confirm-assessed';

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/T.*(?:Z|[+-]\d{2}:\d{2})$/)
  pauseEnd?: string;
}

export class SwitchProjectDto extends ClockInDto {
  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  revision!: number;
}

export class TimeEntryAuditDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  actorName?: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  requestId!: string | null;
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  timeEntryId!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  actorId!: string | null;

  @ApiProperty()
  action!: string;

  @ApiProperty({ type: Object, nullable: true })
  before!: unknown;

  @ApiProperty({ type: Object, nullable: true })
  after!: unknown;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;
}
