import { expect, test, type APIRequestContext } from '@playwright/test';
import { createMatchByApi, createPlayerByApi, FINISHING_DARTS, loginByApi, postThrowsByApi } from './helpers/api';
import { uniqueName, useToken } from './helpers/session';

const VIEWPORT = { width: 1280, height: 800 } as const;

// Imię pierwszego gracza jest unikalne w bazie, więc wystarcza do znalezienia wiersza gry w historii.
async function finishedMatch(request: APIRequestContext, token: string): Promise<{ id: string; playerName: string }> {
  const [a, b] = await Promise.all([
    createPlayerByApi(request, token, uniqueName('A')),
    createPlayerByApi(request, token, uniqueName('B')),
  ]);
  const match = await createMatchByApi(request, token, [a.id, b.id]);
  await postThrowsByApi(request, token, match.id, FINISHING_DARTS);
  return { id: match.id, playerName: a.name };
}

test('Zamknij returns to the filtered history after a reload of the details', async ({ page, context, request }) => {
  await page.setViewportSize(VIEWPORT);
  const token = await loginByApi(request);
  await useToken(context, token);
  const match = await finishedMatch(request, token);

  await page.goto('/#/history');
  const filter = page.getByRole('button', { name: 'Mecze 1v1' });
  await filter.click();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: new RegExp(`^Szczegóły: .*${match.playerName}`) }).click();
  await expect(page).toHaveURL(new RegExp(`#/matches/${match.id}$`));

  const close = page.getByRole('link', { name: 'Zamknij', exact: true });
  await expect(close).toBeVisible();
  await page.reload();
  await close.click();
  await expect(page).toHaveURL(/#\/history$/);
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
});

test('Zamknij goes to the start screen when the game was opened by a direct link', async ({ page, context, request }) => {
  await page.setViewportSize(VIEWPORT);
  const token = await loginByApi(request);
  await useToken(context, token);
  const match = await finishedMatch(request, token);

  await page.goto(`/#/matches/${match.id}`);
  await page.getByRole('link', { name: 'Zamknij', exact: true }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Nowa gra' })).toBeVisible();
});
