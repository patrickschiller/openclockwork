import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';
import { EmployeeProfileDto, LoginDto } from './auth.dto';

export class BrowserLoginDto extends LoginDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  challengeId?: string;
  @ApiPropertyOptional({
    type: Object,
    description: 'WebAuthn AuthenticationResponseJSON with user verification',
  })
  @IsOptional()
  @IsObject()
  assertion?: Record<string, unknown>;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(16)
  @MaxLength(100)
  recoveryCode?: string;
}
export class RegistrationDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() challengeId!: string;
  @ApiProperty({
    type: Object,
    description: 'WebAuthn RegistrationResponseJSON',
  })
  @IsObject()
  attestation!: Record<string, unknown>;
}
export class RecoveryProofDto {
  @ApiProperty() @IsString() @MinLength(16) @MaxLength(100) code!: string;
}
export class BrowserProfileDto {
  @ApiProperty() protectedBrowser!: boolean;
  @ApiProperty() strongPasswords!: boolean;
  @ApiProperty() passkeys!: boolean;
  @ApiProperty() version!: string;
}
export class ContextDto {
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: 'Short-lived purpose-bound CSRF proofs; not credentials.',
  })
  proofs!: Record<string, string>;
}
export class SessionDto {
  @ApiProperty() accessToken!: string;
  @ApiProperty() expiresIn!: number;
}
export class BrowserLoginResponseDto extends SessionDto {
  @ApiProperty({ type: EmployeeProfileDto }) employee!: EmployeeProfileDto;
  @ApiPropertyOptional() showBirthdayGreeting?: boolean;
  @ApiPropertyOptional() passwordResetRecommended?: boolean;
}
export class ChallengeDto {
  @ApiProperty({ format: 'uuid' }) challengeId!: string;
  @ApiProperty({ type: Object, description: 'WebAuthn public key options' })
  options!: object;
}
export class FactorStepDto extends ChallengeDto {
  @ApiProperty({ enum: ['FACTOR_REQUIRED', 'REGISTER_REPLACEMENT'] })
  code!: 'FACTOR_REQUIRED' | 'REGISTER_REPLACEMENT';
}
export class CodesDto {
  @ApiProperty({ type: [String], description: 'Shown once. Store separately.' })
  codes!: string[];
}
export class CredentialDetailDto {
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ format: 'date-time', nullable: true, type: String })
  lastUsedAt!: string | null;
  @ApiProperty() rpId!: string;
}
export class SecurityEventDto {
  @ApiProperty({ format: 'date-time' }) occurredAt!: string;
  @ApiProperty() kind!: string;
}
export class ControlStatusDto {
  @ApiProperty() strongPasswords!: boolean;
  @ApiProperty() restrictedRole!: boolean;
  @ApiProperty() protectedFiles!: boolean;
  @ApiProperty() adminMfa!: boolean;
  @ApiProperty() managedKeys!: boolean;
  @ApiProperty() unmigrated!: number;
}
export class FactorStatusDto {
  @ApiProperty() enabled!: boolean;
  @ApiProperty() confirmed!: boolean;
  @ApiProperty() codesRemaining!: number;
  @ApiProperty({ type: [CredentialDetailDto] })
  credentials!: CredentialDetailDto[];
  @ApiProperty({ type: [SecurityEventDto] }) events!: SecurityEventDto[];
  @ApiPropertyOptional({ type: ControlStatusDto }) controls?: ControlStatusDto;
}
