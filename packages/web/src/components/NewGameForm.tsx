import type { BestOf, CheckoutRange, FinisherTarget, PracticeMode, SniperTarget, StartingScore } from '@autoscore/schema';
import { useId, type ReactNode } from 'react';
import type { GameKind } from '../game/game-kind';
import { isTargetPractice, playerLimit, type GameSetup } from '../game/game-setup';
import { pl } from '../i18n/pl';
import { FinisherTargetPicker } from './FinisherTargetPicker';
import { GameTypeTiles } from './GameTypeTiles';
import { PlayerPicker, type PlayerList } from './PlayerPicker';
import { SniperTargetPicker } from './SniperTargetPicker';

const PRACTICE_MODES: readonly { value: PracticeMode; label: string }[] = [
  { value: 'free_run', label: pl.freeRun },
  { value: 'solo_501', label: pl.solo501 },
  { value: 'checkouts', label: pl.checkoutPractice },
  { value: 'sniper', label: pl.sniper },
  { value: 'finisher', label: pl.finisher },
];

const CHECKOUT_RANGES: readonly CheckoutRange[] = ['2-50', '51-100'];

const STARTING_SCORES: readonly StartingScore[] = [301, 501, 701];
const BEST_OF: readonly BestOf[] = [1, 3, 5];

const label = 'font-display text-(length:--text-label) font-bold uppercase tracking-[0.18em] text-(--color-text-muted)';

export interface NewGameFormProps {
  setup: GameSetup;
  players: PlayerList;
  onKindChange(kind: GameKind): void;
  onPlayerToggle(playerId: string): void;
  onStartingScoreChange(value: StartingScore): void;
  onBestOfChange(value: BestOf): void;
  onPracticeModeChange(value: PracticeMode): void;
  onCheckoutRangeChange(value: CheckoutRange): void;
  onSniperTargetsChange(targets: readonly SniperTarget[]): void;
  onFinisherTargetsChange(targets: readonly FinisherTarget[]): void;
  onNewPlayer(): void;
}

// Trening nie ma losowania. W Snajperze i Finisherze kolejność rzucania to kolejność listy w podsumowaniu, zmieniana strzałkami.
function hint(setup: GameSetup, valid: boolean): string {
  const count = setup.playerIds.length;
  if (count === 0) {
    return isTargetPractice(setup) ? pl.targetPracticePlayerCountHint : pl.playerCountHint[setup.type];
  }
  const selected = pl.playersSelected(count, playerLimit(setup).max);
  if (isTargetPractice(setup)) {
    return `${selected}${setup.practiceMode === 'finisher' ? pl.finisherOrderHint : pl.sniperOrderHint}`;
  }
  return valid && setup.type !== 'practice' ? `${selected}${pl.drawHint}` : selected;
}

export function NewGameForm(props: NewGameFormProps) {
  const { setup, players } = props;
  const { min, max } = playerLimit(setup);
  const count = setup.playerIds.length;

  return (
    // Odstęp 4 px z ujemnym marginesem mieści pierścień fokusu kafla przy krawędzi przewijanej kolumny.
    <div className="-m-1 flex shrink-0 flex-col gap-5.5 p-1 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
      <h1 className="font-display text-[clamp(2.5rem,4vw,4rem)] leading-[0.9] font-black tracking-[0.01em]">{pl.newGame}</h1>

      <GameTypeTiles kind={setup.type} onKindChange={props.onKindChange} />

      {/* Od xl lista graczy kurczy się, żeby ustawienia zmieściły się bez przewijania. Karta Snajpera albo Finishera się nie mieści,
          więc tam lista zostaje w pełnej wysokości, a przewija się kolumna, jak poniżej xl. */}
      <div className={isTargetPractice(setup) ? 'shrink-0' : 'contents'}>
        <PlayerPicker
          players={players}
          selectedIds={setup.playerIds}
          max={max}
          hint={hint(setup, count >= min && count <= max)}
          onToggle={props.onPlayerToggle}
          onNewPlayer={props.onNewPlayer}
        />
      </div>

      <div className="flex flex-col gap-5 lg:max-xl:rounded-(--radius-panel) lg:max-xl:bg-linear-to-b lg:max-xl:from-(--color-surface-raised) lg:max-xl:to-(--color-surface) lg:max-xl:p-7 lg:max-xl:shadow-(--shadow-panel) xl:flex-row xl:flex-wrap xl:gap-x-8 xl:gap-y-5">
        {setup.type !== 'practice' && (
          <Segmented legend={pl.startingScore} description={pl.startingScoreHint}>
            {STARTING_SCORES.map((value) => (
              <Segment key={value} selected={setup.startingScore === value} onSelect={() => props.onStartingScoreChange(value)}>
                {value}
              </Segment>
            ))}
          </Segmented>
        )}
        {setup.type === 'match' && (
          <Segmented legend={pl.bestOf} description={pl.bestOfHint}>
            {BEST_OF.map((value) => (
              <Segment key={value} selected={setup.bestOf === value} onSelect={() => props.onBestOfChange(value)}>
                {pl.bestOfOption(value)}
              </Segment>
            ))}
          </Segmented>
        )}
        {setup.type === 'practice' && (
          <Segmented legend={pl.practiceMode} description={pl.practiceModeHint} wide>
            {PRACTICE_MODES.map((option) => (
              <Segment
                key={option.value}
                selected={setup.practiceMode === option.value}
                onSelect={() => props.onPracticeModeChange(option.value)}
              >
                {option.label}
              </Segment>
            ))}
          </Segmented>
        )}
        {setup.type === 'practice' && setup.practiceMode === 'sniper' && (
          <SniperTargetPicker targets={setup.sniperTargets} onChange={props.onSniperTargetsChange} />
        )}
        {setup.type === 'practice' && setup.practiceMode === 'finisher' && (
          <FinisherTargetPicker targets={setup.finisherTargets} onChange={props.onFinisherTargetsChange} />
        )}
        {setup.type === 'practice' && setup.practiceMode === 'checkouts' && (
          <Segmented legend={pl.checkoutRange} description={pl.checkoutRangeHint}>
            {CHECKOUT_RANGES.map((value) => (
              <Segment key={value} selected={setup.checkoutRange === value} onSelect={() => props.onCheckoutRangeChange(value)}>
                {value}
              </Segment>
            ))}
          </Segmented>
        )}
      </div>
    </div>
  );
}

interface SegmentedProps {
  legend: string;
  description?: string;
  // Za dużo opcji na jeden rząd telefonu i na stałą szerokość grupy od xl.
  wide?: boolean;
  children: ReactNode;
}

// Opis stoi poza legend, żeby nazwą grupy została sama legenda.
function Segmented({ legend, description, wide = false, children }: SegmentedProps) {
  const id = useId();
  return (
    <fieldset
      aria-describedby={description ? id : undefined}
      className={`flex w-full max-w-full flex-col ${wide ? 'xl:w-auto' : 'xl:w-82.5'}`}
    >
      <legend className={`mb-2.5 ${label}`}>{legend}</legend>
      {description && (
        <p id={id} className="mb-2.5 text-[15px] text-(--color-text-muted) xl:hidden">
          {description}
        </p>
      )}
      <div className={wide ? 'sc-seg grid grid-cols-2 *:last:odd:col-span-2 sm:flex' : 'sc-seg'}>{children}</div>
    </fieldset>
  );
}

function Segment({ selected, onSelect, children }: { selected: boolean; onSelect(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className="h-12 flex-1 px-4 text-[22px] whitespace-nowrap lg:h-15 xl:h-13"
    >
      {children}
    </button>
  );
}
