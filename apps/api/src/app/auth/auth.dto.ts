import { ApiProperty } from '@nestjs/swagger';
import { ThemePreference } from '@prisma/client';
import {
  IsEmail,
  IsEnum,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'hannah.roth@openclockwork.test' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'openclockwork' })
  @IsString()
  @MinLength(1)
  password!: string;
}

export class RefreshDto {
  @ApiProperty({
    description:
      'A refresh token previously returned from /auth/login or /auth/refresh.',
  })
  @IsString()
  @MinLength(1)
  refreshToken!: string;
}

export class LogoutDto {
  @ApiProperty({
    description:
      'The refresh token for the session family that should be revoked.',
  })
  @IsString()
  @MinLength(1)
  refreshToken!: string;
}

export class UpdatePreferencesDto {
  @ApiProperty({
    enum: ThemePreference,
    enumName: 'ThemePreference',
    description:
      'Light / Dark / System. System follows the OS color-scheme media query in the browser.',
  })
  @IsEnum(ThemePreference)
  themePreference!: ThemePreference;
}

export class ChangePasswordDto {
  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  currentPassword!: string;
  @ApiProperty() @IsString() @MinLength(12) @MaxLength(72) newPassword!: string;
}

export class UpdateOwnProfileDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(120) firstName!: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(120) lastName!: string;
  @ApiProperty() @IsEmail() @MaxLength(200) email!: string;
}

export interface EmployeeProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  themePreference: ThemePreference;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
  employee: EmployeeProfile;
  /** True when the installation's local calendar day matches the account's birthday. */
  showBirthdayGreeting?: boolean;
}

export class EmployeeProfileDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'email' }) email!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
  @ApiProperty() role!: string;
  @ApiProperty({ enum: ThemePreference, enumName: 'ThemePreference' })
  themePreference!: ThemePreference;
}

/**
 * Swagger contract for the login response body. The birthday greeting signal
 * is a plain boolean; the birth date itself never leaves the server.
 */
export class LoginResponseDto {
  @ApiProperty() accessToken!: string;
  @ApiProperty() refreshToken!: string;
  @ApiProperty({
    example: 900,
    description: 'Access-token lifetime in seconds.',
  })
  expiresIn!: number;
  @ApiProperty({ type: EmployeeProfileDto }) employee!: EmployeeProfileDto;
  @ApiProperty({
    description:
      'True when the installation local calendar day matches the account birthday.',
  })
  showBirthdayGreeting?: boolean;
}

export interface RefreshResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}
