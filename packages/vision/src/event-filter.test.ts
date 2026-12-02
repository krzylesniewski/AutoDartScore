import { describe, expect, it } from 'vitest';
import { selectEvaluatedEvents } from './event-filter.js';
import type { ExpectedEvent, FixtureEvent, FixtureSession } from './fixtures.js';

const DART: ExpectedEvent = { kind: 'dart', segment: 20, multiplier: 1 };
const PHONE = 'phone-0123456789abcdef';

function event(id: string, extra: Partial<FixtureEvent> = {}): FixtureEvent {
  return { id, expected: DART, beforePath: `${id}-before.jpg`, afterPath: `${id}-after.jpg`, ...extra };
}

function session(name: string, events: FixtureEvent[]): FixtureSession {
  return { name, dir: name, events, calibration: null };
}

function ids(sessions: readonly FixtureSession[]): string[][] {
  return sessions.map((item) => item.events.map((entry) => entry.id));
}

const MIXED = [
  session('phone-m1', [
    event('manual', { source: 'manual', verified: true }),
    event('untouched', { source: PHONE, verified: false }),
    event('verified', { source: PHONE, verified: true }),
    event('phone-no-flag', { source: PHONE }),
    event('manual-unverified', { source: 'manual', verified: false }),
    event('removal', { expected: { kind: 'removal' }, source: PHONE, verified: false }),
    event('none', { expected: { kind: 'none' }, source: PHONE, verified: false }),
  ]),
  session('phone-m2', [event('only-untouched', { source: PHONE, verified: false })]),
];

describe('selectEvaluatedEvents', () => {
  it('keeps manual and verified darts, removals and nothing-events, and drops a session left empty', () => {
    const { sessions, skipped } = selectEvaluatedEvents(MIXED, { allSources: false });
    expect(ids(sessions)).toEqual([['manual', 'verified', 'phone-no-flag', 'manual-unverified', 'removal', 'none']]);
    expect(skipped).toBe(2);
  });

  it('keeps every event with allSources', () => {
    const { sessions, skipped } = selectEvaluatedEvents(MIXED, { allSources: true });
    expect(ids(sessions)).toEqual(ids(MIXED));
    expect(skipped).toBe(0);
  });

  it('treats labels without source and verified as manual and verified', () => {
    const old = [session('session-1', [event('01'), event('02', { expected: { kind: 'none' } })])];
    const { sessions, skipped } = selectEvaluatedEvents(old, { allSources: false });
    expect(sessions).toEqual(old);
    expect(skipped).toBe(0);
  });
});
