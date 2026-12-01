import type { ReviewedThrow, ThrowReview } from '@autoscore/schema';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { LastTurn } from '../api/use-match';
import { player, reviewedThrow, snapshot } from '../test/snapshots';
import { TurnPanel } from './TurnPanel';

const twoDarts = snapshot({
  currentPlayerId: 'p1',
  currentDarts: [
    { segment: 20, multiplier: 3 },
    { segment: 19, multiplier: 3 },
  ],
  players: [player('p1', 'Anna', { remaining: 24, legsWon: 0 }), player('p2', 'Bartek', { legsWon: 0 })],
});

describe('TurnPanel', () => {
  it('shows each dart with its points and the turn total', () => {
    render(<TurnPanel state={twoDarts} lastTurn={null} />);
    expect(within(screen.getByLabelText('Rzutka 1')).getByText('T20')).toBeTruthy();
    expect(within(screen.getByLabelText('Rzutka 1')).getByText('60')).toBeTruthy();
    expect(within(screen.getByLabelText('Rzutka 2')).getByText('T19')).toBeTruthy();
    expect(within(screen.getByLabelText('Rzutka 2')).getByText('57')).toBeTruthy();
    expect(screen.getByText('w tej turze')).toBeTruthy();
    expect(screen.getByText('117')).toBeTruthy();
    expect(screen.queryByText('60 + 57')).toBeNull();
  });

  it('marks exactly one slot as waiting for the next dart', () => {
    render(<TurnPanel state={twoDarts} lastTurn={null} />);
    expect(screen.getAllByText('czeka na rzutkę')).toHaveLength(1);
    const waiting = screen.getByLabelText('Rzutka 3');
    expect(waiting.textContent).toBe('czeka na rzutkę');
    expect(waiting.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByLabelText('Rzutka 1').textContent).not.toContain('czeka na rzutkę');
  });

  it('labels the empty slots with their number', () => {
    render(<TurnPanel state={snapshot()} lastTurn={null} />);
    expect(screen.getByLabelText('Rzutka 1').textContent).toBe('czeka na rzutkę');
    for (const name of ['Rzutka 2', 'Rzutka 3']) {
      expect(screen.getByLabelText(name).textContent).toBe(name);
    }
    expect(screen.getByText('0')).toBeTruthy();
  });

  it('shows no waiting slot once the game is over', () => {
    const state = snapshot({
      finished: true,
      currentPlayerId: null,
      winnerId: 'p1',
      players: [player('p1', 'Anna', { remaining: 0, legsWon: 2 }), player('p2', 'Bartek', { legsWon: 1 })],
    });
    render(<TurnPanel state={state} lastTurn={null} />);
    expect(screen.queryByText('czeka na rzutkę')).toBeNull();
    expect(screen.queryByText(/rzuca/)).toBeNull();
  });

  it('shows Bust with its icon instead of the total', () => {
    const state = snapshot({ eventSeq: 7, currentPlayerId: 'p2' });
    const lastTurn: LastTurn = { playerId: 'p1', darts: [{ segment: 20, multiplier: 3 }], total: null, bust: true, eventSeq: 7 };
    render(<TurnPanel state={state} lastTurn={lastTurn} />);
    const bust = screen.getByText('Bust');
    expect(bust.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(within(screen.getByLabelText('Rzutka 1')).getByText('T20')).toBeTruthy();
  });

  it('names the thrower of the closed turn in place of the total label', () => {
    const state = snapshot({ eventSeq: 4, currentPlayerId: 'p2' });
    const lastTurn: LastTurn = {
      playerId: 'p1',
      darts: [
        { segment: 20, multiplier: 1 },
        { segment: 5, multiplier: 1 },
        { segment: 1, multiplier: 1 },
      ],
      total: 26,
      bust: false,
      eventSeq: 4,
    };
    render(<TurnPanel state={state} lastTurn={lastTurn} />);
    expect(screen.getByText('Anna')).toBeTruthy();
    expect(screen.queryByText('w tej turze')).toBeNull();
    expect(screen.getByText('26')).toBeTruthy();
    expect(screen.queryByText('czeka na rzutkę')).toBeNull();
  });

  it('has no button', () => {
    render(<TurnPanel state={twoDarts} lastTurn={null} />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});

describe('TurnPanel with a dart waiting for review', () => {
  const review: ThrowReview = { reason: 'near_wire', flaggedBy: 'system', candidates: [], resolved: null };
  const counted = reviewedThrow('t1', { value: { segment: 20, multiplier: 3 } });
  const pendingDart = reviewedThrow('t2', {
    value: { segment: 5, multiplier: 1 },
    status: 'pending',
    scoring: 'waiting',
    source: 'camera-1',
    confidence: 0.4,
    review,
  });
  const waitingDart = reviewedThrow('t3', { value: { segment: 1, multiplier: 1 }, scoring: 'waiting' });

  function awaiting(lastTurnThrows: ReviewedThrow[], remaining = 441) {
    return snapshot({
      eventSeq: 9,
      currentPlayerId: 'p1',
      currentDarts: [{ segment: 20, multiplier: 3 }],
      players: [player('p1', 'Anna', { remaining, legsWon: 0 }), player('p2', 'Bartek', { legsWon: 0 })],
      lastTurnThrows,
      awaitingReview: true,
    });
  }

  it('shows the pending dart as a dashed button with an icon and do potwierdzenia', () => {
    const onOpenPending = vi.fn();
    render(<TurnPanel state={awaiting([counted, pendingDart])} lastTurn={null} onOpenPending={onOpenPending} />);
    const slot = screen.getByLabelText('Rzutka 2');
    const button = within(slot).getByRole('button', { name: /do potwierdzenia/ });
    expect(button.className).toContain('sc-slot--pending');
    expect(button.textContent).toBe('5do potwierdzenia');
    expect(button.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    fireEvent.click(button);
    expect(onOpenPending).toHaveBeenCalledWith('t2');
  });

  it('shows the counted dart with its points', () => {
    render(<TurnPanel state={awaiting([counted, pendingDart])} lastTurn={null} />);
    const slot = screen.getByLabelText('Rzutka 1');
    expect(slot.className).toContain('sc-slot--filled');
    expect(slot.textContent).toBe('T2060');
  });

  it('shows czeka instead of points for a dart behind the pending one', () => {
    render(<TurnPanel state={awaiting([pendingDart, waitingDart])} lastTurn={null} />);
    const slot = screen.getByLabelText('Rzutka 2');
    expect(slot.className).toContain('sc-slot--filled');
    expect(slot.textContent).toBe('1czeka');
  });

  it('shows Tura czeka with an icon instead of the total', () => {
    render(<TurnPanel state={awaiting([counted, pendingDart])} lastTurn={null} />);
    const total = screen.getByText('Tura czeka');
    expect(total.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(screen.queryByText('60')).not.toBeNull();
    expect(screen.queryByText('65')).toBeNull();
  });

  it('keeps the next empty slot waiting for a dart while the turn can go on', () => {
    render(<TurnPanel state={awaiting([counted, pendingDart])} lastTurn={null} />);
    expect(screen.getByLabelText('Rzutka 3').textContent).toBe('czeka na rzutkę');
  });

  it('shows no waiting slot when the turn as read is over', () => {
    // 60 pozostałych po T20, więc czekające D20 zamyka leg i trzecia rzutka nie ma sensu.
    const checkout = reviewedThrow('t2', { value: { segment: 20, multiplier: 2 }, status: 'pending', scoring: 'waiting', review });
    render(<TurnPanel state={awaiting([counted, checkout], 40)} lastTurn={null} />);
    expect(screen.queryByText('czeka na rzutkę')).toBeNull();
    expect(screen.getByLabelText('Rzutka 3').textContent).toBe('Rzutka 3');
  });

  it('ignores the last closed turn', () => {
    const lastTurn: LastTurn = { playerId: 'p2', darts: [{ segment: 19, multiplier: 3 }], total: 57, bust: false, eventSeq: 9 };
    const state = { ...awaiting([pendingDart]), currentDarts: [] };
    render(<TurnPanel state={state} lastTurn={lastTurn} />);
    expect(screen.queryByText('T19')).toBeNull();
    expect(screen.queryByText('Bartek')).toBeNull();
    expect(screen.getByText('w tej turze')).toBeTruthy();
  });

  it('keeps the fixed panel height', () => {
    const { container } = render(<TurnPanel state={awaiting([counted, pendingDart])} lastTurn={null} />);
    expect(container.querySelector('section')?.className).toContain('h-[60px]');
    expect(container.querySelector('section')?.className).toContain('lg:h-[120px]');
  });
});
