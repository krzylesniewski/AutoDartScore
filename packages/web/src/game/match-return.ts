export const HOME_HREF = '#/';
export const MATCH_RETURN_STORAGE_KEY = 'autoscore.matchReturn';

// Adres gry jest odrzucany, żeby wyjście z gry nie otwierało gry.
export function readMatchReturnHref(): string {
  try {
    const href = sessionStorage.getItem(MATCH_RETURN_STORAGE_KEY);
    return href !== null && href.startsWith('#/') && !href.startsWith('#/matches/') ? href : HOME_HREF;
  } catch {
    return HOME_HREF;
  }
}

export function writeMatchReturnHref(href: string): void {
  try {
    sessionStorage.setItem(MATCH_RETURN_STORAGE_KEY, href);
  } catch {
    // Bez zapisu wyjście z gry prowadzi na ekran startowy.
  }
}
