import { WorkSchedulesService } from '../../../api/src/app/work-schedules/work-schedules.service';
import {
  addDays,
  isoDay,
} from '../../../api/src/app/work-schedules/shift-calendar';
import * as installation from '../../../api/src/app/installation/installation.service';
import {
  createTestApp,
  login,
  seedEmployee,
  type TestContext,
} from '../support/test-app';

// Simulate the installation's calendar without advancing token expiry or database timers.
jest.mock('../../../api/src/app/installation/installation.service', () => {
  const actual = jest.requireActual(
    '../../../api/src/app/installation/installation.service',
  );
  return { ...actual, localDate: jest.fn(actual.localDate) };
});
const realCalendar = jest.requireActual<typeof installation>(
  '../../../api/src/app/installation/installation.service',
);

describe('Weekly HR shift plans', () => {
  let ctx: TestContext;
  let hr: string, employeeId: string, base: string, early: string, late: string;
  const today = installation.dateOnly(installation.localDate());
  const week = isoDay(addDays(today, 7 - ((today.getUTCDay() + 6) % 7)));
  const day = (offset: number) =>
    isoDay(addDays(installation.dateOnly(week), offset));
  const path = '/api/shift-plans/' + week;
  const auth = (token = hr) => ({ Authorization: 'Bearer ' + token });
  const header = 'personalNo;weekStart;workSchedule';
  const save = (workScheduleId = early, revision = 0) => ({
    name: 'Team A',
    revision,
    assignments: [{ employeeId, workScheduleId }],
  });
  const confirm = (revision: number) => ({ revision, confirmed: true });
  const put = (url: string, body: object, code = 200) =>
    ctx.http.put(url).set(auth()).send(body).expect(code);
  const resolve = async (offset: number, time = '12:00') =>
    ctx.app
      .get(WorkSchedulesService)
      .resolveForEmployee(
        employeeId,
        ctx.prisma,
        new Date(day(offset) + 'T' + time + ':00'),
      );
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });
  afterEach(() => {
    jest.restoreAllMocks();
    jest
      .mocked(installation.localDate)
      .mockImplementation(realCalendar.localDate);
  });
  beforeEach(async () => {
    await ctx.reset();
    await seedEmployee(ctx.prisma, {
      personalNo: '1',
      firstName: 'Hannah',
      lastName: 'Roth',
      role: 'HRAdmin',
      email: 'hr@test.local',
    });
    hr = await login(ctx.http, 'hr@test.local');
    const person = await seedEmployee(ctx.prisma, {
      personalNo: '007',
      firstName: 'Test',
      lastName: 'Person',
      email: 'employee@test.local',
    });
    employeeId = person.id;
    async function schedule(name: string, start: string, days: number) {
      return (
        await ctx.prisma.workSchedule.create({
          data: {
            name,
            frameStart: start,
            frameEnd: '22:00',
            workingDays: days,
          },
        })
      ).id;
    }
    base = await schedule('Base', '08:00', 31);
    early = await schedule('Early; A', '06:00', 62);
    late = await schedule('Late', '12:00', 96);
    await ctx.prisma.employee.update({
      where: { id: employeeId },
      data: { workScheduleId: base },
    });
  });

  it('only exposes plans, template, saves and transitions to HR', async () => {
    await ctx.http.get(path).expect(401);
    await seedEmployee(ctx.prisma, {
      personalNo: '2',
      firstName: 'Manager',
      lastName: 'Example',
      role: 'Manager',
      email: 'manager@test.local',
    });
    for (const email of ['employee@test.local', 'manager@test.local']) {
      const token = await login(ctx.http, email);
      for (const url of [path, '/api/shift-plans/template.csv'])
        await ctx.http.get(url).set(auth(token)).expect(403);
      for (const url of [path, path + '/activate', path + '/revoke'])
        await ctx.http.put(url).set(auth(token)).send(save()).expect(403);
    }
    const template = await ctx.http
      .get('/api/shift-plans/template.csv')
      .set(auth())
      .expect(200)
      .expect('Content-Type', /csv/);
    expect(template.text.trim()).toBe(header);
    await ctx.http
      .get('/api/shift-plans/' + day(1))
      .set(auth())
      .expect(400);
    await ctx.http.get('/api/shift-plans/2025-02-31').set(auth()).expect(400);
    await put('/api/shift-plans/' + day(-14), save(), 409);
    expect((await ctx.http.get(path).set(auth()).expect(200)).body.status).toBe(
      'Empty',
    );
  });

  it('imports all or nothing, validates each line and requires explicit replacement', async () => {
    const csv = header + '\r\n007;' + week + ';"Early; A"';
    const input = { name: 'Station', revision: 0, csv };
    await put(path, { ...input, csv: 'not a template' }, 400);
    await put(path, { ...input, csv: header + '\n' }, 400);
    await put(path, { ...input, ...save() }, 400);
    const bad = await put(
      path,
      {
        ...input,
        csv:
          csv + '\nX;' + week + ';Missing\n007;' + day(1) + ';Late\n"unclosed',
      },
      400,
    );
    expect(bad.body).toMatchObject({
      code: 'SHIFT_ROWS',
      errors: [
        { line: 3, code: 'employee' },
        { line: 3, code: 'schedule' },
        { line: 4, code: 'week' },
        { line: 4, code: 'duplicate' },
        { line: 5, code: 'columns' },
      ],
    });
    expect(await ctx.prisma.shiftPlan.count()).toBe(0);
    const draft = (await put(path, { ...input, csv: '\ufeff' + csv })).body;
    expect(draft).toMatchObject({
      status: 'Draft',
      revision: 1,
      assignments: save().assignments,
    });
    await put(path, save(late, 1), 409);
    await put(path, { ...save(late, 1), replace: 'false' }, 400);
    await put(
      path,
      {
        ...save(late, 1),
        replace: true,
        assignments: [...save().assignments, ...save(late).assignments],
      },
      400,
    );
    await put(
      path,
      {
        ...input,
        revision: 1,
        replace: true,
        csv: csv + '\nx;' + week + ';Late',
      },
      400,
    );
    expect((await ctx.http.get(path).set(auth()).expect(200)).body).toEqual(
      draft,
    );
    await ctx.prisma.employee.update({
      where: { id: employeeId },
      data: { isActive: false },
    });
    await put(path, { ...input, revision: 1, replace: true }, 400);
    await put(path + '/activate', confirm(1), 400);
    expect(await ctx.prisma.shiftPlanAssignment.count()).toBe(0);
  });

  it('applies one confirmed plan inside local Monday–Sunday only and rolls back without mutating defaults', async () => {
    await put(path, save());
    expect((await resolve(0)).scheduleId).toBe(base);
    for (const confirmed of [false, 'false', 'true', undefined])
      await put(path + '/activate', { revision: 1, confirmed }, 400);
    const published = (await put(path + '/activate', confirm(1))).body;
    expect(published.status).toBe('Active');
    expect((await resolve(-1, '23:59')).scheduleId).toBe(base);
    expect(await resolve(0, '00:00')).toMatchObject({
      scheduleId: early,
      workingDays: 62,
    });
    expect((await resolve(6, '23:59')).scheduleId).toBe(early);
    expect((await resolve(7, '00:00')).scheduleId).toBe(base);
    const calendar = await ctx.app
      .get(WorkSchedulesService)
      .calendar(
        employeeId,
        installation.dateOnly(day(-1)),
        installation.dateOnly(day(7)),
      );
    expect(
      [-1, 0, 6, 7].map((n) =>
        calendar.workingDaysAt(installation.dateOnly(day(n))),
      ),
    ).toEqual([31, 62, 62, 31]);
    const revoked = (await put(path + '/revoke', confirm(2))).body;
    expect(revoked.status).toBe('Revoked');
    expect((await resolve(2)).scheduleId).toBe(base);
    expect(revoked.events.map((e: { action: string }) => e.action)).toEqual([
      'revoked',
      'activated',
      'created',
    ]);
    expect(revoked.events[0]).toMatchObject({
      actor: 'Hannah Roth',
      effectiveOn: week,
      occurredAt: expect.any(String),
    });
    expect(
      (
        await ctx.prisma.employee.findUniqueOrThrow({
          where: { id: employeeId },
        })
      ).workScheduleId,
    ).toBe(base);
  });

  it('serializes competing writes and rejects stale revisions', async () => {
    const results = await Promise.all(
      [early, late].map((id) => ctx.http.put(path).set(auth()).send(save(id))),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    await put(path + '/activate', confirm(0), 409);
    expect(await ctx.prisma.shiftPlanEvent.count()).toBe(1);
  });

  it('never restores a deleted shift in later historical calculations', async () => {
    await put(path, save());
    await put(path + '/activate', confirm(1));
    const later = '/api/shift-plans/' + day(7);
    await put(later, save());
    await put(later + '/activate', confirm(1));
    let simulated = day(2);
    jest
      .mocked(installation.localDate)
      .mockImplementation((at?: Date) =>
        at ? realCalendar.localDate(at) : simulated,
      );
    await ctx.http
      .delete('/api/work-schedules/' + early)
      .set(auth())
      .expect(204);
    expect((await resolve(1)).scheduleId).toBe(early);
    expect((await resolve(2)).scheduleId).toBe(base);
    simulated = day(15);
    expect((await resolve(1)).scheduleId).toBe(early);
    expect((await resolve(2)).scheduleId).toBe(base);
    expect((await resolve(6)).scheduleId).toBe(base);
    expect((await resolve(8)).scheduleId).toBe(base);
    expect(await ctx.prisma.shiftPlanEvent.count()).toBe(4);
  });

  it('freezes snapshots, replaces tomorrow, retains elapsed history, and falls back when a referenced plan disappears', async () => {
    await put(path, save());
    await put(path + '/activate', confirm(1));
    const localDate = realCalendar.localDate;
    let simulated = day(2);
    jest
      .mocked(installation.localDate)
      .mockImplementation((at?: Date) => (at ? localDate(at) : simulated));
    await ctx.prisma.workSchedule.update({
      where: { id: early },
      data: { workingDays: 1 },
    });
    expect((await resolve(0)).workingDays).toBe(62);
    const replacement = await put(path, { ...save(late, 2), replace: true });
    expect(replacement.body.events[0].effectiveOn).toBe(day(3));
    expect((await resolve(2)).scheduleId).toBe(early);
    expect((await resolve(3)).scheduleId).toBe(late);
    simulated = day(4);
    await ctx.prisma.workSchedule.delete({ where: { id: late } });
    expect((await resolve(3)).scheduleId).toBe(late);
    expect((await resolve(4)).scheduleId).toBe(base);
    await put(path + '/revoke', confirm(3));
    expect((await resolve(0)).scheduleId).toBe(early);
    expect((await resolve(5)).scheduleId).toBe(base);
    simulated = day(6);
    await put(path, { ...save(early, 4), replace: true }, 409);
  });
});
