import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import type { FinisherTarget } from '@autoscore/schema';
import {
  abandonMatchByApi,
  createFinisherByApi,
  createPlayerByApi,
  finisherAttemptByApi,
  getMatchByApi,
  getPlayerStatsByApi,
  loginByApi,
} from './helpers/api';
import { addPlayer } from './helpers/game';
import { boxOf, expectInViewport, expectNoHorizontalScroll, expectNoOverlap, expectNoVerticalScroll, type Box } from './helpers/layout';
import { uniqueName, useToken } from './helpers/session';

const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
] as const;

// Formularz ma przy 1024 px najwęższą prawą kolumnę.
const WIZARD_VIEWPORTS = [...VIEWPORTS, { width: 1024, height: 768 }] as const;

// Najwęższe okno, w którym przełącznik trybu mógłby stanąć w jednym rzędzie (próg sm).
const SM_VIEWPORT = { width: 640, height: 900 } as const;

// Od lg (1024 px) ekran gry ma dwie kolumny i nie przewija się w pionie, a formularz ma osobną kolumnę z podsumowaniem.
const LG = 1024;
const MIN_TOUCH = 44;
const MIN_UNFINISHED_HEIGHT = 200;
const SIX_NAMES = ['Ala', 'Bartek', 'Celina', 'Damian', 'Ewa', 'Filip'];
// Trasy na trzy rzutki z treblami są najszersze. Pierwsze jest 170, czyli „T20 T20 Bull”.
const SIX_TARGETS = [170, 121, 167, 160, 100, 87];

function targetCard(page: Page): Locator {
  return page.getByRole('region', { name: /^Zakończenie \d z \d$/ });
}

function attemptCounter(page: Page, text: string): Locator {
  return page.getByRole('heading', { name: text });
}

// Komendy w trakcie są ignorowane, więc każdy krok czeka na widoczny wynik poprzedniego.
async function expectThrower(page: Page, target: string, name: string): Promise<void> {
  await expect(targetCard(page)).toHaveAccessibleName(target);
  await expect(targetCard(page)).toContainText(`${name} rzuca`);
}

function resultRow(page: Page, name: string): Locator {
  return page.getByRole('table', { name: 'Wyniki gry' }).getByRole('row').filter({ hasText: name });
}

function queueRows(page: Page, target: number): Locator {
  return page.getByRole('region', { name: `Zakończenie ${target} · kolejka` }).getByRole('listitem');
}

async function finisherOrderByApi(
  request: APIRequestContext,
  token: string,
  matchId: string,
): Promise<{ playerIds: string[]; targets: FinisherTarget[] }> {
  const match = await getMatchByApi(request, token, matchId);
  return { playerIds: match.players.map((player) => player.id), targets: match.finisher?.targets ?? [] };
}

function checkoutCard(page: Page): Locator {
  return page.getByRole('region', { name: 'Zakończenia', exact: true });
}

function checkoutField(page: Page): Locator {
  return checkoutCard(page).getByRole('textbox', { name: 'Zakończenie (2–170)' });
}

function startBar(page: Page): Locator {
  return page.getByRole('region', { name: 'Rozpoczęcie gry' });
}

async function openPractice(page: Page, mode: 'Finisher' | 'Snajper'): Promise<void> {
  await page.goto('/#/');
  await page.getByRole('button', { name: /^Trening/ }).click();
  const button = page.getByRole('button', { name: mode, exact: true });
  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
}

// Pudełko elementu bez obramowania i dopełnienia.
async function contentBoxOf(element: Locator): Promise<Box> {
  return element.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    const left = parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    const right = parseFloat(style.borderRightWidth) + parseFloat(style.paddingRight);
    const top = parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop);
    const bottom = parseFloat(style.borderBottomWidth) + parseFloat(style.paddingBottom);
    return { x: rect.x + left, y: rect.y + top, width: rect.width - left - right, height: rect.height - top - bottom };
  });
}

function expectInside(inner: Box, outer: Box, what: string): void {
  const where = `${what}: box ${JSON.stringify(inner)} in ${JSON.stringify(outer)}`;
  // Ułamki pikseli z zaokrągleń układu nie są wystawaniem.
  const tolerance = 0.5;
  expect(inner.x, where).toBeGreaterThanOrEqual(outer.x - tolerance);
  expect(inner.y, where).toBeGreaterThanOrEqual(outer.y - tolerance);
  expect(inner.x + inner.width, where).toBeLessThanOrEqual(outer.x + outer.width + tolerance);
  expect(inner.y + inner.height, where).toBeLessThanOrEqual(outer.y + outer.height + tolerance);
}

