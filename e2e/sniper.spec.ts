import { expect, test, type Locator, type Page } from '@playwright/test';
import type { SniperTarget } from '@autoscore/schema';
import { abandonMatchByApi, createPlayerByApi, createSniperByApi, getMatchByApi, loginByApi, sniperDartByApi } from './helpers/api';
import { boxOf, expectInViewport, expectNoHorizontalScroll, expectNoVerticalScroll } from './helpers/layout';
import { uniqueName, useToken } from './helpers/session';

const D20: SniperTarget = { segment: 20, multiplier: 2 };
const D6: SniperTarget = { segment: 6, multiplier: 2 };
const D11: SniperTarget = { segment: 11, multiplier: 2 };
const T19: SniperTarget = { segment: 19, multiplier: 3 };
const OUTER_BULL: SniperTarget = { segment: 25, multiplier: 1 };
const BULL: SniperTarget = { segment: 25, multiplier: 2 };

const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
] as const;

// Od lg (1024 px) ekran gry ma dwie kolumny i nie przewija się w pionie.
const LG = 1024;
const MIN_TOUCH = 44;

function fieldCard(page: Page): Locator {
  return page.getByRole('region', { name: /^Pole \d z \d$/ });
}

function dartCounter(page: Page, text: string): Locator {
  return page.getByRole('heading', { name: text });
}

// Komendy w trakcie są ignorowane, więc każdy krok czeka na widoczny wynik poprzedniego.
async function expectThrower(page: Page, field: string, name: string): Promise<void> {
  await expect(fieldCard(page)).toHaveAccessibleName(field);
  await expect(fieldCard(page)).toContainText(`${name} rzuca`);
}

function resultRow(page: Page, name: string): Locator {
  return page.getByRole('table', { name: 'Wyniki gry' }).getByRole('row').filter({ hasText: name });
}

