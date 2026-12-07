import { WorkSchedulesService } from '../../../api/src/app/work-schedules/work-schedules.service';
import {
  createTestApp,
  login,
  seedEmployee,
  type TestContext,
} from '../support/test-app';

describe('WorkSchedules — CRUD + assignment', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });
  beforeEach(async () => {
    await ctx.reset();
  });

  async function setupHR() {
    await seedEmployee(ctx.prisma, {
      personalNo: '0001',
      firstName: 'Hannah',
      lastName: 'Roth',
      email: 'hannah@test.local',
      role: 'HRAdmin',
    });
    return login(ctx.http, 'hannah@test.local');
  }

  const samplePayload = {
    name: 'Standard 7-23',
    description: 'Regelarbeitszeit mit zwei Kernzeitfenstern',
    frameStart: '07:00',
    frameEnd: '23:00',
    workingDays: 31,
    coreTimes: [
      { label: 'Vormittag', start: '10:00', end: '11:00', weekdays: 31 },
      { label: 'Nachmittag', start: '14:00', end: '15:00', weekdays: 31 },
    ],
  };

  const scheduledWorkday = {
    regularStart: '07:00',
    regularEnd: '16:00',
    breakRules: [{ afterMinutes: 30, breakMinutes: 30 }],
  };

  const terminalRules = {
    startTimes: ['07:00'],
    fixedBreaks: [],
    earlyStartMinutes: 5,
    breakStartToleranceMinutes: 0,
    breakEndToleranceMinutes: 0,
    shortBreakMinutes: 0,
  };

  it('non-HR cannot create a schedule', async () => {
    await ctx.http.post('/api/work-schedules').send(samplePayload).expect(401);
    const employee = await seedEmployee(ctx.prisma, {
      personalNo: '1001',
      firstName: 'Reg',
      lastName: 'Ular',
      email: 'reg@test.local',
    });
    const manager = await seedEmployee(ctx.prisma, {
      personalNo: '0010',
      firstName: 'Mara',
      lastName: 'Manager',
      email: 'manager@test.local',
      role: 'Manager',
    });
    for (const actor of [employee, manager]) {
      const token = await login(ctx.http, actor.email);
      await ctx.http
        .post('/api/work-schedules')
        .set('Authorization', `Bearer ${token}`)
        .send(samplePayload)
        .expect(403);
    }
  });

  it('schedule reads require an HRAdmin', async () => {
    const hrToken = await setupHR();
    const created = await ctx.http
      .post('/api/work-schedules')
      .set('Authorization', `Bearer ${hrToken}`)
      .send(samplePayload)
      .expect(201);
    const employee = await seedEmployee(ctx.prisma, {
      personalNo: '1001',
      firstName: 'Reg',
      lastName: 'Ular',
      email: 'reg@test.local',
    });
    const manager = await seedEmployee(ctx.prisma, {
      personalNo: '0010',
      firstName: 'Mara',
      lastName: 'Manager',
      email: 'manager@test.local',
      role: 'Manager',
    });

    await ctx.http.get('/api/work-schedules').expect(401);
    await ctx.http.get(`/api/work-schedules/${created.body.id}`).expect(401);
    for (const actor of [employee, manager]) {
      const token = await login(ctx.http, actor.email);
      await ctx.http
        .get('/api/work-schedules')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
      await ctx.http
        .get(`/api/work-schedules/${created.body.id}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    }
    await ctx.http
      .get('/api/work-schedules')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    await ctx.http
      .get(`/api/work-schedules/${created.body.id}`)
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
  });

  it('HR can create + read + update + delete a schedule', async () => {
    const token = await setupHR();
    const created = await ctx.http
      .post('/api/work-schedules')
      .set('Authorization', `Bearer ${token}`)
      .send(samplePayload)
      .expect(201);
    expect(created.body.name).toBe(samplePayload.name);
    expect(created.body.coreTimes.length).toBe(2);
    expect(created.body.workingDays).toBe(31);

    const list = await ctx.http
      .get('/api/work-schedules')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(
      list.body.some((s: { id: string }) => s.id === created.body.id),
    ).toBe(true);

    const got = await ctx.http
      .get(`/api/work-schedules/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(got.body.id).toBe(created.body.id);

    const updated = await ctx.http
      .put(`/api/work-schedules/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...samplePayload, name: 'Standard Updated' })
      .expect(200);
    expect(updated.body.name).toBe('Standard Updated');

    await ctx.http
      .delete(`/api/work-schedules/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    await ctx.http
      .get(`/api/work-schedules/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
  });

  it('rejects schedules whose frame or core windows do not increase', async () => {
    const token = await setupHR();
    await ctx.http
      .post('/api/work-schedules')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...samplePayload,
        name: 'Bad Frame',
        frameStart: '17:00',
        frameEnd: '09:00',
      })
      .expect(400);

    await ctx.http
      .post('/api/work-schedules')
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...samplePayload,
        name: 'Bad Core',
        coreTimes: [
          { label: 'Kernzeit', start: '11:00', end: '10:00', weekdays: 31 },
        ],
      })
      .expect(400);
  });

  it('marking a schedule as default unsets the previous default', async () => {
    const token = await setupHR();
    const first = await ctx.http
      .post('/api/work-schedules')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...samplePayload, name: 'A', isDefault: true })
      .expect(201);
    const second = await ctx.http
      .post('/api/work-schedules')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...samplePayload, name: 'B', isDefault: true })
      .expect(201);
    const reread = await ctx.http
      .get(`/api/work-schedules/${first.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(reread.body.isDefault).toBe(false);
    expect(second.body.isDefault).toBe(true);
  });

  it('assigns a schedule to an employee', async () => {
    const token = await setupHR();
    const e = await seedEmployee(ctx.prisma, {
      personalNo: '1001',
      firstName: 'Assign',
      lastName: 'Me',
      email: 'assign@test.local',
    });
    const created = await ctx.http
      .post('/api/work-schedules')
      .set('Authorization', `Bearer ${token}`)
      .send(samplePayload)
      .expect(201);
    await ctx.http
      .post(`/api/work-schedules/${created.body.id}/assign`)
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeId: e.id })
      .expect(201);
    const updatedEmployee = await ctx.prisma.employee.findUnique({
      where: { id: e.id },
    });
    expect(updatedEmployee?.workScheduleId).toBe(created.body.id);
  });

  it('validates daily assessment and requires explicitly changing incompatible modes', async () => {
    const token = await setupHR();
    const authorization = `Bearer ${token}`;
    const create = (body: object) =>
      ctx.http
        .post('/api/work-schedules')
        .set('Authorization', authorization)
        .send(body);

    await create({
      ...samplePayload,
      scheduledWorkday: { ...scheduledWorkday, regularEnd: '07:00' },
    }).expect(400);
    await create({
      ...samplePayload,
      scheduledWorkday: { regularStart: '07:00', regularEnd: '16:00' },
    }).expect(400);
    await create({
      ...samplePayload,
      scheduledWorkday: {
        ...scheduledWorkday,
        breakRules: [{ afterMinutes: 29, breakMinutes: 30 }],
      },
    }).expect(400);
    await create({ ...samplePayload, scheduledWorkday, terminalRules }).expect(
      400,
    );
    const created = await create({ ...samplePayload, scheduledWorkday }).expect(
      201,
    );
    expect(created.body.scheduledWorkday).toEqual(scheduledWorkday);
    expect(created.body.terminalRules).toBeNull();

    const update = (body: object) =>
      ctx.http
        .put(`/api/work-schedules/${created.body.id}`)
        .set('Authorization', authorization)
        .send(body);
    await update({ ...samplePayload, terminalRules }).expect(400);
    const omitted = await update(samplePayload).expect(200);
    expect(omitted.body.scheduledWorkday).toEqual(scheduledWorkday);
    const swapped = await update({
      ...samplePayload,
      scheduledWorkday: null,
      terminalRules,
    }).expect(200);
    expect(swapped.body.scheduledWorkday).toBeNull();
    expect(swapped.body.terminalRules).toEqual(terminalRules);

    await update({ ...samplePayload, scheduledWorkday }).expect(400);
    const reread = await ctx.http
      .get(`/api/work-schedules/${created.body.id}`)
      .set('Authorization', authorization)
      .expect(200);
    expect(reread.body.terminalRules).toEqual(terminalRules);
    expect(reread.body.scheduledWorkday).toBeNull();
  });

  it('changes the effective terminal mode in both directions at the next local date', async () => {
    const token = await setupHR();
    const person = await seedEmployee(ctx.prisma, {
      personalNo: '2100',
      firstName: 'Alex',
      lastName: 'Example',
      email: 'alex@shift-mode.test',
    });
    const authorization = `Bearer ${token}`;
    const plan = await ctx.http
      .post('/api/work-schedules')
      .set('Authorization', authorization)
      .send({ ...samplePayload, isDefault: true, terminalRules })
      .expect(201);
    const update = (body: object) =>
      ctx.http
        .put(`/api/work-schedules/${plan.body.id}`)
        .set('Authorization', authorization)
        .send({ ...samplePayload, isDefault: true, ...body });
    const schedules = ctx.app.get(WorkSchedulesService);
    const now = new Date();
    const tomorrow = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      12,
    );
    const todayDate = new Date(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()),
    );
    const tomorrowDate = new Date(
      Date.UTC(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate()),
    );

    await update({ terminalRules: null, scheduledWorkday }).expect(200);
    expect(
      (await schedules.resolveForEmployee(person.id, ctx.prisma, now))
        .terminalRules,
    ).toEqual(terminalRules);
    expect(
      (await schedules.resolveForEmployee(person.id, ctx.prisma, tomorrow))
        .terminalRules,
    ).toBeNull();

    const effectiveVersion =
      await ctx.prisma.scheduledWorkdayPolicyVersion.findUniqueOrThrow({
        where: {
          employeeId_effectiveOn: {
            employeeId: person.id,
            effectiveOn: tomorrowDate,
          },
        },
      });
    expect(effectiveVersion.rule).toEqual({
      ...scheduledWorkday,
      workingDays: 31,
      holidayCalendar: 'DE-NW',
      holidayDates: [],
    });
    expect(effectiveVersion.previousTerminalRules).toEqual(terminalRules);

    // Advance the persisted effective date rather than changing the clock used by auth.
    await ctx.prisma.scheduledWorkdayPolicyVersion.update({
      where: {
        employeeId_effectiveOn: {
          employeeId: person.id,
          effectiveOn: tomorrowDate,
        },
      },
      data: { effectiveOn: todayDate },
    });
    await update({ scheduledWorkday: null, terminalRules }).expect(200);
    expect(
      (await schedules.resolveForEmployee(person.id, ctx.prisma, now))
        .terminalRules,
    ).toBeNull();
    expect(
      (await schedules.resolveForEmployee(person.id, ctx.prisma, tomorrow))
        .terminalRules,
    ).toEqual(terminalRules);
    const versions = await ctx.prisma.scheduledWorkdayPolicyVersion.findMany({
      where: { employeeId: person.id },
      orderBy: { effectiveOn: 'asc' },
    });
    expect(versions).toMatchObject([
      { effectiveOn: todayDate, rule: effectiveVersion.rule },
      { effectiveOn: tomorrowDate, rule: null },
    ]);
  });

  it('keeps the effective day and replaces the pending assignment after more than one change', async () => {
    const token = await setupHR();
    const person = await seedEmployee(ctx.prisma, {
      personalNo: '2200',
      firstName: 'Sam',
      lastName: 'Example',
      email: 'sam@assignment.test',
    });
    const authorization = `Bearer ${token}`;
    const create = (body: object) =>
      ctx.http
        .post('/api/work-schedules')
        .set('Authorization', authorization)
        .send(body);
    await create({
      ...samplePayload,
      name: 'Default assessed day',
      isDefault: true,
      scheduledWorkday,
    }).expect(201);
    const otherRule = { ...scheduledWorkday, regularStart: '08:00' };
    const other = await create({
      ...samplePayload,
      name: 'Other assessed day',
      scheduledWorkday: otherRule,
    }).expect(201);

    const now = new Date();
    const today = new Date(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()),
    );
    const next = new Date(
      Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + 1),
    );
    await ctx.prisma.scheduledWorkdayPolicyVersion.update({
      where: {
        employeeId_effectiveOn: { employeeId: person.id, effectiveOn: next },
      },
      data: { effectiveOn: today },
    });
    await ctx.http
      .post(`/api/work-schedules/${other.body.id}/assign`)
      .set('Authorization', authorization)
      .send({ employeeId: person.id })
      .expect(201);
    expect(
      await ctx.prisma.scheduledWorkdayPolicyVersion.findUnique({
        where: {
          employeeId_effectiveOn: { employeeId: person.id, effectiveOn: next },
        },
      }),
    ).toMatchObject({ rule: otherRule });

    await ctx.http
      .put(`/api/employees/${person.id}`)
      .set('Authorization', authorization)
      .send({ workScheduleId: null, holidayCalendar: 'NONE' })
      .expect(200);
    const versions = await ctx.prisma.scheduledWorkdayPolicyVersion.findMany({
      where: { employeeId: person.id },
      orderBy: { effectiveOn: 'asc' },
    });
    expect(versions).toMatchObject([
      {
        effectiveOn: today,
        rule: { ...scheduledWorkday, holidayCalendar: 'DE-NW' },
      },
      {
        effectiveOn: next,
        rule: { ...scheduledWorkday, holidayCalendar: 'NONE' },
      },
    ]);
  });
});
