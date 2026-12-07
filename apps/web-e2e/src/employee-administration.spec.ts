/// <reference lib="dom" />
import { expect, test, type Locator, type Page } from '@playwright/test';

const employeePath = '/admin/employees';
const pinStatus = {
  method: 'PIN',
  isConfigured: true,
  enabled: true,
  lockedUntil: null,
  updatedAt: null,
};
const schedule = {
  id: 'synthetic-plan',
  name: 'SonderarbeitszeitregelungMitExtraLangemNamen International Working Time Plan for Synthetic Warehouse Scheduling',
  description: null,
  frameStart: '07:00',
  frameEnd: '23:00',
  isDefault: false,
  workingDays: 31,
  breakRules: [],
  coreTimes: [],
  employeeCount: 1,
  updatedAt: '2026-01-02T00:00:00.000Z',
};
const employee = {
  id: 'synthetic-employee',
  personalNo: 'SYN-001',
  firstName: 'Alexandria-Musterperson-SyntheticLongFirstName',
  lastName: 'BeispielmitarbeitendenfamiliennameWithAnExtraLongSyntheticSurname',
  email:
    'alexandria-musterperson.syntheticemployee@international-synthetic-warehouse.example.test',
  role: 'Employee',
  timeModel: 'Gleitzeit',
  weeklyHours: 40,
  annualLeaveDays: 20,
  startDate: '2020-01-01',
  birthDate: null,
  overtimeOpeningBalanceMinutes: 0,
  holidayCalendar: 'NONE',
  holidayDates: [],
  allowWebTimeBooking: true,
  allowDailyBlockBooking: false,
  managerId: null,
  workScheduleId: schedule.id,
  workScheduleName: schedule.name,
  isActive: true,
};

const labels = {
  de: {
    search: 'Name, Personalnummer oder E-Mail',
    back: 'Zurück zu Mitarbeitern',
    status: 'Kontostatus',
    create: 'Neuer Mitarbeiter',
    email: 'E-Mail',
    firstName: 'Vorname',
    workSchedule: 'Arbeitszeitplan',
    account: 'Konto & Zugang',
    contract: 'Neuen Vertragszeitraum bestätigen',
    password: 'Passwort setzen',
    newPassword: 'Neues Passwort (≥ 8 Zeichen)',
    pin: 'Terminal-PIN verwalten',
    newPin: 'Neuen PIN erzeugen',
    deactivate: 'Deaktivieren',
    cancel: 'Abbrechen',
  },
  en: {
    search: 'Name, employee number, or email',
    back: 'Back to employees',
    status: 'Account status',
    create: 'New employee',
    email: 'Email',
    firstName: 'First name',
    workSchedule: 'Work schedule',
    account: 'Account & access',
    contract: 'Confirm a new contract period',
    password: 'Set password',
    newPassword: 'New password (at least 8 characters)',
    pin: 'Manage terminal PIN',
    newPin: 'Generate a new PIN',
    deactivate: 'Deactivate',
    cancel: 'Cancel',
  },
};

test.use({ serviceWorkers: 'block' });

async function openEmployeeAdministration(
  page: Page,
  language: keyof typeof labels,
  initialPath = employeePath,
) {
  await page.addInitScript((locale) => {
    localStorage.setItem('openclockwork.locale', locale);
    localStorage.setItem(
      'openclockwork.accessToken',
      'synthetic-browser-session',
    );
    localStorage.setItem(
      'openclockwork.user',
      JSON.stringify({
        id: 'synthetic-hr',
        firstName: 'Synthetic',
        lastName: 'Administrator',
        email: 'admin@example.test',
        role: 'HRAdmin',
        themePreference: 'System',
      }),
    );
  }, language);

  let record = { ...employee };
  const recordPath = `/api/employees/${employee.id}`;
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url());
      switch (url.pathname) {
        case '/api/installation':
          return route.fulfill({
            json: {
              mode: 'Team',
              setupCompleted: true,
              timeZone: 'Europe/Berlin',
            },
          });
        case '/api/employees':
          return route.fulfill({
            json:
              record.isActive || url.searchParams.has('includeInactive')
                ? [record]
                : [],
          });
        case recordPath:
          if (route.request().method() === 'DELETE') {
            record = { ...record, isActive: false };
          }
          return route.fulfill({ json: record });
        case `${recordPath}/contract-periods`:
          return route.fulfill({ json: [] });
        case `${recordPath}/terminal-credentials`:
          return route.fulfill({ json: pinStatus });
        case `${recordPath}/terminal-credentials/pin/reset`:
          return route.fulfill({
            json: { pin: '12345678', credential: pinStatus },
          });
        case '/api/work-schedules':
          return route.fulfill({ json: [schedule] });
        default:
          return route.fulfill({ status: 404 });
      }
    },
  );
  await page.goto(initialPath);
}

