import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  test as base,
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';

type TimeEntry = {
  id: string;
  clockIn: string;
  clockOut: string | null;
  captureGroupId: string | null;
  activityId: string | null;
};

type SyntheticProject = {
  id: string;
  code: string;
  name: string;
  activities: { id: string; name: string }[];
};

type TerminalFixture = {
  employeeId: string;
  employeeName: string;
  terminalId: string;
  personalNo: string;
  pin: string;
  pairingCode: string;
  listEntries: () => Promise<TimeEntry[]>;
  projects: SyntheticProject[];
};

function assertLocalTestTarget(baseURL: string | undefined) {
  const target = new URL(baseURL ?? 'http://invalid.test');
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(
    target.hostname,
  );
  expect(
    Boolean(process.env.BASE_URL) &&
      loopback &&
      ['http:', 'https:'].includes(target.protocol) &&
      Number(target.port) >= 18_000 &&
      !target.username &&
      !target.password,
    'Terminal PIN tests require an explicit loopback BASE_URL with a test port >= 18000.',
  ).toBe(true);
}

/** Real API + isolated synthetic records. Never target a production installation. */
const test = base.extend<{
  catalogMode: 'disabled' | 'single' | 'multiple' | 'with-service-orders';
  terminal: TerminalFixture;
}>({
  catalogMode: ['disabled', { option: true }],
  terminal: async ({ request, baseURL, catalogMode }, use) => {
    // Check before the first request: these tests create and revoke HR records.
    assertLocalTestTarget(baseURL);
    const login = await request.post('/api/auth/login', {
      data: {
        email: process.env.SMOKE_EMAIL ?? 'hannah.roth@openclockwork.test',
        password: process.env.SMOKE_PASSWORD ?? 'openclockwork',
      },
    });
    expect(login.ok()).toBe(true);
    const { accessToken } = await login.json();
    const headers = { Authorization: `Bearer ${accessToken}` };
    const suffix = randomUUID().slice(0, 12);
    const personalNo = `00-pin-${suffix}`;
    const lastName = `Terminal-${suffix}`;
    let employeeId: string | undefined;
    let terminalId: string | undefined;
    const projects: SyntheticProject[] = [];
    try {
      const employee = await request.post('/api/employees', {
        headers,
        data: {
          personalNo,
          firstName: 'Synthetic',
          lastName,
          email: `pin-${suffix}@example.test`,
          password: 'synthetic-test-password',
          role: 'Employee',
          timeModel: 'Gleitzeit',
          weeklyHours: 40,
          annualLeaveDays: 20,
          startDate: '2020-01-01',
          holidayCalendar: 'NONE',
          managerId: null,
          workScheduleId: null,
        },
      });
      expect(employee.ok()).toBe(true);
      const employeeRecord = (await employee.json()) as { id: string };
      employeeId = employeeRecord.id;
      const created = await request.post('/api/terminals', {
        headers,
        data: {
          name: `PIN E2E ${suffix}`,
          displayText: 'Synthetic PIN terminal',
          locationLabel: 'Test location',
          logoUrl: null,
          timeZone: 'Europe/Berlin',
          enforceGeofence: false,
          latitude: null,
          longitude: null,
          radiusMeters: null,
          maxAccuracyMeters: null,
          isActive: true,
          allowedAuthMethods: ['PIN'],
          activitySelectionEnabled: catalogMode !== 'disabled',
        },
      });
      expect(created.ok()).toBe(true);
      const terminalRecord = (await created.json()) as { id: string };
      terminalId = terminalRecord.id;
      const reset = await request.post(
        `/api/employees/${employeeId}/terminal-credentials/pin/reset`,
        { headers, data: {} },
      );
      expect(reset.ok()).toBe(true);
      const { pin } = await reset.json();
      const pairing = await request.post(
        `/api/terminals/${terminalId}/pairing`,
        { headers },
      );
      expect(pairing.ok()).toBe(true);
      const { pairingCode } = await pairing.json();
      const createProject = async (code: string, activityNames: string[]) => {
        const name = `E2E project ${suffix}`;
        const createdProject = await request.post('/api/projects', {
          headers,
          data: { code, name },
        });
        expect(createdProject.ok()).toBe(true);
        const { id } = (await createdProject.json()) as { id: string };
        const project: SyntheticProject = { id, code, name, activities: [] };
        projects.push(project);
        for (const activityName of activityNames) {
          const response = await request.post(
            `/api/projects/${id}/activities`,
            {
              headers,
              data: { name: activityName },
            },
          );
          expect(response.ok()).toBe(true);
          const activity = (await response.json()) as { id: string };
          project.activities.push({ id: activity.id, name: activityName });
        }
        return project;
      };
      const assignProject = async (project: SyntheticProject) => {
        const assignment = await request.put(
          `/api/projects/${project.id}/assignments/${employeeId}`,
          { headers },
        );
        expect(assignment.status()).toBe(204);
      };
      if (catalogMode === 'single') {
        const project = await createProject(`PIN-${suffix}`, [
          'Synthetic picking',
          'Synthetic sorting',
        ]);
        await assignProject(project);
      } else if (catalogMode !== 'disabled') {
        const first = await createProject(
          `PIN-A-${suffix}`,
          catalogMode === 'with-service-orders' ? [] : ['Synthetic picking'],
        );
        const second = await createProject(`PIN-B-${suffix}`, [
          'Synthetic sorting',
        ]);
        if (catalogMode === 'with-service-orders') {
          for (const orderNo of ['ORDER-A', 'ORDER-B']) {
            const order = await request.post(
              `/api/projects/${first.id}/service-orders`,
              {
                headers,
                data: {
                  orderNo,
                  title: `Synthetic service order ${orderNo}`,
                  isActive: true,
                },
              },
            );
            expect(order.status()).toBe(201);
          }
          await assignProject(first);
          await assignProject(second);
        }
      }
      await use({
        employeeId: employeeRecord.id,
        employeeName: `Synthetic ${lastName}`,
        terminalId: terminalRecord.id,
        personalNo,
        pin,
        pairingCode,
        projects,
        listEntries: async () => {
          const response = await request.get('/api/timeentries', {
            headers,
            params: { employeeId: employeeRecord.id },
          });
          expect(response.ok()).toBe(true);
          return (await response.json()) as TimeEntry[];
        },
      });
    } finally {
      await cleanup(request, headers, terminalId, employeeId);
      for (const { id, code, name } of projects) {
        // Booked history is deliberately not deleted. This test target is disposable.
        await request.put(`/api/projects/${id}`, {
          headers,
          data: { code, name, isActive: false },
        });
      }
    }
  },
});

