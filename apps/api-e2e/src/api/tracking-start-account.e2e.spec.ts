import {
  createTestApp,
  login,
  seedEmployee,
  seedLeaveAllowance,
  type TestContext,
} from '../support/test-app';

describe('Team tracking start in overtime accounts (#110)', () => {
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
    jest.setSystemTime(new Date('2026-12-31T12:00:00Z'));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  async function fixture(
    start: string | null,
    hire = '2026-11-30',
    opening = 0,
  ) {
    const person = async (name: string, role: 'Employee' | 'HRAdmin') =>
      seedEmployee(ctx.prisma, {
        personalNo: name,
        firstName: 'Synthetic',
        lastName: name,
        email: name + '@test.local',
        role,
        holidayCalendar: 'NONE',
      });
    const employee = await person('account', 'Employee');
    const hr = await person('review', 'HRAdmin');
    const foreign = await person('other', 'Employee');
    const employeeId = employee.id;
    const record = await ctx.prisma.employee.update({
      where: { id: employeeId },
      data: {
        startDate: new Date(hire),
        overtimeOpeningBalanceMinutes: opening,
        weeklyHours: 40,
      },
    });
    await seedLeaveAllowance(ctx.prisma, employeeId, 2026, 30);
    await ctx.prisma.installationSettings.create({
      data: {
        id: 1,
        mode: 'Team',
        setupCompleted: true,
        trackingStartDate: start ? new Date(start) : null,
      },
    });
    const read = async (who = employee, status = 200) => {
      const token = await login(ctx.http, who.email);
      return (
        await ctx.http
          .get('/api/accounts/' + employeeId)
          .set('Authorization', 'Bearer ' + token)
          .expect(status)
      ).body;
    };
    const booking = (from: string, to: string) =>
      ctx.prisma.timeEntry.create({
        data: {
          employeeId,
          clockIn: new Date(from),
          clockOut: new Date(to),
          status: 'Approved',
          approvalMode: 'Team',
          breakRules: [],
        },
      });
    return { employeeId, record, read, booking, hr, foreign };
  }

  it.each([0, 125, -75])(
    'preserves %i opening minutes before January, for self and HR only',
    async (opening) => {
      const { read, hr, foreign } = await fixture(
        '2027-01-01',
        '2026-11-30',
        opening,
      );
      for (const who of [undefined, hr]) {
        const account = await read(who);
        expect(account.overtimeMinutes).toBe(opening);
        expect(account.trackingNotStarted).toBe(true);
      }
      await read(foreign, 403);
    },
  );

  it('includes the local start day, but never charges today or excuses yesterday with today’s leave', async () => {
    jest.setSystemTime(new Date('2026-07-07T10:00:00Z'));
    const { employeeId, read, booking, record } = await fixture(
      '2026-07-06',
      '2026-01-01',
      60,
    );
    const before = await booking(
      '2026-07-03T08:00:00Z',
      '2026-07-03T12:00:00Z',
    );
    const crossing = await booking(
      '2026-07-05T21:30:00Z',
      '2026-07-05T22:30:00Z',
    );
    for (const day of ['2026-07-03', '2026-07-07']) {
      await ctx.prisma.request.create({
        data: {
          employeeId,
          type: 'Vacation',
          from: new Date(day),
          to: new Date(day),
          status: 'Approved',
          workflowState: 'Approved',
        },
      });
    }
    const result = await read();
    expect(result.overtimeMinutes).toBe(60 + 30 - 480);
    expect(result.trackingNotStarted).not.toBe(true);
    expect(
      await ctx.prisma.timeEntry.findMany({
        where: { employeeId },
        orderBy: { clockIn: 'asc' },
      }),
    ).toEqual([before, crossing]);
    expect(
      (
        await ctx.prisma.employee.findUniqueOrThrow({
          where: { id: employeeId },
        })
      ).overtimeOpeningBalanceMinutes,
    ).toBe(record.overtimeOpeningBalanceMinutes);
  });
  it('credits a closed booking on the first day before the first completed target day', async () => {
    jest.setSystemTime(new Date('2026-07-06T14:00:00Z'));
    const { read, booking } = await fixture('2026-07-06', '2026-01-01', -30);
    await booking('2026-07-06T07:00:00Z', '2026-07-06T09:00:00Z');
    expect((await read()).overtimeMinutes).toBe(90);
  });
  it('honours later employment, approved half-days and the local calendar across DST', async () => {
    jest.setSystemTime(new Date('2026-03-30T22:15:00Z')); // Tue 31 March locally
    const { read, employeeId } = await fixture('2026-03-01', '2026-03-30', 20);
    await ctx.prisma.request.create({
      data: {
        employeeId,
        type: 'Vacation',
        from: new Date('2026-03-27'),
        to: new Date('2026-03-30'),
        halfDayEnd: true,
        status: 'Approved',
        workflowState: 'Approved',
      },
    });
    expect((await read()).overtimeMinutes).toBe(20 - 240);
  });
  it('retains the old account shape and calculation without a global start', async () => {
    const { read } = await fixture(null);
    const result = await read();
    expect(result.overtimeMinutes).toBe(-184 * 60);
    expect(result).not.toHaveProperty('trackingNotStarted');
  });
});
