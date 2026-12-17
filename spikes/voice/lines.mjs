// Teksty klipów głosu dla czterech lektorów (pl-m, pl-f, en-m, en-f). Nastrój zależy od sumy tury.
// Ścieżki klipów są te same dla każdego głosu: aplikacja gra je z public/audio/<głos>/.
// Liczby i teksty komunikatów bierzemy wprost z packages/audio (Node 24 sam zdejmuje typy z plików .ts),
// więc nagrania mówią to samo co odczyt tekstowy w aplikacji.
import { en } from '../../packages/audio/src/en.ts';
import { FINISHER_CLOSED_CLIP, FINISHER_FAILED_CLIPS } from '../../packages/audio/src/finisher-speech.ts';
import { pl } from '../../packages/audio/src/pl.ts';
import { requiredClip, requiredScores, requiredText } from '../../packages/audio/src/required-speech.ts';
import { allSniperTargets, sniperTargetClip, sniperTargetText } from '../../packages/audio/src/sniper-speech.ts';
import { spokenNumberEn } from '../../packages/audio/src/spoken-number-en.ts';
import { spokenNumber } from '../../packages/audio/src/spoken-number.ts';

export const VOICES = ['pl-m', 'pl-f', 'en-m', 'en-f'];

export const languageOf = (voice) => voice.slice(0, 2);

// 180 dla każdego głosu w jednym miejscu: energicznie i radośnie. Bez [deep voice] i bez dramatycznej pauzy,
// bo [deep voice] robi z głosu kobiecego męski.
export const ONE_EIGHTY = {
  'pl-m': '[excited] [shouting] Sto osiemdziesiąąąt!!!',
  'pl-f': '[excited] [shouting] Sto osiemdziesiąąąt!!!',
  'en-m': '[excited] [shouting] One hundred and eightyyyy!!!',
  'en-f': '[excited] [shouting] One hundred and eightyyyy!!!',
};

const LANGUAGES = {
  pl: { spoken: spokenNumber, texts: pl },
  en: { spoken: spokenNumberEn, texts: en },
};

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// Sumy, których nie da się rzucić trzema rzutkami: nie generujemy ich.
const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);

export function mood(total) {
  if (total <= 20) return 'disappointed';
  if (total <= 40) return 'bored';
  if (total <= 80) return 'normal';
  if (total <= 120) return 'excited';
  return 'hyped';
}

function scoreText(voice, total) {
  const word = capital(LANGUAGES[languageOf(voice)].spoken(total));
  // Zero to po polsku „Zero”, po angielsku „No score”.
  if (total === 0) return `[sighs] ${word}.`;
  if (total === 180) return ONE_EIGHTY[voice];
  switch (mood(total)) {
    case 'disappointed':
      return `[sighs] ${word}...`;
    case 'bored':
      return `[bored] ${word}.`;
    case 'normal':
      return `${word}.`;
    case 'excited':
      return `[excited] ${word}!`;
    case 'hyped':
      return `[excited] ${word}!!`;
  }
}

export function scoresFor(voice) {
  return Array.from({ length: 181 }, (_, total) => total)
    .filter((total) => !IMPOSSIBLE.has(total))
    .map((total) => ({ file: `scores/${total}.mp3`, text: scoreText(voice, total) }));
}

// Bust, game shot i zwycięzca mają własne, dłuższe teksty. Teksty aplikacji (pl.ts, en.ts) są tylko odczytem zapasowym.
const BASE_EVENTS = {
  pl: [
    { file: 'events/bust_1.mp3', text: '[laughs] Bust! Za dużo dobrego.' },
    { file: 'events/bust_2.mp3', text: 'Bust. Wracamy do punktu wyjścia.' },
    { file: 'events/bust_3.mp3', text: '[sighs] Bust. Matematyka boli.' },
    { file: 'events/game_shot.mp3', text: '[excited] Game shot!' },
    { file: 'events/winner_1.mp3', text: '[excited] Mamy zwycięzcę!' },
    { file: 'events/winner_2.mp3', text: '[shouting] Koniec gry! Gratulacje!' },
  ],
  en: [
    { file: 'events/bust_1.mp3', text: '[laughs] Bust! Too much of a good thing.' },
    { file: 'events/bust_2.mp3', text: 'Bust. Back to where we started.' },
    { file: 'events/bust_3.mp3', text: '[sighs] Bust. The maths hurts.' },
    { file: 'events/game_shot.mp3', text: '[excited] Game shot!' },
    { file: 'events/winner_1.mp3', text: `[excited] ${en.winner}!` },
    { file: 'events/winner_2.mp3', text: `[shouting] ${en.winner}! Congratulations!` },
  ],
};

// Osiągnięcia i komentarze do zera: teksty z aplikacji, nastrój z tagu. Tagi są te same w obu językach.
function achievementAndZeroEvents(texts) {
  return [
    { file: 'events/first_100.mp3', text: `[excited] ${texts.first100}!` },
    { file: 'events/first_120.mp3', text: `[excited] ${texts.first120}!` },
    { file: 'events/first_140.mp3', text: `[excited] ${texts.first140}!` },
    { file: 'events/first_180.mp3', text: `[excited] [shouting] ${texts.first180}!!` },
    { file: 'events/achievement_turn_record.mp3', text: `[excited] ${texts.achievementTurnRecord}!` },
    { file: 'events/achievement_checkout_record.mp3', text: `[excited] ${texts.achievementCheckoutRecord}!` },
    { file: 'events/achievement_shortest_leg.mp3', text: `[excited] ${texts.achievementShortestLeg}!` },
    { file: 'events/achievement_longest_leg.mp3', text: `[sighs] ${texts.achievementLongestLeg}...` },
    { file: 'events/zero_1.mp3', text: `[sarcastic] ${texts.zero1}.` },
    { file: 'events/zero_2.mp3', text: `[sighs] ${texts.zero2}.` },
  ];
}

