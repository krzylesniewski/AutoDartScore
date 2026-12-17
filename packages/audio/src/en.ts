import type { AnnouncerTexts } from './pl.js';

// Teksty w stylu callera PDC. Interfejs aplikacji zostaje po polsku, po angielsku mówi tylko lektor.
export const en = {
  bust: 'Bust',
  winner: 'Game shot, and the match',
  gameShot: 'Game shot',
  // Główny odczyt mówi już „No score”, więc komentarze go nie powtarzają.
  zero1: 'The board is a little higher up',
  zero2: 'Plenty more darts in that arm',
  achievementTurnRecord: 'New turn record',
  achievementCheckoutRecord: 'New checkout record',
  achievementShortestLeg: 'Shortest leg ever',
  achievementLongestLeg: 'Longest leg ever',
  first100: 'First ton',
  first120: 'First one hundred and twenty',
  first140: 'First one hundred and forty',
  first180: 'First one hundred and eighty',
  sniperSingle: 'Single',
  sniperDouble: 'Double',
  sniperTreble: 'Treble',
  sniperOuterBull: 'Twenty-five',
  sniperBull: 'Bull',
  sniperMiss: 'Miss',
  sniperHit: 'Hit',
  sniperGameOver: 'Game over',
  checkoutTripleMiss: 'Triple miss',
  required: 'Required',
  finisherFailed: 'Not this time',
  finisherClosed: 'Checked out',
} as const satisfies AnnouncerTexts;
