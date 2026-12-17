import {
  MAX_FINISHER_PLAYERS,
  MAX_SNIPER_PLAYERS,
  type BestOf,
  type CheckoutRange,
  type FinisherTarget,
  type MatchType,
  type PracticeMode,
  type SniperTarget,
  type StartingScore,
} from '@autoscore/schema';
import { moveItem } from './move-item';

// Stan formularza nowej gry. Gracze, pola Snajpera i zakończenia Finishera w kolejności gry. Wybór dopisuje na koniec, a strzałki przestawiają.
export interface GameSetup {
  readonly type: MatchType;
  readonly playerIds: readonly string[];
  readonly startingScore: StartingScore;
  readonly bestOf: BestOf;
  readonly practiceMode: PracticeMode;
  readonly checkoutRange: CheckoutRange;
  readonly sniperTargets: readonly SniperTarget[];
  readonly finisherTargets: readonly FinisherTarget[];
}

export const INITIAL_SETUP: GameSetup = {
  type: 'match',
  playerIds: [],
  startingScore: 301,
  bestOf: 1,
  practiceMode: 'free_run',
  checkoutRange: '2-50',
  sniperTargets: [],
  finisherTargets: [],
};

export const PLAYER_COUNT: Record<MatchType, { readonly min: number; readonly max: number }> = {
  match: { min: 2, max: 2 },
  casual: { min: 2, max: 4 },
  practice: { min: 1, max: 1 },
};

// Snajper i Finisher to treningi dla kilku graczy, z listą celów i ustawianą kolejnością rzucania.
export function isTargetPractice(setup: Pick<GameSetup, 'type' | 'practiceMode'>): boolean {
  return setup.type === 'practice' && (setup.practiceMode === 'sniper' || setup.practiceMode === 'finisher');
}

export function playerLimit(setup: Pick<GameSetup, 'type' | 'practiceMode'>): { min: number; max: number } {
  if (isTargetPractice(setup)) {
    return { min: 1, max: setup.practiceMode === 'finisher' ? MAX_FINISHER_PLAYERS : MAX_SNIPER_PLAYERS };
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
  // Serwer odrzuca przedział, pola i zakończenia w innych trybach treningu.
  if (setup.practiceMode === 'checkouts') {
    return { type: setup.type, playerIds, practiceMode: setup.practiceMode, checkoutRange: setup.checkoutRange };
  }
  // Mniej niż 2 cele też idą do walidacji, żeby schemat zablokował Start.
  if (setup.practiceMode === 'sniper') {
    return { type: setup.type, playerIds, practiceMode: setup.practiceMode, sniperTargets: [...setup.sniperTargets] };
  }
  if (setup.practiceMode === 'finisher') {
    return { type: setup.type, playerIds, practiceMode: setup.practiceMode, finisherTargets: [...setup.finisherTargets] };
  }
  return { type: setup.type, playerIds, practiceMode: setup.practiceMode };
}
