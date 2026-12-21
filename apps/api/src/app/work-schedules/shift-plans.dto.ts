import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsBoolean,
  IsInt,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class ShiftRowDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() employeeId!: string;
  @ApiProperty({ format: 'uuid' }) @IsUUID() workScheduleId!: string;
}

class VersionDto {
  @ApiProperty({ minimum: 0 }) @IsInt() @Min(0) revision!: number;
}

export class SaveShiftPlanDto extends VersionDto {
  @ApiProperty({ maxLength: 100 }) @IsString() @MaxLength(100) name!: string;
  @ApiPropertyOptional({ type: [ShiftRowDto], maxItems: 500 })
  @ValidateIf((_o, v) => v !== undefined)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => ShiftRowDto)
  assignments?: ShiftRowDto[];

  @ApiPropertyOptional({
    maxLength: 80000,
    description:
      'UTF-8 CSV: personalNo;weekStart;workSchedule. Supply instead of assignments.',
  })
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @MaxLength(80000)
  csv?: string;

  @ApiPropertyOptional({
    description: 'Explicitly confirm replacement of an existing plan.',
  })
  @ValidateIf((_o, v) => v !== undefined)
  @Transform(({ obj, key }) => obj[key])
  @IsBoolean()
  replace?: boolean;
}

export class ConfirmShiftPlanDto extends VersionDto {
  @ApiProperty({ example: true })
  @Transform(({ obj, key }) => obj[key])
  @Equals(true)
  confirmed!: boolean;
}

export class ShiftEventDto {
  @ApiProperty() revision!: number;
  @ApiProperty() action!: string;
  @ApiProperty() actor!: string;
  @ApiProperty({ format: 'date-time' }) occurredAt!: string;
  @ApiProperty({ type: String, format: 'date', nullable: true }) effectiveOn!:
    | string
    | null;
}

export class ShiftPlanDto {
  @ApiProperty({ format: 'date' }) weekStart!: string;
  @ApiProperty({ format: 'date' }) today!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: ['Empty', 'Draft', 'Active', 'Revoked'] }) status!:
    | 'Empty'
    | 'Draft'
    | 'Active'
    | 'Revoked';
  @ApiProperty() revision!: number;
  @ApiProperty({ type: [ShiftRowDto] }) assignments!: ShiftRowDto[];
  @ApiProperty({ type: [ShiftEventDto] }) events!: ShiftEventDto[];
}
