import {
  createTestApp,
  login,
  seedEmployee,
  type TestContext,
} from '../support/test-app';

describe('Auth — POST /api/auth/login', () => {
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

  it('returns a JWT and the employee on valid credentials', async () => {
    await seedEmployee(ctx.prisma, {
      personalNo: '0001',
      firstName: 'Hannah',
      lastName: 'Roth',
      email: 'hannah@test.local',
      role: 'HRAdmin',
    });

    const res = await ctx.http
      .post('/api/auth/login')
      .send({ email: 'hannah@test.local', password: 'test1234' })
      .expect(200);

    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.employee).toMatchObject({
      email: 'hannah@test.local',
      firstName: 'Hannah',
      role: 'HRAdmin',
    });
    expect(await ctx.prisma.loginAttemptState.count()).toBe(0);
  });

  it('rejects wrong password with 401', async () => {
    await seedEmployee(ctx.prisma, {
      personalNo: '0001',
      firstName: 'Hannah',
      lastName: 'Roth',
      email: 'hannah@test.local',
    });

    await ctx.http
      .post('/api/auth/login')
      .send({ email: 'hannah@test.local', password: 'totally-wrong' })
      .expect(401);
  });

  it('rejects unknown email with 401', async () => {
    await ctx.http
      .post('/api/auth/login')
      .send({ email: 'ghost@test.local', password: 'test1234' })
      .expect(401);
  });

  it('rejects login for deactivated employees', async () => {
    const e = await seedEmployee(ctx.prisma, {
      personalNo: '0001',
      firstName: 'Hannah',
      lastName: 'Roth',
      email: 'hannah@test.local',
    });
    await ctx.prisma.employee.update({
      where: { id: e.id },
      data: { isActive: false },
    });

    await ctx.http
      .post('/api/auth/login')
      .send({ email: 'hannah@test.local', password: 'test1234' })
      .expect(401);
  });

  it('uses the same generic denial for unknown, inactive, wrong-password, and non-owner Solo accounts', async () => {
    const owner = await seedEmployee(ctx.prisma, {
      personalNo: 'OWNER',
      firstName: 'Solo',
      lastName: 'Owner',
      email: 'owner@test.local',
    });
    const inactive = await seedEmployee(ctx.prisma, {
      personalNo: 'INACTIVE',
      firstName: 'Inactive',
      lastName: 'Employee',
      email: 'inactive@test.local',
    });
    await ctx.prisma.employee.update({
      where: { id: inactive.id },
      data: { isActive: false },
    });
    await seedEmployee(ctx.prisma, {
      personalNo: 'OUTSIDER',
      firstName: 'Team',
      lastName: 'Outsider',
      email: 'outsider@test.local',
    });
    await ctx.prisma.installationSettings.create({
      data: { mode: 'Solo', ownerEmployeeId: owner.id },
    });

    const attempts = [
      { email: owner.email, password: 'wrong-password' },
      { email: 'unknown@test.local', password: 'test1234' },
      { email: inactive.email, password: 'test1234' },
      { email: 'outsider@test.local', password: 'test1234' },
    ];
    let genericDenial: unknown;
    for (const credentials of attempts) {
      const response = await ctx.http
        .post('/api/auth/login')
        .send(credentials)
        .expect(401);
      genericDenial ??= response.body;
      expect(response.body).toEqual(genericDenial);
      expect(response.body.message).toBe('Invalid credentials');
    }
  });

  it('atomically rate-limits parallel attempts with Retry-After responses', async () => {
    await seedEmployee(ctx.prisma, {
      personalNo: '0001',
      firstName: 'Hannah',
      lastName: 'Roth',
      email: 'hannah@test.local',
    });

    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        ctx.http
          .post('/api/auth/login')
          .send({ email: 'hannah@test.local', password: 'wrong-password' }),
      ),
    );
    expect(responses.filter(({ status }) => status === 401)).toHaveLength(5);
    expect(responses.filter(({ status }) => status === 429)).toHaveLength(5);
    const limited = responses.find(({ status }) => status === 429);

    expect(limited?.body.code).toBe('AUTH_LOGIN_RATE_LIMITED');
    expect(Number(limited?.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('GET /api/auth/me echoes the token subject', async () => {
    await seedEmployee(ctx.prisma, {
      personalNo: '0001',
      firstName: 'Hannah',
      lastName: 'Roth',
      email: 'hannah@test.local',
      role: 'HRAdmin',
    });
    const token = await login(ctx.http, 'hannah@test.local');

    const res = await ctx.http
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body).toMatchObject({
      email: 'hannah@test.local',
      role: 'HRAdmin',
      themePreference: 'System',
    });
  });

  describe('PATCH /api/auth/me/preferences', () => {
    it('updates the themePreference and surfaces it on /me', async () => {
      await seedEmployee(ctx.prisma, {
        personalNo: '0001',
        firstName: 'Hannah',
        lastName: 'Roth',
        email: 'hannah@test.local',
      });
      const token = await login(ctx.http, 'hannah@test.local');

      const patched = await ctx.http
        .patch('/api/auth/me/preferences')
        .set('Authorization', `Bearer ${token}`)
        .send({ themePreference: 'Dark' })
        .expect(200);

      expect(patched.body.themePreference).toBe('Dark');

      const me = await ctx.http
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      expect(me.body.themePreference).toBe('Dark');
    });

    it('rejects unauthenticated requests with 401', async () => {
      await ctx.http
        .patch('/api/auth/me/preferences')
        .send({ themePreference: 'Dark' })
        .expect(401);
    });

    it('rejects unknown enum values with 400', async () => {
      await seedEmployee(ctx.prisma, {
        personalNo: '0001',
        firstName: 'Hannah',
        lastName: 'Roth',
        email: 'hannah@test.local',
      });
      const token = await login(ctx.http, 'hannah@test.local');

      await ctx.http
        .patch('/api/auth/me/preferences')
        .set('Authorization', `Bearer ${token}`)
        .send({ themePreference: 'Solarized' })
        .expect(400);
    });
  });
});
