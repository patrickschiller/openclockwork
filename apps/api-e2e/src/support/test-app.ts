import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { hashPassword } from '../../../api/src/app/security/passwords';
// AppModule import is loaded lazily so that env vars set in globalSetup are
// already in place by the time @nestjs/config / PrismaService construct.
import { AppModule } from '../../../api/src/app/app.module';
import { PrismaService } from '../../../api/src/app/prisma/prisma.service';
import * as request from 'supertest';
import { assertConnectedDatabase, assertE2eTarget } from './database-target';

export interface TestContext {
  app: INestApplication;
  prisma: PrismaService;
  http: request.Agent;
  reset: () => Promise<void>;
  close: () => Promise<void>;
}

const RESET_SQL = `
  TRUNCATE TABLE
    "LoginAttemptState",
    "AuthSession",
    "ShiftPlanEvent",
    "ShiftPlanAssignment",
    "ShiftPlan",
    "InstallationBranding",
    "InstallationSettings",
    "InstallationEvent",
    "SoloPolicy",
    "PersonalDay",
    "TimeEntryAudit",
    "TeamProxyAudit",
    "EmployeeContractPeriodAudit",
    "EmployeeContractPeriod",
    "Customer",
    "TerminalAuditEvent",
    "TerminalBookingGrant",
    "TerminalAuthAttemptState",
    "TerminalCredential",
    "TerminalChallengeRedemption",
    "TerminalChallenge",
    "TerminalDevice",
    "TerminalSupportPrompt",
    "Terminal",
    "Absence",
    "RequestAttachment",
    "RequestEvent",
    "Request",
    "EmployeeLeaveAllowance",
    "TimeEntry",
    "ProjectAssignment",
    "ServiceOrder",
    "Project",
    "WorkScheduleCoreTime",
    "WorkSchedule",
    "Employee"
  RESTART IDENTITY CASCADE;
`;

export async function createTestApp(): Promise<TestContext> {
  const target = assertE2eTarget();
  process.env.DATABASE_URL = target.databaseUrl;
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  // Keep one loopback listener for the suite instead of opening/closing an
  // ephemeral server for every supertest call (including concurrent requests).
  // app.close() below owns its lifetime; all HTTP assertions remain unchanged.
  await app.listen(0, '127.0.0.1');

  const prisma = app.get(PrismaService);
  const http = request.agent(app.getHttpServer());

  return {
    app,
    prisma,
    http,
    reset: async () => {
      const current = assertE2eTarget();
      if (current.databaseUrl !== target.databaseUrl)
        throw new Error(
          'Refusing E2E reset: the selected connection changed after app creation.',
        );
      const [connected] = await prisma.$queryRaw<
        Array<{ database: string; schema: string }>
      >`
        SELECT current_database() AS database, current_schema() AS schema
      `;
      assertConnectedDatabase(target, connected.database, connected.schema);
      await prisma.$executeRawUnsafe(RESET_SQL);
    },
    close: async () => {
      await app.close();
    },
  };
}

export interface SeedEmployeeInput {
  personalNo: string;
  firstName: string;
  lastName: string;
  email: string;
  password?: string;
  role?: 'Employee' | 'Manager' | 'HRAdmin';
  timeModel?: 'Vollzeit' | 'Teilzeit' | 'Gleitzeit' | 'Vertrauensarbeitszeit';
  weeklyHours?: number;
  annualLeaveDays?: number;
  startDate?: Date;
  birthDate?: Date | null;
  overtimeOpeningBalanceMinutes?: number;
  bundesland?: string;
  holidayCalendar?: string;
  holidayDates?: string[];
  allowDailyBlockBooking?: boolean;
  managerId?: string | null;
  workScheduleId?: string | null;
}

export async function seedEmployee(
  prisma: PrismaService,
  input: SeedEmployeeInput,
) {
  // Current synthetic accounts follow the same KDF and per-user salt as
  // production writes. Legacy migration cases supply a separate old hash.
  const passwordHash = await hashPassword(input.password ?? 'test1234');
  // Default startDate is "Jan 1 of three years ago" so most tests don't have
  // to think about it; specs that care override it explicitly.
  const defaultStart = new Date(
    Date.UTC(new Date().getUTCFullYear() - 3, 0, 1),
  );
  const employee = await prisma.employee.create({
    data: {
      personalNo: input.personalNo,
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      passwordHash,
      role: input.role ?? 'Employee',
      timeModel: input.timeModel ?? 'Vollzeit',
      weeklyHours: input.weeklyHours ?? 40,
      annualLeaveDays: input.annualLeaveDays ?? 30,
      startDate: input.startDate ?? defaultStart,
      birthDate: input.birthDate ?? null,
      overtimeOpeningBalanceMinutes: input.overtimeOpeningBalanceMinutes ?? 0,
      bundesland: input.bundesland ?? 'NW',
      // Existing domain fixtures deliberately exercise German regional calendars.
      // Production/new employee defaults are country-neutral.
      holidayCalendar:
        input.holidayCalendar ?? `DE-${input.bundesland ?? 'NW'}`,
      holidayDates: input.holidayDates ?? [],
      allowDailyBlockBooking: input.allowDailyBlockBooking ?? false,
      isActive: true,
      managerId: input.managerId ?? null,
      workScheduleId: input.workScheduleId ?? null,
    },
  });
  // This fixture always provisions an interactive account. Keep this
  // guarantee explicit even though terminal-only records can now lack both.
  if (!employee.email || !employee.passwordHash)
    throw new Error('Expected a seeded employee with credentials');
  return {
    ...employee,
    email: employee.email,
    passwordHash: employee.passwordHash,
  };
}

export async function seedLeaveAllowance(
  prisma: PrismaService,
  employeeId: string,
  year: number,
  baseDays = 30,
) {
  return prisma.employeeLeaveAllowance.upsert({
    where: { employeeId_year: { employeeId, year } },
    create: { employeeId, year, baseDays, carryOverDays: 0, adjustmentDays: 0 },
    update: { baseDays, carryOverDays: 0, adjustmentDays: 0 },
  });
}

export interface SeedProjectInput {
  code: string;
  name?: string;
  isActive?: boolean;
  planHours?: number;
  /** Employees to assign via the booking matrix. */
  assigneeIds?: string[];
  serviceOrders?: Array<{
    orderNo: string;
    title: string;
    isActive?: boolean;
    planHours?: number;
  }>;
}

export async function seedProject(
  prisma: PrismaService,
  input: SeedProjectInput,
) {
  const project = await prisma.project.create({
    data: {
      code: input.code,
      name: input.name ?? input.code,
      isActive: input.isActive ?? true,
      planHours: input.planHours ?? null,
      serviceOrders: input.serviceOrders
        ? {
            create: input.serviceOrders.map((o) => ({
              orderNo: o.orderNo,
              title: o.title,
              isActive: o.isActive ?? true,
              planHours: o.planHours ?? null,
            })),
          }
        : undefined,
      assignments: input.assigneeIds
        ? { create: input.assigneeIds.map((employeeId) => ({ employeeId })) }
        : undefined,
    },
    include: { serviceOrders: true, assignments: true },
  });
  return project;
}

export async function login(
  http: request.Agent,
  email: string,
  password = 'test1234',
): Promise<string> {
  const res = await http
    .post('/api/auth/login')
    .send({ email, password })
    .expect(200);
  return (res.body as { accessToken: string }).accessToken;
}