// Fieldset nie kurczy się poniżej treści, więc przy za szerokim przełączniku jego scrollWidth równa się clientWidth.
async function expectModesInsidePanel(page: Page, where: string): Promise<void> {
  const group = page.getByRole('group', { name: 'Tryb treningu' });
  const panel = await contentBoxOf(group.locator('xpath=..'));
  const modes = await group.getByRole('button').all();
  expect(modes).toHaveLength(5);
  for (const mode of modes) {
    expectInside(await boxOf(mode), panel, `${(await mode.textContent()) ?? ''} at ${where}`);
  }
}

async function expectFinisherCard(page: Page, where: string): Promise<void> {
  const card = checkoutCard(page);
  const content = await contentBoxOf(card);
  const ranges = await card.getByRole('group', { name: 'Zakres losowania' }).getByRole('button').all();
  expect(ranges).toHaveLength(4);
  for (const range of ranges) {
    expectInside(await boxOf(range), content, `${(await range.textContent()) ?? ''} at ${where}`);
  }
  const arrows = await card.getByRole('button', { name: /^Przesuń .+ w (lewo|prawo)$/ }).all();
  expect(arrows).toHaveLength(12);
  const buttons = ['Dodaj', 'Losuj', 'Wyczyść'].map((name) => card.getByRole('button', { name, exact: true }));
  for (const control of [checkoutField(page), ...buttons, ...ranges, ...arrows]) {
    expect((await boxOf(control)).height, `${control.toString()} at ${where}`).toBeGreaterThanOrEqual(MIN_TOUCH);
  }
}

