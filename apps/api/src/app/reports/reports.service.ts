import { shiftCalendar } from '../work-schedules/shift-calendar';
import { directTimeApproval } from '../installation/time-approval';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma, type TimeEntry } from '@prisma/client';
import { InstallationService } from '../installation/installation.service';
import { isSupervisorRole } from '../employees/supervisor-role';
import {
  calculateCaptureSummaries,
  terminalBreakEvidence,
  terminalSummaryForRange,
} from '../time-entries/capture-summary';
import { loadScheduledWorkdaySummaries } from '../time-entries/scheduled-workday';
import { toTerminalCaptureDto } from '../time-entries/time-entries.dto';
import {
  type WorkingTimeReportEmployeeDto,
  type WorkingTimeCorrectionTargetDto,
  type WorkingTimeReportRowDto,
  type WorkingTimeReportDto,
  type WorkingTimeReportQueryDto,
  type WorkingTimePdfQueryDto,
  type SoloReportQueryDto,
  type SoloReportDto,
  type SoloReportRowDto,
} from './reports.dto';
import { renderWorkingTimePdf } from './working-time-pdf';
import { trackingStart } from './tracking-start';
import {
  comparisonStart,
  compareWorkingTime,
  EXCESS_THRESHOLD_MINUTES,
} from './working-time-comparison';

const DAY_MS = 86_400_000;
const MAX_REPORT_DAYS = 366;

interface LocalDay {
  date: Date;
  dayNumber: number;
}

function reportLocation(
  label: string | null,
  latitude: { toString(): string } | null,
  longitude: { toString(): string } | null,
  accuracyMeters: { toString(): string } | null,
) {
  if (label === null && latitude === null && longitude === null) return null;
  return {
    label,
    latitude: latitude === null ? null : Number(latitude),
    longitude: longitude === null ? null : Number(longitude),
    accuracyMeters: accuracyMeters === null ? null : Number(accuracyMeters),
  };
}

function parseLocalDay(value: string): LocalDay {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw new BadRequestException(`Invalid calendar date: ${value}`);
  }
  return { date, dayNumber: Date.UTC(year, month - 1, day) / DAY_MS };
}

function workingTimeRange(query: WorkingTimeReportQueryDto) {
  if (query.employeeId && query.employeeIds) {
    throw new BadRequestException(
      'employeeId and employeeIds cannot be combined',
    );
  }
  const from = parseLocalDay(query.from);
  const to = parseLocalDay(query.to);
  const inclusiveDays = to.dayNumber - from.dayNumber + 1;
  if (inclusiveDays <= 0) {
    throw new BadRequestException(
      'The report start date must not be after its end date',
    );
  }
  if (inclusiveDays > MAX_REPORT_DAYS) {
    throw new BadRequestException(
      `The report range must not exceed ${MAX_REPORT_DAYS} days`,
    );
  }
  const toExclusive = new Date(
    to.date.getFullYear(),
    to.date.getMonth(),
    to.date.getDate() + 1,
  );
  const selectedIds = query.employeeId ? [query.employeeId] : query.employeeIds;
  return { from, to, toExclusive, selectedIds };
}

