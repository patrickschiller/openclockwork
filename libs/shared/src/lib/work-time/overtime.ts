import { calculateWorkingDays } from '../vacation/leave-calculator.js';
import type { HolidayProvider } from '../vacation/holidays.js';
import { calculateDailyTargetMinutes } from './daily-target.js';

export interface OvertimeInput {
  /** Employee's first day under the system's bookkeeping. Soll-Stunden are counted from here. */
  startDate: Date;
  /** Optional inclusive Team start, expressed as a calendar date. */
  trackingStartDate?: Date | null;
  /** Year for which the YTD balance is being computed. */
  year: number;
  /** Current point in time within `year`. */
  now: Date;
  /** Contractual weekly hours (Vollzeit = 40, Teilzeit = 20, …). */
  weeklyHours: number;
  /** Completed net minutes, already clipped to the configured account window. */
  netMinutesYtd: number;
  /** One-time carry-over from before the system started tracking this employee. */
  openingBalanceMinutes: number;
  /** Holiday provider for excluding non-working days from the Soll calculation. */
  holidayProvider?: HolidayProvider;
  /**
   * Working-day weekday bitmask (Mon=1..Sun=64). Default is Mon–Fri (= 31).
   * Days outside this mask contribute zero Soll regardless of holiday status.
   */
  workingDays?: number;
  /**
   * Working days within `[sollFrom, now]` that are excused from Soll —
   * approved vacation, sickness, training. Flextime/Gleittage are NOT excused
   * because their whole point is to drain the overtime account.
   */
  excusedDays?: number;
  /** If shifts vary within the period, calculate workdays and excusal per date. */
  dailyPlan?: (day: Date) => { workingDays: number; excused: number };
}

export interface OvertimeResult {
  overtimeMinutes: number;
  sollMinutes: number;
  netMinutes: number;
  openingBalanceMinutes: number;
  /** Effective lower bound of the Soll calculation (latest of January 1, hire and Team start). */
  sollFrom: Date;
  /** Working days excused from Soll (vacation + sickness + training). */
  excusedDays: number;
}

function utcMidnight(d: Date): Date {
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
}

/** Date-only values are UTC calendar keys, not instants in the server zone. */
export function overtimeStart(
  input: Pick<OvertimeInput, 'year' | 'startDate' | 'trackingStartDate'>,
): Date {
  const january = Date.UTC(input.year, 0, 1);
  return new Date(
    Math.max(
      january,
      +utcMidnight(input.startDate),
      input.trackingStartDate ? +utcMidnight(input.trackingStartDate) : january,
    ),
  );
}

/** YTD overtime: opening balance plus completed work less completed target days. */
export function calculateOvertimeMinutes(input: OvertimeInput): OvertimeResult {
  const sollFromCandidate = overtimeStart(input);
  // Soll only accrues for *completed* days. Today is in progress; counting
  // it would show every fresh hire as immediately one full day in deficit.
  const sollEnd = utcMidnight(input.now);
  sollEnd.setUTCDate(sollEnd.getUTCDate() - 1);

  // A configured first day can already contain closed work. Preserve the
  // legacy first-day behaviour for installations without a tracking date.
  if (sollFromCandidate > sollEnd) {
    const started = sollFromCandidate <= utcMidnight(input.now);
    const credited =
      input.trackingStartDate && started ? input.netMinutesYtd : 0;
    return {
      overtimeMinutes: input.openingBalanceMinutes + credited,
      sollMinutes: 0,
      netMinutes: input.trackingStartDate ? credited : input.netMinutesYtd,
      openingBalanceMinutes: input.openingBalanceMinutes,
      sollFrom: sollFromCandidate,
      excusedDays: 0,
    };
  }

  if (input.dailyPlan) {
    let minutes = 0,
      excusedDays = 0;
    for (
      const day = new Date(sollFromCandidate);
      day <= sollEnd;
      day.setUTCDate(day.getUTCDate() + 1)
    ) {
      const plan = input.dailyPlan(day);
      if (
        !calculateWorkingDays(day, day, {
          workingDays: plan.workingDays,
          holidayProvider: input.holidayProvider,
        })
      )
        continue;
      const excused = Math.min(1, Math.max(0, plan.excused));
      excusedDays += excused;
      minutes +=
        calculateDailyTargetMinutes(input.weeklyHours, plan.workingDays) *
        (1 - excused);
    }
    const sollMinutes = Math.round(minutes);
    return {
      overtimeMinutes:
        input.openingBalanceMinutes + input.netMinutesYtd - sollMinutes,
      sollMinutes,
      netMinutes: input.netMinutesYtd,
      openingBalanceMinutes: input.openingBalanceMinutes,
      sollFrom: sollFromCandidate,
      excusedDays,
    };
  }

  const workingDays = calculateWorkingDays(sollFromCandidate, sollEnd, {
    holidayProvider: input.holidayProvider,
    workingDays: input.workingDays,
  });
  const excusedDays = Math.max(
    0,
    Math.min(workingDays, input.excusedDays ?? 0),
  );
  const sollDays = workingDays - excusedDays;
  const dailyMinutes = calculateDailyTargetMinutes(
    input.weeklyHours,
    input.workingDays ?? 31,
  );
  const sollMinutes = Math.round(sollDays * dailyMinutes);

  return {
    overtimeMinutes:
      input.openingBalanceMinutes + input.netMinutesYtd - sollMinutes,
    sollMinutes,
    netMinutes: input.netMinutesYtd,
    openingBalanceMinutes: input.openingBalanceMinutes,
    sollFrom: sollFromCandidate,
    excusedDays,
  };
}
