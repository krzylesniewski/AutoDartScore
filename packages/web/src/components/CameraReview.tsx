import type { Hit, ReviewedThrow } from '@autoscore/schema';
import { useCallback, useState } from 'react';
import { getThrowPhotoAsCamera } from '../api/client';
import { useCameraReview } from '../camera/use-camera-review';
import { resolvedNoticeText } from '../game/resolved-notice';
import { reviewTurn } from '../game/review-turn';
import { pl } from '../i18n/pl';
import { CheckIcon, WarningIcon } from './icons';
import { Keypad } from './Keypad';
import { Notice } from './Notice';
import { UncertainDartWithPhoto } from './UncertainDartWithPhoto';

export interface CameraReviewProps {
  matchId: string | null;
  token: string;
}

const noticeLink = 'ml-auto inline-flex min-h-11 cursor-pointer items-center underline text-(--color-text)';

// Okno niepewnej lotki na telefonie, jak na laptopie, ale bez oznaczania rzutek, Reszty Miss i Cofnij.
// Kto pierwszy wybierze, ten rozstrzyga. Drugie urządzenie zamyka okno i pokazuje wybór.
export function CameraReview({ matchId, token }: CameraReviewProps) {
  const { state, connection, busy, error, resolved, sendVerify } = useCameraReview({ matchId, token });
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [correctingId, setCorrectingId] = useState<string | null>(null);

  const pending = state?.status === 'in_progress' ? reviewTurn(state).pending : [];
  const isPending = (throwId: string): boolean => pending.some((entry) => entry.id === throwId);
  // Rzutka oznaczona ponownie po rozstrzygnięciu ma otworzyć okno sama, więc zbiór trzyma tylko rzutki, które dalej czekają.
  if ([...dismissed].some((throwId) => !isPending(throwId))) {
    setDismissed(new Set([...dismissed].filter(isPending)));
  }
  if (correctingId !== null && !isPending(correctingId)) {
    setCorrectingId(null);
  }
  if (openedId !== null && !isPending(openedId)) {
    setOpenedId(null);
  }
  const disabled = busy || connection !== 'open';
  const reviewTarget =
    correctingId !== null
      ? null
      : (pending.find((entry) => entry.id === openedId) ?? pending.find((entry) => !dismissed.has(entry.id)) ?? null);
  const loadPhoto = useCallback((match: string, throwId: string) => getThrowPhotoAsCamera(match, throwId, token), [token]);

  if (!state) {
    return null;
  }

  function dartNumber(throwId: string): number {
    return (state?.lastTurnThrows.findIndex((entry) => entry.id === throwId) ?? -1) + 1;
  }

  function dismiss(throwId: string): void {
    setDismissed((current) => new Set(current).add(throwId));
    setOpenedId(null);
  }

  function pick(entry: ReviewedThrow, hit: Hit): void {
    dismiss(entry.id);
    sendVerify(entry.id, hit);
  }

  function correct(entry: ReviewedThrow): void {
    dismiss(entry.id);
    setCorrectingId(entry.id);
  }

  function enterCorrection(hit: Hit): void {
    if (correctingId === null) {
      return;
    }
    sendVerify(correctingId, hit);
    setCorrectingId(null);
  }

  const reopenable = pending.filter((entry) => dismissed.has(entry.id) && entry.id !== correctingId);

  return (
    <div className="flex min-w-0 flex-col gap-3 empty:hidden">
      {connection === 'closed' && <Notice text={pl.connectionLost} appearance="raised" />}
      {error && <Notice text={error} appearance="raised" />}
      {resolved && (
        <Notice
          text={resolvedNoticeText(resolved)}
          tone="status"
          appearance="raised"
          icon={<CheckIcon className="text-(--color-text-sub)" />}
        />
      )}
      {reopenable.map((entry) => (
        <button
          key={entry.id}
          type="button"
          onClick={() => setOpenedId(entry.id)}
          className="sc-btn sc-btn--outline flex min-h-11 items-center gap-2 self-start"
        >
          <WarningIcon className="shrink-0 text-(--color-accent)" />
          {pl.reviewOpenDart(dartNumber(entry.id))}
        </button>
      ))}
      {correctingId !== null && (
        <>
          <Notice text={pl.correctingDart(dartNumber(correctingId))} tone="status" appearance="raised">
            <button type="button" onClick={() => setCorrectingId(null)} className={noticeLink}>
              {pl.cancel}
            </button>
          </Notice>
          <Keypad onHit={enterCorrection} disabled={disabled} checkout={null} />
        </>
      )}
      {reviewTarget && matchId !== null && (
        <UncertainDartWithPhoto
          key={reviewTarget.id}
          matchId={matchId}
          loadPhoto={loadPhoto}
          entry={reviewTarget}
          dartNumber={dartNumber(reviewTarget.id)}
          disabled={disabled}
          onPick={(hit) => pick(reviewTarget, hit)}
          onOther={() => correct(reviewTarget)}
          onClose={() => dismiss(reviewTarget.id)}
        />
      )}
    </div>
  );
}
