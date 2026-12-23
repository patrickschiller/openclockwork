import { PNG } from 'pngjs';
import {
  createTestApp,
  login,
  seedEmployee,
  type TestContext,
} from '../support/test-app';

describe('Installation branding', () => {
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
  const path = '/api/installation/branding';
  const base = {
    name: 'Lake & Hill',
    supportUrl: 'https://support.example.test/contact',
    accent: '#145c73',
    revision: 0,
  };
  async function account(role: 'HRAdmin' | 'Manager' | 'Employee') {
    const employee = await seedEmployee(ctx.prisma, {
      firstName: 'Test',
      lastName: role,
      personalNo: role,
      role,
      email: role.toLowerCase() + '@brand.test',
    });
    return { employee, token: await login(ctx.http, employee.email) };
  }
  const image = (width = 512) => {
    const png = new PNG({ width, height: 512 });
    png.data.fill(88);
    return 'data:image/png;base64,' + PNG.sync.write(png).toString('base64');
  };
  it('keeps the shared demo identity unchanged even with the public HR account', async () => {
    const { token } = await account('HRAdmin');
    const original = await ctx.http.get(path).expect(200);
    const publish = (demo: string) =>
      ctx.http
        .put(path)
        .set('X-OpenClockwork-Demo', demo)
        .auth(token, { type: 'bearer' })
        .send(base);
    await publish('true').expect(403);
    const previous = process.env.DEMO_MODE;
    try {
      process.env.DEMO_MODE = 'true';
      await publish('false').expect(403);
    } finally {
      if (previous === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = previous;
    }
    expect((await ctx.http.get(path).expect(200)).body).toEqual(original.body);
  });
  it('only allows HR to publish a name, colour and sanitized app and kiosk icons; restores defaults', async () => {
    const { token } = await account('HRAdmin');
    const original = await ctx.http.get(path).expect(200);
    expect(original.body).toEqual({
      name: null,
      accent: null,
      supportUrl: null,
      revision: 0,
      hasLogo: false,
    });
    await ctx.http.put(path).send(base).expect(401);
    for (const role of ['Manager', 'Employee'] as const) {
      const other = await account(role);
      await ctx.http
        .put(path)
        .auth(other.token, { type: 'bearer' })
        .send(base)
        .expect(403);
    }
    const change = (data: object) =>
      ctx.http.put(path).auth(token, { type: 'bearer' }).send(data);
    for (const invalid of [
      { supportUrl: 'javascript:alert(1)' },
      { supportUrl: 'https://account:password@host.test/' },
      { accent: 'red;' },
      { logo: 'data:image/svg+xml;base64,YQ==' },
      { logo: image(32) },
      { name: 'x'.repeat(61) },
    ]) {
      await change({ ...base, ...invalid }).expect(400);
    }
    await change({ ...base, logo: image() }).expect(200);
    expect((await ctx.http.get(path).expect(200)).body).toEqual({
      ...base,
      revision: 1,
      hasLogo: true,
    });
    const report = await ctx.http
      .get(
        '/api/reports/working-times.pdf?from=2026-08-01&to=2026-08-31&locale=sv',
      )
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(report.body.toString('latin1')).toContain('/Subtype /Image');
    expect(report.body.toString('latin1')).toContain('Lake & Hill');
    await change(base).expect(409);
    for (const [kind, start] of [
      ['app', '/'],
      ['kiosk', '/kiosk'],
    ]) {
      const resp = await ctx.http
        .get(path + '/' + kind + '.webmanifest')
        .expect(200);
      const manifest = JSON.parse(resp.text || resp.body.toString());
      expect(manifest).toMatchObject({
        name: base.name + (kind === 'kiosk' ? ' Terminal' : ''),
        id: start,
        start_url: start,
        theme_color: base.accent,
      });
      for (const size of [192, 512]) {
        const icon = await ctx.http
          .get(path + '/icon/' + size)
          .expect('Content-Type', /image\/png/)
          .expect(200);
        expect(PNG.sync.read(icon.body)).toMatchObject({
          width: size,
          height: size,
        });
      }
    }
    await change({
      revision: 1,
      name: '',
      accent: '',
      supportUrl: '',
      logo: null,
    }).expect(200);
    expect((await ctx.http.get(path)).body).toEqual({
      ...original.body,
      revision: 2,
    });
    // Default installations keep the product mark in exported documents.
    const defaultReport = await ctx.http
      .get(
        '/api/reports/working-times.pdf?from=2026-08-01&to=2026-08-31&locale=de',
      )
      .auth(token, { type: 'bearer' })
      .expect(200);
    expect(defaultReport.body.toString('latin1')).toContain('/Subtype /Image');
    await ctx.http.get(path + '/icon/512').expect(404);
  });
  it('serves only public presentation data in Solo and requires its owner to change it', async () => {
    const { employee, token } = await account('HRAdmin');
    await ctx.prisma.installationSettings.upsert({
      where: { id: 1 },
      update: { mode: 'Solo', ownerEmployeeId: employee.id },
      create: { mode: 'Solo', ownerEmployeeId: employee.id },
    });
    await ctx.http
      .put(path)
      .auth(token, { type: 'bearer' })
      .send(base)
      .expect(200);
    expect((await ctx.http.get(path).expect(200)).body).toEqual({
      ...base,
      revision: 1,
      hasLogo: false,
    });
    await ctx.http.get('/api/installation').expect(401);
    await ctx.http.put(path).send(base).expect(401);
  });
});
