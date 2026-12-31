import { ApiProperty } from '@nestjs/swagger';
import type { Prisma } from '@prisma/client';
import { coversDay } from './working-time-comparison';

class ContractPreviewDto {
  @ApiProperty({ format: 'uuid' }) employeeId!: string;
  @ApiProperty() employeeName!: string;
  @ApiProperty({ type: [String] }) unknownDates!: string[];
}

export class TrackingStartDto {
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty({ format: 'date' }) monthEnd!: string;
  @ApiProperty({ type: [ContractPreviewDto] }) coverage!: ContractPreviewDto[];
}

/** Call only with employees already authorised in the current read snapshot. */
export async function trackingStart(
  tx: Prisma.TransactionClient,
  employees: { id: string; firstName: string; lastName: string }[],
  previewFrom: string,
): Promise<TrackingStartDto | undefined> {
  const start = (
    await tx.installationSettings.findUnique({
      where: { id: 1 },
      select: { trackingStartDate: true },
    })
  )?.trackingStartDate;
  if (!start) return;
  const end = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
  );
  const date = start.toISOString().slice(0, 10);
  const monthEnd = end.toISOString().slice(0, 10);
  if (previewFrom > monthEnd) return { date, monthEnd, coverage: [] };
  const contracts = await tx.employeeContractPeriod.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      effectiveFrom: { lte: end },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: start } }],
    },
    select: { employeeId: true, effectiveFrom: true, effectiveTo: true },
  });
  const days: string[] = [];
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push(d.toISOString().slice(0, 10));
  }
  return {
    date,
    monthEnd,
    coverage: employees.map((e) => {
      const periods = contracts.filter((p) => p.employeeId === e.id);
      return {
        employeeId: e.id,
        employeeName: e.firstName + ' ' + e.lastName,
        unknownDates: days.filter(
          (key) => !periods.some((p) => coversDay(p, key)),
        ),
      };
    }),
  };
}
