import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import type { WorkingTimeReportDto } from '../../../api/src/app/reports/reports.dto';
import { renderWorkingTimePdf } from '../../../api/src/app/reports/working-time-pdf';
import {
  createTestApp,
  login,
  seedEmployee,
  seedProject,
  type TestContext,
} from '../support/test-app';

jest.mock('../../../api/src/app/reports/working-time-pdf', () => {
  const renderer = jest.requireActual<
    typeof import('../../../api/src/app/reports/working-time-pdf')
  >('../../../api/src/app/reports/working-time-pdf');
  return {
    ...renderer,
    renderWorkingTimePdf: jest.fn(renderer.renderWorkingTimePdf),
  };
});

describe('Project-independent working-time reports', () => {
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

  async function fixture() {
    const hr = await seedEmployee(ctx.prisma, {
      personalNo: '9001',
      firstName: 'Hannah',
      lastName: 'HR',
      email: 'hannah.hr@test.local',
      role: 'HRAdmin',
    });
    const manager = await seedEmployee(ctx.prisma, {
      personalNo: '9002',
      firstName: 'Mara',
      lastName: 'Manager',
      email: 'mara.manager@test.local',
      role: 'Manager',
    });
    const report = await seedEmployee(ctx.prisma, {
      personalNo: '9003',
      firstName: 'Dora',
      lastName: 'Direct',
      email: 'dora.direct@test.local',
      managerId: manager.id,
    });
    const foreign = await seedEmployee(ctx.prisma, {
      personalNo: '9004',
      firstName: 'Frank',
      lastName: 'Foreign',
      email: 'frank.foreign@test.local',
    });
    return { hr, manager, report, foreign };
  }

  it('cancels the whole multi-month booking from a clipped HR row and restores the control totals and exports', async () => {
    const { hr, manager, report } = await fixture();
    const auth = 'Bearer ' + (await login(ctx.http, hr.email));
    const get = (url: string) =>
      ctx.http
        .get('/api/' + url)
        .set('Authorization', auth)
        .expect(200);
    const project = await seedProject(ctx.prisma, {
      code: 'CONTROL',
      assigneeIds: [report.id],
    });
    const add = (
      from: string,
      to: string,
      status: 'Approved' | 'Pending' | 'Rejected',
    ) =>
      ctx.prisma.timeEntry.create({
        data: {
          employeeId: report.id,
          projectId: project.id,
          clockIn: new Date(from),
          clockOut: new Date(to),
          status,
          approvalMode: 'Team',
        },
      });
    const first = await add(
      '2026-02-01T08:00Z',
      '2026-02-01T09:00Z',
      'Approved',
    );
    const last = await add(
      '2026-04-04T08:00Z',
      '2026-04-04T09:00Z',
      'Approved',
    );
    await add('2026-04-05T08:00Z', '2026-04-05T09:00Z', 'Pending');
    await add('2026-04-06T08:00Z', '2026-04-06T09:00Z', 'Rejected');
    const ranges = [
      'from=2026-02-01&to=2026-02-28',
      'from=2026-03-01&to=2026-03-31',
      'from=2026-04-01&to=2026-04-30',
    ];
    const url = 'reports/working-times';
    async function read() {
      const account = (await get('accounts/' + report.id)).body.overtimeMinutes;
      const periods: WorkingTimeReportDto[] = [];
      const pdf: Parameters<typeof renderWorkingTimePdf>[0]['employees'][] = [];
      for (const range of ranges) {
        periods.push((await get(url + '?' + range)).body);
        const render = jest.mocked(renderWorkingTimePdf);
        render.mockClear();
        await get(url + '.pdf?' + range);
        pdf.push(render.mock.calls[0][0].employees);
      }
      const erp: { id: string }[] = [];
      for (const page of [1, 2, 3]) {
        const res = await ctx.http
          .get('/api/erp/timeentries?pageSize=1&page=' + page)
          .set('X-Api-Key', 'e2e-erp-key')
          .expect(200);
        erp.push(...res.body);
      }
      return {
        account,
        periods,
        pdf,
        erp,
        project: (await get('projects/' + project.id + '/report')).body,
      };
    }
    const control = await read();
    expect(control.erp.map((r) => r.id)).toEqual([first.id, last.id]);
    expect(control.periods.map((p) => p.totals.netMinutes)).toEqual([
      60, 0, 120,
    ]);
    expect(control.project.totalGrossMinutes).toBe(180);
    const wrong = await add(
      '2026-02-02T08:00Z',
      '2026-04-03T09:00Z',
      'Approved',
    );
    const middle = url + '?' + ranges[1];
    const visible = (await get(middle)).body.rows[0];
    expect(visible.voidTarget).toEqual({
      revision: 0,
      clockIn: wrong.clockIn.toISOString(),
      clockOut: wrong.clockOut?.toISOString(),
    });
    const limited = await ctx.http
      .get('/api/' + middle)
      .set('Authorization', 'Bearer ' + (await login(ctx.http, manager.email)))
      .expect(200);
    expect(limited.body.rows[0].voidTarget).toBeUndefined();
    await ctx.http
      .post('/api/timeentries/' + wrong.id + '/hr-void')
      .set('Authorization', auth)
      .send({
        revision: visible.voidTarget.revision,
        confirmed: true,
        reason: 'Confidential audit detail',
      })
      .expect(201);
    const after = await read();
    expect(after).toEqual(control);
    expect(JSON.stringify(after)).not.toContain('Confidential audit detail');
  });

  it('reports closed Pending/Approved entries regardless of project assignment', async () => {
    const { hr, manager, report, foreign } = await fixture();
    const hrToken = await login(ctx.http, hr.email);
    const managerToken = await login(ctx.http, manager.email);
    const project = await seedProject(ctx.prisma, {
      code: 'REPORT-PROJECT',
      assigneeIds: [report.id],
    });
    await ctx.prisma.timeEntry.createMany({
      data: [
        {
          employeeId: report.id,
          projectId: project.id,
          clockIn: new Date('2026-08-10T07:00:00.000Z'),
          clockOut: new Date('2026-08-10T15:00:00.000Z'),
          breakRules: [
            { afterMinutes: 360, breakMinutes: 30 },
            { afterMinutes: 540, breakMinutes: 45 },
          ],
          status: 'Approved',
          terminalLocationLabel: 'Büro Würzburg',
          latitude: 49.791304,
          longitude: 9.953355,
          accuracyMeters: 12,
          clockOutLatitude: 49.8,
          clockOutLongitude: 9.94,
          clockOutAccuracyMeters: 18.4,
        },
        {
          employeeId: manager.id,
          clockIn: new Date('2026-08-10T08:00:00.000Z'),
          clockOut: new Date('2026-08-10T09:00:00.000Z'),
          status: 'Pending',
        },
        {
          employeeId: foreign.id,
          clockIn: new Date('2026-08-10T09:00:00.000Z'),
          clockOut: new Date('2026-08-10T11:00:00.000Z'),
          status: 'Approved',
        },
        {
          employeeId: report.id,
          clockIn: new Date('2026-08-11T07:00:00.000Z'),
          clockOut: new Date('2026-08-11T08:00:00.000Z'),
          status: 'Rejected',
        },
        {
          employeeId: report.id,
          clockIn: new Date('2026-08-12T07:00:00.000Z'),
          clockOut: null,
          status: 'Open',
        },
      ],
    });

    const hrEmployees = await ctx.http
      .get('/api/reports/working-times/employees')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    expect(hrEmployees.body).toHaveLength(4);

    const hrReport = await ctx.http
      .get('/api/reports/working-times?from=2026-08-01&to=2026-08-31')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    expect(hrReport.body.rows).toHaveLength(3);
    expect(hrReport.body.rows[0]).not.toHaveProperty('clockInLocation');
    expect(hrReport.body.rows[0]).not.toHaveProperty('clockOutLocation');
    expect(hrReport.body.totals).toEqual({
      grossMinutes: 660,
      breakMinutes: 30,
      netMinutes: 630,
    });

    const reportWithLocations = await ctx.http
      .get(
        '/api/reports/working-times?from=2026-08-01&to=2026-08-31&includeLocations=true',
      )
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    expect(reportWithLocations.body.rows[0]).toMatchObject({
      clockInLocation: {
        label: 'Büro Würzburg',
        latitude: 49.791304,
        longitude: 9.953355,
        accuracyMeters: 12,
      },
      clockOutLocation: {
        label: null,
        latitude: 49.8,
        longitude: 9.94,
        accuracyMeters: 18.4,
      },
    });
    expect(reportWithLocations.body.rows[1].clockInLocation).toBeNull();
    expect(reportWithLocations.body.rows[1].clockOutLocation).toBeNull();

    const onlyDirect = await ctx.http
      .get(
        `/api/reports/working-times?from=2026-08-01&to=2026-08-31&employeeId=${report.id}`,
      )
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    expect(onlyDirect.body.rows).toHaveLength(1);
    expect(onlyDirect.body.rows[0].employeeId).toBe(report.id);

    const managerEmployees = await ctx.http
      .get('/api/reports/working-times/employees')
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(
      new Set(
        managerEmployees.body.map((employee: { id: string }) => employee.id),
      ),
    ).toEqual(new Set([manager.id, report.id]));
    const managerReport = await ctx.http
      .get('/api/reports/working-times?from=2026-08-01&to=2026-08-31')
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200);
    expect(
      new Set(
        managerReport.body.rows.map(
          (row: { employeeId: string }) => row.employeeId,
        ),
      ),
    ).toEqual(new Set([manager.id, report.id]));
    expect(managerReport.body.totals.netMinutes).toBe(510);
  });

  it('exposes an unclipped correction target only for eligible bookings, never private request data', async () => {
    const { hr, manager, report, foreign } = await fixture();
    const managerToken = await login(ctx.http, manager.email);
    const hrToken = await login(ctx.http, hr.email);
    const overnight = {
      clockIn: new Date('2026-08-10T20:00:00.000Z'),
      clockOut: new Date('2026-08-11T03:00:00.000Z'),
      status: 'Approved' as const,
      revision: 3,
      note: 'Private booking note',
    };
    const target = await ctx.prisma.timeEntry.create({
      data: { ...overnight, employeeId: report.id },
    });
    await ctx.prisma.timeEntry.createMany({
      data: [
        { ...overnight, employeeId: manager.id },
        { ...overnight, employeeId: foreign.id },
        {
          ...overnight,
          employeeId: report.id,
          clockIn: new Date('2026-08-11T06:00:00.000Z'),
          clockOut: new Date('2026-08-11T08:00:00.000Z'),
          approvalMode: 'Solo',
        },
      ],
    });
    const load = async (token: string): Promise<WorkingTimeReportDto> =>
      (
        await ctx.http
          .get('/api/reports/working-times?from=2026-08-11&to=2026-08-11')
          .set('Authorization', `Bearer ${token}`)
          .expect(200)
      ).body;
    const before = await load(managerToken);
    for (const body of [before, await load(hrToken)]) {
      const row = body.rows.find((item) => item.id === target.id);
      if (!row) throw new Error('Overnight booking missing from the report');
      expect(row.clockIn).toBe('2026-08-10T22:00:00.000Z');
      expect(row.correctionTarget).toEqual({
        clockIn: overnight.clockIn.toISOString(),
        clockOut: overnight.clockOut.toISOString(),
        revision: 3,
        state: 'Available',
      });
      expect(body.rows.filter((item) => item.correctionTarget)).toHaveLength(1);
      expect(JSON.stringify(body)).not.toContain(overnight.note);
    }

    const reason = 'Private correction prompt';
    const prompt = await ctx.http
      .post('/api/requests/correction-prompts')
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        employeeId: report.id,
        targetTimeEntryId: target.id,
        expectedTargetRevision: target.revision,
        reason,
        suggestedFrom: overnight.clockIn.toISOString(),
        suggestedTo: '2026-08-11T03:15:00.000Z',
      })
      .expect(201);
    const pending = await load(hrToken);
    expect(
      pending.rows.find((row) => row.id === target.id)?.correctionTarget?.state,
    ).toBe('PendingEmployee');
    expect(JSON.stringify(pending)).not.toContain(reason);
    expect(JSON.stringify(pending)).not.toContain('2026-08-11T03:15:00.000Z');

    const employeeToken = await login(ctx.http, report.email);
    await ctx.http
      .post('/api/requests')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        employeeId: report.id,
        type: 'TimeAdjustment',
        from: overnight.clockIn.toISOString(),
        to: '2026-08-11T03:10:00.000Z',
        targetTimeEntryId: target.id,
        expectedTargetRevision: target.revision,
        correctionPromptId: prompt.body.id,
      })
      .expect(201);
    const answered = await load(managerToken);
    expect(
      answered.rows.find((row) => row.id === target.id)?.correctionTarget
        ?.state,
    ).toBe('AdjustmentPending');
    expect(answered.totals).toEqual(before.totals);
  });

  it('only offers prompts for current, reviewable revisions and active assignments', async () => {
    const { hr, manager, report } = await fixture();
    const token = await login(ctx.http, hr.email);
    const target = await ctx.prisma.timeEntry.create({
      data: {
        employeeId: report.id,
        clockIn: new Date('2026-03-10T07:00:00Z'),
        clockOut: new Date('2026-03-10T15:00:00Z'),
        status: 'Pending',
        approvalMode: 'Team',
      },
    });
    const loadTarget = async () => {
      const { body } = await ctx.http
        .get('/api/reports/working-times?from=2026-03-10&to=2026-03-10')
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const { rows } = body as WorkingTimeReportDto;
      expect(rows).toHaveLength(1);
      return rows[0].correctionTarget;
    };
    expect(await loadTarget()).toMatchObject({
      state: 'Available',
      revision: 0,
    });
    await ctx.http
      .post('/api/requests/correction-prompts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        employeeId: report.id,
        targetTimeEntryId: target.id,
        expectedTargetRevision: target.revision,
        reason: 'Please check the start time',
      })
      .expect(201);
    expect((await loadTarget())?.state).toBe('PendingEmployee');
    await ctx.prisma.timeEntry.update({
      where: { id: target.id },
      data: { revision: { increment: 1 }, status: 'Approved' },
    });
    expect(await loadTarget()).toMatchObject({
      state: 'Available',
      revision: 1,
    });
    await ctx.prisma.employee.update({
      where: { id: manager.id },
      data: { isActive: false },
    });
    expect(await loadTarget()).toBeUndefined();
    await ctx.prisma.employee.update({
      where: { id: report.id },
      data: { managerId: hr.id, isActive: false },
    });
    expect(await loadTarget()).toBeUndefined();
  });

  it('validates calendar dates, ordering, range length and roles', async () => {
    const { hr, report } = await fixture();
    const hrToken = await login(ctx.http, hr.email);
    const employeeToken = await login(ctx.http, report.email);
    await ctx.http
      .get('/api/reports/working-times?from=2026-02-31&to=2026-03-01')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(400);
    await ctx.http
      .get('/api/reports/working-times?from=2026-08-31&to=2026-08-01')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(400);
    await ctx.http
      .get('/api/reports/working-times?from=2025-01-01&to=2026-12-31')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(400);
    await ctx.http
      .get(
        '/api/reports/working-times?from=2026-08-01&to=2026-08-31&includeLocations=yes',
      )
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(400);
    await ctx.http
      .get('/api/reports/working-times?from=2026-08-01&to=2026-08-31')
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(403);
  });

  it('filters the JSON report to an explicit subset of employees', async () => {
    const { hr, manager, report, foreign } = await fixture();
    const token = await login(ctx.http, hr.email);
    await ctx.prisma.timeEntry.createMany({
      data: [manager, report, foreign].map((employee) => ({
        employeeId: employee.id,
        clockIn: new Date('2026-08-10T07:00:00.000Z'),
        clockOut: new Date('2026-08-10T08:00:00.000Z'),
        status: 'Approved',
      })),
    });

    const selected = await ctx.http
      .get(
        `/api/reports/working-times?from=2026-08-01&to=2026-08-31&employeeIds=${report.id}&employeeIds=${foreign.id}`,
      )
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(selected.body.rows).toHaveLength(2);
    expect(
      new Set(
        selected.body.rows.map((row: { employeeId: string }) => row.employeeId),
      ),
    ).toEqual(new Set([report.id, foreign.id]));
    expect(selected.body.totals).toEqual({
      grossMinutes: 120,
      breakMinutes: 0,
      netMinutes: 120,
    });

    const one = await ctx.http
      .get(
        `/api/reports/working-times?from=2026-08-01&to=2026-08-31&employeeIds=${report.id}`,
      )
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(one.body.rows).toHaveLength(1);
    expect(one.body.rows[0].employeeId).toBe(report.id);
  });

  it('retains seconds in ungrouped report durations and preserves captured breaks', async () => {
    const { hr, report } = await fixture();
    const token = await login(ctx.http, hr.email);
    await ctx.prisma.timeEntry.create({
      data: {
        employeeId: report.id,
        clockIn: new Date('2026-08-10T07:00:01.000Z'),
        clockOut: new Date('2026-08-10T15:00:59.000Z'),
        breakRules: [{ afterMinutes: 360, breakMinutes: 30 }],
        status: 'Approved',
      },
    });

    const result = await ctx.http
      .get(
        `/api/reports/working-times?from=2026-08-10&to=2026-08-10&employeeId=${report.id}`,
      )
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(result.body.rows).toHaveLength(1);
    expect(result.body.rows[0]).toMatchObject({
      clockIn: '2026-08-10T07:00:01.000Z',
      clockOut: '2026-08-10T15:00:59.000Z',
      breakMinutes: 30,
    });
    expect(result.body.rows[0].grossMinutes).toBeCloseTo(480 + 58 / 60, 8);
    expect(result.body.rows[0].netMinutes).toBeCloseTo(450 + 58 / 60, 8);
    expect(result.body.totals.grossMinutes).toBeCloseTo(480 + 58 / 60, 8);
    expect(result.body.totals.breakMinutes).toBe(30);
    expect(result.body.totals.netMinutes).toBeCloseTo(450 + 58 / 60, 8);
  });

  it('preserves capture-group break allocation when a sibling falls outside the selected dates', async () => {
    const { hr, report } = await fixture();
    const token = await login(ctx.http, hr.email);
    const common = {
      employeeId: report.id,
      captureGroupId: randomUUID(),
      breakRules: [{ afterMinutes: 360, breakMinutes: 30 }],
      status: 'Approved' as const,
    };
    await ctx.prisma.timeEntry.createMany({
      data: [
        {
          ...common,
          clockIn: new Date('2026-08-10T18:00:00.000Z'),
          clockOut: new Date('2026-08-10T22:00:00.000Z'),
        },
        {
          ...common,
          clockIn: new Date('2026-08-11T06:00:00.000Z'),
          clockOut: new Date('2026-08-11T10:00:00.000Z'),
        },
        {
          ...common,
          clockIn: new Date('2026-08-12T06:00:00.000Z'),
          clockOut: new Date('2026-08-12T10:00:00.000Z'),
          status: 'Rejected',
        },
        {
          ...common,
          clockIn: new Date('2026-08-13T06:00:00.000Z'),
          clockOut: new Date('2026-08-13T10:00:00.000Z'),
          voidedAt: new Date(),
        },
      ],
    });

    for (const to of ['2026-08-10', '2026-08-11']) {
      const result = await ctx.http
        .get(
          `/api/reports/working-times?from=2026-08-10&to=${to}&employeeId=${report.id}`,
        )
        .set('Authorization', `Bearer ${token}`)
        .expect(200);
      const count = to === '2026-08-10' ? 1 : 2;
      expect(result.body.rows).toHaveLength(count);
      for (const row of result.body.rows) {
        expect(row).toMatchObject({
          grossMinutes: 240,
          breakMinutes: 15,
          netMinutes: 225,
        });
      }
      expect(result.body.totals).toEqual({
        grossMinutes: 240 * count,
        breakMinutes: 15 * count,
        netMinutes: 225 * count,
      });
    }
  });

  it('downloads PDF attachments for single, selected and all employees in the supported languages', async () => {
    const { hr, manager, report, foreign } = await fixture();
    const token = await login(ctx.http, hr.email);
    await ctx.prisma.employee.update({
      where: { id: foreign.id },
      data: { isActive: false },
    });
    await ctx.prisma.timeEntry.createMany({
      data: [
        {
          employeeId: report.id,
          clockIn: new Date('2026-08-10T07:00:00.000Z'),
          clockOut: new Date('2026-08-10T15:00:00.000Z'),
          breakRules: [{ afterMinutes: 360, breakMinutes: 30 }],
          status: 'Approved',
          note: 'Private note not intended for a working-time PDF',
          terminalLocationLabel: 'Private location',
        },
        {
          employeeId: foreign.id,
          clockIn: new Date('2026-08-10T07:00:00.000Z'),
          clockOut: new Date('2026-08-10T08:00:00.000Z'),
          status: 'Pending',
        },
        {
          employeeId: report.id,
          clockIn: new Date('2026-08-11T07:00:00.000Z'),
          clockOut: null,
          status: 'Open',
        },
      ],
    });

    // Observe the labels sent to the real PDF renderer, not just its locale input.
    const renderedText = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      for (const filter of [
        `&employeeId=${report.id}`,
        `&employeeIds=${report.id}&employeeIds=${foreign.id}&locale=en`,
        `&employeeIds=${foreign.id}&locale=de`,
        `&employeeId=${report.id}&locale=sv`,
        `&employeeId=${manager.id}`,
        '',
      ]) {
        renderedText.mockClear();
        const result = await ctx.http
          .get(
            `/api/reports/working-times.pdf?from=2026-08-01&to=2026-08-31${filter}`,
          )
          .set('Authorization', `Bearer ${token}`)
          .buffer(true)
          .parse((res, callback) => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk: Buffer) => chunks.push(chunk));
            res.on('end', () => callback(null, Buffer.concat(chunks)));
            res.on('error', callback);
          })
          .expect(200);
        expect(result.headers['content-type']).toContain('application/pdf');
        expect(result.headers['content-disposition']).toBe(
          'attachment; filename="openclockwork-working-times-2026-08-01-2026-08-31.pdf"',
        );
        expect(result.headers['cache-control']).toContain('no-store');
        expect(result.headers['x-content-type-options']).toBe('nosniff');
        expect(Buffer.isBuffer(result.body)).toBe(true);
        expect((result.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
        expect((result.body as Buffer).subarray(-20).toString()).toContain(
          '%%EOF',
        );
        if (filter.includes('locale=sv')) {
          const text = renderedText.mock.calls.map(([value]) => value);
          expect(text).toEqual(
            expect.arrayContaining([
              'OpenClockwork | Arbetstidsredovisning',
              expect.stringContaining('Anställningsnummer'),
              expect.stringContaining('Period: 2026-08-01 - 2026-08-31'),
              'Dagssumma 2026-08-10',
              'Godkänd\nAutomatiskt avdrag',
            ]),
          );
        }
      }
    } finally {
      renderedText.mockRestore();
    }
  });

  it('uses the same assessed minutes after a split and preserves original pause durations for the PDF', async () => {
    const { hr, report } = await fixture();
    await ctx.prisma.workSchedule.create({
      data: {
        name: 'Early frame for synthetic terminal entries',
        frameStart: '06:00',
        frameEnd: '23:59',
        employees: { connect: { id: report.id } },
      },
    });
    const hrToken = await login(ctx.http, hr.email);
    const employeeToken = await login(ctx.http, report.email);
    const accountPath = `/api/accounts/${report.id}`;
    const before = await ctx.http
      .get(accountPath)
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    const day = new Date();
    const at = (hour: number, minute: number) =>
      new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute);
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const clockIn = at(6, 48);
    const clockOut = at(15, 47);
    const { id } = await ctx.prisma.timeEntry.create({
      data: {
        clockIn,
        clockOut,
        employeeId: report.id,
        status: 'Approved',
        source: 'Terminal',
        captureGroupId: randomUUID(),
        breakRules: [{ afterMinutes: 361, breakMinutes: 30 }],
        terminalCapture: {
          rules: {
            startTimes: ['07:00'],
            fixedBreaks: [],
            earlyStartMinutes: 15,
            breakStartToleranceMinutes: 3,
            breakEndToleranceMinutes: 2,
            shortBreakMinutes: 15,
          },
          originalClockIn: clockIn.toISOString(),
          originalClockOut: clockOut.toISOString(),
          assessedClockIn: at(7, 0).toISOString(),
          startFinding: null,
          pauses: [
            {
              originalStart: at(14, 42).toISOString(),
              originalEnd: at(14, 55).toISOString(),
              correctedEnd: null,
              assessedStart: at(14, 42).toISOString(),
              assessedEnd: at(14, 57).toISOString(),
              kind: 'short',
              outsideTolerance: false,
            },
          ],
        },
      },
    });
    await ctx.http
      .post(`/api/timeentries/${id}/split`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({ at: at(14, 50).toISOString() })
      .expect(201);

    const range = `from=${date}&to=${date}&employeeId=${report.id}`;
    const result = await ctx.http
      .get(`/api/reports/working-times?${range}`)
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    expect(result.body.totals).toEqual({
      grossMinutes: 527,
      breakMinutes: 15,
      netMinutes: 512,
    });
    expect(
      result.body.rows.map((row: { breakMinutes: number }) => row.breakMinutes),
    ).toEqual([8, 7]);
    const exported = await ctx.http
      .get('/api/erp/timeentries')
      .set('X-Api-Key', 'e2e-erp-key')
      .expect(200);
    expect(
      exported.body.reduce(
        (sum: number, row: { netMinutes: number }) => sum + row.netMinutes,
        0,
      ),
    ).toBe(512);
    const after = await ctx.http
      .get(accountPath)
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    expect(after.body.overtimeMinutes - before.body.overtimeMinutes).toBe(512);

    const render = jest.mocked(renderWorkingTimePdf);
    render.mockClear();
    await ctx.http
      .get(`/api/reports/working-times.pdf?${range}`)
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200)
      .expect('Content-Type', 'application/pdf');
    expect(render.mock.calls[0][0].employees[0].rows).toEqual([
      expect.objectContaining({
        breakMinutes: 8,
        terminalBreakEvidence: {
          recordedMinutes: 8,
          correctedMinutes: 0,
          incomplete: false,
        },
      }),
      expect.objectContaining({
        breakMinutes: 7,
        terminalBreakEvidence: {
          recordedMinutes: 5,
          correctedMinutes: 0,
          incomplete: false,
        },
      }),
    ]);
  });

  it('exports complete PDF bookings by start day and clips only the period report', async () => {
    const { hr, manager, report, foreign } = await fixture();
    const token = await login(ctx.http, hr.email);
    const clockIn = new Date(2026, 7, 10, 23, 10, 5);
    const clockOut = new Date(2026, 7, 11, 5, 40, 25);
    const { id: overnightId } = await ctx.prisma.timeEntry.create({
      data: {
        employeeId: report.id,
        clockIn,
        clockOut,
        status: 'Approved',
        breakRules: [{ afterMinutes: 360, breakMinutes: 30 }],
        terminalLocationLabel: 'Private start',
        clockOutTerminalLocationLabel: 'Private end',
      },
    });
    await ctx.prisma.timeEntry.createMany({
      data: [
        {
          employeeId: foreign.id,
          clockIn: new Date(2026, 7, 9, 23),
          clockOut: new Date(2026, 7, 10, 2),
          status: 'Approved',
        },
        {
          employeeId: manager.id,
          clockIn: new Date(2026, 7, 9, 12),
          status: 'Open',
        },
        {
          employeeId: hr.id,
          clockIn: new Date(2026, 7, 10, 12),
          status: 'Open',
        },
      ],
    });

    const range = 'from=2026-08-10&to=2026-08-10';
    const period = await ctx.http
      .get(`/api/reports/working-times?${range}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(period.body.rows).toEqual([
      expect.objectContaining({
        employeeId: foreign.id,
        clockIn: new Date(2026, 7, 10).toISOString(),
        clockOut: new Date(2026, 7, 10, 2).toISOString(),
      }),
      expect.objectContaining({
        id: overnightId,
        clockIn: clockIn.toISOString(),
        clockOut: new Date(2026, 7, 11).toISOString(),
      }),
    ]);

    const render = jest.mocked(renderWorkingTimePdf);
    render.mockClear();
    await ctx.http
      .get(`/api/reports/working-times.pdf?${range}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect('Content-Type', 'application/pdf');
    expect(render).toHaveBeenCalledTimes(1);
    const input = render.mock.calls[0][0];
    expect(input.employees).toEqual([
      expect.objectContaining({
        id: report.id,
        openEntryCount: 0,
        rows: [
          {
            id: overnightId,
            employeeId: report.id,
            employeeName: 'Dora Direct',
            date: '2026-08-10',
            clockIn: clockIn.toISOString(),
            clockOut: clockOut.toISOString(),
            status: 'Approved',
            grossMinutes: 390 + 20 / 60,
            breakMinutes: 30,
            netMinutes: 360 + 20 / 60,
          },
        ],
      }),
      expect.objectContaining({
        id: hr.id,
        openEntryCount: 1,
        rows: [],
      }),
    ]);
  });

  it('restricts PDF downloads to authenticated HR administrators', async () => {
    const { manager, report } = await fixture();
    const url = '/api/reports/working-times.pdf?from=2026-08-01&to=2026-08-31';
    await ctx.http.get(url).expect(401);
    for (const employee of [manager, report]) {
      const token = await login(ctx.http, employee.email);
      await ctx.http
        .get(url)
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    }
  });

  it('validates PDF date ranges, employee selections and locale', async () => {
    const { hr, report, foreign } = await fixture();
    const token = await login(ctx.http, hr.email);
    const validDates = 'from=2026-08-01&to=2026-08-31';
    const invalidQueries = [
      'from=2026-02-31&to=2026-03-01',
      'from=2026-08-31&to=2026-08-01',
      'from=2025-01-01&to=2026-12-31',
      'to=2026-08-31',
      `${validDates}&employeeId=invalid`,
      `${validDates}&employeeIds=${report.id}&employeeIds=invalid`,
      `${validDates}&employeeId=${report.id}&employeeIds=${foreign.id}`,
      `${validDates}&employeeIds=${report.id}&employeeIds=${report.id}`,
      `${validDates}&employeeIds=${randomUUID()}`,
      `${validDates}&locale=fr`,
    ];
    for (const query of invalidQueries) {
      await ctx.http
        .get(`/api/reports/working-times.pdf?${query}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
    }

    for (const filter of [
      `employeeId=${report.id}&employeeIds=${foreign.id}`,
      `employeeIds=${report.id}&employeeIds=invalid`,
    ]) {
      await ctx.http
        .get(`/api/reports/working-times?${validDates}&${filter}`)
        .set('Authorization', `Bearer ${token}`)
        .expect(400);
    }
  });
});
