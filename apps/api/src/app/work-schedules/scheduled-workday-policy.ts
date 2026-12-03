import { Prisma } from '@prisma/client';
import {
  parseBreakRules,
  parseTerminalRules,
  type BreakRule,
  type TerminalRules,
} from 'shared';

export type ScheduledWorkday = {
  regularStart: string;
  regularEnd: string;
  breakRules: BreakRule[];
};

export type ScheduledWorkdayPolicy = ScheduledWorkday & {
  workingDays: number;
  holidayCalendar: string;
  holidayDates: string[];
};

export function parseScheduledWorkday(value: unknown): ScheduledWorkday | null {
  if (value == null) return null;
  const { regularStart, regularEnd, breakRules } = value as ScheduledWorkday;
  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (
    typeof regularStart !== 'string' ||
    typeof regularEnd !== 'string' ||
    !hhmm.test(regularStart) ||
    !hhmm.test(regularEnd) ||
    regularStart >= regularEnd
  ) {
    throw new Error('Regular start must be before regular end on the same day');
  }
  return { regularStart, regularEnd, breakRules: parseBreakRules(breakRules) };
}

export function parseScheduledWorkdayPolicy(
  value: unknown,
): ScheduledWorkdayPolicy | null {
  const rule = parseScheduledWorkday(value);
  if (!rule) return null;
  const { workingDays, holidayCalendar, holidayDates } =
    value as ScheduledWorkdayPolicy;
  return { ...rule, workingDays, holidayCalendar, holidayDates };
}

const dayScheduleSelect = {
  scheduledWorkday: true,
  terminalRules: true,
  workingDays: true,
} satisfies Prisma.WorkScheduleSelect;

function nextLocalDate(now: Date): Date {
  return new Date(
    Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + 1),
  );
}

function splitVersions<T extends { effectiveOn: Date }>(
  versions: readonly T[],
  effectiveOn: Date,
): { pending?: T; current?: T } {
  const [first, second] = versions;
  return first?.effectiveOn.getTime() === effectiveOn.getTime()
    ? { pending: first, current: second }
    : { current: first };
}

function effectiveTerminalRules(
  current: { rule: unknown } | undefined,
  pending: { rule: unknown; previousTerminalRules: unknown } | undefined,
  live: unknown,
): TerminalRules | null {
  if (current?.rule != null) return null;
  return parseTerminalRules(
    pending?.rule != null ? pending.previousTerminalRules : live,
  );
}

export async function resolveEffectiveTerminalRules(
  db: Pick<Prisma.TransactionClient, 'scheduledWorkdayPolicyVersion'>,
  employeeId: string,
  live: unknown,
  now: Date,
): Promise<TerminalRules | null> {
  const effectiveOn = nextLocalDate(now);
  const versions = await db.scheduledWorkdayPolicyVersion.findMany({
    where: { employeeId, effectiveOn: { lte: effectiveOn } },
    orderBy: { effectiveOn: 'desc' },
    take: 2,
  });
  const { current, pending } = splitVersions(versions, effectiveOn);
  return effectiveTerminalRules(current, pending, live);
}

/**
 * Called under the installation advisory lock, before a schedule or assignment
 * mutation. The callback sees the final state and can replace a pending
 * version on the same day. Today's version remains effective.
 */
export async function prepareScheduledWorkdayVersions(
  tx: Prisma.TransactionClient,
  where: Prisma.EmployeeWhereInput,
): Promise<() => Promise<void>> {
  const effectiveOn = nextLocalDate(new Date());
  const previous = await tx.employee.findMany({
    where,
    select: {
      id: true,
      workSchedule: { select: { terminalRules: true } },
      scheduledWorkdayVersions: {
        where: { effectiveOn: { lte: effectiveOn } },
        orderBy: { effectiveOn: 'desc' },
        take: 2,
      },
    },
  });
  if (!previous.length) return () => Promise.resolve();

  const previousDefault = previous.some((person) => !person.workSchedule)
    ? await tx.workSchedule.findFirst({
        where: { isDefault: true },
        select: { terminalRules: true },
      })
    : null;

  return async () => {
    const ids = previous.map((person) => person.id);
    const employees = await tx.employee.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        holidayCalendar: true,
        holidayDates: true,
        workSchedule: { select: dayScheduleSelect },
      },
    });
    const newDefault = employees.some((person) => !person.workSchedule)
      ? await tx.workSchedule.findFirst({
          where: { isDefault: true },
          select: dayScheduleSelect,
        })
      : null;

    const oldById = new Map(previous.map((person) => [person.id, person]));
    const superseded: string[] = [];
    const changes: {
      employeeId: string;
      rule: ScheduledWorkdayPolicy | null;
      previousTerminalRules: TerminalRules | null;
    }[] = [];
    for (const employee of employees) {
      const old = oldById.get(employee.id);
      if (!old) continue;
      const schedule = employee.workSchedule ?? newDefault;
      const scheduled = parseScheduledWorkday(schedule?.scheduledWorkday);
      const next =
        scheduled && schedule
          ? {
              ...scheduled,
              workingDays: schedule.workingDays,
              holidayCalendar: employee.holidayCalendar,
              holidayDates: employee.holidayDates,
            }
          : null;
      const { current, pending } = splitVersions(
        old.scheduledWorkdayVersions,
        effectiveOn,
      );
      const active = parseScheduledWorkdayPolicy(current?.rule);
      if (JSON.stringify(active) === JSON.stringify(next)) {
        if (pending) superseded.push(employee.id);
        continue;
      }
      const priorSchedule = old.workSchedule ?? previousDefault;
      changes.push({
        employeeId: employee.id,
        rule: next,
        previousTerminalRules: next
          ? effectiveTerminalRules(
              current,
              pending,
              priorSchedule?.terminalRules,
            )
          : null,
      });
    }
    if (superseded.length) {
      await tx.scheduledWorkdayPolicyVersion.deleteMany({
        where: { effectiveOn, employeeId: { in: superseded } },
      });
    }
    if (changes.length) {
      await tx.$executeRaw`
        INSERT INTO "ScheduledWorkdayPolicyVersion"
          ("employeeId", "effectiveOn", "rule", "previousTerminalRules")
        SELECT changes."employeeId", ${effectiveOn.toISOString().slice(0, 10)}::date,
               changes."rule", changes."previousTerminalRules"
        FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb)
          AS changes("employeeId" uuid, "rule" jsonb, "previousTerminalRules" jsonb)
        ON CONFLICT ("employeeId", "effectiveOn") DO UPDATE SET
          "rule" = EXCLUDED."rule",
          "previousTerminalRules" = EXCLUDED."previousTerminalRules"
      `;
    }
  };
}
