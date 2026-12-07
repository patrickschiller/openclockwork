import type { Prisma } from '@prisma/client';
import type { RequestDto } from '../../../api/src/app/requests/requests.dto';
import { RequestsService } from '../../../api/src/app/requests/requests.service';
import type { TeamCockpitDto } from '../../../api/src/app/team-cockpit/team-cockpit.dto';
import { TeamCockpitService } from '../../../api/src/app/team-cockpit/team-cockpit.service';
import {
  createTestApp,
  login,
  seedEmployee,
  seedLeaveAllowance,
  type TestContext,
} from '../support/test-app';

const START = '2026-05-04T00:00:00.000Z'; // Monday
const BEFORE_START = new Date(2026, 4, 3, 23, 59);
const SEARCH_PATH = '/api/requests/vacation-search';
type Person = { id: string; token: string };

describe('Vacation cancellation and HR search', () => {
  let ctx: TestContext;
  let owner: Person, manager: Person, hr: Person, other: Person;
  let clock: jest.SpyInstance<Date, []>;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.reset();
    const requests = ctx.app.get(RequestsService) as unknown as { now(): Date };
    clock = jest.spyOn(requests, 'now').mockReturnValue(BEFORE_START);
    manager = await person('manager', 'Manager');
    owner = await person('owner', 'Employee', manager.id);
    hr = await person('hr', 'HRAdmin');
    other = await person('other', 'Employee');
    await seedLeaveAllowance(ctx.prisma, owner.id, 2026);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  async function person(
    name: string,
    role: 'Manager' | 'HRAdmin' | 'Employee',
    managerId?: string,
  ): Promise<Person> {
    const employee = await seedEmployee(ctx.prisma, {
      personalNo: name,
      firstName: name,
      lastName: 'Synthetic',
      email: `${name}@test.local`,
      holidayCalendar: 'NONE',
      role,
      managerId,
    });
    return { id: employee.id, token: await login(ctx.http, employee.email) };
  }

  async function submit(
    options: { halfDayStart?: boolean; substituteId?: string } = {},
  ): Promise<RequestDto> {
    const response = await ctx.http
      .post('/api/requests/vacation')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ employeeId: owner.id, from: START, to: START, ...options })
      .expect(201);
    return response.body;
  }

  function decide(
    request: Pick<RequestDto, 'id' | 'updatedAt'>,
    actor: Person,
    route: string,
    extra: Record<string, unknown> = {},
  ) {
    return ctx.http
      .post(`/api/requests/${request.id}/${route}`)
      .set('Authorization', `Bearer ${actor.token}`)
      .send({
        actorId: actor.id,
        expectedUpdatedAt: request.updatedAt,
        ...extra,
      });
  }

  async function balance() {
    return (
      await ctx.http
        .get(`/api/accounts/${owner.id}/vacation?year=2026`)
        .set('Authorization', `Bearer ${owner.token}`)
        .expect(200)
    ).body;
  }

  async function events(id: string) {
    return (
      await ctx.http
        .get(`/api/requests/${id}/events`)
        .set('Authorization', `Bearer ${owner.token}`)
        .expect(200)
    ).body;
  }

  async function inbox() {
    return (
      await ctx.http
        .get('/api/requests')
        .set('Authorization', `Bearer ${manager.token}`)
        .query({ currentApproverId: manager.id, workflowState: 'PendingManager' })
        .expect(200)
    ).body as RequestDto[];
  }

  async function approvedAbsences() {
    const overview = (
      await ctx.http
        .get('/api/team-cockpit')
        .set('Authorization', `Bearer ${hr.token}`)
        .expect(200)
    ).body as TeamCockpitDto;
    return overview.employees.find((employee) => employee.id === owner.id)
      ?.absences;
  }

  it.each([
    ['owner', 'Submitted'],
    ['owner', 'PendingSubstitute'],
    ['manager', 'PendingManager'],
    ['hr', 'PendingManager'],
    ['hr', 'PendingHr'],
  ] as const)(
    'allows %s to cancel a %s vacation and releases its reservation',
    async (role, stage) => {
      let request = await submit(
        stage === 'PendingSubstitute' ? { substituteId: other.id } : {},
      );
      if (stage === 'Submitted') {
        // Earlier request records can use the submitted state directly.
        await ctx.prisma.request.update({
          where: { id: request.id },
          data: {
            workflowState: 'Submitted',
            updatedAt: new Date(request.updatedAt),
          },
        });
      }
      if (stage === 'PendingHr') {
        request = (
          await decide(request, manager, 'manager-approve', {
            requiresHrConfirmation: true,
          }).expect(201)
        ).body;
      }
      if (stage === 'PendingManager')
        expect((await inbox()).map((item) => item.id)).toContain(request.id);
      expect(await balance()).toMatchObject({
        pendingDays: 1,
        remainingDays: 29,
      });
      const actor = { owner, manager, hr }[role];
      await decide(request, other, 'cancel', { actorId: hr.id }).expect(403);
      const cancelled = await decide(request, actor, 'cancel').expect(201);
      expect(cancelled.body).toMatchObject({
        id: request.id,
        status: 'Cancelled',
        workflowState: 'Cancelled',
        currentApproverId: null,
      });
      if (stage === 'PendingManager')
        expect((await inbox()).map((item) => item.id)).not.toContain(
          request.id,
        );
      expect(await balance()).toMatchObject({
        pendingDays: 0,
        remainingDays: 30,
      });
    },
  );

  it.each(['owner', 'hr'] as const)(
    'allows %s to cancel approved vacation before the first local day',
    async (role) => {
      jest
        .spyOn(ctx.app.get(TeamCockpitService), 'now')
        .mockReturnValue(new Date(2026, 4, 4, 12));
      const request = await submit({ halfDayStart: true });
      const approved = (
        await decide(request, manager, 'manager-approve').expect(201)
      ).body as RequestDto;
      expect(await balance()).toMatchObject({
        approvedDays: 0.5,
        remainingDays: 29.5,
      });
      expect(await approvedAbsences()).toEqual([
        expect.objectContaining({ id: request.id, coverage: 0.5 }),
      ]);
      await decide(approved, manager, 'cancel').expect(403);
      await decide(request, owner, 'cancel').expect(409);

      const actor = { owner, hr }[role];
      const cancelled = (await decide(approved, actor, 'cancel').expect(201))
        .body as RequestDto;
      expect(cancelled).toMatchObject({
        id: request.id,
        status: 'Cancelled',
        workflowState: 'Cancelled',
        cancelledAt: BEFORE_START.toISOString(),
        approverId: manager.id,
        calculatedDays: 0.5,
      });
      await decide(cancelled, actor, 'cancel').expect(409);
      expect(await events(request.id)).toEqual([
        expect.objectContaining({ kind: 'Submitted', actorId: owner.id }),
        expect.objectContaining({
          kind: 'ManagerApproved',
          actorId: manager.id,
        }),
        expect.objectContaining({
          kind: 'Cancelled',
          actorId: actor.id,
          at: expect.any(String),
        }),
      ]);
      expect(await balance()).toMatchObject({
        approvedDays: 0,
        remainingDays: 30,
      });
      expect(await approvedAbsences()).toEqual([]);
    },
  );

  it('rejects cancelling approved half-day vacation from local midnight onwards', async () => {
    const request = await submit({ halfDayStart: true });
    const approved = (
      await decide(request, manager, 'manager-approve').expect(201)
    ).body as RequestDto;
    // At 00:01 in a deployment east of UTC, the UTC date is still the previous day.
    clock.mockReturnValue(new Date(2026, 4, 4, 0, 1));
    await decide(approved, owner, 'cancel').expect(409);
    clock.mockReturnValue(new Date(2026, 4, 5, 0, 1));
    await decide(approved, hr, 'cancel').expect(409);
    expect(await events(request.id)).toHaveLength(2);
    expect(await balance()).toMatchObject({
      approvedDays: 0.5,
      remainingDays: 29.5,
    });
  });

  it('keeps rejected vacations and other approved request types closed', async () => {
    const request = await submit();
    const rejected = (
      await decide(request, manager, 'manager-reject', {
        note: 'Fixture reason',
      }).expect(201)
    ).body as RequestDto;
    await decide(rejected, owner, 'cancel').expect(409);
    expect(await events(rejected.id)).toHaveLength(2);

    for (const type of [
      'HomeOffice',
      'SpecialLeave',
      'TimeAdjustment',
    ] as const) {
      const row = await seedRequest({
        type,
        workflowState: 'Approved',
        status: 'Approved',
      });
      await decide(
        { id: row.id, updatedAt: row.updatedAt.toISOString() },
        hr,
        'cancel',
      ).expect(409);
      expect(await events(row.id)).toHaveLength(0);
    }
  });

  it('applies at most one decision against the version being reviewed', async () => {
    const request = await submit();
    const results = await Promise.all([
      decide(request, manager, 'manager-approve'),
      decide(request, owner, 'cancel'),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(await events(request.id)).toHaveLength(2);
  });

  function seedRequest(
    values: Partial<Prisma.RequestUncheckedCreateInput> = {},
  ) {
    return ctx.prisma.request.create({
      data: {
        employeeId: owner.id,
        type: 'Vacation',
        from: new Date(START),
        to: new Date(START),
        ...values,
      },
    });
  }

  it('limits HR search to overlapping vacations for the selected person and paginates older rows', async () => {
    const timestamp = new Date('2026-01-01T10:00:00.000Z');
    const startsBefore = await seedRequest({
      from: new Date('2026-04-30T00:00:00.000Z'),
      createdAt: timestamp,
    });
    const startsOnLastDay = await seedRequest({
      from: new Date('2026-05-06T15:00:00.000Z'),
      to: new Date('2026-05-08T00:00:00.000Z'),
      createdAt: timestamp,
      workflowState: 'Approved',
      status: 'Approved',
    });
    await seedRequest({
      from: new Date('2026-05-01'),
      to: new Date('2026-05-03'),
    });
    const otherEmployee = await seedRequest({ employeeId: other.id });
    await seedRequest({ type: 'HomeOffice' });
    await ctx.prisma.request.createMany({
      data: Array.from({ length: 201 }, () => ({
        employeeId: owner.id,
        type: 'Vacation',
        from: new Date('2026-06-01'),
        to: new Date('2026-06-01'),
        createdAt: new Date('2026-02-01'),
      })),
    });
    const query = {
      employeeId: owner.id,
      from: '2026-05-04',
      to: '2026-05-06',
      limit: 1,
    };
    const auth = `Bearer ${hr.token}`;
    const first = await ctx.http
      .get(SEARCH_PATH)
      .set('Authorization', auth)
      .query(query)
      .expect(200);
    const second = await ctx.http
      .get(SEARCH_PATH)
      .set('Authorization', auth)
      .query({ ...query, cursor: first.body.nextCursor })
      .expect(200);
    const ids = [startsBefore.id, startsOnLastDay.id].sort().reverse();
    expect(first.body.items.map((row: RequestDto) => row.id)).toEqual([ids[0]]);
    expect(first.body.nextCursor).toBe(ids[0]);
    expect(second.body.items.map((row: RequestDto) => row.id)).toEqual([
      ids[1],
    ]);
    expect(second.body.nextCursor).toBeNull();
    await ctx.http
      .get(SEARCH_PATH)
      .set('Authorization', auth)
      .query({ ...query, cursor: otherEmployee.id })
      .expect(400);

    const legacy = await ctx.http
      .get('/api/requests')
      .set('Authorization', auth)
      .query({ employeeId: owner.id })
      .expect(200);
    expect(legacy.body).toHaveLength(200);
    expect(legacy.body.map((row: RequestDto) => row.id)).not.toContain(
      startsBefore.id,
    );
  });

  it('guards HR search and rejects invalid search ranges and pagination inputs', async () => {
    const query = {
      employeeId: owner.id,
      from: '2026-05-04',
      to: '2026-05-06',
    };
    await ctx.http.get(SEARCH_PATH).query(query).expect(401);
    for (const actor of [owner, manager]) {
      await ctx.http
        .get(SEARCH_PATH)
        .set('Authorization', `Bearer ${actor.token}`)
        .query(query)
        .expect(403);
    }
    for (const invalid of [
      { from: '2026-02-30' },
      { to: '2026-05-01' },
      { to: '2032-05-04' },
      { limit: 201 },
      { cursor: 'not-a-uuid' },
    ]) {
      await ctx.http
        .get(SEARCH_PATH)
        .set('Authorization', `Bearer ${hr.token}`)
        .query({ ...query, ...invalid })
        .expect(400);
    }
  });
});
