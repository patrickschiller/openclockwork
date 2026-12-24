import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  ArrayMaxSize,
  ArrayUnique,
  Matches,
  ValidateIf,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { Employee, WorkSchedule } from '@prisma/client';
import { HOLIDAY_CALENDARS, type HolidayCalendar } from 'shared';

const ROLES = ['Employee', 'Manager', 'HRAdmin'] as const;
const WALL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const TIME_MODELS = [
  'Teilzeit',
  'Vollzeit',
  'Vertrauensarbeitszeit',
  'Gleitzeit',
] as const;
const BUNDESLAENDER = [
  'BW',
  'BY',
  'BE',
  'BB',
  'HB',
  'HH',
  'HE',
  'MV',
  'NI',
  'NW',
  'RP',
  'SL',
  'SN',
  'ST',
  'SH',
  'TH',
] as const;

export type EmployeeWithSchedule = Employee & {
  workSchedule: WorkSchedule | null;
};

/** Minimal names for choosing a substitute or assigning a project. */
export class EmployeeDirectoryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  lastName!: string;
}

export class EmployeeDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() personalNo!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
  @ApiProperty({
    type: String,
    format: 'email',
    nullable: true,
    description: 'Null for a PIN-only employee without a personal login.',
  })
  email!: string | null;
  @ApiProperty() role!: string;
  @ApiProperty() timeModel!: string;
  @ApiProperty() weeklyHours!: number;
  @ApiProperty() annualLeaveDays!: number;
  @ApiProperty({ format: 'date' }) startDate!: string;
  @ApiProperty() overtimeOpeningBalanceMinutes!: number;
  @ApiProperty({ type: String, nullable: true }) bundesland!: string | null;
  @ApiProperty() holidayCalendar!: string;
  @ApiProperty({ type: [String] }) holidayDates!: string[];
  @ApiProperty({ description: 'Allows direct web time booking in Team mode.' })
  allowWebTimeBooking!: boolean;
  @ApiProperty() allowDailyBlockBooking!: boolean;
  @ApiProperty() terminalExactStart!: boolean;
  @ApiProperty({ type: String, nullable: true }) terminalScheduledStart!:
    | string
    | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) managerId!:
    | string
    | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  workScheduleId!: string | null;
  @ApiProperty({ type: String, nullable: true }) workScheduleName!:
    | string
    | null;
  @ApiProperty() isActive!: boolean;
}

/**
 * Detail fetch response. The full birthDate is projected only for the
 * current HRAdmin; every other consumer of the shared EmployeeDto stays
 * free of the field.
 */
export class EmployeeDetailDto extends EmployeeDto {
  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description:
      'Optional birthday (YYYY-MM-DD), projected only for the current HRAdmin.',
  })
  birthDate!: string | null;
}

