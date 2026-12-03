import { createHash } from 'node:crypto';
import { listEligibleTerminalActivities } from '../../../api/src/app/terminals/terminal-activity-selection';
import type { KioskActivityProjectDto } from '../../../api/src/app/terminals/terminal-auth.dto';
import {
  createTestApp,
  login,
  seedEmployee,
  seedProject,
  type TestContext,
} from '../support/test-app';

jest.mock('../../../api/src/app/terminals/terminal-activity-selection', () => {
  const eligibility = jest.requireActual<
    typeof import('../../../api/src/app/terminals/terminal-activity-selection')
  >('../../../api/src/app/terminals/terminal-activity-selection');
  return {
    ...eligibility,
    listEligibleTerminalActivities: jest.fn(
      eligibility.listEligibleTerminalActivities,
    ),
  };
});

describe('Device- and grant-bound terminal activity state', () => {
  let ctx: TestContext;
  const kiosk = '/api/terminals/kiosk';
  const empty = {
    enabled: true,
    projects: [],
    activities: [],
    selectedActivityId: null,
  };

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });
  beforeEach(async () => {
    await ctx.reset();
  });

  async function pair(terminalId: string, hrToken: string) {
    const pairing = await ctx.http
      .post(`/api/terminals/${terminalId}/pairing`)
      .auth(hrToken, { type: 'bearer' })
      .expect(201);
    const paired = await ctx.http
      .post('/api/terminals/pair')
      .send({ pairingCode: pairing.body.pairingCode })
      .expect(201);
    return paired.body.deviceToken as string;
  }

  async function terminal(hrToken: string, enabled?: boolean) {
    const created = await ctx.http
      .post('/api/terminals')
      .auth(hrToken, { type: 'bearer' })
      .send({
        name: 'Synthetic activity terminal',
        displayText: 'Synthetic kiosk',
        locationLabel: 'Synthetic reception',
        timeZone: 'Europe/Berlin',
        enforceGeofence: false,
        isActive: true,
        allowedAuthMethods: ['QR', 'PIN'],
        ...(enabled === undefined ? {} : { activitySelectionEnabled: enabled }),
      })
      .expect(201);
    const terminalId = created.body.id as string;
    return { terminalId, device: await pair(terminalId, hrToken) };
  }

  async function worker(hrToken: string, personalNo: string) {
    const employee = await seedEmployee(ctx.prisma, {
      personalNo,
      firstName: 'Test',
      lastName: 'Worker',
      email: `worker-${personalNo}@activity-state.test`,
    });
    const reset = await ctx.http
      .post(`/api/employees/${employee.id}/terminal-credentials/pin/reset`)
      .auth(hrToken, { type: 'bearer' })
      .send({})
      .expect(201);
    return { id: employee.id, personalNo, pin: reset.body.pin as string };
  }

  async function fixture(enabled = true) {
    const hr = await seedEmployee(ctx.prisma, {
      personalNo: 'ACTIVITY-HR',
      firstName: 'Test',
      lastName: 'Admin',
      email: 'hr@activity-state.test',
      role: 'HRAdmin',
    });
    const hrToken = await login(ctx.http, hr.email);
    return {
      hrToken,
      worker: await worker(hrToken, '000031'),
      ...(await terminal(hrToken, enabled ? true : undefined)),
    };
  }

  const challenge = (device: string) =>
    ctx.http.post(`${kiosk}/challenge`).auth(device, { type: 'bearer' });

  function identify(
    device: string,
    payload: string,
    personalNo: string,
    pin: string,
  ) {
    return ctx.http
      .post(`${kiosk}/identify`)
      .auth(device, { type: 'bearer' })
      .send({ method: 'PIN', challengePayload: payload, personalNo, pin });
  }

  async function grant(
    device: string,
    employee: { personalNo: string; pin: string },
  ) {
    const issued = await challenge(device).expect(201);
    const found = await identify(
      device,
      issued.body.payload,
      employee.personalNo,
      employee.pin,
    ).expect(201);
    return found.body.grant as string;
  }

  function state(
    device: string,
    grantToken: string,
    extra: Record<string, unknown> = {},
  ) {
    return ctx.http
      .post(`${kiosk}/activity-state`)
      .auth(device, { type: 'bearer' })
      .send({ grant: grantToken, ...extra });
  }

  function book(device: string, grantToken: string, activityId?: string) {
    return ctx.http
      .post(`${kiosk}/book`)
      .auth(device, { type: 'bearer' })
      .send({ grant: grantToken, action: 'clock-in', activityId });
  }

  function projectOption(
    project: Pick<KioskActivityProjectDto, 'id' | 'code' | 'name'>,
    unavailableReason: KioskActivityProjectDto['unavailableReason'] = null,
  ): KioskActivityProjectDto {
    return {
      id: project.id,
      code: project.code,
      name: project.name,
      unavailableReason,
    };
  }

  async function catalog(
    employeeId: string,
    code: string,
    options: {
      projectName?: string;
      activityName?: string;
      projectActive?: boolean;
      activityActive?: boolean;
      orderActive?: boolean;
      assigned?: boolean;
    } = {},
  ) {
    const {
      projectName = `Project ${code}`,
      activityName = `Activity ${code}`,
      projectActive,
      activityActive,
      orderActive,
      assigned = true,
    } = options;
    const project = await seedProject(ctx.prisma, {
      code,
      name: projectName,
      isActive: projectActive,
      assigneeIds: assigned ? [employeeId] : [],
      serviceOrders:
        orderActive === undefined
          ? []
          : [
              {
                orderNo: 'ORDER-1',
                title: 'Synthetic service order',
                isActive: orderActive,
              },
            ],
    });
    const activity = await ctx.prisma.activity.create({
      data: {
        projectId: project.id,
        name: activityName,
        isActive: activityActive,
      },
    });
    return {
      project,
      activity,
      dto: {
        id: activity.id,
        name: activity.name,
        projectId: project.id,
        projectName: project.name,
        projectCode: project.code,
      },
    };
  }

  const remember = (employeeId: string, activityId: string) =>
    ctx.prisma.employee.update({
      where: { id: employeeId },
      data: { lastTerminalActivityId: activityId },
    });

  function expectNoActivityState(body: Record<string, unknown>) {
    expect(body).not.toHaveProperty('projects');
    expect(body).not.toHaveProperty('activities');
    expect(body).not.toHaveProperty('selectedActivityId');
  }

  it('lists active assigned projects by code, including unavailable projects, without allowing unavailable bookings', async () => {
    const f = await fixture();
    const labels = {
      projectName: 'Synthetic shared project name',
      activityName: 'Synthetic shared activity name',
    };
    const preferred = await catalog(f.worker.id, 'NO-ORDERS', labels);
    const secondEligible = await catalog(f.worker.id, 'SECOND', labels);
    const inactiveOrder = await catalog(f.worker.id, 'INACTIVE-ORDER', {
      orderActive: false,
    });
    const noActivity = await seedProject(ctx.prisma, {
      code: 'NO-ACTIVITY',
      assigneeIds: [f.worker.id],
    });
    const inactiveActivity = await catalog(f.worker.id, 'INACTIVE-ACTIVITY', {
      activityActive: false,
    });
    await catalog(f.worker.id, 'INACTIVE-PROJECT', { projectActive: false });
    await catalog(f.worker.id, 'UNASSIGNED', { assigned: false });
    const activeOrder = await catalog(f.worker.id, 'ACTIVE-ORDER', {
      orderActive: true,
    });
    const archived = await catalog(f.worker.id, 'ARCHIVED-CUSTOMER');
    await ctx.prisma.project.update({
      where: { id: archived.project.id },
      data: {
        customer: { create: { name: 'Archived Customer', isActive: false } },
      },
    });
    await remember(f.worker.id, preferred.activity.id);

    const token = await grant(f.device, f.worker);
    const response = await state(f.device, token).expect(200);
    expect(response.headers['cache-control']).toContain('no-store');
    expect(response.body).toEqual({
      enabled: true,
      projects: expect.arrayContaining([
        projectOption(preferred.project),
        projectOption(secondEligible.project),
        projectOption(inactiveOrder.project, 'SERVICE_ORDERS'),
        projectOption(noActivity, 'NO_ACTIVE_ACTIVITIES'),
        projectOption(inactiveActivity.project, 'NO_ACTIVE_ACTIVITIES'),
        projectOption(activeOrder.project, 'SERVICE_ORDERS'),
        projectOption(archived.project, 'ARCHIVED_CUSTOMER'),
      ]),
      activities: expect.arrayContaining([preferred.dto, secondEligible.dto]),
      selectedActivityId: preferred.activity.id,
    });
    expect(response.body.projects).toHaveLength(7);
    expect(response.body.activities).toHaveLength(2);

    const blocked = await book(f.device, token, activeOrder.activity.id).expect(
      409,
    );
    expect(blocked.body.code).toBe('TERMINAL_ACTIVITY_UNAVAILABLE');
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
    expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(0);
    expect(
      (await ctx.prisma.terminalBookingGrant.findFirstOrThrow()).consumedAt,
    ).toBeNull();
  });

  it('immediately drops a remembered choice when catalog eligibility changes, even on the same grant', async () => {
    const f = await fixture();
    const { project, activity, dto } = await catalog(f.worker.id, 'LIVE');
    await remember(f.worker.id, activity.id);
    const token = await grant(f.device, f.worker);
    const read = async () => (await state(f.device, token).expect(200)).body;
    const offered = {
      enabled: true,
      projects: [projectOption(project)],
      activities: [dto],
      selectedActivityId: activity.id,
    };
    expect(await read()).toEqual(offered);

    await ctx.prisma.activity.update({
      where: { id: activity.id },
      data: { isActive: false },
    });
    expect(await read()).toEqual({
      ...empty,
      projects: [projectOption(project, 'NO_ACTIVE_ACTIVITIES')],
    });
    await ctx.prisma.activity.update({
      where: { id: activity.id },
      data: { isActive: true },
    });

    await ctx.prisma.project.update({
      where: { id: project.id },
      data: { isActive: false },
    });
    expect(await read()).toEqual(empty);
    await ctx.prisma.project.update({
      where: { id: project.id },
      data: { isActive: true },
    });

    // A legacy mixed catalog remains blocked even if its order is inactive.
    const order = await ctx.prisma.serviceOrder.create({
      data: {
        projectId: project.id,
        orderNo: 'LEGACY',
        title: 'Inactive legacy order',
        isActive: false,
      },
    });
    expect(await read()).toEqual({
      ...empty,
      projects: [projectOption(project, 'SERVICE_ORDERS')],
    });
    await book(f.device, token, activity.id).expect(409);
    await ctx.prisma.serviceOrder.delete({ where: { id: order.id } });
    expect(await read()).toEqual(offered);

    await ctx.prisma.projectAssignment.deleteMany({
      where: { projectId: project.id, employeeId: f.worker.id },
    });
    expect(await read()).toEqual(empty);
  });

  it('offers no selection by default and honors a live terminal toggle without consuming the grant', async () => {
    const f = await fixture(false);
    const choice = await catalog(f.worker.id, 'DEFAULT-OFF');
    await remember(f.worker.id, choice.activity.id);
    const token = await grant(f.device, f.worker);
    const read = async () => (await state(f.device, token).expect(200)).body;
    expect(await read()).toEqual({ ...empty, enabled: false });
    await ctx.http
      .put(`/api/terminals/${f.terminalId}`)
      .auth(f.hrToken, { type: 'bearer' })
      .send({ activitySelectionEnabled: true })
      .expect(200);
    expect(await read()).toEqual({
      enabled: true,
      projects: [projectOption(choice.project)],
      activities: [choice.dto],
      selectedActivityId: choice.activity.id,
    });
    const receipt = await book(f.device, token).expect(201);
    expect((await book(f.device, token).expect(201)).body).toEqual(
      receipt.body,
    );
    expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toMatchObject({
      employeeId: f.worker.id,
      projectId: null,
      activityId: null,
    });
    expectNoActivityState((await state(f.device, token).expect(409)).body);
  });

  it('does not expose activity state to display, challenge, invalid PIN or a different device', async () => {
    const f = await fixture();
    const choice = await catalog(f.worker.id, 'PRIVATE');
    await remember(f.worker.id, choice.activity.id);
    const foreign = await terminal(f.hrToken, true);
    const qr = await ctx.http
      .get(kiosk)
      .auth(f.device, { type: 'bearer' })
      .expect(200);
    const issued = await challenge(f.device).expect(201);
    const wrongPin = `${f.worker.pin[0] === '0' ? '1' : '0'}${f.worker.pin.slice(1)}`;
    const invalid = await identify(
      f.device,
      issued.body.payload,
      f.worker.personalNo,
      wrongPin,
    ).expect(401);
    const token = await grant(f.device, f.worker);
    const noDevice = await ctx.http
      .post(`${kiosk}/activity-state`)
      .send({ grant: token })
      .expect(401);
    const grantAsDevice = await state(token, token).expect(401);
    const noGrant = await ctx.http
      .post(`${kiosk}/activity-state`)
      .auth(f.device, { type: 'bearer' })
      .send({})
      .expect(400);
    const invalidGrant = await state(f.device, issued.body.payload).expect(409);
    const foreignDevice = await state(foreign.device, token).expect(409);
    const replacement = await pair(f.terminalId, f.hrToken);
    const wrongPairing = await state(replacement, token).expect(409);
    const revokedPairing = await state(f.device, token).expect(401);

    for (const response of [
      qr,
      issued,
      invalid,
      noDevice,
      grantAsDevice,
      noGrant,
      invalidGrant,
      foreignDevice,
      wrongPairing,
      revokedPairing,
    ]) {
      expectNoActivityState(response.body);
      expect(JSON.stringify(response.body)).not.toContain(choice.activity.id);
      expect(JSON.stringify(response.body)).not.toContain(choice.activity.name);
    }
  });

  it('uses only the grant employee even if another employee is supplied in the request', async () => {
    const f = await fixture();
    const other = await worker(f.hrToken, '000032');
    const own = await catalog(f.worker.id, 'OWN');
    const foreign = await catalog(other.id, 'FOREIGN');
    await remember(f.worker.id, own.activity.id);
    await remember(other.id, foreign.activity.id);
    const first = await grant(f.device, f.worker);
    const second = await grant(f.device, other);

    expect(
      (
        await state(f.device, first, {
          employeeId: other.id,
          personalNo: other.personalNo,
        }).expect(200)
      ).body,
    ).toEqual({
      enabled: true,
      projects: [projectOption(own.project)],
      activities: [own.dto],
      selectedActivityId: own.activity.id,
    });
    expect((await state(f.device, second).expect(200)).body).toEqual({
      enabled: true,
      projects: [projectOption(foreign.project)],
      activities: [foreign.dto],
      selectedActivityId: foreign.activity.id,
    });
  });

  it('rejects both expired grants and an unread grant revoked by a PIN reset', async () => {
    const f = await fixture();
    const choice = await catalog(f.worker.id, 'REVOKED');
    await remember(f.worker.id, choice.activity.id);
    const expired = await grant(f.device, f.worker);
    await ctx.prisma.terminalBookingGrant.update({
      where: { tokenHash: createHash('sha256').update(expired).digest('hex') },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    expectNoActivityState((await state(f.device, expired).expect(409)).body);

    const revoked = await grant(f.device, f.worker);
    await ctx.http
      .post(`/api/employees/${f.worker.id}/terminal-credentials/pin/reset`)
      .auth(f.hrToken, { type: 'bearer' })
      .send({})
      .expect(201);
    expectNoActivityState((await state(f.device, revoked).expect(409)).body);
  });

  it('keeps the same grant usable for basic clock-in if the optional catalog cannot be loaded', async () => {
    const f = await fixture();
    const choice = await catalog(f.worker.id, 'UNAVAILABLE');
    await remember(f.worker.id, choice.activity.id);
    const token = await grant(f.device, f.worker);
    jest
      .mocked(listEligibleTerminalActivities)
      .mockRejectedValueOnce(new Error('Synthetic catalog outage'));

    const failure = await state(f.device, token).expect(500);
    expectNoActivityState(failure.body);
    expect(JSON.stringify(failure.body)).not.toContain(
      'Synthetic catalog outage',
    );
    expect(
      (await ctx.prisma.terminalBookingGrant.findFirstOrThrow()).consumedAt,
    ).toBeNull();
    await book(f.device, token).expect(201);
    expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toMatchObject({
      employeeId: f.worker.id,
      projectId: null,
      activityId: null,
    });
  });
});
