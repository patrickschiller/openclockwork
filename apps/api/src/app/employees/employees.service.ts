import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { assertReadyForRole } from '../security/factors.service';
import { localDate } from '../installation/installation.service';
import type { Employee, Prisma } from '@prisma/client';
import { hashPassword, passwordAllowed } from '../security/passwords';
import { SecurityConfig } from '../security/security.module';
import type { JwtUser } from '../auth/jwt.strategy';
import { PrismaService } from '../prisma/prisma.service';
import { TerminalAuditService } from '../terminals/terminal-audit.service';
import { prepareScheduledWorkdayVersions } from '../work-schedules/scheduled-workday-policy';
import { isSupervisorRole } from './supervisor-role';
import {
  toEmployeeDto,
  type CreateEmployeeDto,
  type GrantEmployeeLoginDto,
  type EmployeeDetailDto,
  type EmployeeDirectoryDto,
  type EmployeeDto,
  type UpdateEmployeeDto,
} from './employees.dto';

@Injectable()
export class EmployeesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly terminalAudit: TerminalAuditService,
    private readonly security: SecurityConfig,
  ) {}

  private newPassword(value: string) {
    if (!passwordAllowed(value, this.security.policy.strongPasswords, 'hr'))
      throw new BadRequestException({
        code: 'PASSWORD_POLICY',
        message: 'Password length outside configured range',
      });
    return hashPassword(value);
  }

  async directory(): Promise<EmployeeDirectoryDto[]> {
    return this.prisma.employee.findMany({
      where: { isActive: true },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
  }

  async list(opts: { includeInactive?: boolean } = {}): Promise<EmployeeDto[]> {
    const employees = await this.prisma.employee.findMany({
      where: opts.includeInactive ? undefined : { isActive: true },
      include: { workSchedule: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    return employees.map(toEmployeeDto);
  }

  async listForActor(
    actor: JwtUser,
    opts: { includeInactive?: boolean } = {},
  ): Promise<EmployeeDto[]> {
    const employees = await this.prisma.employee.findMany({
      where: {
        AND: [
          this.readScope(actor),
          ...(opts.includeInactive ? [] : [{ isActive: true }]),
        ],
      },
      include: { workSchedule: true },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    return employees.map(toEmployeeDto);
  }

  readScope(actor: JwtUser): Prisma.EmployeeWhereInput {
    if (actor.role === 'HRAdmin') return {};
    if (actor.role === 'Manager') {
      return { OR: [{ id: actor.id }, { managerId: actor.id }] };
    }
    return { id: actor.id };
  }

  async assertCanRead(id: string, actor: JwtUser): Promise<void> {
    if (actor.role === 'HRAdmin' || id === actor.id) return;
    const visible =
      actor.role === 'Manager' &&
      (await this.prisma.employee.count({
        where: { id, managerId: actor.id },
      })) > 0;
    if (!visible) {
      throw new ForbiddenException(
        'Employees may only access their own or their team records',
      );
    }
  }

  async getById(id: string): Promise<Employee> {
    const employee = await this.prisma.employee.findUnique({ where: { id } });
    if (!employee) throw new NotFoundException(`Employee ${id} not found`);
    return employee;
  }

  /**
   * Detail fetch with a role-specific birthday projection. The full birthDate
   * is only returned for the current HRAdmin; other actors get null so the
   * field never leaks through lists, profiles or exports.
   */
  async getDtoById(id: string, actor: JwtUser): Promise<EmployeeDetailDto> {
    const employee = await this.prisma.employee.findUnique({
      where: { id },
      include: { workSchedule: true },
    });
    if (!employee) throw new NotFoundException(`Employee ${id} not found`);
    const dto: EmployeeDetailDto = {
      ...toEmployeeDto(employee),
      birthDate:
        actor.role === 'HRAdmin' && employee.birthDate
          ? employee.birthDate.toISOString().slice(0, 10)
          : null,
    };
    return dto;
  }

  async create(dto: CreateEmployeeDto): Promise<EmployeeDto> {
    if (dto.managerId) {
      await this.assertManagerEligible(dto.managerId);
    }
    assertValidBirthDate(dto.birthDate ?? null);
    if ((dto.email === undefined) !== (dto.password === undefined))
      throw new BadRequestException('Supply email and password together');
    if (!dto.email && dto.role !== 'Employee')
      throw new BadRequestException('Supervisors require a personal login');
    const passwordHash = dto.password
      ? await this.newPassword(dto.password)
      : null;
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
        const settings = await tx.installationSettings.findUnique({
          where: { id: 1 },
        });
        if (settings?.mode === 'Solo')
          throw new ForbiddenException(
            'Enable Team mode before creating another employee',
          );
        if (dto.role === 'HRAdmin') await assertReadyForRole(tx);
        const employee = await tx.employee.create({
          data: {
            personalNo: dto.personalNo,
            firstName: dto.firstName,
            lastName: dto.lastName,
            email: dto.email?.toLowerCase() ?? null,
            passwordHash,
            role: dto.role,
            timeModel: dto.timeModel,
            weeklyHours: dto.weeklyHours,
            annualLeaveDays: dto.annualLeaveDays,
            startDate: new Date(dto.startDate),
            birthDate: dto.birthDate
              ? new Date(`${dto.birthDate}T00:00:00.000Z`)
              : null,
            overtimeOpeningBalanceMinutes:
              dto.overtimeOpeningBalanceMinutes ?? 0,
            ...holidaySettings(dto),
            holidayDates: dto.holidayDates ?? [],
            allowWebTimeBooking: dto.allowWebTimeBooking,
            allowDailyBlockBooking: dto.allowDailyBlockBooking ?? false,
            terminalExactStart: dto.terminalExactStart ?? false,
            terminalScheduledStart: dto.terminalScheduledStart ?? null,
            isActive: true,
            managerId: dto.managerId ?? null,
            workScheduleId: dto.workScheduleId ?? null,
          },
          include: { workSchedule: true },
        });
        const saveVersions = await prepareScheduledWorkdayVersions(tx, {
          id: employee.id,
        });
        await saveVersions();
        return employee;
      });
      return toEmployeeDto(created);
    } catch (err) {
      throw mapPrismaConflict(err);
    }
  }

  async update(
    id: string,
    dto: UpdateEmployeeDto,
    actorId?: string,
  ): Promise<EmployeeDto> {
    const current = await this.getById(id);
    if (dto.managerId !== undefined && dto.managerId !== null) {
      if (dto.managerId === id)
        throw new BadRequestException(
          'An employee cannot be their own manager',
        );
      await this.assertManagerEligible(dto.managerId);
    }
    if (dto.isActive === false && current.role === 'HRAdmin') {
      const remaining = await this.prisma.employee.count({
        where: { role: 'HRAdmin', isActive: true, NOT: { id } },
      });
      if (remaining === 0) {
        throw new ForbiddenException(
          'Cannot deactivate the last active HRAdmin',
        );
      }
    }
    const data: Prisma.EmployeeUpdateInput = {};
    if (dto.personalNo !== undefined) data.personalNo = dto.personalNo;
    if (dto.firstName !== undefined) data.firstName = dto.firstName;
    if (dto.lastName !== undefined) data.lastName = dto.lastName;
    if (dto.email !== undefined) data.email = dto.email.toLowerCase();
    if (dto.role !== undefined) data.role = dto.role;
    if (dto.timeModel !== undefined) data.timeModel = dto.timeModel;
    if (dto.weeklyHours !== undefined) data.weeklyHours = dto.weeklyHours;
    if (dto.annualLeaveDays !== undefined)
      data.annualLeaveDays = dto.annualLeaveDays;
    if (dto.startDate !== undefined) data.startDate = new Date(dto.startDate);
    if (dto.birthDate !== undefined) {
      assertValidBirthDate(dto.birthDate);
      data.birthDate =
        dto.birthDate === null
          ? null
          : new Date(`${dto.birthDate}T00:00:00.000Z`);
    }
    if (dto.overtimeOpeningBalanceMinutes !== undefined) {
      data.overtimeOpeningBalanceMinutes = dto.overtimeOpeningBalanceMinutes;
    }
    if (dto.bundesland !== undefined || dto.holidayCalendar !== undefined) {
      Object.assign(data, holidaySettings(dto));
    }
    if (dto.holidayDates !== undefined) data.holidayDates = dto.holidayDates;
    if (dto.allowWebTimeBooking !== undefined) {
      data.allowWebTimeBooking = dto.allowWebTimeBooking;
    }
    if (dto.allowDailyBlockBooking !== undefined) {
      data.allowDailyBlockBooking = dto.allowDailyBlockBooking;
    }
    if (dto.terminalExactStart !== undefined) {
      data.terminalExactStart = dto.terminalExactStart;
    }
    if (dto.terminalScheduledStart !== undefined) {
      data.terminalScheduledStart = dto.terminalScheduledStart;
    }
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    if (dto.managerId !== undefined) {
      data.manager = dto.managerId
        ? { connect: { id: dto.managerId } }
        : { disconnect: true };
    }
    if (dto.workScheduleId !== undefined) {
      data.workSchedule = dto.workScheduleId
        ? { connect: { id: dto.workScheduleId } }
        : { disconnect: true };
    }
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
        const settings = await tx.installationSettings.findUnique({
          where: { id: 1 },
        });
        if (settings?.mode === 'Solo')
          throw new ForbiddenException(
            'Use personal settings or enable Team mode before changing employee records',
          );
        const lockedCurrent = await tx.employee.findUniqueOrThrow({
          where: { id },
        });
        if (
          lockedCurrent.email === null &&
          (dto.email !== undefined ||
            (dto.role !== undefined && dto.role !== 'Employee'))
        ) {
          throw new BadRequestException(
            'Grant a login before assigning an email or a supervisor role',
          );
        }
        if (
          lockedCurrent.role === 'HRAdmin' &&
          lockedCurrent.isActive &&
          (dto.isActive === false ||
            (dto.role !== undefined && dto.role !== 'HRAdmin'))
        ) {
          if (
            !(await tx.employee.count({
              where: { role: 'HRAdmin', isActive: true, id: { not: id } },
            }))
          )
            throw new ForbiddenException(
              'Cannot remove the last active administrator',
            );
        }
        if (
          (dto.role ?? lockedCurrent.role) === 'HRAdmin' &&
          (dto.isActive ?? lockedCurrent.isActive) &&
          (lockedCurrent.role !== 'HRAdmin' || !lockedCurrent.isActive)
        )
          await assertReadyForRole(tx, id);
        const affectsScheduledWorkday =
          dto.workScheduleId !== undefined ||
          dto.bundesland !== undefined ||
          dto.holidayCalendar !== undefined ||
          dto.holidayDates !== undefined;
        const saveVersions = affectsScheduledWorkday
          ? await prepareScheduledWorkdayVersions(tx, { id })
          : undefined;
        if (dto.isActive === false && lockedCurrent.isActive) {
          data.authVersion = { increment: 1 };
          await tx.authSession.updateMany({
            where: { employeeId: id, revokedAt: null },
            data: { revokedAt: new Date() },
          });
          await tx.factorTransaction.deleteMany({ where: { employeeId: id } });
        }
        const employee = await tx.employee.update({
          where: { id },
          data,
          include: { workSchedule: true },
        });
        await saveVersions?.();
        if (
          dto.isActive !== undefined &&
          dto.isActive !== lockedCurrent.isActive
        ) {
          // Credential versions ensure deactivation followed by reactivation cannot resurrect a grant.
          await tx.terminalCredential.updateMany({
            where: { employeeId: id },
            data: { version: { increment: 1 } },
          });
          await this.terminalAudit.append(
            tx,
            {
              event: dto.isActive
                ? 'EmployeeReactivated'
                : 'EmployeeDeactivated',
              result: 'SUCCESS',
              employeeId: id,
              actorId,
            },
            false,
          );
        }
        return employee;
      });
      return toEmployeeDto(updated);
    } catch (err) {
      throw mapPrismaConflict(err);
    }
  }

  async changeLogin(
    id: string,
    credentials: GrantEmployeeLoginDto | null,
    actor: JwtUser,
  ): Promise<EmployeeDto> {
    const passwordHash = credentials
      ? await this.newPassword(credentials.password)
      : null;
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`auth-employee:${id}`}, 0))`;
        const settings = await tx.installationSettings.findUnique({
          where: { id: 1 },
        });
        const hr = await tx.employee.findUnique({ where: { id: actor.id } });
        if (
          settings?.mode === 'Solo' ||
          !hr?.isActive ||
          hr.role !== 'HRAdmin' ||
          hr.authVersion !== (actor.authVersion ?? 0)
        )
          throw new ForbiddenException('Team HR access required');
        const employee = await tx.employee.findUnique({ where: { id } });
        if (!employee) throw new NotFoundException('Employee not found');
        if (employee.role !== 'Employee')
          throw new ForbiddenException('Supervisors require a personal login');
        if (Boolean(credentials) === Boolean(employee.email))
          throw new ConflictException('Login state has changed');
        const updated = await tx.employee.update({
          where: { id },
          include: { workSchedule: true },
          data: {
            email: credentials?.email.toLowerCase() ?? null,
            passwordHash,
            authVersion: { increment: 1 },
          },
        });
        await tx.authSession.updateMany({
          where: { employeeId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        return toEmployeeDto(updated);
      });
    } catch (error) {
      throw mapPrismaConflict(error);
    }
  }

  async setPassword(id: string, password: string): Promise<void> {
    await this.getById(id);
    const passwordHash = await this.newPassword(password);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'auth-employee:' + id}, 0))`;
      const changed = await tx.employee.updateMany({
        where: { id, email: { not: null } },
        data: { passwordHash, authVersion: { increment: 1 } },
      });
      if (!changed.count)
        throw new BadRequestException('Grant a personal login first');
      await tx.authSession.updateMany({
        where: { employeeId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.factorTransaction.deleteMany({ where: { employeeId: id } });
    });
  }

  async deactivate(id: string, actorId?: string): Promise<EmployeeDto> {
    return this.update(id, { isActive: false }, actorId);
  }

  async reactivate(id: string, actorId?: string): Promise<EmployeeDto> {
    return this.update(id, { isActive: true }, actorId);
  }

  private async assertManagerEligible(managerId: string): Promise<void> {
    const manager = await this.prisma.employee.findUnique({
      where: { id: managerId },
    });
    if (!manager)
      throw new BadRequestException(`Manager ${managerId} not found`);
    if (!manager.isActive)
      throw new BadRequestException('Manager must be an active employee');
    if (!isSupervisorRole(manager.role)) {
      throw new BadRequestException(
        'Manager must have role Manager or HRAdmin',
      );
    }
  }
}

