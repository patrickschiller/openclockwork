import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  TERMINAL_BOOKING_ACTIONS,
  type TerminalBookingAction,
  type TerminalPauseAction,
} from 'shared';
import {
  IsDateString,
  Equals,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

// Preserve lexical credentials even with the application's implicit conversion.
const exactString = () =>
  Transform(
    ({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key],
  );
export class IdentifyTerminalDto {
  @ApiProperty({ enum: ['PIN'] }) @IsIn(['PIN']) method!: 'PIN';
  @ApiProperty()
  @exactString()
  @IsString()
  @MinLength(32)
  @MaxLength(256)
  challengePayload!: string;
  @ApiProperty({
    description: 'Exact personal number, preserving leading zeros.',
  })
  @exactString()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  personalNo!: string;
  @ApiProperty({ minLength: 8, maxLength: 8, writeOnly: true })
  @exactString()
  @IsString()
  @Matches(/^\d{8}$/)
  pin!: string;
}
export class IdentifyChallengeDto {
  @ApiProperty() payload!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}
export class IdentifyTerminalResultDto {
  @ApiProperty() grant!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty() displayName!: string;
  @ApiProperty({ enum: ['clock-in', 'clock-out'] }) action!:
    | 'clock-in'
    | 'clock-out';
  @ApiPropertyOptional({ enum: ['pause-start', 'pause-end'] })
  pauseAction?: TerminalPauseAction;
  @ApiProperty() requiresLocation!: boolean;
}
export class KioskGrantDto {
  @ApiProperty({
    description: 'Short-lived grant returned by kiosk identification.',
    writeOnly: true,
  })
  @exactString()
  @IsString()
  @MinLength(32)
  @MaxLength(256)
  grant!: string;
}
export class KioskActivityDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ format: 'uuid' }) projectId!: string;
  @ApiProperty() projectName!: string;
  @ApiProperty() projectCode!: string;
}
const KIOSK_PROJECT_UNAVAILABLE_REASONS = [
  'SERVICE_ORDERS',
  'NO_ACTIVE_ACTIVITIES',
  'ARCHIVED_CUSTOMER',
] as const;

export class KioskActivityProjectDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: KIOSK_PROJECT_UNAVAILABLE_REASONS, nullable: true })
  unavailableReason!: (typeof KIOSK_PROJECT_UNAVAILABLE_REASONS)[number] | null;
}

export class KioskActivityStateDto {
  @ApiProperty() enabled!: boolean;
  @ApiProperty({ type: [KioskActivityProjectDto] })
  projects!: KioskActivityProjectDto[];
  @ApiProperty({ type: [KioskActivityDto] }) activities!: KioskActivityDto[];
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  selectedActivityId!: string | null;
}
class KioskPositionedGrantDto extends KioskGrantDto {
  @ApiPropertyOptional({ minimum: -90, maximum: 90 })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;
  @ApiPropertyOptional({ minimum: -180, maximum: 180 })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;
  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  accuracyMeters?: number;
  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString()
  positionTimestamp?: string;
}

export class BookTerminalDto extends KioskPositionedGrantDto {
  @ApiProperty({ enum: TERMINAL_BOOKING_ACTIONS })
  @IsIn(TERMINAL_BOOKING_ACTIONS)
  action!: TerminalBookingAction;
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Eligible catalog activity for clock-in only. Omit for plain booking.',
  })
  @exactString()
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsUUID()
  activityId?: string;
}

export class SelectKioskActivityDto extends KioskPositionedGrantDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Eligible activity to remember or switch to.',
  })
  @exactString()
  @IsUUID()
  activityId!: string;
}

