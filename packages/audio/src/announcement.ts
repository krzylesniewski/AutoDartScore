import type { AchievementKind, DomainEvent } from '@autoscore/schema';
import { announcerTexts, DEFAULT_ANNOUNCER_LANGUAGE, spokenTotal, type AnnouncerLanguage } from './language.js';
import type { AnnouncerTexts } from './pl.js';
import { isRequiredScore, REQUIRED_PREFIX_CLIP, requiredClip, requiredText } from './required-speech.js';
import { SNIPER_GAME_OVER_CLIP, SNIPER_HIT_CLIP, SNIPER_MISS_CLIPS, sniperTargetClip, sniperTargetText } from './sniper-speech.js';

export interface AnnouncementPart {
  readonly text: string;
  // Ścieżka nagrania względem folderu głosu lektora, na przykład scores/100.mp3. null oznacza brak nagrania, wtedy czytamy text.
  readonly clip: string | null;
}

export interface Announcement {
  // Rodzaj głównego odczytu, czyli pierwszej części.
  readonly kind:
    | 'score'
    | 'bust'
    | 'winner'
    | 'game_shot'
    | 'sniper_target'
    | 'sniper_miss'
    | 'sniper_hit'
    | 'sniper_finished'
    | 'checkout_triple_miss'
    | 'required';
  readonly parts: readonly [AnnouncementPart, ...AnnouncementPart[]];
}

const MAX_TURN_TOTAL = 180;

// Trzema rzutkami nie da się zdobyć tych sum, więc nie mają nagrań.
const UNREACHABLE_TURN_TOTALS: readonly number[] = [163, 166, 169, 172, 173, 175, 176, 178, 179];

const WINNER_CLIPS = ['events/winner_1.mp3', 'events/winner_2.mp3'] as const;
const BUST_CLIPS = ['events/bust_1.mp3', 'events/bust_2.mp3', 'events/bust_3.mp3'] as const;
const GAME_SHOT_CLIP = 'events/game_shot.mp3';
type RecordedPart = AnnouncementPart & { readonly clip: string };

const ZERO_CLIPS = ['events/zero_1.mp3', 'events/zero_2.mp3'] as const;

function zeroVariants(texts: AnnouncerTexts): readonly [RecordedPart, ...RecordedPart[]] {
  return [
    { text: texts.zero1, clip: ZERO_CLIPS[0] },
    { text: texts.zero2, clip: ZERO_CLIPS[1] },
  ];
}

// Kolejność kluczy to kolejność odczytu osiągnięć.
export const ACHIEVEMENT_CLIPS: Readonly<Record<AchievementKind, string>> = {
  first_100: 'events/first_100.mp3',
  first_120: 'events/first_120.mp3',
  first_140: 'events/first_140.mp3',
  first_180: 'events/first_180.mp3',
  turn_record: 'events/achievement_turn_record.mp3',
  checkout_record: 'events/achievement_checkout_record.mp3',
  shortest_leg: 'events/achievement_shortest_leg.mp3',
  longest_leg: 'events/achievement_longest_leg.mp3',
};

const ACHIEVEMENT_TEXT_KEYS: Readonly<Record<AchievementKind, keyof AnnouncerTexts>> = {
  first_100: 'first100',
  first_120: 'first120',
  first_140: 'first140',
  first_180: 'first180',
  turn_record: 'achievementTurnRecord',
  checkout_record: 'achievementCheckoutRecord',
  shortest_leg: 'achievementShortestLeg',
  longest_leg: 'achievementLongestLeg',
};

const ACHIEVEMENT_ORDER = Object.keys(ACHIEVEMENT_CLIPS) as AchievementKind[];

export const EVENT_CLIPS: readonly string[] = [
  ...BUST_CLIPS,
  GAME_SHOT_CLIP,
  ...WINNER_CLIPS,
  ...ZERO_CLIPS,
  ...Object.values(ACHIEVEMENT_CLIPS),
];

// Nagrania mają tylko głosy ElevenLabs, jak nagrania Snajpera, więc nie ma ich w EVENT_CLIPS, które wczytuje każdy głos.
export const CHECKOUT_TRIPLE_MISS_CLIPS = ['events/checkout_triple_miss_1.mp3', 'events/checkout_triple_miss_2.mp3'] as const;

