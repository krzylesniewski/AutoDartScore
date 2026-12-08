import { hitPoints } from '@autoscore/engine';
import type { Hit, LegTurn } from '@autoscore/schema';

export interface SpectatorCell {
  readonly darts: readonly Hit[];
  readonly points: number; // 0 przy buście, w otwartej turze suma rzuconych dotąd rzutek
  readonly remainingAfter: number | null; // null w otwartej turze, bo tura jeszcze się nie rozliczyła
  readonly bust: boolean;
  readonly checkout: boolean; // tura zamknęła leg
  readonly open: boolean; // tura, która właśnie trwa
}

export interface SpectatorRound {
  readonly round: number; // od 1
  readonly cells: readonly (SpectatorCell | null)[]; // w kolejności playerIds, null gdy gracz nie rzucał w tej kolejce
}

export interface OpenTurn {
  readonly playerId: string;
  readonly darts: readonly Hit[];
}

// Kolejka to n-ta tura gracza w legu, więc gracz, który w zabawie już skończył, ma po prostu puste komórki.
// Najnowsza kolejka idzie na górę: na telefonie i na TV ostatnia tura jest widoczna bez przewijania.
export function spectatorRounds(turns: readonly LegTurn[], playerIds: readonly string[], open: OpenTurn | null): SpectatorRound[] {
  const columns = new Map(playerIds.map((playerId, index) => [playerId, index]));
  const counts = playerIds.map(() => 0);
  const rounds: (SpectatorCell | null)[][] = [];

  function place(playerId: string, cell: SpectatorCell): void {
    const column = columns.get(playerId);
    if (column === undefined) {
      return;
    }
    const roundIndex = counts[column] ?? 0;
    counts[column] = roundIndex + 1;
    const row = (rounds[roundIndex] ??= playerIds.map(() => null));
    row[column] = cell;
  }

  for (const turn of turns) {
    place(turn.playerId, {
      darts: turn.darts,
      points: turn.points,
      remainingAfter: turn.remainingAfter,
      bust: turn.bust,
      checkout: !turn.bust && turn.remainingAfter === 0,
      open: false,
    });
  }
  if (open !== null && open.darts.length > 0) {
    const points = open.darts.reduce((sum, dart) => sum + hitPoints(dart), 0);
    place(open.playerId, { darts: open.darts, points, remainingAfter: null, bust: false, checkout: false, open: true });
  }
  return rounds.map((cells, index) => ({ round: index + 1, cells })).reverse();
}

// Najwyższa tura gracza ze wszystkich zamkniętych tur, bez bustów. null, gdy gracz jeszcze nie rzucał.
export function highestTurn(turns: readonly LegTurn[], playerId: string): number | null {
  let best: number | null = null;
  for (const turn of turns) {
    if (turn.playerId === playerId && !turn.bust && (best === null || turn.points > best)) {
      best = turn.points;
    }
  }
  return best;
}
