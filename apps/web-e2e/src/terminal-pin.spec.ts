import { randomUUID } from 'node:crypto';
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

type TerminalFixture = {
  employeeId: string;
  terminalId: string;
  personalNo: string;
  pin: string;
  pairingCode: string;
  listEntries: () => Promise<TimeEntry[]>;
  catalog?: { projectId: string; first: string; second: string };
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
  activitySelectionEnabled: boolean;
  terminal: TerminalFixture;
}>({
  activitySelectionEnabled: [false, { option: true }],
  terminal: async ({ request, baseURL, activitySelectionEnabled }, use) => {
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
    let employeeId: string | undefined;
    let terminalId: string | undefined;
    let projectId: string | undefined;
    const project = { code: `PIN-${suffix}`, name: `E2E project ${suffix}` };
    try {
      const employee = await request.post('/api/employees', {
        headers,
        data: {
          personalNo,
          firstName: 'Synthetic',
          lastName: 'Terminal',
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
          activitySelectionEnabled,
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
      let catalog: TerminalFixture['catalog'];
      if (activitySelectionEnabled) {
        const createdProject = await request.post('/api/projects', {
          headers,
          data: project,
        });
        expect(createdProject.ok()).toBe(true);
        const projectRecord = (await createdProject.json()) as { id: string };
        projectId = projectRecord.id;
        const assignment = await request.put(
          `/api/projects/${projectId}/assignments/${employeeId}`,
          { headers },
        );
        expect(assignment.status()).toBe(204);
        const addActivity = async (name: string) => {
          const response = await request.post(
            `/api/projects/${projectId}/activities`,
            { headers, data: { name } },
          );
          expect(response.ok()).toBe(true);
          return ((await response.json()) as { id: string }).id;
        };
        catalog = {
          projectId,
          first: await addActivity('Synthetic picking'),
          second: await addActivity('Synthetic sorting'),
        };
      }
      await use({
        employeeId: employeeRecord.id,
        terminalId: terminalRecord.id,
        personalNo,
        pin,
        pairingCode,
        catalog,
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
      if (projectId) {
        // Booked history is deliberately not deleted. This test target is disposable.
        await request.put(`/api/projects/${projectId}`, {
          headers,
          data: { ...project, isActive: false },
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
  test.use({ activitySelectionEnabled: true });

  test('switches activity within one attendance and still clocks out with one tap', async ({
    page,
    terminal,
  }) => {
    const catalog = required(terminal.catalog, 'synthetic activity catalog');
    const picking = page.getByRole('button', { name: /^Synthetic picking/ });
    const sorting = page.getByRole('button', { name: /^Synthetic sorting/ });
    const clockIn = page.getByRole('button', { name: 'Jetzt einstempeln' });
    const clockOut = page.getByRole('button', { name: 'Jetzt ausstempeln' });
    const finish = page.getByRole('button', { name: 'Vorgang beenden' });

    await pair(page, terminal);
    await identify(page, terminal);
    await picking.click();
    await expect(picking).toHaveAttribute('aria-pressed', 'true');
    const arrival = await book(page, clockIn, 'clock-in');
    const opened = await terminal.listEntries();
    expect(opened).toEqual([
      expect.objectContaining({
        clockIn: arrival,
        clockOut: null,
        activityId: catalog.first,
        projectId: catalog.projectId,
        terminalId: terminal.terminalId,
      }),
    ]);

    await finish.click();
    await identify(page, terminal);
    await expect(picking).toHaveAttribute('aria-pressed', 'true');
    await sorting.click();
    await page.getByRole('button', { name: 'Tätigkeit wechseln' }).click();
    await expect(
      page.getByText('Tätigkeit gewechselt', { exact: true }),
    ).toBeVisible();

    const switched = await terminal.listEntries();
    expect(switched).toHaveLength(2);
    const first = required(
      switched.find((entry) => entry.activityId === catalog.first),
      'original activity segment',
    );
    const second = required(
      switched.find((entry) => entry.activityId === catalog.second),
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
      projectId: catalog.projectId,
    });
    expect(Date.parse(second.clockIn)).toBeGreaterThan(Date.parse(arrival));

    await finish.click();
    await identify(page, terminal);
    await expect(sorting).toHaveAttribute('aria-pressed', 'true');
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
          activityId: catalog.first,
          clockIn: arrival,
          clockOut: first.clockOut,
          captureGroupId: first.captureGroupId,
          clockOutTerminalId: null,
        }),
        expect.objectContaining({
          id: second.id,
          activityId: catalog.second,
          projectId: catalog.projectId,
          clockIn: first.clockOut,
          clockOut: departure,
          captureGroupId: first.captureGroupId,
          clockOutTerminalId: terminal.terminalId,
        }),
      ]),
    );
  });

  test('clocks in and out normally when no activity is selected', async ({
    page,
    terminal,
  }) => {
    await pair(page, terminal);
    await identify(page, terminal);
    await expect(
      page.getByRole('button', { name: /^Synthetic picking/ }),
    ).toBeVisible();
    await page
      .getByRole('button', { name: 'Ohne Tätigkeit', exact: true })
      .click();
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
  await page.goto('/');
  await page
    .getByLabel('E-Mail')
    .fill(process.env.SMOKE_EMAIL ?? 'hannah.roth@openclockwork.test');
  await page
    .getByLabel('Passwort')
    .fill(process.env.SMOKE_PASSWORD ?? 'openclockwork');
  await page.getByRole('button', { name: 'Anmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await page.goto('/admin/employees');
  const row = page.getByRole('row').filter({ hasText: terminal.personalNo });
  await row.getByRole('button', { name: 'Terminal-PIN verwalten' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('PIN aktiv', { exact: true })).toBeVisible();
  await expect(dialog.locator('output')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Schließen', exact: true }).click();

  await page.goto('/admin/settings/terminals');
  await page.getByRole('button', { name: 'Protokoll laden' }).click();
  await page.getByLabel('Methode', { exact: true }).selectOption('PIN');
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: terminal.employeeId })
      .filter({
        has: page.locator('[title="PinReset"]'),
      }),
  ).toBeVisible();
  await expect(page.locator('output')).toHaveCount(0);
});
