import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { PHONE_HIT_SOURCE_PREFIX } from '@autoscore/schema';
import {
  abandonMatchByApi,
  createMatchByApi,
  createPairingCodeByApi,
  createPlayerByApi,
  disconnectCameraByApi,
  getMatchByApi,
  listCamerasByApi,
  loginByApi,
  saveCalibrationByApi,
} from './helpers/api';
import { calibration, frames } from './helpers/board-frames';
import { showFrame, useFakeCamera } from './helpers/fake-camera';
import { playerRow, waitForKeypad } from './helpers/game';
import { uniqueName, useToken } from './helpers/session';

test.use({ viewport: { width: 1440, height: 900 } });

function dartSlot(page: Page, index: number) {
  return page.getByRole('listitem', { name: `Rzutka ${index}` });
}

function uncertainDart(page: Page, index: number) {
  return page.getByRole('dialog', { name: `Lotka ${index}` });
}

function cameraSection(page: Page) {
  return page.getByRole('region', { name: 'Kamera' });
}

test('phone camera pairs, calibrates from a file and sends darts into a live match', async ({
  browser,
  page,
  context,
  request,
}, testInfo) => {
  test.setTimeout(180_000);
  const token = await loginByApi(request);
  await useToken(context, token);

  // Telefon pracuje na ostatnim trwającym meczu, więc kamera po przerwanym przebiegu wpięłaby się w ten test.
  for (const camera of await listCamerasByApi(request, token)) {
    await disconnectCameraByApi(request, token, camera.id);
  }

  let matchId: string | null = null;
  let abandonBy: string | null = null;
  let cameraId: string | null = null;
  let phoneContext: BrowserContext | null = null;
  try {
    const players = await Promise.all([
      createPlayerByApi(request, token, uniqueName('Ala')),
      createPlayerByApi(request, token, uniqueName('Ola')),
    ]);
    const match = await createMatchByApi(request, token, [players[0].id, players[1].id]);
    matchId = match.id;
    abandonBy = players[0].id;
    const matchUrl = `/#/matches/${encodeURIComponent(match.id)}`;
    await page.goto(matchUrl);
    await waitForKeypad(page);

    const { baseURL } = testInfo.project.use;
    phoneContext = await browser.newContext({ ...(baseURL === undefined ? {} : { baseURL }), viewport: { width: 390, height: 844 } });
    await useFakeCamera(phoneContext);
    const phone = await phoneContext.newPage();

    // Pod 127.0.0.1 okno „Dodaj telefon” nie pokazuje kodu QR, więc kod idzie z API, a adres jak z cameraPairingUrl.
    const { code } = await createPairingCodeByApi(request, token);
    await phone.goto(`/#/camera?code=${encodeURIComponent(code)}`);
    await expect(phone.getByText('Połączono z aplikacją')).toBeVisible();
    const cameras = await listCamerasByApi(request, token);
    expect(cameras).toHaveLength(1);
    const [camera] = cameras;
    if (camera === undefined) {
      throw new Error('No camera after pairing');
    }
    cameraId = camera.id;

    await page.goto('/#/settings');
    await expect(cameraSection(page).getByRole('listitem').filter({ hasText: 'Telefon' })).toHaveCount(1);
    await page.goto(matchUrl);
    await waitForKeypad(page);

    // Krok „Kalibracja” czyta zapisaną kalibrację tylko raz, przy pierwszym wejściu, więc zapis musi być wcześniej.
    await saveCalibrationByApi(request, token, cameraId, calibration);
    await showFrame(phone, frames.empty);
    await phone.getByRole('button', { name: 'Dalej' }).click();
    await phone.getByRole('button', { name: 'Włącz kamerę' }).click();
    await phone.getByRole('button', { name: 'Dalej' }).click();
    await expect(phone.getByRole('heading', { name: 'Kalibracja' })).toBeVisible();
    await phone.getByRole('button', { name: 'Zbieraj zdjęcia' }).click();
    await expect(phone.getByRole('heading', { name: 'Zdjęcia lotek' })).toBeVisible();
    await expect(phone.getByText('Mecz w trakcie')).toBeVisible({ timeout: 10_000 });
    await expect(phone.getByText('Rzuty z kamery idą do gry')).toBeVisible();

    const { currentPlayerId } = await getMatchByApi(request, token, match.id);
    const thrower = players.find((player) => player.id === currentPlayerId);
    if (thrower === undefined) {
      throw new Error(`Unknown thrower ${currentPlayerId}`);
    }

    // Obserwator bierze pustą tarczę za punkt odniesienia po 600 ms bez zmian, a aplikacja tego nie pokazuje.
    await page.waitForTimeout(1500);
    await showFrame(phone, frames.dart1);
    await expect(dartSlot(page, 1)).toContainText('T20');
    await expect(phone.getByText('Wysłane trafienia: 1')).toBeVisible();
    await expect(uncertainDart(page, 1)).toHaveCount(0);

    await showFrame(phone, frames.dart2);
    await expect(uncertainDart(phone, 2)).toBeVisible();
    await expect(uncertainDart(page, 2)).toBeVisible();
    await uncertainDart(page, 2).getByRole('button', { name: 'Pudło lub odbita' }).click();
    await expect(uncertainDart(phone, 2)).toBeHidden();
    await expect(phone.getByText('Lotka 2: wybrano Miss na innym urządzeniu.')).toBeVisible();

    await showFrame(phone, frames.dart3);
    await expect(uncertainDart(page, 3)).toBeVisible();
    await expect(uncertainDart(phone, 3)).toBeVisible();
    await uncertainDart(phone, 3).getByRole('button', { name: 'Pudło lub odbita' }).click();
    await expect(uncertainDart(page, 3)).toBeHidden();
    await expect(page.getByText('Lotka 3: wybrano Miss na innym urządzeniu.')).toBeVisible();

    const after = await getMatchByApi(request, token, match.id);
    expect(after.lastTurnThrows.map((entry) => entry.source)).toEqual(Array(3).fill(`${PHONE_HIT_SOURCE_PREFIX}${cameraId}`));
    expect(after.lastTurnThrows.map((entry) => entry.status)).toEqual(['confirmed', 'confirmed', 'confirmed']);
    expect(after.lastTurnThrows.map((entry) => entry.value)).toEqual([
      { segment: 20, multiplier: 3 },
      { segment: 0, multiplier: 0 },
      { segment: 0, multiplier: 0 },
    ]);
    expect(after.players.find((player) => player.id === thrower.id)?.remaining).toBe(241);
    await expect(playerRow(page, thrower.name).getByText('241', { exact: true })).toBeVisible();
    await expect(phone.getByText('Wysłane zdjęcia: 3')).toBeVisible();

    // Liczba „z rzutką” obejmuje tylko zakończone gry, więc tu jej nie sprawdzamy.
    await page.goto('/#/settings');
    await expect(cameraSection(page).getByRole('listitem').filter({ hasText: 'Telefon' })).toContainText(/Zdjęcia: 3 ·/);
  } finally {
    if (matchId !== null && abandonBy !== null) {
      await abandonMatchByApi(request, token, matchId, abandonBy);
    }
    if (cameraId !== null) {
      await disconnectCameraByApi(request, token, cameraId);
    }
    await phoneContext?.close();
  }
});