function pick<T>(variants: readonly [T, ...T[]], random: () => number): T {
  const index = Math.min(Math.floor(random() * variants.length), variants.length - 1);
  return variants[index] ?? variants[0];
}

function scoreClip(total: number): string | null {
  if (total < 0 || total > MAX_TURN_TOTAL || UNREACHABLE_TURN_TOTALS.includes(total)) {
    return null;
  }
  return `scores/${total}.mp3`;
}

function mainPart(
  events: readonly DomainEvent[],
  random: () => number,
  language: AnnouncerLanguage,
): { kind: Announcement['kind']; part: AnnouncementPart } | null {
  const texts = announcerTexts(language);
  if (events.some((event) => event.type === 'match_won' || (event.type === 'player_finished' && event.place === 1))) {
    return { kind: 'winner', part: { text: texts.winner, clip: pick(WINNER_CLIPS, random) } };
  }
  if (events.some((event) => event.type === 'bust')) {
    return { kind: 'bust', part: { text: texts.bust, clip: pick(BUST_CLIPS, random) } };
  }
  if (events.some((event) => event.type === 'leg_won' || event.type === 'player_finished')) {
    return { kind: 'game_shot', part: { text: texts.gameShot, clip: GAME_SHOT_CLIP } };
  }
  const turn = events.find((event) => event.type === 'turn_completed');
  if (turn) {
    return { kind: 'score', part: { text: spokenTotal(turn.total, language), clip: scoreClip(turn.total) } };
  }
  return null;
}

export interface AnnouncementOptions {
  readonly zeroComments?: boolean;
  // Język tekstów komunikatu. Ścieżki nagrań są te same w każdym języku. Domyślnie polski.
  readonly language?: AnnouncerLanguage;
  // false oznacza głos bez nagrań, które mają tylko głosy ElevenLabs: Snajpera i potrójnego pudła w treningu checkoutów.
  // Wtedy te komunikaty, z liczbą rzutek w Snajperze, czyta syntezator. Domyślnie true.
  readonly sniperClips?: boolean;
  // true oznacza głos z nagraniami całych zdań „Wymagane N”. false oznacza głos, który łączy wstęp z nagraniem liczby.
  // Domyślnie true.
  readonly requiredSentenceClips?: boolean;
}

type SniperKind = Extract<Announcement['kind'], `sniper_${string}`>;

function sniperParts(event: DomainEvent, language: AnnouncerLanguage): { kind: SniperKind; parts: AnnouncementPart[] } | null {
  const texts = announcerTexts(language);
  switch (event.type) {
    case 'sniper_missed':
      // Kolejne potrójne pudło zmienia parzystość liczby rzutek, więc nagrania idą na zmianę.
      if (event.tripleMiss) {
        return {
          kind: 'sniper_miss',
          parts: [
            {
              text: texts.checkoutTripleMiss,
              clip: event.darts % 2 === 1 ? CHECKOUT_TRIPLE_MISS_CLIPS[0] : CHECKOUT_TRIPLE_MISS_CLIPS[1],
            },
          ],
        };
      }
      return {
        kind: 'sniper_miss',
        parts: [{ text: texts.sniperMiss, clip: event.darts % 2 === 1 ? SNIPER_MISS_CLIPS[0] : SNIPER_MISS_CLIPS[1] }],
      };
    case 'sniper_hit': {
      // spokenNumber i spokenNumberEn kończą się na 180, więc dłuższe pole czytamy cyframi.
      const count =
        event.darts <= MAX_TURN_TOTAL
          ? { text: spokenTotal(event.darts, language), clip: scoreClip(event.darts) }
          : { text: String(event.darts), clip: null };
      return { kind: 'sniper_hit', parts: [{ text: texts.sniperHit, clip: SNIPER_HIT_CLIP }, count] };
    }
    case 'sniper_target_started':
      // Pierwsze pole gracze właśnie wybrali w kreatorze, więc go nie zapowiadamy.
      if (event.targetIndex === 0) {
        return null;
      }
      return {
        kind: 'sniper_target',
        parts: [
          {
            text: sniperTargetText(event.target, texts, (value) => spokenTotal(value, language)),
            clip: sniperTargetClip(event.target),
          },
        ],
      };
    case 'sniper_finished':
      return { kind: 'sniper_finished', parts: [{ text: texts.sniperGameOver, clip: SNIPER_GAME_OVER_CLIP }] };
    default:
      return null;
  }
}

