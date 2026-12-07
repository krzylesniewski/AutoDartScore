import type { LockOutcome } from '../camera/camera-lock';
import { pl } from '../i18n/pl';
import { CheckIcon, WarningIcon } from './icons';
import { Notice } from './Notice';

function text({ locked, missing }: LockOutcome): string {
  if (missing.length === 0) {
    return pl.cameraLockAll;
  }
  if (locked.length === 0) {
    return pl.cameraLockNone;
  }
  return pl.cameraLockSome(
    locked.map((part) => pl.cameraLockPart[part]).join(', '),
    missing.map((part) => pl.cameraLockPartMissing[part]).join(', '),
  );
}

// Stan blokady ostrości, ekspozycji i balansu bieli po kalibracji. Tylko informacja: kamera bez blokady też działa.
export function CameraLockNotice({ lock }: { lock: LockOutcome }) {
  const icon =
    lock.missing.length === 0 ? (
      <CheckIcon className="shrink-0 text-(--color-text-sub)" />
    ) : (
      <WarningIcon className="shrink-0 text-(--color-accent)" />
    );
  return <Notice tone="status" text={text(lock)} icon={icon} />;
}
