import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class UpdateBrandingDto {
  @ApiProperty({ minimum: 0 }) @IsInt() @Min(0) revision!: number;
  @ApiProperty({
    maxLength: 60,
    description: 'Empty string restores the product name.',
  })
  @IsString()
  @MaxLength(60)
  name!: string;
  @ApiProperty({
    example: '#156D62',
    description: 'Hex colour or empty for the default.',
  })
  @IsString()
  @Matches(/^(#[0-9a-f]{6})?$/i)
  accent!: string;
  @ApiProperty({
    maxLength: 500,
    description: 'Public HTTPS operator support link, or empty.',
  })
  @IsString()
  @MaxLength(500)
  supportUrl!: string;
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 90000,
    description:
      '512px square PNG data URI. Omit to keep the current logo, null to clear.',
  })
  @ValidateIf((_o, value) => value !== undefined && value !== null)
  @IsString()
  @MaxLength(90000)
  logo?: string | null;
}

export class PublicBrandingDto {
  @ApiProperty() revision!: number;
  @ApiProperty({ type: String, nullable: true }) name!: string | null;
  @ApiProperty({ type: String, nullable: true }) accent!: string | null;
  @ApiProperty({ type: String, nullable: true }) supportUrl!: string | null;
  @ApiProperty() hasLogo!: boolean;
}
