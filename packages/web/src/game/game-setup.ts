import {
  MAX_SNIPER_PLAYERS,
  type BestOf,
  type CheckoutRange,
  type MatchType,
  type PracticeMode,
  type SniperTarget,
  type StartingScore,
} from '@autoscore/schema';
import { moveItem } from './move-item';

// Stan formularza nowej gry. Gracze i pola Snajpera w kolejności gry. Wybór dopisuje na koniec, a strzałki przestawiają.
export interface GameSetup {
  readonly type: MatchType;
  readonly playerIds: readonly string[];
  readonly startingScore: StartingScore;
  readonly bestOf: BestOf;
  readonly practiceMode: PracticeMode;
  readonly checkoutRange: CheckoutRange;
  readonly sniperTargets: readonly SniperTarget[];
}

export const INITIAL_SETUP: GameSetup = {
  type: 'match',
  playerIds: [],
  startingScore: 301,
  bestOf: 1,
  practiceMode: 'free_run',
  checkoutRange: '2-50',
  sniperTargets: [],
};

export const PLAYER_COUNT: Record<MatchType, { readonly min: number; readonly max: number }> = {
  match: { min: 2, max: 2 },
  casual: { min: 2, max: 4 },
  practice: { min: 1, max: 1 },
};

// Snajper to jedyny trening dla kilku graczy.
export function playerLimit(setup: Pick<GameSetup, 'type' | 'practiceMode'>): { min: number; max: number } {
  if (setup.type === 'practice' && setup.practiceMode === 'sniper') {
    return { min: 1, max: MAX_SNIPER_PLAYERS };
  }
  return PLAYER_COUNT[setup.type];
}

// Przy limicie 1 wybór zastępuje poprzedni. Przy większym limicie gracz ponad limit nie jest dodawany.
export function pickPlayer(setup: GameSetup, playerId: string): GameSetup {
  const { playerIds } = setup;
  if (playerIds.includes(playerId)) {
    return { ...setup, playerIds: playerIds.filter((id) => id !== playerId) };
  }
  const { max } = playerLimit(setup);
  if (max === 1) {
    return { ...setup, playerIds: [playerId] };
  }
  return playerIds.length < max ? { ...setup, playerIds: [...playerIds, playerId] } : setup;
}

// Nieznany gracz albo ruch poza listę zwraca ten sam stan.
export function movePlayer(setup: GameSetup, playerId: string, offset: -1 | 1): GameSetup {
  const playerIds = moveItem(setup.playerIds, setup.playerIds.indexOf(playerId), offset);
  return playerIds === setup.playerIds ? setup : { ...setup, playerIds };
}

// Zmiana typu przycina wybór do nowego limitu i zostawia najwcześniej wybranych.
export function changeType(setup: GameSetup, type: MatchType): GameSetup {
  return { ...setup, type, playerIds: setup.playerIds.slice(0, playerLimit({ type, practiceMode: setup.practiceMode }).max) };
}

// Zmiana trybu treningu przycina wybór tak samo jak zmiana typu.
export function changePracticeMode(setup: GameSetup, practiceMode: PracticeMode): GameSetup {
  return { ...setup, practiceMode, playerIds: setup.playerIds.slice(0, playerLimit({ type: setup.type, practiceMode }).max) };
}

export function createRequest(setup: GameSetup): unknown {
  const playerIds = [...setup.playerIds];
  if (setup.type === 'match') {
    return { type: setup.type, playerIds, startingScore: setup.startingScore, bestOf: setup.bestOf };
  }
  if (setup.type === 'casual') {
    return { type: setup.type, playerIds, startingScore: setup.startingScore };
  }
  // Serwer odrzuca przedział i pola w innych trybach treningu.
  if (setup.practiceMode === 'checkouts') {
    return { type: setup.type, playerIds, practiceMode: setup.practiceMode, checkoutRange: setup.checkoutRange };
  }
  // Mniej niż 2 pola też idą do walidacji, żeby schemat zablokował Start.
  if (setup.practiceMode === 'sniper') {
    return { type: setup.type, playerIds, practiceMode: setup.practiceMode, sniperTargets: [...setup.sniperTargets] };
  }
  return { type: setup.type, playerIds, practiceMode: setup.practiceMode };
}