async function cleanup(
  request: APIRequestContext,
  headers: Record<string, string>,
  terminalId?: string,
  employeeId?: string,
) {
  if (terminalId)
    await request.delete(`/api/terminals/${terminalId}/permanent`, { headers });
  if (employeeId)
    await request.delete(`/api/employees/${employeeId}`, { headers });
}

test.use({ locale: 'de-DE', trace: 'off', screenshot: 'off', video: 'off' });

async function pair(page: Page, terminal: TerminalFixture) {
  await page.goto(`/kiosk?pairing=${encodeURIComponent(terminal.pairingCode)}`);
  await expect(
    page.getByRole('button', { name: 'Mit PIN anmelden' }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/kiosk$/);
}

async function identify(
  page: Page,
  terminal: TerminalFixture,
  pin = terminal.pin,
) {
  await page.getByRole('button', { name: 'Mit PIN anmelden' }).click();
  await page
    .getByLabel('Personalnummer', { exact: true })
    .fill(terminal.personalNo);
  await page.getByLabel('Terminal-PIN', { exact: true }).fill(pin);
  await page.getByRole('button', { name: 'Anmeldung prüfen' }).click();
}

function projectButton(page: Page, project: SyntheticProject) {
  return page
    .getByRole('group', { name: 'Projekt auswählen' })
    .getByRole('button', {
      name: `${project.code} ${project.name}`,
      exact: true,
    });
}

function projectCard(page: Page, project: SyntheticProject) {
  return page
    .getByRole('button', { name: `Tätigkeiten – ${project.code}`, exact: true })
    .locator('../..');
}

async function openActivityCatalog(page: Page, project: SyntheticProject) {
  const name = `Tätigkeiten – ${project.code}`;
  await page.getByRole('button', { name, exact: true }).click();
  return page.getByRole('dialog', { name, exact: true });
}

async function book(
  page: Page,
  button: Locator,
  action: 'clock-in' | 'clock-out',
) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/terminals/kiosk/book' &&
        response.request().method() === 'POST',
    ),
    button.click(),
  ]);
  expect(response.status()).toBe(201);
  const receipt = (await response.json()) as {
    action: string;
    bookedAt: string;
  };
  expect(receipt.action).toBe(action);
  await expect(
    page.getByText(
      action === 'clock-in' ? 'Einstempeln bestätigt' : 'Ausstempeln bestätigt',
      { exact: true },
    ),
  ).toBeVisible();
  return receipt.bookedAt;
}

