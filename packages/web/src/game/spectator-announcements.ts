import type { DomainEvent, LegTurn, SpectatorLeg, SpectatorMatch } from '@autoscore/schema';

// Klucz tury w meczu. Tura z tym kluczem może się zmienić tylko po korekcie albo cofnięciu.
function turnKey(legIndex: number, turn: LegTurn): string {
  return `${legIndex}:${turn.playerId}:${turn.turnIndex}`;
}

function turnFingerprint(turn: LegTurn): string {
  return JSON.stringify([turn.darts, turn.points, turn.remainingAfter, turn.bust]);
}

interface KeyedTurn {
  readonly legIndex: number;
  readonly turn: LegTurn;
}

function closedTurns(legs: readonly SpectatorLeg[]): KeyedTurn[] {
  return legs.flatMap((leg) => leg.turns.map((turn) => ({ legIndex: leg.legIndex, turn })));
}

function turnEvent({ legIndex, turn }: KeyedTurn): DomainEvent | null {
  const base = { playerId: turn.playerId, legIndex, turnIndex: turn.turnIndex, darts: turn.darts };
  if (turn.remainingAfter === null) {
    return null;
  }
  if (turn.bust) {
    return turn.remainingAfter >= 2 ? { type: 'bust', ...base, remaining: turn.remainingAfter } : null;
  }
  return { type: 'turn_completed', ...base, total: turn.points, remaining: turn.remainingAfter };
}

// Rzutki gracza w legu do tej tury włącznie, jak dartsThrown w leg_won.
function dartsThrown(leg: SpectatorLeg, playerId: string): number {
  return leg.turns.filter((turn) => turn.playerId === playerId).reduce((sum, turn) => sum + turn.darts.length, 0);
}

// Zamykająca tura lega: ostatnia tura zwycięzcy z wynikiem 0 po niej.
function finishEvent(leg: SpectatorLeg, playerId: string, place: number | null): DomainEvent | null {
  const last = leg.turns.findLast((turn) => turn.playerId === playerId);
  if (last === undefined || last.bust || last.remainingAfter !== 0 || last.points < 2 || last.points > 170) {
    return null;
  }
  const base = { playerId, legIndex: leg.legIndex, checkout: last.points, dartsThrown: dartsThrown(leg, playerId) };
  return place === null ? { type: 'leg_won', ...base } : { type: 'player_finished', ...base, place };
}

// Zdarzenia domenowe do odczytu po nowym odpytaniu, tak jak ekran gry dostaje je z WebSocketa po rzutce.
// Bez poprzedniego stanu nic nie czytamy, więc kibic nie słyszy historii sprzed wejścia na stronę.
// Kilka nowych tur naraz (np. po przerwie w sieci) daje tylko ostatnią z nich i koniec lega albo gry, bez zaległej kolejki.
// Zmieniona albo zniknięta tura to korekta lub cofnięcie: nic nie czytamy, a nowy stan staje się punktem odniesienia.
export function spectatorAnnouncement(previous: SpectatorMatch | null, next: SpectatorMatch): DomainEvent[] {
  if (previous === null || previous.match.id !== next.match.id) {
    return [];
  }
  const before = new Map(closedTurns(previous.legs).map((entry) => [turnKey(entry.legIndex, entry.turn), turnFingerprint(entry.turn)]));
  const after = closedTurns(next.legs);
  const afterKeys = new Map(after.map((entry) => [turnKey(entry.legIndex, entry.turn), turnFingerprint(entry.turn)]));
  for (const [key, fingerprint] of before) {
    if (afterKeys.get(key) !== fingerprint) {
      return [];
    }
  }
  const fresh = after.filter((entry) => !before.has(turnKey(entry.legIndex, entry.turn)));
  const last = fresh.at(-1);
  if (last === undefined) {
    return [];
  }
  const events: DomainEvent[] = [];
  const turn = turnEvent(last);
  if (turn !== null) {
    events.push(turn);
  }

  // Leg wygrany od poprzedniego odpytania (mecz 1v1).
  const previousWinners = new Map(previous.legs.map((leg) => [leg.legIndex, leg.winnerId]));
  for (const leg of next.legs) {
    if (leg.winnerId !== null && previousWinners.get(leg.legIndex) == null) {
      const event = finishEvent(leg, leg.winnerId, null);
      if (event !== null) {
        events.push(event);
      }
    }
  }

  // Zabawa: gracz, który właśnie zajął miejsce.
  const placed = new Set(previous.placements.map((entry) => entry.playerId));
  const leg = next.legs.at(-1);
  for (const placement of next.placements) {
    if (!placed.has(placement.playerId) && leg !== undefined) {
      const event = finishEvent(leg, placement.playerId, placement.place);
      if (event !== null) {
        events.push(event);
      }
    }
  }

  if (next.match.winnerId !== null && previous.match.winnerId === null && next.type === 'match') {
    events.push({
      type: 'match_won',
      playerId: next.match.winnerId,
      legsWon: Object.fromEntries(next.match.players.map((player) => [player.id, player.legsWon ?? 0])),
    });
  }
  return events;
}
