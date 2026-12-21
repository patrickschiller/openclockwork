import { createHash, randomUUID } from 'node:crypto';
import {
  createTestApp,
  login,
  seedEmployee,
  seedProject,
  type TestContext,
} from '../support/test-app';

describe('Authenticated terminal activity choice and switch', () => {
  const kiosk = '/api/terminals/kiosk';
  const day = '2026-11-23';
  const at = (time: string) =>
    new Date(`${day}T${time.length === 5 ? `${time}:00` : time}+01:00`);
  const coordinates = {
    latitude: 49.7913,
    longitude: 9.9534,
    accuracyMeters: 8,
  };
  const position = () => ({
    ...coordinates,
    positionTimestamp: new Date().toISOString(),
  });
  const breakRules = [{ afterMinutes: 360, breakMinutes: 30 }];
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
  afterEach(() => {
    jest.useRealTimers();
  });

  function setTime(time: string) {
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'setInterval', 'setTimeout'],
    });
    jest.setSystemTime(at(time));
  }

  async function terminal(
    hrToken: string,
    { enabled = true, geofenced = false } = {},
  ) {
    const created = await ctx.http
      .post('/api/terminals')
      .auth(hrToken, { type: 'bearer' })
      .send({
        name: enabled ? 'Activity switch kiosk' : 'Plain clock-out kiosk',
        displayText: 'Synthetic kiosk',
        locationLabel: 'Synthetic location',
        timeZone: 'Europe/Berlin',
        enforceGeofence: geofenced,
        isActive: true,
        allowedAuthMethods: ['QR', 'PIN'],
        activitySelectionEnabled: enabled,
        ...(geofenced
          ? {
              latitude: coordinates.latitude,
              longitude: coordinates.longitude,
              radiusMeters: 100,
              maxAccuracyMeters: 50,
            }
          : {}),
      })
      .expect(201);
    const terminalId = created.body.id as string;
    const pairing = await ctx.http
      .post(`/api/terminals/${terminalId}/pairing`)
      .auth(hrToken, { type: 'bearer' })
      .expect(201);
    const paired = await ctx.http
      .post('/api/terminals/pair')
      .send({ pairingCode: pairing.body.pairingCode })
      .expect(201);
    return { terminalId, deviceToken: paired.body.deviceToken as string };
  }

  async function fixture(options: Parameters<typeof terminal>[1] = {}) {
    const hr = await seedEmployee(ctx.prisma, {
      personalNo: 'ACTIVITY-SWITCH-HR',
      firstName: 'Test',
      lastName: 'Admin',
      email: 'hr@activity-switch.test',
      role: 'HRAdmin',
    });
    const schedule = await ctx.prisma.workSchedule.create({
      data: {
        name: 'Synthetic shift policy',
        frameStart: '07:00',
        frameEnd: '23:00',
        breakRules,
      },
    });
    const employee = await seedEmployee(ctx.prisma, {
      personalNo: '000039',
      firstName: 'Test',
      lastName: 'Worker',
      email: 'worker@activity-switch.test',
      workScheduleId: schedule.id,
    });
    const hrToken = await login(ctx.http, hr.email);
    const pin = await ctx.http
      .post(`/api/employees/${employee.id}/terminal-credentials/pin/reset`)
      .auth(hrToken, { type: 'bearer' })
      .send({})
      .expect(201);
    return {
      hr,
      employee,
      hrToken,
      schedule,
      pin: pin.body.pin as string,
      ...(await terminal(hrToken, options)),
    };
  }

  async function catalog(employeeId: string, code: string) {
    const project = await seedProject(ctx.prisma, {
      code,
      assigneeIds: [employeeId],
    });
    return ctx.prisma.activity.create({
      data: { name: `Activity ${code}`, projectId: project.id },
    });
  }

  function identify(
    f: Awaited<ReturnType<typeof fixture>>,
    challengePayload: string,
  ) {
    return ctx.http
      .post(`${kiosk}/identify`)
      .auth(f.deviceToken, { type: 'bearer' })
      .send({
        method: 'PIN',
        personalNo: f.employee.personalNo,
        pin: f.pin,
        challengePayload,
      });
  }

  async function grant(f: Awaited<ReturnType<typeof fixture>>) {
    const challenge = await ctx.http
      .post(`${kiosk}/challenge`)
      .auth(f.deviceToken, { type: 'bearer' })
      .expect(201);
    const challengePayload = challenge.body.payload as string;
    const identified = await identify(f, challengePayload).expect(201);
    return {
      challengePayload,
      ...(identified.body as {
        grant: string;
        action: 'clock-in' | 'clock-out';
        pauseAction?: 'pause-start' | 'pause-end';
      }),
    };
  }

  function activity(
    device: string,
    token: string,
    activityId: unknown,
    extra: Record<string, unknown> = {},
  ) {
    return ctx.http
      .post(`${kiosk}/activity`)
      .auth(device, { type: 'bearer' })
      .send({ grant: token, activityId, ...extra });
  }

  function book(
    device: string,
    token: string,
    action: 'clock-in' | 'clock-out' | 'pause-start' | 'pause-end',
    extra: Record<string, unknown> = {},
  ) {
    return ctx.http
      .post(`${kiosk}/book`)
      .auth(device, { type: 'bearer' })
      .send({ grant: token, action, ...extra });
  }

  function activityState(device: string, token: string) {
    return ctx.http
      .post(`${kiosk}/activity-state`)
      .auth(device, { type: 'bearer' })
      .send({ grant: token })
      .expect(200);
  }

  async function remembered(employeeId: string) {
    return (
      await ctx.prisma.employee.findUniqueOrThrow({
        where: { id: employeeId },
        select: { lastTerminalActivityId: true },
      })
    ).lastTerminalActivityId;
  }

  function storedGrant(token: string) {
    return ctx.prisma.terminalBookingGrant.findUniqueOrThrow({
      where: { tokenHash: createHash('sha256').update(token).digest('hex') },
    });
  }

  const output = (
    token: string,
    permission: string,
    quantity: unknown,
    extra: object = {},
  ) =>
    ctx.http
      .post(`${kiosk}/quantity`)
      .auth(token, { type: 'bearer' })
      .send({ permission, quantity, ...extra });

  const enableOutput = (token: string, enabled: boolean) =>
    ctx.http
      .put('/api/projects/quantity-settings')
      .auth(token, { type: 'bearer' })
      .send({ enabled })
      .expect(200);

  async function startWithOutput({
    enabled = true,
    unit = 'Wagen' as string | null,
  } = {}) {
    setTime('08:00');
    const f = await fixture();
    const first = await catalog(f.employee.id, 'SORT');
    await ctx.prisma.activity.update({
      where: { id: first.id },
      data: { quantityUnit: unit },
    });
    if (enabled) await enableOutput(f.hrToken, true);
    const opening = await grant(f);
    const { body } = await book(f.deviceToken, opening.grant, 'clock-in', {
      activityId: first.id,
    }).expect(201);
    expect(body).not.toHaveProperty('quantityPrompt');
    setTime('09:00');
    // Administrative actions below need a new session after the hour-long shift.
    return { ...f, first, hrToken: await login(ctx.http, f.hr.email) };
  }

  it('immediately switches, accepts one output only for the previous segment, then offers the final segment after the one-tap stop', async () => {
    const f = await startWithOutput();
    const second = await catalog(f.employee.id, 'PACK');
    await ctx.prisma.activity.update({
      where: { id: second.id },
      data: { quantityUnit: 'Kisten' },
    });
    const same = await grant(f);
    expect(
      (await activity(f.deviceToken, same.grant, f.first.id).expect(200)).body,
    ).toEqual({ outcome: 'unchanged' });
    const move = await grant(f);
    const switched = await activity(
      f.deviceToken,
      move.grant,
      second.id,
    ).expect(200);
    expect(switched.headers['cache-control']).toBe('no-store');
    expect(switched.body).toEqual({
      outcome: 'switched',
      quantityPrompt: {
        activity: 'Activity SORT',
        unit: 'Wagen',
        clockIn: at('08:00').toISOString(),
        clockOut: at('09:00').toISOString(),
        expiresAt: at('09:00:30').toISOString(),
        permission: expect.stringMatching(/^octq_/),
      },
    });
    const { permission } = switched.body.quantityPrompt;
    const entries = () =>
      ctx.prisma.timeEntry.findMany({ orderBy: { clockIn: 'asc' } });
    const [closed, running] = await entries();
    expect(closed).toMatchObject({
      quantity: null,
      clockOut: at('09:00'),
      status: 'Approved',
    });
    expect(running).toMatchObject({
      quantity: null,
      clockIn: closed.clockOut,
      clockOut: null,
    });
    const other = await terminal(f.hrToken);
    await output(other.deviceToken, permission, 7).expect(409);
    await output(f.hrToken, permission, 7).expect(401);
    await output(f.deviceToken, move.grant, 7).expect(400);
    await book(f.deviceToken, permission, 'clock-out').expect(409);
    for (const n of [undefined, 0, -1, '', true, '3', 1.2, 2147483648])
      await output(f.deviceToken, permission, n).expect(400);
    for (const extra of [
      { quantityUnit: 'Cases' },
      { timeEntryId: running.id },
      { activityId: second.id },
    ])
      await output(f.deviceToken, permission, 5, extra).expect(400);
    expect(await entries()).toEqual([closed, running]);
    setTime('09:00:29');
    const attempts = await Promise.all([
      output(f.deviceToken, permission, 36),
      output(f.deviceToken, permission, 36),
    ]);
    expect(attempts.map((r) => r.status).sort()).toEqual([204, 409]);
    const [saved, stillRunning] = await entries();
    expect(saved).toMatchObject({
      id: closed.id,
      clockIn: closed.clockIn,
      clockOut: closed.clockOut,
      status: closed.status,
      quantity: 36,
      quantityUnit: 'Wagen',
      revision: closed.revision + 1,
    });
    expect(stillRunning).toEqual(running);
    setTime('10:00');
    const stop = await grant(f);
    const result = await book(f.deviceToken, stop.grant, 'clock-out').expect(
      201,
    );
    expect(result.body).toMatchObject({
      action: 'clock-out',
      quantityPrompt: {
        activity: 'Activity PACK',
        unit: 'Kisten',
        clockIn: at('09:00').toISOString(),
        clockOut: at('10:00').toISOString(),
      },
    });
    expect((await entries())[1]).toMatchObject({
      quantity: null,
      clockOut: at('10:00'),
    });
    // A replay of the receipt must never reissue an output permission.
    const replay = await book(f.deviceToken, stop.grant, 'clock-out').expect(
      201,
    );
    expect(replay.body.receiptId).toBe(result.body.receiptId);
    expect(replay.body).not.toHaveProperty('quantityPrompt');
    const finalPermission = result.body.quantityPrompt.permission;
    await output(f.deviceToken, finalPermission, 10).expect(204);
    await output(f.deviceToken, finalPermission, 12).expect(409);
    const [earlier, last] = await entries();
    expect(earlier).toEqual(saved);
    expect(last).toMatchObject({
      id: running.id,
      quantity: 10,
      quantityUnit: 'Kisten',
      clockOut: at('10:00'),
    });
    const events = await ctx.prisma.terminalAuditEvent.findMany({
      where: { event: 'QuantityAccepted' },
    });
    expect(events).toHaveLength(2);
    expect(
      JSON.stringify(events, (_key, v) =>
        typeof v === 'bigint' ? v.toString() : v,
      ),
    ).not.toMatch(/octq_|"quantity":|Wagen|Kisten/);
  });

  it.each(['disabled', 'no unit', 'no terminal selection'])(
    'keeps clock-out prompt-free for %s',
    async (reason) => {
      const f = await startWithOutput({
        enabled: reason !== 'disabled',
        unit: reason === 'no unit' ? null : 'Wagen',
      });
      const target =
        reason === 'no terminal selection'
          ? { ...f, ...(await terminal(f.hrToken, { enabled: false })) }
          : f;
      const stop = await grant(target);
      const { body } = await book(
        target.deviceToken,
        stop.grant,
        'clock-out',
      ).expect(201);
      expect(body).not.toHaveProperty('quantityPrompt');
      await output(target.deviceToken, 'octq_' + 'x'.repeat(43), 2).expect(409);
      expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toMatchObject({
        quantity: null,
        clockOut: at('09:00'),
      });
    },
  );

  it.each([
    'skipped',
    'expired',
    'another PIN session',
    'changed unit',
    'edited entry',
    'PIN reset',
    'turned off then on',
  ])(
    'never rolls back attendance or accepts a stale permission: %s',
    async (reason) => {
      const f = await startWithOutput();
      const stop = await grant(f);
      const { body } = await book(
        f.deviceToken,
        stop.grant,
        'clock-out',
      ).expect(201);
      const permission = body.quantityPrompt.permission;
      const closed = await ctx.prisma.timeEntry.findFirstOrThrow();
      if (reason === 'skipped')
        await output(f.deviceToken, permission, null).expect(204);
      if (reason === 'expired') setTime('09:00:30');
      if (reason === 'another PIN session') await grant(f);
      if (reason === 'changed unit')
        await ctx.prisma.activity.update({
          where: { id: f.first.id },
          data: { quantityUnit: 'Körbe' },
        });
      if (reason === 'edited entry')
        await ctx.prisma.timeEntry.update({
          where: { id: closed.id },
          data: {
            revision: { increment: 1 },
            quantity: 17,
            quantityUnit: 'Wagen',
          },
        });
      if (reason === 'PIN reset')
        await ctx.http
          .post(
            `/api/employees/${f.employee.id}/terminal-credentials/pin/reset`,
          )
          .auth(f.hrToken, { type: 'bearer' })
          .send({})
          .expect(201);
      if (reason === 'turned off then on') {
        await enableOutput(f.hrToken, false);
        await enableOutput(f.hrToken, true);
      }
      await output(f.deviceToken, permission, 8).expect(409);
      expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toMatchObject({
        id: closed.id,
        clockIn: at('08:00'),
        clockOut: at('09:00'),
        status: closed.status,
        quantity: reason === 'edited entry' ? 17 : null,
      });
    },
  );

  it('remembers a no-entry choice without clocking in and keeps physical booking separate', async () => {
    setTime('08:00');
    const f = await fixture();
    const other = await terminal(f.hrToken, { enabled: false });
    const chosen = await catalog(f.employee.id, 'REMEMBERED');
    const session = await grant(f);
    const siblingGrant = await identify(f, session.challengePayload).expect(
      201,
    );

    await ctx.http
      .post(`${kiosk}/activity`)
      .send({ grant: session.grant, activityId: chosen.id })
      .expect(401);
    await activity(f.hrToken, session.grant, chosen.id).expect(401);
    await activity(other.deviceToken, session.grant, chosen.id).expect(409);
    for (const invalid of [undefined, null, 'not a UUID', [chosen.id]]) {
      await activity(f.deviceToken, session.grant, invalid).expect(400);
    }
    expect(await remembered(f.employee.id)).toBeNull();

    const result = await activity(
      f.deviceToken,
      session.grant,
      chosen.id,
    ).expect(200);
    expect(result.body).toEqual({ outcome: 'remembered' });
    expect(result.headers['cache-control']).toContain('no-store');
    expect(await remembered(f.employee.id)).toBe(chosen.id);
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
    expect((await storedGrant(session.grant)).consumedAt).toEqual(at('08:00'));
    const replay = await activity(
      f.deviceToken,
      session.grant,
      chosen.id,
    ).expect(409);
    expect(replay.body.code).toBe('TERMINAL_GRANT_CONSUMED');
    const siblingReplay = await book(
      f.deviceToken,
      siblingGrant.body.grant,
      'clock-in',
    ).expect(409);
    expect(siblingReplay.body.code).toBe('TERMINAL_CHALLENGE_REPLAYED');

    const next = await grant(f);
    expect(next.action).toBe('clock-in');
    const preference = await activityState(f.deviceToken, next.grant);
    expect(preference.body.selectedActivityId).toBe(chosen.id);
    await book(f.deviceToken, next.grant, 'clock-in').expect(201);
    setTime('09:00');
    const stop = await grant(f);
    expect(stop.action).toBe('clock-out');
    // Clock-out never requires choosing or even loading activities first.
    const receipt = await book(f.deviceToken, stop.grant, 'clock-out').expect(
      201,
    );
    expect(receipt.body).toMatchObject({
      action: 'clock-out',
      bookedAt: at('09:00').toISOString(),
    });
    expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toMatchObject({
      clockIn: at('08:00'),
      clockOut: at('09:00'),
      terminalId: f.terminalId,
      clockOutTerminalId: f.terminalId,
      projectId: null,
      activityId: null,
      captureGroupId: null,
    });
    expect(await remembered(f.employee.id)).toBe(chosen.id);
  });

  it('allocates one 30-minute break across an eight-hour shift, even in filtered results, without copying GPS to a logical boundary', async () => {
    setTime('08:00');
    const f = await fixture({ geofenced: true });
    const plain = await terminal(f.hrToken, { enabled: false });
    const first = await catalog(f.employee.id, 'FIRST');
    const second = await catalog(f.employee.id, 'SECOND');
    await ctx.prisma.project.update({
      where: { id: second.projectId },
      data: { defaultBillable: true },
    });
    const accountPath = `/api/accounts/${f.employee.id}`;
    const emptyBalance = await ctx.http
      .get(accountPath)
      .auth(f.hrToken, { type: 'bearer' })
      .expect(200);

    const opening = await grant(f);
    expect(opening.action).toBe('clock-in');
    const choices = await activityState(f.deviceToken, opening.grant);
    expect(choices.body).toMatchObject({
      enabled: true,
      selectedActivityId: null,
      activities: expect.arrayContaining([
        expect.objectContaining({ id: first.id }),
        expect.objectContaining({ id: second.id }),
      ]),
    });
    const originalReceipt = await book(
      f.deviceToken,
      opening.grant,
      'clock-in',
      {
        activityId: first.id,
        ...position(),
      },
    ).expect(201);
    const original = await ctx.prisma.timeEntry.findFirstOrThrow();
    expect(
      (await book(f.deviceToken, opening.grant, 'clock-in').expect(201)).body,
    ).toEqual(originalReceipt.body);

    // A schedule change does not change the break snapshot already captured
    // for the attendance, even on segments created after the change.
    await ctx.prisma.workSchedule.update({
      where: { id: f.schedule.id },
      data: { breakRules: [] },
    });
    setTime('12:00');
    const session = await grant(f);
    expect(session.action).toBe('clock-out');
    const switchingChoices = await activityState(f.deviceToken, session.grant);
    expect(switchingChoices.body).toMatchObject({
      selectedActivityId: first.id,
      activities: expect.arrayContaining([
        expect.objectContaining({ id: second.id }),
      ]),
    });
    await activity(f.deviceToken, session.grant, second.id).expect(400);
    await activity(f.deviceToken, session.grant, second.id, {
      ...position(),
      latitude: 50.1,
    }).expect(403);
    expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toEqual(original);
    expect((await storedGrant(session.grant)).consumedAt).toBeNull();

    const switched = await activity(f.deviceToken, session.grant, second.id, {
      ...position(),
      employeeId: randomUUID(),
      projectId: randomUUID(),
      serviceOrderId: randomUUID(),
      clockIn: at('11:00').toISOString(),
      billable: false,
    }).expect(200);
    expect(switched.body).toEqual({ outcome: 'switched' });
    const [start, open] = await ctx.prisma.timeEntry.findMany({
      orderBy: { clockIn: 'asc' },
    });
    expect(start).toMatchObject({
      id: original.id,
      employeeId: f.employee.id,
      clockIn: at('08:00'),
      clockOut: at('12:00'),
      revision: original.revision + 1,
      activityId: first.id,
      projectId: first.projectId,
      terminalId: f.terminalId,
      clockInChallengeId: original.clockInChallengeId,
      latitude: original.latitude,
      longitude: original.longitude,
      positionTimestamp: at('08:00'),
      status: 'Approved',
      requiresApproval: false,
      breakRules,
    });
    expect(Number(start.latitude)).toBeCloseTo(coordinates.latitude);
    expect(Number(start.longitude)).toBeCloseTo(coordinates.longitude);
    expect(start.captureGroupId).toEqual(expect.any(String));
    expect(start).toMatchObject({
      clockOutTerminalId: null,
      clockOutChallengeId: null,
      clockOutLatitude: null,
      clockOutLongitude: null,
      clockOutPositionTimestamp: null,
      clockOutTerminalLocationLabel: null,
    });
    expect(open).toMatchObject({
      employeeId: f.employee.id,
      captureGroupId: start.captureGroupId,
      clockIn: start.clockOut,
      clockOut: null,
      status: 'Open',
      source: 'Terminal',
      approvalMode: 'Team',
      activityId: second.id,
      projectId: second.projectId,
      serviceOrderId: null,
      billable: true,
      breakRules,
      latitude: null,
      longitude: null,
      positionTimestamp: null,
      terminalId: null,
      clockInChallengeId: null,
      terminalLocationLabel: null,
    });
    expect(await remembered(f.employee.id)).toBe(second.id);

    const audit = await ctx.prisma.terminalAuditEvent.findFirstOrThrow({
      where: { event: 'ActivitySelectionAccepted' },
    });
    expect(audit).toMatchObject({
      employeeId: f.employee.id,
      terminalId: f.terminalId,
      method: 'PIN',
      action: null,
      result: 'SUCCESS',
    });
    for (const secret of [
      session.grant,
      second.id,
      second.name,
      second.projectId,
    ])
      expect(audit.canonicalPayload).not.toContain(secret);
    expect(audit.canonicalPayload).not.toMatch(
      /latitude|longitude|accuracyMeters|positionTimestamp/,
    );

    setTime('16:00');
    const stopping = await grant({ ...f, ...plain });
    expect(stopping.action).toBe('clock-out');
    await book(plain.deviceToken, stopping.grant, 'clock-out').expect(201);
    const end = await ctx.prisma.timeEntry.findUniqueOrThrow({
      where: { id: open.id },
    });
    expect(end).toMatchObject({
      clockOut: at('16:00'),
      clockOutTerminalId: plain.terminalId,
      activityId: second.id,
      projectId: second.projectId,
      status: 'Approved',
      clockOutLatitude: null,
    });
    expect(end.clockOutChallengeId).toEqual(expect.any(String));
    expect(await ctx.prisma.timeEntry.count()).toBe(2);
    const physicalArrival =
      await ctx.prisma.terminalChallengeRedemption.findFirstOrThrow({
        where: { timeEntryId: original.id, action: 'clock-in' },
      });
    expect(physicalArrival).toMatchObject({
      challengeId: original.clockInChallengeId,
      action: 'clock-in',
      timeEntryId: original.id,
    });

    const reportToken = await login(ctx.http, f.hr.email);
    const finishedBalance = await ctx.http
      .get(accountPath)
      .auth(reportToken, { type: 'bearer' })
      .expect(200);
    expect(
      finishedBalance.body.overtimeMinutes - emptyBalance.body.overtimeMinutes,
    ).toBe(450);
    const report = await ctx.http
      .get('/api/reports/working-times')
      .auth(reportToken, { type: 'bearer' })
      .query({ from: day, to: day, employeeId: f.employee.id })
      .expect(200);
    expect(report.body.totals).toEqual({
      grossMinutes: 480,
      breakMinutes: 30,
      netMinutes: 450,
    });
    const summary = { grossMinutes: 240, breakMinutes: 15, netMinutes: 225 };
    for (const segment of [start, end]) {
      // An exact start filter hides the other segment from each time-entry
      // and ERP response, but not from the break allocation.
      const clockIn = segment.clockIn.toISOString();
      const filtered = await ctx.http
        .get('/api/timeentries')
        .auth(reportToken, { type: 'bearer' })
        .query({ employeeId: f.employee.id, from: clockIn, to: clockIn })
        .expect(200);
      expect(filtered.body).toEqual([
        expect.objectContaining({ id: segment.id, summary }),
      ]);
      const customer = await ctx.http
        .get(`/api/projects/${segment.projectId}/report`)
        .auth(reportToken, { type: 'bearer' })
        .query({ from: clockIn, to: clockIn })
        .expect(200);
      expect(customer.body.totalGrossMinutes).toBe(240);
      expect(customer.body.rows).toHaveLength(1);
      const erp = await ctx.http
        .get('/api/erp/timeentries')
        .set('X-API-Key', process.env.ERP_API_KEY ?? 'e2e-erp-key')
        .query({ from: clockIn, to: clockIn, pageSize: 1 })
        .expect(200);
      expect(erp.body).toEqual([
        expect.objectContaining({ id: segment.id, netMinutes: 225 }),
      ]);
    }
  });

  it('deducts a physical break once after a switch and rejects another switch while paused', async () => {
    setTime('08:00');
    const f = await fixture();
    await ctx.prisma.workSchedule.update({
      where: { id: f.schedule.id },
      data: {
        terminalRules: {
          startTimes: [],
          fixedBreaks: [],
          earlyStartMinutes: 0,
          breakStartToleranceMinutes: 0,
          breakEndToleranceMinutes: 0,
          shortBreakMinutes: 0,
        },
      },
    });
    const first = await catalog(f.employee.id, 'BEFORE-PAUSE');
    const second = await catalog(f.employee.id, 'AFTER-SWITCH');
    await book(f.deviceToken, (await grant(f)).grant, 'clock-in', {
      activityId: first.id,
    }).expect(201);

    setTime('12:00');
    await activity(f.deviceToken, (await grant(f)).grant, second.id).expect(
      200,
    );
    setTime('12:15');
    const startingPause = await grant(f);
    expect(startingPause.pauseAction).toBe('pause-start');
    await book(f.deviceToken, startingPause.grant, 'pause-start').expect(201);

    setTime('12:45');
    const endingPause = await grant(f);
    expect(endingPause.pauseAction).toBe('pause-end');
    const denied = await activity(
      f.deviceToken,
      endingPause.grant,
      first.id,
    ).expect(409);
    expect(denied.body.code).toBe('TERMINAL_ACTIVITY_PAUSED');
    await book(f.deviceToken, endingPause.grant, 'pause-end').expect(201);

    setTime('16:00');
    await book(f.deviceToken, (await grant(f)).grant, 'clock-out').expect(201);
    const [start, end] = await ctx.prisma.timeEntry.findMany({
      where: { employeeId: f.employee.id },
      orderBy: { clockIn: 'asc' },
    });
    expect(start.clockOut).toEqual(end.clockIn);
    expect(start.captureGroupId).toBeTruthy();
    expect(end.captureGroupId).toBe(start.captureGroupId);
    expect(end.terminalCapture).toEqual(start.terminalCapture);
    expect(end.terminalCapture).toMatchObject({
      pauses: [
        {
          originalStart: at('12:15').toISOString(),
          originalEnd: at('12:45').toISOString(),
        },
      ],
    });

    const hrToken = await login(ctx.http, f.hr.email);
    const report = await ctx.http
      .get('/api/reports/working-times')
      .auth(hrToken, { type: 'bearer' })
      .query({ from: day, to: day, employeeId: f.employee.id })
      .expect(200);
    expect(report.body.totals).toEqual({
      grossMinutes: 480,
      breakMinutes: 30,
      netMinutes: 450,
    });
    const filtered = await ctx.http
      .get('/api/timeentries')
      .auth(hrToken, { type: 'bearer' })
      .query({
        employeeId: f.employee.id,
        from: end.clockIn.toISOString(),
        to: end.clockIn.toISOString(),
      })
      .expect(200);
    expect(filtered.body).toEqual([
      expect.objectContaining({
        id: end.id,
        summary: { grossMinutes: 240, breakMinutes: 30, netMinutes: 210 },
      }),
    ]);
  });

  it('keeps fractional switch boundaries in project totals and supports ordinary QR clock-out', async () => {
    setTime('08:00');
    const f = await fixture();
    const first = await catalog(f.employee.id, 'FRACTIONAL');
    const second = await ctx.prisma.activity.create({
      data: { projectId: first.projectId, name: 'Second activity' },
    });
    await book(f.deviceToken, (await grant(f)).grant, 'clock-in', {
      activityId: first.id,
    }).expect(201);
    setTime('12:00:30');
    await activity(f.deviceToken, (await grant(f)).grant, second.id).expect(
      200,
    );
    setTime('16:00');
    const kioskState = await ctx.http
      .get(kiosk)
      .auth(f.deviceToken, { type: 'bearer' })
      .expect(200);
    const employeeToken = await login(ctx.http, f.employee.email);
    const qrReceipt = await ctx.http
      .post('/api/terminals/scan')
      .auth(employeeToken, { type: 'bearer' })
      .send({
        qrPayload: kioskState.body.challenge.payload,
        action: 'clock-out',
      })
      .expect(201);
    expect(qrReceipt.body.entry).toMatchObject({
      clockIn: at('12:00:30').toISOString(),
      clockOut: at('16:00').toISOString(),
      projectId: first.projectId,
      summary: {
        grossMinutes: 239.5,
        breakMinutes: 30 * (239.5 / 480),
        netMinutes: 239.5 - 30 * (239.5 / 480),
      },
    });
    const hrToken = await login(ctx.http, f.hr.email);
    const report = await ctx.http
      .get(`/api/projects/${first.projectId}/report`)
      .auth(hrToken, { type: 'bearer' })
      .expect(200);
    expect(report.body.totalGrossMinutes).toBe(480);
    expect(
      report.body.rows.map((row: { grossMinutes: number }) => row.grossMinutes),
    ).toEqual([240.5, 239.5]);
    const project = await ctx.http
      .get(`/api/projects/${first.projectId}`)
      .auth(hrToken, { type: 'bearer' })
      .expect(200);
    expect(project.body.bookedMinutes).toBe(480);
  });

  it('recomputes special approval for each segment instead of copying the first status or flags', async () => {
    setTime('06:00');
    const f = await fixture();
    const first = await catalog(f.employee.id, 'EARLY');
    const second = await catalog(f.employee.id, 'REGULAR');
    await book(f.deviceToken, (await grant(f)).grant, 'clock-in', {
      activityId: first.id,
    }).expect(201);
    expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toMatchObject({
      status: 'Open',
      requiresApproval: true,
    });

    setTime('08:00');
    await activity(f.deviceToken, (await grant(f)).grant, second.id).expect(
      200,
    );
    expect(
      await ctx.prisma.timeEntry.findMany({ orderBy: { clockIn: 'asc' } }),
    ).toEqual([
      expect.objectContaining({
        clockIn: at('06:00'),
        clockOut: at('08:00'),
        requiresApproval: true,
        status: 'Pending',
      }),
      expect.objectContaining({
        clockIn: at('08:00'),
        clockOut: null,
        requiresApproval: false,
        status: 'Open',
      }),
    ]);

    setTime('10:00');
    await book(f.deviceToken, (await grant(f)).grant, 'clock-out').expect(201);
    expect(
      await ctx.prisma.timeEntry.findFirstOrThrow({
        where: { activityId: second.id },
      }),
    ).toMatchObject({
      clockOut: at('10:00'),
      requiresApproval: false,
      status: 'Approved',
    });
  });

  it('rechecks service orders and the per-terminal switch, leaving plain clock-out available', async () => {
    setTime('08:00');
    const f = await fixture();
    const first = await catalog(f.employee.id, 'ALLOWED');
    const second = await catalog(f.employee.id, 'NOW-EXCLUDED');
    await book(f.deviceToken, (await grant(f)).grant, 'clock-in', {
      activityId: first.id,
    }).expect(201);
    const original = await ctx.prisma.timeEntry.findFirstOrThrow();

    const atSameInstant = await grant(f);
    const tooEarly = await activity(
      f.deviceToken,
      atSameInstant.grant,
      second.id,
    ).expect(409);
    expect(tooEarly.body.code).toBe('TERMINAL_ACTIVITY_SWITCH_TOO_EARLY');
    expect((await storedGrant(atSameInstant.grant)).consumedAt).toBeNull();
    expect(await ctx.prisma.timeEntry.findMany()).toEqual([original]);

    setTime('12:00');
    const session = await grant(f);
    const before = await activityState(f.deviceToken, session.grant);
    expect(before.body.activities).toContainEqual(
      expect.objectContaining({ id: second.id }),
    );
    await ctx.prisma.serviceOrder.create({
      data: {
        projectId: second.projectId,
        orderNo: 'LEGACY',
        title: 'Inactive legacy order',
        isActive: false,
      },
    });
    const excluded = await activity(
      f.deviceToken,
      session.grant,
      second.id,
    ).expect(409);
    expect(excluded.body.code).toBe('TERMINAL_ACTIVITY_UNAVAILABLE');
    await ctx.http
      .put(`/api/terminals/${f.terminalId}`)
      .auth(await login(ctx.http, f.hr.email), { type: 'bearer' })
      .send({ activitySelectionEnabled: false })
      .expect(200);
    const disabled = await activity(
      f.deviceToken,
      session.grant,
      first.id,
    ).expect(403);
    expect(disabled.body.code).toBe('TERMINAL_ACTIVITY_DISABLED');
    expect((await storedGrant(session.grant)).consumedAt).toBeNull();
    expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toEqual(original);
    expect(await ctx.prisma.timeEntry.count()).toBe(1);
    expect(await remembered(f.employee.id)).toBe(first.id);

    await book(f.deviceToken, session.grant, 'clock-out').expect(201);
    expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toMatchObject({
      id: original.id,
      activityId: first.id,
      clockOut: at('12:00'),
      clockOutTerminalId: f.terminalId,
    });
  });

  it('keeps repeat selection of the open activity a no-op and serializes concurrent requests for another', async () => {
    setTime('08:00');
    const f = await fixture();
    const first = await catalog(f.employee.id, 'UNCHANGED');
    const second = await catalog(f.employee.id, 'CONCURRENT');
    const third = await catalog(f.employee.id, 'REPEATED');
    await book(f.deviceToken, (await grant(f)).grant, 'clock-in', {
      activityId: first.id,
    }).expect(201);
    const original = await ctx.prisma.timeEntry.findFirstOrThrow();

    setTime('12:00');
    const same = await grant(f);
    const unchanged = await activity(
      f.deviceToken,
      same.grant,
      first.id,
    ).expect(200);
    expect(unchanged.body).toEqual({ outcome: 'unchanged' });
    expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toEqual(original);
    expect((await storedGrant(same.grant)).consumedAt).toEqual(at('12:00'));

    const session = await grant(f);
    const attempts = await Promise.all([
      activity(f.deviceToken, session.grant, second.id),
      activity(f.deviceToken, session.grant, second.id),
    ]);
    expect(attempts.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(attempts.find(({ status }) => status === 200)?.body).toEqual({
      outcome: 'switched',
    });
    expect(await ctx.prisma.timeEntry.count()).toBe(2);
    expect(
      await ctx.prisma.timeEntry.findMany({ where: { clockOut: null } }),
    ).toEqual([expect.objectContaining({ activityId: second.id })]);

    setTime('13:00');
    await activity(f.deviceToken, (await grant(f)).grant, third.id).expect(200);
    const [start, middle, end] = await ctx.prisma.timeEntry.findMany({
      orderBy: { clockIn: 'asc' },
    });
    expect(start.captureGroupId).toEqual(expect.any(String));
    expect(middle).toMatchObject({
      activityId: second.id,
      clockIn: start.clockOut,
      clockOut: at('13:00'),
      captureGroupId: start.captureGroupId,
    });
    expect(end).toMatchObject({
      activityId: third.id,
      clockIn: middle.clockOut,
      clockOut: null,
      captureGroupId: start.captureGroupId,
    });
  });

  it('rolls back the close, remembered choice and grant if PostgreSQL rejects creation of the new segment', async () => {
    setTime('08:00');
    const f = await fixture();
    const first = await catalog(f.employee.id, 'ROLLBACK-ORIGINAL');
    const blocked = await catalog(f.employee.id, 'ROLLBACK-TARGET');
    await book(f.deviceToken, (await grant(f)).grant, 'clock-in', {
      activityId: first.id,
    }).expect(201);
    const original = await ctx.prisma.timeEntry.findFirstOrThrow();
    const count = await ctx.prisma.terminalChallengeRedemption.count();
    setTime('12:00');
    const session = await grant(f);

    // Only the new segment in this isolated database fixture should fail.
    // The open-entry unique index forces a successful switch to close first.
    await ctx.prisma.$executeRawUnsafe(`
      CREATE FUNCTION "testRejectActivitySwitch"() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM "Activity"
          WHERE "id" = NEW."activityId" AND "name" = 'Activity ROLLBACK-TARGET'
        ) THEN
          RAISE EXCEPTION 'test: reject activity segment insertion';
        END IF;
        RETURN NEW;
      END;
      $$
    `);
    try {
      await ctx.prisma.$executeRawUnsafe(`
        CREATE TRIGGER "testRejectActivitySwitch"
        BEFORE INSERT ON "TimeEntry" FOR EACH ROW
        EXECUTE FUNCTION "testRejectActivitySwitch"()
      `);
      await activity(f.deviceToken, session.grant, blocked.id).expect(500);
      expect(await ctx.prisma.timeEntry.findMany()).toEqual([original]);
      expect(await remembered(f.employee.id)).toBe(first.id);
      expect((await storedGrant(session.grant)).consumedAt).toBeNull();
      expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(count);
      expect(
        await ctx.prisma.terminalAuditEvent.count({
          where: { event: 'ActivitySelectionAccepted' },
        }),
      ).toBe(0);
    } finally {
      await ctx.prisma.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS "testRejectActivitySwitch" ON "TimeEntry"',
      );
      await ctx.prisma.$executeRawUnsafe(
        'DROP FUNCTION "testRejectActivitySwitch"()',
      );
    }

    await activity(f.deviceToken, session.grant, blocked.id).expect(200);
    expect(await ctx.prisma.timeEntry.count()).toBe(2);
    expect(await remembered(f.employee.id)).toBe(blocked.id);
  });
});
