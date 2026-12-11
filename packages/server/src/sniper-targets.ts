import { BULL_SEGMENT, SniperTarget, sniperTargetLabel } from '@autoscore/schema';

const MULTIPLIERS: Readonly<Record<string, number>> = { S: 1, D: 2, T: 3 };

// Zapis kolumny matches.sniper_targets: etykiety pól po przecinku, np. D20,D6,25,Bull.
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

// Liczbę pól i powtórzenia sprawdza silnik. Tu tylko każda etykieta musi wrócić do tej samej postaci, więc D07 odpada.
export function parseSniperTargets(text: string, matchId: string): SniperTarget[] {
  return text.split(',').map((label) => {
    const parsed = SniperTarget.safeParse(token(label));
    if (!parsed.success || sniperTargetLabel(parsed.data) !== label) {
      throw new Error(`Corrupt match ${matchId}: invalid sniper target ${JSON.stringify(label)}`);
    }
    return parsed.data;
  });
}