function required<T>(value: T | undefined, description: string): T {
  if (value === undefined) throw new Error(`Missing ${description}`);
  return value;
}

async function signInAsHr(page: Page) {
  await page.goto('/');
  await page
    .getByLabel('E-Mail', { exact: true })
    .fill(process.env.SMOKE_EMAIL ?? 'hannah.roth@openclockwork.test');
  await page
    .getByLabel('Passwort', { exact: true })
    .fill(process.env.SMOKE_PASSWORD ?? 'openclockwork');
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

test('Terminal PIN: paired PIN-only terminal explicitly clocks in and out without an employee session', async ({
  page,
  terminal,
}) => {
  await pair(page, terminal);
  await expect(
    page.getByAltText('Kurzzeitig gültiger QR-Code für dieses Terminal'),
  ).toHaveCount(0);
  await identify(page, terminal);
  await expect(
    page.getByRole('heading', { name: /Buchung für Synthetic T/ }),
  ).toBeVisible();
  await expect(
    page.getByText('Einstempeln bestätigt', { exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Jetzt einstempeln' }).click();
  await expect(
    page.getByText('Einstempeln bestätigt', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Vorgang beenden' }).click();
  await identify(page, terminal);
  await page.getByRole('button', { name: 'Jetzt ausstempeln' }).click();
  await expect(
    page.getByText('Ausstempeln bestätigt', { exact: true }),
  ).toBeVisible();
  const hasEmployeeSession = await page.evaluate(() => {
    const storage = (
      globalThis as unknown as {
        localStorage: { getItem(key: string): string | null };
      }
    ).localStorage;
    return Boolean(
      storage.getItem('openclockwork.accessToken') ||
      storage.getItem('openclockwork.refreshToken'),
    );
  });
  expect(hasEmployeeSession).toBe(false);
  await expect(page.getByLabel('Terminal-PIN', { exact: true })).toHaveCount(0);
});

test.describe('Terminal PIN with the activity picker enabled', () => {
  test.use({ catalogMode: 'single' });

  test('shows the clock-in action on a portrait screen and distinguishes a preset from a booking', async ({
    page,
    terminal,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const project = required(terminal.projects[0], 'synthetic project');
    const [activity] = project.activities;
    await pair(page, terminal);
    await identify(page, terminal);
    await projectButton(page, project).click();
    await page.getByRole('button', { name: /^Synthetic picking/ }).click();
    const clockIn = page.getByRole('button', { name: 'Jetzt einstempeln' });
    const preset = page.getByRole('button', {
      name: 'Tätigkeitswahl übernehmen',
    });
    await expect(clockIn).toBeInViewport({ ratio: 1 });
    await expect(clockIn).toContainText(activity.name);
    await expect(preset).toContainText('Nur vormerken – ohne Einstempeln');
    await preset.click();
    await expect(page.getByText(/Nicht eingestempelt/)).toBeVisible();
    expect(await terminal.listEntries()).toEqual([]);
    await page.getByRole('button', { name: 'Vorgang beenden' }).click();
    await identify(page, terminal);
    await projectButton(page, project).click();
    await expect(clockIn).toContainText(activity.name);
    await book(page, clockIn, 'clock-in');
    expect(await terminal.listEntries()).toEqual([
      expect.objectContaining({ activityId: activity.id, clockOut: null }),
    ]);
    await page.getByRole('button', { name: 'Vorgang beenden' }).click();
    await identify(page, terminal);
    await book(
      page,
      page.getByRole('button', { name: 'Jetzt ausstempeln' }),
      'clock-out',
    );
  });

  test('switches activity within one attendance and still clocks out with one tap', async ({
    page,
    terminal,
  }) => {
    const project = required(terminal.projects[0], 'synthetic project');
    const [firstActivity, secondActivity] = project.activities;
    const picking = page.getByRole('button', { name: /^Synthetic picking/ });
    const sorting = page.getByRole('button', { name: /^Synthetic sorting/ });
    const clockIn = page.getByRole('button', { name: 'Jetzt einstempeln' });
    const clockOut = page.getByRole('button', { name: 'Jetzt ausstempeln' });
    const finish = page.getByRole('button', { name: 'Vorgang beenden' });

    await pair(page, terminal);
    await identify(page, terminal);
    await expect(projectButton(page, project)).toBeVisible();
    await expect(picking).toHaveCount(0);
    await projectButton(page, project).click();
    await picking.click();
    await expect(picking).toHaveAttribute('aria-pressed', 'true');
    const arrival = await book(page, clockIn, 'clock-in');
    const opened = await terminal.listEntries();
    expect(opened).toEqual([
      expect.objectContaining({
        clockIn: arrival,
        clockOut: null,
        activityId: firstActivity.id,
        projectId: project.id,
        terminalId: terminal.terminalId,
      }),
    ]);

    await finish.click();
    await identify(page, terminal);
    await projectButton(page, project).click();
    await expect(picking).toHaveAttribute('aria-pressed', 'true');
    await sorting.click();
    await page.getByRole('button', { name: 'Tätigkeit wechseln' }).click();
    await expect(
      page.getByText('Tätigkeit gewechselt', { exact: true }),
    ).toBeVisible();

    const switched = await terminal.listEntries();
    expect(switched).toHaveLength(2);
    const first = required(
      switched.find((entry) => entry.activityId === firstActivity.id),
      'original activity segment',
    );
    const second = required(
      switched.find((entry) => entry.activityId === secondActivity.id),
      'new activity segment',
    );
    expect(first).toMatchObject({
      id: opened[0].id,
      clockIn: arrival,
      clockOut: expect.any(String),
      captureGroupId: expect.any(String),
      clockOutTerminalId: null,
    });
    expect(second).toMatchObject({
      clockIn: first.clockOut,
      clockOut: null,
      captureGroupId: first.captureGroupId,
      projectId: project.id,
    });
    expect(Date.parse(second.clockIn)).toBeGreaterThan(Date.parse(arrival));

    await finish.click();
    await identify(page, terminal);
    // No interaction with the optional picker is needed before or after clock-out.
    const departure = await book(page, clockOut, 'clock-out');
    await expect(
      page.getByRole('button', { name: 'Tätigkeit wechseln' }),
    ).toHaveCount(0);
    expect(Date.parse(departure)).toBeGreaterThan(Date.parse(second.clockIn));
    const closed = await terminal.listEntries();
    expect(closed).toHaveLength(2);
    expect(closed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: first.id,
          activityId: firstActivity.id,
          clockIn: arrival,
          clockOut: first.clockOut,
          captureGroupId: first.captureGroupId,
          clockOutTerminalId: null,
        }),
        expect.objectContaining({
          id: second.id,
          activityId: secondActivity.id,
          projectId: project.id,
          clockIn: first.clockOut,
          clockOut: departure,
          captureGroupId: first.captureGroupId,
          clockOutTerminalId: terminal.terminalId,
        }),
      ]),
    );
  });

  test('PIN-only employee records output on the previous segment and can skip after one-tap clock-out', async ({
    page,
    terminal,
    request,
    baseURL,
  }) => {
    assertLocalTestTarget(baseURL);
    const login = await request.post('/api/auth/login', {
      data: {
        email: process.env.SMOKE_EMAIL ?? 'hannah.roth@openclockwork.test',
        password: process.env.SMOKE_PASSWORD ?? 'openclockwork',
      },
    });
    expect(login.ok()).toBe(true);
    const headers = {
      Authorization: `Bearer ${(await login.json()).accessToken}`,
    };
    const settings = '/api/projects/quantity-settings';
    const original = await request.get(settings, { headers });
    expect(original.ok()).toBe(true);
    const { enabled } = await original.json();
    const project = required(terminal.projects[0], 'synthetic project');
    const [picking, sorting] = project.activities;
    const finish = page.getByRole('button', { name: 'Vorgang beenden' });
    try {
      const noLogin = await request.delete(
        `/api/employees/${terminal.employeeId}/login`,
        { headers },
      );
      expect(noLogin.ok()).toBe(true);
      expect(
        (
          await request.put(settings, { headers, data: { enabled: true } })
        ).ok(),
      ).toBe(true);
      for (const [item, quantityUnit] of [
        [picking, 'Kisten'],
        [sorting, 'Wagen'],
      ] as const) {
        const configured = await request.put(
          `/api/projects/${project.id}/activities/${item.id}`,
          {
            headers,
            data: { name: item.name, quantityUnit },
          },
        );
        expect(configured.ok()).toBe(true);
      }
      await pair(page, terminal);
      await identify(page, terminal);
      await projectButton(page, project).click();
      await page.getByRole('button', { name: /^Synthetic picking/ }).click();
      const start = await book(
        page,
        page.getByRole('button', { name: 'Jetzt einstempeln' }),
        'clock-in',
      );
      await finish.click();
      await identify(page, terminal);
      await projectButton(page, project).click();
      await page.getByRole('button', { name: /^Synthetic sorting/ }).click();
      await page.getByRole('button', { name: 'Tätigkeit wechseln' }).click();
      const pad = page.getByRole('region', {
        name: 'Menge für die beendete Tätigkeit',
      });
      await expect(pad).toContainText(picking.name);
      await expect(pad).toContainText('Kisten');
      expect(await terminal.listEntries()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            activityId: picking.id,
            clockIn: start,
            clockOut: expect.any(String),
            quantity: null,
          }),
          expect.objectContaining({
            activityId: sorting.id,
            clockOut: null,
            quantity: null,
          }),
        ]),
      );
      for (const digit of ['3', '6'])
        await pad.getByRole('button', { name: digit, exact: true }).click();
      await pad.getByRole('button', { name: 'Menge speichern' }).click();
      await expect(
        page.getByText('Menge gespeichert', { exact: true }),
      ).toBeVisible();
      await finish.click();
      await identify(page, terminal);
      const end = await book(
        page,
        page.getByRole('button', { name: 'Jetzt ausstempeln' }),
        'clock-out',
      );
      await expect(pad).toContainText(sorting.name);
      await expect(pad).toContainText('Wagen');
      const finalEntries = await terminal.listEntries();
      const next = required(
        finalEntries.find((e) => e.activityId === sorting.id),
        'finished last segment',
      );
      expect(next).toMatchObject({
        clockOut: end,
        quantity: null,
        quantityUnit: null,
      });
      expect(
        finalEntries.find((e) => e.activityId === picking.id),
      ).toMatchObject({
        clockIn: start,
        clockOut: next.clockIn,
        quantity: 36,
        quantityUnit: 'Kisten',
      });
      const skipped = page.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/terminals/kiosk/quantity',
      );
      await pad.getByRole('button', { name: 'Überspringen' }).click();
      expect((await skipped).status()).toBe(204);
      await expect(
        page.getByRole('button', { name: 'Mit PIN anmelden' }),
      ).toBeVisible();
      expect(await terminal.listEntries()).toEqual(finalEntries);
      const persisted = await page.evaluate(() =>
        [localStorage, sessionStorage].some((storage) =>
          Object.entries(storage).some(([, v]) =>
            /octq_|octg_|openclockwork[.]accessToken/.test(v),
          ),
        ),
      );
      expect(persisted).toBe(false);
    } finally {
      expect(
        (await request.put(settings, { headers, data: { enabled } })).ok(),
      ).toBe(true);
    }
  });

  test('clocks in and out normally when no activity is selected', async ({
    page,
    terminal,
  }) => {
    await pair(page, terminal);
    await identify(page, terminal);
    await expect(
      projectButton(page, required(terminal.projects[0], 'synthetic project')),
    ).toBeVisible();
    const arrival = await book(
      page,
      page.getByRole('button', { name: 'Jetzt einstempeln' }),
      'clock-in',
    );
    await page.getByRole('button', { name: 'Vorgang beenden' }).click();
    await identify(page, terminal);
    const departure = await book(
      page,
      page.getByRole('button', { name: 'Jetzt ausstempeln' }),
      'clock-out',
    );
    expect(await terminal.listEntries()).toEqual([
      expect.objectContaining({
        clockIn: arrival,
        clockOut: departure,
        source: 'Terminal',
        terminalId: terminal.terminalId,
        clockOutTerminalId: terminal.terminalId,
        projectId: null,
        activityId: null,
        captureGroupId: null,
      }),
    ]);
  });
});

