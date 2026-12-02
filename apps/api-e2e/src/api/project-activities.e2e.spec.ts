import { randomUUID } from 'node:crypto';
import { ProjectsService } from '../../../api/src/app/projects/projects.service';
import {
  createTestApp,
  login,
  seedEmployee,
  seedProject,
  type TestContext,
} from '../support/test-app';

describe('Project activity catalog', () => {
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

  const catalog = (id: string) => `/api/projects/${id}/activities`;

  async function fixture() {
    const manager = await seedEmployee(ctx.prisma, {
      personalNo: '01',
      firstName: 'Project',
      lastName: 'Manager',
      email: 'catalog-manager@test.local',
      role: 'Manager',
    });
    const hr = await seedEmployee(ctx.prisma, {
      personalNo: '02',
      firstName: 'HR',
      lastName: 'Admin',
      email: 'catalog-hr@test.local',
      role: 'HRAdmin',
    });
    const worker = await seedEmployee(ctx.prisma, {
      personalNo: '03',
      firstName: 'Project',
      lastName: 'Worker',
      email: 'catalog-worker@test.local',
    });
    const project = await seedProject(ctx.prisma, {
      code: 'CATALOG',
      assigneeIds: [worker.id],
    });
    return { project, manager, hr, worker };
  }

  it('requires Manager or HRAdmin for every endpoint, including the admin list', async () => {
    const { project, worker, manager, hr } = await fixture();
    const path = catalog(project.id);
    const activity = await ctx.prisma.activity.create({
      data: { projectId: project.id, name: 'Sorting' },
    });
    const workerToken = await login(ctx.http, worker.email);
    const requests = [
      () => ctx.http.get(path),
      () => ctx.http.post(path).send({ name: 'Planting' }),
      () => ctx.http.put(`${path}/${activity.id}`).send({ name: 'Packing' }),
      () => ctx.http.delete(`${path}/${activity.id}`),
    ];
    for (const request of requests) {
      await request().expect(401);
      await request().auth(workerToken, { type: 'bearer' }).expect(403);
    }

    const managerToken = await login(ctx.http, manager.email);
    const hrToken = await login(ctx.http, hr.email);
    const listed = await ctx.http
      .get(path)
      .auth(managerToken, { type: 'bearer' })
      .expect(200);
    expect(listed.body).toEqual([
      expect.objectContaining({ id: activity.id, name: 'Sorting' }),
    ]);
    await ctx.http
      .post(path)
      .auth(hrToken, { type: 'bearer' })
      .send({ name: 'Planting' })
      .expect(201);
  });

  it('rechecks write authority before touching the catalog', async () => {
    const { manager, project } = await fixture();
    const activity = await ctx.prisma.activity.create({
      data: { projectId: project.id, name: 'Sorting' },
    });
    const actor = {
      id: manager.id,
      email: manager.email,
      role: manager.role,
      authVersion: manager.authVersion,
    };
    await ctx.prisma.employee.update({
      where: { id: manager.id },
      data: { role: 'Employee' },
    });
    const service = ctx.app.get(ProjectsService);
    await expect(
      service.createActivity(project.id, { name: 'Unauthorized' }, actor),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.updateActivity(
        project.id,
        activity.id,
        { name: 'Unauthorized' },
        actor,
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.removeActivity(project.id, activity.id, actor),
    ).rejects.toMatchObject({ status: 403 });
    expect(await ctx.prisma.activity.findMany()).toEqual([activity]);
  });

  it('validates input and lists both active and inactive entries by their sort order', async () => {
    const { project, manager } = await fixture();
    const path = catalog(project.id);
    const token = await login(ctx.http, manager.email);
    for (const body of [
      { name: '   ' },
      { name: 17 },
      { name: 'Invalid status', isActive: 'false' },
      { name: 'Null status', isActive: null },
      { name: 'Invalid sort', sortOrder: 2.5 },
      { name: 'Out of range', sortOrder: 2_147_483_648 },
    ]) {
      await ctx.http
        .post(path)
        .auth(token, { type: 'bearer' })
        .send(body)
        .expect(400);
    }
    const created = await ctx.http
      .post(path)
      .auth(token, { type: 'bearer' })
      .send({ name: '  Planting  ' })
      .expect(201);
    expect(created.body).toEqual({
      id: expect.any(String),
      projectId: project.id,
      name: 'Planting',
      isActive: true,
      sortOrder: 0,
      hasBookings: false,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    await ctx.http
      .post(path)
      .auth(token, { type: 'bearer' })
      .send({ name: 'Packing', sortOrder: 2, isActive: false })
      .expect(201);
    await ctx.http
      .post(path)
      .auth(token, { type: 'bearer' })
      .send({ name: 'Harvest', sortOrder: 2 })
      .expect(201);

    const updated = await ctx.http
      .put(`${path}/${created.body.id}`)
      .auth(token, { type: 'bearer' })
      .send({ name: 'Weeding', sortOrder: 3 })
      .expect(200);
    expect(updated.body).toEqual(
      expect.objectContaining({
        name: 'Weeding',
        sortOrder: 3,
        isActive: true,
      }),
    );
    const listed = await ctx.http
      .get(path)
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(listed.body).toEqual([
      expect.objectContaining({ name: 'Harvest', isActive: true }),
      expect.objectContaining({ name: 'Packing', isActive: false }),
      expect.objectContaining({ name: 'Weeding', isActive: true }),
    ]);
  });

  it('enforces names per project on create and rename, even for inactive entries', async () => {
    const { project, manager } = await fixture();
    const path = catalog(project.id);
    const otherProject = await seedProject(ctx.prisma, { code: 'OTHER' });
    const token = await login(ctx.http, manager.email);
    await ctx.http
      .post(path)
      .auth(token, { type: 'bearer' })
      .send({ name: 'Sorting', isActive: false })
      .expect(201);
    const created = await ctx.http
      .post(path)
      .auth(token, { type: 'bearer' })
      .send({ name: 'Packing' })
      .expect(201);
    await ctx.http
      .post(path)
      .auth(token, { type: 'bearer' })
      .send({ name: ' Sorting ' })
      .expect(409);
    await ctx.http
      .put(`${path}/${created.body.id}`)
      .auth(token, { type: 'bearer' })
      .send({ name: 'Sorting' })
      .expect(409);
    await ctx.http
      .post(catalog(otherProject.id))
      .auth(token, { type: 'bearer' })
      .send({ name: 'Sorting' })
      .expect(201);
    expect(
      await ctx.prisma.activity.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({ name: 'Packing' });
  });

  it('returns 404 for missing projects and never mutates an activity through another project', async () => {
    const { project, hr } = await fixture();
    const wrongPath = catalog(
      (await seedProject(ctx.prisma, { code: 'OTHER' })).id,
    );
    const missingPath = catalog(randomUUID());
    const token = await login(ctx.http, hr.email);
    const activity = await ctx.prisma.activity.create({
      data: { projectId: project.id, name: 'Sorting' },
    });
    const listed = await ctx.http
      .get(wrongPath)
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(listed.body).toEqual([]);
    await ctx.http.get(missingPath).auth(token, { type: 'bearer' }).expect(404);
    await ctx.http
      .post(missingPath)
      .auth(token, { type: 'bearer' })
      .send({ name: 'Invalid' })
      .expect(404);
    await ctx.http
      .put(`${wrongPath}/${activity.id}`)
      .auth(token, { type: 'bearer' })
      .send({ name: 'Invalid' })
      .expect(404);
    await ctx.http
      .delete(`${wrongPath}/${activity.id}`)
      .auth(token, { type: 'bearer' })
      .expect(404);
    expect(
      await ctx.prisma.activity.findUnique({ where: { id: activity.id } }),
    ).toEqual(activity);
  });

  it('maps the booking FK rejection to 409 but allows deactivation without altering the booking', async () => {
    const { project, worker, manager } = await fixture();
    const path = catalog(project.id);
    const token = await login(ctx.http, manager.email);
    const activity = await ctx.prisma.activity.create({
      data: { projectId: project.id, name: 'Sorting', sortOrder: 4 },
    });
    const entry = await ctx.prisma.timeEntry.create({
      data: {
        employeeId: worker.id,
        projectId: project.id,
        activityId: activity.id,
        clockIn: new Date('2026-11-23T07:00:00Z'),
      },
    });

    const result = await ctx.http
      .delete(`${path}/${activity.id}`)
      .auth(token, { type: 'bearer' })
      .expect(409);
    expect(result.body.message).toContain('deactivate it instead');
    const deactivated = await ctx.http
      .put(`${path}/${activity.id}`)
      .auth(token, { type: 'bearer' })
      .send({ name: 'Sorting', isActive: false })
      .expect(200);
    expect(deactivated.body).toMatchObject({
      isActive: false,
      sortOrder: 4,
      hasBookings: true,
    });
    const renamed = await ctx.http
      .put(`${path}/${activity.id}`)
      .auth(token, { type: 'bearer' })
      .send({ name: 'Sorting station' })
      .expect(200);
    expect(renamed.body).toMatchObject({
      name: 'Sorting station',
      isActive: false,
      hasBookings: true,
    });
    await ctx.http
      .delete(`${path}/${activity.id}`)
      .auth(token, { type: 'bearer' })
      .expect(409);
    expect(
      await ctx.prisma.timeEntry.findUnique({ where: { id: entry.id } }),
    ).toEqual(entry);
  });

  it('deletes an unbooked activity and clears an employee’s last selection', async () => {
    const { project, worker, hr } = await fixture();
    const token = await login(ctx.http, hr.email);
    const activity = await ctx.prisma.activity.create({
      data: { projectId: project.id, name: 'Sorting' },
    });
    await ctx.prisma.employee.update({
      where: { id: worker.id },
      data: { lastTerminalActivityId: activity.id },
    });
    await ctx.http
      .delete(`${catalog(project.id)}/${activity.id}`)
      .auth(token, { type: 'bearer' })
      .expect(204);
    expect(
      await ctx.prisma.activity.findUnique({ where: { id: activity.id } }),
    ).toBeNull();
    expect(
      await ctx.prisma.employee.findUniqueOrThrow({ where: { id: worker.id } }),
    ).toMatchObject({ lastTerminalActivityId: null });
  });
});