export function eventsFor(voice) {
  const language = languageOf(voice);
  return [...BASE_EVENTS[language], ...achievementAndZeroEvents(LANGUAGES[language].texts)];
}

// Snajper: zapowiedź każdego z 62 pól, dwa warianty pudła, trafienie i koniec gry. Liczbę rzutek czytają klipy scores/.
export function sniperLinesFor(voice) {
  const { spoken, texts } = LANGUAGES[languageOf(voice)];
  return [
    ...allSniperTargets().map((target) => ({
      file: sniperTargetClip(target),
      text: `${capital(sniperTargetText(target, texts, spoken))}.`,
    })),
    { file: 'events/sniper_miss_1.mp3', text: `${texts.sniperMiss}.` },
    { file: 'events/sniper_miss_2.mp3', text: `[sighs] ${texts.sniperMiss}...` },
    { file: 'events/sniper_hit.mp3', text: `[excited] ${texts.sniperHit}!` },
    { file: 'events/sniper_game_over.mp3', text: `[excited] ${texts.sniperGameOver}!` },
  ];
}

// Trening checkoutów: dwa warianty potrójnego pudła, losowane w aplikacji.
export function checkoutLinesFor(voice) {
  const { texts } = LANGUAGES[languageOf(voice)];
  return [
    { file: 'events/checkout_triple_miss_1.mp3', text: `[excited] ${texts.checkoutTripleMiss}!` },
    { file: 'events/checkout_triple_miss_2.mp3', text: `[laughs] ${texts.checkoutTripleMiss}!` },
  ];
}

// Wynik wymagany od następnego gracza: całe zdanie dla każdego wyniku, który da się zamknąć w jednej turze.
export function requiredLinesFor(voice) {
  const { spoken, texts } = LANGUAGES[languageOf(voice)];
  return requiredScores().map((score) => ({ file: requiredClip(score), text: `${requiredText(score, texts, spoken)}.` }));
}

// Finisher: dwa warianty nieudanego podejścia, grane na zmianę, i zamknięcie. Wymagany wynik, liczbę podejść i koniec gry
// czytają klipy required/, scores/ i events/sniper_game_over.mp3.
export function finisherLinesFor(voice) {
  const { texts } = LANGUAGES[languageOf(voice)];
  return [
    { file: FINISHER_FAILED_CLIPS[0], text: `${texts.finisherFailed}.` },
    { file: FINISHER_FAILED_CLIPS[1], text: `[sighs] ${texts.finisherFailed}...` },
    { file: FINISHER_CLOSED_CLIP, text: `[excited] ${texts.finisherClosed}!` },
  ];
}

// Humor po liczbie z pierwszej wersji spike'u. Aplikacja ich nie gra, więc nie wchodzą do zestawu all; tylko po polsku.
const comments = {
  disappointed: [
    '[sighs] No cóż... bywa.',
    'Tarcza jest trochę wyżej.',
    '[sarcastic] Rozgrzewka, prawda?',
    'Może jutro będzie lepiej.',
    '[sighs] Nawet nie skomentuję.',
  ],
  bored: ['[bored] Mhm.', 'Szału nie ma.', '[yawns] Przepraszam, zasnąłem.', 'Poprawnie. I tyle.'],
  normal: ['Solidnie.', 'Do przodu.', 'Dobra robota.'],
  excited: ['[excited] O, ładnie!', 'Teraz rozmawiamy!', '[excited] Ktoś tu się rozgrzał!'],
  hyped: ['[excited] Co za tura!', '[laughs] Tarcza płacze!', '[excited] Niesamowite! Zróbcie mu zdjęcie!'],
};

export const commentLines = Object.entries(comments).flatMap(([name, lines]) =>
  lines.map((text, index) => ({ file: `comments/${name}_${index + 1}.mp3`, text })),
);

// Próbka do odsłuchu przed pełnym generowaniem: po jednej liczbie z każdego nastroju, 180 i bust.
const SAMPLE = ['scores/7.mp3', 'scores/26.mp3', 'scores/60.mp3', 'scores/100.mp3', 'scores/140.mp3', 'scores/180.mp3', 'events/bust_1.mp3'];

// Zestawy klipów jednego głosu: all to wszystko, co gra aplikacja (172 sumy, 16 zdarzeń, 66 klipów Snajpera,
// 2 klipy treningu checkoutów, 162 klipy wymaganego wyniku i 3 klipy Finishera), sniper to tylko klipy Snajpera, checkouts
// tylko klipy treningu checkoutów, required tylko klipy wymaganego wyniku, a finisher tylko klipy Finishera.
export function linesFor(voice, set) {
  const all = [
    ...scoresFor(voice),
    ...eventsFor(voice),
    ...sniperLinesFor(voice),
    ...checkoutLinesFor(voice),
    ...requiredLinesFor(voice),
    ...finisherLinesFor(voice),
  ];
  switch (set) {
    case 'all':
      return all;
    case 'sniper':
      return sniperLinesFor(voice);
    case 'checkouts':
      return checkoutLinesFor(voice);
    case 'required':
      return requiredLinesFor(voice);
    case 'finisher':
      return finisherLinesFor(voice);
    case 'comments':
      return languageOf(voice) === 'pl' ? commentLines : [];
    default:
      return all.filter((line) => SAMPLE.includes(line.file));
  }
}
