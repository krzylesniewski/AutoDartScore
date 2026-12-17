import { FinisherTarget } from '@autoscore/schema';

// Zapis celów w matches.finisher_targets i match_events.finisher_order: liczby po przecinku, np. 121,40,87.
export function formatFinisherTargets(targets: readonly FinisherTarget[]): string {
  return targets.join(',');
}

// Liczba musi wrócić do tej samej postaci, więc 040 i 40.0 odpadają. null dla złego celu.
function parseToken(token: string): FinisherTarget | null {
  const parsed = FinisherTarget.safeParse(Number(token));
  return parsed.success && String(parsed.data) === token ? parsed.data : null;
}

// Liczbę celów i powtórzenia sprawdza silnik. null, gdy któryś cel jest zły.
export function parseFinisherTargetList(text: string): FinisherTarget[] | null {
  const targets = text.split(',').map(parseToken);
  return targets.every((target) => target !== null) ? targets : null;
}

export function parseFinisherTargets(text: string, matchId: string): FinisherTarget[] {
  return text.split(',').map((token) => {
    const target = parseToken(token);
    if (target === null) {
      throw new Error(`Corrupt match ${matchId}: invalid finisher target ${JSON.stringify(token)}`);
    }
    return target;
  });
}
