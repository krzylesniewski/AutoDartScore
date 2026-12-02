import { hitPoints } from '@autoscore/engine';
import { DARTS_PER_TURN, type Hit, type MatchSnapshot, type ReviewedThrow } from '@autoscore/schema';
import type { LastTurn } from '../api/use-match';
import { hitLabel } from '../game/hit-label';
import { reviewTurn } from '../game/review-turn';
import { pl } from '../i18n/pl';
import { BustIcon, TargetIcon, WarningIcon } from './icons';

export interface TurnPanelProps {
  state: MatchSnapshot;
  lastTurn: LastTurn | null;
  onOpenPending?: (throwId: string) => void;
}

const section = '@container flex h-[60px] shrink-0 gap-1.5 lg:h-[120px] lg:gap-(--space-5)';
const slots = 'grid min-w-0 flex-1 grid-cols-3 gap-1.5 lg:gap-(--space-5)';
const totalColumn = 'flex w-[78px] shrink-0 flex-col items-end justify-center lg:w-[150px]';
const totalLabel = 'max-w-full truncate text-[13px] leading-tight text-(--color-text-muted) lg:text-[15px]';
const dartText = 'font-display text-[clamp(22px,7cqi,30px)] leading-none font-extrabold lg:text-[clamp(36px,5.6cqi,56px)]';
const dartNote = 'text-[11px] leading-none text-(--color-text-muted) lg:text-sm';

// Stała wysokość w każdym stanie, bo od lg klawiatura stoi tuż pod panelem i nie może skakać.
export function TurnPanel({ state, lastTurn, onOpenPending }: TurnPanelProps) {
  if (state.awaitingReview) {
    return <ReviewTurn state={state} onOpenPending={onOpenPending} />;
  }

  // Pusta tura zaraz po zamknięciu pokazuje ostatnią turę, dopóki nie przyjdzie kolejna zmiana stanu.
  const shown = state.currentDarts.length === 0 && lastTurn?.eventSeq === state.eventSeq ? lastTurn : null;
  const darts: readonly Hit[] = shown ? shown.darts : state.currentDarts;
  const shownName = shown ? state.players.find((player) => player.id === shown.playerId)?.name : undefined;
  const thrower = state.finished ? undefined : state.players.find((player) => player.id === state.currentPlayerId);
  const waitingIndex = thrower && !shown ? darts.length : -1;
  const total = shown?.total ?? darts.reduce((sum, dart) => sum + hitPoints(dart), 0);

  return (
    <section className={section}>
      <ol className={`${slots} ${shown ? 'opacity-50' : ''}`}>
        {Array.from({ length: DARTS_PER_TURN }, (_, index) => (
          <DartSlot key={index} index={index} dart={darts[index]} waiting={index === waitingIndex} />
        ))}
      </ol>
      <div className={totalColumn}>
        <span className={totalLabel}>{shownName ?? pl.thisTurn}</span>
        {shown?.bust ? (
          <span className="flex items-center gap-1 font-display text-[22px] leading-none font-extrabold lg:gap-2 lg:text-[clamp(32px,4.4cqi,44px)]">
            <BustIcon className="text-(--color-accent)" />
            {pl.bust}
          </span>
        ) : (
          <span className="font-display text-[38px] leading-none font-extrabold tabular-nums lg:text-[clamp(48px,7.2cqi,72px)]">
            {total}
          </span>
        )}
      </div>
    </section>
  );
}

// Tura z rzutką do weryfikacji: sloty z rzutek ostatniej tury, bo currentDarts ma tylko policzone, a suma czeka na rozstrzygnięcie.
function ReviewTurn({ state, onOpenPending }: { state: MatchSnapshot; onOpenPending: ((throwId: string) => void) | undefined }) {
  const entries = state.lastTurnThrows;
  const waitingIndex = state.finished || reviewTurn(state).closed ? -1 : entries.length;

  return (
    <section className={section}>
      <ol className={slots}>
        {Array.from({ length: DARTS_PER_TURN }, (_, index) => {
          const entry = entries[index];
          return entry ? (
            <ReviewSlot key={index} index={index} entry={entry} onOpen={onOpenPending} />
          ) : (
            <DartSlot key={index} index={index} dart={undefined} waiting={index === waitingIndex} />
          );
        })}
      </ol>
      <div className={totalColumn}>
        <span className={totalLabel}>{pl.thisTurn}</span>
        <span className="flex items-center gap-1 text-right font-display text-[18px] leading-none font-extrabold lg:gap-2 lg:text-[clamp(28px,4cqi,40px)]">
          <WarningIcon className="shrink-0 text-(--color-accent)" />
          {pl.turnWaiting}
        </span>
      </div>
    </section>
  );
}

function ReviewSlot({ index, entry, onOpen }: { index: number; entry: ReviewedThrow; onOpen: ((throwId: string) => void) | undefined }) {
  const label = pl.dartSlot(index + 1);
  if (entry.status === 'pending') {
    return (
      <li aria-label={label} className="flex min-w-0">
        <button
          type="button"
          onClick={() => onOpen?.(entry.id)}
          className="sc-slot sc-slot--pending w-full cursor-pointer overflow-hidden px-1 text-(--color-text)"
        >
          <span className={dartText}>{hitLabel(entry.value)}</span>
          {/* Poniżej lg slot ma około 90 px, więc ikona płynie z tekstem w węższym kroju i „potwierdzenia” mieści się w drugim wierszu. */}
          <span className="sc-slot__flag max-w-full text-center leading-tight max-lg:block max-lg:font-display max-lg:text-[12px]">
            <WarningIcon className="inline shrink-0 align-[-0.125em] text-(--color-accent) max-lg:mr-0.5" />
            {pl.pendingDart}
          </span>
        </button>
      </li>
    );
  }

  return (
    <li aria-label={label} className="sc-slot sc-slot--filled">
      <span className={dartText}>{hitLabel(entry.value)}</span>
      <span className={dartNote}>{entry.scoring === 'waiting' ? pl.waitingBehindPending : hitPoints(entry.value)}</span>
    </li>
  );
}

function DartSlot({ index, dart, waiting }: { index: number; dart: Hit | undefined; waiting: boolean }) {
  const label = pl.dartSlot(index + 1);
  if (dart) {
    return (
      <li aria-label={label} className="sc-slot sc-slot--filled">
        <span className={dartText}>{hitLabel(dart)}</span>
        <span className={dartNote}>{hitPoints(dart)}</span>
      </li>
    );
  }

  if (waiting) {
    return (
      <li aria-label={label} className="sc-slot sc-slot--active px-1 text-center 2xl:flex-row 2xl:gap-(--space-5)">
        <TargetIcon className="text-lg text-(--color-accent) lg:text-[32px] 2xl:text-[40px]" />
        <span className="text-[13px] leading-tight text-(--color-text-sub) lg:text-[15px] 2xl:text-[17px]">{pl.waitingForDart}</span>
      </li>
    );
  }

  return (
    <li aria-label={label} className="sc-slot">
      <span className="text-[13px] leading-tight text-(--color-text-muted) lg:text-[15px]">{label}</span>
    </li>
  );
}
