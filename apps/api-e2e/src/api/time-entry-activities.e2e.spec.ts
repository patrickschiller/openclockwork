import { randomUUID } from 'node:crypto';
import {
  createTestApp,
  login,
  seedEmployee,
  seedProject,
  type TestContext,
} from '../support/test-app';

describe('Time entry activity corrections', () => {
  const entries = '/api/timeentries';
  const historicalText = 'Historical customer-facing note';
  const at = (hour: number) =>
    new Date(Date.UTC(2026, 10, 23, hour - 1)).toISOString();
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

  async function employee(label: string, role?: 'Manager' | 'HRAdmin') {
    return seedEmployee(ctx.prisma, {
      personalNo: label,
      firstName: 'Synthetic',
      lastName: label,
      email: `${label}@editor.test`,
      role,
    });
  }

  async function activity(projectId: string, name: string, isActive = true) {
    return ctx.prisma.activity.create({ data: { projectId, name, isActive } });
  }

  async function fixture() {
    const worker = await employee('worker');
    const other = await employee('other');
    // Manager is intentionally not the entry owner's supervisor or assigned to
    // the entry's project; the existing editor permits privileged corrections.
    const manager = await employee('manager', 'Manager');
    const hr = await employee('hr', 'HRAdmin');
    const assigned = await seedProject(ctx.prisma, {
      code: 'EDITOR',
      assigneeIds: [worker.id],
    });
    const second = await seedProject(ctx.prisma, {
      code: 'EDITOR-SECOND',
      assigneeIds: [worker.id],
      serviceOrders: [
        { orderNo: 'ORDER', title: 'Active order' },
        { orderNo: 'OLD', title: 'Inactive order', isActive: false },
      ],
    });
    const foreign = await seedProject(ctx.prisma, {
      code: 'EDITOR-FOREIGN',
      assigneeIds: [other.id, manager.id, hr.id],
    });
    const inactive = await seedProject(ctx.prisma, {
      code: 'EDITOR-INACTIVE',
      isActive: false,
      assigneeIds: [worker.id],
    });
    return {
      worker,
      other,
      manager,
      hr,
      assigned,
      second,
      foreign,
      inactive,
      current: await activity(assigned.id, 'Planting'),
      replacement: await activity(assigned.id, 'Sorting'),
      retired: await activity(assigned.id, 'Retired', false),
      secondActivity: await activity(second.id, 'Packing'),
      foreignActivity: await activity(foreign.id, 'Other project work'),
      inactiveActivity: await activity(inactive.id, 'Inactive project work'),
    };
  }

  function closedEntry(
    employeeId: string,
    projectId: string | null,
    activityId: string | null,
  ) {
    return ctx.prisma.timeEntry.create({
      data: {
        employeeId,
        projectId,
        activityId,
        activity: historicalText,
        clockIn: at(8),
        clockOut: at(16),
        status: 'Approved',
        source: 'Terminal',
        captureGroupId: randomUUID(),
        breakRules: [{ afterMinutes: 360, breakMinutes: 30 }],
      },
    });
  }

  function options(entryId: string, token?: string, projectId?: string) {
    const request = ctx.http.get(`${entries}/${entryId}/activity-options`);
    if (token) request.auth(token, { type: 'bearer' });
    if (projectId) request.query({ projectId });
    return request;
  }

  function correction(entryId: string, token?: string) {
    const request = ctx.http.patch(`${entries}/${entryId}`);
    return token ? request.auth(token, { type: 'bearer' }) : request;
  }

  it('authorizes choices and edits by entry ownership or role, without changing the admin catalog permissions', async () => {
    const f = await fixture();
    const entry = await closedEntry(f.worker.id, f.assigned.id, f.current.id);
    const worker = await login(ctx.http, f.worker.email);
    const other = await login(ctx.http, f.other.email);
    await options(entry.id).expect(401);
    await correction(entry.id)
      .send({ activityId: f.replacement.id })
      .expect(401);
    await options(entry.id, other).expect(403);
    await correction(entry.id, other)
      .send({ activityId: f.replacement.id })
      .expect(403);
    await ctx.http
      .get(`/api/projects/${f.assigned.id}/activities`)
      .auth(worker, { type: 'bearer' })
      .expect(403);

    for (const [email, next] of [
      [f.worker.email, f.replacement],
      [f.manager.email, f.current],
      [f.hr.email, f.replacement],
    ] as const) {
      const actor = await login(ctx.http, email);
      const listed = await options(entry.id, actor).expect(200);
      expect(listed.body).toEqual([
        { id: f.current.id, name: f.current.name },
        { id: f.replacement.id, name: f.replacement.name },
      ]);
      const changed = await correction(entry.id, actor)
        .send({ activityId: next.id })
        .expect(200);
      expect(changed.body.activityId).toBe(next.id);
      expect(changed.body.catalogActivityName).toBe(next.name);
    }
  });

  it('replaces and clears the catalog reference on an approved entry without touching attendance or historical free text', async () => {
    const f = await fixture();
    const entry = await closedEntry(f.worker.id, f.assigned.id, f.retired.id);
    const token = await login(ctx.http, f.worker.email);
    const listed = await ctx.http
      .get(entries)
      .query({ employeeId: f.worker.id })
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(listed.body).toEqual([
      expect.objectContaining({
        id: entry.id,
        activityId: f.retired.id,
        catalogActivityName: f.retired.name,
      }),
    ]);
    const invariant = {
      id: entry.id,
      projectId: f.assigned.id,
      serviceOrderId: null,
      activity: historicalText,
      clockIn: at(8),
      clockOut: at(16),
      captureGroupId: entry.captureGroupId,
      status: 'Approved',
      summary: { grossMinutes: 480, breakMinutes: 30, netMinutes: 450 },
    };
    for (const selection of [f.replacement, null]) {
      const changed = await correction(entry.id, token)
        .send({ activityId: selection?.id ?? null })
        .expect(200);
      expect(changed.body).toMatchObject({
        ...invariant,
        activityId: selection?.id ?? null,
        catalogActivityName: selection?.name ?? null,
      });
    }
    expect(
      await ctx.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } }),
    ).toMatchObject({
      activityId: null,
      activity: historicalText,
      clockIn: entry.clockIn,
      clockOut: entry.clockOut,
      captureGroupId: entry.captureGroupId,
    });
  });

  it('lists only active activities in active projects assigned to the entry owner', async () => {
    const f = await fixture();
    const entry = await closedEntry(f.worker.id, f.assigned.id, f.current.id);
    const manager = await login(ctx.http, f.manager.email);
    const listed = await options(entry.id, manager, f.second.id).expect(200);
    expect(listed.body).toEqual([
      { id: f.secondActivity.id, name: f.secondActivity.name },
    ]);
    const archivedCustomer = await ctx.prisma.customer.create({
      data: { name: 'Archived customer', isActive: false },
    });
    await ctx.prisma.project.update({
      where: { id: f.second.id },
      data: { customerId: archivedCustomer.id },
    });
    for (const project of [f.foreign, f.inactive, f.second]) {
      const result = await options(entry.id, manager, project.id).expect(200);
      expect(result.body).toEqual([]);
    }
    await options(entry.id, manager, 'not-a-uuid').expect(400);
    await ctx.prisma.projectAssignment.delete({
      where: {
        employeeId_projectId: {
          employeeId: f.worker.id,
          projectId: f.assigned.id,
        },
      },
    });
    const revoked = await options(entry.id, manager).expect(200);
    expect(revoked.body).toEqual([]);
    await correction(entry.id, manager)
      .send({ activityId: f.replacement.id })
      .expect(400);
    const cleared = await correction(entry.id, manager)
      .send({ activityId: null })
      .expect(200);
    expect(cleared.body).toMatchObject({
      activityId: null,
      projectId: f.assigned.id,
      activity: historicalText,
    });
  });

  it('does not invalidate a manager-approved frame when only the activity changes', async () => {
    const f = await fixture();
    const entry = await closedEntry(f.worker.id, f.assigned.id, f.current.id);
    const frameApproved = await ctx.prisma.timeEntry.update({
      where: { id: entry.id },
      data: {
        clockIn: at(6),
        requiresApproval: true,
        frameApproverId: f.manager.id,
        frameApprovedRevision: entry.revision,
      },
    });
    const token = await login(ctx.http, f.worker.email);
    await correction(entry.id, token)
      .send({ activityId: f.replacement.id })
      .expect(200);
    expect(
      await ctx.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } }),
    ).toMatchObject({
      activityId: f.replacement.id,
      clockIn: frameApproved.clockIn,
      clockOut: frameApproved.clockOut,
      status: 'Approved',
      requiresApproval: true,
      frameApproverId: f.manager.id,
      revision: frameApproved.revision + 1,
      frameApprovedRevision: frameApproved.revision + 1,
    });
  });

  it('rejects invalid activity, project and service-order combinations without partially mutating the entry', async () => {
    const f = await fixture();
    const entry = await closedEntry(f.worker.id, f.assigned.id, f.current.id);
    const token = await login(ctx.http, f.worker.email);
    const order = f.second.serviceOrders.find(
      (candidate) => candidate.isActive,
    );
    const retiredOrder = f.second.serviceOrders.find(
      (candidate) => !candidate.isActive,
    );
    if (!order || !retiredOrder)
      throw new Error('Expected active and inactive fixture orders');
    for (const [body, status] of [
      [{ activityId: 'not-a-uuid' }, 400],
      [{ activityId: randomUUID() }, 400],
      [{ activityId: f.retired.id }, 400],
      [{ activityId: f.secondActivity.id }, 400],
      [{ projectId: null, activityId: f.current.id }, 400],
      [{ projectId: f.foreign.id, activityId: f.foreignActivity.id }, 403],
      [{ projectId: f.inactive.id, activityId: f.inactiveActivity.id }, 400],
      [{ projectId: f.second.id, activityId: f.secondActivity.id }, 400],
      [
        {
          projectId: f.assigned.id,
          serviceOrderId: order.id,
          activityId: f.replacement.id,
        },
        404,
      ],
      [
        {
          projectId: f.second.id,
          serviceOrderId: retiredOrder.id,
          activityId: f.secondActivity.id,
        },
        400,
      ],
    ] as const) {
      await correction(entry.id, token).send(body).expect(status);
    }
    expect(
      await ctx.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } }),
    ).toEqual(entry);

    const moved = await correction(entry.id, token)
      .send({
        projectId: f.second.id,
        serviceOrderId: order.id,
        activityId: f.secondActivity.id,
      })
      .expect(200);
    expect(moved.body).toMatchObject({
      projectId: f.second.id,
      serviceOrderId: order.id,
      activityId: f.secondActivity.id,
      activity: historicalText,
      clockIn: at(8),
      clockOut: at(16),
    });
    await ctx.prisma.serviceOrder.update({
      where: { id: order.id },
      data: { isActive: false },
    });
    const otherActivity = await activity(f.second.id, 'Dispatch');
    await correction(entry.id, token)
      .send({ activityId: otherActivity.id })
      .expect(400);
  });

  it('corrects an old project-only booking when an active service order was introduced later', async () => {
    const f = await fixture();
    const entry = await closedEntry(f.worker.id, f.assigned.id, f.current.id);
    const token = await login(ctx.http, f.worker.email);
    await ctx.prisma.serviceOrder.create({
      data: {
        projectId: f.assigned.id,
        orderNo: 'AFTER',
        title: 'Added after booking',
      },
    });
    const listed = await options(entry.id, token).expect(200);
    expect(listed.body).toContainEqual({
      id: f.replacement.id,
      name: f.replacement.name,
    });
    const changed = await correction(entry.id, token)
      .send({ activityId: f.replacement.id })
      .expect(200);
    expect(changed.body).toMatchObject({
      projectId: f.assigned.id,
      serviceOrderId: null,
      activityId: f.replacement.id,
      activity: historicalText,
    });
    const repeatedTarget = await correction(entry.id, token)
      .send({
        projectId: f.assigned.id,
        serviceOrderId: null,
        activityId: f.current.id,
      })
      .expect(200);
    expect(repeatedTarget.body).toMatchObject({
      projectId: f.assigned.id,
      serviceOrderId: null,
      activityId: f.current.id,
    });
  });

  it.each(['move', 'unassign'] as const)(
    'clears an incompatible activity on %s without rewriting free text',
    async (operation) => {
      const f = await fixture();
      const entry = await closedEntry(f.worker.id, f.assigned.id, f.current.id);
      const token = await login(ctx.http, f.worker.email);
      const projectId = operation === 'move' ? f.second.id : null;
      const serviceOrderId = projectId
        ? f.second.serviceOrders.find((order) => order.isActive)?.id
        : null;
      const changed = await correction(entry.id, token)
        .send({ projectId, serviceOrderId })
        .expect(200);
      expect(changed.body).toMatchObject({
        projectId,
        serviceOrderId,
        activityId: null,
        catalogActivityName: null,
        activity: historicalText,
      });
    },
  );

  it.each(['inherit', 'move', 'unassign'] as const)(
    'keeps structured references only on original-project segments when splitting (%s)',
    async (operation) => {
      const f = await fixture();
      const entry = await closedEntry(f.worker.id, f.assigned.id, f.current.id);
      const token = await login(ctx.http, f.worker.email);
      const target =
        operation === 'inherit'
          ? {}
          : operation === 'unassign'
            ? { projectId: null }
            : {
                projectId: f.second.id,
                serviceOrderId: f.second.serviceOrders.find(
                  (order) => order.isActive,
                )?.id,
              };
      const result = await ctx.http
        .post(`${entries}/${entry.id}/split`)
        .auth(token, { type: 'bearer' })
        .send({ at: at(12), ...target })
        .expect(201);
      expect(result.body.first).toMatchObject({
        clockIn: at(8),
        clockOut: at(12),
        projectId: f.assigned.id,
        activityId: f.current.id,
        catalogActivityName: f.current.name,
      });
      expect(result.body.second).toMatchObject({
        clockIn: at(12),
        clockOut: at(16),
        projectId: operation === 'inherit' ? f.assigned.id : target.projectId,
        activityId: operation === 'inherit' ? f.current.id : null,
        catalogActivityName: operation === 'inherit' ? f.current.name : null,
      });
    },
  );

  it('clears the reference on a reallocated prefix but retains it in the original-project suffix', async () => {
    const f = await fixture();
    await closedEntry(f.worker.id, f.assigned.id, f.current.id);
    const token = await login(ctx.http, f.worker.email);
    const result = await ctx.http
      .post(`${entries}/book-project`)
      .auth(token, { type: 'bearer' })
      .send({
        employeeId: f.worker.id,
        from: at(8),
        to: at(12),
        projectId: f.second.id,
        serviceOrderId: f.second.serviceOrders.find((order) => order.isActive)
          ?.id,
      })
      .expect(201);
    expect(result.body.entries).toEqual([
      expect.objectContaining({
        clockIn: at(8),
        clockOut: at(12),
        projectId: f.second.id,
        activityId: null,
        catalogActivityName: null,
      }),
      expect.objectContaining({
        clockIn: at(12),
        clockOut: at(16),
        projectId: f.assigned.id,
        activityId: f.current.id,
        catalogActivityName: f.current.name,
        activity: historicalText,
      }),
    ]);
  });
});
