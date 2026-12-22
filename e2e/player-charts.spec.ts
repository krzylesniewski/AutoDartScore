import { expect, test, type Page } from '@playwright/test';
import { FINISHING_DARTS, createMatchByApi, createPlayerByApi, loginByApi, postThrowsByApi } from './helpers/api';
import { boxOf, expectNoHorizontalScroll } from './helpers/layout';
import { uniqueName, useToken } from './helpers/session';

const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1180, height: 820 },
  { width: 1440, height: 810 },
] as const;

let token: string;
let playerId: string;

// Wygrany leg 1v1 jest ukończony dla obu graczy, więc pierwszy gracz ma dzisiaj trzy gry, kimkolwiek zaczyna.
test.beforeAll(async ({ request }) => {
  token = await loginByApi(request);
  const first = await createPlayerByApi(request, token, uniqueName('Forma A'));
  const second = await createPlayerByApi(request, token, uniqueName('Forma B'));
  playerId = first.id;
  for (let game = 0; game < 3; game += 1) {
    const match = await createMatchByApi(request, token, [first.id, second.id]);
    await postThrowsByApi(request, token, match.id, FINISHING_DARTS);
  }
});

test.beforeEach(async ({ context }) => {
  await useToken(context, token);
});

function formPanel(page: Page) {
  return page.getByRole('region', { name: 'Forma', exact: true });
}

for (const viewport of VIEWPORTS) {
  test(`form chart fits the panel at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(`/#/stats/${playerId}`);
    const panel = formPanel(page);
    await expect(panel.getByRole('img', { name: /^Wykres formy: 3 gry/ })).toBeVisible();
    await expect(panel.locator('[aria-live="polite"]')).toContainText('dziś');
    await expectNoHorizontalScroll(page);
    const plot = await boxOf(panel.locator('[data-plot]'));
    const labels = panel.locator('[data-value-label]');
    expect(await labels.count()).toBeGreaterThan(0);
    for (const label of await labels.all()) {
      const box = await boxOf(label);
      const where = `label ${JSON.stringify(box)} in plot ${JSON.stringify(plot)}`;
      expect(box.x, where).toBeGreaterThanOrEqual(plot.x - 0.5);
      expect(box.y, where).toBeGreaterThanOrEqual(plot.y - 0.5);
      expect(box.x + box.width, where).toBeLessThanOrEqual(plot.x + plot.width + 0.5);
      expect(box.y + box.height, where).toBeLessThanOrEqual(plot.y + plot.height + 0.5);
    }
  });
}

test('form chart line and markers use CanvasText in forced-colours mode', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 810 });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto(`/#/stats/${playerId}`);
  const panel = formPanel(page);
  await expect(panel.getByRole('img', { name: /^Wykres formy: 3 gry/ })).toBeVisible();
  const canvasText = await page.evaluate(() => getComputedStyle(document.body).color);
  const stroke = await panel.locator('path[data-series]').evaluate((path) => getComputedStyle(path).stroke);
  expect(stroke).toBe(canvasText);
  const marker = panel.locator('[data-plot] [data-marker]').last();
  const box = await boxOf(marker);
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  expect(await marker.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(canvasText);
});
