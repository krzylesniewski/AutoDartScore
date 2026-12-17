// Plik nie ma importów, więc skrypt nagrań w spikes/voice wczytuje go wprost.
// Nagrania są przewidziane tylko dla głosów ElevenLabs, więc nie ma ich w EVENT_CLIPS, które wczytuje każdy głos.
export const FINISHER_FAILED_CLIPS = ['events/finisher_failed_1.mp3', 'events/finisher_failed_2.mp3'] as const;
export const FINISHER_CLOSED_CLIP = 'events/finisher_closed.mp3';
