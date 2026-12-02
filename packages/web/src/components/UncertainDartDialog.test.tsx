import type { ReviewCandidate, ReviewedThrow, ThrowReview } from '@autoscore/schema';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ThrowPhoto } from '../camera/use-throw-photo';
import { reviewedThrow } from '../test/snapshots';
import { UncertainDartDialog } from './UncertainDartDialog';

const CANDIDATES: ReviewCandidate[] = [
  { segment: 1, multiplier: 1, probability: 0.12 },
  { segment: 5, multiplier: 1, probability: 0.48 },
  { segment: 18, multiplier: 1, probability: 0.04 },
  { segment: 20, multiplier: 1, probability: 0.31 },
];

function pendingThrow(review: Partial<ThrowReview> = {}, overrides: Partial<ReviewedThrow> = {}): ReviewedThrow {
  return reviewedThrow('t2', {
    value: { segment: 5, multiplier: 1 },
    reading: { segment: 5, multiplier: 1 },
    status: 'pending',
    scoring: 'waiting',
    source: 'camera-1',
    confidence: 0.4,
    review: { reason: 'near_wire', flaggedBy: 'system', candidates: CANDIDATES, resolved: null, ...review },
    ...overrides,
  });
}

function renderDialog(entry: ReviewedThrow = pendingThrow(), disabled = false, photo: ThrowPhoto | null = null) {
  const handlers = { onPick: vi.fn(), onOther: vi.fn(), onClose: vi.fn() };
  render(<UncertainDartDialog entry={entry} dartNumber={2} disabled={disabled} {...handlers} photo={photo} />);
  return handlers;
}

const PHOTO: ThrowPhoto = { url: 'blob:dart/2', width: 748, height: 600 };

function dialog(): HTMLElement {
  return screen.getByRole('dialog', { name: 'Lotka 2' });
}

function candidateButtons(): HTMLElement[] {
  const section = within(dialog()).getByRole('region', { name: 'Najbardziej prawdopodobne' });
  return within(section).getAllByRole('button');
}

