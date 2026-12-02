import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  type TimeModel,
  type WorkSchedule,
  type WorkScheduleCoreTime,
} from '@prisma/client';
import {
  DEFAULT_FRAME,
  WEEKDAYS_MON_TO_FRI,
  holidayProviderForCalendar,
  parseBreakRules,
  parseTerminalRules,
  type BreakRule,
  type CoreTimeWindow,
  type FrameTimeRule,
  type HolidayProvider,
  type TerminalRules,
} from 'shared';
import { PrismaService } from '../prisma/prisma.service';
import {
  toScheduleResponse,
  type BulkAssignResult,
  type UpsertWorkScheduleDto,
  type WorkScheduleResponse,
} from './work-schedules.dto';

export interface ResolvedSchedule {
  scheduleId: string | null;
  scheduleName: string;
  frame: FrameTimeRule;
  coreWindows: CoreTimeWindow[];
  /** Working-day weekday bitmask resolved from the schedule (default Mo–Fr). */
  workingDays: number;
  /** Employee's explicit holiday calendar and custom dates. */
  holidayProvider: HolidayProvider;
  holidayCalendar: string;
  breakRules: BreakRule[];
  terminalRules: TerminalRules | null;
  terminalExactStart: boolean;
  terminalScheduledStart: string | null;
}

function parseHm(value: string): { hour: number; minute: number } {
  const [h, m] = value.split(':');
  return { hour: Number(h), minute: Number(m) };
}

export function toFrameRule(start: string, end: string): FrameTimeRule {
  const s = parseHm(start);
  const e = parseHm(end);
  return {
    startHour: s.hour,
    startMinute: s.minute,
    endHour: e.hour,
    endMinute: e.minute,
  };
}

export function toCoreWindow(row: WorkScheduleCoreTime): CoreTimeWindow {
  const s = parseHm(row.start);
  const e = parseHm(row.end);
  return {
    startHour: s.hour,
    startMinute: s.minute,
    endHour: e.hour,
    endMinute: e.minute,
    weekdays: row.weekdays,
    label: row.label ?? undefined,
  };
}

