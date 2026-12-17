import type { Hit, MatchSnapshot } from '@autoscore/schema';
import { useId } from 'react';
import { currentTarget, targetNextUp, type TargetGameSession } from '../game/target-game';
import type { TargetGameTexts } from '../game/target-game-texts';
import { pl } from '../i18n/pl';
import { Avatar } from './Avatar';
import { CheckoutRoute } from './CheckoutRoute';
import { CornerRings } from './CornerRings';

const label = 'font-display text-(length:--text-label) font-semibold uppercase tracking-(--tracking-label) text-(--color-text-muted)';

export interface TargetGameCardProps {
  state: MatchSnapshot;
  session: TargetGameSession;
  texts: TargetGameTexts;
  route?: readonly Hit[] | null | undefined;
}

export function TargetGameCard({ state, session, texts, route = null }: TargetGameCardProps) {
  const id = useId();
  const target = currentTarget(session);
  const thrower = state.players.find((player) => player.id === state.currentPlayerId);
  const next = targetNextUp(state, session);
  const nextPlayer = next?.kind === 'player' ? state.players.find((player) => player.id === next.playerId) : undefined;
  const sentence = [
    texts.untilClosed(target),
    nextPlayer ? pl.sniperNextPlayer(nextPlayer.name) : null,
    next?.kind === 'target' ? texts.nextTarget(next.target) : null,
  ]
    .filter((part) => part !== null)
    .join(' ');
  // dvh w rozmiarze celu zostawia miejsce na przyciski na niskim ekranie laptopa.
  // overflow-hidden zeruje minimalną wysokość elementu flex, więc bez shrink-0 kolumna telefonu ściskałaby kartę.
  return (
    <section
      aria-labelledby={id}
      className="@container relative flex shrink-0 flex-col gap-3 overflow-hidden rounded-(--radius-panel) border-(length:--border-width) border-(--color-accent) bg-linear-to-b from-(--color-surface-raised) to-(--color-surface) px-4 py-3 shadow-(--shadow-panel) sm:px-6 sm:py-4 lg:px-7 lg:py-5"
    >
      <CornerRings className="-top-20 -right-20 size-60 lg:-top-30 lg:-right-30 lg:size-105" />
      <div className="flex items-start gap-3 lg:gap-5">
        <div className="relative flex min-w-0 flex-1 flex-col gap-1.5 lg:gap-2.5">
          <h2 id={id} className={label}>
            {texts.targetNumber(session.targetIndex + 1, session.targets.length)}
          </h2>
          <p className="font-display text-[clamp(56px,min(20cqi,14dvh),150px)] leading-[0.85] font-extrabold tabular-nums">{target}</p>
          {thrower && (
            <p className="flex min-w-0 items-center gap-2.5 font-display text-xl leading-tight font-bold lg:text-[26px]">
              <Avatar name={thrower.name} avatar={thrower.avatar} color={thrower.color} size="current" current />
              <span className="min-w-0 break-words">{pl.sniperPlayerThrows(thrower.name)}</span>
            </p>
          )}
          <p className="text-[15px] leading-snug text-(--color-text-sub) lg:text-lg">{sentence}</p>
        </div>
        <div className="relative flex shrink-0 flex-col items-end gap-1 text-right">
          <span className={`${label} max-w-24 lg:max-w-40`}>{texts.counter}</span>
          <span className="font-display text-[clamp(44px,13cqi,112px)] leading-none font-extrabold tabular-nums">
            {session.currentTries}
          </span>
        </div>
      </div>
      {route && <CheckoutRoute route={route} layout="row" />}
    </section>
  );
}