function dateOnly(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function toEmployeeDto(e: EmployeeWithSchedule | Employee): EmployeeDto {
  const ws = (e as EmployeeWithSchedule).workSchedule;
  return {
    id: e.id,
    personalNo: e.personalNo,
    firstName: e.firstName,
    lastName: e.lastName,
    email: e.email,
    role: e.role,
    timeModel: e.timeModel,
    weeklyHours: Number(e.weeklyHours),
    annualLeaveDays: Number(e.annualLeaveDays),
    startDate: dateOnly(e.startDate),
    overtimeOpeningBalanceMinutes: e.overtimeOpeningBalanceMinutes,
    bundesland: e.bundesland,
    holidayCalendar: e.holidayCalendar,
    holidayDates: e.holidayDates,
    allowWebTimeBooking: e.email !== null && e.allowWebTimeBooking,
    allowDailyBlockBooking: e.allowDailyBlockBooking,
    terminalExactStart: e.terminalExactStart,
    terminalScheduledStart: e.terminalScheduledStart,
    managerId: e.managerId,
    workScheduleId: e.workScheduleId,
    workScheduleName: ws?.name ?? null,
    isActive: e.isActive,
  };
}

export class CreateEmployeeDto {
  @ApiProperty({ example: '1001', maxLength: 40 })
  @IsString()
  @MaxLength(40)
  personalNo!: string;

  @ApiProperty({ example: 'Anna', maxLength: 120 })
  @IsString()
  @MaxLength(120)
  firstName!: string;

  @ApiProperty({ example: 'Mueller', maxLength: 120 })
  @IsString()
  @MaxLength(120)
  lastName!: string;

  @ApiPropertyOptional({
    format: 'email',
    example: 'anna.mueller@openclockwork.test',
    maxLength: 200,
    description:
      'Supply with a password or omit both for an Employee without login.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsEmail()
  @MaxLength(200)
  email?: string;

  @ApiPropertyOptional({
    minLength: 8,
    maxLength: 128,
    description:
      'New Argon2id password: 8–120 code points in compatibility mode, 15–128 with the strong policy.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password?: string;

  @ApiProperty({ enum: ROLES, example: 'Employee' })
  @IsEnum(ROLES)
  role!: (typeof ROLES)[number];

  @ApiProperty({ enum: TIME_MODELS, example: 'Vollzeit' })
  @IsEnum(TIME_MODELS)
  timeModel!: (typeof TIME_MODELS)[number];

  @ApiProperty({ example: 40, minimum: 0 })
  @IsNumber()
  @Min(0)
  weeklyHours!: number;

  @ApiProperty({ example: 30, minimum: 0 })
  @IsNumber()
  @Min(0)
  annualLeaveDays!: number;

  @ApiProperty({
    example: '2026-04-01',
    description:
      'ISO date when the employee starts; target working hours are counted from here.',
  })
  @IsISO8601({ strict: true })
  startDate!: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '1990-04-12',
    description:
      'Optional birthday as YYYY-MM-DD, up to the current local day. Omitted keeps the stored value on updates.',
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  birthDate?: string;

  @ApiPropertyOptional({
    example: 0,
    description: 'One-time overtime carry-over in minutes (signed).',
  })
  @IsOptional()
  @IsInt()
  overtimeOpeningBalanceMinutes?: number;

  @ApiPropertyOptional({
    enum: BUNDESLAENDER,
    deprecated: true,
    description:
      'Legacy alias for a DE-XX holidayCalendar; use holidayCalendar for new clients.',
  })
  @IsOptional()
  @IsEnum(BUNDESLAENDER)
  bundesland?: (typeof BUNDESLAENDER)[number];

  @ApiPropertyOptional({
    enum: HOLIDAY_CALENDARS,
    default: 'NONE',
    description:
      'Optional holiday preset. NONE makes no public-holiday assumptions; explicit holidayDates work in every country.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(HOLIDAY_CALENDARS)
  holidayCalendar?: HolidayCalendar;

  @ApiPropertyOptional({
    type: [String],
    example: ['2026-07-01'],
    description:
      'Explicit non-working dates in YYYY-MM-DD format; supplement the selected preset.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(3660)
  @ArrayUnique()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { each: true })
  @IsISO8601({ strict: true }, { each: true })
  holidayDates?: string[];

  @ApiPropertyOptional({
    default: false,
    description:
      'Allow one self-approved fixed-duration block on a configured working day.',
  })
  @IsOptional()
  @IsBoolean()
  allowDailyBlockBooking?: boolean;

  @ApiPropertyOptional({
    default: true,
    description: 'Allows direct web time booking in Team mode.',
  })
  @Transform(
    ({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key],
  )
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  allowWebTimeBooking?: boolean;

  @ApiPropertyOptional({ default: false })
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  terminalExactStart?: boolean;

  @ApiPropertyOptional({ nullable: true, example: '09:30' })
  @IsOptional()
  @Matches(WALL_TIME)
  terminalScheduledStart?: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  managerId?: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  workScheduleId?: string | null;
}

export class UpdateEmployeeDto {
  @ApiPropertyOptional({ maxLength: 40 })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  personalNo?: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  firstName?: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  lastName?: string;

  @ApiPropertyOptional({ maxLength: 200 })
  @ValidateIf((_object, value) => value !== undefined)
  @IsEmail()
  @MaxLength(200)
  email?: string;

  @ApiPropertyOptional({ enum: ROLES })
  @IsOptional()
  @IsEnum(ROLES)
  role?: (typeof ROLES)[number];

  @ApiPropertyOptional({ enum: TIME_MODELS })
  @IsOptional()
  @IsEnum(TIME_MODELS)
  timeModel?: (typeof TIME_MODELS)[number];

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  weeklyHours?: number;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  annualLeaveDays?: number;

  @ApiPropertyOptional({ example: '2026-04-01' })
  @IsOptional()
  @IsISO8601({ strict: true })
  startDate?: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    nullable: true,
    example: '1990-04-12',
    description:
      'Optional birthday as YYYY-MM-DD or null to clear it. Omitted keeps the stored value.',
  })
  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  birthDate?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  overtimeOpeningBalanceMinutes?: number;

  @ApiPropertyOptional({ enum: BUNDESLAENDER, deprecated: true })
  @IsOptional()
  @IsEnum(BUNDESLAENDER)
  bundesland?: (typeof BUNDESLAENDER)[number];

  @ApiPropertyOptional({
    enum: HOLIDAY_CALENDARS,
    default: 'NONE',
    description:
      'Optional holiday preset. NONE makes no public-holiday assumptions; explicit holidayDates work in every country.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(HOLIDAY_CALENDARS)
  holidayCalendar?: HolidayCalendar;

  @ApiPropertyOptional({
    type: [String],
    example: ['2026-07-01'],
    description:
      'Explicit non-working dates in YYYY-MM-DD format; supplement the selected preset.',
  })
  @ValidateIf((_object, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(3660)
  @ArrayUnique()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { each: true })
  @IsISO8601({ strict: true }, { each: true })
  holidayDates?: string[];

  @ApiPropertyOptional({
    description:
      'Allow one self-approved fixed-duration block on a configured working day.',
  })
  @IsOptional()
  @IsBoolean()
  allowDailyBlockBooking?: boolean;

  @ApiPropertyOptional({
    description: 'Allows direct web time booking in Team mode.',
  })
  @Transform(
    ({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key],
  )
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  allowWebTimeBooking?: boolean;

  @ApiPropertyOptional()
  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  terminalExactStart?: boolean;

  @ApiPropertyOptional({ nullable: true, example: '09:30' })
  @IsOptional()
  @Matches(WALL_TIME)
  terminalScheduledStart?: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  managerId?: string | null;

  @ApiPropertyOptional({ nullable: true, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  workScheduleId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class SetPasswordDto {
  @ApiProperty({
    minLength: 8,
    maxLength: 128,
    description:
      '8–120 code points in compatibility mode; 15–128 with the strong policy.',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}

export class GrantEmployeeLoginDto extends SetPasswordDto {
  @ApiProperty({ format: 'email', maxLength: 200 })
  @IsEmail()
  @MaxLength(200)
  email!: string;
}
