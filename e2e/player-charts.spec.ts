import { expect, test, type Locator, type Page } from '@playwright/test';
import type { PlayerDailyStats, PlayerDay } from '@autoscore/schema';
import { createMatchByApi, createPlayerByApi, loginByApi, winMatchByApi } from './helpers/api';
import { boxOf, expectNoHorizontalScroll, expectNoOverlap, type Box } from './helpers/layout';
import { uniqueName, useToken } from './helpers/session';

const VIEWPORTS = [
  { width: 390, height: 844, columns: 1 },
  { width: 768, height: 1024, columns: 2 },
  { width: 1180, height: 820, columns: 2 },
  { width: 1440, height: 810, columns: 2 },
] as const;

const FORM = 'Forma';
const AVERAGE = 'Średnia dnia';
const TRIPLES = 'T20 / T19 / T18';
const DOUBLES = '% doubli';

let token: string;
let playerId: string;

// Pierwszy gracz wygrywa trzy mecze po 6 rzutek, kimkolwiek zaczyna, więc jego dzień ma stałe wartości:
// średnia 150,50, T20 12, T19 0, T18 0 i double 3/3.
test.beforeAll(async ({ request }) => {
  token = await loginByApi(request);
  const first = await createPlayerByApi(request, token, uniqueName('Forma A'));
  const second = await createPlayerByApi(request, token, uniqueName('Forma B'));
  playerId = first.id;
  for (let game = 0; game < 3; game += 1) {
    const match = await createMatchByApi(request, token, [first.id, second.id]);
    await winMatchByApi(request, token, match.id, first.id);
  }
});

test.beforeEach(async ({ context }) => {
  await useToken(context, token);
});

function panelOf(page: Page, name: string): Locator {
  return page.getByRole('region', { name, exact: true });
}

function valueLabelsOf(panel: Locator): Locator {
  return panel.locator('[data-value-label]');
}

async function expectLabelsInPlot(panel: Locator): Promise<void> {
  const plot = await boxOf(panel.locator('[data-plot]'));
  const labels = await valueLabelsOf(panel).all();
  expect(labels.length).toBeGreaterThan(0);
  for (const label of labels) {
    const box = await boxOf(label);
    const where = `label ${JSON.stringify(box)} in plot ${JSON.stringify(plot)}`;
    expect(box.x, where).toBeGreaterThanOrEqual(plot.x - 0.5);
    expect(box.y, where).toBeGreaterThanOrEqual(plot.y - 0.5);
    expect(box.x + box.width, where).toBeLessThanOrEqual(plot.x + plot.width + 0.5);
    expect(box.y + box.height, where).toBeLessThanOrEqual(plot.y + plot.height + 0.5);
  }
}

async function expectApart(labels: Locator): Promise<void> {
  const boxes = await Promise.all((await labels.all()).map((label) => boxOf(label)));
  for (const [index, box] of boxes.entries()) {
    for (const other of boxes.slice(index + 1)) {
      expectNoOverlap(box, other);
    }
  }
}

function expectBeside(left: Box, right: Box): void {
  const where = `boxes ${JSON.stringify(left)} and ${JSON.stringify(right)}`;
  expect(Math.abs(left.y - right.y), where).toBeLessThanOrEqual(1);
  expect(right.x, where).toBeGreaterThanOrEqual(left.x + left.width);
}

function expectBelow(upper: Box, lower: Box): void {
  expect(lower.y, `boxes ${JSON.stringify(upper)} and ${JSON.stringify(lower)}`).toBeGreaterThanOrEqual(upper.y + upper.height);
}

function day(
  date: string,
  average: number,
  [t20Hits, t19Hits, t18Hits]: readonly [number, number, number],
  [doublesHit, doubleAttempts]: readonly [number, number],
): PlayerDay {
  const doublesPercent = Math.round((doublesHit / doubleAttempts) * 1000) / 10;
  return { date, games: 2, average, t20Hits, t19Hits, t18Hits, doublesHit, doubleAttempts, doublesPercent };
}

// Sąsiednie wartości są bliskie, więc ich etykiety stoją na prawie tej samej wysokości. To najtrudniejszy układ.
const SEVEN_DAYS: readonly PlayerDay[] = [
  day('2026-12-15', 55.25, [12, 7, 3], [4, 12]),
  day('2026-12-16', 56.4, [9, 6, 2], [5, 14]),
  day('2026-12-17', 55.85, [14, 8, 4], [3, 9]),
  day('2026-12-18', 58.88, [11, 5, 1], [6, 6]),
  day('2026-12-19', 58.45, [16, 9, 5], [8, 8]),
  day('2026-12-20', 60.75, [13, 4, 2], [4, 7]),
  day('2026-12-21', 60.05, [18, 10, 6], [5, 9]),
];

