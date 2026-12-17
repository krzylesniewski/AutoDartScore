import type { MatchSnapshot } from '@autoscore/schema';
import { useEffect, useId, useRef, useState, type Ref } from 'react';
import { canAbandon } from '../game/can-abandon';
import { canEndPractice } from '../game/can-end-practice';
import { matchLengthLabel } from '../game/match-length-label';
import { pl } from '../i18n/pl';
import { AppMark } from './AppMark';
import { EffectsToggle } from './EffectsToggle';
import { HomeLink } from './HomeLink';
import { FlagIcon, MoreIcon, PauseIcon, StopIcon } from './icons';
import { LegClock } from './LegClock';
import { VoiceToggle } from './VoiceToggle';

export interface MatchHeaderProps {
  state: MatchSnapshot | null;
  voiceEnabled: boolean;
  onVoiceChange(next: boolean): void;
  effectsEnabled: boolean;
  onEffectsChange(next: boolean): void;
  onAbandon?: () => void;
  onResume?: () => void;
  onEndPractice?: () => void;
  // Pozycja „Do weryfikacji”. Bez tego propsa menu jej nie ma.
  onFlag?: (() => void) | undefined;
  // Przycisk „Tury” poniżej lg. Bez tego propsa nagłówek go nie ma.
  turns?: TurnsToggle | undefined;
  // Ref przycisku „Tury” osobno od turns, bo react-hooks/refs uznaje każdy odczyt obiektu z refem za odczyt refa w renderze.
  turnsButtonRef?: Ref<HTMLButtonElement> | undefined;
}

export interface TurnsToggle {
  open: boolean;
  controls: string;
  onToggle(): void;
}

const meta = 'font-display font-semibold whitespace-nowrap text-(--color-text-sub)';
const statusPill =
  'sc-status shrink-0 font-display font-semibold whitespace-nowrap max-lg:gap-1.5 max-lg:px-2.5 max-lg:py-1.5 max-lg:text-[13px]';
const menuButton = 'sc-btn h-12 w-full shrink-0 justify-start whitespace-nowrap';
const card = 'rounded-(--radius-card) bg-(--color-surface-raised) p-3 shadow-(--shadow-panel)';
const popover =
  'flex flex-col gap-2 lg:absolute lg:top-full lg:right-(--space-page) lg:min-w-60 lg:rounded-(--radius-card) lg:bg-(--color-surface-raised) lg:p-3 lg:shadow-(--shadow-panel)';