describe('UncertainDartDialog', () => {
  it('shows the dart number as the title and the reason under it', () => {
    renderDialog();
    expect(within(dialog()).getByRole('heading', { name: 'Lotka 2' })).toBeTruthy();
    expect(within(dialog()).getByText('Grot przy drucie')).toBeTruthy();
  });

  it.each([
    ['low_confidence', 'Niska pewność odczytu'],
    ['detector_disagreement', 'Rozbieżne odczyty'],
    ['occlusion', 'Zasłonięty grot'],
    ['manual', 'Oznaczona przez gracza'],
  ] as const)('names the reason %s', (reason, text) => {
    renderDialog(pendingThrow({ reason }));
    expect(within(dialog()).getByText(text)).toBeTruthy();
  });

  it('says what the camera sees for a system flag', () => {
    renderDialog();
    expect(within(dialog()).getByText('Kamera widzi 5, ale nie jest pewna. Wybierz właściwe pole.')).toBeTruthy();
  });

  it('says what was entered for a player flag', () => {
    renderDialog(pendingThrow({ flaggedBy: 'player', reason: 'manual', candidates: [] }, { source: 'keypad', confidence: 1 }));
    expect(within(dialog()).getByText('Wpisano 5. Wybierz właściwe pole.')).toBeTruthy();
  });

  it('lists at most 3 candidates from the most likely, each with a bar, percent and points', () => {
    renderDialog();
    const buttons = candidateButtons();
    expect(buttons.map((button) => button.textContent)).toEqual(['548%5 pkt', '2031%20 pkt', '112%1 pkt']);
    const bar = buttons[0]?.querySelector('.sc-progress.sc-progress--current');
    expect(bar?.getAttribute('aria-hidden')).toBe('true');
    expect(bar?.querySelector('span')?.style.width).toBe('48%');
  });

  it('picks the segment and multiplier of a clicked candidate', () => {
    const { onPick } = renderDialog();
    fireEvent.click(candidateButtons()[1] as HTMLElement);
    expect(onPick).toHaveBeenCalledWith({ segment: 20, multiplier: 1 });
  });

  it('has no Potwierdź when the reading is one of the candidates', () => {
    renderDialog();
    expect(within(dialog()).queryByRole('button', { name: /^Potwierdź/ })).toBeNull();
  });

  it('offers Potwierdź when the reading is not among the shown candidates', () => {
    const { onPick } = renderDialog(pendingThrow({}, { value: { segment: 18, multiplier: 1 } }));
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Potwierdź 18' }));
    expect(onPick).toHaveBeenCalledWith({ segment: 18, multiplier: 1 });
  });

  it('offers Potwierdź and no candidate section for a keypad dart flagged by the player', () => {
    renderDialog(pendingThrow({ flaggedBy: 'player', reason: 'manual', candidates: [] }, { value: { segment: 20, multiplier: 3 } }));
    expect(within(dialog()).getByRole('button', { name: 'Potwierdź T20' })).toBeTruthy();
    expect(within(dialog()).queryByText('Najbardziej prawdopodobne')).toBeNull();
  });

  it('picks a miss for Pudło lub odbita', () => {
    const { onPick } = renderDialog();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Pudło lub odbita' }));
    expect(onPick).toHaveBeenCalledWith({ segment: 0, multiplier: 0 });
  });

  it('calls onOther for Inne pole', () => {
    const { onOther, onPick } = renderDialog();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Inne pole' }));
    expect(onOther).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('closes on Zamknij and on Escape', () => {
    const { onClose, onPick } = renderDialog();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Zamknij' }));
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('shows the footer', () => {
    renderDialog();
    expect(within(dialog()).getByText('Wybór od razu przelicza turę.')).toBeTruthy();
  });

  it('disables every pick but keeps Zamknij when disabled', () => {
    renderDialog(pendingThrow({}, { value: { segment: 18, multiplier: 1 } }), true);
    const buttons = within(dialog()).getAllByRole<HTMLButtonElement>('button');
    const enabled = buttons.filter((button) => !button.disabled).map((button) => button.textContent);
    expect(enabled).toEqual(['Zamknij']);
    expect(buttons.length).toBe(7);
  });

  it('has no photo without one', () => {
    renderDialog();
    expect(dialog().querySelector('img')).toBeNull();
    expect(within(dialog()).queryByRole('img')).toBeNull();
  });

  it('shows the photo with the tip marked between the sentence and the candidates', () => {
    renderDialog(pendingThrow({ tip: { x: 400, y: 300 } }), false, PHOTO);
    const photo = within(dialog()).getByRole('img', { name: 'Zdjęcie lotki 2 z kamery' });
    expect(photo.getAttribute('viewBox')).toBe('280 180 240 240');
    expect(photo.querySelector('image')?.getAttribute('href')).toBe('blob:dart/2');
    expect(photo.querySelector('circle')?.getAttribute('aria-hidden')).toBe('true');
    const sentence = within(dialog()).getByText('Kamera widzi 5, ale nie jest pewna. Wybierz właściwe pole.');
    const candidates = within(dialog()).getByRole('region', { name: 'Najbardziej prawdopodobne' });
    expect(sentence.compareDocumentPosition(photo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(photo.compareDocumentPosition(candidates) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the whole photo without a marker when the dart has no tip', () => {
    renderDialog(pendingThrow(), false, PHOTO);
    const photo = within(dialog()).getByRole('img', { name: 'Zdjęcie lotki 2 z kamery' });
    expect(photo.getAttribute('viewBox')).toBe('0 0 748 600');
    expect(photo.querySelector('circle')).toBeNull();
  });

  it('says that the camera saw a dart without a read field and offers no Potwierdź', () => {
    const { onPick } = renderDialog(
      pendingThrow(
        { reason: 'low_confidence', candidates: [] },
        { value: { segment: 0, multiplier: 0 }, reading: { segment: 0, multiplier: 0 }, confidence: 0, source: 'phone-0123456789abcdef' },
      ),
    );
    expect(within(dialog()).getByText('Kamera zauważyła lotkę, ale nie odczytała pola. Wybierz właściwe pole.')).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: /^Potwierdź/ })).toBeNull();
    expect(within(dialog()).queryByText('Najbardziej prawdopodobne')).toBeNull();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Pudło lub odbita' }));
    expect(onPick).toHaveBeenCalledWith({ segment: 0, multiplier: 0 });
    expect(within(dialog()).getByRole('button', { name: 'Inne pole' })).toBeTruthy();
  });
});