test('plays a Snajper game with misses, hits, a skip, Cofnij and Jeszcze raz', async ({ page, context, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const token = await loginByApi(request);
  await useToken(context, token);
  const [a, b] = await Promise.all([
    createPlayerByApi(request, token, uniqueName('A')),
    createPlayerByApi(request, token, uniqueName('B')),
  ]);
  const game = await createSniperByApi(request, token, [a.id, b.id], [D20, BULL]);
  let rematchId: string | null = null;

  try {
    await page.goto(`/#/matches/${game.id}`);
    await expect(page.getByRole('button', { name: 'Trafione D20' })).toBeEnabled();
    await expectThrower(page, 'Pole 1 z 2', a.name);

    // A: dwa pudła spacją i trafienie Enterem, czyli D20 w 3.
    await page.keyboard.press('Space');
    await expect(dartCounter(page, 'Rzutki w polu D20 · 1 pudło')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(dartCounter(page, 'Rzutki w polu D20 · 2 pudła')).toBeVisible();
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 1 z 2', b.name);

    // B pudłuje przyciskiem, potem dwa razy Cofnij przez granicę graczy wraca do A z dwoma pudłami.
    await page.getByRole('button', { name: 'Pudło' }).click();
    await expect(dartCounter(page, 'Rzutki w polu D20 · 1 pudło')).toBeVisible();
    const undo = page.getByRole('button', { name: 'Cofnij' });
    await undo.click();
    await expect(dartCounter(page, 'Rzutki w polu D20 · 0 pudeł')).toBeVisible();
    await expectThrower(page, 'Pole 1 z 2', b.name);
    await undo.click();
    await expectThrower(page, 'Pole 1 z 2', a.name);
    await expect(dartCounter(page, 'Rzutki w polu D20 · 2 pudła')).toBeVisible();

    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 1 z 2', b.name);

    // B: pudło i trafienie, czyli D20 w 2. Gra przechodzi na Bull.
    await page.keyboard.press('Space');
    await expect(dartCounter(page, 'Rzutki w polu D20 · 1 pudło')).toBeVisible();
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 2 z 2', a.name);

    // A: cztery pudła i pominięcie pola przez okno potwierdzenia.
    for (const [count, word] of [
      [1, 'pudło'],
      [2, 'pudła'],
      [3, 'pudła'],
      [4, 'pudła'],
    ] as const) {
      await page.keyboard.press('Space');
      await expect(dartCounter(page, `Rzutki w polu Bull · ${count} ${word}`)).toBeVisible();
    }
    await page.getByRole('button', { name: 'Pomiń pole (✗)' }).click();
    const dialog = page.getByRole('dialog', { name: 'Pominąć pole Bull?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Pomiń pole', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expectThrower(page, 'Pole 2 z 2', b.name);

    // B trafia Bull pierwszą rzutką i kończy grę.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: `${b.name} wygrywa` })).toBeVisible();
    const winnerRow = resultRow(page, b.name);
    await expect(winnerRow.getByRole('cell')).toHaveText(['1.', '2 (najmniej rzutek w polu)', '1 (najmniej rzutek w polu)', '3']);
    await expect(resultRow(page, a.name).getByRole('cell')).toHaveText(['2.', '3', '✗ (4)', '7 ✗']);
    const rows = page.getByRole('table', { name: 'Wyniki gry' }).getByRole('rowheader');
    await expect(rows.first()).toContainText(b.name);

    // Jeszcze raz: nowa gra z tymi samymi graczami i polami w tej samej kolejności.
    await page.getByRole('button', { name: 'Jeszcze raz: te same pola' }).click();
    await expect(page).not.toHaveURL(new RegExp(`#/matches/${game.id}$`));
    await expect(page).toHaveURL(/#\/matches\/[^/]+$/);
    rematchId = new URL(page.url()).hash.replace('#/matches/', '');
    await expect(page.getByRole('button', { name: 'Trafione D20' })).toBeVisible();
    const rematch = await getMatchByApi(request, token, rematchId);
    expect(rematch.players.map((player) => player.id)).toEqual([a.id, b.id]);
    expect(rematch.sniper?.targets).toEqual([D20, BULL]);

    // Strona starej gry dalej pokazuje tabelę, a historia nazywa ją Snajperem.
    await page.goto(`/#/matches/${game.id}`);
    await expect(page.getByRole('table', { name: 'Wyniki gry' })).toBeVisible();
    await page.goto('/#/history');
    await expect(page.getByRole('listitem').filter({ hasText: `Wygrywa ${b.name}` })).toContainText('Trening · Snajper');
  } finally {
    // Trwająca gra nie zostaje we wspólnej bazie dla następnych specy.
    if (rematchId !== null) {
      await abandonMatchByApi(request, token, rematchId, a.id);
    }
  }
});

test('keeps the Snajper screens in the viewport with 4 players, 6 fields and 30 misses', async ({ page, context, request }) => {
  const token = await loginByApi(request);
  await useToken(context, token);
  const players = await Promise.all(
    ['Ala', 'Bartek', 'Celina', 'Damian'].map((name) => createPlayerByApi(request, token, uniqueName(name))),
  );
  const targets = [D20, D6, D11, T19, OUTER_BULL, BULL];
  const game = await createSniperByApi(
    request,
    token,
    players.map((player) => player.id),
    targets,
  );
  for (let dart = 0; dart < 30; dart++) {
    await sniperDartByApi(request, token, game.id, false);
  }

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto(`/#/matches/${game.id}`);
    const miss = page.getByRole('button', { name: 'Pudło' });
    const hit = page.getByRole('button', { name: 'Trafione D20' });
    await expect(hit).toBeEnabled();
    await expect(dartCounter(page, 'Rzutki w polu D20 · 30 pudeł')).toBeVisible();
    await expect(page.getByText('+9', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expectInViewport(await boxOf(miss), page);
    await expectInViewport(await boxOf(hit), page);
    for (const name of ['Pudło', 'Trafione D20', 'Cofnij', 'Pomiń pole (✗)']) {
      const box = await boxOf(page.getByRole('button', { name, exact: true }));
      expect(box.height, `${name} at ${viewport.width}×${viewport.height}`).toBeGreaterThanOrEqual(MIN_TOUCH);
    }
    await expectNoHorizontalScroll(page);
    if (viewport.width >= LG) {
      await expectNoVerticalScroll(page);
    }
  }

  // Każdy gracz trafia każde pozostałe pole pierwszą rzutką, a pierwszy także D20 po 30 pudłach.
  for (let step = 0; step < targets.length * players.length; step++) {
    await sniperDartByApi(request, token, game.id, true);
  }
  const ended = await getMatchByApi(request, token, game.id);
  expect(ended.finished).toBe(true);

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto(`/#/matches/${game.id}`);
    await expect(page.getByRole('table', { name: 'Wyniki gry' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Jeszcze raz: te same pola' })).toBeVisible();
    await expectNoHorizontalScroll(page);
  }
});
