import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  ArrayMaxSize,
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import type { WorkSchedule, WorkScheduleCoreTime } from '@prisma/client';
import {
  parseBreakRules,
  parseTerminalRules,
  type BreakRule,
  type TerminalRules,
} from 'shared';

import {
  parseScheduledWorkday,
  type ScheduledWorkday,
} from './scheduled-workday-policy';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const HHMM_PATTERN = '^([01]\\d|2[0-3]):[0-5]\\d$';

export class CoreTimeWindowDto {
  @ApiPropertyOptional({ nullable: true, maxLength: 120, example: 'Vormittag' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string | null;

  @ApiProperty({ pattern: HHMM_PATTERN, example: '10:00' })
  @Matches(HHMM, { message: 'start must be HH:mm' })
  start!: string;

  @ApiProperty({ pattern: HHMM_PATTERN, example: '11:00' })
  @Matches(HHMM, { message: 'end must be HH:mm' })
  end!: string;

  @ApiProperty({
    minimum: 0,
    maximum: 127,
    description:
      'Bitmask: Mon=1, Tue=2, Wed=4, Thu=8, Fri=16, Sat=32, Sun=64. Mo–Fr = 31.',
  })
  @IsInt()
  @Min(0)
  @Max(127)
  weekdays!: number;
}

export class BreakRuleDto implements BreakRule {
  @ApiProperty({
    minimum: 0,
    maximum: 1440,
    description: 'Inclusive attendance threshold in minutes.',
  })
  @IsInt()
  @Min(0)
  @Max(1440)
  afterMinutes!: number;

  @ApiProperty({
    minimum: 0,
    maximum: 1440,
    description: 'Total deduction in minutes; must not exceed afterMinutes.',
  })
  @IsInt()
  @Min(0)
  @Max(1440)
  breakMinutes!: number;
}

export class ScheduledWorkdayDto implements ScheduledWorkday {
  @ApiProperty({ pattern: HHMM_PATTERN, example: '07:00' })
  @Matches(HHMM)
  regularStart!: string;

  @ApiProperty({ pattern: HHMM_PATTERN, example: '16:00' })
  @Matches(HHMM)
  regularEnd!: string;

  @ApiProperty({
    type: [BreakRuleDto],
    description: 'Break deductions applied once per local workday.',
  })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => BreakRuleDto)
  breakRules!: BreakRuleDto[];
}

export class FixedTerminalBreakDto {
  @ApiProperty({ pattern: HHMM_PATTERN, example: '13:00' })
  @Matches(HHMM)
  start!: string;

  @ApiProperty({ pattern: HHMM_PATTERN, example: '13:30' })
  @Matches(HHMM)
  end!: string;
}

export class TerminalRulesDto implements TerminalRules {
  @ApiProperty({
    type: [String],
    example: ['07:00', '08:00', '09:00', '09:30'],
  })
  @IsArray()
  @ArrayMaxSize(24)
  @Matches(HHMM, { each: true })
  startTimes!: string[];

  @ApiProperty({ type: [FixedTerminalBreakDto] })
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => FixedTerminalBreakDto)
  fixedBreaks!: FixedTerminalBreakDto[];

  @ApiProperty({ minimum: 0, maximum: 60 })
  @IsInt()
  @Min(0)
  @Max(60)
  earlyStartMinutes!: number;

  @ApiProperty({ minimum: 0, maximum: 60 })
  @IsInt()
  @Min(0)
  @Max(60)
  breakStartToleranceMinutes!: number;

  @ApiProperty({ minimum: 0, maximum: 60 })
  @IsInt()
  @Min(0)
  @Max(60)
  breakEndToleranceMinutes!: number;

  @ApiProperty({
    minimum: 0,
    maximum: 180,
    description: '0 disables short-break rounding.',
  })
  @IsInt()
  @Min(0)
  @Max(180)
  shortBreakMinutes!: number;
}

export class UpsertWorkScheduleDto {
  @ApiProperty({ maxLength: 120 })
  @IsString()
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ nullable: true, maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiProperty({ pattern: HHMM_PATTERN, example: '07:00' })
  @Matches(HHMM, { message: 'frameStart must be HH:mm' })
  frameStart!: string;

