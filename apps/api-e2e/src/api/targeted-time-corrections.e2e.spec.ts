import { randomUUID } from 'node:crypto';
import type { Prisma, TimeEntry } from '@prisma/client';
import { RequestNotificationService } from '../../../api/src/app/notifications/request-notification.service';
import { EmployeesService } from '../../../api/src/app/employees/employees.service';
import type { RequestDto } from '../../../api/src/app/requests/requests.dto';
import { TimeAdjustmentsService } from '../../../api/src/app/requests/time-adjustments.service';
import {
  createTestApp,
  login,
  seedEmployee,
  seedProject,
  type TestContext,
} from '../support/test-app';

const IN = '2026-05-04T06:00:00.000Z'; // 08:00 Europe/Berlin
const OUT = '2026-05-04T14:00:00.000Z'; // 16:00 Europe/Berlin
const EXTENDED = '2026-05-04T15:00:00.000Z';
const LATER = '2026-05-04T07:00:00.000Z';
const EARLY = '2026-05-04T04:00:00.000Z'; // outside the explicit 07–18 frame
const RULES = [
  { afterMinutes: 360, breakMinutes: 30 },
  { afterMinutes: 540, breakMinutes: 45 },
];
type Person = { id: string; token: string };
type Body = Record<string, unknown>;
type EntryExtra = Partial<Prisma.TimeEntryUncheckedCreateInput>;

