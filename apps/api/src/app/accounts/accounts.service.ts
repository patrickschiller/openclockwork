import { Injectable } from '@nestjs/common';
import {
  overtimeStart,
  calculateOvertimeMinutes,
  calculateVacationDays,
  calculateWorkingDays,
} from 'shared';
import type { HolidayProvider } from 'shared';
import { isoDay, addDays } from '../work-schedules/shift-calendar';
import { dateOnly, localDate } from '../installation/installation.service';
import { EmployeesService } from '../employees/employees.service';
import { PrismaService } from '../prisma/prisma.service';
import { WorkSchedulesService } from '../work-schedules/work-schedules.service';
import {
  loadCaptureSummaries,
  terminalSummaryForRange,
} from '../time-entries/capture-summary';
import {
  effectiveEntryFilter,
  loadScheduledWorkdaySummaries,
} from '../time-entries/scheduled-workday';
import type { JwtUser } from '../auth/jwt.strategy';
import { VacationBalanceService } from './vacation-balance.service';
import type { AccountDto } from './accounts.dto';

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly employees: EmployeesService,
    private readonly vacationBalance: VacationBalanceService,
    private readonly schedules: WorkSchedulesService,
  ) {}

  async account(employeeId: string, actor: JwtUser): Promise<AccountDto> {
    await this.employees.assertCanRead(employeeId, actor);
    const employee = await this.employees.getById(employeeId);
    const now = new Date();
    const today = dateOnly(localDate(now));
    const year = today.getUTCFullYear();
    const yearStart = new Date(Date.UTC(year, 0, 1));
    const settings = await this.prisma.installationSettings.findUnique({
      where: { id: 1 },
      select: { mode: true, trackingStartDate: true },
    });
    const trackingStartDate =
      settings?.mode === 'Team' ? settings.trackingStartDate : null;
    const window = { year, startDate: employee.startDate, trackingStartDate };
    const sollFrom = overtimeStart(window);
    const trackingNotStarted = !!trackingStartDate && today < sollFrom;
    // Convert the date-only key to an instant only for timestamp queries.
    const boundary = trackingStartDate
      ? new Date(
          sollFrom.getUTCFullYear(),
          sollFrom.getUTCMonth(),
          sollFrom.getUTCDate(),
        )
      : null;
    const {
      base: schedule,
      shifts,
      workingDaysAt,
    } = await this.schedules.calendar(employeeId, yearStart, today);

    // Sum net minutes from completed time entries YTD.
    const netMinutesYtd = trackingNotStarted
      ? 0
      : await this.prisma.$transaction(
          async (tx) => {
            const entries = await tx.timeEntry.findMany({
              where: {
                employeeId,
                ...effectiveEntryFilter,
                ...(boundary
                  ? { clockOut: { gt: boundary, lte: now } }
                  : { clockIn: { gte: yearStart }, clockOut: { not: null } }),
              },
              select: {
                id: true,
                employeeId: true,
                clockIn: true,
                clockOut: true,
                approvalMode: true,
                breakRules: true,
                terminalCapture: true,
                captureGroupId: true,
                status: true,
                voidedAt: true,
              },
            });
            const scheduled = await loadScheduledWorkdaySummaries(tx, entries);
            const summaries = await loadCaptureSummaries(
              tx,
              entries.filter((entry) => !scheduled.has(entry.id)),
            );
            return entries.reduce((minutes, entry) => {
              if (
                !entry.clockOut ||
                entry.voidedAt ||
                entry.status === 'Rejected'
              )
                return minutes;
              // Scheduled days never span midnight; overnight rows use capture rules.
              const day = scheduled.get(entry.id);
              if (day) return minutes + day.netMinutes;
              const summary = summaries.get(entry.id);
              if (!summary) return minutes;
              if (!boundary || entry.clockIn >= boundary)
                return minutes + summary.netMinutes;

              // Overnight entry: use actual terminal pause overlap where known.
              // Otherwise apportion the already assessed net; never restart breaks.
              const slice = terminalSummaryForRange(
                entry,
                summary,
                +boundary,
                +entry.clockOut,
              );
              const fraction =
                (+entry.clockOut - +boundary) /
                (+entry.clockOut - +entry.clockIn);
              return (
                minutes + (slice?.netMinutes ?? summary.netMinutes * fraction)
              );
            }, 0);
          },
          { isolationLevel: 'RepeatableRead' },
        );

    // Soll-Befreiung: Vacation (approved) + Sickness + Training count as
    // excused working days — their absence on a workday is not a deficit.
    // Flextime/Gleittage are intentionally NOT excused: that's what makes
    // them drain the overtime account.
    const excusedByDay = new Map<string, number>();
    const excusedDays = await this.excusedWorkingDays(
      employeeId,
      sollFrom,
      trackingStartDate ? addDays(today, -1) : today,
      schedule.workingDays,
      schedule.holidayProvider,
      shifts?.size ? excusedByDay : undefined,
    );

    const overtime = calculateOvertimeMinutes({
      ...window,
      now: today,
      weeklyHours: Number(employee.weeklyHours),
      netMinutesYtd,
      openingBalanceMinutes: employee.overtimeOpeningBalanceMinutes,
      workingDays: schedule.workingDays,
      holidayProvider: schedule.holidayProvider,
      excusedDays,
      ...(shifts?.size && {
        dailyPlan: (day: Date) => ({
          workingDays: workingDaysAt(day),
          excused: excusedByDay.get(isoDay(day)) ?? 0,
        }),
      }),
    });

    const balance = await this.vacationBalance.compute(employeeId, year);

    return {
      employeeId,
      overtimeMinutes: overtime.overtimeMinutes,
      ...(trackingNotStarted ? { trackingNotStarted: true } : {}),
      vacationDaysTotal: balance.totalEntitlement,
      vacationDaysUsed: balance.approvedDays,
      vacationDaysRemaining: balance.remainingDays,
      asOf: now.toISOString(),
    };
  }

  /**
   * Working days within [from, to] that should be excused from Soll because
   * the employee is on approved vacation, sick, or in training. Gleittage are
   * intentionally excluded — they must drain the overtime account.
   */
  private async excusedWorkingDays(
    employeeId: string,
    from: Date,
    to: Date,
    workingDays: number,
    holidayProvider: HolidayProvider,
    byDay?: Map<string, number>,
  ): Promise<number> {
    if (from.getTime() > to.getTime()) return 0;
    const [absences, vacationRequests] = await Promise.all([
      this.prisma.absence.findMany({
        where: {
          employeeId,
          kind: { in: ['Sickness', 'Training'] },
          from: { lte: to },
          to: { gte: from },
        },
        select: { from: true, to: true },
      }),
      this.prisma.request.findMany({
        where: {
          employeeId,
          type: 'Vacation',
          workflowState: 'Approved',
          from: { lte: to },
          to: { gte: from },
        },
        select: { from: true, to: true, halfDayStart: true, halfDayEnd: true },
      }),
    ]);
    if (byDay) {
      for (const range of [...absences, ...vacationRequests]) {
        const first = isoDay(range.from),
          last = isoDay(range.to);
        for (
          let date = new Date(Math.max(+from, +dateOnly(first)));
          date <= to && isoDay(date) <= last;
          date = addDays(date, 1)
        ) {
          const key = isoDay(date);
          const half =
            ('halfDayStart' in range && range.halfDayStart && first === key) ||
            ('halfDayEnd' in range && range.halfDayEnd && last === key);
          byDay.set(key, Math.max(byDay.get(key) ?? 0, half ? 0.5 : 1));
        }
      }
      return 0;
    }
    let total = 0;
    for (const a of absences) {
      const start = a.from.getTime() < from.getTime() ? from : a.from;
      const end = a.to.getTime() > to.getTime() ? to : a.to;
      total += calculateWorkingDays(start, end, {
        holidayProvider,
        workingDays,
      });
    }
    for (const v of vacationRequests) {
      // Only credit half a day when the half-day boundary falls inside our
      // window — if we clipped that end off, it would otherwise be lost.
      const clippedStart = v.from.getTime() < from.getTime() ? from : v.from;
      const clippedEnd = v.to.getTime() > to.getTime() ? to : v.to;
      const halfDayStart =
        v.halfDayStart && clippedStart.getTime() === v.from.getTime();
      const halfDayEnd =
        v.halfDayEnd && clippedEnd.getTime() === v.to.getTime();
      total += calculateVacationDays(clippedStart, clippedEnd, {
        holidayProvider,
        workingDays,
        halfDayStart,
        halfDayEnd,
      });
    }
    return total;
  }
}
