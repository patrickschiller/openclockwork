import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AccountDto {
  @ApiProperty() employeeId!: string;
  @ApiProperty() overtimeMinutes!: number;
  @ApiPropertyOptional({
    description:
      'Before the configured Team account start, overtimeMinutes is the opening balance only.',
  })
  trackingNotStarted?: boolean;
  @ApiProperty() vacationDaysTotal!: number;
  @ApiProperty() vacationDaysUsed!: number;
  @ApiProperty() vacationDaysRemaining!: number;
  @ApiProperty({ format: 'date-time' }) asOf!: string;
}

export interface VacationBalanceDto {
  employeeId: string;
  year: number;
  baseDays: number;
  carryOverDays: number;
  adjustmentDays: number;
  totalEntitlement: number;
  approvedDays: number;
  pendingDays: number;
  remainingDays: number;
  carryOverExpiresOn: string | null;
  adjustmentReason: string | null;
}