describe('Targeted TimeAdjustment corrections (#43)', () => {
  let ctx: TestContext;
  let owner: Person, manager: Person, other: Person, hr: Person;
  let scheduleId: string;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });
  beforeEach(async () => {
    await ctx.reset();
    const schedule = await ctx.prisma.workSchedule.create({
      data: {
        name: 'Correction frame',
        frameStart: '07:00',
        frameEnd: '18:00',
        breakRules: RULES,
      },
    });
    scheduleId = schedule.id;
    async function person(
      name: string,
      role: 'Employee' | 'Manager' | 'HRAdmin',
      managerId?: string,
    ): Promise<Person> {
      const row = await seedEmployee(ctx.prisma, {
        personalNo: name,
        firstName: name,
        lastName: 'Example',
        email: `${name}@test.local`,
        role,
        managerId,
        workScheduleId: scheduleId,
      });
      return { id: row.id, token: await login(ctx.http, row.email) };
    }
    manager = await person('correction-manager', 'Manager');
    owner = await person('correction-owner', 'Employee', manager.id);
    other = await person('correction-other', 'Employee', manager.id);
    hr = await person('correction-hr', 'HRAdmin');
    await ctx.prisma.installationSettings.create({
      data: { id: 1, mode: 'Team', setupCompleted: true },
    });
  });

  function entry(extra: EntryExtra = {}): Promise<TimeEntry> {
    return ctx.prisma.timeEntry.create({
      data: {
        employeeId: owner.id,
        clockIn: new Date(IN),
        clockOut: new Date(OUT),
        source: 'Pwa',
        status: 'Approved',
        approvalMode: 'Team',
        breakRules: RULES,
        ...extra,
      },
    });
  }
  function postRequest(extra: Body = {}, who = owner) {
    return ctx.http
      .post('/api/requests')
      .set('Authorization', `Bearer ${who.token}`)
      .send({
        employeeId: who.id,
        type: 'TimeAdjustment',
        from: IN,
        to: EXTENDED,
        reason: 'Correct recorded working time',
        ...extra,
      });
  }
  async function correction(row: TimeEntry, extra: Body = {}) {
    const response = await postRequest({
      targetTimeEntryId: row.id,
      expectedTargetRevision: row.revision,
      ...extra,
    }).expect(201);
    return response.body as RequestDto;
  }
  function decide(
    id: string,
    route = 'manager-approve',
    who = manager,
    extra: Body = {},
  ) {
    return ctx.http
      .post(`/api/requests/${id}/${route}`)
      .set('Authorization', `Bearer ${who.token}`)
      .send({ actorId: who.id, note: 'Checked correction', ...extra });
  }
  function frameDecision(id: string, revision = 0, stage = 'Manager') {
    const who = stage === 'HR' ? hr : manager;
    return ctx.http
      .post(`/api/timeentries/${id}/approval`)
      .set('Authorization', `Bearer ${who.token}`)
      .send({ revision, stage, outcome: 'Approve' });
  }
  function targets(who = owner) {
    return ctx.http
      .get('/api/requests/time-adjustment-targets')
      .set('Authorization', `Bearer ${who.token}`);
  }
  function linkedAudit(id: string, who = owner) {
    return ctx.http
      .get(`/api/requests/${id}/time-entry-audit`)
      .set('Authorization', `Bearer ${who.token}`);
  }
  function listEntries() {
    return ctx.http
      .get(`/api/timeentries?employeeId=${owner.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
  }
  function account() {
    return ctx.http
      .get(`/api/accounts/${owner.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
  }
  function currentEntry(id: string) {
    return ctx.prisma.timeEntry.findUniqueOrThrow({ where: { id } });
  }
  function currentRequest(id: string) {
    return ctx.prisma.request.findUniqueOrThrow({ where: { id } });
  }
  function events(id: string) {
    return ctx.prisma.requestEvent.findMany({
      where: { requestId: id },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
  }
  function audits(id: string) {
    return ctx.prisma.timeEntryAudit.findMany({
      where: { timeEntryId: id },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
  }
  async function returned(row: TimeEntry, extra: Body = {}) {
    const request = await correction(row, extra);
    const response = await decide(request.id, 'return', manager, {
      note: 'Please explain the change',
    }).expect(201);
    expect(response.body.workflowState).toBe('Draft');
    return response.body as RequestDto;
  }
  function draftValues(request: RequestDto, extra: Body = {}) {
    return {
      from: request.from,
      to: request.to,
      reason: 'Reason clarified without rebinding',
      expectedUpdatedAt: request.updatedAt,
      ...extra,
    };
  }
  function save(request: RequestDto, extra: Body = {}) {
    return ctx.http
      .patch(`/api/requests/${request.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(draftValues(request, extra));
  }
  function resubmit(request: RequestDto, extra: Body = {}) {
    return ctx.http
      .post(`/api/requests/${request.id}/resubmit`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send(draftValues(request, extra));
  }
  async function unchangedDecisionState(id: string, timeEntryId: string) {
    return {
      request: await currentRequest(id),
      entry: await currentEntry(timeEntryId),
      events: await events(id),
      audits: await audits(timeEntryId),
    };
  }

  it.each([
    {
      label: '08–16 → 08–17',
      from: IN,
      to: EXTENDED,
      gross: 540,
      breaks: 45,
      net: 495,
      route: 'approve',
    },
    {
      label: '08–16 → 09–16',
      from: LATER,
      to: OUT,
      gross: 420,
      breaks: 30,
      net: 390,
      route: 'manager-approve',
    },
  ])(
    '$label updates the same ID once, preserves metadata/policy/history and recalculates views',
    async ({ from, to, gross, breaks, net, route }) => {
      const project = await seedProject(ctx.prisma, {
        code: 'CORRECT',
        assigneeIds: [owner.id],
        serviceOrders: [{ orderNo: 'C-1', title: 'Existing order' }],
      });
      const group = randomUUID();
      const row = await entry({
        projectId: project.id,
        serviceOrderId: project.serviceOrders[0].id,
        status: route === 'manager-approve' ? 'Pending' : 'Approved',
        approvalMode: route === 'manager-approve' ? null : 'Team',
        activity: 'Original activity',
        note: 'Original private note',
        billable: true,
        captureGroupId: group,
      });
      const originalAudit = await ctx.prisma.timeEntryAudit.create({
        data: {
          timeEntryId: row.id,
          actorId: owner.id,
          action: 'BookingCreated',
          after: { clockIn: IN, clockOut: OUT },
        },
      });
      const beforeAccount = (await account().expect(200)).body;
      const request = await correction(row, { from, to });
      expect(request).toMatchObject({
        targetTimeEntryId: row.id,
        expectedTargetRevision: 0,
        requiresApproval: false,
        workflowState: 'PendingManager',
        targetTimeEntryBefore: {
          id: row.id,
          revision: 0,
          clockIn: IN,
          clockOut: OUT,
          summary: { grossMinutes: 480, breakMinutes: 30, netMinutes: 450 },
        },
      });
      expect(await currentEntry(row.id)).toEqual(row);
      expect((await linkedAudit(request.id).expect(200)).body).toEqual([]);
      // Current schedule changes must not replace the booked break-policy snapshot.
      await ctx.prisma.workSchedule.update({
        where: { id: scheduleId },
        data: { breakRules: [] },
      });
      const started = Date.now();
      const final = await decide(request.id, route).expect(201);
      expect(final.body).toMatchObject({
        id: request.id,
        status: 'Approved',
        workflowState: 'Approved',
        hrConfirmedAt: null,
        approverId: manager.id,
      });
      expect(final.body.targetTimeEntryBefore).toEqual(
        request.targetTimeEntryBefore,
      );
      expect(await ctx.prisma.timeEntry.count()).toBe(1);
      expect(await currentEntry(row.id)).toMatchObject({
        id: row.id,
        revision: 1,
        clockIn: new Date(from),
        clockOut: new Date(to),
        projectId: row.projectId,
        serviceOrderId: row.serviceOrderId,
        activity: row.activity,
        note: row.note,
        billable: true,
        captureGroupId: group,
        breakRules: RULES,
        source: 'Pwa',
        approvalMode: row.approvalMode,
        status: 'Approved',
      });
      const listed = (await listEntries().expect(200)).body;
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({
        id: row.id,
        summary: { grossMinutes: gross, breakMinutes: breaks, netMinutes: net },
      });
      const report = await ctx.http
        .get(
          `/api/reports/working-times?from=2026-05-04&to=2026-05-04&employeeId=${owner.id}`,
        )
        .set('Authorization', `Bearer ${hr.token}`)
        .expect(200);
      expect(report.body.rows).toHaveLength(1);
      expect(report.body.rows[0].id).toBe(row.id);
      expect(report.body.totals).toEqual({
        grossMinutes: gross,
        breakMinutes: breaks,
        netMinutes: net,
      });
      const afterAccount = (await account().expect(200)).body;
      expect(afterAccount.overtimeMinutes - beforeAccount.overtimeMinutes).toBe(
        net - 450,
      );
      const history = await audits(row.id);
      expect(history).toHaveLength(2);
      expect(history.find((event) => event.id === originalAudit.id)).toEqual(
        originalAudit,
      );
      const linked = (await linkedAudit(request.id).expect(200)).body;
      expect(linked).toHaveLength(1);
      expect(linked[0]).toMatchObject({
        requestId: request.id,
        timeEntryId: row.id,
        actorId: manager.id,
        action: 'FrameRequestCorrected',
        reason: request.reason,
        before: request.targetTimeEntryBefore,
        after: {
          id: row.id,
          revision: 1,
          clockIn: from,
          clockOut: to,
          summary: {
            grossMinutes: gross,
            breakMinutes: breaks,
            netMinutes: net,
          },
        },
      });
      expect(Date.parse(linked[0].occurredAt)).toBeGreaterThanOrEqual(started);
      expect(Date.parse(linked[0].occurredAt)).toBeLessThanOrEqual(Date.now());
      expect((await events(request.id)).map((event) => event.kind)).toEqual([
        'Submitted',
        'ManagerApproved',
      ]);
    },
  );

  it('captures the server original, ignores forged before/owner, and authorizes linked audit by JWT', async () => {
    const row = await entry();
    const request = await correction(row, {
      employeeId: other.id,
      targetTimeEntryBefore: { id: other.id, revision: 999, clockIn: EARLY },
    });
    expect(request).toMatchObject({
      employeeId: owner.id,
      targetTimeEntryBefore: {
        id: row.id,
        revision: 0,
        clockIn: IN,
        clockOut: OUT,
      },
    });
    expect((await currentRequest(request.id)).targetTimeEntryBefore).toEqual(
      request.targetTimeEntryBefore,
    );
    await decide(request.id, 'manager-approve', manager, {
      actorId: hr.id,
    }).expect(201);
    const linked = (await linkedAudit(request.id, manager).expect(200)).body;
    expect(linked[0].actorId).toBe(manager.id);
    expect((await linkedAudit(request.id, hr).expect(200)).body).toEqual(
      linked,
    );
    await linkedAudit(request.id, other).expect(403);
    await ctx.http
      .get(`/api/requests/${request.id}/time-entry-audit`)
      .expect(401);
  });

  it('retains the omitted-pair missing-booking flow and links its newly added entry audit', async () => {
    const response = await postRequest({ to: OUT }).expect(201);
    const request = response.body as RequestDto;
    expect(request).toMatchObject({
      targetTimeEntryId: null,
      expectedTargetRevision: null,
      targetTimeEntryBefore: null,
    });
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
    await decide(request.id, 'approve').expect(201);
    expect(await ctx.prisma.timeEntry.count()).toBe(1);
    const rows = await ctx.prisma.timeEntry.findMany();
    expect(rows[0]).toMatchObject({
      employeeId: owner.id,
      clockIn: new Date(IN),
      clockOut: new Date(OUT),
      source: 'Manual',
      status: 'Approved',
      approvalMode: 'Team',
      breakRules: RULES,
    });
    expect((await linkedAudit(request.id).expect(200)).body).toEqual([
      expect.objectContaining({
        requestId: request.id,
        timeEntryId: rows[0].id,
        actorId: manager.id,
        action: 'RequestMissingBookingAdded',
        before: null,
        after: expect.objectContaining({ clockIn: IN, clockOut: OUT }),
      }),
    ]);
  });

  it('lists only own closed nonvoided Pending/Approved Team or legacy-null targets', async () => {
    const eligible = [
      await entry(),
      await entry({
        status: 'Pending',
        requiresApproval: true,
        clockIn: new Date('2026-05-05T06:00:00Z'),
        clockOut: new Date('2026-05-05T14:00:00Z'),
      }),
      await entry({
        approvalMode: null,
        clockIn: new Date('2026-05-06T06:00:00Z'),
        clockOut: new Date('2026-05-06T14:00:00Z'),
      }),
    ];
    await entry({ employeeId: other.id });
    await entry({ clockOut: null, status: 'Open' });
    await entry({ voidedAt: new Date() });
    await entry({ status: 'Rejected' });
    await entry({
      approvalMode: 'Solo',
      clockIn: new Date('2026-05-07T06:00:00Z'),
      clockOut: new Date('2026-05-07T14:00:00Z'),
    });
    const expected = eligible.map((row) => row.id).sort();
    for (const legacyInstallation of [false, true]) {
      if (legacyInstallation)
        await ctx.prisma.installationSettings.deleteMany();
      const response = await targets().expect(200);
      expect(response.body.map((row: { id: string }) => row.id).sort()).toEqual(
        expected,
      );
      expect(response.body[0].summary).toEqual({
        grossMinutes: 480,
        breakMinutes: 30,
        netMinutes: 450,
      });
    }
  });

  it('uses a static GET, takes listing identity only from JWT, and validates the date filter', async () => {
    const own = await entry();
    await entry({ employeeId: other.id });
    const next = await entry({
      clockIn: new Date('2026-05-05T06:00:00Z'),
      clockOut: new Date('2026-05-05T14:00:00Z'),
    });
    await ctx.http.get('/api/requests/time-adjustment-targets').expect(401);
    const listed = await targets()
      .query({ employeeId: other.id, from: IN, to: OUT })
      .send({ employeeId: other.id })
      .expect(200);
    expect(listed.body.map((row: { id: string }) => row.id)).toEqual([own.id]);
    expect(
      (await targets().query({ from: OUT }).expect(200)).body.map(
        (row: { id: string }) => row.id,
      ),
    ).toEqual([next.id]);
    await targets().query({ from: 'not-a-date' }).expect(400);
    await targets().query({ from: OUT, to: IN }).expect(400);
    await ctx.http
      .post('/api/requests/time-adjustment-targets')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({})
      .expect(404);
  });

  it('keeps Solo direct owner correction separate and never exposes Team requests/targets in Solo', async () => {
    const row = await entry({ approvalMode: 'Solo' });
    const archived = await entry({
      clockIn: new Date('2026-05-05T06:00:00Z'),
      clockOut: new Date('2026-05-05T14:00:00Z'),
    });
    const pending = await correction(archived, {
      from: '2026-05-05T06:00:00.000Z',
      to: '2026-05-05T15:00:00.000Z',
    });
    await ctx.prisma.employee.update({
      where: { id: owner.id },
      data: { role: 'HRAdmin' },
    });
    await ctx.prisma.installationSettings.update({
      where: { id: 1 },
      data: { mode: 'Solo', ownerEmployeeId: owner.id },
    });
    await targets().expect(403);
    await targets(hr).expect(403);
    await postRequest().expect(403);
    await decide(pending.id).expect(403);
    await ctx.http
      .patch(`/api/timeentries/${row.id}/correct`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        clockIn: IN,
        clockOut: EXTENDED,
        revision: 0,
        reason: 'Solo owner fixes a forgotten hour',
      })
      .expect(200);
    expect(await currentEntry(row.id)).toMatchObject({
      id: row.id,
      revision: 1,
      clockOut: new Date(EXTENDED),
      status: 'Approved',
      approvalMode: 'Solo',
      requiresApproval: false,
    });
    expect((await audits(row.id)).map((event) => event.action)).toEqual([
      'Corrected',
    ]);
    expect(await currentEntry(archived.id)).toEqual(archived);
    expect((await currentRequest(pending.id)).workflowState).toBe(
      'PendingManager',
    );
  });

  it('rejects foreign and nonexistent targets even if employeeId is forged', async () => {
    const foreign = await entry({ employeeId: other.id });
    for (const targetTimeEntryId of [foreign.id, randomUUID()]) {
      await postRequest({
        targetTimeEntryId,
        expectedTargetRevision: 0,
        employeeId: other.id,
      }).expect(403);
    }
    expect(await currentEntry(foreign.id)).toEqual(foreign);
    expect(await ctx.prisma.request.count()).toBe(0);
    expect(await ctx.prisma.timeEntryAudit.count()).toBe(0);
  });

  it('rejects open, voided, rejected and Solo target bindings without a request/event/audit', async () => {
    const rows = [
      await entry({ status: 'Open', clockOut: null }),
      await entry({ voidedAt: new Date() }),
      await entry({ status: 'Rejected' }),
      await entry({ approvalMode: 'Solo' }),
    ];
    for (const row of rows) {
      await postRequest({
        targetTimeEntryId: row.id,
        expectedTargetRevision: 0,
      }).expect(409);
      expect(await currentEntry(row.id)).toEqual(row);
    }
    expect(await ctx.prisma.request.count()).toBe(0);
    expect(await ctx.prisma.requestEvent.count()).toBe(0);
    expect(await ctx.prisma.timeEntryAudit.count()).toBe(0);
  });

  it('requires a complete target/version pair, validates versions, and rejects stale originals', async () => {
    const row = await entry();
    for (const binding of [
      { targetTimeEntryId: row.id },
      { expectedTargetRevision: 0 },
      { targetTimeEntryId: row.id, expectedTargetRevision: null },
      { targetTimeEntryId: null, expectedTargetRevision: 0 },
      { targetTimeEntryId: row.id, expectedTargetRevision: -1 },
      { targetTimeEntryId: row.id, expectedTargetRevision: 0.5 },
      { targetTimeEntryId: row.id, expectedTargetRevision: 'invalid' },
      { targetTimeEntryId: 'not-a-uuid', expectedTargetRevision: 0 },
    ])
      await postRequest(binding).expect(400);
    await postRequest({
      targetTimeEntryId: row.id,
      expectedTargetRevision: 1,
    }).expect(409);
    expect(await currentEntry(row.id)).toEqual(row);
    expect(await ctx.prisma.request.count()).toBe(0);
  });

  it('forbids correction fields on non-TimeAdjustment requests, including the vacation endpoint', async () => {
    const row = await entry();
    for (const type of ['HomeOffice', 'SpecialLeave', 'Vacation']) {
      await postRequest({
        type,
        targetTimeEntryId: row.id,
        expectedTargetRevision: 0,
      }).expect(400);
    }
    await ctx.http
      .post('/api/requests/vacation')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        employeeId: owner.id,
        from: IN,
        to: OUT,
        targetTimeEntryId: row.id,
        expectedTargetRevision: 0,
      })
      .expect(400);
    expect(await ctx.prisma.request.count()).toBe(0);
  });

  it('exempts precisely the unchanged target ID, never another same-day booking', async () => {
    const row = await entry();
    const adjacent = await entry({
      clockIn: new Date(OUT),
      clockOut: new Date(EXTENDED),
    });
    await postRequest({
      targetTimeEntryId: row.id,
      expectedTargetRevision: 0,
    }).expect(409);
    // Keeping the original interval is legal; the adjacent booking is not overlapping.
    const request = await correction(row, { to: OUT });
    await decide(request.id).expect(201);
    expect(await currentEntry(adjacent.id)).toEqual(adjacent);
    expect(await ctx.prisma.timeEntry.count()).toBe(2);
    expect(await currentEntry(row.id)).toMatchObject({
      revision: 1,
      clockOut: new Date(OUT),
    });
  });

  it('does not exempt overlaps for missing-booking requests with omitted or explicitly null binding', async () => {
    const row = await entry();
    for (const binding of [
      {},
      { targetTimeEntryId: null, expectedTargetRevision: null },
    ]) {
      await postRequest(binding).expect(409);
    }
    expect(await currentEntry(row.id)).toEqual(row);
    expect(await ctx.prisma.request.count()).toBe(0);
  });

  it.each(['approve', 'manager-approve'])(
    '%s forces outside-frame proposed values through manager → HR and materializes only at the final stage',
    async (route) => {
      const row = await entry();
      const from = route === 'approve' ? IN : EARLY;
      const request = await correction(row, { from });
      if (route === 'approve') {
        expect(request.requiresApproval).toBe(false);
        // Re-evaluate proposed values against the current frame, not only the
        // stored request flag or the target's old approval state.
        await ctx.prisma.workSchedule.update({
          where: { id: scheduleId },
          data: { frameEnd: '16:00' },
        });
      } else expect(request.requiresApproval).toBe(true);
      await decide(request.id, 'hr-confirm', hr).expect(409);
      const managed = await decide(request.id, route, manager, {
        requiresHrConfirmation: false,
      }).expect(201);
      expect(managed.body).toMatchObject({
        status: 'Submitted',
        workflowState: 'PendingHr',
        requiresApproval: true,
        approverId: manager.id,
        hrConfirmedAt: null,
      });
      expect(await currentEntry(row.id)).toEqual(row);
      expect(await audits(row.id)).toEqual([]);
      await decide(request.id, 'hr-confirm', owner).expect(403);
      await decide(request.id, 'hr-confirm', manager).expect(403);
      const final = await decide(request.id, 'hr-confirm', hr).expect(201);
      expect(final.body).toMatchObject({
        status: 'Approved',
        workflowState: 'Approved',
      });
      expect(final.body.hrConfirmedAt).not.toBeNull();
      expect(await currentEntry(row.id)).toMatchObject({
        id: row.id,
        revision: 1,
        clockIn: new Date(from),
        clockOut: new Date(EXTENDED),
        status: 'Approved',
        requiresApproval: true,
        frameApproverId: null,
        frameApprovedRevision: null,
      });
      expect(await ctx.prisma.timeEntry.count()).toBe(1);
      expect((await events(request.id)).map((event) => event.kind)).toEqual([
        'Submitted',
        'ManagerApproved',
        'HrConfirmed',
      ]);
      expect((await linkedAudit(request.id).expect(200)).body).toEqual([
        expect.objectContaining({
          requestId: request.id,
          actorId: hr.id,
          before: expect.objectContaining({ clockIn: IN, clockOut: OUT }),
          after: expect.objectContaining({ clockIn: from, clockOut: EXTENDED }),
        }),
      ]);
    },
  );

  it('never reuses #41 approval of old values to authorize a changed outside-frame interval', async () => {
    const row = await entry({
      clockIn: new Date(EARLY),
      status: 'Pending',
      requiresApproval: true,
    });
    await frameDecision(row.id).expect(201);
    await frameDecision(row.id, 1, 'HR').expect(201);
    const approved = await currentEntry(row.id);
    const oldAudits = await audits(row.id);
    expect(approved).toMatchObject({ revision: 2, status: 'Approved' });
    const changedFrom = '2026-05-04T03:00:00.000Z';
    const request = await correction(approved, { from: changedFrom });
    expect(request.requiresApproval).toBe(true);
    await decide(request.id, 'hr-confirm', hr).expect(409);
    await decide(request.id).expect(201);
    expect((await currentRequest(request.id)).workflowState).toBe('PendingHr');
    expect(await currentEntry(row.id)).toEqual(approved);
    expect(await audits(row.id)).toEqual(oldAudits);
    await decide(request.id, 'hr-confirm', hr).expect(201);
    expect(await currentEntry(row.id)).toMatchObject({
      revision: 3,
      clockIn: new Date(changedFrom),
      frameApproverId: null,
      frameApprovedRevision: null,
    });
    for (const audit of oldAudits) {
      expect(
        (await audits(row.id)).find((event) => event.id === audit.id),
      ).toEqual(audit);
    }
    await frameDecision(row.id, 2, 'HR').expect(409);
    const history = await ctx.http
      .get(`/api/timeentries/${row.id}/approval-history`)
      .set('Authorization', `Bearer ${owner.token}`)
      .expect(200);
    expect(history.body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          requestId: request.id,
          action: 'FrameRequestCorrected',
        }),
      ]),
    );
  });

  it('return → reason-only save/resubmit retains binding, version, exact before snapshot and ID', async () => {
    const row = await entry();
    const request = await returned(row);
    const saved = await save(request, {
      targetTimeEntryBefore: { clockIn: EARLY, revision: 99 },
    }).expect(200);
    expect(saved.body).toMatchObject({
      id: request.id,
      workflowState: 'Draft',
      targetTimeEntryId: row.id,
      expectedTargetRevision: 0,
      targetTimeEntryBefore: request.targetTimeEntryBefore,
    });
    const submitted = await resubmit(saved.body).expect(201);
    expect(submitted.body).toMatchObject({
      id: request.id,
      workflowState: 'PendingManager',
      targetTimeEntryId: row.id,
      expectedTargetRevision: 0,
      targetTimeEntryBefore: request.targetTimeEntryBefore,
    });
    expect(await currentEntry(row.id)).toEqual(row);
    await decide(request.id).expect(201);
    expect(await ctx.prisma.request.count()).toBe(1);
    expect((await events(request.id)).map((event) => event.kind)).toEqual([
      'Submitted',
      'Returned',
      'Resubmitted',
      'ManagerApproved',
    ]);
  });

  it('denies rebinding, removing the target, or changing the expected revision on both draft paths', async () => {
    const row = await entry();
    const alternative = await entry({
      clockIn: new Date('2026-05-05T06:00:00Z'),
      clockOut: new Date('2026-05-05T14:00:00Z'),
    });
    const request = await returned(row);
    for (const extra of [
      { targetTimeEntryId: alternative.id, expectedTargetRevision: 0 },
      { targetTimeEntryId: null, expectedTargetRevision: null },
      { expectedTargetRevision: 1 },
    ]) {
      await save(request, extra).expect(400);
      await resubmit(request, extra).expect(400);
    }
    expect(await currentRequest(request.id)).toMatchObject({
      workflowState: 'Draft',
      targetTimeEntryId: row.id,
      expectedTargetRevision: 0,
      targetTimeEntryBefore: request.targetTimeEntryBefore,
    });
    expect((await events(request.id)).map((event) => event.kind)).toEqual([
      'Submitted',
      'Returned',
    ]);
  });

  it('rejects a stale target after return with 409 instead of silently refreshing the original snapshot', async () => {
    const row = await entry();
    const request = await returned(row);
    await ctx.http
      .patch(`/api/timeentries/${row.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ revision: 0, note: 'Changed after return' })
      .expect(200);
    const before = await unchangedDecisionState(request.id, row.id);
    await save(request).expect(409);
    await resubmit(request).expect(409);
    expect(await unchangedDecisionState(request.id, row.id)).toEqual(before);
    expect(before.request.targetTimeEntryBefore).toEqual(
      request.targetTimeEntryBefore,
    );
  });

  it('round-trips original/proposed DST spring-gap and repeated-fold instants with seconds through #42 revision and final correction', async () => {
    const cases = [
      {
        originalIn: '2026-03-29T01:59:17.123+01:00',
        originalOut: '2026-03-29T03:00:01.456+02:00',
        from: '2026-03-29T01:59:37.123+01:00',
        to: '2026-03-29T03:00:41.456+02:00',
      },
      {
        originalIn: '2026-10-25T02:15:17.123+02:00',
        originalOut: '2026-10-25T02:45:41.456+01:00',
        from: '2026-10-25T02:20:31.987+02:00',
        to: '2026-10-25T02:55:51.654+01:00',
      },
    ];
    for (const values of cases) {
      const row = await entry({
        clockIn: new Date(values.originalIn),
        clockOut: new Date(values.originalOut),
      });
      const original = {
        clockIn: new Date(values.originalIn).toISOString(),
        clockOut: new Date(values.originalOut).toISOString(),
      };
      const proposed = {
        from: new Date(values.from).toISOString(),
        to: new Date(values.to).toISOString(),
      };
      const request = await returned(row, { from: values.from, to: values.to });
      expect(request.targetTimeEntryBefore).toMatchObject(original);
      const saved = await save(request).expect(200);
      expect(saved.body).toMatchObject(proposed);
      const submitted = await resubmit(saved.body).expect(201);
      expect(submitted.body).toMatchObject({
        ...proposed,
        targetTimeEntryBefore: request.targetTimeEntryBefore,
      });
      await decide(request.id).expect(201);
      expect(await currentEntry(row.id)).toEqual(row);
      await decide(request.id, 'hr-confirm', hr).expect(201);
      const persisted = await currentEntry(row.id);
      expect(persisted.clockIn.toISOString()).toBe(proposed.from);
      expect(persisted.clockOut?.toISOString()).toBe(proposed.to);
      const linked = (await linkedAudit(request.id).expect(200)).body[0];
      expect(linked.before).toMatchObject(original);
      expect(linked.after).toMatchObject({
        clockIn: proposed.from,
        clockOut: proposed.to,
      });
      // Existing ungrouped Team summaries bill/report whole minutes.
      // Persisted timestamps above must still retain every millisecond.
      expect(linked.after.summary.grossMinutes).toBe(
        Math.floor(
          (Date.parse(proposed.to) - Date.parse(proposed.from)) / 60_000,
        ),
      );
    }
  });

  it.each(['Manager', 'HR'])(
    'a target changed before final %s approval leaves pending request, entry, events and audits untouched',
    async (stage) => {
      const row = await entry();
      const request = await correction(
        row,
        stage === 'HR' ? { from: EARLY } : {},
      );
      if (stage === 'HR') await decide(request.id).expect(201);
      await ctx.http
        .patch(`/api/timeentries/${row.id}`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ revision: 0, activity: 'New target revision' })
        .expect(200);
      const before = await unchangedDecisionState(request.id, row.id);
      await decide(
        request.id,
        stage === 'HR' ? 'hr-confirm' : 'manager-approve',
        stage === 'HR' ? hr : manager,
      ).expect(409);
      expect(await unchangedDecisionState(request.id, row.id)).toEqual(before);
      expect(before.request.workflowState).toBe(
        stage === 'HR' ? 'PendingHr' : 'PendingManager',
      );
    },
  );

  it.each(['metadata', 'split', 'frame approval'])(
    '%s increments the target revision and invalidates an outstanding correction',
    async (operation) => {
      const row = await entry({
        clockIn: new Date(EARLY),
        status: 'Pending',
        requiresApproval: true,
      });
      const request = await correction(row, { from: EARLY });
      if (operation === 'metadata') {
        await ctx.http
          .patch(`/api/timeentries/${row.id}`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ revision: 0, activity: 'Revised metadata' })
          .expect(200);
      } else if (operation === 'split') {
        await ctx.http
          .post(`/api/timeentries/${row.id}/split`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ revision: 0, at: '2026-05-04T10:00:00Z' })
          .expect(201);
      } else await frameDecision(row.id).expect(201);
      expect((await currentEntry(row.id)).revision).toBe(1);
      const before = await unchangedDecisionState(request.id, row.id);
      await decide(request.id).expect(409);
      expect(await unchangedDecisionState(request.id, row.id)).toEqual(before);
    },
  );

  it('serializes two disjoint correction requests for revision 0: exactly one final approval wins', async () => {
    const row = await entry();
    // Disjoint proposals deliberately avoid the independent request-overlap guard.
    const a = await correction(row, {
      from: '2026-05-05T06:00:00.000Z',
      to: '2026-05-05T14:00:00.000Z',
    });
    const b = await correction(row, {
      from: '2026-05-06T06:00:00.000Z',
      to: '2026-05-06T14:00:00.000Z',
    });
    expect(a.expectedTargetRevision).toBe(0);
    expect(b.expectedTargetRevision).toBe(0);
    const replies = await Promise.all([decide(a.id), decide(b.id)]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409]);
    const winner = replies[0].status === 201 ? a : b;
    const loser = winner.id === a.id ? b : a;
    expect(await currentEntry(row.id)).toMatchObject({
      id: row.id,
      revision: 1,
      clockIn: new Date(winner.from),
      clockOut: new Date(winner.to),
    });
    expect((await currentRequest(winner.id)).workflowState).toBe('Approved');
    expect((await currentRequest(loser.id)).workflowState).toBe(
      'PendingManager',
    );
    expect((await events(loser.id)).map((event) => event.kind)).toEqual([
      'Submitted',
    ]);
    expect(await ctx.prisma.timeEntry.count()).toBe(1);
    expect(await audits(row.id)).toEqual([
      expect.objectContaining({ requestId: winner.id }),
    ]);
  });

  it('rejects repeated final approvals without duplicate entry changes, events or linked audits', async () => {
    const row = await entry();
    const request = await correction(row);
    await decide(request.id, 'approve').expect(201);
    const before = await unchangedDecisionState(request.id, row.id);
    // Legacy assignment guards may return 403 before the state guard returns 409.
    for (const route of ['approve', 'manager-approve']) {
      const response = await decide(request.id, route);
      expect([403, 409]).toContain(response.status);
    }
    await decide(request.id, 'cancel', owner).expect(409);
    expect(await unchangedDecisionState(request.id, row.id)).toEqual(before);
    expect(
      before.events.filter((event) => event.kind === 'ManagerApproved'),
    ).toHaveLength(1);
    expect(before.audits).toHaveLength(1);
    expect(await ctx.prisma.timeEntry.count()).toBe(1);
  });

  it.each(['metadata', 'split', 'frame approval'])(
    'an in-flight final correction cannot overwrite a concurrent %s mutation',
    async (operation) => {
      const row = await entry({
        clockIn: new Date(EARLY),
        status: 'Pending',
        requiresApproval: true,
      });
      // Move proposed values into the frame so manager approval would otherwise be final.
      const request = await correction(row);
      expect(request.requiresApproval).toBe(false);
      const employees = ctx.app.get(EmployeesService);
      const getById = employees.getById.bind(employees);
      let release!: () => void;
      let arrived!: () => void;
      const waiting = new Promise<void>((resolve) => {
        arrived = resolve;
      });
      const barrier = new Promise<void>((resolve) => {
        release = resolve;
      });
      let delayOnce = true;
      const spy = jest
        .spyOn(employees, 'getById')
        .mockImplementation(async (id) => {
          const result = await getById(id);
          if (id === manager.id && delayOnce) {
            delayOnce = false;
            arrived();
            await barrier;
          }
          return result;
        });
      // Start HTTP immediately; the barrier pauses after its original request was read.
      const inflight = decide(request.id).then((response) => response);
      try {
        await waiting;
        if (operation === 'metadata') {
          await ctx.http
            .patch(`/api/timeentries/${row.id}`)
            .set('Authorization', `Bearer ${owner.token}`)
            .send({ revision: 0, note: 'Concurrent owner edit' })
            .expect(200);
        } else if (operation === 'split') {
          await ctx.http
            .post(`/api/timeentries/${row.id}/split`)
            .set('Authorization', `Bearer ${owner.token}`)
            .send({ revision: 0, at: '2026-05-04T10:00:00Z' })
            .expect(201);
        } else await frameDecision(row.id).expect(201);
        const before = await unchangedDecisionState(request.id, row.id);
        const allEntries = await ctx.prisma.timeEntry.findMany({
          orderBy: { id: 'asc' },
        });
        release();
        expect((await inflight).status).toBe(409);
        expect(await unchangedDecisionState(request.id, row.id)).toEqual(
          before,
        );
        expect(
          await ctx.prisma.timeEntry.findMany({ orderBy: { id: 'asc' } }),
        ).toEqual(allEntries);
        expect(before.request.workflowState).toBe('PendingManager');
        expect(before.entry.revision).toBe(1);
      } finally {
        release();
        await inflight;
        spy.mockRestore();
      }
    },
  );

  it.each(['approve', 'manager-approve', 'hr-confirm'])(
    '%s rolls back request state/event and entry/audit if application fails after the entry changed inside the transaction',
    async (route) => {
      const row = await entry();
      const request = await correction(
        row,
        route === 'hr-confirm' ? { from: EARLY } : {},
      );
      if (route === 'hr-confirm') await decide(request.id).expect(201);
      const before = await unchangedDecisionState(request.id, row.id);
      const service = ctx.app.get(TimeAdjustmentsService);
      const apply = service.apply.bind(service);
      let changedInsideTransaction = false;
      const spy = jest
        .spyOn(service, 'apply')
        .mockImplementation(async (tx, value, actorId, requiresApproval) => {
          const changed = await apply(tx, value, actorId, requiresApproval);
          expect(changed.revision).toBe(row.revision + 1);
          expect(changed.clockOut?.toISOString()).toBe(EXTENDED);
          expect(
            await tx.timeEntryAudit.count({ where: { requestId: request.id } }),
          ).toBe(1);
          changedInsideTransaction = true;
          throw new Error(
            'Deliberate regression-test failure after entry and audit writes',
          );
        });
      try {
        // createTestApp uses logger:false; this intentional error must reach HTTP as 500.
        await decide(
          request.id,
          route,
          route === 'hr-confirm' ? hr : manager,
        ).expect(500);
        expect(changedInsideTransaction).toBe(true);
      } finally {
        spy.mockRestore();
      }
      expect(await unchangedDecisionState(request.id, row.id)).toEqual(before);
      expect(await ctx.prisma.timeEntry.count()).toBe(1);
      expect((await linkedAudit(request.id).expect(200)).body).toEqual([]);
      // The same request/version remains usable after the failed transaction.
      await decide(
        request.id,
        route,
        route === 'hr-confirm' ? hr : manager,
      ).expect(201);
      expect(await audits(row.id)).toHaveLength(1);
      expect((await currentEntry(row.id)).revision).toBe(1);
    },
  );

  it('preserves a grouped capture policy and snapshots the full capture summary, not just the target segment', async () => {
    const captureGroupId = randomUUID();
    const row = await entry({
      clockOut: new Date('2026-05-04T10:00:00Z'),
      captureGroupId,
    });
    const sibling = await entry({
      clockIn: new Date('2026-05-04T10:00:00Z'),
      captureGroupId,
    });
    const request = await correction(row, {
      from: '2026-05-04T05:00:00.000Z',
      to: '2026-05-04T10:00:00.000Z',
    });
    expect(request.targetTimeEntryBefore).toMatchObject({
      captureGroupId,
      breakRules: RULES,
      summary: { grossMinutes: 240, breakMinutes: 15, netMinutes: 225 },
      captureSummary: { grossMinutes: 480, breakMinutes: 30, netMinutes: 450 },
    });
    await decide(request.id).expect(201); // 07:00 local is exactly in-frame
    expect(await currentEntry(sibling.id)).toEqual(sibling);
    expect(await ctx.prisma.timeEntry.count()).toBe(2);
    const linked = (await linkedAudit(request.id).expect(200)).body[0];
    expect(linked.before).toEqual(request.targetTimeEntryBefore);
    expect(linked.after).toMatchObject({
      captureGroupId,
      breakRules: RULES,
      summary: { grossMinutes: 300, breakMinutes: 25, netMinutes: 275 },
      captureSummary: { grossMinutes: 540, breakMinutes: 45, netMinutes: 495 },
    });
    const listed = (await listEntries().expect(200)).body as Array<{
      summary: {
        grossMinutes: number;
        breakMinutes: number;
        netMinutes: number;
      };
    }>;
    const total = listed.reduce(
      (sum, item) => ({
        grossMinutes: sum.grossMinutes + item.summary.grossMinutes,
        breakMinutes: sum.breakMinutes + item.summary.breakMinutes,
        netMinutes: sum.netMinutes + item.summary.netMinutes,
      }),
      { grossMinutes: 0, breakMinutes: 0, netMinutes: 0 },
    );
    expect(total).toEqual({
      grossMinutes: 540,
      breakMinutes: 45,
      netMinutes: 495,
    });
  });

  const directMode = (hrDirect: boolean) =>
    ctx.http
      .put('/api/team-cockpit/time-approval')
      .set('Authorization', 'Bearer ' + hr.token)
      .send({ hrDirect })
      .expect(200);
  const directBatch = (ids: string[]) =>
    ctx.http
      .post('/api/requests/bulk-approve')
      .set('Authorization', 'Bearer ' + hr.token)
      .send({ actorId: hr.id, ids })
      .expect(201);

  it('executes a mixed direct batch across employees only for eligible requests, never on the actor or a warning', async () => {
    const legacy = (
      await postRequest({
        from: '2026-04-04T06:00:00Z',
        to: '2026-04-04T14:00:00Z',
      }).expect(201)
    ).body;
    await directMode(true);
    expect(
      (await ctx.prisma.request.findUniqueOrThrow({ where: { id: legacy.id } }))
        .workflowState,
    ).toBe('PendingManager');
    await ctx.prisma.employee.update({
      where: { id: owner.id },
      data: { managerId: null },
    });
    const row = await entry();
    const first = await correction(row, { from: EARLY });
    expect(first).toMatchObject({
      hrDirect: true,
      currentApproverId: null,
      workflowState: 'PendingHr',
    });
    const second = (await postRequest({}, other).expect(201)).body;
    const own = (await postRequest({}, hr).expect(201)).body;
    const warning = (
      await postRequest({
        from: '2026-06-02T06:00:00Z',
        to: '2026-06-03T06:01:00Z',
      }).expect(201)
    ).body;
    const staleTarget = await entry({ employeeId: manager.id });
    const stale = (
      await postRequest(
        { targetTimeEntryId: staleTarget.id, expectedTargetRevision: 0 },
        manager,
      ).expect(201)
    ).body;
    await ctx.prisma.timeEntry.update({
      where: { id: staleTarget.id },
      data: { revision: { increment: 1 } },
    });
    await directMode(false);
    await decide(first.id, 'hr-confirm', manager).expect(403);
    await decide(first.id, 'hr-confirm', hr, {
      expectedUpdatedAt: '2024-01-01T00:00:00.000Z',
    }).expect(409);
    const batch = await directBatch([
      first.id,
      second.id,
      first.id,
      own.id,
      warning.id,
      stale.id,
    ]);
    expect(batch.body.map((r: { ok: boolean }) => r.ok)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(
      (await ctx.prisma.timeEntry.findUniqueOrThrow({ where: { id: row.id } }))
        .revision,
    ).toBe(1);
    expect((await directBatch([first.id])).body[0].ok).toBe(false);
    const events = await ctx.prisma.requestEvent.findMany({
      where: { requestId: first.id },
      orderBy: { occurredAt: 'asc' },
    });
    expect(events.map((e) => e.kind)).toEqual(['Submitted', 'HrConfirmed']);
    expect(events[1]).toMatchObject({ hrDirect: true, actorId: hr.id });
    await decide(warning.id, 'hr-confirm', hr, {
      durationConfirmation: warning.durationWarning.confirmation,
    }).expect(201);
  });

  it('serializes competing HR direct and bulk decisions and keeps rejection final without editing the target', async () => {
    await directMode(true);
    const row = await entry();
    const change = await correction(row);
    const [one, batch] = await Promise.all([
      decide(change.id, 'hr-confirm', hr),
      directBatch([change.id]),
    ]);
    expect(Number(one.status === 201) + Number(batch.body[0].ok)).toBe(1);
    expect(
      await ctx.prisma.timeEntryAudit.count({
        where: { requestId: change.id },
      }),
    ).toBe(1);
    expect(
      await ctx.prisma.requestEvent.count({
        where: { requestId: change.id, kind: 'HrConfirmed', hrDirect: true },
      }),
    ).toBe(1);
    const rejection = (await postRequest({}, other).expect(201)).body;
    await decide(rejection.id, 'hr-reject', hr).expect(201);
    expect(
      await ctx.prisma.timeEntry.count({ where: { employeeId: other.id } }),
    ).toBe(0);
    expect(
      await ctx.prisma.requestEvent.count({
        where: { requestId: rejection.id, kind: 'HrRejected', hrDirect: true },
      }),
    ).toBe(1);
  });

  it('prevents bulk and legacy approval from bypassing the long interval check', async () => {
    const long = (await postRequest({ to: '2026-05-05T06:01:00Z' }).expect(201))
      .body;
    expect(long.durationWarning.elapsedMs).toBe(86460000);
    await decide(long.id, 'approve').expect(409);
    await decide(long.id).expect(409);
    const bulk = async (actor: Person) =>
      ctx.http
        .post('/api/requests/bulk-approve')
        .set('Authorization', 'Bearer ' + actor.token)
        .send({
          actorId: actor.id,
          ids: [long.id],
          durationConfirmation: long.durationWarning.confirmation,
        })
        .expect(201);
    expect((await bulk(manager)).body).toMatchObject([{ ok: false }]);
    const next = (
      await decide(long.id, 'manager-approve', manager, {
        durationConfirmation: long.durationWarning.confirmation,
      }).expect(201)
    ).body;
    expect(next.workflowState).toBe('PendingHr');
    expect((await bulk(hr)).body).toMatchObject([{ ok: false }]);
    await decide(long.id, 'hr-confirm', hr, {
      durationConfirmation: long.durationWarning.confirmation,
    }).expect(409);
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
    await decide(long.id, 'hr-confirm', hr, {
      durationConfirmation: next.durationWarning.confirmation,
    }).expect(201);
    expect(await ctx.prisma.timeEntry.count()).toBe(1);
  });

  it('lets the assigned HR admin approve and confirm a targeted correction in separate decisions', async () => {
    await ctx.prisma.employee.update({
      where: { id: owner.id },
      data: { managerId: hr.id },
    });
    const row = await entry();
    const request = await correction(row, { from: EARLY });
    await decide(request.id, 'hr-confirm', hr).expect(409);
    const managed = await ctx.http
      .post('/api/requests/bulk-approve')
      .set('Authorization', `Bearer ${hr.token}`)
      .send({ actorId: hr.id, ids: [request.id, request.id] })
      .expect(201);
    expect(managed.body).toEqual([
      expect.objectContaining({
        id: request.id,
        ok: true,
        workflowState: 'PendingHr',
      }),
      {
        id: request.id,
        ok: false,
        error: 'Request already included in this batch',
      },
    ]);
    expect(await currentEntry(row.id)).toEqual(row);
    const final = await decide(request.id, 'hr-confirm', hr).expect(201);
    expect(final.body).toMatchObject({
      workflowState: 'Approved',
      approverId: hr.id,
    });
    expect(await currentEntry(row.id)).toMatchObject({
      id: row.id,
      revision: 1,
      clockIn: new Date(EARLY),
      status: 'Approved',
    });
    expect(await events(request.id)).toMatchObject([
      { kind: 'Submitted', actorId: owner.id },
      { kind: 'ManagerApproved', actorId: hr.id },
      { kind: 'HrConfirmed', actorId: hr.id },
    ]);
  });

  it('does not let HR decide their own time adjustment at either stage', async () => {
    await ctx.prisma.employee.update({
      where: { id: hr.id },
      data: { managerId: manager.id },
    });
    const response = await postRequest({ from: EARLY }, hr).expect(201);
    const request = response.body as RequestDto;
    await decide(request.id, 'manager-approve', hr).expect(403);
    expect((await decide(request.id).expect(201)).body.workflowState).toBe(
      'PendingHr',
    );
    await decide(request.id, 'hr-confirm', hr).expect(403);
    await decide(request.id, 'hr-reject', hr).expect(403);
    expect(await ctx.prisma.timeEntry.count()).toBe(0);
  });

  it('requires an active assigned supervisor and revalidates their assignment/role at decision time', async () => {
    const row = await entry();
    for (const managerId of [null, owner.id, other.id]) {
      await ctx.prisma.employee.update({
        where: { id: owner.id },
        data: { managerId },
      });
      await postRequest({
        targetTimeEntryId: row.id,
        expectedTargetRevision: 0,
      }).expect(409);
    }
    await ctx.prisma.employee.update({
      where: { id: owner.id },
      data: { managerId: manager.id },
    });
    await ctx.prisma.employee.update({
      where: { id: manager.id },
      data: { isActive: false },
    });
    await postRequest({
      targetTimeEntryId: row.id,
      expectedTargetRevision: 0,
    }).expect(409);
    await ctx.prisma.employee.update({
      where: { id: manager.id },
      data: { isActive: true },
    });
    const request = await correction(row);
    const before = await unchangedDecisionState(request.id, row.id);
    await decide(request.id, 'manager-approve', hr, {
      actorId: manager.id,
    }).expect(403);
    await ctx.prisma.employee.update({
      where: { id: manager.id },
      data: { role: 'Employee' },
    });
    await decide(request.id).expect(403); // JWT's old role must not authorize the action.
    expect(await unchangedDecisionState(request.id, row.id)).toEqual(before);
  });

  describe('Manager-initiated correction prompts (#93)', () => {
    function prompt(row: TimeEntry, extra: Body = {}, who = manager) {
      return ctx.http
        .post('/api/requests/correction-prompts')
        .set('Authorization', `Bearer ${who.token}`)
        .send({
          employeeId: owner.id,
          targetTimeEntryId: row.id,
          expectedTargetRevision: row.revision,
          reason: '  Please review your recorded working time  ',
          ...extra,
        });
    }
    function answer(
      promptId: string,
      row: TimeEntry,
      extra: Body = {},
      who = owner,
    ) {
      return postRequest(
        {
          targetTimeEntryId: row.id,
          expectedTargetRevision: row.revision,
          correctionPromptId: promptId,
          ...extra,
        },
        who,
      );
    }

    it('creates a non-binding prompt with a minimal snapshot and no time effects', async () => {
      const notifications = jest.spyOn(
        ctx.app.get(RequestNotificationService),
        'notifyTransitioned',
      );
      const row = await entry({ note: 'Private note' });
      const response = await prompt(row).expect(201);
      const request = response.body as RequestDto;
      expect(request).toMatchObject({
        employeeId: owner.id,
        type: 'CorrectionPrompt',
        status: 'Submitted',
        workflowState: 'PendingEmployee',
        targetTimeEntryId: row.id,
        expectedTargetRevision: 0,
        from: IN,
        to: OUT,
        reason: 'Please review your recorded working time',
        suggestedFrom: null,
        suggestedTo: null,
        correctionPromptId: null,
        currentApproverId: null,
        substituteId: null,
        // Minimal original snapshot only — never note, location or project.
        targetTimeEntryBefore: {
          id: row.id,
          revision: 0,
          clockIn: IN,
          clockOut: OUT,
          status: 'Approved',
        },
      });
      expect(
        Object.keys(request.targetTimeEntryBefore as object).sort(),
      ).toEqual(['clockIn', 'clockOut', 'id', 'revision', 'status']);
      expect(notifications).toHaveBeenCalledTimes(1);
      expect(notifications).toHaveBeenCalledWith(
        expect.objectContaining({
          id: request.id,
          employeeId: owner.id,
          workflowState: 'PendingEmployee',
        }),
        'CorrectionRequested',
        manager.id,
      );
      const listed = await ctx.http
        .get('/api/requests')
        .query({ employeeId: owner.id })
        .set('Authorization', 'Bearer ' + owner.token)
        .expect(200);
      expect(listed.body).toEqual([request]);
      await ctx.http
        .get('/api/requests/' + request.id)
        .set('Authorization', 'Bearer ' + other.token)
        .expect(403);
      await decide(request.id, 'manager-approve', hr).expect(409);
      await decide(request.id, 'return', hr).expect(409);
      expect(await currentEntry(row.id)).toEqual(row);
      expect(await ctx.prisma.timeEntryAudit.count()).toBe(0);
      expect(await events(request.id)).toMatchObject([
        { kind: 'CorrectionRequested', actorId: manager.id },
      ]);
    });

    it('matches prompt and event visibility to current cockpit scope without granting decisions', async () => {
      const row = await entry();
      const { body: parent } = await prompt(row).expect(201);
      const get = (path: string) =>
        ctx.http
          .get('/api/requests' + path)
          .set('Authorization', 'Bearer ' + manager.token);
      expect((await get('?employeeId=' + owner.id).expect(200)).body).toEqual([
        parent,
      ]);
      await get('/' + parent.id).expect(200);
      expect(
        (await get('/' + parent.id + '/events').expect(200)).body,
      ).toMatchObject([{ kind: 'CorrectionRequested', actorId: manager.id }]);
      await decide(parent.id).expect(403);
      await ctx.prisma.employee.update({
        where: { id: owner.id },
        data: { managerId: hr.id },
      });
      expect((await get('?employeeId=' + owner.id).expect(200)).body).toEqual(
        [],
      );
      await get('/' + parent.id).expect(403);
      await get('/' + parent.id + '/events').expect(403);
    });

    it('stores an optional chronological suggestion pair', async () => {
      const row = await entry();
      const request = (
        await prompt(row, { suggestedFrom: LATER, suggestedTo: EXTENDED })
      ).body as RequestDto;
      expect(request.suggestedFrom).toBe(LATER);
      expect(request.suggestedTo).toBe(EXTENDED);
      // A half pair, a reversed pair and a future proposal are all rejected.
      await prompt(row, { suggestedFrom: LATER }).expect(400);
      await prompt(row, { suggestedTo: EXTENDED }).expect(400);
      await prompt(row, { suggestedFrom: EXTENDED, suggestedTo: LATER }).expect(
        400,
      );
      await prompt(row, {
        suggestedFrom: '2099-05-04T06:00:00.000Z',
        suggestedTo: '2099-05-04T08:00:00.000Z',
      }).expect(400);
      expect(await ctx.prisma.request.count()).toBe(1);
      expect(await currentEntry(row.id)).toEqual(row);
    });

    it('denies prompt creation outside the direct Manager/HRAdmin scope', async () => {
      const row = await entry();
      const otherRow = await entry({
        employeeId: other.id,
        clockIn: new Date('2026-05-05T06:00:00Z'),
        clockOut: new Date('2026-05-05T14:00:00Z'),
      });
      await prompt(row, {}, owner).expect(403); // never self
      await prompt(row, {}, other).expect(403); // not the assigned manager
      // The assigned Manager may prompt any of their own reports.
      await prompt(otherRow, { employeeId: other.id }).expect(201);
      // An HRAdmin may prompt any employee.
      await prompt(row, {}, hr).expect(201);
      // Blank and over-long reasons are rejected.
      await prompt(row, { reason: '   ' }).expect(400);
      await prompt(row, { reason: 'x'.repeat(2001) }).expect(400);
    });

    it('rejects invalid JSON types, calendar dates and ambiguous timestamps before writing', async () => {
      const row = await entry();
      for (const extra of [
        { reason: undefined },
        { reason: false },
        { reason: 17 },
        { reason: {} },
        { expectedTargetRevision: false },
        { expectedTargetRevision: '' },
        { expectedTargetRevision: -1 },
        { suggestedFrom: '2026-02-30T06:00:00Z', suggestedTo: OUT },
        { suggestedFrom: '2026-05-04', suggestedTo: OUT },
        { suggestedFrom: '2026-05-04T06:00', suggestedTo: OUT },
      ])
        await prompt(row, extra).expect(400);
      expect(await ctx.prisma.request.count()).toBe(0);
      expect(await ctx.prisma.requestEvent.count()).toBe(0);
    });

    it.each([
      { clockOut: null, status: 'Open' },
      { voidedAt: new Date() },
      { status: 'Rejected' },
      { approvalMode: 'Solo' },
    ] satisfies EntryExtra[])(
      'rejects an unavailable target: %j',
      async (values) => {
        const row = await entry(values);
        await prompt(row).expect(409);
        expect(await ctx.prisma.request.count()).toBe(0);
      },
    );

    it('rejects mismatched owners and managers outside their scope', async () => {
      const notifications = jest.spyOn(
        ctx.app.get(RequestNotificationService),
        'notifyTransitioned',
      );
      const target = await entry();
      await prompt(target, { targetTimeEntryId: randomUUID() }).expect(403);
      await prompt(target, { employeeId: other.id }).expect(403);
      await prompt(target, { expectedTargetRevision: 1 }).expect(409);
      await prompt(target, { employeeId: hr.id }, hr).expect(403);
      await ctx.prisma.employee.update({
        where: { id: owner.id },
        data: { managerId: hr.id },
      });
      await prompt(target).expect(403);
      await ctx.prisma.employee.update({
        where: { id: owner.id },
        data: { managerId: null },
      });
      await prompt(target, {}, hr).expect(409);
      expect(notifications).not.toHaveBeenCalled();
      expect(await ctx.prisma.request.count()).toBe(0);
    });

    it('checks suggested times against other bookings and active requests', async () => {
      const row = await entry();
      await entry({ clockIn: new Date(OUT), clockOut: new Date(EXTENDED) });
      await prompt(row, { suggestedFrom: LATER, suggestedTo: EXTENDED }).expect(
        409,
      );
      await postRequest({ from: EARLY, to: IN }).expect(201);
      await prompt(row, { suggestedFrom: EARLY, suggestedTo: OUT }).expect(409);
      expect(
        await ctx.prisma.request.count({ where: { type: 'CorrectionPrompt' } }),
      ).toBe(0);
    });

    it.each(['changed', 'voided'])(
      'refuses to answer after the booking was %s',
      async (kind) => {
        const row = await entry();
        const { body } = await prompt(row).expect(201);
        const changed = await ctx.prisma.timeEntry.update({
          where: { id: row.id },
          data:
            kind === 'changed'
              ? { revision: { increment: 1 }, clockOut: new Date(EXTENDED) }
              : { voidedAt: new Date() },
        });
        await answer(body.id, row).expect(409);
        expect(await currentEntry(row.id)).toEqual(changed);
        expect((await currentRequest(body.id)).workflowState).toBe(
          'PendingEmployee',
        );
        expect(await ctx.prisma.request.count()).toBe(1);
        expect(await events(body.id)).toHaveLength(1);
        expect(await audits(row.id)).toHaveLength(0);
      },
    );

    it('links one concurrent reply and preserves the link through return and resubmission', async () => {
      const row = await entry();
      const { body: parent } = await prompt(row, {
        suggestedFrom: LATER,
        suggestedTo: OUT,
      }).expect(201);
      const replies = await Promise.all([
        answer(parent.id, row),
        answer(parent.id, row),
      ]);
      expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409]);
      const winner = replies.find((reply) => reply.status === 201);
      if (!winner) throw new Error('No correction reply was created');
      const child = winner.body as RequestDto;
      expect(child).toMatchObject({
        correctionPromptId: parent.id,
        from: IN,
        to: EXTENDED,
      });
      const draft = (await decide(child.id, 'return').expect(201))
        .body as RequestDto;
      const revised = await resubmit(draft, {
        correctionPromptId: randomUUID(),
      }).expect(201);
      expect(revised.body).toMatchObject({
        correctionPromptId: parent.id,
        workflowState: 'PendingManager',
      });
      expect(await events(parent.id)).toHaveLength(2);
      expect(await ctx.prisma.request.count()).toBe(2);
    });

    it('rejects duplicate pending prompts and outstanding corrections race-safely', async () => {
      const row = await entry();
      const replies = await Promise.all([prompt(row), prompt(row, {}, hr)]);
      expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409]);
      const winner = replies.find((reply) => reply.status === 201);
      if (!winner) throw new Error('No prompt was created');
      const promptId = (winner.body as RequestDto).id;
      // Cancel it so the outstanding-correction branch is what rejects later.
      await ctx.http
        .post(`/api/requests/${promptId}/cancel`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ actorId: owner.id })
        .expect(201);
      await answer(promptId, row).expect(409);
      await correction(row);
      await prompt(row).expect(409);
      expect(await currentEntry(row.id)).toEqual(row);
    });

    it('links the answer: prompt Answered, child PendingManager, entry untouched until approval', async () => {
      const row = await entry();
      const promptRequest = (await prompt(row).expect(201)).body as RequestDto;
      const before = await currentEntry(row.id);
      const child = (await answer(promptRequest.id, row).expect(201))
        .body as RequestDto;
      expect(child).toMatchObject({
        employeeId: owner.id,
        type: 'TimeAdjustment',
        status: 'Submitted',
        workflowState: 'PendingManager',
        targetTimeEntryId: row.id,
        expectedTargetRevision: 0,
        correctionPromptId: promptRequest.id,
      });
      const answered = await currentRequest(promptRequest.id);
      expect(answered).toMatchObject({
        status: 'Answered',
        workflowState: 'Answered',
      });
      expect(await events(promptRequest.id)).toMatchObject([
        { kind: 'CorrectionRequested', actorId: manager.id },
        { kind: 'CorrectionAnswered', actorId: owner.id },
      ]);
      expect(await events(child.id)).toMatchObject([
        { kind: 'Submitted', actorId: owner.id },
      ]);
      // No time mutation and no audit until the normal approval completes.
      expect(await currentEntry(row.id)).toEqual(before);
      expect(await ctx.prisma.timeEntryAudit.count()).toBe(0);
      // A repeat answer conflicts without partial writes.
      await answer(promptRequest.id, row).expect(409);
      // The manager then approves through the ordinary workflow.
      const approved = await decide(child.id).expect(201);
      expect(approved.body).toMatchObject({ workflowState: 'Approved' });
      expect(await currentEntry(row.id)).toMatchObject({ revision: 1 });
      expect(await audits(row.id)).toMatchObject([{ requestId: child.id }]);
      expect((await currentRequest(child.id)).correctionPromptId).toBe(
        promptRequest.id,
      );
      // The answered prompt stays final and is not cancelable.
      await ctx.http
        .post(`/api/requests/${promptRequest.id}/cancel`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ actorId: owner.id })
        .expect(409);
    });

    it('conflicts on stale, mismatched or spoofed prompt bindings without writes', async () => {
      const row = await entry();
      const alternative = await entry({
        clockIn: new Date('2026-05-05T06:00:00Z'),
        clockOut: new Date('2026-05-05T14:00:00Z'),
      });
      const promptRequest = (await prompt(row).expect(201)).body as RequestDto;
      const before = await currentEntry(row.id);
      // Mismatched target binding.
      await answer(promptRequest.id, row, {
        targetTimeEntryId: alternative.id,
      }).expect(409);
      // Mismatched revision.
      await answer(promptRequest.id, row, { expectedTargetRevision: 1 }).expect(
        409,
      );
      // A non-TimeAdjustment type may never carry correctionPromptId.
      await ctx.http
        .post('/api/requests')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          employeeId: owner.id,
          type: 'HomeOffice',
          from: IN,
          to: OUT,
          correctionPromptId: promptRequest.id,
        })
        .expect(400);
      // CorrectionPrompt can never be created directly.
      await ctx.http
        .post('/api/requests')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          employeeId: owner.id,
          type: 'CorrectionPrompt',
          from: IN,
          to: OUT,
          targetTimeEntryId: row.id,
          expectedTargetRevision: 0,
          reason: 'Spoofed',
        })
        .expect(400);
      // Another employee may not answer this prompt.
      await answer(promptRequest.id, row, {}, other).expect(403);
      expect(await currentEntry(row.id)).toEqual(before);
      expect((await currentRequest(promptRequest.id)).workflowState).toBe(
        'PendingEmployee',
      );
      expect(await ctx.prisma.request.count()).toBe(1);
      expect(await ctx.prisma.timeEntryAudit.count()).toBe(0);
    });

    it('keeps prompts out of overlaps and the approval queue; outside-frame answers still need HR', async () => {
      const row = await entry();
      const promptRequest = (await prompt(row).expect(201)).body as RequestDto;
      // The pending prompt does not block an unrelated request for the same day.
      const unrelated = await ctx.http
        .post('/api/requests')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({
          employeeId: owner.id,
          type: 'HomeOffice',
          from: IN,
          to: OUT,
        })
        .expect(201);
      // It is not part of the manager approval queue.
      const cockpit = await ctx.http
        .get('/api/team-cockpit/approval-requests')
        .set('Authorization', `Bearer ${manager.token}`)
        .expect(200);
      expect(
        cockpit.body
          .map((listed: RequestDto) => listed.id)
          .includes(promptRequest.id),
      ).toBe(false);
      // History treats the prompt as a timed entry, not an all-day request.
      const history = await ctx.http
        .get(
          `/api/team-cockpit/employees/${owner.id}/history?from=2026-05-04&to=2026-05-04`,
        )
        .set('Authorization', `Bearer ${manager.token}`)
        .expect(200);
      const promptItem = history.body.items.find(
        (item: { id: string }) => item.id === promptRequest.id,
      );
      expect(promptItem).toMatchObject({
        kind: 'Request',
        classification: 'CorrectionPrompt',
        allDay: false,
        from: IN,
        to: OUT,
      });
      // Clear the unrelated request so the answer below does not overlap it.
      await ctx.http
        .post(`/api/requests/${unrelated.body.id}/cancel`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ actorId: owner.id })
        .expect(201);
      // An outside-frame answer still runs the normal manager → HR flow.
      const child = (
        await answer(promptRequest.id, row, { from: EARLY }).expect(201)
      ).body as RequestDto;
      expect(child.requiresApproval).toBe(true);
      const managed = await decide(child.id).expect(201);
      expect(managed.body).toMatchObject({ workflowState: 'PendingHr' });
      expect(await currentEntry(row.id)).toMatchObject({ revision: 0 });
      const final = await decide(child.id, 'hr-confirm', hr).expect(201);
      expect(final.body).toMatchObject({ workflowState: 'Approved' });
      expect(await currentEntry(row.id)).toMatchObject({
        revision: 1,
        clockIn: new Date(EARLY),
      });
    });

    it('requires JWT identity and an active team installation', async () => {
      const row = await entry();
      await ctx.http
        .post('/api/requests/correction-prompts')
        .send({
          employeeId: owner.id,
          targetTimeEntryId: row.id,
          expectedTargetRevision: 0,
          reason: 'Unauthenticated',
        })
        .expect(401);
      await ctx.prisma.installationSettings.update({
        where: { id: 1 },
        data: { mode: 'Solo', ownerEmployeeId: owner.id },
      });
      await prompt(row).expect(403);
    });
  });
});
