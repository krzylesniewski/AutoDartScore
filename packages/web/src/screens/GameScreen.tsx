import type { Hit, ReviewedThrow } from '@autoscore/schema';
import { useCallback, useId, useRef, useState } from 'react';
import { getThrowPhoto } from '../api/client';
import { useFrequentHits } from '../api/use-frequent-hits';
import { useMatch } from '../api/use-match';
import { useMatchLegs } from '../api/use-match-legs';
import { useMatchSummary } from '../api/use-match-summary';
import { useAnnouncer } from '../audio/use-announcer';
import { AbandonDialog } from '../components/AbandonDialog';
import { CheckoutCard } from '../components/CheckoutCard';
import { CheckoutActions, CheckoutRecentAttempts, CheckoutTargetCard } from '../components/CheckoutPracticePanel';
import { CheckoutPracticeSummary } from '../components/CheckoutPracticeSummary';
import { EndPracticeDialog } from '../components/EndPracticeDialog';
import { EventBanner } from '../components/EventBanner';
import { FinisherEndView } from '../components/FinisherEndView';
import { FinisherGameView } from '../components/FinisherGameView';
import { FlagThrowDialog } from '../components/FlagThrowDialog';
import { Keypad } from '../components/Keypad';
import { LegInfo } from '../components/LegInfo';
import { MatchEndView } from '../components/MatchEndView';
import { MatchHeader } from '../components/MatchHeader';
import { MatchStatsPanel } from '../components/MatchStatsPanel';
import { MatchSummaryPanel } from '../components/MatchSummaryPanel';
import { Notice } from '../components/Notice';
import { Scoreboard } from '../components/Scoreboard';
import { SniperEndView } from '../components/SniperEndView';
import { SniperGameView } from '../components/SniperGameView';
import { TurnPanel } from '../components/TurnPanel';
import { UncertainDartWithPhoto } from '../components/UncertainDartWithPhoto';
import { UndoButton } from '../components/UndoButton';
import { CheckIcon, LockIcon, WarningIcon } from '../components/icons';
import { canEndPractice } from '../game/can-end-practice';
import { checkoutCardShown } from '../game/checkout-card-shown';
import { checkoutControls } from '../game/checkout-practice';
import { readCheckoutHintsEnabled } from '../game/checkout-hints';
import { checkoutRoute } from '../game/checkout-route';
import { HOME_HREF, readMatchReturnHref } from '../game/match-return';
import { resolvedNoticeText } from '../game/resolved-notice';
import { reviewTurn } from '../game/review-turn';
import { formatCountdown } from '../game/undo-window';
import { useUndoWindow } from '../game/use-undo-window';
import { pl } from '../i18n/pl';

const NEW_GAME_HREF = '#/';

const noticeLink = 'ml-auto inline-flex min-h-11 items-center underline text-(--color-text)';

