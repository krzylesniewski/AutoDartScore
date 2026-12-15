import { BULL_SEGMENT, SniperTarget, sniperTargetLabel } from '@autoscore/schema';

const MULTIPLIERS: Readonly<Record<string, number>> = { S: 1, D: 2, T: 3 };

// Zapis pól w matches.sniper_targets i match_events.sniper_order: etykiety po przecinku, np. D20,D6,25,Bull.
export function formatSniperTargets(targets: readonly SniperTarget[]): string {
  return targets.map(sniperTargetLabel).join(',');
}

function token(text: string): unknown {
  if (text === 'Bull') {
    return { segment: BULL_SEGMENT, multiplier: 2 };
  }
  if (text === String(BULL_SEGMENT)) {
    return { segment: BULL_SEGMENT, multiplier: 1 };
  }
  const match = /^([SDT])(\d+)$/.exec(text);
  return match ? { segment: Number(match[2]), multiplier: MULTIPLIERS[match[1] as string] } : null;
}

// Etykieta musi wrócić do tej samej postaci, więc D07 odpada. null dla złej etykiety.
function parseLabel(label: string): SniperTarget | null {
  const parsed = SniperTarget.safeParse(token(label));
  return parsed.success && sniperTargetLabel(parsed.data) === label ? parsed.data : null;
}

// Liczbę pól i powtórzenia sprawdza silnik. null, gdy któraś etykieta jest zła.
export function parseSniperTargetLabels(text: string): SniperTarget[] | null {
  const targets = text.split(',').map(parseLabel);
  return targets.every((target) => target !== null) ? targets : null;
}

export function parseSniperTargets(text: string, matchId: string): SniperTarget[] {
  return text.split(',').map((label) => {
    const target = parseLabel(label);
    if (target === null) {
      throw new Error(`Corrupt match ${matchId}: invalid sniper target ${JSON.stringify(label)}`);
    }
    return target;
  });
}
