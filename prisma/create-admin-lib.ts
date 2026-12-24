import { randomBytes } from 'crypto';
import { Prisma, type Employee, type PrismaClient } from '@prisma/client';
import {
  hashPassword,
  passwordAllowed,
} from '../apps/api/src/app/security/passwords';

export const INITIAL_ADMIN_TIME_MODELS = [
  'Teilzeit',
  'Vollzeit',
  'Vertrauensarbeitszeit',
  'Gleitzeit',
] as const;

export const INITIAL_ADMIN_BUNDESLAENDER = [
  'BW',
  'BY',
  'BE',
  'BB',
  'HB',
  'HH',
  'HE',
  'MV',
  'NI',
  'NW',
  'RP',
  'SL',
  'SN',
  'ST',
  'SH',
  'TH',
] as const;

export const INITIAL_ADMIN_HOLIDAY_CALENDARS = [
  'NONE',
  ...INITIAL_ADMIN_BUNDESLAENDER.map((state) => `DE-${state}` as const),
] as const;

export interface InitialAdminInput {
  mode?: 'Solo' | 'Team';
  personalNo: string;
  firstName: string;
  lastName: string;
  email: string;
  timeModel: (typeof INITIAL_ADMIN_TIME_MODELS)[number];
  weeklyHours: number;
  annualLeaveDays: number;
  startDate: string;
  /** Deprecated alias for existing setup scripts. */
  bundesland?: (typeof INITIAL_ADMIN_BUNDESLAENDER)[number];
  holidayCalendar?: (typeof INITIAL_ADMIN_HOLIDAY_CALENDARS)[number];
}

export class InitialAdminAlreadyExistsError extends Error {
  constructor() {
    super(
      'Initial administrator creation is only allowed while the employee table is empty.',
    );
    this.name = 'InitialAdminAlreadyExistsError';
  }
}

export function generateInitialPassword(): string {
  return randomBytes(18).toString('base64url');
}

export async function createInitialAdmin(
  prisma: PrismaClient,
  input: InitialAdminInput,
  initialPassword: string,
): Promise<Employee> {
  const normalized = validateInitialAdminInput(input);
  const strong = (
    await prisma.securityPolicy.findUniqueOrThrow({ where: { id: 1 } })
  ).strongPasswords;
  if (!passwordAllowed(initialPassword, strong, 'bootstrap')) {
    throw new Error(
      'The initial password does not meet the configured length policy.',
    );
  }

  // Keep hashing outside the transaction so concurrent setup attempts do not
  // hold a database transaction open while CPU-intensive hashing runs.
  const passwordHash = await hashPassword(initialPassword);

  // Serializable isolation makes the empty-table check and first insert one
  // atomic operation. If two operators race, PostgreSQL aborts one of them;
  // retrying once turns that write conflict into the clear "already exists"
  // refusal below.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
          const existingEmployee = await tx.employee.findFirst({
            select: { id: true },
          });
          if (existingEmployee) throw new InitialAdminAlreadyExistsError();

          const employee = await tx.employee.create({
            data: {
              personalNo: normalized.personalNo,
              firstName: normalized.firstName,
              lastName: normalized.lastName,
              email: normalized.email,
              passwordHash,
              role: 'HRAdmin',
              timeModel: normalized.timeModel,
              weeklyHours: normalized.weeklyHours,
              annualLeaveDays: normalized.annualLeaveDays,
              startDate: new Date(`${normalized.startDate}T00:00:00.000Z`),
              holidayCalendar: normalized.holidayCalendar,
              bundesland: normalized.holidayCalendar?.startsWith('DE-')
                ? normalized.holidayCalendar.slice(3)
                : null,
              isActive: true,
            },
          });
          const mode = input.mode ?? 'Team';
          await tx.installationSettings.upsert({
            where: { id: 1 },
            create: {
              id: 1,
              mode,
              ownerEmployeeId: mode === 'Solo' ? employee.id : null,
              setupCompleted: mode === 'Team',
            },
            update: {
              mode,
              ownerEmployeeId: mode === 'Solo' ? employee.id : null,
              setupCompleted: mode === 'Team',
              revision: { increment: 1 },
            },
          });
          if (mode === 'Solo') {
            const now = new Date();
            const date = new Date(
              Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()),
            );
            await tx.soloPolicy.create({
              data: { employeeId: employee.id, effectiveFrom: date },
            });
            await tx.installationEvent.create({
              data: {
                actorId: employee.id,
                action: 'SoloCreated',
                after: { mode, ownerEmployeeId: employee.id },
              },
            });
          }
          return employee;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (error instanceof InitialAdminAlreadyExistsError) throw error;
      if (isRetryableBootstrapConflict(error) && attempt === 0) continue;
      throw error;
    }
  }

  // The loop either returns or throws. This keeps TypeScript's control-flow
  // analysis explicit if its retry reasoning changes in a future release.
  throw new Error('Initial administrator creation failed.');
}

