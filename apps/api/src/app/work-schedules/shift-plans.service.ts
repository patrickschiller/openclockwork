import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { JwtUser } from '../auth/jwt.strategy';
import {
  dateOnly,
  localDate,
  jsonValue,
} from '../installation/installation.service';
import { PrismaService } from '../prisma/prisma.service';
import { parseScheduledWorkday } from './scheduled-workday-policy';
import { addDays, isoDay } from './shift-calendar';
import { invalidShiftRows, parseShifts, type ShiftError } from './shift-csv';
import type {
  ConfirmShiftPlanDto,
  SaveShiftPlanDto,
  ShiftPlanDto,
  ShiftRowDto,
} from './shift-plans.dto';

function monday(value: string) {
  const day = dateOnly(value);
  if (
    day.getUTCDay() !== 1 ||
    day.getUTCFullYear() < 1 ||
    day.getUTCFullYear() > 9998
  )
    throw new BadRequestException('Select a Monday');
  return day;
}

function readRows(rows: Prisma.JsonValue): ShiftRowDto[] {
  return rows as unknown as ShiftRowDto[];
}

@Injectable()
export class ShiftPlansService {
  constructor(private readonly prisma: PrismaService) {}

  async get(
    week: string,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<ShiftPlanDto> {
    const plan = await db.shiftPlan.findUnique({
      where: { weekStart: monday(week) },
      include: {
        events: {
          orderBy: { revision: 'desc' },
          select: {
            revision: true,
            action: true,
            occurredAt: true,
            effectiveOn: true,
            actor: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });
    return {
      weekStart: week,
      today: localDate(),
      name: plan?.name ?? '',
      revision: plan?.revision ?? 0,
      status: (plan?.status ?? 'Empty') as ShiftPlanDto['status'],
      assignments: plan ? readRows(plan.rows) : [],
      events:
        plan?.events.map((event) => ({
          revision: event.revision,
          action: event.action,
          actor: event.actor.firstName + ' ' + event.actor.lastName,
          occurredAt: event.occurredAt.toISOString(),
          effectiveOn: event.effectiveOn ? isoDay(event.effectiveOn) : null,
        })) ?? [],
    };
  }

  private async validate(
    tx: Prisma.TransactionClient,
    week: string,
    rows?: ShiftRowDto[],
    csv?: string,
  ) {
    if ((rows === undefined) === (csv === undefined))
      throw new BadRequestException('Supply assignments or a CSV file');
    const imported = csv !== undefined ? parseShifts(csv, week) : null;
    const errors: ShiftError[] = imported?.errors ?? [];
    const employees = await tx.employee.findMany({
      where: {
        isActive: true,
        ...(imported
          ? { personalNo: { in: imported.rows.map((r) => r.personalNo) } }
          : { id: { in: rows?.map((r) => r.employeeId) } }),
      },
      select: {
        id: true,
        personalNo: true,
        holidayCalendar: true,
        holidayDates: true,
      },
    });
    const schedules = await tx.workSchedule.findMany({
      where: imported
        ? { name: { in: imported.rows.map((r) => r.name) } }
        : { id: { in: rows?.map((r) => r.workScheduleId) } },
      include: { coreTimes: { orderBy: { start: 'asc' } } },
    });
    const people = new Map(
      employees.map((e) => [imported ? e.personalNo : e.id, e]),
    );
    const plans = new Map(schedules.map((s) => [imported ? s.name : s.id, s]));
    const selected = imported
      ? imported.rows.map((r) => ({
          line: r.line,
          person: r.personalNo,
          schedule: r.name,
        }))
      : (rows ?? []).map((r, index) => ({
          line: index + 1,
          person: r.employeeId,
          schedule: r.workScheduleId,
        }));
    const seen = new Set<string>();
    const result = selected.flatMap(({ line, person, schedule }) => {
      const employee = people.get(person);
      const source = plans.get(schedule);
      if (!employee) errors.push({ line, code: 'employee' });
      if (!source) errors.push({ line, code: 'schedule' });
      if (seen.has(person)) errors.push({ line, code: 'duplicate' });
      seen.add(person);
      if (!employee || !source) return [];
      const scheduled = parseScheduledWorkday(source.scheduledWorkday);
      return [
        {
          employeeId: employee.id,
          workScheduleId: source.id,
          snapshot: jsonValue({
            id: source.id,
            name: source.name,
            frameStart: source.frameStart,
            frameEnd: source.frameEnd,
            workingDays: source.workingDays,
            coreTimes: source.coreTimes,
            breakRules: source.breakRules,
            terminalRules: source.terminalRules,
            dayPolicy: scheduled
              ? {
                  ...scheduled,
                  workingDays: source.workingDays,
                  holidayCalendar: employee.holidayCalendar,
                  holidayDates: employee.holidayDates,
                }
              : null,
          }),
        },
      ];
    });
    if (errors.length) invalidShiftRows(errors.sort((a, b) => a.line - b.line));
    if (!result.length) invalidShiftRows([{ line: 1, code: 'empty' }]);
    return result;
  }

  async write(
    week: string,
    actor: JwtUser,
    command:
      | { kind: 'save'; data: SaveShiftPlanDto }
      | { kind: 'activate' | 'revoke'; data: ConfirmShiftPlanDto },
  ) {
    const weekStart = monday(week);
    const end = addDays(weekStart, 6);
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
        const user = await tx.employee.findUnique({ where: { id: actor.id } });
        const settings = await tx.installationSettings.findUnique({
          where: { id: 1 },
        });
        if (
          settings?.mode === 'Solo' ||
          !user?.isActive ||
          user.role !== 'HRAdmin' ||
          user.authVersion !== (actor.authVersion ?? 0)
        )
          throw new ForbiddenException('Team HR access required');
        const now = dateOnly(localDate());
        const plan = await tx.shiftPlan.findUnique({ where: { weekStart } });
        if ((plan?.revision ?? 0) !== command.data.revision)
          throw new ConflictException('Shift plan changed; reload');
        const save = command.kind === 'save' ? command.data : null;
        const active = plan?.status === 'Active';
        const revoking = command.kind === 'revoke';
        if (save && plan && save.replace !== true)
          throw new ConflictException('Confirm replacement');
        if (!save && (!plan || (revoking ? !active : plan.status !== 'Draft')))
          throw new ConflictException('Invalid shift plan transition');
        const name = (save?.name ?? plan?.name ?? '').trim();
        if (!name) throw new BadRequestException('Missing plan name');
        // A replacement or revocation cannot change the active local day, even
        // if the same week has been revoked and re-planned multiple times.
        const published =
          active ||
          !!(
            plan &&
            (await tx.shiftPlanEvent.count({
              where: { planId: plan.id, effectiveOn: { not: null } },
            }))
          );
        const earliest = published ? addDays(now, 1) : now;
        const from = weekStart > earliest ? weekStart : earliest;
        if (from > end)
          throw new ConflictException('No remaining days in the selected week');
        const applies = active || command.kind === 'activate';
        const effectiveOn = applies ? from : null;
        const previous = plan ? readRows(plan.rows) : [];
        const validated = revoking
          ? []
          : await this.validate(
              tx,
              week,
              save ? save.assignments : previous,
              save?.csv,
            );
        const assignments = revoking
          ? previous
          : validated.map(({ employeeId, workScheduleId }) => ({
              employeeId,
              workScheduleId,
            }));
        const status = revoking ? 'Revoked' : applies ? 'Active' : 'Draft';
        const revision = (plan?.revision ?? 0) + 1;
        const data = { name, revision, status, rows: jsonValue(assignments) };
        const next = await tx.shiftPlan.upsert({
          where: { weekStart },
          create: { ...data, weekStart },
          update: data,
        });
        if (effectiveOn) {
          // Keep elapsed history. Only never-effective future intervals are
          // replaced. The event stores the submitted plan for each revision.
          await tx.shiftPlanAssignment.deleteMany({
            where: { planId: next.id, validFrom: { gte: from } },
          });
          await tx.shiftPlanAssignment.updateMany({
            where: {
              planId: next.id,
              validFrom: { lt: from },
              validUntil: { gte: from },
            },
            data: { validUntil: addDays(from, -1) },
          });
          if (!revoking)
            await tx.shiftPlanAssignment.createMany({
              data: validated.map((row) => ({
                ...row,
                planId: next.id,
                validFrom: from,
                validUntil: end,
              })),
            });
        }
        const action = revoking
          ? 'revoked'
          : command.kind === 'activate'
            ? 'activated'
            : save?.csv !== undefined
              ? plan
                ? 'importReplaced'
                : 'imported'
              : plan
                ? 'replaced'
                : 'created';
        await tx.shiftPlanEvent.create({
          data: {
            actorId: actor.id,
            planId: next.id,
            action,
            revision,
            effectiveOn,
            details: jsonValue({ name, assignments, status }),
          },
        });
        return this.get(week, tx);
      },
      { timeout: 15000 },
    );
  }
}
