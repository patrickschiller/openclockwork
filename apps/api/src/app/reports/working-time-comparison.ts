import {
  calculateDailyTargetMinutes,
  holidayProviderForCalendar,
} from 'shared';
import type {
  WorkingTimeAbsenceSourceDto,
  WorkingTimeComparisonDto,
  WorkingTimeCoveredAbsenceDayDto,
} from './reports.dto';

export const EXCESS_THRESHOLD_MINUTES = 600;
const DAY_MS = 86_400_000;

/** Only persisted, explicitly confirmed facts belong here, never live employee defaults. */
interface ContractSnapshot {
  effectiveFrom: Date;
  effectiveTo: Date | null;
  employmentStart: Date;
  employmentEnd: Date | null;
  weeklyHours: { toString(): string } | number;
  workingDays: number;
  holidayCalendar: string;
  holidayDates: string[];
}

interface ExcusedRange extends WorkingTimeAbsenceSourceDto {
  from: Date;
  to: Date;
  halfDayStart?: boolean;
  halfDayEnd?: boolean;
}

/** Date-valued requests and absences use UTC calendar keys, not local instants. */
function dateKey(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function coversDay(
  period: Pick<ContractSnapshot, 'effectiveFrom' | 'effectiveTo'>,
  key: string,
) {
  return (
    dateKey(period.effectiveFrom) <= key &&
    (!period.effectiveTo || dateKey(period.effectiveTo) >= key)
  );
}

export function comparisonStart(
  from: string,
  to: string,
  start?: string,
): string | null {
  if (!start || start <= from) return from;
  return start > to ? null : start;
}

function coverage(range: ExcusedRange, key: string): 0 | 0.5 | 1 {
  const from = dateKey(range.from);
  const to = dateKey(range.to);
  if (key < from || key > to) return 0;
  // A one-day request with both endpoint flags still excuses just half a day.
  return (key === from && range.halfDayStart) ||
    (key === to && range.halfDayEnd)
    ? 0.5
    : 1;
}

export function compareWorkingTime(input: {
  employeeId: string;
  employeeName: string;
  from: string;
  to: string;
  /** Most recent effectiveFrom/revision first. Effective end dates are inclusive. */
  /** Only a published, dated assignment can override a confirmed working-day mask. */
  shifts?: ReadonlyMap<string, { workingDays: number }>;
  snapshots: readonly ContractSnapshot[];
  /** Approved Vacation/SpecialLeave and recorded Sickness/Training only. */
  excused: readonly ExcusedRange[];
  actualMinutes: number;
  actualMinutesByDate: ReadonlyMap<string, number>;
  openEntryCount: number;
}): WorkingTimeComparisonDto {
  const unknownDates: string[] = [];
  const coveredAbsenceDays: WorkingTimeCoveredAbsenceDayDto[] = [];
  let knownTarget = 0;
  const holidays = new Map<
    ContractSnapshot,
    ReturnType<typeof holidayProviderForCalendar>
  >();
  for (
    let day = new Date(`${input.from}T00:00:00.000Z`);
    dateKey(day) <= input.to;
    day = new Date(day.getTime() + DAY_MS)
  ) {
    const key = dateKey(day);
    const snapshot = input.snapshots.find((period) => coversDay(period, key));
    // No inference from the current employee, even for weekends or prehire dates.
    if (!snapshot) {
      unknownDates.push(key);
      continue;
    }
    if (
      key < dateKey(snapshot.employmentStart) ||
      (snapshot.employmentEnd && key > dateKey(snapshot.employmentEnd))
    )
      continue;
    const workingDays =
      input.shifts?.get(key)?.workingDays ?? snapshot.workingDays;
    if ((workingDays & (1 << ((day.getUTCDay() + 6) % 7))) === 0) continue;
    let calendar = holidays.get(snapshot);
    if (!calendar) {
      calendar = holidayProviderForCalendar(
        snapshot.holidayCalendar,
        snapshot.holidayDates,
      );
      holidays.set(snapshot, calendar);
    }
    if (calendar.isHoliday(day)) continue;
    // The same day cannot be excused twice. Overlapping half-day records use the
    // PersonalSummary max/union rule, not additive synthetic half-day credits.
    let dayCoverage: 0 | 0.5 | 1 = 0;
    const sources = new Map<
      WorkingTimeAbsenceSourceDto['classification'],
      WorkingTimeAbsenceSourceDto
    >();
    for (const range of input.excused) {
      const rangeCoverage = coverage(range, key);
      if (!rangeCoverage) continue;
      if (rangeCoverage > dayCoverage) dayCoverage = rangeCoverage;
      const { source, classification } = range;
      sources.set(classification, { source, classification });
    }
    const dailyTarget = calculateDailyTargetMinutes(
      Number(snapshot.weeklyHours),
      workingDays,
    );
    const remainingTarget = dailyTarget * (1 - dayCoverage);
    knownTarget += remainingTarget;
    if (dayCoverage) {
      coveredAbsenceDays.push({
        date: key,
        coverage: dayCoverage,
        targetMinutes: remainingTarget,
        targetReductionMinutes: dailyTarget - remainingTarget,
        actualMinutes: input.actualMinutesByDate.get(key) ?? 0,
        sources: [...sources.values()].sort((left, right) =>
          left.classification.localeCompare(right.classification),
        ),
      });
    }
  }
  const targetMinutes = unknownDates.length ? null : knownTarget;
  const differenceMinutes =
    targetMinutes === null ? null : input.actualMinutes - targetMinutes;
  return {
    employeeId: input.employeeId,
    employeeName: input.employeeName,
    targetMinutes,
    actualMinutes: input.actualMinutes,
    differenceMinutes,
    targetStatus: targetMinutes === null ? 'Unknown' : 'Known',
    unknownDates,
    coveredAbsenceDays,
    reason: targetMinutes === null ? 'CONTRACT_HISTORY_GAP' : null,
    indicator:
      differenceMinutes === null
        ? 'Unknown'
        : differenceMinutes < 0
          ? 'Negative'
          : differenceMinutes === 0
            ? 'Balanced'
            : differenceMinutes >= EXCESS_THRESHOLD_MINUTES
              ? 'Excess'
              : 'Positive',
    openEntryCount: input.openEntryCount,
  };
}
