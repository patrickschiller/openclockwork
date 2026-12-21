import type {
  Prisma,
  WorkSchedule,
  WorkScheduleCoreTime,
} from '@prisma/client';
import { dateOnly, localDate } from '../installation/installation.service';
import type { ScheduledWorkdayPolicy } from './scheduled-workday-policy';

export const isoDay = (day: Date) => day.toISOString().slice(0, 10);
export const addDays = (date: Date, days: number) =>
  new Date(+date + days * 86400000);
export type ShiftSnapshot = Pick<
  WorkSchedule,
  | 'id'
  | 'name'
  | 'frameStart'
  | 'frameEnd'
  | 'workingDays'
  | 'breakRules'
  | 'terminalRules'
> & {
  coreTimes: WorkScheduleCoreTime[];
  dayPolicy: ScheduledWorkdayPolicy | null;
};

type ShiftDb = Pick<Prisma.TransactionClient, 'shiftPlanAssignment'>;

/** Prisma DATE fields are calendar dates at UTC midnight, not instants. */
export async function shiftCalendar(
  db: ShiftDb,
  employeeIds: string[],
  from: Date,
  to: Date,
) {
  const calendar = new Map<string, Map<string, ShiftSnapshot>>();
  from = dateOnly(isoDay(from));
  to = dateOnly(isoDay(to));
  if (!employeeIds.length || from > to) return calendar;
  const rows = await db.shiftPlanAssignment.findMany({
    where: {
      employeeId: { in: employeeIds },
      validFrom: { lte: to },
      validUntil: { gte: from },
    },
    select: {
      employeeId: true,
      workScheduleId: true,
      validFrom: true,
      validUntil: true,
      snapshot: true,
    },
  });
  const today = dateOnly(localDate());
  for (const row of rows) {
    const dates =
      calendar.get(row.employeeId) ?? new Map<string, ShiftSnapshot>();
    for (let d = row.validFrom; d <= row.validUntil; d = addDays(d, 1)) {
      // A deleted schedule falls back without rewriting completed local days.
      if (d < from || d > to || (!row.workScheduleId && d >= today)) continue;
      dates.set(isoDay(d), row.snapshot as unknown as ShiftSnapshot);
    }
    calendar.set(row.employeeId, dates);
  }
  return calendar;
}

export async function shiftAt(db: ShiftDb, employeeId: string, at: Date) {
  const key = localDate(at);
  const day = dateOnly(key);
  return (await shiftCalendar(db, [employeeId], day, day))
    .get(employeeId)
    ?.get(key);
}
