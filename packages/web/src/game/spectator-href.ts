export const SPECTATOR_HREF = '#/spectator';

export function spectatorMatchHref(matchId: string): string {
  return `${SPECTATOR_HREF}/${encodeURIComponent(matchId)}`;
}
