import { sniperTargetLabel, type Player } from '@autoscore/schema';
import type { GameSetup } from '../game/game-setup';
import { avatarRingClasses } from '../game/avatar-ring';
import { pl } from '../i18n/pl';
import { Avatar } from './Avatar';
import { CornerRings } from './CornerRings';

export interface GameSetupSummaryProps {
  setup: GameSetup;
  players: readonly Player[]; // w kolejności wyboru
}

const label = 'font-display text-(length:--text-label) font-bold uppercase tracking-[0.18em] text-(--color-text-muted)';

function rows(setup: GameSetup): readonly [string, string][] {
  if (setup.type === 'practice' && setup.practiceMode === 'checkouts') {
    return [
      [pl.summaryType, pl.typePractice],
      [pl.summaryMode, pl.checkoutPractice],
      [pl.summaryRange, setup.checkoutRange],
      [pl.summaryRules, pl.rulesCheckouts],
    ];
  }
  if (setup.type === 'practice' && setup.practiceMode === 'sniper') {
    return [
      [pl.summaryType, pl.typePractice],
      [pl.summaryMode, pl.sniper],
      [pl.summaryTargets, setup.sniperTargets.length > 0 ? setup.sniperTargets.map(sniperTargetLabel).join(' · ') : pl.noSniperTargets],
      [pl.summaryRules, pl.rulesSniper],
    ];
  }
  if (setup.type === 'practice') {
    return [
      [pl.summaryType, pl.typePractice],
      [pl.summaryMode, setup.practiceMode === 'solo_501' ? pl.solo501 : pl.freeRun],
      [pl.summaryRules, setup.practiceMode === 'solo_501' ? pl.rulesX01 : pl.rulesFreeRun],
    ];
  }
  return [
    [pl.summaryType, setup.type === 'match' ? pl.typeMatch : pl.typeCasual],
    [pl.summaryPoints, String(setup.startingScore)],
    [pl.summaryFormat, setup.type === 'match' ? pl.bestOfFormat(setup.bestOf) : pl.casualFormat],
    [pl.summaryRules, pl.rulesX01],
    [pl.summaryStarts, pl.startsByDraw],
  ];
}

// Czysty widok stanu formularza. Nic tu nie trafia do serwera.
export function GameSetupSummary({ setup, players }: GameSetupSummaryProps) {
  const [first, second] = players;
  return (
    <section aria-labelledby="setup-summary" className="sc-panel px-4.5 py-4 sm:px-5.5 sm:py-5">
      <CornerRings className="-top-22.5 -right-20 size-65" />
      <h2 id="setup-summary" className={`relative ${label}`}>
        {pl.setupSummary}
      </h2>
      {players.length === 0 && <p className="relative text-xl text-(--color-text-muted)">{pl.noPlayersSelected}</p>}
      {players.length === 2 && first && second ? (
        <div className="relative flex items-center justify-between gap-3">
          <PreviewPlayer player={first} />
          <span className="font-display text-4xl font-black text-(--color-accent) uppercase italic [text-shadow:0_0_24px_var(--color-accent-glow)] sm:text-[44px]">
            {pl.versus}
          </span>
          <PreviewPlayer player={second} />
        </div>
      ) : (
        players.length > 0 && (
          <ul className="relative flex flex-wrap gap-x-5 gap-y-2">
            {players.map((player) => (
              <li key={player.id} className="flex items-center gap-2 font-display text-[22px] font-bold">
                <Avatar name={player.name} avatar={player.avatar} color={player.color} />
                {player.name}
              </li>
            ))}
          </ul>
        )
      )}
      <dl className="relative grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t border-(--color-border) pt-3.5 text-[15px] sm:text-[17px]">
        {rows(setup).map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-(--color-text-muted)">{term}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function PreviewPlayer({ player }: { player: Player }) {
  return (
    <span className="flex w-35 min-w-0 flex-col items-center gap-2">
      <span className={`flex rounded-full ring-2 ring-offset-4 ring-offset-(--color-surface) ${avatarRingClasses(player.color).ring}`}>
        <Avatar name={player.name} avatar={player.avatar} color={player.color} size="preview" />
      </span>
      <span className="max-w-full truncate font-display text-2xl font-bold">{player.name}</span>
    </span>
  );
}
