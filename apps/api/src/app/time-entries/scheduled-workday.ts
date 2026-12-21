import type { Prisma, TimeEntry } from '@prisma/client';
import {
  holidayProviderForCalendar,
  summarizeScheduledWorkday,
  uniqueLocalMinute,
  type BreakRule,
  type ScheduledWorkdayInterval,
  type ScheduledWorkdaySummary,
} from 'shared';
import { shiftCalendar, isoDay } from '../work-schedules/shift-calendar';
import { parseScheduledWorkdayPolicy } from '../work-schedules/scheduled-workday-policy';

type EntrySelection = Pick<
  TimeEntry,
  'id' | 'employeeId' | 'clockIn' | 'clockOut' | 'approvalMode'
>;

type Workday = {
  from: Date;
  to: Date;
  regularStart: Date;
  regularEnd: Date;
  breakRules: BreakRule[];
  entries: ScheduledWorkdayInterval[];
  useLegacy: boolean;
};

function localMidnight(instant: Date): Date {
  return new Date(instant.getFullYear(), instant.getMonth(), instant.getDate());
}

function nextLocalMidnight(day: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
}

function localDateKey(day: Date): number {
  return Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
}

function wallMinutes(value: string): number {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

/**
 * Load complete local days before selecting the requested rows. This keeps
 * the daily deduction stable across row selection and report filters.
 */
export async function loadScheduledWorkdaySummaries(
  tx: Prisma.TransactionClient,
  entries: readonly EntrySelection[],
  consumer: 'report' | 'account' = 'report',
): Promise<Map<string, ScheduledWorkdaySummary>> {
  const selectedIds = new Set<string>();
  const datesByEmployee = new Map<string, Set<number>>();
  let firstDate = Number.POSITIVE_INFINITY;
  let lastDate = Number.NEGATIVE_INFINITY;
  for (const entry of entries) {
    if (!entry.clockOut || entry.approvalMode === 'Solo') continue;
    selectedIds.add(entry.id);
    const date = localDateKey(entry.clockIn);
    const days = datesByEmployee.get(entry.employeeId) ?? new Set<number>();
    days.add(date);
    datesByEmployee.set(entry.employeeId, days);
    firstDate = Math.min(firstDate, date);
    lastDate = Math.max(lastDate, date);
  }
  if (!datesByEmployee.size) return new Map();

  const shifts = await shiftCalendar(
    tx,
    [...datesByEmployee.keys()],
    new Date(firstDate),
    new Date(lastDate),
  );
  const versions = await tx.scheduledWorkdayPolicyVersion.findMany({
    where: {
      employeeId: { in: [...datesByEmployee.keys()] },
      effectiveOn: { lte: new Date(lastDate) },
    },
    orderBy: { effectiveOn: 'asc' },
  });
  const employeeVersions = new Map<string, typeof versions>();
  for (const version of versions) {
    const history = employeeVersions.get(version.employeeId) ?? [];
    history.push(version);
    employeeVersions.set(version.employeeId, history);
  }

  const scheduledDays = new Map<string, Map<number, Workday>>();
  let minTime = Number.POSITIVE_INFINITY;
  let maxTime = Number.NEGATIVE_INFINITY;
  for (const [employeeId, dates] of datesByEmployee) {
    const history = employeeVersions.get(employeeId) ?? [];
    let version = 0;
    for (const date of [...dates].sort((a, b) => a - b)) {
      while (version < history.length && +history[version].effectiveOn <= date)
        version += 1;
      const shift = shifts.get(employeeId)?.get(isoDay(new Date(date)));
      const policy = shift
        ? shift.dayPolicy
        : parseScheduledWorkdayPolicy(history[version - 1]?.rule);
      if (!policy) continue;

      const localDate = new Date(date);
      const weekday = 1 << ((localDate.getUTCDay() + 6) % 7);
      if (
        !(policy.workingDays & weekday) ||
        holidayProviderForCalendar(
          policy.holidayCalendar,
          policy.holidayDates,
        ).isHoliday(localDate)
      )
        continue;

      const from = new Date(
        localDate.getUTCFullYear(),
        localDate.getUTCMonth(),
        localDate.getUTCDate(),
      );
      const to = nextLocalMidnight(from);
      const regularStart = uniqueLocalMinute(
        from,
        wallMinutes(policy.regularStart),
      );
      const regularEnd = uniqueLocalMinute(
        from,
        wallMinutes(policy.regularEnd),
      );
      // A boundary that does not exist or is ambiguous at a clock change
      // leaves the recorded booking under the existing calculation.
      if (!regularStart || !regularEnd || regularStart >= regularEnd) continue;
      const days = scheduledDays.get(employeeId) ?? new Map<number, Workday>();
      days.set(date, {
        from,
        to,
        regularStart,
        regularEnd,
        breakRules: policy.breakRules,
        entries: [],
        useLegacy: false,
      });
      scheduledDays.set(employeeId, days);
      minTime = Math.min(minTime, +from);
      maxTime = Math.max(maxTime, +to);
    }
  }
  if (!scheduledDays.size) return new Map();

  const dayEntries = await tx.timeEntry.findMany({
    where: {
      employeeId: { in: [...scheduledDays.keys()] },
      clockIn: { lt: new Date(maxTime) },
      OR: [
        { clockOut: { gt: new Date(minTime) } },
        { clockOut: null, clockIn: { gte: new Date(minTime) } },
      ],
    },
    select: {
      id: true,
      employeeId: true,
      clockIn: true,
      clockOut: true,
      approvalMode: true,
      bookingDate: true,
      terminalCapture: true,
      captureGroupId: true,
      status: true,
      voidedAt: true,
    },
  });
  const groupIds = [
    ...new Set(
      dayEntries.flatMap(({ captureGroupId }) =>
        captureGroupId ? [captureGroupId] : [],
      ),
    ),
  ];
  if (groupIds.length) {
    // A project switch at exactly midnight can split an overnight capture
    // into otherwise same-day rows. Include siblings outside the visible day.
    const groups = await tx.timeEntry.groupBy({
      by: ['employeeId', 'captureGroupId'],
      where: {
        employeeId: { in: [...scheduledDays.keys()] },
        captureGroupId: { in: groupIds },
        clockOut: { not: null },
        voidedAt: null,
        status: { not: 'Rejected' },
        OR: [{ approvalMode: null }, { approvalMode: 'Team' }],
      },
      _min: { clockIn: true },
      _max: { clockOut: true },
    });
    for (const { employeeId, _min, _max } of groups) {
      const firstPunch = _min.clockIn;
      const lastPunch = _max.clockOut;
      if (
        !firstPunch ||
        !lastPunch ||
        lastPunch <= nextLocalMidnight(firstPunch)
      )
        continue;
      const days = scheduledDays.get(employeeId);
      if (!days) continue;
      const rangeEnd = Math.min(maxTime, +lastPunch);
      for (
        let day = localMidnight(new Date(Math.max(+firstPunch, minTime)));
        +day < rangeEnd;
        day = nextLocalMidnight(day)
      ) {
        const current = days.get(localDateKey(day));
        if (current) current.useLegacy = true;
      }
    }
  }

  for (const entry of dayEntries) {
    if (entry.approvalMode === 'Solo') continue;
    const days = scheduledDays.get(entry.employeeId);
    if (!days) continue;

    const active = !entry.voidedAt && entry.status !== 'Rejected';
    // The existing time account includes ungrouped closed entries, even if
    // cancelled or rejected. The working-time report uses its own status scope.
    const eligible =
      entry.clockOut &&
      (consumer === 'account'
        ? active || (!entry.captureGroupId && !entry.terminalCapture)
        : active &&
          (entry.status === 'Approved' || entry.status === 'Pending'));
    if (!active && !eligible) continue;

    const entryEnd = Math.min(
      maxTime,
      entry.clockOut ? +entry.clockOut : +entry.clockIn + 1,
    );
    for (
      let day = localMidnight(new Date(Math.max(+entry.clockIn, minTime)));
      +day < entryEnd;
      day = nextLocalMidnight(day)
    ) {
      const current = days.get(localDateKey(day));
      if (!current) continue;
      if (
        entry.terminalCapture ||
        entry.bookingDate ||
        entry.clockIn < current.from ||
        (entry.clockOut && entry.clockOut > current.to)
      ) {
        current.useLegacy = true;
        continue;
      }
      if (eligible) current.entries.push(entry);
    }
  }

  const summaries = new Map<string, ScheduledWorkdaySummary>();
  for (const days of scheduledDays.values()) {
    for (const day of days.values()) {
      if (day.useLegacy) continue;
      const calculated = summarizeScheduledWorkday(
        day.entries,
        day.regularStart,
        day.regularEnd,
        day.breakRules,
      );
      for (const [id, summary] of calculated) {
        if (selectedIds.has(id)) summaries.set(id, summary);
      }
    }
  }
  return summaries;
}
