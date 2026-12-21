import { createHmac, randomUUID } from 'node:crypto';
import { EventsGateway } from '../../../api/src/app/events/events.gateway';
import {
  createTestApp,
  login,
  seedEmployee,
  seedProject,
  type TestContext,
} from '../support/test-app';

describe('Atomic, explicit terminal PIN bookings and audits', () => {
  let ctx: TestContext;
  beforeEach(async () => {
    // Pairing also has an in-memory rate limit, independent of the database.
    ctx = await createTestApp();
    await ctx.reset();
  });
  afterEach(async () => {
    await ctx.close();
  });

  async function terminal(
    hrToken: string,
    geofence = false,
    activitySelectionEnabled?: boolean,
  ) {
    const result = await ctx.http
      .post('/api/terminals')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        name: 'Synthetic PIN booking',
        displayText: 'Synthetic test terminal',
        locationLabel: 'Synthetic reception',
        timeZone: 'Europe/Berlin',
        enforceGeofence: geofence,
        isActive: true,
        allowedAuthMethods: ['QR', 'PIN'],
        activitySelectionEnabled,
        ...(geofence
          ? {
              latitude: 49.7913,
              longitude: 9.9534,
              radiusMeters: 100,
              maxAccuracyMeters: 50,
            }
          : {}),
      })
      .expect(201);
    const pair = await ctx.http
      .post(`/api/terminals/${result.body.id}/pairing`)
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(201);
    const paired = await ctx.http
      .post('/api/terminals/pair')
      .send({
        pairingCode: pair.body.pairingCode,
        deviceName: 'Synthetic booking kiosk',
      })
      .expect(201);
    return {
      terminalId: result.body.id as string,
      deviceToken: paired.body.deviceToken as string,
    };
  }

  async function fixture({
    geofence = false,
    ownerOnly = false,
    activitySelectionEnabled,
  }: {
    geofence?: boolean;
    ownerOnly?: boolean;
    activitySelectionEnabled?: boolean;
  } = {}) {
    const hr = await seedEmployee(ctx.prisma, {
      personalNo: 'BOOK-HR',
      firstName: 'Hannah',
      lastName: 'Administrator',
      email: 'hr@pin-booking.test',
      role: 'HRAdmin',
    });
    const employee = ownerOnly
      ? hr
      : await seedEmployee(ctx.prisma, {
          personalNo: '000007',
          firstName: 'Erika',
          lastName: 'Employee',
          email: 'employee@pin-booking.test',
        });
    const hrToken = await login(ctx.http, hr.email);
    const reset = await ctx.http
      .post(`/api/employees/${employee.id}/terminal-credentials/pin/reset`)
      .set('Authorization', `Bearer ${hrToken}`)
      .send({})
      .expect(201);
    return {
      hr,
      employee,
      hrToken,
      pin: reset.body.pin as string,
      ...(await terminal(hrToken, geofence, activitySelectionEnabled)),
    };
  }

  async function grant(f: {
    deviceToken: string;
    pin: string;
    employee: { personalNo: string };
  }) {
    const challenge = await ctx.http
      .post('/api/terminals/kiosk/challenge')
      .set('Authorization', `Bearer ${f.deviceToken}`)
      .send({})
      .expect(201);
    const identified = await ctx.http
      .post('/api/terminals/kiosk/identify')
      .set('Authorization', `Bearer ${f.deviceToken}`)
      .send({
        method: 'PIN',
        challengePayload: challenge.body.payload,
        personalNo: f.employee.personalNo,
        pin: f.pin,
      })
      .expect(201);
    return identified.body as {
      grant: string;
      action: 'clock-in' | 'clock-out';
      pauseAction?: 'pause-start' | 'pause-end';
      requiresLocation: boolean;
    };
  }

  function book(
    deviceToken: string,
    token: string,
    action?: string,
    extra: Record<string, unknown> = {},
  ) {
    return ctx.http
      .post('/api/terminals/kiosk/book')
      .set('Authorization', `Bearer ${deviceToken}`)
      .send({ grant: token, ...(action ? { action } : {}), ...extra });
  }

  it('books by PIN without a login and preserves history and PIN across access changes', async () => {
    const { hrToken, hr, deviceToken, employee: other } = await fixture();
    const auth = 'Bearer ' + hrToken;
    const base = {
      personalNo: '000098',
      firstName: 'Sam',
      lastName: 'Terminal',
      role: 'Employee',
      timeModel: 'Vollzeit',
      weeklyHours: 40,
      annualLeaveDays: 25,
      startDate: '2025-01-01',
    };
    const credentials = { email: 'new@pin.test', password: 'test-password' };
    for (const partial of [
      { email: credentials.email },
      { password: credentials.password },
      { role: 'HRAdmin' },
      { role: 'Manager' },
    ]) {
      await ctx.http
        .post('/api/employees')
        .set('Authorization', auth)
        .send({ ...base, ...partial })
        .expect(400);
    }
    const { body: created } = await ctx.http
      .post('/api/employees')
      .set('Authorization', auth)
      .send(base)
      .expect(201);
    expect(created).toMatchObject({
      email: null,
      isActive: true,
      allowWebTimeBooking: false,
    });
    expect(created).not.toHaveProperty('passwordHash');
    const url = '/api/employees/' + created.id;
    const loginUrl = url + '/login';
    const where = { id: created.id };
    expect(await ctx.prisma.employee.findUnique({ where })).toMatchObject({
      email: null,
      passwordHash: null,
    });
    await ctx.http
      .put(url)
      .set('Authorization', auth)
      .send({ email: credentials.email })
      .expect(400);
    await ctx.http
      .put(url)
      .set('Authorization', auth)
      .send({ role: 'Manager' })
      .expect(400);
    await ctx.http
      .post(url + '/password')
      .set('Authorization', auth)
      .send({ password: credentials.password })
      .expect(400);
    await ctx.http
      .delete('/api/employees/' + hr.id + '/login')
      .set('Authorization', auth)
      .expect(403);
    const token = await login(ctx.http, other.email);
    await ctx.http
      .put(loginUrl)
      .auth(token, { type: 'bearer' })
      .send(credentials)
      .expect(403);
    const pin = (
      await ctx.http
        .post(url + '/terminal-credentials/pin/reset')
        .set('Authorization', auth)
        .send({})
        .expect(201)
    ).body.pin;
    const hardware = { deviceToken, pin, employee: base };
    const first = await grant(hardware);
    expect(first.action).toBe('clock-in');
    await book(deviceToken, first.grant, first.action).expect(201);
    const entry = await ctx.prisma.timeEntry.findFirstOrThrow({
      where: { employeeId: created.id },
    });
    await ctx.http
      .put(loginUrl)
      .set('Authorization', auth)
      .send({ ...credentials, email: other.email })
      .expect(409);
    const enabled = await ctx.http
      .put(loginUrl)
      .set('Authorization', auth)
      .send(credentials)
      .expect(200);
    expect(enabled.body).toMatchObject({
      id: created.id,
      email: credentials.email,
      allowWebTimeBooking: true,
    });
    const { body: session } = await ctx.http
      .post('/api/auth/login')
      .send(credentials)
      .expect(200);
    await ctx.http
      .get('/api/auth/me')
      .auth(session.accessToken, { type: 'bearer' })
      .expect(200);
    await ctx.http.delete(loginUrl).set('Authorization', auth).expect(200);
    await ctx.http.post('/api/auth/login').send(credentials).expect(401);
    await ctx.http
      .get('/api/auth/me')
      .auth(session.accessToken, { type: 'bearer' })
      .expect(401);
    await ctx.http
      .post('/api/auth/refresh')
      .send({ refreshToken: session.refreshToken })
      .expect(401);
    expect(await ctx.prisma.employee.findUnique({ where })).toMatchObject({
      email: null,
      passwordHash: null,
    });
    expect(
      await ctx.prisma.timeEntry.findUnique({ where: { id: entry.id } }),
    ).toEqual(entry);
    const last = await grant(hardware);
    expect(last.action).toBe('clock-out');
    await book(deviceToken, last.grant, last.action).expect(201);
    expect(
      await ctx.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } }),
    ).toMatchObject({ employeeId: created.id, clockOut: expect.any(Date) });
    await ctx.http
      .put(loginUrl)
      .set('Authorization', auth)
      .send(credentials)
      .expect(200);
    await ctx.http
      .get('/api/auth/me')
      .auth(session.accessToken, { type: 'bearer' })
      .expect(401);
  });

  async function configureTerminalRules(
    f: Awaited<ReturnType<typeof fixture>>,
  ) {
    const input = {
      name: 'Synthetic terminal schedule',
      frameStart: '00:00',
      frameEnd: '23:59',
      coreTimes: [],
      breakRules: [{ afterMinutes: 361, breakMinutes: 30 }],
      terminalRules: {
        startTimes: [],
        fixedBreaks: [],
        earlyStartMinutes: 15,
        breakStartToleranceMinutes: 3,
        breakEndToleranceMinutes: 2,
        shortBreakMinutes: 15,
      },
    };
    const plan = await ctx.http
      .post('/api/work-schedules')
      .set('Authorization', `Bearer ${f.hrToken}`)
      .send(input)
      .expect(201);
    await ctx.http
      .post(`/api/work-schedules/${plan.body.id}/assign`)
      .set('Authorization', `Bearer ${f.hrToken}`)
      .send({ employeeId: f.employee.id })
      .expect(201);
    return { id: plan.body.id as string, input };
  }

  it.each([
    { method: 'web', start: '04:55', end: '14:00', net: 510, late: 0 },
    { method: 'QR', start: '05:05', end: '14:05', net: 510, late: 5 },
    { method: 'PIN', start: '05:05', end: '14:00', net: 505, late: 0 },
  ])(
    'keeps $method punches and reviews the original interval under a scheduled workday',
    async ({ method, start, end, net, late }) => {
      jest.useFakeTimers({
        doNotFake: ['nextTick', 'setImmediate', 'setInterval', 'setTimeout'],
      });
      try {
        jest.setSystemTime(new Date('2026-08-11T12:00:00Z'));
        const f = await fixture();
        const plan = await ctx.http
          .post('/api/work-schedules')
          .set('Authorization', `Bearer ${f.hrToken}`)
          .send({
            name: 'Scheduled workday',
            frameStart: '07:00',
            frameEnd: '16:00',
            coreTimes: [],
            scheduledWorkday: {
              regularStart: '07:00',
              regularEnd: '16:00',
              breakRules: [{ afterMinutes: 30, breakMinutes: 30 }],
            },
          })
          .expect(201);
        await ctx.http
          .post(`/api/work-schedules/${plan.body.id}/assign`)
          .set('Authorization', `Bearer ${f.hrToken}`)
          .send({ employeeId: f.employee.id })
          .expect(201);

        const punch = async (action: 'clock-in' | 'clock-out') => {
          if (method === 'PIN') {
            await book(f.deviceToken, (await grant(f)).grant, action).expect(
              201,
            );
            return;
          }
          const employeeToken = await login(ctx.http, f.employee.email);
          if (method === 'QR') {
            const kiosk = await ctx.http
              .get('/api/terminals/kiosk')
              .set('Authorization', `Bearer ${f.deviceToken}`)
              .expect(200);
            await ctx.http
              .post('/api/terminals/scan')
              .set('Authorization', `Bearer ${employeeToken}`)
              .send({ qrPayload: kiosk.body.challenge.payload, action })
              .expect(201);
            return;
          }
          await ctx.http
            .post(`/api/timeentries/${action}`)
            .set('Authorization', `Bearer ${employeeToken}`)
            .send({})
            .expect(201);
        };
        const clockIn = new Date(`2026-08-12T${start}:00Z`);
        const clockOut = new Date(`2026-08-12T${end}:00Z`);
        jest.setSystemTime(clockIn);
        await punch('clock-in');
        jest.setSystemTime(new Date('2026-08-12T14:00:00Z'));
        const timer = await ctx.prisma.timeEntry.findFirstOrThrow({
          where: { employeeId: f.employee.id },
        });
        expect(timer).toMatchObject({ clockIn, clockOut: null });
        jest.setSystemTime(clockOut);
        await punch('clock-out');
        const closed = await ctx.prisma.timeEntry.findUniqueOrThrow({
          where: { id: timer.id },
        });
        expect(closed).toMatchObject({
          clockIn,
          clockOut,
          status: method === 'PIN' ? 'Approved' : 'Pending',
          terminalCapture: null,
        });

        const hrToken = await login(ctx.http, f.hr.email);
        const report = await ctx.http
          .get('/api/reports/working-times')
          .query({
            from: '2026-08-12',
            to: '2026-08-12',
            employeeId: f.employee.id,
          })
          .set('Authorization', `Bearer ${hrToken}`)
          .expect(200);
        expect(report.body.rows).toHaveLength(1);
        expect(report.body.rows[0]).toMatchObject({
          clockIn: clockIn.toISOString(),
          clockOut: clockOut.toISOString(),
          netMinutes: net,
          breakMinutes: 30,
          afterRegularEndMinutes: late,
          status: closed.status,
        });
      } finally {
        jest.useRealTimers();
      }
    },
  );

  it('records PIN and QR pause punches atomically and keeps the rules of the open shift', async () => {
    const f = await fixture();
    const secondTerminal = await terminal(f.hrToken);
    const plan = await configureTerminalRules(f);
    const employeeToken = await login(ctx.http, f.employee.email);
    const entry = await book(
      f.deviceToken,
      (await grant(f)).grant,
      'clock-in',
    ).expect(201);
    const firstGrant = await grant(f);
    const staleGrant = await grant({ ...f, ...secondTerminal });
    expect(firstGrant.pauseAction).toBe('pause-start');
    expect(staleGrant.pauseAction).toBe('pause-start');
    const outcomes = await Promise.all([
      book(f.deviceToken, firstGrant.grant, 'pause-start'),
      book(secondTerminal.deviceToken, staleGrant.grant, 'pause-start'),
    ]);
    expect(outcomes.map((result) => result.status).sort()).toEqual([201, 409]);
    const won = outcomes[0].status === 201;
    const retried = await book(
      won ? f.deviceToken : secondTerminal.deviceToken,
      won ? firstGrant.grant : staleGrant.grant,
      'pause-start',
    ).expect(201);
    expect(retried.body).toEqual(outcomes[won ? 0 : 1].body);
    expect((await grant(f)).pauseAction).toBe('pause-end');

    await ctx.http
      .put(`/api/work-schedules/${plan.id}`)
      .set('Authorization', `Bearer ${f.hrToken}`)
      .send({ ...plan.input, terminalRules: null })
      .expect(200);
    const kiosk = await ctx.http
      .get('/api/terminals/kiosk')
      .set('Authorization', `Bearer ${f.deviceToken}`)
      .expect(200);
    const running = await ctx.prisma.timeEntry.findFirstOrThrow({
      where: { employeeId: f.employee.id, clockOut: null },
    });
    const ended = await ctx.http
      .post('/api/terminals/scan')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        qrPayload: kiosk.body.challenge.payload,
        action: 'pause-end',
        pauseEntryId: running.id,
        pauseRevision: running.revision,
      })
      .expect(201);
    expect(ended.body.entry.terminalCapture).toMatchObject({
      originalClockIn: entry.body.bookedAt,
      pauseAction: 'pause-start',
      pauses: [
        {
          originalStart: retried.body.bookedAt,
          originalEnd: expect.any(String),
        },
      ],
    });

    const pause = await book(
      f.deviceToken,
      (await grant(f)).grant,
      'pause-start',
    ).expect(201);
    const departed = await book(
      f.deviceToken,
      (await grant(f)).grant,
      'clock-out',
    ).expect(201);
    const times = await ctx.http
      .get('/api/timeentries')
      .query({ employeeId: f.employee.id })
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(200);
    expect(times.body[0].terminalCapture).toMatchObject({
      originalClockOut: departed.body.bookedAt,
      pauseAction: null,
      pauses: [
        expect.any(Object),
        { originalStart: pause.body.bookedAt, originalEnd: null },
      ],
    });
    expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(5);
  });

  it('lets the assigned manager review early time and complete an open pause without changing the punches', async () => {
    const f = await fixture();
    const manager = await seedEmployee(ctx.prisma, {
      personalNo: 'BOOK-MANAGER',
      firstName: 'Mara',
      lastName: 'Manager',
      email: 'manager@pin-booking.test',
      role: 'Manager',
    });
    const otherManager = await seedEmployee(ctx.prisma, {
      personalNo: 'OTHER-MANAGER',
      firstName: 'Olli',
      lastName: 'Manager',
      email: 'other-manager@pin-booking.test',
      role: 'Manager',
    });
    await ctx.prisma.employee.update({
      where: { id: f.employee.id },
      data: { managerId: manager.id },
    });
    const clockIn = new Date(2026, 10, 25, 6, 40);
    const clockOut = new Date(2026, 10, 25, 15, 47);
    const pauseStart = new Date(2026, 10, 25, 13, 0);
    const pauseEnd = new Date(2026, 10, 25, 13, 30);
    const capture = {
      rules: {
        startTimes: ['07:00'],
        fixedBreaks: [{ start: '13:00', end: '13:30' }],
        earlyStartMinutes: 15,
        breakStartToleranceMinutes: 3,
        breakEndToleranceMinutes: 2,
        shortBreakMinutes: 15,
      },
      originalClockIn: clockIn.toISOString(),
      originalClockOut: clockOut.toISOString(),
      assessedClockIn: new Date(2026, 10, 25, 7, 0).toISOString(),
      startFinding: 'early',
      pauses: [
        {
          originalStart: pauseStart.toISOString(),
          originalEnd: null,
          correctedEnd: null,
          assessedStart: pauseStart.toISOString(),
          assessedEnd: null,
          kind: 'actual',
          outsideTolerance: false,
        },
      ],
    };
    const entry = await ctx.prisma.timeEntry.create({
      data: {
        employeeId: f.employee.id,
        clockIn,
        clockOut,
        status: 'Approved',
        source: 'Terminal',
        terminalCapture: capture,
      },
    });
    const payload = {
      revision: entry.revision,
      reason: 'Verified against the synthetic shift log',
      startDecision: 'use-original',
      pauseEnd: pauseEnd.toISOString(),
    };
    const endpoint = `/api/timeentries/${entry.id}/terminal-review`;
    await ctx.http
      .patch(endpoint)
      .set(
        'Authorization',
        `Bearer ${await login(ctx.http, otherManager.email)}`,
      )
      .send(payload)
      .expect(403);
    const managerToken = await login(ctx.http, manager.email);
    const reviewed = await ctx.http
      .patch(endpoint)
      .set('Authorization', `Bearer ${managerToken}`)
      .send(payload)
      .expect(200);
    expect(reviewed.body.terminalCapture).toMatchObject({
      originalClockIn: clockIn.toISOString(),
      originalClockOut: clockOut.toISOString(),
      assessedClockIn: clockIn.toISOString(),
      startFinding: null,
      pauses: [
        {
          originalStart: pauseStart.toISOString(),
          originalEnd: null,
          correctedEnd: pauseEnd.toISOString(),
        },
      ],
    });
    await ctx.http
      .patch(endpoint)
      .set('Authorization', `Bearer ${managerToken}`)
      .send(payload)
      .expect(409);
    expect(
      await ctx.prisma.timeEntryAudit.findFirstOrThrow({
        where: { timeEntryId: entry.id, action: 'TerminalCaptureReviewed' },
      }),
    ).toMatchObject({ actorId: manager.id, reason: payload.reason });
  });

  it.each(['PIN', 'QR'] as const)(
    '%s closes an open web entry after terminal-only booking is enabled and can open the next shift',
    async (method) => {
      const f = await fixture();
      const token = await login(ctx.http, f.employee.email);
      const auth = `Bearer ${token}`;
      const webEntry = await ctx.http
        .post('/api/timeentries/clock-in')
        .set('Authorization', auth)
        .send({})
        .expect(201);
      await ctx.http
        .put(`/api/employees/${f.employee.id}`)
        .set('Authorization', `Bearer ${f.hrToken}`)
        .send({ allowWebTimeBooking: false })
        .expect(200);

      async function punch(action: 'clock-in' | 'clock-out') {
        if (method === 'PIN') {
          const identified = await grant(f);
          expect(identified.action).toBe(action);
          await book(f.deviceToken, identified.grant, action).expect(201);
        } else {
          const kiosk = await ctx.http
            .get('/api/terminals/kiosk')
            .set('Authorization', `Bearer ${f.deviceToken}`)
            .expect(200);
          await ctx.http
            .post('/api/terminals/scan')
            .set('Authorization', auth)
            .send({ qrPayload: kiosk.body.challenge.payload, action })
            .expect(201);
        }
      }

      await punch('clock-out');
      const rows = await ctx.prisma.timeEntry.findMany({
        where: { employeeId: f.employee.id },
      });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: webEntry.body.id,
        source: 'Pwa',
        clockIn: new Date(webEntry.body.clockIn as string),
        clockOut: expect.any(Date),
        clockOutTerminalId: f.terminalId,
      });

      await punch('clock-in');
      const next = await ctx.prisma.timeEntry.findFirstOrThrow({
        where: { employeeId: f.employee.id, clockOut: null },
      });
      expect(next).toMatchObject({
        source: 'Terminal',
        terminalId: f.terminalId,
      });
    },
  );

  async function activity(employeeId: string, code: string) {
    const project = await seedProject(ctx.prisma, {
      code,
      assigneeIds: [employeeId],
    });
    return ctx.prisma.activity.create({
      data: { projectId: project.id, name: `Activity ${code}` },
    });
  }

  function activityState(deviceToken: string, grantToken: string) {
    return ctx.http
      .post('/api/terminals/kiosk/activity-state')
      .auth(deviceToken, { type: 'bearer' })
      .send({ grant: grantToken });
  }

  async function expectUnbooked(employeeId: string, remembered: string | null) {
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
    expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(0);
    expect(
      await ctx.prisma.terminalBookingGrant.count({
        where: { consumedAt: { not: null } },
      }),
    ).toBe(0);
    expect(
      await ctx.prisma.employee.findUniqueOrThrow({
        where: { id: employeeId },
      }),
    ).toMatchObject({ lastTerminalActivityId: remembered });
  }

  it('derives an eligible activity’s project, remembers it, and preserves it on plain clock-out', async () => {
    const f = await fixture({ activitySelectionEnabled: true });
    const chosen = await activity(f.employee.id, 'CHOSEN');
    const other = await activity(f.hr.id, 'OTHER');
    const project = await ctx.prisma.project.update({
      where: { id: chosen.projectId },
      data: { defaultBillable: true },
    });
    const foreignOrder = await ctx.prisma.serviceOrder.create({
      data: {
        projectId: other.projectId,
        orderNo: 'OTHER',
        title: 'Other order',
      },
    });
    const plainTerminal = await terminal(f.hrToken);
    const identified = await grant(f);
    const broadcast = jest.spyOn(ctx.app.get(EventsGateway), 'broadcast');
    try {
      const { body } = await book(f.deviceToken, identified.grant, 'clock-in', {
        activityId: chosen.id,
        projectId: other.projectId,
        employeeId: f.hr.id,
        serviceOrderId: foreignOrder.id,
        billable: false,
      }).expect(201);
      expect(Object.keys(body).sort()).toEqual([
        'action',
        'bookedAt',
        'code',
        'receiptId',
      ]);
      const entry = await ctx.prisma.timeEntry.findFirstOrThrow();
      expect(entry).toMatchObject({
        employeeId: f.employee.id,
        projectId: chosen.projectId,
        activityId: chosen.id,
        serviceOrderId: null,
        activity: null,
        billable: true,
        source: 'Terminal',
        status: 'Open',
        clockOut: null,
      });
      const next = await grant(f);
      expect(
        (await activityState(f.deviceToken, next.grant).expect(200)).body,
      ).toMatchObject({ selectedActivityId: chosen.id });
      await ctx.prisma.activity.update({
        where: { id: chosen.id },
        data: { isActive: false },
      });
      const retry = await book(f.deviceToken, identified.grant, 'clock-in', {
        activityId: chosen.id,
      }).expect(201);
      expect(retry.body).toEqual(body);
      expect(broadcast.mock.calls).toEqual([
        [
          'time-entry:created',
          {
            id: entry.id,
            employeeId: f.employee.id,
            clockIn: entry.clockIn.toISOString(),
          },
        ],
      ]);

      const closing = await grant({ ...f, ...plainTerminal });
      expect(closing.action).toBe('clock-out');
      const forbiddenSelection = await book(
        plainTerminal.deviceToken,
        closing.grant,
        'clock-out',
        {
          activityId: other.id,
        },
      ).expect(400);
      expect(forbiddenSelection.body.code).toBe(
        'TERMINAL_ACTIVITY_CLOCK_IN_ONLY',
      );
      expect(
        (await ctx.prisma.timeEntry.findFirstOrThrow()).clockOut,
      ).toBeNull();
      await book(plainTerminal.deviceToken, closing.grant, 'clock-out').expect(
        201,
      );
      expect(await ctx.prisma.timeEntry.count()).toBe(1);
      const closed = await ctx.prisma.timeEntry.findFirstOrThrow();
      expect(closed).toMatchObject({
        id: entry.id,
        clockOutTerminalId: plainTerminal.terminalId,
        activityId: chosen.id,
        projectId: chosen.projectId,
      });
      expect(closed.clockOut).not.toBeNull();
      expect(
        await ctx.prisma.employee.findUniqueOrThrow({
          where: { id: f.employee.id },
        }),
      ).toMatchObject({ lastTerminalActivityId: chosen.id });
      expect(
        await ctx.prisma.employee.findUniqueOrThrow({
          where: { id: f.hr.id },
        }),
      ).toMatchObject({ lastTerminalActivityId: null });
      const audits = await ctx.prisma.terminalAuditEvent.findMany({
        where: { timeEntryId: entry.id },
      });
      expect(audits).toHaveLength(2);
      for (const audit of audits) {
        expect(audit.canonicalPayload).not.toContain(chosen.id);
        expect(audit.canonicalPayload).not.toContain(chosen.name);
        expect(audit.canonicalPayload).not.toContain(project.id);
      }
    } finally {
      broadcast.mockRestore();
    }
  });

  it.each([
    'inactive activity',
    'inactive project',
    'removed assignment',
    'active service order',
    'archived customer',
    'deleted activity',
  ] as const)(
    'rechecks previously offered activity after %s',
    async (change) => {
      const f = await fixture({ activitySelectionEnabled: true });
      const chosen = await activity(f.employee.id, 'STALE');
      const identified = await grant(f);
      const { body } = await activityState(
        f.deviceToken,
        identified.grant,
      ).expect(200);
      expect(body.activities).toEqual([
        expect.objectContaining({ id: chosen.id }),
      ]);

      const activityWhere = { id: chosen.id };
      const projectWhere = { id: chosen.projectId };
      switch (change) {
        case 'inactive activity':
          await ctx.prisma.activity.update({
            where: activityWhere,
            data: { isActive: false },
          });
          break;
        case 'inactive project':
          await ctx.prisma.project.update({
            where: projectWhere,
            data: { isActive: false },
          });
          break;
        case 'removed assignment':
          await ctx.prisma.projectAssignment.deleteMany({
            where: { projectId: chosen.projectId, employeeId: f.employee.id },
          });
          break;
        case 'active service order':
          await ctx.prisma.serviceOrder.create({
            data: {
              projectId: chosen.projectId,
              orderNo: 'NEW',
              title: 'New order',
            },
          });
          break;
        case 'archived customer':
          await ctx.prisma.project.update({
            where: projectWhere,
            data: {
              customer: {
                create: { name: 'Archived Customer', isActive: false },
              },
            },
          });
          break;
        case 'deleted activity':
          await ctx.prisma.activity.delete({ where: activityWhere });
          break;
      }
      const denied = await book(f.deviceToken, identified.grant, 'clock-in', {
        activityId: chosen.id,
      }).expect(409);
      expect(denied.body.code).toBe('TERMINAL_ACTIVITY_UNAVAILABLE');
      expect(JSON.stringify(denied.body)).not.toContain(chosen.id);
      await expectUnbooked(f.employee.id, null);
      await book(f.deviceToken, identified.grant, 'clock-in').expect(201);
      expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toMatchObject({
        activityId: null,
        projectId: null,
        serviceOrderId: null,
      });
    },
  );

  it('rejects malformed activity IDs and preserves the grant after a terminal is toggled off', async () => {
    const f = await fixture({ activitySelectionEnabled: true });
    const remembered = await activity(f.employee.id, 'REMEMBERED');
    const attempted = await activity(f.employee.id, 'ATTEMPTED');
    await ctx.prisma.employee.update({
      where: { id: f.employee.id },
      data: { lastTerminalActivityId: remembered.id },
    });
    const identified = await grant(f);
    for (const activityId of ['not-a-uuid', null, 42, [attempted.id]]) {
      await book(f.deviceToken, identified.grant, 'clock-in', {
        activityId,
      }).expect(400);
    }
    const unknown = await book(f.deviceToken, identified.grant, 'clock-in', {
      activityId: randomUUID(),
    }).expect(409);
    expect(unknown.body.code).toBe('TERMINAL_ACTIVITY_UNAVAILABLE');
    await ctx.http
      .put(`/api/terminals/${f.terminalId}`)
      .auth(f.hrToken, { type: 'bearer' })
      .send({ activitySelectionEnabled: false })
      .expect(200);
    const disabled = await book(f.deviceToken, identified.grant, 'clock-in', {
      activityId: attempted.id,
    }).expect(403);
    expect(disabled.body.code).toBe('TERMINAL_ACTIVITY_DISABLED');
    await expectUnbooked(f.employee.id, remembered.id);
    await book(f.deviceToken, identified.grant, 'clock-in').expect(201);
    const closing = await grant(f);
    await book(f.deviceToken, closing.grant, 'clock-out').expect(201);
    expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toMatchObject({
      activityId: null,
      projectId: null,
      serviceOrderId: null,
      clockOut: expect.any(Date),
    });
    expect(
      await ctx.prisma.employee.findUniqueOrThrow({
        where: { id: f.employee.id },
      }),
    ).toMatchObject({ lastTerminalActivityId: remembered.id });
  });

  it('requires an explicit action, rejects a status mismatch, and commits one minimal confirmation', async () => {
    const f = await fixture();
    const identified = await grant(f);
    await book(f.deviceToken, identified.grant).expect(400);
    const mismatch = await book(
      f.deviceToken,
      identified.grant,
      'clock-out',
    ).expect(409);
    expect(mismatch.body.code).toBe('TERMINAL_ACTION_MISMATCH');
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
    expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(0);
    const booked = await book(f.deviceToken, identified.grant, 'clock-in', {
      employeeId: f.hr.id,
    }).expect(201);
    expect(booked.headers['cache-control']).toContain('no-store');
    expect(Object.keys(booked.body).sort()).toEqual([
      'action',
      'bookedAt',
      'code',
      'receiptId',
    ]);
    expect(booked.body).toMatchObject({
      code: 'TERMINAL_BOOKED',
      action: 'clock-in',
    });
    const entry = await ctx.prisma.timeEntry.findFirstOrThrow();
    expect(entry).toMatchObject({
      employeeId: f.employee.id,
      source: 'Terminal',
      terminalId: f.terminalId,
      clockOut: null,
      latitude: null,
      longitude: null,
    });
    expect(entry.clockIn.toISOString()).toBe(booked.body.bookedAt);
    const stored = await ctx.prisma.terminalBookingGrant.findFirstOrThrow();
    expect(stored).toMatchObject({ timeEntryId: entry.id, action: 'clock-in' });
    expect(stored.consumedAt).not.toBeNull();
    expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(1);
    expect(
      await ctx.prisma.terminalAuditEvent.count({
        where: {
          timeEntryId: entry.id,
          method: 'PIN',
          action: 'clock-in',
          result: 'SUCCESS',
        },
      }),
    ).toBe(1);
    expect(JSON.stringify(booked.body)).not.toMatch(
      /employeeId|personalNo|latitude|note|clockIn|entry/,
    );
  });

  it('deduplicates concurrent commits and returns the same receipt after a lost response and grant expiry', async () => {
    const f = await fixture();
    const identified = await grant(f);
    const results = await Promise.all(
      [1, 2].map(() => book(f.deviceToken, identified.grant, 'clock-in')),
    );
    expect(results.map((result) => result.status)).toEqual([201, 201]);
    expect(results[0].body).toEqual(results[1].body);
    expect(await ctx.prisma.timeEntry.count()).toBe(1);
    expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(1);
    await ctx.prisma.terminalBookingGrant.updateMany({
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    const retry = await book(
      f.deviceToken,
      identified.grant,
      'clock-in',
    ).expect(201);
    expect(retry.body).toEqual(results[0].body);
    await book(f.deviceToken, identified.grant, 'clock-out').expect(409);
    expect((await ctx.prisma.timeEntry.findFirstOrThrow()).clockOut).toBeNull();
    await ctx.prisma.terminalBookingGrant.updateMany({
      data: { consumedAt: new Date(Date.now() - 121_000) },
    });
    await book(f.deviceToken, identified.grant, 'clock-in').expect(409);
    expect(await ctx.prisma.timeEntry.count()).toBe(1);
  });

  it('serializes competing activities so the other clock-in cannot close the entry or change the remembered activity', async () => {
    const f = await fixture({ activitySelectionEnabled: true });
    const other = await terminal(f.hrToken, false, true);
    const firstChoice = await activity(f.employee.id, 'FIRST');
    const secondChoice = await activity(f.employee.id, 'SECOND');
    const first = await grant(f);
    const second = await grant({ ...f, ...other });
    const results = await Promise.all([
      book(f.deviceToken, first.grant, 'clock-in', {
        activityId: firstChoice.id,
      }),
      book(other.deviceToken, second.grant, 'clock-in', {
        activityId: secondChoice.id,
      }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(results.find((result) => result.status === 409)?.body.code).toBe(
      'TERMINAL_ACTION_MISMATCH',
    );
    expect(await ctx.prisma.timeEntry.count()).toBe(1);
    expect(
      await ctx.prisma.timeEntry.count({ where: { clockOut: null } }),
    ).toBe(1);
    const winner = results[0].status === 201 ? firstChoice : secondChoice;
    expect(await ctx.prisma.timeEntry.findFirstOrThrow()).toMatchObject({
      activityId: winner.id,
      projectId: winner.projectId,
    });
    expect(
      await ctx.prisma.employee.findUniqueOrThrow({
        where: { id: f.employee.id },
      }),
    ).toMatchObject({ lastTerminalActivityId: winner.id });
    expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(1);
    const stopped = await grant(f);
    expect(stopped.action).toBe('clock-out');
    await book(f.deviceToken, stopped.grant, 'clock-out').expect(201);
    expect(await ctx.prisma.timeEntry.count()).toBe(1);
    const entry = await ctx.prisma.timeEntry.findFirstOrThrow();
    expect(entry.clockOut).not.toBeNull();
    expect(entry.clockOutTerminalId).toBe(f.terminalId);
  });

  it.each([
    'reset',
    'disable',
    'unlock',
    'lock',
    'employee',
    'method',
    'device',
    'terminal',
  ] as const)(
    'invalidates an outstanding grant after committed %s revocation',
    async (change) => {
      const f = await fixture();
      const identified = await grant(f);
      const auth = `Bearer ${f.hrToken}`;
      const credentials = `/api/employees/${f.employee.id}/terminal-credentials/pin`;
      switch (change) {
        case 'reset':
          await ctx.http
            .post(`${credentials}/reset`)
            .set('Authorization', auth)
            .send({})
            .expect(201);
          break;
        case 'disable':
          await ctx.http
            .delete(credentials)
            .set('Authorization', auth)
            .expect(200);
          break;
        case 'unlock':
          await ctx.http
            .post(`${credentials}/unlock`)
            .set('Authorization', auth)
            .send({})
            .expect(201);
          break;
        case 'lock': {
          const challenge = await ctx.http
            .post('/api/terminals/kiosk/challenge')
            .set('Authorization', `Bearer ${f.deviceToken}`)
            .send({})
            .expect(201);
          const wrong = `${f.pin[0] === '0' ? '1' : '0'}${f.pin.slice(1)}`;
          for (let attempt = 0; attempt < 5; attempt += 1) {
            await ctx.http
              .post('/api/terminals/kiosk/identify')
              .set('Authorization', `Bearer ${f.deviceToken}`)
              .send({
                method: 'PIN',
                challengePayload: challenge.body.payload,
                personalNo: f.employee.personalNo,
                pin: wrong,
              })
              .expect(401);
          }
          break;
        }
        case 'employee':
          await ctx.http
            .delete(`/api/employees/${f.employee.id}`)
            .set('Authorization', auth)
            .expect(200);
          break;
        case 'method':
          await ctx.http
            .put(`/api/terminals/${f.terminalId}`)
            .set('Authorization', auth)
            .send({ allowedAuthMethods: ['QR'] })
            .expect(200);
          break;
        case 'terminal':
          await ctx.http
            .delete(`/api/terminals/${f.terminalId}`)
            .set('Authorization', auth)
            .expect(200);
          break;
        case 'device': {
          const devices = await ctx.http
            .get(`/api/terminals/${f.terminalId}`)
            .set('Authorization', auth)
            .expect(200);
          const active = devices.body.devices.find(
            (item: { revokedAt: string | null }) => item.revokedAt === null,
          );
          await ctx.http
            .delete(`/api/terminals/${f.terminalId}/devices/${active.id}`)
            .set('Authorization', auth)
            .expect(200);
          break;
        }
      }
      const denied = await book(f.deviceToken, identified.grant, 'clock-in');
      expect([401, 403, 409]).toContain(denied.status);
      expect(await ctx.prisma.timeEntry.count()).toBe(0);
      expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(0);
      expect(
        (await ctx.prisma.terminalBookingGrant.findFirstOrThrow()).consumedAt,
      ).toBeNull();
    },
  );

  it('rejects foreign-device grants and expired unconsumed grants or challenges without partial writes', async () => {
    const f = await fixture();
    const other = await terminal(f.hrToken);
    const identified = await grant(f);
    await book(other.deviceToken, identified.grant, 'clock-in').expect(409);
    await ctx.prisma.terminalBookingGrant.updateMany({
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    const expired = await book(
      f.deviceToken,
      identified.grant,
      'clock-in',
    ).expect(409);
    expect(expired.body.code).toBe('TERMINAL_GRANT_EXPIRED');
    const current = await grant(f);
    const latest = await ctx.prisma.terminalBookingGrant.findFirstOrThrow({
      orderBy: { createdAt: 'desc' },
    });
    await ctx.prisma.terminalChallenge.update({
      where: { id: latest.challengeId },
      data: { expiresAt: new Date(Date.now() - 1_000) },
    });
    await book(f.deviceToken, current.grant, 'clock-in').expect(409);
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
    expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(0);
    expect(
      await ctx.prisma.terminalBookingGrant.count({
        where: { consumedAt: { not: null } },
      }),
    ).toBe(0);
  });

  it('rechecks the credential after a real PIN reset commits ahead of a waiting booking', async () => {
    const f = await fixture();
    const identified = await grant(f);
    let acquired!: () => void;
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const blocker = ctx.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
      acquired();
      await gate;
    });
    await ready;
    const reset = ctx.http
      .post(`/api/employees/${f.employee.id}/terminal-credentials/pin/reset`)
      .set('Authorization', `Bearer ${f.hrToken}`)
      .send({})
      .then((result) => result);
    async function waitFor(count: number) {
      let waiting = 0;
      for (let attempt = 0; attempt < 100 && waiting < count; attempt += 1) {
        const locks = await ctx.prisma.$queryRaw<Array<{ count: number }>>`
          SELECT COUNT(*)::int AS count FROM pg_locks
          WHERE locktype = 'advisory' AND objid = 7261500 AND NOT granted
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
        waiting = locks[0]?.count ?? 0;
        if (waiting < count)
          await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return waiting;
    }
    let firstWaiting = 0;
    let bothWaiting = 0;
    let pending: Promise<{ status: number }> | undefined;
    try {
      firstWaiting = await waitFor(1);
      pending = book(f.deviceToken, identified.grant, 'clock-in').then(
        (result) => result,
      );
      bothWaiting = await waitFor(2);
    } finally {
      release();
      await blocker;
    }
    expect(firstWaiting).toBe(1);
    expect(bothWaiting).toBe(2);
    const replacement = await reset;
    expect(replacement.status).toBe(201);
    const denied = await pending;
    expect(denied?.status).toBe(409);
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
    expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(0);
    expect(
      (await ctx.prisma.terminalBookingGrant.findFirstOrThrow()).consumedAt,
    ).toBeNull();
  });

  it('caps an identify grant at local midnight on a DST day', async () => {
    const f = await fixture();
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'setInterval', 'setTimeout'],
    });
    jest.setSystemTime(new Date('2026-03-29T21:59:45.000Z'));
    try {
      const identified = await grant(f);
      const stored = await ctx.prisma.terminalBookingGrant.findFirstOrThrow();
      expect(stored.expiresAt.toISOString()).toBe('2026-03-29T22:00:00.000Z');
      jest.setSystemTime(new Date('2026-03-29T22:00:00.001Z'));
      await book(f.deviceToken, identified.grant, 'clock-in').expect(409);
      expect(await ctx.prisma.timeEntry.count()).toBe(0);
      expect(await ctx.prisma.terminalChallengeRedemption.count()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('retains an unconsumed grant after missing, stale or outside-geofence positions', async () => {
    const f = await fixture({ geofence: true });
    const identified = await grant(f);
    expect(identified.requiresLocation).toBe(true);
    await book(f.deviceToken, identified.grant, 'clock-in').expect(400);
    const position = {
      latitude: 49.7913,
      longitude: 9.9534,
      accuracyMeters: 8,
      positionTimestamp: new Date().toISOString(),
    };
    await book(f.deviceToken, identified.grant, 'clock-in', {
      ...position,
      positionTimestamp: new Date(Date.now() - 5 * 60_000).toISOString(),
    }).expect(403);
    await book(f.deviceToken, identified.grant, 'clock-in', {
      ...position,
      latitude: 50.1,
    }).expect(403);
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
    expect(
      (await ctx.prisma.terminalBookingGrant.findFirstOrThrow()).consumedAt,
    ).toBeNull();
    await book(f.deviceToken, identified.grant, 'clock-in', position).expect(
      201,
    );
    const entry = await ctx.prisma.timeEntry.findFirstOrThrow();
    expect(Number(entry.latitude)).toBeCloseTo(position.latitude);
    expect(Number(entry.terminalDistanceMeters)).toBe(0);
    const audit = await ctx.prisma.terminalAuditEvent.findMany();
    for (const event of audit)
      expect(event.canonicalPayload).not.toMatch(
        /latitude|longitude|accuracyMeters|positionTimestamp/,
      );
  });

  it('checks Team mode inside a booking transaction queued behind a committed Solo switch', async () => {
    const f = await fixture({ ownerOnly: true });
    const identified = await grant(f);
    await ctx.prisma.installationSettings.upsert({
      where: { id: 1 },
      create: { id: 1, mode: 'Team' },
      update: {},
    });
    let acquired!: () => void;
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      acquired = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const switchMode = ctx.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7261500)`;
      acquired();
      await gate;
      await tx.installationSettings.update({
        where: { id: 1 },
        data: {
          mode: 'Solo',
          ownerEmployeeId: f.hr.id,
          revision: { increment: 1 },
        },
      });
    });
    await ready;
    const pending = book(f.deviceToken, identified.grant, 'clock-in').then(
      (result) => result,
    );
    let waiting = 0;
    try {
      for (let attempt = 0; attempt < 100 && waiting === 0; attempt += 1) {
        const locks = await ctx.prisma.$queryRaw<Array<{ count: number }>>`
          SELECT COUNT(*)::int AS count FROM pg_locks
          WHERE locktype = 'advisory' AND objid = 7261500 AND NOT granted
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;
        waiting = locks[0]?.count ?? 0;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
      }
    } finally {
      release();
      await switchMode;
    }
    const denied = await pending;
    expect(waiting).toBe(1);
    expect(denied.status).toBe(403);
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
    expect(
      (await ctx.prisma.terminalBookingGrant.findFirstOrThrow()).consumedAt,
    ).toBeNull();
  });

  it('keeps redacted, chained audit events after terminal deletion and rejects in-place mutation', async () => {
    const f = await fixture();
    const identified = await grant(f);
    await book(f.deviceToken, identified.grant, 'clock-in').expect(201);
    const oldEvents = await ctx.prisma.terminalAuditEvent.findMany({
      orderBy: { sequence: 'asc' },
    });
    const oldIds = oldEvents.map((event) => event.id);
    await ctx.http
      .delete(`/api/terminals/${f.terminalId}/permanent`)
      .set('Authorization', `Bearer ${f.hrToken}`)
      .expect(204);
    expect(
      await ctx.prisma.terminalAuditEvent.count({
        where: { id: { in: oldIds } },
      }),
    ).toBe(oldIds.length);
    const events = await ctx.prisma.terminalAuditEvent.findMany({
      orderBy: { sequence: 'asc' },
    });
    let previous = '0'.repeat(64);
    for (const event of events) {
      expect(event.previousHash).toBe(previous);
      expect(event.hash).toBe(
        createHmac('sha256', process.env.TERMINAL_AUDIT_KEY ?? '')
          .update(`${previous}\n${event.canonicalPayload}`)
          .digest('hex'),
      );
      expect(event.canonicalPayload).not.toContain(f.pin);
      expect(event.canonicalPayload).not.toContain(identified.grant);
      expect(event.canonicalPayload).not.toContain(f.deviceToken);
      expect(event.canonicalPayload).not.toMatch(
        /pinHash|pepper|password|latitude|longitude/,
      );
      previous = event.hash;
    }
    const audit = await ctx.http
      .get(`/api/terminals/audit-events?terminalId=${f.terminalId}&limit=2`)
      .set('Authorization', `Bearer ${f.hrToken}`)
      .expect(200);
    expect(audit.headers['cache-control']).toContain('no-store');
    expect(audit.body.items).toHaveLength(2);
    expect(audit.body.nextCursor).toMatch(/^\d+$/);
    expect(JSON.stringify(audit.body)).not.toMatch(
      /canonicalPayload|previousHash|keyVersion|pinHash/,
    );
    const event = events[0];
    await expect(
      ctx.prisma.terminalAuditEvent.update({
        where: { sequence: event.sequence },
        data: { result: 'TAMPERED' },
      }),
    ).rejects.toThrow();
    await expect(
      ctx.prisma.terminalAuditEvent.delete({
        where: { sequence: event.sequence },
      }),
    ).rejects.toThrow();
    expect(
      await ctx.prisma.terminalAuditEvent.findUnique({
        where: { sequence: event.sequence },
      }),
    ).toMatchObject({ result: event.result, hash: event.hash });
  });

  it('rolls back the booking, remembered activity, redemption and grant consumption if success audit fails', async () => {
    const f = await fixture({ activitySelectionEnabled: true });
    const remembered = await activity(f.employee.id, 'PREVIOUS');
    const chosen = await activity(f.employee.id, 'NEW');
    await ctx.prisma.employee.update({
      where: { id: f.employee.id },
      data: { lastTerminalActivityId: remembered.id },
    });
    const identified = await grant(f);
    // This transient fault exists only in the connection checked by ctx.reset().
    // It rejects a success audit while allowing the durable rejection audit.
    await ctx.prisma
      .$executeRawUnsafe(`CREATE FUNCTION e2e_reject_terminal_booking_audit()
      RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW."timeEntryId" IS NOT NULL THEN RAISE EXCEPTION 'Synthetic E2E audit write failure'; END IF;
      RETURN NEW; END $$`);
    try {
      await ctx.prisma
        .$executeRawUnsafe(`CREATE TRIGGER e2e_terminal_booking_audit_failure
        BEFORE INSERT ON "TerminalAuditEvent" FOR EACH ROW
        EXECUTE FUNCTION e2e_reject_terminal_booking_audit()`);
      const result = await book(f.deviceToken, identified.grant, 'clock-in', {
        activityId: chosen.id,
      });
      expect(result.status).toBeGreaterThanOrEqual(500);
      await expectUnbooked(f.employee.id, remembered.id);
    } finally {
      await ctx.prisma.$executeRawUnsafe(
        'DROP TRIGGER IF EXISTS e2e_terminal_booking_audit_failure ON "TerminalAuditEvent"',
      );
      await ctx.prisma.$executeRawUnsafe(
        'DROP FUNCTION IF EXISTS e2e_reject_terminal_booking_audit()',
      );
    }
    await book(f.deviceToken, identified.grant, 'clock-in', {
      activityId: chosen.id,
    }).expect(201);
    expect(await ctx.prisma.timeEntry.count()).toBe(1);
  });

  it('returns a retriable booking conflict if the activity FK fails after validation', async () => {
    const f = await fixture({ activitySelectionEnabled: true });
    const chosen = await activity(f.employee.id, 'FK-CONFLICT');
    const identified = await grant(f);
    // Fault-inject a disappearing activity immediately before INSERT, only
    // on this suite's isolated PostgreSQL database.
    await ctx.prisma.$executeRaw`
      CREATE FUNCTION e2e_remove_activity_before_booking()
      RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        DELETE FROM "Activity" WHERE id = NEW."activityId";
        RETURN NEW;
      END $$
    `;
    try {
      await ctx.prisma.$executeRaw`
        CREATE TRIGGER e2e_activity_fk_failure BEFORE INSERT ON "TimeEntry"
        FOR EACH ROW EXECUTE FUNCTION e2e_remove_activity_before_booking()
      `;
      const result = await book(f.deviceToken, identified.grant, 'clock-in', {
        activityId: chosen.id,
      }).expect(409);
      expect(result.body.code).toBe('TERMINAL_BOOKING_CONFLICT');
      await expectUnbooked(f.employee.id, null);
    } finally {
      await ctx.prisma
        .$executeRaw`DROP TRIGGER IF EXISTS e2e_activity_fk_failure ON "TimeEntry"`;
      await ctx.prisma
        .$executeRaw`DROP FUNCTION IF EXISTS e2e_remove_activity_before_booking()`;
    }
    await book(f.deviceToken, identified.grant, 'clock-in', {
      activityId: chosen.id,
    }).expect(201);
  });
});
