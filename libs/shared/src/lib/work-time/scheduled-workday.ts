import { calculateBreakMinutes, type BreakRule } from './breaks.js';

const MINUTE = 60_000;

export interface ScheduledWorkdayInterval {
  id: string;
  clockIn: Date;
  clockOut: Date | null;
}

export interface ScheduledWorkdaySummary {
  creditedGrossMinutes: number;
  breakMinutes: number;
  netMinutes: number;
  afterRegularEndMinutes: number;
}

/** Calculate the contributions of closed bookings on one local workday. */
export function summarizeScheduledWorkday(
  entries: readonly ScheduledWorkdayInterval[],
  regularStart: Date,
  regularEnd: Date,
  breakRules: readonly BreakRule[],
): Map<string, ScheduledWorkdaySummary> {
  const segments = entries
    .flatMap(({ id, clockIn, clockOut }) => {
      if (!clockOut || clockOut <= clockIn) return [];
      const start = Math.max(+clockIn, +regularStart);
      return [
        {
          id,
          clockIn,
          regular: Math.max(0, Math.min(+clockOut, +regularEnd) - start),
          late: Math.max(0, +clockOut - Math.max(start, +regularEnd)),
          deduction: 0,
        },
      ];
    })
    .sort(
      (left, right) =>
        +left.clockIn - +right.clockIn || left.id.localeCompare(right.id),
    );

  const gross = segments.reduce(
    (total, { regular, late }) => total + regular + late,
    0,
  );
  let breakRemaining =
    calculateBreakMinutes(gross / MINUTE, breakRules) * MINUTE;
  // Assign the deduction to regular time first. This is a calculation only:
  // it does not create break punches or change the recorded late duration.
  for (const period of ['regular', 'late'] as const) {
    for (const segment of segments) {
      const part = Math.min(breakRemaining, segment[period]);
      segment.deduction += part;
      breakRemaining -= part;
      if (!breakRemaining) break;
    }
  }

  return new Map(
    segments.map(({ id, regular, late, deduction }) => [
      id,
      {
        creditedGrossMinutes: (regular + late) / MINUTE,
        breakMinutes: deduction / MINUTE,
        netMinutes: (regular + late - deduction) / MINUTE,
        afterRegularEndMinutes: late / MINUTE,
      },
    ]),
  );
}