test('plays a Finisher game with failed attempts, a success, a skip, Cofnij and Jeszcze raz', async ({ page, context, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const token = await loginByApi(request);
  await useToken(context, token);
  const [a, b] = await Promise.all([
    createPlayerByApi(request, token, uniqueName('A')),
    createPlayerByApi(request, token, uniqueName('B')),
  ]);
  const game = await createFinisherByApi(request, token, [a.id, b.id], [121, 40]);
  let rematchId: string | null = null;

  try {
    await page.goto(`/#/matches/${game.id}`);
    await expect(page.getByRole('button', { name: 'Udało się 121', exact: true })).toBeEnabled();
    await expectThrower(page, 'Zakończenie 1 z 2', a.name);
    await expect(targetCard(page)).toContainText('Zamknięcie w 3 rzutkach');

    // A: nieudane podejście spacją i przyciskiem, potem udane Enterem, czyli 121 w 3.
    await page.keyboard.press('Space');
    await expect(attemptCounter(page, 'Podejścia do zakończenia 121 · 1 nieudane')).toBeVisible();
    await page.getByRole('button', { name: 'Nie udało się', exact: true }).click();
    await expect(attemptCounter(page, 'Podejścia do zakończenia 121 · 2 nieudane')).toBeVisible();
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 1 z 2', b.name);

    // Dwa razy Cofnij przez granicę graczy wraca do A z dwoma nieudanymi podejściami.
    await page.keyboard.press('Space');
    await expect(attemptCounter(page, 'Podejścia do zakończenia 121 · 1 nieudane')).toBeVisible();
    const undo = page.getByRole('button', { name: 'Cofnij' });
    await undo.click();
    await expect(attemptCounter(page, 'Podejścia do zakończenia 121 · 0 nieudanych')).toBeVisible();
    await expectThrower(page, 'Zakończenie 1 z 2', b.name);
    await undo.click();
    await expectThrower(page, 'Zakończenie 1 z 2', a.name);
    await expect(attemptCounter(page, 'Podejścia do zakończenia 121 · 2 nieudane')).toBeVisible();
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 1 z 2', b.name);

    // B: 121 w 2. Gra przechodzi na 40.
    await page.keyboard.press('Space');
    await expect(attemptCounter(page, 'Podejścia do zakończenia 121 · 1 nieudane')).toBeVisible();
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 2 z 2', a.name);
    await expect(targetCard(page)).toContainText('Zamknięcie w 1 rzutce');

    // A: cztery nieudane podejścia i pominięcie przez okno potwierdzenia.
    for (let failed = 1; failed <= 4; failed++) {
      await page.keyboard.press('Space');
      await expect(attemptCounter(page, `Podejścia do zakończenia 40 · ${failed} nieudane`)).toBeVisible();
    }
    await page.getByRole('button', { name: 'Pomiń zakończenie (✗)' }).click();
    const dialog = page.getByRole('dialog', { name: 'Pominąć zakończenie 40?' });
    await expect(dialog.getByRole('button', { name: 'Anuluj' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Pomiń zakończenie', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expectThrower(page, 'Zakończenie 2 z 2', b.name);

    // B zamyka 40 w pierwszym podejściu i kończy grę.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: `${b.name} wygrywa` })).toBeVisible();
    const best = (attempts: number): string => `${attempts} (najmniej podejść do zakończenia)`;
    await expect(resultRow(page, b.name).getByRole('cell')).toHaveText(['1.', best(2), best(1), '3']);
    await expect(resultRow(page, a.name).getByRole('cell')).toHaveText(['2.', '3', '✗ (4)', '7 ✗']);
    await expect(page.getByRole('table', { name: 'Wyniki gry' }).getByRole('rowheader').first()).toContainText(b.name);

    await page.getByRole('button', { name: 'Jeszcze raz: te same zakończenia' }).click();
    await expect(page).not.toHaveURL(new RegExp(`#/matches/${game.id}$`));
    await expect(page).toHaveURL(/#\/matches\/[^/]+$/);
    rematchId = new URL(page.url()).hash.replace('#/matches/', '');
    await expect(page.getByRole('button', { name: 'Udało się 121', exact: true })).toBeVisible();
    const rematch = await getMatchByApi(request, token, rematchId);
    expect(rematch.practiceMode).toBe('finisher');
    expect(rematch.players.map((player) => player.id)).toEqual([a.id, b.id]);
    expect(rematch.finisher?.targets).toEqual([121, 40]);

    await page.goto('/#/');
    const unfinished = page.getByRole('listitem').filter({ hasText: `Zakończenie 1 z 2 · rzuca ${a.name}` });
    await expect(unfinished).toContainText('Trening: Finisher');

    await page.goto(`/#/matches/${game.id}`);
    await expect(page.getByRole('table', { name: 'Wyniki gry' })).toBeVisible();
    await page.goto('/#/history');
    await expect(page.getByRole('listitem').filter({ hasText: `Wygrywa ${b.name}` })).toContainText('Trening · Finisher');
  } finally {
    // Trwająca gra nie zostaje we wspólnej bazie dla następnych specy.
    if (!(await getMatchByApi(request, token, game.id)).finished) {
      await abandonMatchByApi(request, token, game.id, a.id);
    }
    if (rematchId !== null) {
      await abandonMatchByApi(request, token, rematchId, a.id);
    }
  }
});

test('plays a 3-player Finisher game from the wizard with a skip and a tie', async ({ page, context, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const token = await loginByApi(request);
  await useToken(context, token);
  const [a, b, c] = [uniqueName('A'), uniqueName('B'), uniqueName('C')] as const;

  await openPractice(page, 'Finisher');
  await addPlayer(page, a);
  await addPlayer(page, b);
  await addPlayer(page, c);
  const targets = [121, 40, 87, 170];
  for (const [index, target] of targets.entries()) {
    await checkoutField(page).fill(String(target));
    await checkoutField(page).press('Enter');
    await expect(checkoutCard(page)).toContainText(`${index + 1} z 6`);
  }
  await page.getByRole('button', { name: 'Start gry' }).click();

  await expect(page).toHaveURL(/#\/matches\/[^/]+$/);
  const id = new URL(page.url()).hash.replace('#/matches/', '');
  const created = await getMatchByApi(request, token, id);

  async function failBySpace(target: number, failed: number): Promise<void> {
    await page.keyboard.press('Space');
    await expect(attemptCounter(page, `Podejścia do zakończenia ${target} · ${failed} nieudane`)).toBeVisible();
  }

  try {
    expect(created.players.map((player) => player.name)).toEqual([a, b, c]);
    expect(created.finisher?.targets).toEqual(targets);
    const success = page.getByRole('button', { name: 'Udało się 121', exact: true });
    await expect(success).toBeEnabled();
    await expectThrower(page, 'Zakończenie 1 z 4', a);

    // 121: A zamyka w 2, B w 3.
    await page.getByRole('button', { name: 'Nie udało się', exact: true }).click();
    await expect(attemptCounter(page, 'Podejścia do zakończenia 121 · 1 nieudane')).toBeVisible();
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 1 z 4', b);
    await failBySpace(121, 1);
    await failBySpace(121, 2);
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 1 z 4', c);

    // Baza ma też gry z innych testów, więc wiersz wskazuje imię rzucającego.
    await page.goto('/#/');
    const unfinished = page.getByRole('listitem').filter({ hasText: `Zakończenie 1 z 4 · rzuca ${c}` });
    await expect(unfinished).toBeVisible();
    await expect(unfinished.getByRole('button', { name: /^Porzuć/ })).toHaveCount(0);
    await expect(unfinished.getByRole('button', { name: /^Zakończ trening/ })).toHaveCount(0);
    await unfinished.getByRole('button', { name: 'Dokończ: Trening: Finisher' }).click();
    await expect(page).toHaveURL(new RegExp(`#/matches/${id}$`));
    await expect(success).toBeEnabled();
    await expectThrower(page, 'Zakończenie 1 z 4', c);

    const live = await request.get('/public/live');
    await expect(live).toBeOK();
    const listed = ((await live.json()) as { matches: { id: string }[] }).matches.map((match) => match.id);
    expect(listed).not.toContain(id);

    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 2 z 4', a);

    // 40: A i B zamykają w 1, C pomija po dwóch nieudanych.
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 2 z 4', b);
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 2 z 4', c);
    await failBySpace(40, 1);
    await failBySpace(40, 2);
    await page.getByRole('button', { name: 'Pomiń zakończenie (✗)' }).click();
    const dialog = page.getByRole('dialog', { name: 'Pominąć zakończenie 40?' });
    await dialog.getByRole('button', { name: 'Pomiń zakończenie', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expectThrower(page, 'Zakończenie 3 z 4', a);

    // 87: A zamyka w 2, B i C w 1.
    await failBySpace(87, 1);
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 3 z 4', b);
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 3 z 4', c);
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 4 z 4', a);

    // 170: wszyscy zamykają w 1.
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 4 z 4', b);
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Zakończenie 4 z 4', c);
    await page.keyboard.press('Enter');

    // C ma najmniejszą sumę, ale z ✗ stoi za wszystkimi z kompletem zamknięć.
    await expect(page.getByRole('heading', { name: `${a} i ${b} ex aequo` })).toBeVisible();
    await expect(page.getByText('Po 6 podejść na 4 zakończenia. Remis: wspólne 1. miejsce.')).toBeVisible();
    const best = (attempts: number): string => `${attempts} (najmniej podejść do zakończenia)`;
    await expect(resultRow(page, a).getByRole('cell')).toHaveText(['1.', '2', best(1), '2', best(1), '6']);
    await expect(resultRow(page, b).getByRole('cell')).toHaveText(['1.', '3', best(1), best(1), best(1), '6']);
    await expect(resultRow(page, c).getByRole('cell')).toHaveText(['3.', best(1), '✗ (2)', best(1), best(1), '5 ✗']);
    await expect(page.getByRole('table', { name: 'Wyniki gry' }).getByRole('rowheader').last()).toContainText(c);

    for (const player of created.players) {
      expect((await getPlayerStatsByApi(request, token, player.id)).matchesPlayed).toBe(0);
    }

    await page.goto('/#/history');
    const historyRow = page.getByRole('listitem').filter({ hasText: a });
    await expect(historyRow).toContainText('Trening · Finisher');
    await expect(historyRow).toContainText('Ex aequo');
  } finally {
    // Trwająca gra nie zostaje we wspólnej bazie dla następnych specy.
    const [first] = created.players;
    if (first && !(await getMatchByApi(request, token, id)).finished) {
      await abandonMatchByApi(request, token, id, first.id);
    }
  }
});

test('changes the Finisher order during the game and undoes the final attempt', async ({ page, context, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const token = await loginByApi(request);
  await useToken(context, token);
  const [a, b, c] = await Promise.all([
    createPlayerByApi(request, token, uniqueName('A')),
    createPlayerByApi(request, token, uniqueName('B')),
    createPlayerByApi(request, token, uniqueName('C')),
  ]);
  const game = await createFinisherByApi(request, token, [a.id, b.id, c.id], [121, 40, 87]);
  const order = () => finisherOrderByApi(request, token, game.id);
  const toggle = page.getByRole('button', { name: 'Zmień kolejność' });
  const done = page.getByRole('button', { name: 'Gotowe' });
  const failure = page.getByRole('button', { name: 'Nie udało się', exact: true });
  const undo = page.getByRole('button', { name: 'Cofnij' });
  const moveCheckout = page.getByRole('button', { name: 'Przesuń 87 w lewo', exact: true });

  // Przyciski zamiast skrótów, bo po „Gotowe” fokus zostaje poza przyciskami wyniku i Spacja z Enterem tam nie działają.
  async function closeCheckout(position: string, target: number, name: string, failures: number): Promise<void> {
    await expectThrower(page, position, name);
    for (let failed = 1; failed <= failures; failed++) {
      await failure.click();
      await expect(attemptCounter(page, `Podejścia do zakończenia ${target} · ${failed} nieudane`)).toBeVisible();
    }
    await page.getByRole('button', { name: `Udało się ${target}`, exact: true }).click();
  }

  try {
    await page.goto(`/#/matches/${game.id}`);
    const success = page.getByRole('button', { name: 'Udało się 121', exact: true });
    await expect(success).toBeEnabled();
    await expect(undo).toBeDisabled();

    // Zmiana zakończeń przed pierwszym podejściem i jej cofnięcie.
    await toggle.click();
    await moveCheckout.click();
    await expect.poll(async () => (await order()).targets).toEqual([121, 87, 40]);
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(async () => (await order()).targets).toEqual([121, 40, 87]);
    // Po cofnięciu wszystkiego „Cofnij” zostaje aktywne, a odmawia dopiero serwer.
    await undo.click();
    await expect(page.getByText('Nie ma czego cofnąć')).toBeVisible();
    expect((await order()).targets).toEqual([121, 40, 87]);
    await done.click();

    // A ma nieudane podejście i już się zaczął, więc przesuwać można tylko B i C.
    await failure.click();
    await expect(attemptCounter(page, 'Podejścia do zakończenia 121 · 1 nieudane')).toBeVisible();
    await toggle.click();
    await expect(failure).toBeDisabled();
    await expect(success).toBeDisabled();
    await expect(page.getByRole('button', { name: `Przesuń w dół: ${a.name}`, exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: `Przesuń w dół: ${b.name}`, exact: true }).click();
    await expect(queueRows(page, 121)).toContainText([a.name, c.name, b.name]);
    await expect.poll(async () => (await order()).playerIds).toEqual([a.id, c.id, b.id]);
    await done.click();

    // 121: A zamyka w 2 razem z wcześniejszym nieudanym podejściem, C w 1, B w 3.
    await closeCheckout('Zakończenie 1 z 3', 121, a.name, 0);
    await closeCheckout('Zakończenie 1 z 3', 121, c.name, 0);
    await closeCheckout('Zakończenie 1 z 3', 121, b.name, 2);
    await expectThrower(page, 'Zakończenie 2 z 3', a.name);

    // Nikt nie zaczął jeszcze 40, więc 87 może wejść przed nie.
    await toggle.click();
    await moveCheckout.click();
    await expect(queueRows(page, 87)).toContainText([a.name, c.name, b.name]);
    await expect.poll(async () => (await order()).targets).toEqual([121, 87, 40]);
    await done.click();

    // 87: A w 1, C w 2, B w 1. 40: A w 3, C w 1, B w 4.
    await closeCheckout('Zakończenie 2 z 3', 87, a.name, 0);
    await closeCheckout('Zakończenie 2 z 3', 87, c.name, 1);
    await closeCheckout('Zakończenie 2 z 3', 87, b.name, 0);
    await closeCheckout('Zakończenie 3 z 3', 40, a.name, 2);
    await closeCheckout('Zakończenie 3 z 3', 40, c.name, 0);
    await closeCheckout('Zakończenie 3 z 3', 40, b.name, 3);

    const winner = page.getByRole('heading', { name: `${c.name} wygrywa` });
    await expect(winner).toBeVisible();
    await undo.click();
    await expectThrower(page, 'Zakończenie 3 z 3', b.name);
    await expect(attemptCounter(page, 'Podejścia do zakończenia 40 · 3 nieudane')).toBeVisible();
    await page.getByRole('button', { name: 'Udało się 40', exact: true }).click();
    await expect(winner).toBeVisible();

    const table = page.getByRole('table', { name: 'Wyniki gry' });
    await expect(table.getByRole('columnheader')).toHaveText(['Miejsce', 'Gracz', '121', '87', '40', 'Suma']);
    await expect(table.getByRole('rowheader')).toContainText([c.name, a.name, b.name]);
    const best = (attempts: number): string => `${attempts} (najmniej podejść do zakończenia)`;
    await expect(resultRow(page, c.name).getByRole('cell')).toHaveText(['1.', best(1), '2', best(1), '4']);
    await expect(resultRow(page, a.name).getByRole('cell')).toHaveText(['2.', '2', best(1), '3', '6']);
    await expect(resultRow(page, b.name).getByRole('cell')).toHaveText(['3.', '3', best(1), '4', '8']);
  } finally {
    // Trwająca gra nie zostaje we wspólnej bazie dla następnych specy.
    if (!(await getMatchByApi(request, token, game.id)).finished) {
      await abandonMatchByApi(request, token, game.id, a.id);
    }
  }
});

test('keeps the Finisher screens in the viewport with 6 players, 6 checkouts and 30 failed attempts', async ({
  page,
  context,
  request,
}) => {
  const token = await loginByApi(request);
  await useToken(context, token);
  const players = await Promise.all(SIX_NAMES.map((name) => createPlayerByApi(request, token, uniqueName(name))));
  const playerIds = players.map((player) => player.id);
  const game = await createFinisherByApi(request, token, playerIds, SIX_TARGETS);

  try {
    for (let attempt = 0; attempt < 30; attempt++) {
      await finisherAttemptByApi(request, token, game.id, false);
    }

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto(`/#/matches/${game.id}`);
      const where = `${viewport.width}×${viewport.height}`;
      const failure = page.getByRole('button', { name: 'Nie udało się', exact: true });
      const success = page.getByRole('button', { name: 'Udało się 170', exact: true });
      await expect(success).toBeEnabled();
      await expect(attemptCounter(page, 'Podejścia do zakończenia 170 · 30 nieudanych')).toBeVisible();
      await expect(page.getByText('+7', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const failureBox = await boxOf(failure);
      const successBox = await boxOf(success);
      await expectInViewport(failureBox, page);
      await expectInViewport(successBox, page);
      expect(Math.abs(failureBox.height - successBox.height), `result buttons at ${where}`).toBeLessThanOrEqual(1);
      // Trasa ma trzy rzutki w jednym rzędzie wewnątrz karty.
      const card = await boxOf(targetCard(page));
      for (const chip of await targetCard(page)
        .getByText(/^(T20|Bull)$/)
        .all()) {
        const box = await boxOf(chip);
        await expectInViewport(box, page);
        expect(box.x + box.width, `route at ${where}`).toBeLessThanOrEqual(card.x + card.width);
        expect(box.y + box.height, `route at ${where}`).toBeLessThanOrEqual(card.y + card.height);
      }
      await expect(targetCard(page).getByText(/^(T20|Bull)$/)).toHaveCount(3);
      for (const name of ['Nie udało się', 'Udało się 170', 'Cofnij', 'Pomiń zakończenie (✗)', 'Zmień kolejność']) {
        const box = await boxOf(page.getByRole('button', { name, exact: true }));
        expect(box.height, `${name} at ${where}`).toBeGreaterThanOrEqual(MIN_TOUCH);
      }
      await expectNoHorizontalScroll(page);
      if (viewport.width >= LG) {
        await expectNoVerticalScroll(page);
      }
    }

    // Każdy gracz zamyka każde zakończenie w pierwszym kolejnym podejściu, a pierwszy także 170 po 30 nieudanych.
    for (let step = 0; step < SIX_TARGETS.length * playerIds.length; step++) {
      await finisherAttemptByApi(request, token, game.id, true);
    }
    expect((await getMatchByApi(request, token, game.id)).finished).toBe(true);

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto(`/#/matches/${game.id}`);
      await expect(page.getByRole('table', { name: 'Wyniki gry' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Jeszcze raz: te same zakończenia' })).toBeVisible();
      await expectNoHorizontalScroll(page);
    }

    // Sześć awatarów w historii kończy się przed tekstem wyniku.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/#/history');
    const row = page.getByRole('listitem').filter({ hasText: players[0]?.name ?? '' });
    await expect(row).toContainText('Trening · Finisher');
    const avatars = row.locator('[aria-hidden="true"] > .rounded-full');
    await expect(avatars).toHaveCount(SIX_NAMES.length);
    const lastAvatar = await boxOf(avatars.last());
    const result = await boxOf(row.getByText(/^1\. /));
    expect(lastAvatar.x + lastAvatar.width).toBeLessThanOrEqual(result.x);
  } finally {
    const [first] = playerIds;
    if (first !== undefined && !(await getMatchByApi(request, token, game.id)).finished) {
      await abandonMatchByApi(request, token, game.id, first);
    }
  }
});

test('keeps the Finisher edit mode in the viewport with 6 players and 6 checkouts', async ({ page, context, request }) => {
  const token = await loginByApi(request);
  await useToken(context, token);
  const players = await Promise.all(SIX_NAMES.map((name) => createPlayerByApi(request, token, uniqueName(name))));
  const playerIds = players.map((player) => player.id);
  const game = await createFinisherByApi(request, token, playerIds, SIX_TARGETS);

  try {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto(`/#/matches/${game.id}`);
      const failure = page.getByRole('button', { name: 'Nie udało się', exact: true });
      await expect(failure).toBeEnabled();
      await page.getByRole('button', { name: 'Zmień kolejność' }).click();
      await expect(page.getByRole('button', { name: 'Gotowe' })).toBeVisible();
      await expect(failure).toBeDisabled();
      const arrows = await page.getByRole('button', { name: /^Przesuń / }).all();
      expect(arrows).toHaveLength(6 * 2 + 6 * 2);
      for (const arrow of arrows) {
        const box = await boxOf(arrow);
        const where = `${(await arrow.getAttribute('aria-label')) ?? ''} at ${viewport.width}×${viewport.height}`;
        expect(box.width, where).toBeGreaterThanOrEqual(MIN_TOUCH);
        expect(box.height, where).toBeGreaterThanOrEqual(MIN_TOUCH);
      }
      await expectNoHorizontalScroll(page);
      if (viewport.width >= LG) {
        await expectNoVerticalScroll(page);
      }
      // Ten sam adres nie przeładowuje strony, więc tryb kończy się przed następnym rozmiarem.
      await page.getByRole('button', { name: 'Gotowe' }).click();
      await expect(failure).toBeEnabled();
    }
  } finally {
    const [first] = playerIds;
    if (first !== undefined) {
      await abandonMatchByApi(request, token, game.id, first);
    }
  }
});

test('starts a Finisher game from the wizard with both orders set by arrows', async ({ page, context, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const token = await loginByApi(request);
  await useToken(context, token);
  const [a, b] = [uniqueName('A'), uniqueName('B')] as const;

  await openPractice(page, 'Finisher');
  await addPlayer(page, b);
  await addPlayer(page, a);
  const order = page.getByRole('region', { name: 'Podsumowanie' }).getByRole('list', { name: 'Kolejność rzucania' });
  await order.getByRole('button', { name: `Przesuń w górę: ${a}`, exact: true }).click();
  await expect(order.getByRole('listitem')).toContainText([a, b]);

  const card = checkoutCard(page);
  const field = checkoutField(page);
  const add = card.getByRole('button', { name: 'Dodaj', exact: true });
  const placed = card.getByRole('list').getByRole('button', { name: /^Usuń zakończenie / });
  const placedNames = () => placed.evaluateAll((removes) => removes.map((remove) => remove.getAttribute('aria-label')));

  await field.fill('121');
  await field.press('Enter');
  await expect(card).toContainText('1 z 6');
  await expect(page).toHaveURL(/\/#\/$/);
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();

  await field.fill('40');
  await add.click();
  await expect(card).toContainText('2 z 6');
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();

  await field.fill('159');
  await field.press('Enter');
  await expect(card.getByRole('alert')).toHaveText('159 nie da się zamknąć trzema rzutkami.');
  await expect(card).toContainText('2 z 6');

  // Przy dwóch zakończeniach „Start gry” już działa, a Enter w polu dalej tylko dodaje.
  await field.fill('87');
  await expect(card.getByRole('alert')).toHaveCount(0);
  await field.press('Enter');
  await expect(card).toContainText('3 z 6');
  await expect(page).toHaveURL(/\/#\/$/);
  await card.getByRole('button', { name: 'Przesuń 87 w lewo', exact: true }).click();
  await expect.poll(placedNames).toEqual(['Usuń zakończenie 121', 'Usuń zakończenie 87', 'Usuń zakończenie 40']);

  await page.getByRole('button', { name: 'Start gry' }).click();
  await expect(page).toHaveURL(/#\/matches\/[^/]+$/);
  const id = new URL(page.url()).hash.replace('#/matches/', '');
  const created = await getMatchByApi(request, token, id);
  try {
    expect(created.practiceMode).toBe('finisher');
    expect(created.players.map((player) => player.name)).toEqual([a, b]);
    expect(created.finisher?.targets).toEqual([121, 87, 40]);
  } finally {
    // Trwająca gra nie zostaje we wspólnej bazie dla następnych specy.
    const [first] = created.players;
    if (first) {
      await abandonMatchByApi(request, token, id, first.id);
    }
  }
});

for (const mode of ['Finisher', 'Snajper'] as const) {
  test(`keeps the ${mode} wizard in its panels with 6 players and 6 targets`, async ({ page, context, request }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const token = await loginByApi(request);
    await useToken(context, token);
    const players = await Promise.all(SIX_NAMES.map((name) => createPlayerByApi(request, token, uniqueName(name))));

    await openPractice(page, mode);
    for (const player of players) {
      const tile = page.getByRole('button', { name: player.name, exact: true });
      await tile.click();
      await expect(tile).toHaveAttribute('aria-pressed', 'true');
    }
    if (mode === 'Finisher') {
      for (const score of SIX_TARGETS) {
        await checkoutField(page).fill(String(score));
        await checkoutField(page).press('Enter');
      }
      await expect(checkoutCard(page)).toContainText('6 z 6');
      await expect(checkoutCard(page).getByRole('heading', { name: 'Zakończenia' })).toBeFocused();
    } else {
      const card = page.getByRole('region', { name: 'Pola do trafienia' });
      for (const field of ['S1', 'S2', 'S3', 'S4', '25', 'Bull']) {
        await card.getByRole('button', { name: field, exact: true }).click();
      }
      await expect(card).toContainText('6 z 6');
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    const start = page.getByRole('button', { name: 'Start gry' });
    await expect(start).toBeEnabled();
    for (const viewport of WIZARD_VIEWPORTS) {
      await page.setViewportSize(viewport);
      const where = `${viewport.width}×${viewport.height}`;
      await expectNoHorizontalScroll(page);
      await expectInViewport(await boxOf(start), page);

      const count = await boxOf(startBar(page).getByText('6 graczy', { exact: true }));
      expectInside(count, await contentBoxOf(startBar(page)), `„6 graczy” at ${where}`);
      expectNoOverlap(count, await boxOf(start));

      await expectModesInsidePanel(page, where);
      if (mode === 'Finisher') {
        await expectFinisherCard(page, where);
      }
      if (viewport.width >= LG) {
        const clipped = await page.getByRole('region', { name: 'Podsumowanie' }).evaluate((node) => node.scrollHeight - node.clientHeight);
        expect(clipped, `clipped summary at ${where}`).toBeLessThanOrEqual(1);
        const unfinished = await boxOf(page.getByRole('region', { name: /^Gry do dokończenia/ }));
        expect(unfinished.height, `unfinished games at ${where}`).toBeGreaterThanOrEqual(MIN_UNFINISHED_HEIGHT);
      }
    }

    await page.setViewportSize(SM_VIEWPORT);
    await expectModesInsidePanel(page, `${SM_VIEWPORT.width}×${SM_VIEWPORT.height}`);
  });
}
