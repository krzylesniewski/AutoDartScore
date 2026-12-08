import {
  SPECTATOR_FINISHED_MINUTES,
  SPECTATOR_IDLE_MINUTES,
  type MatchSnapshot,
  type SpectatorLeg,
  type SpectatorList,
  type SpectatorListItem,
  type SpectatorMatch,
} from '@autoscore/schema';
import { HttpError } from './errors.js';
import type { MatchService } from './match-service.js';
import { publicMatch, publicMatchPlayer } from './public/redact.js';
import type { StatsService } from './stats-service.js';

// Odczyty trybu kibica bez tokenu: gry w trakcie i ich przebieg. Treningi zostają prywatne.
export interface SpectatorService {
  list(): Promise<SpectatorList>;
  match(matchId: string): Promise<SpectatorMatch>;
}

interface Dependencies {
  readonly matches: Pick<MatchService, 'list' | 'get'>;
  readonly stats: Pick<StatsService, 'matchSummary' | 'matchLegs'>;
  readonly now: () => number;
}

const MINUTE_MS = 60_000;
export const SPECTATOR_IDLE_MS = SPECTATOR_IDLE_MINUTES * MINUTE_MS;
export const SPECTATOR_FINISHED_MS = SPECTATOR_FINISHED_MINUTES * MINUTE_MS;
// Lista przechodzi przez wszystkie gry, więc kilka telefonów odpytujących co 5 s dostaje tę samą odpowiedź przez 2 s.
export const SPECTATOR_LIST_TTL_MS = 2000;

// Bez powodu, żeby trening, porzucona, dawno zakończona i nieznana gra dawały tę samą odpowiedź.
function hidden(): HttpError {
  return new HttpError(404, 'not_found', 'Not found');
}

function isWatchable(type: MatchSnapshot['type']): type is SpectatorListItem['type'] {
  return type !== 'practice';
}

function startingScore(snapshot: MatchSnapshot): SpectatorListItem['startingScore'] {
  const score = snapshot.startingScore;
  if (score !== 301 && score !== 501 && score !== 701) {
    throw new Error(`Corrupt match ${snapshot.id}: starting score ${score} in a ${snapshot.type}`);
  }
  return score;
}

function listItem(snapshot: MatchSnapshot, type: SpectatorListItem['type'], lastActivityAt: string): SpectatorListItem {
  return {
    id: snapshot.id,
    type,
    startingScore: startingScore(snapshot),
    legsToWin: snapshot.legsToWin,
    startedAt: snapshot.startedAt,
    lastActivityAt,
    currentPlayerId: snapshot.currentPlayerId,
    legIndex: snapshot.legIndex,
    tournamentLabel: snapshot.tournament?.label ?? null,
    players: snapshot.players.map(publicMatchPlayer),
    placements: snapshot.placements,
  };
}

export function createSpectatorService({ matches, stats, now }: Dependencies): SpectatorService {
  let cachedList: { readonly body: SpectatorList; readonly expiresAt: number } | null = null;

  async function snapshotOf(matchId: string): Promise<MatchSnapshot> {
    try {
      return await matches.get(matchId);
    } catch (error) {
      if (error instanceof HttpError && error.statusCode === 404) {
        throw hidden();
      }
      throw error;
    }
  }

  async function legsOf(snapshot: MatchSnapshot): Promise<SpectatorLeg[]> {
    if (snapshot.type === 'match') {
      const { legs } = await stats.matchLegs(snapshot.id);
      return legs.map((leg) => ({ legIndex: leg.legIndex, winnerId: leg.winnerId, turns: leg.turns }));
    }
    // Zabawa to jeden leg, a jego zamknięte tury są w stanie gry.
    return [{ legIndex: snapshot.legIndex, winnerId: null, turns: snapshot.legTurns }];
  }

  return {
    async list() {
      const at = now();
      if (cachedList !== null && cachedList.expiresAt > at) {
        return cachedList.body;
      }
      const items: SpectatorListItem[] = [];
      // Lista gier jest już posortowana od najświeższej aktywności. Stan gry tylko dla tych kilku w trakcie.
      for (const item of await matches.list({ status: 'unfinished' })) {
        if (!isWatchable(item.type) || item.status !== 'in_progress' || at - Date.parse(item.updatedAt) > SPECTATOR_IDLE_MS) {
          continue;
        }
        items.push(listItem(await matches.get(item.id), item.type, item.updatedAt));
      }
      const body = { matches: items };
      cachedList = { body, expiresAt: at + SPECTATOR_LIST_TTL_MS };
      return body;
    },

    async match(matchId) {
      const snapshot = await snapshotOf(matchId);
      if (!isWatchable(snapshot.type)) {
        throw hidden();
      }
      const at = now();
      // Bez limitu bezczynności: kto ma już link do meczu, widzi go dalej, bo gra może wrócić po dłuższej przerwie.
      const live = snapshot.status === 'in_progress';
      const justFinished =
        snapshot.status === 'finished' && snapshot.finishedAt !== null && at - Date.parse(snapshot.finishedAt) <= SPECTATOR_FINISHED_MS;
      if (!live && !justFinished) {
        throw hidden();
      }
      return {
        type: snapshot.type,
        tournamentLabel: snapshot.tournament?.label ?? null,
        match: publicMatch(snapshot),
        placements: snapshot.placements,
        legIndex: snapshot.legIndex,
        currentDarts: snapshot.currentDarts,
        legs: await legsOf(snapshot),
        summary: await stats.matchSummary(snapshot.id),
      };
    },
  };
}