function validateInitialAdminInput(
  input: InitialAdminInput,
): InitialAdminInput {
  if (input.mode && !['Solo', 'Team'].includes(input.mode))
    throw new Error('Mode must be Solo or Team');
  const personalNo = requiredText(input.personalNo, 'Personal number', 40);
  const firstName = requiredText(input.firstName, 'First name', 120);
  const lastName = requiredText(input.lastName, 'Last name', 120);
  const email = requiredText(input.email, 'Email', 200).toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Email must be a valid email address.');
  }
  if (!INITIAL_ADMIN_TIME_MODELS.includes(input.timeModel)) {
    throw new Error(
      `Time model must be one of: ${INITIAL_ADMIN_TIME_MODELS.join(', ')}.`,
    );
  }
  if (
    input.bundesland &&
    !INITIAL_ADMIN_BUNDESLAENDER.includes(input.bundesland)
  ) {
    throw new Error(
      `Legacy state alias must be one of: ${INITIAL_ADMIN_BUNDESLAENDER.join(', ')}.`,
    );
  }
  if (
    input.bundesland &&
    input.holidayCalendar &&
    input.holidayCalendar !== `DE-${input.bundesland}`
  ) {
    throw new Error(
      'bundesland and holidayCalendar must identify the same calendar.',
    );
  }
  const holidayCalendar =
    input.holidayCalendar ??
    (input.bundesland ? `DE-${input.bundesland}` : 'NONE');
  if (
    !(INITIAL_ADMIN_HOLIDAY_CALENDARS as readonly string[]).includes(
      holidayCalendar,
    )
  ) {
    throw new Error(
      `Holiday calendar must be one of: ${INITIAL_ADMIN_HOLIDAY_CALENDARS.join(', ')}.`,
    );
  }
  assertNonNegativeNumber(input.weeklyHours, 'Weekly hours');
  assertNonNegativeNumber(input.annualLeaveDays, 'Annual leave days');
  assertDateOnly(input.startDate);

  return {
    ...input,
    holidayCalendar,
    personalNo,
    firstName,
    lastName,
    email,
  };
}

function requiredText(value: string, label: string, maxLength: number): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`${label} is required.`);
  if (trimmed.length > maxLength) {
    throw new Error(`${label} must not exceed ${maxLength} characters.`);
  }
  return trimmed;
}

function assertNonNegativeNumber(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be a non-negative number.`);
  }
}

function assertDateOnly(value: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error('Start date must use YYYY-MM-DD.');
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(parsed.valueOf()) ||
    parsed.toISOString().slice(0, 10) !== value
  ) {
    throw new Error('Start date must be a valid calendar date.');
  }
}

function isRetryableBootstrapConflict(error: unknown): boolean {
  const code = (error as { code?: string }).code;
  return code === 'P2034' || code === 'P2002';
}