/** Booking day in the deployment's configured local timezone. */
function localDate(value: Date): string {
  const pad = (part: number) => part.toString().padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly installation: InstallationService,
  ) {}

  async solo(
    actorId: string,
    query: SoloReportQueryDto,
  ): Promise<SoloReportDto> {
    await this.installation.requireOwner(actorId);
    const from = parseLocalDay(query.from);
    const to = parseLocalDay(query.to);
    const days = to.dayNumber - from.dayNumber + 1;
    if (days < 1 || days > MAX_REPORT_DAYS)
      throw new BadRequestException(
        `The report range must be between 1 and ${MAX_REPORT_DAYS} days`,
      );
    if (
      query.unassigned === 'true' &&
      (query.customerId || query.projectId || query.serviceOrderId)
    )
      throw new BadRequestException(
        'Unassigned time cannot be filtered by customer, project, or service order',
      );
    const end = new Date(
      to.date.getFullYear(),
      to.date.getMonth(),
      to.date.getDate() + 1,
    );
    const filter: Prisma.TimeEntryWhereInput = {
      employeeId: actorId,
      voidedAt: null,
      status: { not: 'Rejected' },
      project: query.customerId ? { customerId: query.customerId } : undefined,
      projectId:
        query.unassigned === 'true'
          ? null
          : (query.projectId ??
            (query.unassigned === 'false' ? { not: null } : undefined)),
      serviceOrderId: query.serviceOrderId,
      billable:
        query.billable === undefined ? undefined : query.billable === 'true',
    };
    // Repeatable read makes the statement and its allocation basis one snapshot.
    return this.prisma.$transaction(
      async (tx) => {
        await this.installation.requireOwner(actorId, tx);
        const entries = await tx.timeEntry.findMany({
          where: {
            ...filter,
            clockIn: { lt: end },
            clockOut: { gt: from.date },
          },
          orderBy: [{ clockIn: 'asc' }, { id: 'asc' }],
          include: {
            project: {
              select: {
                id: true,
                code: true,
                name: true,
                customerId: true,
                customer: { select: { name: true } },
              },
            },
            serviceOrder: { select: { orderNo: true, title: true } },
          },
        });
        const groupIds = [
          ...new Set(
            entries.flatMap((entry) =>
              entry.captureGroupId ? [entry.captureGroupId] : [],
            ),
          ),
        ];
        const siblings = groupIds.length
          ? await tx.timeEntry.findMany({
              where: {
                employeeId: actorId,
                captureGroupId: { in: groupIds },
                voidedAt: null,
                status: { not: 'Rejected' },
                clockOut: { not: null },
              },
            })
          : [];
        const summaries = calculateCaptureSummaries([
          ...new Map(
            [...entries, ...siblings].map((entry) => [entry.id, entry]),
          ).values(),
        ]);
        const rows: SoloReportRowDto[] = [];
        for (const entry of entries) {
          const summary = summaries.get(entry.id);
          if (!entry.clockOut || !summary) continue;
          const duration = entry.clockOut.getTime() - entry.clockIn.getTime();
          if (duration <= 0) continue;
          const clippedEnd = Math.min(entry.clockOut.getTime(), end.getTime());
          let cursor = new Date(
            Math.max(entry.clockIn.getTime(), from.date.getTime()),
          );
          while (cursor.getTime() < clippedEnd) {
            const midnight = new Date(
              cursor.getFullYear(),
              cursor.getMonth(),
              cursor.getDate() + 1,
            );
            const rowEnd = Math.min(clippedEnd, midnight.getTime());
            const ratio = (rowEnd - cursor.getTime()) / duration;
            const grossMinutes = summary.grossMinutes * ratio;
            const breakMinutes = summary.breakMinutes * ratio;
            const netMinutes = grossMinutes - breakMinutes;
            rows.push({
              id: entry.id,
              date: localDate(cursor),
              clockIn: cursor.toISOString(),
              clockOut: new Date(rowEnd).toISOString(),
              customerId: entry.project?.customerId ?? null,
              customerName: entry.project?.customer?.name ?? null,
              projectId: entry.projectId,
              projectCode: entry.project?.code ?? null,
              projectName: entry.project?.name ?? null,
              serviceOrderId: entry.serviceOrderId,
              orderNo: entry.serviceOrder?.orderNo ?? null,
              orderTitle: entry.serviceOrder?.title ?? null,
              activity: entry.activity,
              billable: entry.billable,
              grossMinutes,
              breakMinutes,
              netMinutes,
              billableNetMinutes: entry.billable ? netMinutes : 0,
            });
            cursor = new Date(rowEnd);
          }
        }
        const openTimerCount = await tx.timeEntry.count({
          where: { ...filter, clockIn: { lt: end }, clockOut: null },
        });
        return {
          from: query.from,
          to: query.to,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          timeDefinition: 'net_working_time' as const,
          rows,
          totals: rows.reduce(
            (totals, row) => ({
              grossMinutes: totals.grossMinutes + row.grossMinutes,
              breakMinutes: totals.breakMinutes + row.breakMinutes,
              netMinutes: totals.netMinutes + row.netMinutes,
              billableNetMinutes:
                totals.billableNetMinutes + row.billableNetMinutes,
            }),
            {
              grossMinutes: 0,
              breakMinutes: 0,
              netMinutes: 0,
              billableNetMinutes: 0,
            },
          ),
          openTimerCount,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async soloCsv(actorId: string, query: SoloReportQueryDto): Promise<string> {
    const report = await this.solo(actorId, query);
    const rows: Array<Array<string | number | boolean | null>> = [
      ['working_time_zone', report.timeZone],
      [
        'time_definition',
        'gross interval minutes - allocated break minutes = net working minutes; billable uses net minutes',
      ],
      ['period_from', report.from, 'period_to', report.to],
      [
        'date',
        'customer',
        'project_code',
        'project',
        'service_order',
        'service_order_title',
        'activity',
        'billable',
        'gross_minutes',
        'break_minutes',
        'net_minutes',
        'billable_net_minutes',
      ],
      ...report.rows.map((row) => [
        row.date,
        row.customerName,
        row.projectCode,
        row.projectName,
        row.orderNo,
        row.orderTitle,
        row.activity,
        row.billable,
        row.grossMinutes,
        row.breakMinutes,
        row.netMinutes,
        row.billableNetMinutes,
      ]),
    ];
    return (
      '\uFEFF' +
      rows.map((row) => row.map(csvCell).join(';')).join('\r\n') +
      '\r\n'
    );
  }

  async workingTimeEmployees(
    actorId: string,
  ): Promise<WorkingTimeReportEmployeeDto[]> {
    return this.prisma.$transaction(
      async (tx) =>
        (await this.scopedEmployees(actorId, undefined, tx)).employees,
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async workingTimes(
    actorId: string,
    query: WorkingTimeReportQueryDto,
  ): Promise<WorkingTimeReportDto> {
    return this.prisma.$transaction(
      (tx) => this.buildWorkingTimes(actorId, query, tx),
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
  }

  /** Re-read the active server-side actor inside the report snapshot. */
  private async authorizeWorkingTimeReport(
    actorId: string,
    tx: Prisma.TransactionClient,
    hrOnly = false,
  ) {
    const settings = await tx.installationSettings.findUnique({
      where: { id: 1 },
    });
    if (settings?.mode === 'Solo')
      throw new ForbiddenException('Team reports are disabled in Solo mode');
    const actor = await tx.employee.findUnique({
      where: { id: actorId },
      select: { id: true, role: true, isActive: true },
    });
    if (
      !actor?.isActive ||
      !['HRAdmin', 'Manager'].includes(actor.role) ||
      (hrOnly && actor.role !== 'HRAdmin')
    ) {
      throw new ForbiddenException(
        'Working-time reports require an active authorized actor',
      );
    }
    return actor;
  }

  private async scopedEmployees(
    actorId: string,
    selectedIds: string[] | undefined,
    tx: Prisma.TransactionClient,
  ) {
    const actor = await this.authorizeWorkingTimeReport(actorId, tx);
    const scope: Prisma.EmployeeWhereInput =
      actor.role === 'HRAdmin'
        ? {}
        : { OR: [{ id: actor.id }, { managerId: actor.id }] };
    const employees = await tx.employee.findMany({
      where: { ...scope, ...(selectedIds ? { id: { in: selectedIds } } : {}) },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
    });
    // Validate IDs independently of time entries: even an empty foreign report
    // is forbidden, and mixtures never silently drop inaccessible employees.
    if (selectedIds && employees.length !== selectedIds.length) {
      if (actor.role === 'Manager')
        throw new ForbiddenException(
          'Employee selection is outside your report scope',
        );
      throw new BadRequestException('One or more employees do not exist');
    }
    return { employees, actor };
  }

  async workingTimesPdf(
    actorId: string,
    query: WorkingTimePdfQueryDto,
  ): Promise<Buffer> {
    const input = await this.prisma.$transaction(
      async (tx) => {
        await this.authorizeWorkingTimeReport(actorId, tx, true);
        const { from, toExclusive, selectedIds } = workingTimeRange(query);
        // PDF records include complete bookings selected by their local start
        // day. The on-screen period comparison instead counts overlapping time.
        const status = { not: 'Rejected' } as const;
        const periodEntries: Prisma.TimeEntryWhereInput = {
          clockIn: { gte: from.date, lt: toExclusive },
          voidedAt: null,
          status,
        };
        const employees = await tx.employee.findMany({
          where: selectedIds
            ? { id: { in: selectedIds } }
            : { timeEntries: { some: periodEntries } },
          select: {
            id: true,
            personalNo: true,
            firstName: true,
            lastName: true,
            _count: {
              select: {
                timeEntries: {
                  where: { ...periodEntries, clockOut: null },
                },
              },
            },
          },
          orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
        });
        if (selectedIds && employees.length !== selectedIds.length) {
          throw new BadRequestException('One or more employees do not exist');
        }
        const entries = await tx.timeEntry.findMany({
          where: {
            ...periodEntries,
            employeeId: { in: employees.map((employee) => employee.id) },
            clockOut: { not: null },
          },
          orderBy: [{ clockIn: 'asc' }, { employeeId: 'asc' }, { id: 'asc' }],
          include: {
            employee: { select: { firstName: true, lastName: true } },
          },
        });
        const summaries = await this.workingTimeCaptureSummaries(
          entries,
          status,
          tx,
        );
        const rows = entries.flatMap((entry) => {
          const summary = summaries.get(entry.id);
          if (!entry.clockOut || !summary) return [];
          const grossMinutes = entry.terminalCapture
            ? summary.grossMinutes
            : (entry.clockOut.getTime() - entry.clockIn.getTime()) / 60_000;
          const evidence = terminalBreakEvidence(entry);
          return [
            {
              id: entry.id,
              employeeId: entry.employeeId,
              employeeName: `${entry.employee.firstName} ${entry.employee.lastName}`,
              date: localDate(entry.clockIn),
              clockIn: entry.clockIn.toISOString(),
              clockOut: entry.clockOut.toISOString(),
              status: entry.status,
              grossMinutes,
              breakMinutes: summary.breakMinutes,
              netMinutes: grossMinutes - summary.breakMinutes,
              ...(evidence ? { terminalBreakEvidence: evidence } : {}),
            },
          ];
        });
        return {
          from: query.from,
          to: query.to,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          generatedAt: new Date(),
          branding: await tx.installationBranding.findUnique({
            where: { id: 1 },
            select: { name: true, icon192: true, accent: true },
          }),
          locale: query.locale ?? 'de',
          employees: employees.map(({ _count, ...employee }) => ({
            ...employee,
            openEntryCount: _count.timeEntries,
            rows: rows.filter((row) => row.employeeId === employee.id),
          })),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return renderWorkingTimePdf(input);
  }

  private async buildWorkingTimes(
    actorId: string,
    query: WorkingTimeReportQueryDto,
    tx: Prisma.TransactionClient,
  ): Promise<WorkingTimeReportDto> {
    const { from, to, toExclusive, selectedIds } = workingTimeRange(query);
    const includeLocations = query.includeLocations === 'true';
    const { employees, actor } = await this.scopedEmployees(
      actorId,
      selectedIds,
      tx,
    );
    const employeeIds = employees.map((employee) => employee.id);
    const tracking = await trackingStart(tx, employees, query.from);
    const hrDirect = await directTimeApproval(tx);
    const effective = comparisonStart(query.from, query.to, tracking?.date);
    const status: Prisma.TimeEntryWhereInput['status'] = {
      in: ['Pending', 'Approved'],
    };
    // Query by interval overlap, not booking start date. Open timers never
    // contribute provisional minutes to this closed-entry period comparison.
    const [entries, contracts, requests, absences, openCounts] =
      await Promise.all([
        tx.timeEntry.findMany({
          where: {
            employeeId: { in: employeeIds },
            clockIn: { lt: toExclusive },
            clockOut: { gt: from.date },
            status,
            voidedAt: null,
          },
          orderBy: [{ clockIn: 'asc' }, { employeeId: 'asc' }, { id: 'asc' }],
          include: {
            employee: {
              select: {
                firstName: true,
                lastName: true,
                isActive: true,
                manager: { select: { id: true, isActive: true, role: true } },
              },
            },
            correctionRequests: {
              where: { status: 'Submitted' },
              select: { type: true, expectedTargetRevision: true },
            },
          },
        }),
        tx.employeeContractPeriod.findMany({
          where: {
            employeeId: { in: employeeIds },
            effectiveFrom: { lte: new Date(`${query.to}T00:00:00.000Z`) },
            OR: [
              { effectiveTo: null },
              { effectiveTo: { gte: new Date(`${query.from}T00:00:00.000Z`) } },
            ],
          },
          orderBy: [
            { effectiveFrom: 'desc' },
            { revision: 'desc' },
            { createdAt: 'desc' },
            { id: 'desc' },
          ],
        }),
        tx.request.findMany({
          where: {
            employeeId: { in: employeeIds },
            type: { in: ['Vacation', 'SpecialLeave'] },
            workflowState: 'Approved',
            cancelledAt: null,
            from: {
              lt: new Date(
                Date.UTC(
                  to.date.getFullYear(),
                  to.date.getMonth(),
                  to.date.getDate() + 1,
                ),
              ),
            },
            to: { gte: new Date(`${query.from}T00:00:00.000Z`) },
          },
          select: {
            employeeId: true,
            type: true,
            from: true,
            to: true,
            halfDayStart: true,
            halfDayEnd: true,
          },
        }),
        tx.absence.findMany({
          where: {
            employeeId: { in: employeeIds },
            kind: { in: ['Sickness', 'Training'] },
            from: { lte: new Date(`${query.to}T00:00:00.000Z`) },
            to: { gte: new Date(`${query.from}T00:00:00.000Z`) },
          },
          select: { employeeId: true, kind: true, from: true, to: true },
        }),
        tx.timeEntry.groupBy({
          by: ['employeeId'],
          where: {
            employeeId: { in: employeeIds },
            clockIn: { lt: toExclusive },
            clockOut: null,
            status: { not: 'Rejected' },
            voidedAt: null,
          },
          _count: { _all: true },
        }),
      ]);

    const [summaries, scheduledSummaries] = await Promise.all([
      this.workingTimeCaptureSummaries(entries, status, tx),
      loadScheduledWorkdaySummaries(tx, entries),
    ]);
    const rows: WorkingTimeReportRowDto[] = [];
    const now = Date.now();
    for (const entry of entries) {
      const summary = summaries.get(entry.id);
      if (!entry.clockOut || !summary) continue;
      const duration = entry.clockOut.getTime() - entry.clockIn.getTime();
      if (duration <= 0) continue;
      // The report already limits managers to themselves and direct reports.
      // A prompt is for someone else, and its reply needs an active supervisor.
      const { manager } = entry.employee;
      const voidTarget =
        actor.role === 'HRAdmin' &&
        entry.employeeId !== actorId &&
        (entry.approvalMode === null || entry.approvalMode === 'Team') &&
        entry.status === 'Approved' &&
        !entry.correctionRequests.length
          ? {
              revision: entry.revision,
              clockIn: entry.clockIn.toISOString(),
              clockOut: entry.clockOut.toISOString(),
            }
          : undefined;
      let correctionTarget: WorkingTimeCorrectionTargetDto | undefined;
      if (
        entry.employeeId !== actorId &&
        entry.employee.isActive &&
        entry.approvalMode !== 'Solo' &&
        entry.clockOut.getTime() <= now &&
        (hrDirect ||
          (manager?.isActive &&
            manager.id !== entry.employeeId &&
            isSupervisorRole(manager.role)))
      ) {
        const pending = entry.correctionRequests.filter(
          (request) => request.expectedTargetRevision === entry.revision,
        );
        correctionTarget = {
          revision: entry.revision,
          clockIn: entry.clockIn.toISOString(),
          clockOut: entry.clockOut.toISOString(),
          state: pending.some((request) => request.type === 'TimeAdjustment')
            ? 'AdjustmentPending'
            : pending.length
              ? 'PendingEmployee'
              : 'Available',
        };
      }
      const terminalCapture = toTerminalCaptureDto(entry);
      const scheduledSummary = scheduledSummaries.get(entry.id);
      const clippedEnd = Math.min(
        entry.clockOut.getTime(),
        toExclusive.getTime(),
      );
      let cursor = new Date(
        Math.max(entry.clockIn.getTime(), from.date.getTime()),
      );
      while (cursor.getTime() < clippedEnd) {
        const midnight = new Date(
          cursor.getFullYear(),
          cursor.getMonth(),
          cursor.getDate() + 1,
        );
        const rowEnd = Math.min(clippedEnd, midnight.getTime());
        const ratio = (rowEnd - cursor.getTime()) / duration;
        // Keep exact timestamp minutes, including historical ungrouped entries,
        // while taking captured break deductions from the complete group.
        const terminalSummary = terminalSummaryForRange(
          entry,
          summary,
          +cursor,
          rowEnd,
        );
        const grossMinutes =
          terminalSummary?.grossMinutes ?? (rowEnd - cursor.getTime()) / 60_000;
        const breakMinutes =
          scheduledSummary?.breakMinutes ??
          terminalSummary?.breakMinutes ??
          summary.breakMinutes * ratio;
        rows.push({
          id: entry.id,
          employeeId: entry.employeeId,
          employeeName: `${entry.employee.firstName} ${entry.employee.lastName}`,
          date: localDate(cursor),
          clockIn: cursor.toISOString(),
          clockOut: new Date(rowEnd).toISOString(),
          status: entry.status,
          ...(correctionTarget ? { correctionTarget } : {}),
          ...(voidTarget ? { voidTarget } : {}),
          ...(terminalCapture
            ? {
                terminalCapture,
                terminalRevision: entry.revision,
              }
            : {}),
          ...(includeLocations
            ? {
                // Synthetic midnight/period edges are not physical clock
                // events and must not inherit an unrelated GPS observation.
                clockInLocation:
                  cursor.getTime() === entry.clockIn.getTime()
                    ? reportLocation(
                        entry.terminalLocationLabel,
                        entry.latitude,
                        entry.longitude,
                        entry.accuracyMeters,
                      )
                    : null,
                clockOutLocation:
                  rowEnd === entry.clockOut.getTime()
                    ? reportLocation(
                        entry.clockOutTerminalLocationLabel,
                        entry.clockOutLatitude,
                        entry.clockOutLongitude,
                        entry.clockOutAccuracyMeters,
                      )
                    : null,
              }
            : {}),
          grossMinutes,
          ...(scheduledSummary
            ? {
                creditedGrossMinutes: scheduledSummary.creditedGrossMinutes,
                afterRegularEndMinutes: scheduledSummary.afterRegularEndMinutes,
              }
            : {}),
          breakMinutes,
          netMinutes:
            scheduledSummary?.netMinutes ?? grossMinutes - breakMinutes,
        });
        cursor = new Date(rowEnd);
      }
    }
    // Splitting a long entry must not move its later days ahead of another
    // employee's earlier booking rows.
    rows.sort(
      (left, right) =>
        left.clockIn.localeCompare(right.clockIn) ||
        left.employeeId.localeCompare(right.employeeId) ||
        left.id.localeCompare(right.id),
    );
    const actualByEmployee = new Map<
      string,
      { total: number; byDate: Map<string, number> }
    >();
    for (const row of rows) {
      // Rows are already split at local midnight. Keep original booking
      // detail/export available; clip only the contractual comparison.
      if (!effective || row.date < effective) continue;
      let actual = actualByEmployee.get(row.employeeId);
      if (!actual) {
        actual = { total: 0, byDate: new Map() };
        actualByEmployee.set(row.employeeId, actual);
      }
      actual.total += row.netMinutes;
      actual.byDate.set(
        row.date,
        (actual.byDate.get(row.date) ?? 0) + row.netMinutes,
      );
    }
    const openByEmployee = new Map(
      openCounts.map((row) => [row.employeeId, row._count._all]),
    );
    const excused = [
      ...requests.flatMap(({ type, ...range }) =>
        type === 'Vacation' || type === 'SpecialLeave'
          ? [{ ...range, source: 'Request' as const, classification: type }]
          : [],
      ),
      ...absences.flatMap(({ kind, ...range }) =>
        kind === 'Sickness' || kind === 'Training'
          ? [{ ...range, source: 'Absence' as const, classification: kind }]
          : [],
      ),
    ];
    const shifts = effective
      ? await shiftCalendar(
          tx,
          employeeIds,
          new Date(effective),
          new Date(query.to),
        )
      : new Map();
    const comparisons = !effective
      ? []
      : employees.map((employee) => {
          const actual = actualByEmployee.get(employee.id);
          return compareWorkingTime({
            employeeId: employee.id,
            employeeName: `${employee.firstName} ${employee.lastName}`,
            from: effective,
            to: query.to,
            shifts: shifts.get(employee.id),
            snapshots: contracts.filter(
              (period) => period.employeeId === employee.id,
            ),
            excused: excused.filter(
              (range) => range.employeeId === employee.id,
            ),
            actualMinutes: actual?.total ?? 0,
            actualMinutesByDate: actual?.byDate ?? new Map(),
            openEntryCount: openByEmployee.get(employee.id) ?? 0,
          });
        });

    return {
      from: query.from,
      to: query.to,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      timeDefinition: 'net_working_time',
      ...(tracking
        ? { trackingStart: tracking, comparisonFrom: effective }
        : {}),
      excessThresholdMinutes: EXCESS_THRESHOLD_MINUTES,
      comparisons,
      rows,
      totals: rows.reduce(
        (totals, row) => ({
          grossMinutes: totals.grossMinutes + row.grossMinutes,
          breakMinutes: totals.breakMinutes + row.breakMinutes,
          netMinutes: totals.netMinutes + row.netMinutes,
        }),
        { grossMinutes: 0, breakMinutes: 0, netMinutes: 0 },
      ),
    };
  }

  private async workingTimeCaptureSummaries(
    entries: TimeEntry[],
    status: Prisma.TimeEntryWhereInput['status'],
    tx: Prisma.TransactionClient,
  ) {
    const terminalGroups = entries.flatMap((entry) =>
      (entry.terminalCapture || entry.source === 'Terminal') &&
      entry.captureGroupId
        ? [entry.captureGroupId]
        : [],
    );
    const groupIds = [
      ...new Set(
        entries.flatMap((entry) =>
          entry.captureGroupId ? [entry.captureGroupId] : [],
        ),
      ),
    ];
    const siblings = groupIds.length
      ? await tx.timeEntry.findMany({
          where: {
            captureGroupId: { in: groupIds },
            employeeId: {
              in: [...new Set(entries.map((entry) => entry.employeeId))],
            },
            voidedAt: null,
            ...(terminalGroups.length
              ? {
                  OR: [
                    {
                      captureGroupId: { in: terminalGroups },
                      status: { not: 'Rejected' },
                    },
                    { captureGroupId: { notIn: terminalGroups }, status },
                  ],
                }
              : { status }),
            clockOut: { not: null },
          },
        })
      : [];
    return calculateCaptureSummaries([
      ...new Map(
        [...entries, ...siblings].map((entry) => [entry.id, entry]),
      ).values(),
    ]);
  }
}

/** Quote every cell and neutralize spreadsheet formulas, including whitespace prefixes. */
function csvCell(value: string | number | boolean | null): string {
  let text = value === null ? '' : String(value);
  if (typeof value === 'string' && /^[\s]*[=+\-@\t\r\n]/.test(text))
    text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}