async function serveSevenDays(page: Page): Promise<void> {
  await page.route(/\/players\/[^/]+\/daily/, async (route) => {
    const body: PlayerDailyStats = { playerId, filter: 'all', days: [...SEVEN_DAYS] };
    await route.fulfill({ json: body });
  });
}

for (const { columns, ...viewport } of VIEWPORTS) {
  const size = `${viewport.width}×${viewport.height}`;

  test(`the four charts show today and fit the player card at ${size}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(`/#/stats/${playerId}`);
    await expect(panelOf(page, FORM).getByRole('img', { name: /^Wykres formy: 3 gry/ })).toBeVisible();
    await expect(panelOf(page, AVERAGE).locator('[data-readout]')).toHaveText('dziś · 150,50');
    await expect(panelOf(page, TRIPLES).locator('[data-readout]')).toHaveText('dziś · T20 12 · T19 0 · T18 0');
    await expect(panelOf(page, DOUBLES).locator('[data-readout]')).toHaveText('dziś · 100% · 3/3');
    await expect(panelOf(page, FORM).locator('[data-readout]')).toContainText('dziś');
    for (const name of [FORM, AVERAGE, TRIPLES, DOUBLES]) {
      await expect(panelOf(page, name)).toBeVisible();
    }
    await expectNoHorizontalScroll(page);

    const form = await boxOf(panelOf(page, FORM));
    const average = await boxOf(panelOf(page, AVERAGE));
    const triples = await boxOf(panelOf(page, TRIPLES));
    const doubles = await boxOf(panelOf(page, DOUBLES));
    expectBelow(average, triples);
    if (columns === 2) {
      expectBeside(form, average);
      expectBeside(triples, doubles);
    } else {
      expectBelow(form, average);
      expectBelow(triples, doubles);
    }

    for (const name of [FORM, AVERAGE, DOUBLES]) {
      await expectLabelsInPlot(panelOf(page, name));
    }
    await expect(valueLabelsOf(panelOf(page, TRIPLES))).toHaveCount(0);
  });

  test(`labels of seven days do not overlap at ${size}`, async ({ page }) => {
    await serveSevenDays(page);
    await page.setViewportSize(viewport);
    await page.goto(`/#/stats/${playerId}`);
    await expect(panelOf(page, AVERAGE).locator('[data-readout]')).toHaveText('dziś · 60,05');
    await expectNoHorizontalScroll(page);
    for (const name of [AVERAGE, TRIPLES, DOUBLES]) {
      const axisLabels = panelOf(page, name).locator('[data-axis-label]:visible');
      expect([4, 7]).toContain(await axisLabels.count());
      await expectApart(axisLabels);
    }
    for (const name of [AVERAGE, DOUBLES]) {
      const labels = valueLabelsOf(panelOf(page, name));
      await expect(labels).toHaveCount(7);
      await expectApart(labels);
      await expectLabelsInPlot(panelOf(page, name));
    }
  });
}

async function openInForcedColors(page: Page): Promise<string> {
  await page.setViewportSize({ width: 1440, height: 810 });
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto(`/#/stats/${playerId}`);
  await expect(panelOf(page, FORM).getByRole('img', { name: /^Wykres formy: 3 gry/ })).toBeVisible();
  return page.evaluate(() => getComputedStyle(document.body).color);
}

async function expectMarker(marker: Locator, color: string): Promise<void> {
  const box = await boxOf(marker);
  expect(box.width).toBeGreaterThan(0);
  expect(box.height).toBeGreaterThan(0);
  expect(await marker.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(color);
}

test('form chart line and markers use CanvasText in forced-colours mode', async ({ page }) => {
  const canvasText = await openInForcedColors(page);
  const panel = panelOf(page, FORM);
  const stroke = await panel.locator('path[data-series]').evaluate((path) => getComputedStyle(path).stroke);
  expect(stroke).toBe(canvasText);
  await expectMarker(panel.locator('[data-plot] [data-marker]').last(), canvasText);
});

test('triples chart lines and markers use CanvasText in forced-colours mode', async ({ page }) => {
  await serveSevenDays(page);
  const canvasText = await openInForcedColors(page);
  const panel = panelOf(page, TRIPLES);
  const lines = panel.locator('path[data-series]');
  await expect(lines).toHaveCount(3);
  const strokes = await lines.evaluateAll((paths) => paths.map((path) => getComputedStyle(path).stroke));
  expect(strokes).toEqual([canvasText, canvasText, canvasText]);
  for (const style of ['accent', 'text', 'muted']) {
    const markers = panel.locator(`[data-plot] [data-marker="${style}"]`);
    await expect(markers).toHaveCount(7);
    await expectMarker(markers.last(), canvasText);
  }
});
