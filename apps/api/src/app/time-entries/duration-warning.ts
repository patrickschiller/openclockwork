import { ConflictException } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { requiresDurationConfirmation } from 'shared';

export class DurationWarningDto {
  @ApiProperty({
    description: 'Actual elapsed milliseconds before break deductions.',
  })
  elapsedMs!: number;
  @ApiProperty({
    description: 'Installation time zone for both original timestamps.',
  })
  timeZone!: string;
  @ApiProperty({
    description:
      'Echo as durationConfirmation only after individual review. Bound to this item, version and stage.',
  })
  confirmation!: string;
}

export function durationWarning(
  id: string,
  version: string | number,
  stage: string,
  from: Date,
  to: Date | null,
): DurationWarningDto | undefined {
  if (
    !to ||
    (stage !== 'PendingManager' && stage !== 'PendingHr') ||
    !requiresDurationConfirmation(from, to)
  )
    return undefined;
  return {
    elapsedMs: +to - +from,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    confirmation: [id, version, stage, +from, +to].join('/'),
  };
}

export function assertDurationConfirmed(
  warning: DurationWarningDto | undefined,
  confirmation?: string,
) {
  if (warning?.confirmation !== (confirmation ?? undefined))
    throw new ConflictException(
      'Review the full duration individually for this version and approval stage',
    );
}
