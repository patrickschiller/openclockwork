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

  describe('birthday greeting signal', () => {
    function localToday(): string {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function todayAsUtcDate(): Date {
      const [y, m, day] = localToday().split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, day));
    }

    function otherDayAsUtcDate(): Date {
      const [y, m, day] = localToday().split('-').map(Number);
      const other = day === 1 ? day + 1 : day - 1;
      return new Date(Date.UTC(y, m - 1, other));
    }

    it('signals the greeting on a birthday login and omits it on an ordinary day', async () => {
      await seedEmployee(ctx.prisma, {
        personalNo: 'BDAY-1',
        firstName: 'Bea',
        lastName: 'Birthday',
        email: 'bday@test.local',
        birthDate: todayAsUtcDate(),
      });
      const res = await ctx.http
        .post('/api/auth/login')
        .send({ email: 'bday@test.local', password: 'test1234' })
        .expect(200);
      expect(res.body.showBirthdayGreeting).toBe(true);

      await ctx.prisma.employee.update({
        where: { email: 'bday@test.local' },
        data: { birthDate: otherDayAsUtcDate() },
      });
      const plain = await ctx.http
        .post('/api/auth/login')
        .send({ email: 'bday@test.local', password: 'test1234' })
        .expect(200);
      expect(plain.body.showBirthdayGreeting).toBe(false);
    });

    it('leaves the signal off when no birth date is stored', async () => {
      await seedEmployee(ctx.prisma, {
        personalNo: 'BDAY-2',
        firstName: 'No',
        lastName: 'Date',
        email: 'nodate@test.local',
      });
      const res = await ctx.http
        .post('/api/auth/login')
        .send({ email: 'nodate@test.local', password: 'test1234' })
        .expect(200);
      expect(res.body.showBirthdayGreeting).toBe(false);
    });

    it('clears the signal after the birth date is removed', async () => {
      await seedEmployee(ctx.prisma, {
        personalNo: 'BDAY-HR',
        firstName: 'Hannah',
        lastName: 'Roth',
        email: 'birthday-hr@test.local',
        role: 'HRAdmin',
      });
      const birthDate = todayAsUtcDate();
      const employee = await seedEmployee(ctx.prisma, {
        personalNo: 'BDAY-3',
        firstName: 'Cleo',
        lastName: 'Cleared',
        email: 'cleared@test.local',
        birthDate,
      });
      const token = await login(ctx.http, 'birthday-hr@test.local');
      const employeePath = `/api/employees/${employee.id}`;
      const authorization = `Bearer ${token}`;

      await ctx.http
        .put(employeePath)
        .set('Authorization', authorization)
        .send({ lastName: 'Updated' })
        .expect(200);
      const preserved = await ctx.http
        .get(employeePath)
        .set('Authorization', authorization)
        .expect(200);
      expect(preserved.body.birthDate).toBe(birthDate.toISOString().slice(0, 10));

      await ctx.http
        .put(employeePath)
        .set('Authorization', authorization)
        .send({ birthDate: null })
        .expect(200);
      const cleared = await ctx.http
        .get(employeePath)
        .set('Authorization', authorization)
        .expect(200);
      expect(cleared.body.birthDate).toBeNull();

      const res = await ctx.http
        .post('/api/auth/login')
        .send({ email: 'cleared@test.local', password: 'test1234' })
        .expect(200);
      expect(res.body.showBirthdayGreeting).toBe(false);
    });

    it('matches a stored February 29 birthday only on February 29', async () => {
      const leap = new Date(Date.UTC(2024, 1, 29));
      await seedEmployee(ctx.prisma, {
        personalNo: 'BDAY-4',
        firstName: 'Fen',
        lastName: 'Feb29',
        email: 'feb29@test.local',
        birthDate: leap,
      });
      const res = await ctx.http
        .post('/api/auth/login')
        .send({ email: 'feb29@test.local', password: 'test1234' })
        .expect(200);
      expect(res.body.showBirthdayGreeting).toBe(localToday().slice(5) === '02-29');
    });

    it('keeps refresh, profile and terminal contracts free of the signal', async () => {
      await seedEmployee(ctx.prisma, {
        personalNo: 'BDAY-5',
        firstName: 'Rex',
        lastName: 'Refresh',
        email: 'refresh-bday@test.local',
        birthDate: todayAsUtcDate(),
      });
      const loginRes = await ctx.http
        .post('/api/auth/login')
        .send({ email: 'refresh-bday@test.local', password: 'test1234' })
        .expect(200);
      expect(loginRes.body.showBirthdayGreeting).toBe(true);

      const refreshed = await ctx.http
        .post('/api/auth/refresh')
        .send({ refreshToken: loginRes.body.refreshToken })
        .expect(200);
      expect(Object.keys(refreshed.body).sort()).toEqual(
        ['accessToken', 'expiresIn', 'refreshToken'],
      );

      const me = await ctx.http
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${loginRes.body.accessToken}`)
        .expect(200);
      expect(me.body.birthDate).toBeUndefined();
      expect(me.body.showBirthdayGreeting).toBeUndefined();
    });

    it('never signals the greeting in Solo mode', async () => {
      const owner = await seedEmployee(ctx.prisma, {
        personalNo: 'BDAY-6',
        firstName: 'Sal',
        lastName: 'Owner',
        email: 'solo-owner@test.local',
        role: 'HRAdmin',
        birthDate: todayAsUtcDate(),
      });
      await ctx.prisma.installationSettings.upsert({
        where: { id: 1 },
        create: { id: 1, mode: 'Solo', ownerEmployeeId: owner.id },
        update: { mode: 'Solo', ownerEmployeeId: owner.id },
      });

      const res = await ctx.http
        .post('/api/auth/login')
        .send({ email: 'solo-owner@test.local', password: 'test1234' })
        .expect(200);
      expect(res.body.showBirthdayGreeting).toBe(false);
    });

    it('fails without a greeting on wrong password and deactivated accounts', async () => {
      await seedEmployee(ctx.prisma, {
        personalNo: 'BDAY-7',
        firstName: 'Bad',
        lastName: 'Password',
        email: 'bday-wrong@test.local',
        birthDate: todayAsUtcDate(),
      });
      await ctx.http
        .post('/api/auth/login')
        .send({ email: 'bday-wrong@test.local', password: 'nope' })
        .expect(401);

      const inactive = await seedEmployee(ctx.prisma, {
        personalNo: 'BDAY-8',
        firstName: 'Off',
        lastName: 'Duty',
        email: 'bday-inactive@test.local',
        birthDate: todayAsUtcDate(),
      });
      await ctx.prisma.employee.update({
        where: { id: inactive.id },
        data: { isActive: false },
      });
      await ctx.http
        .post('/api/auth/login')
        .send({ email: 'bday-inactive@test.local', password: 'test1234' })
        .expect(401);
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
