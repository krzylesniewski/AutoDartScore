import { z } from 'zod';
import { Hit } from './hit.js';
import { LegTurn } from './match-api.js';
import { CasualPlacement, DARTS_PER_TURN, LegsToWin, MatchType, StartingScore } from './match.js';
import { PlayerId } from './player.js';
import { MatchSummary } from './stats.js';
import { PublicMatch, PublicMatchPlayer } from './tournament-public.js';

// Tryb kibica: otwarty podgląd gier w trakcie, bez tokenu. Treningi nie są pokazywane.
export const SpectatorMatchType = MatchType.exclude(['practice']);
export type SpectatorMatchType = z.infer<typeof SpectatorMatchType>;

// Gra znika z listy po tylu minutach bez wpisu w logu, bo ktoś mógł jej nie zakończyć.
export const SPECTATOR_IDLE_MINUTES = 60;
// Tyle minut po zakończeniu widok meczu jest jeszcze dostępny, żeby kibic zobaczył rzutkę kończącą.
export const SPECTATOR_FINISHED_MINUTES = 15;

export const SpectatorListItem = z.object({
  id: z.string().min(1),
  type: SpectatorMatchType,
  startingScore: StartingScore,
  legsToWin: LegsToWin.nullable(), // tylko w meczu 1v1
  startedAt: z.iso.datetime().nullable(), // null, dopóki nie padła pierwsza rzutka
  lastActivityAt: z.iso.datetime(), // ostatni wpis w logu albo utworzenie gry
  currentPlayerId: PlayerId.nullable(),
  legIndex: z.int().min(0),
  tournamentLabel: z.string().min(1).nullable(), // np. „Finał”, null poza turniejem
  players: z.array(PublicMatchPlayer).min(2).max(4), // w kolejności rzucania z utworzenia gry
  placements: z.array(CasualPlacement), // tylko w zabawie: gracze, którzy już zamknęli leg
});
export type SpectatorListItem = z.infer<typeof SpectatorListItem>;

export const SpectatorList = z.object({
  matches: z.array(SpectatorListItem), // najświeższa aktywność pierwsza
});
export type SpectatorList = z.infer<typeof SpectatorList>;

// Leg z zamkniętymi turami. W zabawie zawsze jeden leg, bez zwycięzcy (wynik to placements).
export const SpectatorLeg = z.object({
  legIndex: z.int().min(0),
  winnerId: PlayerId.nullable(),
  turns: z.array(LegTurn), // w kolejności rzutów, otwarta tura bieżącego lega jest w currentDarts
});
export type SpectatorLeg = z.infer<typeof SpectatorLeg>;

export const SpectatorMatch = z.object({
  type: SpectatorMatchType,
  tournamentLabel: z.string().min(1).nullable(),
  match: PublicMatch,
  placements: z.array(CasualPlacement),
  legIndex: z.int().min(0), // bieżący leg, po końcu gry ostatni
  currentDarts: z.array(Hit).max(DARTS_PER_TURN - 1), // rzutki otwartej tury gracza currentPlayerId
  legs: z.array(SpectatorLeg).min(1), // od lega 0 do bieżącego
  summary: MatchSummary,
});
export type SpectatorMatch = z.infer<typeof SpectatorMatch>;
