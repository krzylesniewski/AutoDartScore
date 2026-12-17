export const pl = {
  bust: 'Bust',
  winner: 'Zwycięzca',
  gameShot: 'Game shot',
  // Główny odczyt mówi już „zero”, więc komentarze go nie powtarzają.
  zero1: 'Tarcza wisi trochę wyżej',
  zero2: 'Następnym razem będzie lepiej',
  achievementTurnRecord: 'Nowy rekord tury',
  achievementCheckoutRecord: 'Nowy rekord zamknięcia',
  achievementShortestLeg: 'Najkrótszy leg w historii',
  achievementLongestLeg: 'Najdłuższy leg w historii',
  first100: 'Pierwsza setka',
  first120: 'Pierwsze sto dwadzieścia',
  first140: 'Pierwsze sto czterdzieści',
  first180: 'Pierwsze sto osiemdziesiąt',
  sniperSingle: 'Single',
  sniperDouble: 'Double',
  sniperTreble: 'Treble',
  sniperOuterBull: 'Dwadzieścia pięć',
  sniperBull: 'Bull',
  sniperMiss: 'Pudło',
  sniperHit: 'Trafione',
  sniperGameOver: 'Koniec gry',
  checkoutTripleMiss: 'Potrójne pudło',
  required: 'Wymagane',
  finisherFailed: 'Nie tym razem',
  finisherClosed: 'Zamknięte',
} as const;

// Teksty komunikatów jednego języka lektora. Każdy język ma te same klucze co pl.
export type AnnouncerTexts = { readonly [Key in keyof typeof pl]: string };
