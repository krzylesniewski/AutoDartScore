import { CreateMatchRequest, type MatchSnapshot } from '@autoscore/schema';

// Ci sami gracze w tej samej kolejności i te same pola w tej samej kolejności.
export function sniperRematchRequest(state: Pick<MatchSnapshot, 'practiceMode' | 'players' | 'sniper'>): CreateMatchRequest | null {
  if (state.practiceMode !== 'sniper' || state.sniper === null) {
    return null;
  }
  const parsed = CreateMatchRequest.safeParse({
    type: 'practice',
    practiceMode: 'sniper',
    playerIds: state.players.map((player) => player.id),
    sniperTargets: state.sniper.targets.map(({ segment, multiplier }) => ({ segment, multiplier })),
  });
  return parsed.success ? parsed.data : null;
}