export function GameScreen({ matchId }: { matchId: string }) {
  const audio = useAnnouncer();
  const {
    state,
    lastTurn,
    banner,
    achievements,
    error,
    errorCode,
    busy,
    connection,
    notFound,
    sendHit,
    sendRestMiss,
    sendUndo,
    sendAbandon,
    sendResume,
    sendEndPractice,
    sendCheckoutAttempt,
    sendCheckoutSkip,
    sendSniperDart,
    sendSniperSkip,
    sendSniperOrder,
    sendFinisherAttempt,
    sendFinisherSkip,
    sendFinisherOrder,
    sendFlag,
    sendVerify,
    resolved,
  } = useMatch(matchId, audio.onLiveMessage);
  const targetGame = state?.practiceMode === 'sniper' || state?.practiceMode === 'finisher' ? state.practiceMode : null;
  // Zabawa i trening potrzebują podsumowania dopiero po końcu gry. Free run nigdy się nie kończy, a Snajper i Finisher liczą wszystko ze stanu.
  const stats = useMatchSummary(
    matchId,
    state?.eventSeq ?? null,
    state !== null && targetGame === null && (state.type === 'match' || state.finished),
  );
  // Historia legów jest potrzebna dopiero na podsumowaniu meczu 1v1, do wyboru lega w przebiegu.
  const legs = useMatchLegs(matchId, state?.type === 'match' && state.finished ? state.eventSeq : null);
  const checkoutMode = state?.practiceMode === 'checkouts';
  // Trening końcówek, Snajper i Finisher nie mają klawiatury, więc podpowiedzi trafień są zbędne.
  const frequentHits = useFrequentHits(state && !state.finished && !checkoutMode && targetGame === null ? state.currentPlayerId : null);
  // Podpowiedzi wyłącza się na ekranie „Ustawienia”, który nigdy nie stoi obok gry, więc wystarcza odczyt przy montowaniu.
  const [checkoutHints] = useState(readCheckoutHintsEnabled);
  const [returnHref] = useState(readMatchReturnHref);
  const [abandoning, setAbandoning] = useState(false);
  const closeDialog = useCallback(() => setAbandoning(false), []);
  const [ending, setEnding] = useState(false);
  const closeEndDialog = useCallback(() => setEnding(false), []);
  // Okno niepewnej lotki: openedId to rzutka otwarta kliknięciem slotu albo z menu, dismissed to rzutki zamknięte przez gracza.
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [correctingId, setCorrectingId] = useState<string | null>(null);
  const [flagging, setFlagging] = useState(false);
  const closeFlagDialog = useCallback(() => setFlagging(false), []);
  const [turnsOpen, setTurnsOpen] = useState(false);
  const turnsButtonRef = useRef<HTMLButtonElement>(null);
  const legInfoId = useId();
  const undoWindow = useUndoWindow(state);
  const checkouts = checkoutMode ? state.checkouts : null;
  const controls = state ? checkoutControls(state, connection === 'open') : { results: false, skip: false, undo: false };
  const review = state ? reviewTurn(state) : null;

  // Jak w enterCheckout: w trakcie komendy widoczny cel jest nieaktualny, więc skrót niczego nie wysyła.
  function recordAttempt(success: boolean, tripleMiss = false): void {
    if (busy || !controls.results) {
      return;
    }
    sendCheckoutAttempt(success, tripleMiss);
  }

  function skipCheckout(): void {
    if (busy || !controls.skip) {
      return;
    }
    sendCheckoutSkip();
  }

  function undoAttempt(): void {
    if (busy || !controls.undo) {
      return;
    }
    sendUndo();
  }

  if (notFound) {
    return (
      <main className="flex h-full flex-col items-center justify-center p-(--space-page)">
        <div className="sc-panel max-w-full items-center gap-5 px-8 py-7 text-center">
          <p className="flex items-center gap-2.5 font-display text-3xl font-bold text-(--color-text)">
            <WarningIcon className="shrink-0 text-(--color-accent)" />
            {pl.matchNotFound}
          </p>
          <a href={NEW_GAME_HREF} className="sc-btn sc-btn--outline">
            {pl.newGame}
          </a>
        </div>
      </main>
    );
  }

  const abandoned = state?.status === 'abandoned';
  const ended = state?.status === 'ended';
  // Gra mogła się zmienić na innym urządzeniu. Wtedy okno znika i nie wraca samo po wznowieniu.
  if (abandoning && state && state.status !== 'in_progress') {
    setAbandoning(false);
  }
  // To samo dla końca treningu: inne urządzenie mogło go zakończyć albo cofnąć wszystkie rzutki.
  if (ending && state && !canEndPractice(state)) {
    setEnding(false);
  }
  const pending = review?.pending ?? [];
  const isPending = (throwId: string): boolean => pending.some((entry) => entry.id === throwId);
  // Rzutka oznaczona ponownie po rozstrzygnięciu ma otworzyć okno sama, więc zbiór trzyma tylko rzutki, które dalej czekają.
  if ([...dismissed].some((throwId) => !isPending(throwId))) {
    setDismissed(new Set([...dismissed].filter(isPending)));
  }
  // Rozstrzygnięcie na innym ekranie albo Cofnij kończy poprawkę, bo nie ma już czego poprawiać.
  const keypadBlocked = !state || abandoned || ended || connection !== 'open';
  if (correctingId !== null && (!isPending(correctingId) || keypadBlocked)) {
    setCorrectingId(null);
  }
  if (flagging && (review?.flaggable.length ?? 0) === 0) {
    setFlagging(false);
  }
  const closedForReview = review?.closed === true && correctingId === null;
  const keypadDisabled = keypadBlocked || closedForReview;
  // Podpowiedź zamknięcia liczy tylko policzone rzutki, więc w turze z rzutką do weryfikacji byłaby nieaktualna.
  const checkoutDisabled = keypadDisabled || state?.awaitingReview === true;
  const reviewTarget =
    state?.status !== 'in_progress' || abandoning || ending || flagging || correctingId !== null
      ? null
      : (pending.find((entry) => entry.id === openedId) ?? pending.find((entry) => !dismissed.has(entry.id)) ?? null);
  const checkout = state && checkoutHints ? (checkoutRoute(state)?.[0] ?? null) : null;
  const thrower = state?.players.find((player) => player.id === state.currentPlayerId);
  const frequent = thrower && frequentHits && frequentHits.length > 0 ? { playerName: thrower.name, hits: frequentHits } : null;

  // W trakcie komendy trasa pochodzi ze starego stanu, więc podwójne kliknięcie albo szybki drugi Enter nie wysyła nieaktualnej rzutki.
  function enterCheckout(hit: Hit): void {
    if (busy || checkoutDisabled) {
      return;
    }
    sendHit(hit);
  }

  // Odmowa serwera wygrywa z zegarem urządzenia. Tekst blokady pokazujemy raz, zamiast błędu cofnięcia.
  const lockedByServer = state?.finished === true && errorCode === 'match_locked';
  const undoLocked = undoWindow.locked || lockedByServer;
  const shownError = lockedByServer ? null : error;
  const undoCountdown = !undoLocked && undoWindow.secondsLeft !== null ? formatCountdown(undoWindow.secondsLeft) : null;
  const undoDisabled = busy || abandoned || ended || undoLocked;
  const legInfoShown = state !== null && !checkoutMode;
  // Z kartą zamknięcia pierwszy wiersz kończy się pod klawiaturą, a karta dostaje resztę wysokości.
  // Bez niej resztę dostaje pierwszy wiersz, bo stoi w nim cel treningu końcówek albo podsumowanie Solo 501.
  const cardShown = state !== null && !checkoutMode && checkoutHints && checkoutCardShown(state);
  const gridRows = cardShown ? 'lg:grid-rows-[auto_1fr]' : 'lg:grid-rows-[1fr_auto]';
  // Poniżej lg otwarty panel lega zajmuje miejsce paska wyników, panelu tury i karty zamknięcia. Od lg przełącznik nic nie zmienia.
  const hiddenByTurns = turnsOpen ? 'max-lg:hidden' : '';

  function closeTurns(): void {
    setTurnsOpen(false);
    turnsButtonRef.current?.focus();
  }

  function dartNumber(throwId: string): number {
    return (state?.lastTurnThrows.findIndex((entry) => entry.id === throwId) ?? -1) + 1;
  }

  function dismissReview(throwId: string): void {
    setDismissed((current) => new Set(current).add(throwId));
    setOpenedId(null);
  }

  // Nieudane żądanie zostawia rzutkę do weryfikacji, a okno wraca po kliknięciu jej slotu.
  function pickReview(entry: ReviewedThrow, hit: Hit): void {
    dismissReview(entry.id);
    sendVerify(entry.id, hit);
  }

  function correctReview(entry: ReviewedThrow): void {
    dismissReview(entry.id);
    setCorrectingId(entry.id);
  }

  function openPending(throwId: string): void {
    setCorrectingId(null);
    setOpenedId(throwId);
  }

  function enterHit(hit: Hit): void {
    if (correctingId === null) {
      sendHit(hit);
      return;
    }
    sendVerify(correctingId, hit);
    setCorrectingId(null);
  }

  function enterRestMiss(): void {
    if (correctingId === null) {
      sendRestMiss();
    }
  }

  // Okno pojawia się dopiero, gdy oznaczona rzutka przyjdzie w stanie jako do weryfikacji.
  function pickFlag(throwId: string): void {
    setFlagging(false);
    setOpenedId(throwId);
    sendFlag(throwId);
  }

  if ((state?.type === 'match' || state?.type === 'casual') && state.finished) {
    return (
      <MatchEndView
        state={state}
        summary={stats.summary}
        summaryError={stats.error}
        legs={legs.legs}
        error={shownError}
        connectionLost={connection === 'closed'}
        busy={busy}
        undoLocked={undoLocked}
        undoCountdown={undoCountdown}
        onUndo={sendUndo}
        voiceEnabled={audio.voiceEnabled}
        onVoiceChange={audio.setVoiceEnabled}
        effectsEnabled={audio.effectsEnabled}
        onEffectsChange={audio.setEffectsEnabled}
        achievements={achievements}
        returnHref={returnHref}
      />
    );
  }

  if (state && targetGame !== null) {
    const EndView = targetGame === 'sniper' ? SniperEndView : FinisherEndView;
    return (
      <div className="flex h-full flex-col">
        <MatchHeader
          state={state}
          voiceEnabled={audio.voiceEnabled}
          onVoiceChange={audio.setVoiceEnabled}
          effectsEnabled={audio.effectsEnabled}
          onEffectsChange={audio.setEffectsEnabled}
          onResume={sendResume}
        />
        {state.finished ? (
          <EndView
            state={state}
            busy={busy}
            connectionLost={connection === 'closed'}
            error={shownError}
            undoLocked={undoLocked}
            undoCountdown={undoCountdown}
            onUndo={sendUndo}
            returnHref={returnHref}
          />
        ) : targetGame === 'sniper' ? (
          <SniperGameView
            state={state}
            busy={busy}
            connection={connection}
            error={shownError}
            undoLocked={undoLocked}
            onDart={sendSniperDart}
            onSkip={sendSniperSkip}
            onUndo={sendUndo}
            onReorder={sendSniperOrder}
          />
        ) : (
          <FinisherGameView
            state={state}
            busy={busy}
            connection={connection}
            error={shownError}
            undoLocked={undoLocked}
            onAttempt={sendFinisherAttempt}
            onSkip={sendFinisherSkip}
            onUndo={sendUndo}
            onReorder={sendFinisherOrder}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <MatchHeader
        state={state}
        voiceEnabled={audio.voiceEnabled}
        onVoiceChange={audio.setVoiceEnabled}
        effectsEnabled={audio.effectsEnabled}
        onEffectsChange={audio.setEffectsEnabled}
        onAbandon={() => setAbandoning(true)}
        onResume={sendResume}
        onEndPractice={() => setEnding(true)}
        onFlag={review && review.flaggable.length > 0 && connection === 'open' ? () => setFlagging(true) : undefined}
        turns={legInfoShown ? { open: turnsOpen, controls: legInfoId, onToggle: () => setTurnsOpen(!turnsOpen) } : undefined}
        turnsButtonRef={turnsButtonRef}
      />
      {/* Opakowanie nie przewija się, więc baner poniżej lg trzyma się góry widocznego obszaru.
          Poniżej lg main jest kolumną flex, a prawa kolumna ma display: contents. Dok jest wtedy dzieckiem main.
          Sticky trzyma go na dole przez całe przewijanie, a mt-auto także wtedy, gdy treść jest krótsza niż ekran.
          Karta zamknięcia jest w DOM raz: od lg na dole prawej kolumny pod klawiaturą (lewa kolumna zostaje dla historii tur), poniżej lg przez order między panelem tury a dokiem.
          Od lg lewa kolumna przewija się sama, więc rosnąca historia tur nie przesuwa karty zamknięcia ani klawiatury.
          Ujemny margines z równym paddingiem daje miejsce na cień karty rzucającego, który kontener przewijania by przyciął. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <main
          className={`flex min-h-0 flex-1 flex-col content-start gap-3 overflow-auto px-3 pt-3 sm:gap-(--space-page) sm:px-(--space-page) sm:pt-(--space-page) lg:gap-y-(--space-6) lg:grid lg:grid-cols-[340px_1fr] ${gridRows} lg:pb-3 xl:grid-cols-[var(--scoreboard-width)_1fr]`}
        >
          <div className="flex flex-col gap-4 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:-mx-(--space-page) lg:-mt-1 lg:min-h-0 lg:overflow-x-hidden lg:overflow-y-auto lg:px-(--space-page) lg:pt-1 lg:pb-1">
            <div className={`contents ${hiddenByTurns}`}>
              {state ? <Scoreboard state={state} /> : <p className="font-display text-(--color-text-muted)">{pl.loading}</p>}
              {state?.type === 'match' && <MatchStatsPanel state={state} summary={stats.summary} />}
              {checkouts && <CheckoutRecentAttempts session={checkouts} />}
            </div>
            {/* Zamknięty panel zostaje w DOM poniżej lg, żeby aria-controls przycisku „Tury” wskazywało istniejący element. */}
            {state && legInfoShown && (
              <LegInfo
                state={state}
                id={legInfoId}
                onClose={closeTurns}
                className={`lg:min-h-[260px] lg:flex-1 ${turnsOpen ? '' : 'max-lg:hidden'}`}
              />
            )}
          </div>
          {state && !checkoutMode && checkoutHints && (
            <div className={`empty:hidden max-lg:order-1 max-lg:has-[>.invisible]:hidden lg:col-start-2 lg:row-start-2 ${hiddenByTurns}`}>
              <CheckoutCard state={state} onCheckout={enterCheckout} disabled={checkoutDisabled} />
            </div>
          )}
          <div className="contents lg:relative lg:col-start-2 lg:row-start-1 lg:flex lg:flex-col lg:gap-(--space-6)">
            {state && !checkoutMode && (
              <div className={`contents ${hiddenByTurns}`}>
                <TurnPanel state={state} lastTurn={lastTurn} onOpenPending={openPending} />
              </div>
            )}
            {checkouts && !ended && <CheckoutTargetCard session={checkouts} />}
            {/* Od lg komunikat o końcu treningu leży na górze prawej kolumny, więc podsumowanie zaczyna się pod nim. */}
            {checkouts && ended && (
              <div className="lg:mt-15">
                <CheckoutPracticeSummary session={checkouts} />
              </div>
            )}
            {/* Tu dochodzi tylko zakończone Solo 501. Klawiatura znika, a Cofnij zostaje osobno, żeby poprawić źle wpisaną zwycięską rzutkę. */}
            {state?.finished && !checkoutMode && (
              <UndoButton onUndo={sendUndo} disabled={undoDisabled} countdown={undoCountdown} className="h-14" />
            )}
            {state?.finished && <MatchSummaryPanel state={state} summary={stats.summary} error={stats.error} returnHref={returnHref} />}
            {/* Od lg dok znika z układu, a komunikaty nakładają się na górę prawej kolumny, żeby nie przesuwać klawiatury. */}
            <div className="sticky bottom-0 z-10 mt-auto flex flex-col gap-3 bg-(--color-bg) pt-3 max-lg:order-2 pb-[calc(12px_+_env(safe-area-inset-bottom))] sm:pb-[calc(var(--space-page)_+_env(safe-area-inset-bottom))] lg:contents">
              <div className="flex flex-col gap-3 empty:hidden lg:absolute lg:inset-x-0 lg:top-0 lg:z-20">
                {connection === 'closed' && <Notice text={pl.connectionLost} appearance="raised" />}
                {shownError && <Notice text={shownError} appearance="raised" />}
                {resolved && (
                  <Notice
                    text={resolvedNoticeText(resolved)}
                    tone="status"
                    appearance="raised"
                    icon={<CheckIcon className="text-(--color-text-sub)" />}
                  />
                )}
                {correctingId !== null && (
                  <Notice text={pl.correctingDart(dartNumber(correctingId))} tone="status" appearance="raised">
                    <button type="button" onClick={() => setCorrectingId(null)} className={`${noticeLink} cursor-pointer`}>
                      {pl.cancel}
                    </button>
                  </Notice>
                )}
                {closedForReview && state?.status === 'in_progress' && (
                  <Notice
                    text={pl.resolvePendingFirst}
                    tone="status"
                    appearance="raised"
                    icon={<WarningIcon className="text-(--color-accent)" />}
                  />
                )}
                {undoLocked && (
                  <Notice text={pl.matchLocked} tone="status" appearance="raised" icon={<LockIcon className="text-(--color-accent)" />} />
                )}
                {abandoned && (
                  <Notice text={pl.abandonedReadOnly} tone="status" appearance="raised">
                    <a href={HOME_HREF} className={noticeLink}>
                      {pl.home}
                    </a>
                  </Notice>
                )}
                {ended && (
                  <Notice text={pl.practiceEndedReadOnly} tone="status" appearance="raised">
                    <a href={returnHref} className={noticeLink}>
                      {returnHref === HOME_HREF ? pl.home : pl.close}
                    </a>
                  </Notice>
                )}
              </div>
              {checkouts && !ended && (
                <CheckoutActions
                  resultsDisabled={!controls.results}
                  skipDisabled={!controls.skip}
                  undoDisabled={!controls.undo}
                  busy={busy}
                  onResult={recordAttempt}
                  onTripleMiss={() => recordAttempt(false, true)}
                  onSkip={skipCheckout}
                  onUndo={undoAttempt}
                />
              )}
              {!state?.finished && !checkoutMode && (
                <Keypad
                  onHit={enterHit}
                  onRestMiss={enterRestMiss}
                  onUndo={sendUndo}
                  disabled={keypadDisabled}
                  undoDisabled={undoDisabled}
                  checkout={busy || checkoutDisabled ? null : checkout}
                  frequent={frequent}
                />
              )}
            </div>
            {/* Baner jest poza dokiem. Wiszący nad przypiętym dokiem zasłaniałby Cofnij po przewinięciu na dół. */}
            <EventBanner banner={banner} achievements={achievements} />
          </div>
        </main>
      </div>
      {abandoning && state && (
        <AbandonDialog
          state={state}
          onCancel={closeDialog}
          onConfirm={(playerId, reason) => {
            setAbandoning(false);
            sendAbandon(playerId, reason);
          }}
        />
      )}
      {reviewTarget && (
        <UncertainDartWithPhoto
          key={reviewTarget.id}
          matchId={matchId}
          loadPhoto={getThrowPhoto}
          entry={reviewTarget}
          dartNumber={dartNumber(reviewTarget.id)}
          disabled={busy || connection !== 'open'}
          onPick={(hit) => pickReview(reviewTarget, hit)}
          onOther={() => correctReview(reviewTarget)}
          onClose={() => dismissReview(reviewTarget.id)}
        />
      )}
      {flagging && review && (
        <FlagThrowDialog
          throws={review.flaggable.map((entry) => ({ dartNumber: dartNumber(entry.id), entry }))}
          onPick={pickFlag}
          onCancel={closeFlagDialog}
        />
      )}
      {ending && (
        <EndPracticeDialog
          onCancel={closeEndDialog}
          onConfirm={() => {
            setEnding(false);
            sendEndPractice();
          }}
        />
      )}
    </div>
  );
}
