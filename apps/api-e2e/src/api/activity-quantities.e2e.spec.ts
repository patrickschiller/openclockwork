import {
  createTestApp,
  login,
  seedEmployee,
  seedProject,
  type TestContext,
} from '../support/test-app';

describe('Optional activity quantities', () => {
  let ctx: TestContext;
  let worker: string,
    manager: string,
    hr: string,
    outsider: string,
    employeeId: string,
    projectId: string,
    activityId: string;
  const settings = '/api/projects/quantity-settings';
  const entries = '/api/timeentries';
  const auth = (token: string) => ({ Authorization: 'Bearer ' + token });
  const catalog = () => '/api/projects/' + projectId + '/activities';
  const report = () => '/api/projects/' + projectId + '/report';
  const enable = (enabled = true, token = manager) =>
    ctx.http.put(settings).set(auth(token)).send({ enabled }).expect(200);
  const unit = (quantityUnit: string | null, code = 200) =>
    ctx.http
      .put(catalog() + '/' + activityId)
      .set(auth(manager))
      .send({ name: 'Sorting', quantityUnit })
      .expect(code);
  const edit = (id: string, data: object, token = worker, code = 200) =>
    ctx.http
      .patch(entries + '/' + id)
      .set(auth(token))
      .send(data)
      .expect(code);
  const list = () =>
    ctx.http.get(entries).query({ employeeId }).set(auth(worker)).expect(200);
  const at = (hour: number) => new Date(Date.UTC(2026, 1, 16, hour, 0));
  const segment = (
    hour = 8,
    activity: string | null = activityId,
    status: 'Pending' | 'Rejected' | 'Approved' | 'Open' = 'Approved',
  ) =>
    ctx.prisma.timeEntry.create({
      data: {
        employeeId,
        projectId,
        activityId: activity,
        source: 'Terminal',
        clockIn: at(hour),
        clockOut: status === 'Open' ? null : at(hour + 1),
        status,
      },
    });
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.close();
  });
  beforeEach(async () => {
    await ctx.reset();
    const person = (
      name: string,
      role: 'Manager' | 'HRAdmin' | 'Employee',
      managerId?: string,
    ) =>
      seedEmployee(ctx.prisma, {
        personalNo: name,
        firstName: 'Test',
        lastName: name,
        role,
        email: name + '@units.test',
        managerId,
      });
    const supervisor = await person('manager', 'Manager');
    const member = await person('worker', 'Employee', supervisor.id);
    employeeId = member.id;
    const admin = await person('admin', 'HRAdmin');
    const other = await person('other', 'Employee');
    [worker, manager, hr, outsider] = await Promise.all(
      [member, supervisor, admin, other].map((p) => login(ctx.http, p.email)),
    );
    projectId = (
      await seedProject(ctx.prisma, {
        code: 'OUTPUT',
        assigneeIds: [employeeId],
      })
    ).id;
    activityId = (
      await ctx.prisma.activity.create({ data: { projectId, name: 'Sorting' } })
    ).id;
  });

  it('is off by default, limited to management, strictly typed and validates units', async () => {
    expect(
      (await ctx.http.get(settings).set(auth(manager)).expect(200)).body,
    ).toEqual({ enabled: false });
    await ctx.http
      .put(settings)
      .set(auth(worker))
      .send({ enabled: true })
      .expect(403);
    await ctx.http.get(settings).set(auth(worker)).expect(403);
    await ctx.http.get(report()).set(auth(worker)).expect(403);
    await ctx.http
      .put(settings)
      .set(auth(hr))
      .send({ enabled: 'false' })
      .expect(400);
    await unit('Wagen', 400);
    await enable(true, hr);
    for (const text of ['', '  ', '=formula', 'A\nB', 'x'.repeat(33)])
      await unit(text, 400);
    expect((await unit('  Wagen ')).body.quantityUnit).toBe('Wagen');
    expect(
      (await ctx.http.get(catalog()).set(auth(manager)).expect(200)).body[0]
        .quantityUnit,
    ).toBe('Wagen');
    const created = await ctx.http
      .post(catalog())
      .set(auth(hr))
      .send({ name: 'Planting', quantityUnit: 'm²' })
      .expect(201);
    expect(created.body.quantityUnit).toBe('m²');
    await unit(null);
    await edit((await segment()).id, { quantity: 3 }, worker, 400);
  });

  it('requires a valid closed segment, integer and current authority; preserves time, approval and unit', async () => {
    await enable();
    await unit('Wagen');
    const entry = await segment();
    const plain = await segment(9, null);
    const open = await segment(10, activityId, 'Open');
    for (const id of [plain.id, open.id])
      await edit(id, { quantity: 1 }, worker, 400);
    for (const quantity of [0, -1, '', true, '2', 1.5, 2147483648])
      await edit(entry.id, { quantity }, worker, 400);
    await edit(entry.id, { quantity: 1, quantityUnit: 'Spoof' }, worker, 400);
    await edit(entry.id, { quantity: 1 }, outsider, 403);
    expect(
      (await edit(entry.id, { quantity: 36, revision: 0 })).body,
    ).toMatchObject({ quantity: 36, quantityUnit: 'Wagen', revision: 1 });
    await edit(entry.id, { quantity: 2, revision: 0 }, worker, 409);
    await unit('Kisten');
    const detail = entries + '/' + entry.id;
    await ctx.http.get(detail).set(auth(outsider)).expect(403);
    expect(
      (await ctx.http.get(detail).set(auth(manager)).expect(200)).body,
    ).toMatchObject({ quantity: 36, quantityUnit: 'Wagen' });
    expect(
      (await ctx.http.get(report()).set(auth(manager)).expect(200)).body.rows[0]
        .editableEntryId,
    ).toBe(entry.id);
    const managerEdit = (await edit(entry.id, { quantity: 40 }, manager)).body;
    expect(managerEdit).toMatchObject({
      quantity: 40,
      quantityUnit: 'Wagen',
      clockIn: entry.clockIn.toISOString(),
      clockOut: at(9).toISOString(),
      status: 'Approved',
    });
    expect((await edit(entry.id, { quantity: null }, hr)).body).toMatchObject({
      quantity: null,
      quantityUnit: null,
    });
    expect((await edit(entry.id, { quantity: 4 })).body.quantityUnit).toBe(
      'Kisten',
    );
    await edit(entry.id, { activityId: null });
    expect(
      await ctx.prisma.timeEntry.findUniqueOrThrow({ where: { id: entry.id } }),
    ).toMatchObject({ quantity: null, quantityUnit: null });
  });

  it('keeps pending approvals and manager sign-off intact, and never copies a quantity to a split', async () => {
    await enable();
    await unit('Wagen');
    const pending = await segment(8, activityId, 'Pending');
    const signed = await segment(9);
    const actor = await ctx.prisma.employee.findUniqueOrThrow({
      where: { personalNo: 'manager' },
    });
    await ctx.prisma.timeEntry.update({
      where: { id: signed.id },
      data: {
        requiresApproval: true,
        frameApproverId: actor.id,
        frameApprovedRevision: 0,
      },
    });
    expect((await edit(pending.id, { quantity: 12 })).body.status).toBe(
      'Pending',
    );
    await edit(signed.id, { quantity: 3 });
    expect(
      await ctx.prisma.timeEntry.findUniqueOrThrow({
        where: { id: signed.id },
      }),
    ).toMatchObject({
      quantity: 3,
      revision: 1,
      frameApprovedRevision: 1,
      frameApproverId: actor.id,
      status: 'Approved',
    });
    await ctx.http
      .post(entries + '/' + pending.id + '/split')
      .set(auth(worker))
      .send({ at: '2026-02-16T08:30:00Z' })
      .expect(201);
    const pieces = await ctx.prisma.timeEntry.findMany({
      where: { employeeId, clockIn: { lt: at(9) } },
      orderBy: { clockIn: 'asc' },
    });
    expect(pieces.map((e) => e.quantity)).toEqual([12, null]);
  });

  it('groups gross time by employee, activity and original unit, hides both data and columns when disabled, and restores them unchanged', async () => {
    await enable();
    await unit('Wagen');
    const first = await segment();
    const second = await segment(9, activityId, 'Pending');
    await edit(first.id, { quantity: 36 });
    await edit(second.id, { quantity: 4 });
    await unit('Kisten');
    const third = await segment(10);
    await edit(third.id, { quantity: 8 });
    const rejected = await segment(11, activityId, 'Rejected');
    await edit(rejected.id, { quantity: 90 });
    await segment(12);
    const visible = (
      await ctx.http.get(report()).set(auth(manager)).expect(200)
    ).body;
    expect(visible.totalGrossMinutes).toBe(240);
    expect(visible.quantityTotals).toEqual([
      expect.objectContaining({
        activity: 'Sorting',
        employeeName: 'Test worker',
        quantity: 40,
        quantityUnit: 'Wagen',
        grossMinutes: 120,
      }),
      expect.objectContaining({
        quantity: 8,
        quantityUnit: 'Kisten',
        grossMinutes: 60,
      }),
      expect.objectContaining({
        quantity: null,
        quantityUnit: null,
        grossMinutes: 60,
      }),
    ]);
    expect(visible.rows[0]).toMatchObject({
      quantity: 36,
      quantityUnit: 'Wagen',
    });
    expect(
      (await list()).body.find((e: { id: string }) => e.id === first.id),
    ).toMatchObject({ quantity: 36, quantityUnit: 'Wagen' });
    await enable(false, hr);
    await edit(first.id, { quantity: 1 }, worker, 400);
    await edit(first.id, { quantity: null }, hr, 400);
    const options = await ctx.http
      .get(entries + '/' + first.id + '/activity-options')
      .set(auth(worker))
      .expect(200);
    for (const response of [
      await list(),
      await ctx.http.get(report()).set(auth(manager)).expect(200),
      await ctx.http.get(catalog()).set(auth(manager)).expect(200),
      options,
    ]) {
      expect(JSON.stringify(response.body)).not.toMatch(
        /quantity|Wagen|Kisten/i,
      );
    }
    await enable();
    expect(
      (await ctx.http.get(report()).set(auth(manager)).expect(200)).body,
    ).toEqual(visible);
  });
});
