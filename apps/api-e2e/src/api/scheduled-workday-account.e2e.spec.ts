import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { loadScheduledWorkdaySummaries } from '../../../api/src/app/time-entries/scheduled-workday';
import {
  createTestApp,
  login,
  seedEmployee,
  type TestContext,
} from '../support/test-app';

describe('Scheduled team workday in the time account', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });
  beforeEach(async () => {
    await ctx.reset();
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'setInterval', 'setTimeout'],
    });
    jest.setSystemTime(new Date('2026-01-07T18:00:00Z'));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  async function fixture(regularStart = '07:00', afterMinutes = 30) {
    const employee = await seedEmployee(ctx.prisma, {
      personalNo: 'WORKDAY',
      firstName: 'Synthetic',
      lastName: 'Workday',
      email: 'scheduled-workday@test.local',
      holidayCalendar: 'NONE',
    });
    const authorization = `Bearer ${await login(ctx.http, employee.email)}`;
    await ctx.prisma.scheduledWorkdayPolicyVersion.create({
      data: {
        employeeId: employee.id,
        effectiveOn: new Date('2026-01-01'),
        rule: {
          regularStart,
          regularEnd: '16:00',
          breakRules: [{ afterMinutes, breakMinutes: 30 }],
          workingDays: 31,
          holidayCalendar: 'NONE',
          holidayDates: [],
        },
      },
    });

    const balance = async (): Promise<number> =>
      (
        await ctx.http
          .get(`/api/accounts/${employee.id}`)
          .set('Authorization', authorization)
          .expect(200)
      ).body.overtimeMinutes;

    const entry = (
      clockIn: Date,
      clockOut: Date | null,
      overrides: Partial<Prisma.TimeEntryUncheckedCreateInput> = {},
    ) =>
      ctx.prisma.timeEntry.create({
        data: {
          employeeId: employee.id,
          clockIn,
          clockOut,
          approvalMode: 'Team',
          status: clockOut ? 'Approved' : 'Open',
          ...overrides,
        },
      });

    return { balance, entry };
  }

  const at = (day: number, hour: number, minute: number) =>
    new Date(2026, 0, day, hour, minute);

  it.each([
    [null, 360],
    [361, 360], // German reference profile: only above six hours
    [360, 330], // historical inclusive rule: exactly six hours
  ] as const)(
    'excludes rejected and voided entries before applying the stored break threshold %s',
    async (threshold, net) => {
      const { entry, balance } = await fixture('07:00', threshold ?? 361);
      if (!threshold)
        await ctx.prisma.scheduledWorkdayPolicyVersion.deleteMany();
      const before = await balance();
      await entry(at(5, 7, 0), at(5, 8, 0), { status: 'Rejected' });
      await entry(at(5, 14, 0), at(5, 15, 0), {
        approvalMode: null,
        voidedAt: at(6, 9, 0),
      });
      // No net time. The unchanged eight-hour target is still owed.
      expect(await balance()).toBe(before);
      await entry(at(5, 8, 0), at(5, 14, 0), { status: 'Pending' });
      // Exactly six valid hours. Only the recorded rule determines the break.
      expect(await balance()).toBe(before + net);
    },
  );

  it('ignores inactive overnight, terminal and grouped rows when selecting the daily calculation', async () => {
    const { entry, balance } = await fixture('07:00', 361);
    const before = await balance();
    const captureGroupId = randomUUID();
    await entry(at(5, 6, 50), at(5, 13, 0), { captureGroupId });
    await entry(at(5, 13, 0), at(5, 14, 0), {
      source: 'Terminal',
      terminalCapture: {},
      status: 'Rejected',
    });
    await entry(at(5, 14, 0), at(6, 9, 0), {
      captureGroupId,
      voidedAt: at(7, 9, 0),
    });
    await entry(at(5, 14, 0), at(6, 9, 0), { status: 'Rejected' });
    expect(await balance()).toBe(before + 360);
  });

  it('uses one deduction across closed entries, with a split and later correction', async () => {
    const { entry, balance } = await fixture();
    const before = await balance();
    await entry(at(5, 6, 55), at(5, 11, 0), { status: 'Pending' });
    const afternoon = await entry(at(5, 11, 15), null);
    expect(await balance()).toBe(before + 210);

    await ctx.prisma.timeEntry.update({
      where: { id: afternoon.id },
      data: { clockOut: at(5, 16, 10), status: 'Approved' },
    });
    expect(await balance()).toBe(before + 505);

    await ctx.prisma.timeEntry.update({
      where: { id: afternoon.id },
      data: { clockOut: at(5, 14, 0) },
    });
    await entry(at(5, 14, 0), at(5, 16, 10));
    expect(await balance()).toBe(before + 505);

    await ctx.prisma.timeEntry.update({
      where: { id: afternoon.id },
      data: { clockIn: at(5, 11, 30) },
    });
    expect(await balance()).toBe(before + 490);
  });

  it('keeps the existing calculation on both sides of a midnight booking', async () => {
    const { entry, balance } = await fixture();
    const before = await balance();
    await entry(at(5, 6, 55), at(5, 8, 0));
    await entry(at(5, 23, 50), at(6, 0, 20));
    await entry(at(6, 6, 55), at(6, 8, 0));

    expect(await balance()).toBe(before + 160);
  });

  it('preserves overnight handling when a capture was split exactly at midnight', async () => {
    const { entry, balance } = await fixture();
    const before = await balance();
    const captureGroupId = randomUUID();
    await entry(at(5, 6, 55), at(5, 8, 0));
    await entry(at(5, 23, 50), at(6, 0, 0), { captureGroupId });
    const afterMidnight = await entry(at(6, 0, 0), at(6, 0, 20), {
      captureGroupId,
    });
    const nextMorning = await entry(at(6, 6, 55), at(6, 8, 0));

    const visibleDay = await ctx.prisma.$transaction((tx) =>
      loadScheduledWorkdaySummaries(tx, [afterMidnight, nextMorning]),
    );
    expect(visibleDay.size).toBe(0);
    expect(await balance()).toBe(before + 160);
  });

  it('keeps the assessed terminal pause and existing calculation for a mixed day', async () => {
    const { entry, balance } = await fixture();
    const before = await balance();
    const clockIn = at(5, 6, 55);
    const clockOut = at(5, 11, 0);
    const pauseStart = at(5, 9, 0).toISOString();
    const pauseEnd = at(5, 9, 37).toISOString();
    await entry(clockIn, clockOut, {
      source: 'Terminal',
      terminalCapture: {
        rules: {
          startTimes: ['07:00'],
          earlyStartMinutes: 5,
          fixedBreaks: [],
          breakStartToleranceMinutes: 0,
          breakEndToleranceMinutes: 0,
          shortBreakMinutes: 0,
        },
        originalClockIn: clockIn.toISOString(),
        originalClockOut: clockOut.toISOString(),
        assessedClockIn: at(5, 7, 0).toISOString(),
        startFinding: null,
        pauses: [
          {
            originalStart: pauseStart,
            originalEnd: pauseEnd,
            correctedEnd: null,
            assessedStart: pauseStart,
            assessedEnd: pauseEnd,
            kind: 'actual',
            outsideTolerance: false,
          },
        ],
      },
    });
    await entry(at(5, 11, 15), at(5, 16, 10));

    expect(await balance()).toBe(before + 498);
  });

  it('calculates the complete day before the existing UTC account selection', async () => {
    const { entry, balance } = await fixture('00:00', 60);
    const before = await balance();

    // Under the suite's Europe/Berlin timezone the first recording ends
    // before UTC year-start, but still carries this local day's deduction.
    await entry(at(1, 0, 0), at(1, 0, 50));
    await entry(at(1, 6, 0), at(1, 7, 30));

    expect(await balance()).toBe(before + 90);
  });
});
