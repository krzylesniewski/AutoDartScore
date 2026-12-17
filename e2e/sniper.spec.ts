import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import type { SniperTarget } from '@autoscore/schema';
import {
  abandonMatchByApi,
  createPlayerByApi,
  createSniperByApi,
  getMatchByApi,
  getPlayerStatsByApi,
  loginByApi,
  sniperDartByApi,
} from './helpers/api';
import { addPlayer } from './helpers/game';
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
// Serwer pamięta listę kibica przez 2000 ms (SPECTATOR_LIST_TTL_MS), a test czeka trochę dłużej.
const SPECTATOR_CACHE_WAIT_MS = 2500;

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

function queueRows(page: Page, field: string): Locator {
  return page.getByRole('region', { name: `Pole ${field} · kolejka` }).getByRole('listitem');
}

async function sniperOrderByApi(
  request: APIRequestContext,
  token: string,
  matchId: string,
): Promise<{ playerIds: string[]; targets: SniperTarget[] }> {
  const match = await getMatchByApi(request, token, matchId);
  return { playerIds: match.players.map((player) => player.id), targets: match.sniper?.targets ?? [] };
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
    await page.getByRole('button', { name: 'Pudło', exact: true }).click();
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

    // Potrójne pudło dodaje 3 pudła i zostawia rzucającego, a jedno Cofnij zdejmuje wszystkie trzy.
    await page.getByRole('button', { name: 'Potrójne pudło' }).click();
    await expect(dartCounter(page, 'Rzutki w polu D20 · 3 pudła')).toBeVisible();
    await expectThrower(page, 'Pole 1 z 2', b.name);
    await page.keyboard.press('t');
    await expect(dartCounter(page, 'Rzutki w polu D20 · 6 pudeł')).toBeVisible();
    await undo.click();
    await expect(dartCounter(page, 'Rzutki w polu D20 · 3 pudła')).toBeVisible();
    await undo.click();
    await expect(dartCounter(page, 'Rzutki w polu D20 · 0 pudeł')).toBeVisible();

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

test('keeps the Snajper screens in the viewport with 6 players, 6 fields and 30 misses', async ({ page, context, request }) => {
  const token = await loginByApi(request);
  await useToken(context, token);
  const players = await Promise.all(
    ['Ala', 'Bartek', 'Celina', 'Damian', 'Ewa', 'Filip'].map((name) => createPlayerByApi(request, token, uniqueName(name))),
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
    const miss = page.getByRole('button', { name: 'Pudło', exact: true });
    const hit = page.getByRole('button', { name: 'Trafione D20' });
    await expect(hit).toBeEnabled();
    await expect(dartCounter(page, 'Rzutki w polu D20 · 30 pudeł')).toBeVisible();
    await expect(page.getByText('+9', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expectInViewport(await boxOf(miss), page);
    await expectInViewport(await boxOf(hit), page);
    for (const name of ['Pudło', 'Potrójne pudło', 'Trafione D20', 'Cofnij', 'Pomiń pole (✗)']) {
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

test('plays a 3-player Snajper game from the wizard with a skip and a tie', async ({ page, context, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const token = await loginByApi(request);
  await useToken(context, token);
  const [a, b, c] = [uniqueName('A'), uniqueName('B'), uniqueName('C')] as const;

  await page.goto('/#/');
  await page.getByRole('button', { name: /^Trening/ }).click();
  const sniper = page.getByRole('button', { name: 'Snajper', exact: true });
  await sniper.click();
  await expect(sniper).toHaveAttribute('aria-pressed', 'true');
  // Kolejność rzucania to kolejność listy w podsumowaniu, a nie kolejność graczy na kaflach. Strzałki zmieniają wybór A, C, B na A, B, C.
  await addPlayer(page, a);
  await addPlayer(page, c);
  await addPlayer(page, b);
  const order = page.getByRole('region', { name: 'Podsumowanie' }).getByRole('list', { name: 'Kolejność rzucania' });
  await order.getByRole('button', { name: `Przesuń w górę: ${b}`, exact: true }).click();
  await expect(order.getByRole('listitem')).toContainText([a, b, c]);

  // Pola wybrane jako T19, D20, 25, Bull, a strzałka przestawia D20 na początek.
  const picker = page.getByRole('region', { name: 'Pola do trafienia' });
  const multiplier = picker.getByRole('group', { name: 'Mnożnik' });
  await multiplier.getByRole('button', { name: 'T', exact: true }).click();
  await picker.getByRole('button', { name: 'T19', exact: true }).click();
  await multiplier.getByRole('button', { name: 'D', exact: true }).click();
  await picker.getByRole('button', { name: 'D20', exact: true }).click();
  await picker.getByRole('button', { name: '25', exact: true }).click();
  await picker.getByRole('button', { name: 'Bull', exact: true }).click();
  await expect(picker).toContainText('4 z 6');
  const slots = picker.getByRole('list').getByRole('button', { name: /^Usuń pole / });
  await expect(slots).toHaveCount(4);
  await picker.getByRole('button', { name: 'Przesuń D20 w lewo', exact: true }).click();
  await expect
    .poll(() => slots.evaluateAll((removes) => removes.map((remove) => remove.getAttribute('aria-label'))))
    .toEqual(['Usuń pole D20', 'Usuń pole T19', 'Usuń pole 25', 'Usuń pole Bull']);
  await expect(order.getByRole('listitem')).toContainText([a, b, c]);

  const arrows = [
    ...(await picker.getByRole('button', { name: /^Przesuń .+ w (lewo|prawo)$/ }).all()),
    ...(await order.getByRole('button', { name: /^Przesuń w (górę|dół): / }).all()),
  ];
  expect(arrows).toHaveLength(8 + 6);
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    for (const arrow of arrows) {
      const box = await boxOf(arrow);
      const where = `${(await arrow.getAttribute('aria-label')) ?? ''} at ${viewport.width}×${viewport.height}`;
      expect(box.width, where).toBeGreaterThanOrEqual(MIN_TOUCH);
      expect(box.height, where).toBeGreaterThanOrEqual(MIN_TOUCH);
    }
    await expectNoHorizontalScroll(page);
  }
  await page.setViewportSize({ width: 1280, height: 800 });

  const start = page.getByRole('button', { name: 'Start gry' });
  await expect(start).toBeEnabled();
  await start.click();

  await expect(page).toHaveURL(/#\/matches\/[^/]+$/);
  const id = new URL(page.url()).hash.replace('#/matches/', '');
  const created = await getMatchByApi(request, token, id);
  expect(created.players.map((player) => player.name)).toEqual([a, b, c]);
  expect(created.sniper?.targets).toEqual([D20, T19, OUTER_BULL, BULL]);
  const [idA, idB, idC] = created.players.map((player) => player.id);
  if (idA === undefined || idB === undefined || idC === undefined) {
    throw new Error('Gra nie ma trzech graczy');
  }
  let liveCheckedAt: number | null = null;

  try {
    await expect(page.getByRole('button', { name: 'Trafione D20' })).toBeEnabled();
    await expectThrower(page, 'Pole 1 z 4', a);

    // D20: A trafia drugą rzutką, B trzecią.
    await page.getByRole('button', { name: 'Pudło', exact: true }).click();
    await expect(dartCounter(page, 'Rzutki w polu D20 · 1 pudło')).toBeVisible();
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 1 z 4', b);
    await page.keyboard.press('Space');
    await expect(dartCounter(page, 'Rzutki w polu D20 · 1 pudło')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(dartCounter(page, 'Rzutki w polu D20 · 2 pudła')).toBeVisible();
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 1 z 4', c);

    // Baza ma już porzucone gry Snajper z innych testów, więc wiersz wskazuje imię rzucającego.
    await page.goto('/#/');
    const unfinished = page.getByRole('listitem').filter({ hasText: `Pole 1 z 4 · rzuca ${c}` });
    await expect(unfinished).toBeVisible();
    await expect(unfinished.getByRole('button', { name: /^Porzuć/ })).toHaveCount(0);
    await expect(unfinished.getByRole('button', { name: /^Zakończ trening/ })).toHaveCount(0);
    await unfinished.getByRole('button', { name: 'Dokończ: Trening: Snajper' }).click();
    await expect(page).toHaveURL(new RegExp(`#/matches/${id}$`));
    await expect(page.getByRole('button', { name: 'Trafione D20' })).toBeEnabled();
    await expectThrower(page, 'Pole 1 z 4', c);

    const live = await request.get('/public/live');
    liveCheckedAt = Date.now();
    await expect(live).toBeOK();
    const listed = ((await live.json()) as { matches: { id: string }[] }).matches.map((match) => match.id);
    expect(listed).not.toContain(id);

    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 2 z 4', a);

    // T19: A i B trafiają pierwszą rzutką, C po dwóch pudłach pomija pole.
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 2 z 4', b);
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 2 z 4', c);
    await page.keyboard.press('Space');
    await expect(dartCounter(page, 'Rzutki w polu T19 · 1 pudło')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(dartCounter(page, 'Rzutki w polu T19 · 2 pudła')).toBeVisible();
    await page.getByRole('button', { name: 'Pomiń pole (✗)' }).click();
    const dialog = page.getByRole('dialog', { name: 'Pominąć pole T19?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Pomiń pole', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expectThrower(page, 'Pole 3 z 4', a);

    // 25: A trafia drugą rzutką, B i C pierwszą.
    await page.keyboard.press('Space');
    await expect(dartCounter(page, 'Rzutki w polu 25 · 1 pudło')).toBeVisible();
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 3 z 4', b);
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 3 z 4', c);
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 4 z 4', a);

    // Bull: wszyscy trafiają pierwszą rzutką.
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 4 z 4', b);
    await page.keyboard.press('Enter');
    await expectThrower(page, 'Pole 4 z 4', c);
    await page.keyboard.press('Enter');

    // C ma najmniejszą sumę, ale z ✗ stoi za wszystkimi z kompletem trafień.
    await expect(page.getByRole('heading', { name: `${a} i ${b} ex aequo` })).toBeVisible();
    await expect(page.getByText('Po 6 rzutek na 4 pola. Remis: wspólne 1. miejsce.')).toBeVisible();
    const best = (darts: number): string => `${darts} (najmniej rzutek w polu)`;
    await expect(resultRow(page, a).getByRole('cell')).toHaveText(['1.', '2', best(1), '2', best(1), '6']);
    await expect(resultRow(page, b).getByRole('cell')).toHaveText(['1.', '3', best(1), best(1), best(1), '6']);
    await expect(resultRow(page, c).getByRole('cell')).toHaveText(['3.', best(1), '✗ (2)', best(1), best(1), '5 ✗']);
    const rows = page.getByRole('table', { name: 'Wyniki gry' }).getByRole('rowheader');
    await expect(rows.last()).toContainText(c);

    for (const playerId of [idA, idB, idC]) {
      expect((await getPlayerStatsByApi(request, token, playerId)).matchesPlayed).toBe(0);
    }

    await page.goto('/#/history');
    const historyRow = page.getByRole('listitem').filter({ hasText: a });
    await expect(historyRow).toContainText('Trening · Snajper');
    await expect(historyRow).toContainText('Ex aequo');
  } finally {
    // Trwająca gra nie zostaje we wspólnej bazie dla następnych specy.
    if (!(await getMatchByApi(request, token, id)).finished) {
      await abandonMatchByApi(request, token, id, idA);
    }
    // Inaczej spectator.spec.ts, który zaraz potem szuka nowego meczu na liście kibica, dostałby listę z pamięci serwera.
    if (liveCheckedAt !== null) {
      const cacheLeft = liveCheckedAt + SPECTATOR_CACHE_WAIT_MS - Date.now();
      if (cacheLeft > 0) {
        await page.waitForTimeout(cacheLeft);
      }
    }
  }
});

test('changes the Snajper player and field order during the game with Zmień kolejność', async ({ page, context, request }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const token = await loginByApi(request);
  await useToken(context, token);
  const [a, b, c] = await Promise.all([
    createPlayerByApi(request, token, uniqueName('A')),
    createPlayerByApi(request, token, uniqueName('B')),
    createPlayerByApi(request, token, uniqueName('C')),
  ]);
  const game = await createSniperByApi(request, token, [a.id, b.id, c.id], [D20, T19, BULL]);
  const order = () => sniperOrderByApi(request, token, game.id);
  const toggle = page.getByRole('button', { name: 'Zmień kolejność' });
  const done = page.getByRole('button', { name: 'Gotowe' });
  const miss = page.getByRole('button', { name: 'Pudło', exact: true });
  const undo = page.getByRole('button', { name: 'Cofnij' });

  // Każdy krok czeka na wynik, bo kliknięcia w trakcie komendy przepadają.
  async function throwDarts(field: string, name: string, misses: number): Promise<void> {
    await expectThrower(page, field, name);
    for (let dart = 1; dart <= misses; dart++) {
      await miss.click();
      await expect(page.getByRole('heading', { name: new RegExp(` · ${dart} pud`) })).toBeVisible();
    }
    await page.getByRole('button', { name: /^Trafione / }).click();
  }

  try {
    await page.goto(`/#/matches/${game.id}`);
    await expect(page.getByRole('button', { name: 'Trafione D20' })).toBeEnabled();
    await expect(undo).toBeDisabled();

    // Zmiana pól przed pierwszą rzutką i jej cofnięcie.
    await toggle.click();
    await page.getByRole('button', { name: 'Przesuń Bull w lewo', exact: true }).click();
    await expect.poll(async () => (await order()).targets).toEqual([D20, BULL, T19]);
    await expect(undo).toBeEnabled();
    await undo.click();
    await expect.poll(async () => (await order()).targets).toEqual([D20, T19, BULL]);
    await done.click();

    // A pudłuje raz i już się zaczął, więc przesuwać można tylko B i C.
    await miss.click();
    await expect(dartCounter(page, 'Rzutki w polu D20 · 1 pudło')).toBeVisible();
    await toggle.click();
    await expect(miss).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Trafione D20' })).toBeDisabled();
    await expect(page.getByRole('button', { name: `Przesuń w dół: ${a.name}`, exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: `Przesuń w dół: ${b.name}`, exact: true }).click();
    await expect(queueRows(page, 'D20')).toContainText([a.name, c.name, b.name]);
    await expect.poll(async () => (await order()).playerIds).toEqual([a.id, c.id, b.id]);
    await undo.click();
    await expect(queueRows(page, 'D20')).toContainText([a.name, b.name, c.name]);
    await expect.poll(async () => (await order()).playerIds).toEqual([a.id, b.id, c.id]);
    await expect(dartCounter(page, 'Rzutki w polu D20 · 1 pudło')).toBeVisible();
    await page.getByRole('button', { name: `Przesuń w dół: ${b.name}`, exact: true }).click();
    await expect(queueRows(page, 'D20')).toContainText([a.name, c.name, b.name]);
    await done.click();
    await expect(miss).toBeEnabled();

    // D20: A trafia w 2, C w 1, B w 3.
    await page.getByRole('button', { name: 'Trafione D20' }).click();
    await throwDarts('Pole 1 z 3', c.name, 0);
    await throwDarts('Pole 1 z 3', b.name, 2);
    await expectThrower(page, 'Pole 2 z 3', a.name);
    await expect(queueRows(page, 'T19')).toContainText([a.name, c.name, b.name]);

    // Nikt nie rzucał jeszcze w T19, więc Bull może wejść przed nie.
    await toggle.click();
    await page.getByRole('button', { name: 'Przesuń Bull w lewo', exact: true }).click();
    await expect(queueRows(page, 'Bull')).toContainText([a.name, c.name, b.name]);
    await expect.poll(async () => (await order()).targets).toEqual([D20, BULL, T19]);
    await done.click();

    // Bull: A w 1, C w 2, B w 1. T19: A w 3, C w 1, B w 4. Sumy: C 4, A 6, B 8.
    await throwDarts('Pole 2 z 3', a.name, 0);
    await throwDarts('Pole 2 z 3', c.name, 1);
    await throwDarts('Pole 2 z 3', b.name, 0);
    await throwDarts('Pole 3 z 3', a.name, 2);
    await throwDarts('Pole 3 z 3', c.name, 0);
    await throwDarts('Pole 3 z 3', b.name, 3);

    await expect(page.getByRole('heading', { name: `${c.name} wygrywa` })).toBeVisible();
    const table = page.getByRole('table', { name: 'Wyniki gry' });
    await expect(table.getByRole('columnheader')).toHaveText(['Miejsce', 'Gracz', 'D20', 'Bull', 'T19', 'Suma']);
    await expect(table.getByRole('rowheader')).toContainText([c.name, a.name, b.name]);
    const best = (darts: number): string => `${darts} (najmniej rzutek w polu)`;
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

test('keeps the Snajper edit mode in the viewport with 6 players and 6 fields', async ({ page, context, request }) => {
  const token = await loginByApi(request);
  await useToken(context, token);
  const players = await Promise.all(
    ['Ala', 'Bartek', 'Celina', 'Damian', 'Ewa', 'Filip'].map((name) => createPlayerByApi(request, token, uniqueName(name))),
  );
  const game = await createSniperByApi(
    request,
    token,
    players.map((player) => player.id),
    [D20, D6, D11, T19, OUTER_BULL, BULL],
  );

  try {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto(`/#/matches/${game.id}`);
      await expect(page.getByRole('button', { name: 'Trafione D20' })).toBeEnabled();
      await page.getByRole('button', { name: 'Zmień kolejność' }).click();
      await expect(page.getByRole('button', { name: 'Gotowe' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Pudło', exact: true })).toBeDisabled();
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
      await expect(page.getByRole('button', { name: 'Pudło', exact: true })).toBeEnabled();
    }
  } finally {
    const [first] = players;
    if (first) {
      await abandonMatchByApi(request, token, game.id, first.id);
    }
  }
});
