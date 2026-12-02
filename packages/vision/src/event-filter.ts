import type { FixtureEvent, FixtureSession } from './fixtures.js';

// Źródło lotki wpisanej ręcznie w eksporcie zdjęć z telefonu.
export const MANUAL_EVENT_SOURCE = 'manual';

export interface EventSelection {
  readonly sessions: FixtureSession[]; // tylko sesje, w których zostało co najmniej jedno zdarzenie
  readonly skipped: number;
}

// Niepotwierdzony odczyt kamery jako etykieta oceniałby detektor jego własnym wynikiem. Stare etykiety bez source
// i verified liczą się jak wpis ręczny i potwierdzony.
function counts(event: FixtureEvent): boolean {
  if (event.expected.kind !== 'dart') {
    return true;
  }
  return event.source === undefined || event.source === MANUAL_EVENT_SOURCE || event.verified !== false;
}

export function selectEvaluatedEvents(sessions: readonly FixtureSession[], { allSources }: { allSources: boolean }): EventSelection {
  if (allSources) {
    return { sessions: [...sessions], skipped: 0 };
  }
  let skipped = 0;
  const selected: FixtureSession[] = [];
  for (const session of sessions) {
    const events = session.events.filter(counts);
    skipped += session.events.length - events.length;
    if (events.length > 0) {
      selected.push(events.length === session.events.length ? session : { ...session, events });
    }
  }
  return { sessions: selected, skipped };
}
