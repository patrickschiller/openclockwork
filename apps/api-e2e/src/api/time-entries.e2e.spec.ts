import {
  createTestApp,
  login,
  seedEmployee,
  type TestContext,
} from '../support/test-app';

describe('TimeEntries — clock-in / clock-out lifecycle', () => {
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

  async function fixture() {
    const e = await seedEmployee(ctx.prisma, {
      personalNo: '1001',
      firstName: 'Test',
      lastName: 'Subject',
      email: 'sub@test.local',
    });
    return e;
  }

  it('clock-in creates an open entry; list returns it', async () => {
    const e = await fixture();
    const token = await login(ctx.http, e.email);
    const created = await ctx.http
      .post('/api/timeentries/clock-in')
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeId: e.id })
      .expect(201);
    expect(created.body.clockOut).toBeNull();
    expect(created.body.status).toBe('Open');

    const list = await ctx.http
      .get(`/api/timeentries?employeeId=${e.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(list.body.length).toBe(1);
    expect(list.body[0].id).toBe(created.body.id);
  });

  it('double clock-in without a clock-out is rejected with 409', async () => {
    const e = await fixture();
    const token = await login(ctx.http, e.email);
    await ctx.http
      .post('/api/timeentries/clock-in')
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeId: e.id })
      .expect(201);
    await ctx.http
      .post('/api/timeentries/clock-in')
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeId: e.id })
      .expect(409);
  });

  it('clock-out closes the open entry and computes a summary', async () => {
    const e = await fixture();
    const token = await login(ctx.http, e.email);
    // Hand-craft an entry from earlier so clock-out has a positive duration
    // without the test having to wait a real second.
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
    await ctx.prisma.timeEntry.create({
      data: {
        employeeId: e.id,
        clockIn: tenMinAgo,
        status: 'Open',
        source: 'Pwa',
      },
    });
    const closed = await ctx.http
      .post('/api/timeentries/clock-out')
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeId: e.id })
      .expect(201);
    expect(closed.body.clockOut).not.toBeNull();
    expect(['Approved', 'Pending']).toContain(closed.body.status);
  });

  it('enforces changed web booking permission for an already authenticated employee', async () => {
    const employee = await fixture();
    const hr = await seedEmployee(ctx.prisma, {
      personalNo: 'HR-BOOKING',
      firstName: 'Hannah',
      lastName: 'Administrator',
      email: 'hr-booking@test.local',
      role: 'HRAdmin',
    });
    const token = await login(ctx.http, employee.email);
    const hrToken = await login(ctx.http, hr.email);
    const opened = await ctx.http
      .post('/api/timeentries/clock-in')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(201);
    await ctx.http
      .put(`/api/employees/${employee.id}`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ allowWebTimeBooking: false })
      .expect(200);

    for (const path of ['clock-in', 'clock-out']) {
      const response = await ctx.http
        .post(`/api/timeentries/${path}`)
        .set('Authorization', `Bearer ${token}`)
        .send({})
        .expect(403);
      expect(response.body.code).toBe('WEB_TIME_BOOKING_DISABLED');
    }
    const staleTarget = await ctx.http
      .post('/api/timeentries/clock-in')
      .set('Authorization', `Bearer ${token}`)
      .send({ projectId: '00000000-0000-4000-8000-000000000000' })
      .expect(403);
    expect(staleTarget.body.code).toBe('WEB_TIME_BOOKING_DISABLED');

    const history = await ctx.http
      .get(`/api/timeentries?employeeId=${employee.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(history.body).toHaveLength(1);
    expect(history.body[0]).toMatchObject({
      id: opened.body.id,
      clockIn: opened.body.clockIn,
      clockOut: null,
    });
    await ctx.http
      .get(`/api/accounts/${employee.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    await ctx.http
      .put(`/api/employees/${employee.id}`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ allowWebTimeBooking: true })
      .expect(200);
    const closed = await ctx.http
      .post('/api/timeentries/clock-out')
      .set('Authorization', `Bearer ${token}`)
      .send({})
      .expect(201);
    expect(closed.body).toMatchObject({
      id: opened.body.id,
      clockIn: opened.body.clockIn,
      clockOut: expect.any(String),
    });
  });

  it('switches the project once with Team approval, audit, and one shared break', async () => {
    const employee = await fixture();
    const token = await login(ctx.http, employee.email);
    const auth = `Bearer ${token}`;
    const schedule = await ctx.prisma.workSchedule.create({
      data: {
        name: 'Short approval frame',
        frameStart: '00:00',
        frameEnd: '00:01',
      },
    });
    await ctx.prisma.employee.update({
      where: { id: employee.id },
      data: { workScheduleId: schedule.id },
    });
    const firstProject = await ctx.prisma.project.create({
      data: { code: 'FIRST', name: 'First project' },
    });
    const nextProject = await ctx.prisma.project.create({
      data: { code: 'NEXT', name: 'Next project' },
    });
    const order = await ctx.prisma.serviceOrder.create({
      data: { projectId: nextProject.id, orderNo: '01', title: 'Installation' },
    });
    await ctx.prisma.projectAssignment.create({
      data: { employeeId: employee.id, projectId: nextProject.id },
    });
    const before = await ctx.prisma.timeEntry.create({
      data: {
        employeeId: employee.id,
        source: 'Pwa',
        status: 'Open',
        approvalMode: 'Team',
        clockIn: new Date(Date.now() - 7 * 60 * 60_000),
        breakRules: [{ afterMinutes: 361, breakMinutes: 30 }],
        projectId: firstProject.id,
        activity: 'First activity',
      },
    });
    const switchProject = () =>
      ctx.http
        .post(`/api/timeentries/${before.id}/switch-project`)
        .set('Authorization', auth)
        .send({
          revision: before.revision,
          projectId: nextProject.id,
          serviceOrderId: order.id,
          activity: 'Fit the replacement',
        });
    const outcomes = await Promise.all([switchProject(), switchProject()]);
    expect(outcomes.map(({ status }) => status).sort()).toEqual([201, 409]);
    const { first, second } = outcomes.find(
      ({ status }) => status === 201,
    )!.body;
    expect(first).toMatchObject({
      id: before.id,
      projectId: firstProject.id,
      activity: 'First activity',
      requiresApproval: true,
      status: 'Pending',
      revision: 1,
      clockOut: second.clockIn,
    });
    expect(second).toMatchObject({
      status: 'Open',
      clockOut: null,
      approvalMode: 'Team',
      projectId: nextProject.id,
      serviceOrderId: order.id,
      activity: 'Fit the replacement',
      captureGroupId: first.captureGroupId,
    });
    expect(first.captureGroupId).toBeTruthy();
    await ctx.http
      .post('/api/timeentries/clock-out')
      .set('Authorization', auth)
      .send({ id: before.id, revision: before.revision })
      .expect(409);
    expect(
      await ctx.prisma.timeEntry.count({
        where: { employeeId: employee.id, clockOut: null, voidedAt: null },
      }),
    ).toBe(1);

    await ctx.http
      .post('/api/timeentries/clock-out')
      .set('Authorization', auth)
      .send({ id: second.id, revision: second.revision })
      .expect(201);
    const list = await ctx.http
      .get(`/api/timeentries?employeeId=${employee.id}`)
      .set('Authorization', auth)
      .expect(200);
    expect(list.body).toHaveLength(2);
    expect(list.body[0].summary.breakMinutes).toBeGreaterThan(0);
    expect(
      list.body[0].summary.breakMinutes + list.body[1].summary.breakMinutes,
    ).toBeCloseTo(30);
    expect(
      list.body[0].summary.netMinutes + list.body[1].summary.netMinutes,
    ).toBeCloseTo(390, 0);

    const events = await ctx.prisma.timeEntryAudit.findMany({
      where: { timeEntryId: { in: [first.id, second.id] } },
    });
    expect(events).toHaveLength(2);
    expect(events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          timeEntryId: first.id,
          actorId: employee.id,
          action: 'ProjectSwitched',
        }),
        expect.objectContaining({
          timeEntryId: second.id,
          actorId: employee.id,
          action: 'ProjectSwitchCreated',
        }),
      ]),
    );
  });

  it('validates Team switch ownership, direct web permission, and the active booking target', async () => {
    const employee = await fixture();
    const hr = await seedEmployee(ctx.prisma, {
      personalNo: 'HR-SWITCH',
      firstName: 'Hannah',
      lastName: 'Administrator',
      email: 'hr-switch@test.local',
      role: 'HRAdmin',
    });
    const auth = `Bearer ${await login(ctx.http, employee.email)}`;
    const hrAuth = `Bearer ${await login(ctx.http, hr.email)}`;
    const project = await ctx.prisma.project.create({
      data: { code: 'SWITCH', name: 'Switch target' },
    });
    const order = await ctx.prisma.serviceOrder.create({
      data: { projectId: project.id, orderNo: 'D', title: 'Delivery' },
    });
    const before = await ctx.prisma.timeEntry.create({
      data: {
        employeeId: employee.id,
        source: 'Pwa',
        status: 'Open',
        clockIn: new Date(Date.now() - 60_000),
      },
    });
    const switchProject = (authorization: string, serviceOrderId?: string) =>
      ctx.http
        .post(`/api/timeentries/${before.id}/switch-project`)
        .set('Authorization', authorization)
        .send({ revision: 0, projectId: project.id, serviceOrderId });
    await switchProject(auth, order.id).expect(403);
    await ctx.prisma.projectAssignment.createMany({
      data: [employee, hr].map(({ id }) => ({
        employeeId: id,
        projectId: project.id,
      })),
    });
    await switchProject(hrAuth, order.id).expect(403);
    await switchProject(auth).expect(400);
    await ctx.prisma.serviceOrder.update({
      where: { id: order.id },
      data: { isActive: false },
    });
    await switchProject(auth, order.id).expect(400);

    await ctx.prisma.employee.update({
      where: { id: employee.id },
      data: { allowWebTimeBooking: false },
    });
    const response = await switchProject(auth).expect(403);
    expect(response.body.code).toBe('WEB_TIME_BOOKING_DISABLED');
    expect(
      await ctx.prisma.timeEntry.findMany({
        where: { employeeId: employee.id },
      }),
    ).toEqual([before]);
    expect(await ctx.prisma.timeEntryAudit.count()).toBe(0);
  });

  it('clock-out without an open entry returns 404', async () => {
    const e = await fixture();
    const token = await login(ctx.http, e.email);
    await ctx.http
      .post('/api/timeentries/clock-out')
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeId: e.id })
      .expect(404);
  });

  it('list respects the from/to date window', async () => {
    const e = await fixture();
    const token = await login(ctx.http, e.email);
    const old = new Date('2020-01-01T08:00:00Z');
    const oldEnd = new Date('2020-01-01T16:00:00Z');
    const recent = new Date(Date.now() - 60 * 60 * 1000);
    const recentEnd = new Date();
    await ctx.prisma.timeEntry.createMany({
      data: [
        {
          employeeId: e.id,
          clockIn: old,
          clockOut: oldEnd,
          status: 'Approved',
        },
        {
          employeeId: e.id,
          clockIn: recent,
          clockOut: recentEnd,
          status: 'Approved',
        },
      ],
    });
    const all = await ctx.http
      .get(`/api/timeentries?employeeId=${e.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(all.body.length).toBe(2);
    const onlyRecent = await ctx.http
      .get(`/api/timeentries?employeeId=${e.id}&from=2024-01-01T00:00:00.000Z`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(onlyRecent.body.length).toBe(1);
  });

  it('requires auth and ignores a spoofed employeeId in the request body', async () => {
    const owner = await fixture();
    const other = await seedEmployee(ctx.prisma, {
      personalNo: '1002',
      firstName: 'Other',
      lastName: 'Employee',
      email: 'other@test.local',
    });
    await ctx.http
      .post('/api/timeentries/clock-in')
      .send({ employeeId: owner.id })
      .expect(401);

    const token = await login(ctx.http, owner.email);
    const created = await ctx.http
      .post('/api/timeentries/clock-in')
      .set('Authorization', `Bearer ${token}`)
      .send({ employeeId: other.id })
      .expect(201);
    expect(created.body.employeeId).toBe(owner.id);

    const otherToken = await login(ctx.http, other.email);
    await ctx.http
      .get(`/api/timeentries?employeeId=${owner.id}`)
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(403);
  });
});
