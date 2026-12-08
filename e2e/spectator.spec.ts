import { expect, test } from '@playwright/test';
import { createMatchByApi, createPlayerByApi, loginByApi, postThrowsByApi } from './helpers/api';
import { expectNoHorizontalScroll } from './helpers/layout';
import { uniqueName } from './helpers/session';

// Kibic nie ma tokenu: krótki adres prowadzi do listy, a z niej do meczu z przebiegiem lega.
test('a spectator opens /spectator without a password and watches who threw what', async ({ page, request }) => {
  const token = await loginByApi(request);
  const [anna, bartek] = await Promise.all([
    createPlayerByApi(request, token, uniqueName('Kibic Anna')),
    createPlayerByApi(request, token, uniqueName('Kibic Bartek')),
  ]);
  const match = await createMatchByApi(request, token, [anna.id, bartek.id]);
  await postThrowsByApi(request, token, match.id, [
    { segment: 20, multiplier: 3 },
    { segment: 19, multiplier: 3 },
    { segment: 5, multiplier: 1 },
    { segment: 1, multiplier: 1 },
  ]);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/spectator');
  await expect(page).toHaveURL(/\/#\/spectator$/);
  await expect(page.getByLabel('Hasło')).toHaveCount(0);
  const card = page.getByRole('link', { name: new RegExp(anna.name) });
  await expect(card).toBeVisible();
  await card.click();

  await expect(page).toHaveURL(new RegExp(`#/spectator/${match.id}$`));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`${anna.name} kontra ${bartek.name}`);
  const rounds = page.getByRole('table', { name: 'Kto co rzucił' });
  await expect(rounds.getByText(/T20 · T19 · S5/)).toBeVisible();
  await expect(page.getByText('Na żywo')).toBeVisible();
  await expect(rounds.getByText('w trakcie')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Statystyki meczu' })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Następna rzutka pojawia się sama, bez przeładowania.
  await postThrowsByApi(request, token, match.id, [{ segment: 25, multiplier: 2 }]);
  await expect(rounds.getByText(/S1 · Bull/)).toBeVisible({ timeout: 10_000 });
});
