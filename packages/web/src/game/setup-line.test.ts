import { describe, expect, it } from 'vitest';
import { INITIAL_SETUP } from './game-setup';
import { setupLine } from './setup-line';

describe('setupLine', () => {
  it('describes a 1v1', () => {
    expect(setupLine(INITIAL_SETUP)).toBe('301 · Best of 1 · Straight-in, double-out · Losowanie przy starcie');
  });

  it('describes Zabawa', () => {
    expect(setupLine({ ...INITIAL_SETUP, type: 'casual', startingScore: 701 })).toBe(
      '701 · Jeden leg, ranking miejsc · Straight-in, double-out · Losowanie przy starcie',
    );
  });

  it('describes Free run', () => {
    expect(setupLine({ ...INITIAL_SETUP, type: 'practice', practiceMode: 'free_run' })).toBe('Free run · Bez zasad, tylko notuje rzuty');
  });

  it('describes Solo 501', () => {
    expect(setupLine({ ...INITIAL_SETUP, type: 'practice', practiceMode: 'solo_501' })).toBe('Solo 501 · Straight-in, double-out');
  });

  it('describes checkout practice with its range', () => {
    expect(setupLine({ ...INITIAL_SETUP, type: 'practice', practiceMode: 'checkouts' })).toBe(
      'Końcówki · 2-50 · Po pudle ta sama końcówka, nowa po trafieniu albo pominięciu',
    );
    expect(setupLine({ ...INITIAL_SETUP, type: 'practice', practiceMode: 'checkouts', checkoutRange: '51-100' })).toBe(
      'Końcówki · 51-100 · Po pudle ta sama końcówka, nowa po trafieniu albo pominięciu',
    );
  });

  it('describes Snajper', () => {
    expect(setupLine({ ...INITIAL_SETUP, type: 'practice', practiceMode: 'sniper' })).toBe('Wybierz jeszcze 2 pola');
  });

  it('asks for the missing Finisher checkouts', () => {
    const setup = { ...INITIAL_SETUP, type: 'practice', practiceMode: 'finisher' } as const;
    expect(setupLine(setup)).toBe('Wybierz jeszcze 2 zakończenia');
    expect(setupLine({ ...setup, finisherTargets: [121] })).toBe('Wybierz jeszcze 1 zakończenie');
  });

  it('counts the Finisher checkouts and players', () => {
    const setup = { ...INITIAL_SETUP, type: 'practice', practiceMode: 'finisher', finisherTargets: [121, 40, 87, 32] } as const;
    expect(setupLine({ ...setup, playerIds: ['p1', 'p2', 'p3'] })).toBe(
      '4 zakończenia · 3 graczy · bez limitu podejść · zakończenie można pominąć (✗)',
    );
    expect(setupLine({ ...setup, finisherTargets: [...setup.finisherTargets, 60], playerIds: ['p1'] })).toBe(
      '5 zakończeń · 1 gracz · bez limitu podejść · zakończenie można pominąć (✗)',
    );
  });

  it('asks for 1 more field when only 1 is chosen', () => {
    const setup = { ...INITIAL_SETUP, type: 'practice', practiceMode: 'sniper', sniperTargets: [{ segment: 20, multiplier: 2 }] } as const;
    expect(setupLine(setup)).toBe('Wybierz jeszcze 1 pole');
  });

  it('counts the Snajper fields and players', () => {
    const sniperTargets = [
      { segment: 20, multiplier: 2 },
      { segment: 6, multiplier: 1 },
      { segment: 19, multiplier: 3 },
      { segment: 25, multiplier: 2 },
    ] as const;
    const setup = { ...INITIAL_SETUP, type: 'practice', practiceMode: 'sniper', sniperTargets } as const;
    expect(setupLine({ ...setup, playerIds: ['p1', 'p2', 'p3'] })).toBe('4 pola · 3 graczy · bez limitu rzutek · pole można pominąć (✗)');
    expect(setupLine({ ...setup, sniperTargets: [...sniperTargets, { segment: 1, multiplier: 1 }], playerIds: ['p1'] })).toBe(
      '5 pól · 1 gracz · bez limitu rzutek · pole można pominąć (✗)',
    );
  });
});
