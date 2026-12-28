import { Injectable } from '@nestjs/common';
import {
  calculateNetMinutes,
  parseBreakRules,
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
import { loadCaptureSummaries } from '../time-entries/capture-summary';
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
    const {
      base: schedule,
      shifts,
      workingDaysAt,
    } = await this.schedules.calendar(employeeId, yearStart, today);

    // Sum net minutes from completed time entries YTD.
    const netMinutesYtd = await this.prisma.$transaction(
      async (tx) => {
        const entries = await tx.timeEntry.findMany({
          where: {
            employeeId,
            ...effectiveEntryFilter,
            clockIn: { gte: yearStart },
            clockOut: { not: null },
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
        const grouped = await loadCaptureSummaries(
          tx,
          entries.filter(
            (entry) =>
              !scheduled.has(entry.id) &&
              (entry.captureGroupId || entry.terminalCapture),
          ),
        );
        return entries.reduce((minutes, entry) => {
          if (!entry.clockOut || entry.voidedAt || entry.status === 'Rejected')
            return minutes;
          const daySummary = scheduled.get(entry.id);
          if (daySummary) return minutes + daySummary.netMinutes;
          if (entry.captureGroupId || entry.terminalCapture)
            return minutes + (grouped.get(entry.id)?.netMinutes ?? 0);
          const gross = Math.floor(
            (entry.clockOut.getTime() - entry.clockIn.getTime()) / 60_000,
          );
          return (
            minutes +
            calculateNetMinutes(gross, parseBreakRules(entry.breakRules))
          );
        }, 0);
      },
      { isolationLevel: 'RepeatableRead' },
    );

    // Soll-Befreiung: Vacation (approved) + Sickness + Training count as
    // excused working days — their absence on a workday is not a deficit.
    // Flextime/Gleittage are intentionally NOT excused: that's what makes
    // them drain the overtime account.
    const sollFrom =
      employee.startDate.getTime() > yearStart.getTime()
        ? new Date(
            Date.UTC(
              employee.startDate.getUTCFullYear(),
              employee.startDate.getUTCMonth(),
              employee.startDate.getUTCDate(),
            ),
          )
        : yearStart;
    const excusedByDay = new Map<string, number>();
    const excusedDays = await this.excusedWorkingDays(
      employeeId,
      sollFrom,
      today,
      schedule.workingDays,
      schedule.holidayProvider,
      shifts?.size ? excusedByDay : undefined,
    );

    // Soll counts from the employee's startDate using their working-day mask
    // and configured holiday calendar.
    const overtime = calculateOvertimeMinutes({
      startDate: employee.startDate,
      year,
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
