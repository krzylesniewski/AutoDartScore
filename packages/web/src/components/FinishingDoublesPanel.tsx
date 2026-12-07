import type { FinishingDouble, FinishingDoubles, StatsFilter, StatsPeriod } from '@autoscore/schema';
import { useEffect, useState } from 'react';
import { getFinishingDoubles } from '../api/client';
import { requestKey } from '../api/request-key';
import { hitLabel } from '../game/hit-label';
import { pl } from '../i18n/pl';
import { WarningIcon } from './icons';

export interface FinishingDoublesPanelProps {
  filter: StatsFilter;
  period: StatsPeriod;
  playerId?: string; // bez gracza double wszystkich zapisanych graczy
  headingId: string;
  className: string; // wygląd karty zależy od ekranu: kafelek w rankingu, panel na karcie gracza
}

type Settled = { status: 'ready'; value: FinishingDoubles } | { status: 'error' };
type Result = { status: 'loading' } | Settled;

// Wszystkie double, którymi zamykano legi, od najczęstszego. Pasek za wierszem pokazuje liczbę względem pierwszego.
export function FinishingDoublesPanel({ filter, period, playerId, headingId, className }: FinishingDoublesPanelProps) {
  const key = requestKey(filter, period, playerId ?? '');
  const [settled, setSettled] = useState<{ key: string; result: Settled } | null>(null);
  const result: Result = settled?.key === key ? settled.result : { status: 'loading' };

  useEffect(() => {
    let cancelled = false;
    const key = requestKey(filter, period, playerId ?? '');
    getFinishingDoubles(filter, period, playerId).then(
      (value) => {
        if (!cancelled) {
          setSettled({ key, result: { status: 'ready', value } });
        }
      },
      () => {
        if (!cancelled) {
          setSettled({ key, result: { status: 'error' } });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [filter, period, playerId]);

  return (
    <section aria-labelledby={headingId} className={`@container ${className}`}>
      <div className="relative mb-2 flex items-baseline justify-between gap-3">
        <h2 id={headingId} className="font-display text-2xl leading-tight font-extrabold">
          {pl.finishingDoubles}
        </h2>
        {result.status === 'ready' && result.value.finishes > 0 && (
          <span className="text-[13px] text-(--color-text-muted)">{pl.finishingDoublesUnit(result.value.finishes)}</span>
        )}
      </div>
      {result.status === 'loading' && <p className="relative text-(--color-text-muted)">{pl.loading}</p>}
      {result.status === 'error' && (
        <p className="relative flex items-center gap-2 font-display text-xl text-(--color-text)">
          <WarningIcon className="text-(--color-accent)" />
          {pl.finishingDoublesFailed}
        </p>
      )}
      {result.status === 'ready' && result.value.doubles.length === 0 && (
        <p className="relative py-2 text-(--color-text-muted)">{pl.finishingDoublesEmpty}</p>
      )}
      {result.status === 'ready' && result.value.doubles.length > 0 && (
        <ol className="relative grid grid-cols-1 gap-x-5 gap-y-0.5 @lg:grid-cols-2">
          {result.value.doubles.map((double) => (
            <li key={double.segment}>
              <DoubleRow double={double} best={result.value.doubles[0]?.count ?? double.count} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// Najczęstszy double ma złotą etykietę i większą liczbę, więc kolor nie jest jedynym wyróżnieniem.
function DoubleRow({ double, best }: { double: FinishingDouble; best: number }) {
  const leader = double.count === best;
  return (
    <div data-leader={leader || undefined} className="relative flex min-h-12 items-center overflow-hidden rounded-(--radius-button) px-3">
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 left-0 bg-linear-to-r to-transparent ${leader ? 'from-(--color-accent-glow) opacity-55' : 'from-(--color-surface-soft)'}`}
        style={{ width: `${Math.round((double.count / best) * 100)}%` }}
      />
      <span className="relative flex min-w-0 flex-1 items-baseline justify-between gap-3">
        <span className={`font-display text-[22px] font-extrabold ${leader ? 'text-(--color-gold)' : 'text-(--color-text)'}`}>
          {hitLabel({ segment: double.segment, multiplier: 2 })}
        </span>
        <span
          className={`shrink-0 font-display leading-none tabular-nums ${leader ? 'text-[28px] font-black text-(--color-text)' : 'text-[22px] font-bold text-(--color-text-sub)'}`}
        >
          {pl.finishingDoublesTimes(double.count)}
        </span>
      </span>
    </div>
  );
}
