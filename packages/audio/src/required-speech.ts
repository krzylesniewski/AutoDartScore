// Plik ma tylko importy typów, więc skrypt nagrań w spikes/voice wczytuje go wprost.
import type { AnnouncerTexts } from './pl.js';

// Ma je tylko oryginalny głos, więc nie ma go w EVENT_CLIPS, które wczytuje każdy głos.
export const REQUIRED_PREFIX_CLIP = 'events/required_prefix.mp3';

const MIN_CHECKOUT = 2;
const MAX_CHECKOUT = 170;
// Tych wyników z przedziału 2-170 nie da się zamknąć trzema rzutkami z double-out.
const NO_CHECKOUT: readonly number[] = [159, 162, 163, 165, 166, 168, 169];

// Czy wynik da się zamknąć w jednej turze z double-out.
export function isRequiredScore(remaining: number): boolean {
  return Number.isInteger(remaining) && remaining >= MIN_CHECKOUT && remaining <= MAX_CHECKOUT && !NO_CHECKOUT.includes(remaining);
}

// Wszystkie 162 wyniki, które da się zamknąć w jednej turze, rosnąco.
export function requiredScores(): number[] {
  return Array.from({ length: MAX_CHECKOUT + 1 }, (_, score) => score).filter(isRequiredScore);
}

// Ścieżka nagrania całego zdania względem folderu głosu, na przykład required/24.mp3.
export function requiredClip(remaining: number): string {
  return `required/${remaining}.mp3`;
}

// Całe zdanie, na przykład „Wymagane dwadzieścia cztery”. spoken zamienia liczbę na słowa w języku lektora.
export function requiredText(remaining: number, texts: AnnouncerTexts, spoken: (value: number) => string): string {
  return `${texts.required} ${spoken(remaining)}`;
}
