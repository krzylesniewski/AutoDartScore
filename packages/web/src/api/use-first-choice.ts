import type { LiveMessage, MatchSnapshot } from '@autoscore/schema';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RESOLVED_NOTICE_MS, resolvedNotice, type ResolvedNotice } from '../game/resolved-notice';

export interface FirstChoice {
  readonly resolved: ResolvedNotice | null;
  verifying(throwId: string): void;
  verifyFailed(throwId: string): void;
  // Wywołanie przed przyjęciem stanu z wiadomości state_updated, która idzie zaraz po zdarzeniu.
  liveMessage(message: LiveMessage, stateBefore: MatchSnapshot | null): void;
  // Po 409 throw_not_pending: true i komunikat, gdy stan pokazuje rzutkę rozstrzygniętą przez kogoś innego.
  resolvedIn(state: MatchSnapshot | null, throwId: string): boolean;
}

interface Shown {
  readonly scope: string | null;
  readonly notice: ResolvedNotice;
}

// Kto pierwszy wybierze, ten rozstrzyga. Drugie urządzenie pokazuje, co wybrano, zamiast błędu.
// scope to id gry. Komunikat z poprzedniej gry nie pokazuje się po zmianie gry.
export function useFirstChoice(scope: string | null): FirstChoice {
  const [shown, setShown] = useState<Shown | null>(null);
  // Odpowiedź 200 może przyjść przed własnym throw_verified, więc id zostaje w zbiorze także po sukcesie.
  const own = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      setShown(null);
    },
    [scope],
  );

  const show = useCallback(
    (notice: ResolvedNotice) => {
      clearTimeout(timer.current);
      setShown({ scope, notice });
      timer.current = setTimeout(() => setShown(null), RESOLVED_NOTICE_MS);
    },
    [scope],
  );

  const verifying = useCallback((throwId: string) => {
    own.current.add(throwId);
  }, []);

  const verifyFailed = useCallback((throwId: string) => {
    own.current.delete(throwId);
  }, []);

  const liveMessage = useCallback(
    (message: LiveMessage, stateBefore: MatchSnapshot | null) => {
      // Rzutka oznaczona ponownie może zostać rozstrzygnięta gdzie indziej, a to ma dać komunikat.
      if (message.type === 'throw_flagged') {
        own.current.delete(message.throw.id);
      } else if (message.type === 'throw_verified' && !own.current.has(message.throw.id)) {
        show(resolvedNotice(stateBefore, message.throw));
      }
    },
    [show],
  );

  const resolvedIn = useCallback(
    (state: MatchSnapshot | null, throwId: string): boolean => {
      const entry = state?.lastTurnThrows.find((candidate) => candidate.id === throwId);
      if (!entry || entry.status !== 'confirmed' || !entry.review?.resolved) {
        return false;
      }
      show(resolvedNotice(state, entry));
      return true;
    },
    [show],
  );

  return {
    resolved: shown !== null && shown.scope === scope ? shown.notice : null,
    verifying,
    verifyFailed,
    liveMessage,
    resolvedIn,
  };
}