const SNIPER_EVENT_TYPES: readonly DomainEvent['type'][] = [
  'sniper_target_started',
  'sniper_missed',
  'sniper_hit',
  'sniper_skipped',
  'sniper_finished',
];

// Jedna część na zdarzenie w kolejności paczki. Pominięcie pola jest ciche. Bez losowania, więc wynik jest powtarzalny.
function sniperAnnouncement(events: readonly DomainEvent[], language: AnnouncerLanguage, clips: boolean): Announcement | null {
  let kind: SniperKind | null = null;
  const parts: AnnouncementPart[] = [];
  for (const event of events) {
    const mapped = sniperParts(event, language);
    if (mapped) {
      kind ??= mapped.kind;
      parts.push(...mapped.parts.map((part) => (clips ? part : { text: part.text, clip: null })));
    }
  }
  const [first, ...rest] = parts;
  return kind && first ? { kind, parts: [first, ...rest] } : null;
}

// Wynik następnego gracza, gdy da się go zamknąć w jednej turze. Pusta lista oznacza, że nie ma czego zapowiadać.
function requiredParts(events: readonly DomainEvent[], language: AnnouncerLanguage, sentenceClips: boolean): AnnouncementPart[] {
  const started = events.find((event) => event.type === 'turn_started');
  if (!started || !isRequiredScore(started.remaining)) {
    return [];
  }
  const { remaining } = started;
  const texts = announcerTexts(language);
  if (sentenceClips) {
    return [{ text: requiredText(remaining, texts, (value) => spokenTotal(value, language)), clip: requiredClip(remaining) }];
  }
  return [
    { text: texts.required, clip: REQUIRED_PREFIX_CLIP },
    { text: spokenTotal(remaining, language), clip: scoreClip(remaining) },
  ];
}

// Jedna rzutka daje najwyżej jeden komunikat. Zwycięzca i game shot zastępują sumę tury, którą zamknęli.
// Po głównym odczycie idzie komentarz do zerowej tury, tylko z opcją zeroComments, a potem po jednej części na rodzaj osiągnięcia.
// Nagrania osiągnięć nie mają imienia, więc dwa longest_leg z jednego lega dają jedną część.
// Na samym końcu idzie wynik wymagany od następnego gracza. Bez głównego odczytu jest jedyną treścią komunikatu.
// random zwraca liczbę z [0, 1) i wybiera wariant nagrania.
// Paczka ze zdarzeniem Snajpera daje komunikat tylko ze zdarzeń Snajpera, bez komentarzy i osiągnięć.
// Potrójne pudło w treningu checkoutów to jedna część z wylosowanym nagraniem.
export function announcementFor(
  events: readonly DomainEvent[],
  achievements: readonly AchievementKind[],
  random: () => number,
  options: AnnouncementOptions = {},
): Announcement | null {
  const language = options.language ?? DEFAULT_ANNOUNCER_LANGUAGE;
  if (events.some((event) => SNIPER_EVENT_TYPES.includes(event.type))) {
    return sniperAnnouncement(events, language, options.sniperClips ?? true);
  }
  const texts = announcerTexts(language);
  if (events.some((event) => event.type === 'checkout_triple_miss')) {
    const clip = options.sniperClips === false ? null : pick(CHECKOUT_TRIPLE_MISS_CLIPS, random);
    return { kind: 'checkout_triple_miss', parts: [{ text: texts.checkoutTripleMiss, clip }] };
  }
  const main = mainPart(events, random, language);
  const required = requiredParts(events, language, options.requiredSentenceClips ?? true);
  if (!main) {
    const [first, ...rest] = required;
    return first ? { kind: 'required', parts: [first, ...rest] } : null;
  }
  const parts: [AnnouncementPart, ...AnnouncementPart[]] = [main.part];
  if (
    options.zeroComments === true &&
    main.kind === 'score' &&
    events.some((event) => event.type === 'turn_completed' && event.total === 0)
  ) {
    parts.push(pick(zeroVariants(texts), random));
  }
  for (const kind of ACHIEVEMENT_ORDER) {
    if (achievements.includes(kind)) {
      parts.push({ text: texts[ACHIEVEMENT_TEXT_KEYS[kind]], clip: ACHIEVEMENT_CLIPS[kind] });
    }
  }
  parts.push(...required);
  return { kind: main.kind, parts };
}