test.describe('Terminal PIN with multiple projects', () => {
  test.use({ catalogMode: 'multiple' });

  test('keeps both matrix assignments, switches projects without a gap and exports each activity', async ({
    baseURL,
    browser,
    page,
    terminal,
  }) => {
    const [first, second] = terminal.projects;
    const [firstActivity] = first.activities;
    const [secondActivity] = second.activities;
    const admin = await browser.newPage({ baseURL, locale: 'de-DE' });
    try {
      await signInAsHr(admin);
      await admin.goto('/admin/projects');
      const assignment = (project: SyntheticProject) =>
        admin.getByRole('checkbox', {
          name: `${terminal.employeeName} – ${project.code}`,
          exact: true,
        });
      for (const project of terminal.projects) {
        const checkbox = assignment(project);
        await expect(checkbox).not.toBeChecked();
        const [response] = await Promise.all([
          admin.waitForResponse(
            (response) =>
              response.request().method() === 'PUT' &&
              new URL(response.url()).pathname ===
                `/api/projects/${project.id}/assignments/${terminal.employeeId}`,
          ),
          checkbox.click(),
        ]);
        expect(response.status()).toBe(204);
      }
      await admin.reload();
      for (const project of terminal.projects)
        await expect(assignment(project)).toBeChecked();

      const picking = page.getByRole('button', { name: /^Synthetic picking/ });
      const sorting = page.getByRole('button', { name: /^Synthetic sorting/ });
      const finish = page.getByRole('button', { name: 'Vorgang beenden' });

      await pair(page, terminal);
      await identify(page, terminal);
      await expect(projectButton(page, first)).toBeVisible();
      await expect(projectButton(page, second)).toBeVisible();
      await expect(picking).toHaveCount(0);
      await expect(sorting).toHaveCount(0);
      await projectButton(page, first).click();
      await expect(sorting).toHaveCount(0);
      await picking.click();
      expect(await terminal.listEntries()).toEqual([]);
      const arrival = await book(
        page,
        page.getByRole('button', { name: 'Jetzt einstempeln' }),
        'clock-in',
      );
      expect(await terminal.listEntries()).toEqual([
        expect.objectContaining({
          activityId: firstActivity.id,
          projectId: first.id,
          clockIn: arrival,
          clockOut: null,
        }),
      ]);

      await finish.click();
      await identify(page, terminal);
      await expect(projectButton(page, first)).toBeVisible();
      await projectButton(page, second).click();
      await expect(picking).toHaveCount(0);
      await sorting.click();
      await page.getByRole('button', { name: 'Tätigkeit wechseln' }).click();
      await expect(
        page.getByText('Tätigkeit gewechselt', { exact: true }),
      ).toBeVisible();

      await finish.click();
      await identify(page, terminal);
      const departure = await book(
        page,
        page.getByRole('button', { name: 'Jetzt ausstempeln' }),
        'clock-out',
      );
      const segments = await terminal.listEntries();
      expect(segments).toHaveLength(2);
      const firstSegment = required(
        segments.find((segment) => segment.activityId === firstActivity.id),
        'first project segment',
      );
      expect(firstSegment).toMatchObject({
        projectId: first.id,
        captureGroupId: expect.any(String),
        clockIn: arrival,
        clockOut: expect.any(String),
      });
      expect(segments).toContainEqual(
        expect.objectContaining({
          projectId: second.id,
          activityId: secondActivity.id,
          captureGroupId: firstSegment.captureGroupId,
          clockIn: firstSegment.clockOut,
          clockOut: departure,
        }),
      );

      for (const project of terminal.projects) {
        const [activity] = project.activities;
        await projectCard(admin, project)
          .getByRole('button', { name: 'Auswertung', exact: true })
          .click();
        const report = admin.getByRole('dialog', {
          name: `Auswertung ${project.code} · ${project.name}`,
          exact: true,
        });
        await expect(
          report.getByRole('columnheader', { name: 'Tätigkeit' }),
        ).toBeVisible();
        await expect(
          report.getByRole('cell', { name: activity.name, exact: true }),
        ).toBeVisible();
        await expect(report.getByRole('row')).toHaveCount(3);

        const [download] = await Promise.all([
          admin.waitForEvent('download'),
          report.getByRole('button', { name: 'CSV herunterladen' }).click(),
        ]);
        expect(download.suggestedFilename()).toBe(
          `${project.code.toLowerCase()}-report.csv`,
        );
        const lines = (await readFile(await download.path(), 'utf8')).split(
          '\r\n',
        );
        expect(lines).toHaveLength(3);
        expect(lines[0]).toMatch(/;Tätigkeit$/);
        expect(lines[1].split(';').at(-1)).toBe(activity.name);
        expect(lines[2]).toMatch(/^Gesamt;/);
        await report
          .getByRole('button', { name: 'Schließen', exact: true })
          .click();
      }
    } finally {
      await admin.close();
    }
  });
});

