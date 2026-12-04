import type { CameraCalibration } from '@autoscore/schema';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDartCheck, type DartCheck as DartCheckResult } from '../camera/use-dart-check';
import { fakeStream, fakeTrack } from '../test/fake-camera';
import { DartCheck } from './DartCheck';

// Sam odczyt z klatek testuje use-dart-check.test.ts. Tu liczy się tylko to, co widzi gracz.
vi.mock('../camera/use-dart-check', () => ({ useDartCheck: vi.fn() }));

const calibration: CameraCalibration = {
  imageWidth: 1920,
  imageHeight: 1080,
  points: [
    { x: 960, y: 200 },
    { x: 1300, y: 540 },
    { x: 960, y: 880 },
    { x: 620, y: 540 },
  ],
};
const photo = { url: 'blob:check/1', width: 600, height: 600 };

let check: DartCheckResult;

beforeEach(() => {
  check = { state: { status: 'waiting' }, sizeMismatch: false, next: vi.fn() };
  vi.mocked(useDartCheck).mockImplementation(() => check);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderCheck(onClose = vi.fn()) {
  render(<DartCheck stream={fakeStream(fakeTrack())} calibration={calibration} detector={vi.fn()} onClose={onClose} />);
  return onClose;
}

describe('DartCheck', () => {
  it('asks for a dart and offers only the end of the check while waiting', () => {
    const onClose = renderCheck();
    expect(screen.getByRole('region', { name: 'Sprawdź lotkę' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Wbij lotkę w tarczę');
    expect(screen.queryByRole('button', { name: 'Sprawdź kolejną lotkę' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Zakończ sprawdzanie' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the photo, the read, the confidence, the reason and the top three candidates', () => {
    check = {
      ...check,
      state: {
        status: 'read',
        dart: 2,
        photo,
        detection: {
          kind: 'dart',
          hit: { segment: 20, multiplier: 3 },
          confidence: 0.87,
          reason: 'near_wire',
          tip: { x: 300, y: 300 },
          candidates: [
            { segment: 1, multiplier: 3, probability: 0.05 },
            { segment: 20, multiplier: 3, probability: 0.87 },
            { segment: 5, multiplier: 3, probability: 0.06 },
            { segment: 20, multiplier: 1, probability: 0.02 },
          ],
        },
      },
    };
    renderCheck();
    expect(screen.getByRole('img', { name: /2/ })).toBeTruthy();
    expect(screen.getByText('Odczyt: T20')).toBeTruthy();
    expect(screen.getByText('Pewność 87 %')).toBeTruthy();
    expect(screen.getByText('Grot przy drucie')).toBeTruthy();
    const candidates = screen.getByRole('region', { name: 'Najbardziej prawdopodobne' });
    expect([...candidates.querySelectorAll('li')].map((item) => item.textContent)).toEqual(['T2087%', 'T56%', 'T15%']);
    fireEvent.click(screen.getByRole('button', { name: 'Sprawdź kolejną lotkę' }));
    expect(check.next).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a dart without a read field', { kind: 'dart', hit: null, confidence: 0.2, candidates: [], reason: 'occlusion' } as const],
    ['a detector error', null],
  ])('says the phone saw %s but read no field', (_name, detection) => {
    check = { ...check, state: { status: 'read', dart: 1, photo: null, detection } };
    renderCheck();
    expect(screen.getByText('Kamera zauważyła lotkę, ale nie odczytała pola.')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('warns about a camera size other than the calibration', () => {
    check = { ...check, sizeMismatch: true };
    renderCheck();
    expect(screen.getByText(/nie pasuje do zapisanej kalibracji/)).toBeTruthy();
  });
});
