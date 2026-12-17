import { CreateMatchRequest, type MatchSnapshot } from '@autoscore/schema';

// Ci sami gracze w tej samej kolejności i te same zakończenia w tej samej kolejności.
export function finisherRematchRequest(state: Pick<MatchSnapshot, 'practiceMode' | 'players' | 'finisher'>): CreateMatchRequest | null {
  if (state.practiceMode !== 'finisher' || state.finisher === null) {
    return null;
  }
  const parsed = CreateMatchRequest.safeParse({
    type: 'practice',
    practiceMode: 'finisher',
    playerIds: state.players.map((player) => player.id),
    finisherTargets: [...state.finisher.targets],
  });
  return parsed.success ? parsed.data : null;
}
