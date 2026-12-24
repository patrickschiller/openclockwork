import { expect, test } from '@playwright/test';

test.use({ locale: 'de-DE', serviceWorkers: 'block' });

test('project report keeps the unit and pencil on the quantity line', async ({
  page,
}) => {
  const project = {
    id: 'p1',
    code: 'PRJ-004',
    name: 'Interner Support',
    isActive: true,
    planHours: null,
    serviceOrders: [],
    assignedEmployeeCount: 1,
    bookedMinutes: 510,
  };
  const entry = {
    date: '2026-12-15',
    employeeName: 'Demo',
    grossMinutes: 510,
    activity: 'Dokumentation',
    quantity: 2,
    quantityUnit: 'Seiten',
  };
  const responses: Record<string, unknown> = {
    '/api/installation': { mode: 'Team', setupCompleted: true },
    '/api/installation/branding': { hasLogo: false },
    '/api/projects': [project],
    '/api/projects/quantity-settings': { enabled: true },
    '/api/projects/p1/report': {
      rows: [{ ...entry, editableEntryId: 'entry1' }],
      totalGrossMinutes: 510,
      quantityTotals: [entry],
    },
  };
  await page.route('**/api/**', (route) =>
    route.fulfill({
      json: responses[new URL(route.request().url()).pathname] ?? [],
    }),
  );
  await page.addInitScript(() => {
    localStorage.setItem('openclockwork.accessToken', 'synthetic');
    localStorage.setItem(
      'openclockwork.user',
      JSON.stringify({
        id: 'admin',
        firstName: 'Demo',
        lastName: 'Admin',
        email: 'admin@example.test',
        role: 'HRAdmin',
        themePreference: 'Light',
      }),
    );
  });
  await page.goto('/admin/projects#report=PRJ-004');
  const row = page
    .getByRole('dialog')
    .getByRole('row')
    .filter({
      has: page.getByRole('button'),
    });
  await expect(row).toHaveCount(1);
  const position = await row.evaluate(async (element) => {
    await document.fonts.ready;
    // Measure the actual glyph runs, not the equal-height table cells.
    const cells = element.querySelectorAll('td');
    function textBox(cell: Element) {
      const text = document
        .createTreeWalker(cell, NodeFilter.SHOW_TEXT)
        .nextNode();
      if (!text) throw new Error('Missing report text');
      const range = document.createRange();
      range.selectNodeContents(text);
      return range.getBoundingClientRect();
    }
    const quantity = textBox(cells[5]);
    const unit = textBox(cells[6]);
    const pencil = cells[6]
      .querySelector('button svg')!
      .getBoundingClientRect();
    return {
      lineOffset: Math.abs(unit.top - quantity.top),
      iconOffset: Math.abs(
        pencil.y + pencil.height / 2 - (quantity.y + quantity.height / 2),
      ),
    };
  });
  expect(position.lineOffset).toBeLessThanOrEqual(1);
  expect(position.iconOffset).toBeLessThanOrEqual(2);
});