// Jeden DOM na wszystkie szerokości: układ zmieniają tylko klasy, więc każdy tekst i przycisk istnieje raz.
// Od lg panel i blok tytułu mają display: contents, a ich dzieci stają w jednym wierszu paska.
// Poniżej lg panel jest rozwijaną kartą pod paskiem, a blok tytułu dwoma wierszami obok znaku.
// Do weryfikacji, Porzuć mecz i Zakończ trening są od lg w osobnej karcie pod przyciskiem menu.
export function MatchHeader({
  state,
  voiceEnabled,
  onVoiceChange,
  effectsEnabled,
  onEffectsChange,
  onAbandon,
  onResume,
  onEndPractice,
  onFlag,
  turns,
  turnsButtonRef,
}: MatchHeaderProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const abandonable = state !== null && canAbandon(state);
  const endable = state !== null && canEndPractice(state);
  const actions = abandonable || endable || onFlag !== undefined;
  // Trening końcówek nie ma kolejek, a zegar stałby na 0:00, bo serwer nie podaje legStartedAt.
  const legShown = state !== null && !state.finished && state.practiceMode !== 'checkouts';

  useEffect(() => {
    if (!open) {
      return;
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        setOpen(false);
        toggleRef.current?.focus();
      }
    }
    // Klik poza menu zamyka je bez przenoszenia fokusu, żeby kliknięta kontrolka go dostała.
    function onPointerDown(event: PointerEvent): void {
      const target = event.target;
      if (target instanceof Node && !panelRef.current?.contains(target) && !toggleRef.current?.contains(target)) {
        setOpen(false);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  // Pozycja menu znika razem z menu, więc fokus idzie najpierw na przycisk menu. Okno otwarte przez akcję oddaje go właśnie tam.
  function closeAfter(action: (() => void) | undefined): () => void {
    return () => {
      toggleRef.current?.focus();
      action?.();
      setOpen(false);
    };
  }

  // Otwarte menu musi przykryć dok klawiatury (sticky z-10) i baner od lg (z-20), które stoją dalej w DOM.
  // Okna dialogowe leżą w top layer, więc przykrywają pasek bez względu na jego z-index.
  // Akcja menu zamyka menu w tym samym kliknięciu, w którym otwiera okno dialogowe.
  return (
    <header className={`sc-appbar relative ${open ? 'z-30' : 'z-10'} shrink-0 max-lg:h-12 max-lg:gap-2.5 max-lg:px-4 lg:h-17`}>
      {/* Poniżej lg link ma 44 px, a ujemny margines zostawia mu w układzie 26 px znaku. Z prawej jest węższy, żeby pierścień fokusu nie dotykał tekstu. */}
      <HomeLink className="flex shrink-0 items-center gap-(--space-5) text-(--color-text) max-lg:-my-[9px] max-lg:-mr-[6px] max-lg:-ml-[12px] max-lg:py-[9px] max-lg:pr-[6px] max-lg:pl-[12px] lg:min-h-11">
        <AppMark className="size-[26px] lg:size-8" />
        <span className="font-display text-[24px] font-extrabold tracking-[0.08em] whitespace-nowrap uppercase max-lg:sr-only">
          {pl.appName}
        </span>
      </HomeLink>
      <span aria-hidden="true" className="mx-2 h-6 w-px shrink-0 bg-(--color-border) max-lg:hidden" />
      <div className="flex min-w-0 grow flex-col gap-1 lg:contents">
        {state && (
          <ul className="min-w-0 truncate font-display text-[17px] leading-tight font-bold text-(--color-text) lg:text-[19px] lg:leading-normal lg:font-semibold lg:text-(--color-text-sub) [&>li]:inline [&>li+li]:before:px-1.5 [&>li+li]:before:content-['·']">
            {chips(state).map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        )}
        <span aria-hidden="true" className="hidden lg:block lg:grow" />
        {state && legShown && (
          <div
            className={`${meta} flex shrink-0 items-center gap-1.5 text-[14px] leading-tight tabular-nums lg:text-[19px] lg:leading-normal`}
          >
            {state.type === 'match' && (
              <>
                <span>{pl.legNumber(state.legIndex + 1)}</span>
                {state.round !== null && <span aria-hidden="true">·</span>}
              </>
            )}
            {state.round !== null && <Round round={state.round} />}
          </div>
        )}
      </div>
      {state && legShown && (
        <LegClock
          state={state}
          className="sc-clock h-8 shrink-0 font-display text-[17px] font-bold max-lg:px-2.5 max-lg:py-0 lg:h-auto lg:text-[19px]"
        />
      )}
      {state?.status === 'ended' && (
        <span className={statusPill}>
          <StopIcon className="text-(--color-accent)" />
          {pl.statusEnded}
        </span>
      )}
      {state?.status === 'abandoned' && (
        <span className={statusPill}>
          <PauseIcon className="text-(--color-accent)" />
          {pl.statusAbandoned}
        </span>
      )}
      <span aria-hidden="true" className="hidden lg:block lg:grow" />
      <div
        ref={panelRef}
        id={panelId}
        className={`${open ? 'flex' : 'hidden'} ${card} absolute top-full right-4 left-4 flex-col gap-2 sm:left-auto sm:w-80 lg:contents`}
      >
        <VoiceToggle enabled={voiceEnabled} onChange={onVoiceChange} variant="icon" />
        <EffectsToggle enabled={effectsEnabled} onChange={onEffectsChange} variant="icon" />
        {state?.status === 'abandoned' && (
          <button
            type="button"
            onClick={closeAfter(onResume)}
            className="sc-btn h-12 shrink-0 bg-(--color-text) font-bold whitespace-nowrap text-(--color-text-inverse) max-lg:w-full max-lg:justify-start lg:h-11"
          >
            {pl.resumeMatch}
          </button>
        )}
        {actions && (
          <div className={`${popover} ${open ? 'lg:flex' : 'lg:hidden'}`}>
            {onFlag && (
              <button type="button" onClick={closeAfter(onFlag)} className={menuButton}>
                <FlagIcon />
                {pl.flagThrow}
              </button>
            )}
            {abandonable && (
              <button type="button" onClick={closeAfter(onAbandon)} className={menuButton}>
                {pl.abandonMatch}
              </button>
            )}
            {endable && (
              <button type="button" onClick={closeAfter(onEndPractice)} className={menuButton}>
                {pl.endPractice}
              </button>
            )}
          </div>
        )}
      </div>
      {turns && (
        <button
          ref={turnsButtonRef}
          type="button"
          aria-expanded={turns.open}
          aria-controls={turns.controls}
          onClick={turns.onToggle}
          className={`h-11 shrink-0 cursor-pointer rounded-(--radius-pill) px-4 font-display text-[19px] whitespace-nowrap lg:hidden ${turns.open ? 'bg-(--color-text) font-extrabold text-(--color-text-inverse)' : 'bg-(--color-surface-soft) font-bold text-(--color-text)'}`}
        >
          {pl.turnsToggle}
        </button>
      )}
      <button
        ref={toggleRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        className={`sc-btn sc-btn--icon shrink-0 ${actions ? '' : 'lg:hidden'}`}
      >
        <MoreIcon className="text-[20px]" />
        <span className="sr-only">{pl.gameMenu}</span>
      </button>
    </header>
  );
}

// Niewidoczna dwucyfrowa kopia trzyma szerokość, więc przejście z 9 na 10 niczego nie przesuwa.
function Round({ round }: { round: number }) {
  return (
    <span className="inline-grid">
      <span className="col-start-1 row-start-1">{pl.round(round)}</span>
      <span aria-hidden="true" className="invisible col-start-1 row-start-1">
        {pl.round(88)}
      </span>
    </span>
  );
}

// Kropki między pozycjami rysuje ::before, więc tekst pozycji listy zostaje bez separatora.
function chips(state: MatchSnapshot): string[] {
  const labels: string[] = [];
  if (state.type === 'match') {
    labels.push(state.tournament === null ? pl.typeMatch : state.tournament.label);
  }
  if (state.type === 'casual') {
    labels.push(pl.typeCasual);
  }
  if (state.type === 'practice') {
    labels.push(...practiceChips(state));
  }
  if (state.type !== 'practice' && state.startingScore !== null) {
    labels.push(String(state.startingScore));
  }
  if (state.startingScore !== null) {
    labels.push(pl.doubleOut);
  }
  if (state.type === 'match' && state.legsToWin !== null) {
    labels.push(matchLengthLabel(state.legsToWin));
  }
  return labels;
}

function practiceChips(state: MatchSnapshot): string[] {
  switch (state.practiceMode) {
    case 'solo_501':
      return [pl.solo501];
    case 'checkouts':
      return state.checkouts ? [pl.checkoutPractice, state.checkouts.range] : [pl.checkoutPractice];
    case 'sniper':
      return [pl.sniper];
    case 'finisher':
      return [pl.finisher];
    default:
      return [pl.freeRun];
  }
}