function trackEmployeeAdministrationRequests(page: Page) {
  const paths: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (/^\/api\/(employees|work-schedules)(?:\/|$)/.test(pathname)) {
      paths.push(pathname);
    }
  });
  return paths;
}

async function tabTo(page: Page, control: Locator) {
  await expect(control).toBeVisible();
  for (let count = 0; count < 60; count += 1) {
    if (
      await control.evaluate((element) => element === document.activeElement)
    ) {
      return;
    }
    await page.keyboard.press('Tab');
  }
  await expect(control).toBeFocused();
}

async function openDialog(page: Page, action: Locator) {
  await tabTo(page, action);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expectNoHorizontalOverflow(dialog);
  return dialog;
}

async function expectNoHorizontalOverflow(scope: Locator) {
  const overflow = await scope.evaluate((root) => {
    const viewport = document.documentElement.clientWidth;
    const overflowing: string[] = [];
    if (document.documentElement.scrollWidth > viewport + 1) {
      overflowing.push('page');
    }
    for (const element of [root, ...Array.from(root.querySelectorAll('*'))]) {
      if (
        !(element instanceof HTMLElement) ||
        !element.getClientRects().length
      ) {
        continue;
      }
      const bounds = element.getBoundingClientRect();
      const scrollContainer = ['auto', 'scroll'].includes(
        getComputedStyle(element).overflowX,
      );
      if (
        bounds.left < -1 ||
        bounds.right > viewport + 1 ||
        (scrollContainer && element.scrollWidth > element.clientWidth + 1)
      ) {
        overflowing.push(element.id || element.tagName);
      }
    }
    return overflowing;
  });
  expect(overflow).toEqual([]);
}