@Injectable()
export class WorkSchedulesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<WorkScheduleResponse[]> {
    const rows = await this.prisma.workSchedule.findMany({
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      include: {
        coreTimes: { orderBy: { start: 'asc' } },
        _count: { select: { employees: true } },
      },
    });
    return rows.map((r) => toScheduleResponse(r, r._count.employees));
  }

  async getById(id: string): Promise<WorkScheduleResponse> {
    const row = await this.findOrThrow(id);
    const count = await this.prisma.employee.count({
      where: { workScheduleId: id },
    });
    return toScheduleResponse(row, count);
  }

  async create(dto: UpsertWorkScheduleDto): Promise<WorkScheduleResponse> {
    assertValidScheduleTimes(dto);
    const terminalRules = terminalRuleInput(dto);
    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.workSchedule.updateMany({
          where: { isDefault: true },
          data: { isDefault: false },
        });
      }
      try {
        const created = await tx.workSchedule.create({
          data: {
            name: dto.name,
            description: dto.description ?? null,
            frameStart: dto.frameStart,
            frameEnd: dto.frameEnd,
            isDefault: !!dto.isDefault,
            workingDays: dto.workingDays ?? 31,
            breakRules:
              dto.breakRules === undefined
                ? undefined
                : parseBreakRules(dto.breakRules),
            terminalRules,
            coreTimes: {
              create: dto.coreTimes.map((c) => ({
                label: c.label ?? null,
                start: c.start,
                end: c.end,
                weekdays: c.weekdays,
              })),
            },
          },
          include: { coreTimes: { orderBy: { start: 'asc' } } },
        });
        return toScheduleResponse(created, 0);
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictException(
            `A schedule named "${dto.name}" already exists`,
          );
        }
        throw err;
      }
    });
  }

  async update(
    id: string,
    dto: UpsertWorkScheduleDto,
  ): Promise<WorkScheduleResponse> {
    await this.findOrThrow(id);
    assertValidScheduleTimes(dto);
    const terminalRules = terminalRuleInput(dto);
    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.workSchedule.updateMany({
          where: { isDefault: true, NOT: { id } },
          data: { isDefault: false },
        });
      }
      await tx.workScheduleCoreTime.deleteMany({ where: { scheduleId: id } });
      try {
        const updated = await tx.workSchedule.update({
          where: { id },
          data: {
            name: dto.name,
            description: dto.description ?? null,
            frameStart: dto.frameStart,
            frameEnd: dto.frameEnd,
            isDefault: !!dto.isDefault,
            workingDays: dto.workingDays ?? 31,
            breakRules:
              dto.breakRules === undefined
                ? undefined
                : parseBreakRules(dto.breakRules),
            terminalRules,
            coreTimes: {
              create: dto.coreTimes.map((c) => ({
                label: c.label ?? null,
                start: c.start,
                end: c.end,
                weekdays: c.weekdays,
              })),
            },
          },
          include: { coreTimes: { orderBy: { start: 'asc' } } },
        });
        const count = await tx.employee.count({
          where: { workScheduleId: id },
        });
        return toScheduleResponse(updated, count);
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new ConflictException(
            `A schedule named "${dto.name}" already exists`,
          );
        }
        throw err;
      }
    });
  }

  async remove(id: string): Promise<void> {
    await this.findOrThrow(id);
    await this.prisma.workSchedule.delete({ where: { id } });
  }

  async assignToEmployee(
    scheduleId: string,
    employeeId: string,
  ): Promise<void> {
    await this.findOrThrow(scheduleId);
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
    });
    if (!employee)
      throw new NotFoundException(`Employee ${employeeId} not found`);
    await this.prisma.employee.update({
      where: { id: employeeId },
      data: { workScheduleId: scheduleId },
    });
  }

  async unassignFromEmployee(employeeId: string): Promise<void> {
    const employee = await this.prisma.employee.findUnique({
      where: { id: employeeId },
    });
    if (!employee)
      throw new NotFoundException(`Employee ${employeeId} not found`);
    await this.prisma.employee.update({
      where: { id: employeeId },
      data: { workScheduleId: null },
    });
  }

  async bulkAssignByTimeModel(
    scheduleId: string,
    timeModel: TimeModel,
    overrideExisting: boolean,
  ): Promise<BulkAssignResult> {
    await this.findOrThrow(scheduleId);
    const where = overrideExisting
      ? { timeModel, isActive: true }
      : { timeModel, isActive: true, workScheduleId: null };
    const result = await this.prisma.employee.updateMany({
      where,
      data: { workScheduleId: scheduleId },
    });
    const totalForModel = await this.prisma.employee.count({
      where: { timeModel, isActive: true },
    });
    return {
      scheduleId,
      assigned: result.count,
      skipped: totalForModel - result.count,
    };
  }

  /**
   * Resolves the active schedule for the given employee:
   * 1. Employee.workScheduleId — if set
   * 2. The schedule with isDefault = true — fallback
   * 3. Built-in DEFAULT_FRAME with no core windows — final fallback
   */
  async resolveForEmployee(
    employeeId: string,
    db: Pick<Prisma.TransactionClient, 'employee' | 'workSchedule'> = this
      .prisma,
  ): Promise<ResolvedSchedule> {
    const employee = await db.employee.findUnique({
      where: { id: employeeId },
      include: {
        workSchedule: { include: { coreTimes: { orderBy: { start: 'asc' } } } },
      },
    });
    if (!employee)
      throw new NotFoundException(`Employee ${employeeId} not found`);
    const holidayCalendar = employee.holidayCalendar;
    const holidayProvider = holidayProviderForCalendar(
      holidayCalendar,
      employee.holidayDates,
    );

    const schedule = employee.workSchedule
      ? employee.workSchedule
      : await db.workSchedule.findFirst({
          where: { isDefault: true },
          include: { coreTimes: { orderBy: { start: 'asc' } } },
        });
    if (!schedule) {
      return {
        scheduleId: null,
        scheduleName: 'Built-in default',
        frame: DEFAULT_FRAME,
        coreWindows: [],
        workingDays: WEEKDAYS_MON_TO_FRI,
        holidayProvider,
        holidayCalendar,
        breakRules: [],
        terminalRules: null,
        terminalExactStart: employee.terminalExactStart,
        terminalScheduledStart: employee.terminalScheduledStart,
      };
    }
    return {
      scheduleId: schedule.id,
      scheduleName: schedule.name,
      frame: toFrameRule(schedule.frameStart, schedule.frameEnd),
      coreWindows: schedule.coreTimes.map(toCoreWindow),
      workingDays: schedule.workingDays,
      holidayProvider,
      holidayCalendar,
      breakRules: parseBreakRules(schedule.breakRules),
      terminalRules: parseTerminalRules(schedule.terminalRules),
      terminalExactStart: employee.terminalExactStart,
      terminalScheduledStart: employee.terminalScheduledStart,
    };
  }

  private async findOrThrow(id: string) {
    const row = await this.prisma.workSchedule.findUnique({
      where: { id },
      include: { coreTimes: { orderBy: { start: 'asc' } } },
    });
    if (!row) throw new NotFoundException(`WorkSchedule ${id} not found`);
    return row;
  }
}

function terminalRuleInput(dto: UpsertWorkScheduleDto) {
  if (dto.terminalRules === undefined) return undefined;
  try {
    return parseTerminalRules(dto.terminalRules) ?? Prisma.DbNull;
  } catch (err) {
    throw new BadRequestException((err as Error).message);
  }
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { code?: string }).code === 'P2002'
  );
}

function minutes(value: string): number {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

function assertValidScheduleTimes(dto: UpsertWorkScheduleDto): void {
  if (dto.breakRules !== undefined) {
    try {
      parseBreakRules(dto.breakRules);
    } catch {
      throw new BadRequestException(
        'Break rules require integer thresholds from 0 to 1440 and deductions no greater than their threshold',
      );
    }
  }
  if (minutes(dto.frameStart) >= minutes(dto.frameEnd)) {
    throw new BadRequestException('frameStart must be before frameEnd');
  }
  const invalidCore = dto.coreTimes.find(
    (c) => minutes(c.start) >= minutes(c.end),
  );
  if (invalidCore) {
    throw new BadRequestException('core time start must be before end');
  }
}

// Re-export for downstream services that need the Prisma row → domain conversions.
export type { WorkSchedule };