test.describe('Terminal PIN with service orders on an assigned project', () => {
  test.use({ catalogMode: 'with-service-orders' });

  test('shows both assigned projects before activities and explains which one is blocked', async ({
    page,
    terminal,
  }) => {
    const [blocked, available] = terminal.projects;
    const [eligibleActivity] = available.activities;
    const blockedProject = projectButton(page, blocked);
    const availableProject = projectButton(page, available);
    const activity = page.getByRole('button', { name: /^Synthetic sorting/ });

    await pair(page, terminal);
    await identify(page, terminal);
    await expect(blockedProject).toBeVisible();
    await expect(blockedProject).toBeDisabled();
    await expect(blockedProject).toHaveAccessibleDescription(
      'Service-Aufträge vorhanden',
    );
    await expect(availableProject).toBeVisible();
    await expect(availableProject).toBeEnabled();
    await expect(activity).toHaveCount(0);

    await availableProject.click();
    await activity.click();
    const arrival = await book(
      page,
      page.getByRole('button', { name: 'Jetzt einstempeln' }),
      'clock-in',
    );
    await page.getByRole('button', { name: 'Vorgang beenden' }).click();
    await identify(page, terminal);
    const departure = await book(
      page,
      page.getByRole('button', { name: 'Jetzt ausstempeln' }),
      'clock-out',
    );
    expect(await terminal.listEntries()).toEqual([
      expect.objectContaining({
        projectId: available.id,
        activityId: eligibleActivity.id,
        clockIn: arrival,
        clockOut: departure,
      }),
    ]);
  });

  test('HR sees the mutual exclusion of service orders and activity catalogs in Projects', async ({
    page,
    terminal,
  }) => {
    const [orderProject, activityProject] = terminal.projects;
    await signInAsHr(page);
    await page.goto('/admin/projects');

    const expectActivityCreationBlocked = async () => {
      const catalog = await openActivityCatalog(page, orderProject);
      await expect(
        catalog.getByText(
          'Neue Tätigkeiten sind erst möglich, wenn alle Service-Aufträge gelöscht sind.',
          { exact: true },
        ),
      ).toBeVisible();
      await expect(
        catalog.getByLabel('Name der Tätigkeit', { exact: true }),
      ).toBeDisabled();
      await expect(
        catalog.getByRole('button', {
          name: 'Tätigkeit hinzufügen',
          exact: true,
        }),
      ).toBeDisabled();
      await catalog
        .getByRole('button', { name: 'Schließen', exact: true })
        .click();
    };

    await expectActivityCreationBlocked();
    const orderCard = projectCard(page, orderProject);
    for (const orderNo of ['ORDER-A', 'ORDER-B']) {
      const row = orderCard
        .getByRole('listitem')
        .filter({ hasText: `Synthetic service order ${orderNo}` });
      await row
        .getByRole('button', { name: 'Deaktivieren', exact: true })
        .click();
      await expect(
        row.getByRole('button', { name: 'Aktivieren', exact: true }),
      ).toBeVisible();
    }
    await expectActivityCreationBlocked();

    const activityCard = projectCard(page, activityProject);
    await expect(
      activityCard.getByText(
        'Neue Service-Aufträge sind erst möglich, wenn alle Tätigkeiten gelöscht sind.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      activityCard.getByLabel('Auftragsnr.', { exact: true }),
    ).toBeDisabled();
    await expect(
      activityCard.getByRole('button', { name: 'Hinzufügen', exact: true }),
    ).toBeDisabled();
  });
});

test('Terminal PIN: incorrect PIN preserves pairing and cancellation does not clock in', async ({
  page,
  terminal,
}) => {
  await pair(page, terminal);
  await identify(
    page,
    terminal,
    terminal.pin === '00000000' ? '11111111' : '00000000',
  );
  await expect(page.getByText(/Anmeldung nicht möglich/)).toBeVisible();
  const paired = await page.evaluate(() => {
    const storage = (
      globalThis as unknown as {
        localStorage: { getItem(key: string): string | null };
      }
    ).localStorage;
    return Boolean(storage.getItem('openclockwork.terminalDeviceToken'));
  });
  expect(paired).toBe(true);
  await identify(page, terminal);
  await expect(
    page.getByRole('button', { name: 'Jetzt einstempeln' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Vorgang beenden' }).click();
  await expect(page.getByRole('heading', { name: /Buchung für/ })).toHaveCount(
    0,
  );
  await identify(page, terminal);
  await expect(
    page.getByRole('button', { name: 'Jetzt einstempeln' }),
  ).toBeVisible();
});

test('Terminal PIN: HR can inspect PIN status and the real audit log without redisplaying a PIN', async ({
  page,
  terminal,
}) => {
  await signInAsHr(page);
  await page.goto('/admin/employees');
  await page
    .getByRole('searchbox', { name: 'Name, Personalnummer oder E-Mail' })
    .fill(terminal.personalNo);
  await page
    .getByRole('table')
    .getByRole('link', { name: /Synthetic/ })
    .click();
  const account = page.getByRole('region', { name: 'Konto & Zugang' });
  const managePin = account.getByRole('button', {
    name: 'Terminal-PIN verwalten',
  });
  await managePin.click();
  const dialog = page.getByRole('dialog', { name: 'Terminal-PIN verwalten' });
  await expect(dialog.getByText('PIN aktiv', { exact: true })).toBeVisible();
  await expect(dialog.locator('output')).toHaveCount(0);

  page.once('dialog', (confirmation) => void confirmation.accept());
  await dialog.getByRole('button', { name: 'Neuen PIN erzeugen' }).click();
  const oneTimePin = dialog.locator('output');
  await expect(oneTimePin).toBeVisible();
  expect(/^\d{8}$/.test((await oneTimePin.textContent()) ?? '')).toBe(true);
  await dialog.getByRole('button', { name: 'Schließen', exact: true }).click();
  await managePin.click();
  await expect(dialog.getByText('PIN aktiv', { exact: true })).toBeVisible();
  await expect(dialog.locator('output')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Schließen', exact: true }).click();

  await page.goto('/admin/settings/terminals');
  await page.getByRole('button', { name: 'Protokoll laden' }).click();
  const waitForPinAudit = () =>
    page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === '/api/terminals/audit-events' &&
        url.searchParams.get('method') === 'PIN' &&
        response.ok()
      );
    });
  await Promise.all([
    waitForPinAudit(),
    page.getByLabel('Methode', { exact: true }).selectOption('PIN'),
  ]);
  const auditedResets = page
    .getByRole('row')
    .filter({ hasText: terminal.employeeId })
    .filter({ has: page.locator('[title="PinReset"]') });
  const next = page.getByRole('button', { name: 'Nächste Seite', exact: true });
  const reload = page.getByRole('button', { name: 'Protokoll laden' });
  // Parallel booking scenarios can add more events than fit on the first page.
  let resetCount = 0;
  for (let scanned = 0; scanned < 8; scanned += 1) {
    await expect(reload).toBeEnabled();
    resetCount += await auditedResets.count();
    if (resetCount >= 2 || !(await next.isEnabled())) break;
    await Promise.all([waitForPinAudit(), next.click()]);
  }
  // The fixture creates the original PIN, and the profile generates its replacement.
  expect(resetCount).toBe(2);
  await expect(page.locator('output')).toHaveCount(0);
});