for (const language of ['de', 'en'] as const) {
  for (const [width, cellDisplay] of [
    [320, 'block'],
    [1280, 'table-cell'],
  ] as const) {
    test(`employee administration reflows and supports keyboard navigation in ${language} at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await openEmployeeAdministration(page, language);
      const copy = labels[language];
      const main = page.getByRole('main');
      const search = main.getByRole('searchbox', { name: copy.search });
      const status = main.getByRole('combobox', { name: copy.status });
      const name = `${employee.lastName}, ${employee.firstName}`;
      const result = main.getByRole('link', { name, exact: true });

      await tabTo(page, search);
      await page.keyboard.insertText(employee.email);
      await tabTo(page, status);
      for (const key of ['a', 'l', 'l']) await page.keyboard.press(key);
      await expect(status).toHaveValue('all');
      await expect(main.getByRole('cell').first()).toHaveCSS(
        'display',
        cellDisplay,
      );
      await expectNoHorizontalOverflow(main);
      await tabTo(page, result);
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(`${employeePath}/${employee.id}`);
      await expect(
        main.getByRole('heading', {
          level: 1,
          name: new RegExp(employee.lastName),
        }),
      ).toBeVisible();
      const workSchedule = main.getByLabel(copy.workSchedule, { exact: true });
      await expect(workSchedule).toHaveValue(schedule.id);
      await expect(
        workSchedule.getByRole('option', { name: schedule.name }),
      ).toBeAttached();
      await expect(
        main
          .getByText(schedule.name, { exact: true })
          .filter({ visible: true }),
      ).toBeVisible();
      await tabTo(page, workSchedule);
      await expect(main.getByRole('textbox', { name: copy.email })).toHaveValue(
        employee.email,
      );
      await expectNoHorizontalOverflow(main);

      const contract = main
        .locator('summary')
        .filter({ hasText: copy.contract });
      await tabTo(page, contract);
      await page.keyboard.press('Enter');
      await expect(contract.locator('..')).toHaveAttribute('open', '');
      await expectNoHorizontalOverflow(main);

      const account = main.getByRole('region', { name: copy.account });
      const action = (name: string) =>
        account.getByRole('button', { name, exact: true });
      const password = await openDialog(page, action(copy.password));
      await tabTo(page, password.getByLabel(copy.newPassword));
      await page.keyboard.press('Escape');
      await expect(password).toBeHidden();

      const pin = await openDialog(page, action(copy.pin));
      const generate = pin.getByRole('button', { name: copy.newPin });
      await expect(generate).toBeEnabled();
      await tabTo(page, generate);
      page.once('dialog', (confirmation) => void confirmation.accept());
      await page.keyboard.press('Enter');
      await expect(pin.locator('output')).toHaveText('12345678');
      await expectNoHorizontalOverflow(pin);
      await page.keyboard.press('Escape');
      await expect(pin).toBeHidden();

      const deactivate = await openDialog(page, action(copy.deactivate));
      await expect(deactivate).toHaveAccessibleDescription(
        new RegExp(employee.lastName),
      );
      await tabTo(page, deactivate.getByRole('button', { name: copy.cancel }));
      await page.keyboard.press('Enter');
      await expect(deactivate).toBeHidden();

      await page.goBack();
      await expect(search).toHaveValue(employee.email);
      await expect(status).toHaveValue('all');
      await expect(result).toBeFocused();
      await page.keyboard.press('Enter');
      const back = main.getByRole('link', { name: copy.back });
      await tabTo(page, back);
      await page.keyboard.press('Enter');
      await expect(search).toHaveValue(employee.email);
      await expect(status).toHaveValue('all');
      await expect(result).toBeFocused();

      await tabTo(page, main.getByRole('link', { name: copy.create }));
      await page.keyboard.press('Enter');
      await expect(
        main.getByRole('heading', { name: copy.create }),
      ).toBeVisible();
      await tabTo(page, main.getByLabel(copy.firstName, { exact: true }));
      await expectNoHorizontalOverflow(main);
    });
  }
}

test('focuses search when an employee leaves the current status filter', async ({
  page,
}) => {
  await openEmployeeAdministration(page, 'en');
  const main = page.getByRole('main');
  const search = main.getByRole('searchbox', { name: labels.en.search });
  await search.fill(employee.personalNo);
  const profile = main.getByRole('link', {
    name: `${employee.lastName}, ${employee.firstName}`,
  });
  await profile.click();
  await main.getByRole('button', { name: labels.en.deactivate }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: labels.en.deactivate }).click();
  await expect(dialog).toBeHidden();
  await page.goBack();
  await expect(search).toHaveValue(employee.personalNo);
  await expect(search).toBeFocused();
  await expect(profile).toHaveCount(0);
});

test.describe('employee administration on touch screens', () => {
  test.use({ hasTouch: true });

  test('shows the desktop handoff on all HR links and hides only the employee entry on a portrait phone', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 320, height: 844 });
    const requests = trackEmployeeAdministrationRequests(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            localStorage.setItem('test.copiedEmployeeLink', text);
          },
        },
      });
    });

    await openEmployeeAdministration(page, 'de');
    const hint = page.getByRole('heading', { name: 'Am Desktop öffnen' });
    await expect(hint).toBeVisible();
    await expect(page).toHaveURL(employeePath);
    await expectNoHorizontalOverflow(page.getByRole('main'));

    const createPath = `${employeePath}/new`;
    await page.goto(createPath);
    await expect(hint).toBeVisible();
    await expect(page).toHaveURL(createPath);

    const profilePath = `${employeePath}/${employee.id}`;
    const requestedUrl = `${profilePath}?from=synthetic-test#account`;
    await page.goto(requestedUrl);
    await expect(hint).toBeVisible();
    await expect(page).toHaveURL(requestedUrl);
    await page.getByRole('button', { name: 'Link kopieren' }).click();
    await expect(page.getByRole('status')).toHaveText('Link kopiert.');
    const copied = await page.evaluate(() =>
      localStorage.getItem('test.copiedEmployeeLink'),
    );
    expect(copied).toBe(new URL(profilePath, baseURL).href);

    const mobileNav = page.getByRole('navigation', {
      name: 'Mobile Navigation',
    });
    await expect(mobileNav.getByRole('link', { name: 'Buchen' })).toBeVisible();
    await mobileNav
      .getByRole('button', { name: 'Weitere Bereiche öffnen' })
      .click();
    const menu = page.getByRole('menu');
    await expect(
      menu.getByRole('menuitem', { name: 'Mitarbeiter', exact: true }),
    ).toHaveCount(0);
    await expect(
      menu.getByRole('menuitem', { name: 'Arbeitszeitpläne' }),
    ).toBeVisible();
    await expect(
      menu.getByRole('menuitem', { name: 'Genehmigungen' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    expect(requests).toEqual([]);
    await page.getByRole('link', { name: 'Zum Dashboard' }).click();
    await expect(page).toHaveURL('/');
  });

  test('keeps the employee entry hidden and offers manual link copying on a landscape phone', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    const requests = trackEmployeeAdministrationRequests(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async () => {
            throw new DOMException('Denied', 'NotAllowedError');
          },
        },
      });
    });

    const createPath = `${employeePath}/new`;
    await openEmployeeAdministration(page, 'en', createPath);
    await expect(
      page.getByRole('heading', { name: 'Open on desktop' }),
    ).toBeVisible();
    const mainNav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(
      mainNav.getByRole('link', { name: 'Employees', exact: true }),
    ).toHaveCount(0);
    await expect(
      mainNav.getByRole('link', { name: 'Work schedules' }),
    ).toBeVisible();
    await expect(mainNav.getByRole('link', { name: 'Booking' })).toBeVisible();

    const copyLink = page.getByRole('button', { name: 'Copy link' });
    await tabTo(page, copyLink);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('status')).toHaveText(
      'Select the link and copy it manually.',
    );
    const editableLink = page.getByRole('textbox', {
      name: 'Employee administration link',
    });
    await expect(editableLink).toHaveValue(new URL(createPath, baseURL).href);
    await expect(editableLink).toHaveAttribute('readonly', '');
    await expectNoHorizontalOverflow(page.getByRole('main'));
    expect(requests).toEqual([]);
  });

  test('opens employee administration on a wide tablet and responds to a compact touch viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await openEmployeeAdministration(page, 'en');
    const mainNav = page.getByRole('navigation', { name: 'Main navigation' });
    const employeeNav = mainNav.getByRole('link', {
      name: 'Employees',
      exact: true,
    });
    const search = page.getByRole('searchbox', { name: labels.en.search });
    await expect(employeeNav).toBeVisible();
    await expect(search).toBeVisible();
    await page
      .getByRole('link', {
        name: `${employee.lastName}, ${employee.firstName}`,
      })
      .click();
    await expect(
      page.getByRole('heading', {
        name: `${employee.firstName} ${employee.lastName}`,
      }),
    ).toBeVisible();

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(
      page.getByRole('heading', { name: 'Open on desktop' }),
    ).toBeVisible();
    await expect(employeeNav).toHaveCount(0);
    await expect(page).toHaveURL(`${employeePath}/${employee.id}`);

    await page.setViewportSize({ width: 1100, height: 800 });
    await expect(employeeNav).toBeVisible();
    await expect(
      page.getByRole('heading', {
        name: `${employee.firstName} ${employee.lastName}`,
      }),
    ).toBeVisible();
  });
});