export class KioskQuantityPromptDto {
  @ApiProperty({
    description:
      'One-use permission for this closed segment only. Do not log or persist.',
  })
  permission!: string;
  @ApiProperty() activity!: string;
  @ApiProperty() unit!: string;
  @ApiProperty({ format: 'date-time' }) clockIn!: string;
  @ApiProperty({ format: 'date-time' }) clockOut!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class KioskQuantityDto {
  @ApiProperty({ writeOnly: true })
  @exactString()
  @IsString()
  @Matches(/^octq_[-_A-Za-z0-9]{43}$/)
  permission!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 2147483647,
    nullable: true,
    description:
      'Positive whole number or explicit null to skip and discard the permission.',
  })
  @Transform(({ obj }) => obj.quantity)
  @ValidateIf((_, value: unknown) => value !== null)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  quantity!: number | null;

  // IDs and units belong to the server-side offer, never to the terminal.
  @Equals(undefined) timeEntryId?: never;
  @Equals(undefined) activityId?: never;
  @Equals(undefined) quantityUnit?: never;
}

export class SelectKioskActivityResultDto {
  @ApiPropertyOptional({ type: KioskQuantityPromptDto })
  quantityPrompt?: KioskQuantityPromptDto;
  @ApiProperty({
    enum: ['remembered', 'switched', 'unchanged'],
    description: 'Successful selection consumes the PIN grant and challenge.',
  })
  outcome!: 'remembered' | 'switched' | 'unchanged';
}
export class BookTerminalResultDto {
  @ApiPropertyOptional({ type: KioskQuantityPromptDto })
  quantityPrompt?: KioskQuantityPromptDto;
  @ApiProperty({ enum: ['TERMINAL_BOOKED'] }) code!: 'TERMINAL_BOOKED';
  @ApiProperty({ enum: TERMINAL_BOOKING_ACTIONS })
  action!: TerminalBookingAction;
  @ApiProperty({ format: 'date-time' }) bookedAt!: string;
  @ApiProperty({ format: 'uuid' }) receiptId!: string;
}
export class TerminalCredentialStatusDto {
  @ApiProperty({ enum: ['PIN'] }) method!: 'PIN';
  @ApiProperty() isConfigured!: boolean;
  @ApiProperty() enabled!: boolean;
  @ApiProperty({ type: String, nullable: true }) lockedUntil!: string | null;
  @ApiProperty({ type: String, nullable: true }) updatedAt!: string | null;
}
export class ResetTerminalPinResultDto {
  @ApiProperty({
    description: 'One-time secret. Never cache or log this response.',
  })
  pin!: string;
  @ApiProperty({ type: TerminalCredentialStatusDto })
  credential!: TerminalCredentialStatusDto;
}
export class TerminalAuditQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^\d{1,19}$/)
  cursor?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() terminalId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() employeeId?: string;
  @ApiPropertyOptional({ enum: ['QR', 'PIN'] })
  @IsOptional()
  @IsIn(['QR', 'PIN'])
  method?: 'QR' | 'PIN';
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  result?: string;
}
export class TerminalAuditEventDto {
  @ApiProperty() id!: string;
  @ApiProperty() sequence!: string;
  @ApiProperty({ format: 'date-time' }) occurredAt!: string;
  @ApiProperty() event!: string;
  @ApiProperty() result!: string;
  @ApiProperty({ type: String, nullable: true }) method!: string | null;
  @ApiProperty({ type: String, nullable: true }) action!: string | null;
  @ApiProperty({ type: String, nullable: true }) employeeId!: string | null;
  @ApiProperty({ type: String, nullable: true }) actorId!: string | null;
  @ApiProperty({ type: String, nullable: true }) terminalId!: string | null;
  @ApiProperty({ type: String, nullable: true }) deviceId!: string | null;
  @ApiProperty({ type: String, nullable: true }) terminalName!: string | null;
  @ApiProperty({ type: String, nullable: true }) locationLabel!: string | null;
  @ApiProperty({ type: String, nullable: true }) timeEntryId!: string | null;
}
export class TerminalAuditPageDto {
  @ApiProperty({ type: [TerminalAuditEventDto] })
  items!: TerminalAuditEventDto[];
  @ApiProperty({ type: String, nullable: true }) nextCursor!: string | null;
}