  @ApiProperty({ pattern: HHMM_PATTERN, example: '23:00' })
  @Matches(HHMM, { message: 'frameEnd must be HH:mm' })
  frameEnd!: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 127,
    default: 31,
    description:
      'Working-day bitmask. Mon=1, Tue=2, …, Sun=64. Mo–Fr = 31, Mo–Sa = 63.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(127)
  workingDays?: number;

  @ApiPropertyOptional({
    type: [BreakRuleDto],
    default: [],
    description:
      'Automatic break deductions. Empty means none. The largest matching total applies; not a legal compliance guarantee. Omission on update preserves the policy.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => BreakRuleDto)
  breakRules?: BreakRuleDto[];

  @ApiPropertyOptional({
    type: TerminalRulesDto,
    nullable: true,
    description:
      'Null disables terminal breaks. Omission preserves the rule on update.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => TerminalRulesDto)
  terminalRules?: TerminalRulesDto | null;

  @ApiPropertyOptional({
    type: ScheduledWorkdayDto,
    nullable: true,
    description:
      'Optional daily assessment, effective from the next local date. Cannot be combined with terminalRules. Null disables; omission preserves.',
  })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ScheduledWorkdayDto)
  scheduledWorkday?: ScheduledWorkdayDto | null;

  @ApiProperty({ type: [CoreTimeWindowDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CoreTimeWindowDto)
  coreTimes!: CoreTimeWindowDto[];
}

export class AssignToEmployeeDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  employeeId!: string;
}

const TIME_MODELS = [
  'Teilzeit',
  'Vollzeit',
  'Vertrauensarbeitszeit',
  'Gleitzeit',
] as const;

export class BulkAssignDto {
  @ApiProperty({ enum: TIME_MODELS })
  @IsEnum(TIME_MODELS)
  timeModel!: (typeof TIME_MODELS)[number];

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  overrideExisting?: boolean;
}

export class CoreTimeWindowResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  label!: string | null;
  @ApiProperty({ pattern: HHMM_PATTERN })
  start!: string;
  @ApiProperty({ pattern: HHMM_PATTERN })
  end!: string;
  @ApiProperty({ minimum: 0, maximum: 127 })
  weekdays!: number;
}

export class WorkScheduleResponse {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  name!: string;
  @ApiProperty({ type: String, nullable: true })
  description!: string | null;
  @ApiProperty({ pattern: HHMM_PATTERN })
  frameStart!: string;
  @ApiProperty({ pattern: HHMM_PATTERN })
  frameEnd!: string;
  @ApiProperty()
  isDefault!: boolean;
  @ApiProperty({ minimum: 0, maximum: 127 })
  workingDays!: number;
  @ApiProperty({ type: [BreakRuleDto] })
  breakRules!: BreakRule[];
  @ApiProperty({ type: TerminalRulesDto, nullable: true })
  terminalRules!: TerminalRules | null;
  @ApiProperty({ type: ScheduledWorkdayDto, nullable: true })
  scheduledWorkday!: ScheduledWorkday | null;
  @ApiProperty({ type: [CoreTimeWindowResponse] })
  coreTimes!: CoreTimeWindowResponse[];
  @ApiProperty({ minimum: 0 })
  employeeCount!: number;
  @ApiProperty({ format: 'date-time' })
  updatedAt!: string;
}

export function toScheduleResponse(
  schedule: WorkSchedule & { coreTimes: WorkScheduleCoreTime[] },
  employeeCount: number,
): WorkScheduleResponse {
  return {
    id: schedule.id,
    name: schedule.name,
    description: schedule.description,
    frameStart: schedule.frameStart,
    frameEnd: schedule.frameEnd,
    isDefault: schedule.isDefault,
    workingDays: schedule.workingDays,
    breakRules: parseBreakRules(schedule.breakRules),
    terminalRules: parseTerminalRules(schedule.terminalRules),
    scheduledWorkday: parseScheduledWorkday(schedule.scheduledWorkday),
    coreTimes: schedule.coreTimes.map((c) => ({
      id: c.id,
      label: c.label,
      start: c.start,
      end: c.end,
      weekdays: c.weekdays,
    })),
    employeeCount,
    updatedAt: schedule.updatedAt.toISOString(),
  };
}

export interface BulkAssignResult {
  scheduleId: string;
  assigned: number;
  skipped: number;
}