/** Reject birthdays after the current local calendar day (or invalid dates). */
/**
 * Validate an optional birth date: strict YYYY-MM-DD, an actual calendar day
 * confirmed by a round trip through the same UTC conversion the database
 * stores, and no later than the installation-local today. Invalid or future
 * values are rejected so stored data stays untouched.
 */
function assertValidBirthDate(value: string | null): void {
  if (!value) return;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BadRequestException('Birth date must be a valid date');
  }
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new BadRequestException('Birth date must be a valid date');
  }
  if (value > localDate()) {
    throw new BadRequestException('Birth date cannot be in the future');
  }
}

function mapPrismaConflict(err: unknown): Error {
  const code = (err as { code?: string }).code;
  if (code === 'P2002') {
    const target = (err as { meta?: { target?: string[] } }).meta?.target?.join(
      ', ',
    );
    return new ConflictException(
      target ? `Field already in use: ${target}` : 'Unique constraint violated',
    );
  }
  if (code === 'P2025') {
    return new NotFoundException('Referenced record not found');
  }
  return err as Error;
}

/** Canonical calendars take precedence; reject contradictory old/new fields. */
function holidaySettings(dto: CreateEmployeeDto | UpdateEmployeeDto) {
  if (
    dto.bundesland &&
    dto.holidayCalendar &&
    dto.holidayCalendar !== `DE-${dto.bundesland}`
  ) {
    throw new BadRequestException(
      'bundesland and holidayCalendar must identify the same calendar',
    );
  }
  const holidayCalendar =
    dto.holidayCalendar ?? (dto.bundesland ? `DE-${dto.bundesland}` : 'NONE');
  return {
    holidayCalendar,
    bundesland: holidayCalendar.startsWith('DE-')
      ? holidayCalendar.slice(3)
      : null,
  };
}
