import type { PublicMatchPlayer, SpectatorLeg } from '@autoscore/schema';
import { useId } from 'react';
import { avatarColorVar } from '../game/avatar-color';
import { remainingSeries } from '../game/spectator-rounds';
import { pl } from '../i18n/pl';

export interface SpectatorProgressChartProps {
  leg: SpectatorLeg;
  players: readonly PublicMatchPlayer[];
  startingScore: number;
}

const WIDTH = 300;
const TOP = 10;
const BOTTOM = 150;
const LEFT = 24;
const PLOT_RIGHT = 220; // za ostatnim punktem zostaje miejsce na podpis z imieniem
const LABEL_GAP = 15;
// Każdy gracz ma inny styl linii, więc wykres da się czytać bez rozróżniania kolorów.
const DASHES = [undefined, '7 5', '2 4', '10 4 2 4'] as const;

function y(value: number, start: number): number {
  return TOP + (1 - value / start) * (BOTTOM - TOP);
}

// Podpisy na końcu linii rozsunięte w pionie, żeby gracze z podobnym wynikiem na siebie nie nachodzili.
function labelPositions(ends: readonly number[]): number[] {
  const order = ends.map((end, index) => ({ end, index })).sort((a, b) => a.end - b.end);
  const placed: number[] = new Array<number>(ends.length).fill(0);
  let previous = -Infinity;
  for (const { end, index } of order) {
    const at = Math.max(end, previous + LABEL_GAP);
    placed[index] = at;
    previous = at;
  }
  return placed;
}

// Pozostały wynik każdego gracza po kolejnych kolejkach lega, z zamkniętych tur.
export function SpectatorProgressChart({ leg, players, startingScore }: SpectatorProgressChartProps) {
  const titleId = useId();
  const series = remainingSeries(
    leg.turns,
    players.map((player) => player.id),
    startingScore,
  );
  const rounds = Math.max(1, ...series.map((line) => line.points.length - 1));
  const step = (PLOT_RIGHT - LEFT) / rounds;
  const ends = series.map((line) => y(line.points.at(-1) ?? startingScore, startingScore));
  const labels = labelPositions(ends);
  const description = series
    .map((line, index) => pl.spectatorProgressLine(players[index]?.name ?? '', startingScore, line.points.at(-1) ?? startingScore))
    .join(', ');
  const legend = players.map((player, index) => `${pl.spectatorLineStyles[index] ?? ''}: ${player.name}`);

  return (
    <section aria-labelledby={titleId} className="sc-panel min-w-0 gap-2 p-4 lg:px-4.5">
      <h2 id={titleId} className="font-display text-2xl leading-tight font-extrabold">
        {pl.spectatorProgress}
      </h2>
      <svg
        role="img"
        aria-label={pl.spectatorProgressSr(leg.legIndex + 1, description)}
        viewBox={`0 0 ${WIDTH} 172`}
        className="h-auto w-full font-display"
      >
        <line x1={LEFT} y1={BOTTOM} x2={WIDTH - 10} y2={BOTTOM} stroke="var(--color-border)" />
        <line x1={LEFT} y1={TOP} x2={WIDTH - 10} y2={TOP} stroke="var(--color-border)" strokeDasharray="3 4" />
        <text x={0} y={TOP + 4} fill="var(--color-text-muted)" fontSize={11}>
          {startingScore}
        </text>
        <text x={10} y={BOTTOM + 4} fill="var(--color-text-muted)" fontSize={11}>
          0
        </text>
        {series.map((line, index) => {
          const player = players[index];
          const color = player === undefined ? 'var(--color-text)' : avatarColorVar(player.color);
          const points = line.points.map((value, round) => `${LEFT + round * step},${y(value, startingScore)}`).join(' ');
          const lastX = LEFT + (line.points.length - 1) * step;
          return (
            <g key={line.playerId}>
              <polyline
                points={points}
                fill="none"
                stroke={color}
                strokeWidth={3}
                strokeDasharray={DASHES[index]}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <circle cx={lastX} cy={ends[index]} r={4} fill={color} />
              <text x={lastX + 8} y={(labels[index] ?? 0) + 4} fill="var(--color-text)" fontSize={14} fontWeight={700}>
                {player?.name} {line.points.at(-1)}
              </text>
            </g>
          );
        })}
        <text x={(LEFT + PLOT_RIGHT) / 2} y={168} fill="var(--color-text-muted)" fontSize={11} textAnchor="middle">
          {pl.spectatorProgressRounds(rounds)}
        </text>
      </svg>
      <p className="text-[13px] text-(--color-text-muted)">{pl.spectatorLegend(legend)}</p>
    </section>
  );
}
