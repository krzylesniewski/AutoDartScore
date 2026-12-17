import type { MatchSnapshot } from '@autoscore/schema';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  casual,
  checkoutHistory,
  checkoutPractice,
  checkoutSession,
  finisherPractice,
  player,
  snapshot,
  sniperPractice,
} from '../test/snapshots';
import { MatchHeader } from './MatchHeader';

describe('MatchHeader', () => {
  it('shows the match chips', () => {
    render(<MatchHeader state={snapshot()} voiceEnabled={false} onVoiceChange={vi.fn()} effectsEnabled={true} onEffectsChange={vi.fn()} />);
    expect(screen.getByText('AUTO Score')).toBeTruthy();
    expect(screen.getByText('501')).toBeTruthy();
    expect(screen.getByText('Double-out')).toBeTruthy();
    expect(screen.getByText('Best of 3')).toBeTruthy();
    expect(screen.getByText('Leg 1')).toBeTruthy();
    expect(screen.queryByText('Zabawa')).toBeNull();
  });

  it('shows Zabawa and no Best of in a casual game', () => {
    render(
      <MatchHeader
        state={casual(['Anna', 'Bartek', 'Celina'])}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={vi.fn()}
      />,
    );
    expect(screen.getByText('Zabawa')).toBeTruthy();
    expect(screen.getByText('501')).toBeTruthy();
    expect(screen.queryByText(/Best of/)).toBeNull();
    expect(screen.queryByText(/^Leg /)).toBeNull();
  });

  it('shows Free run without a score or Double-out', () => {
    const state = snapshot({
      type: 'practice',
      practiceMode: 'free_run',
      startingScore: null,
      legsToWin: null,
      players: [player('p1', 'Anna', { remaining: null })],
    });
    render(<MatchHeader state={state} voiceEnabled={false} onVoiceChange={vi.fn()} effectsEnabled={true} onEffectsChange={vi.fn()} />);
    expect(screen.getByText('Free run')).toBeTruthy();
    expect(screen.queryByText('Double-out')).toBeNull();
  });

  it('shows Końcówki and the range without Double-out, round or clock in checkout practice', () => {
    const state = checkoutPractice(checkoutSession([], { range: '51-100' }), { startedAt: '2026-10-21T18:00:00.000Z' });
    render(<MatchHeader state={state} voiceEnabled={false} onVoiceChange={vi.fn()} effectsEnabled={true} onEffectsChange={vi.fn()} />);
    const chips = screen.getAllByRole('listitem').map((chip) => chip.textContent);
    expect(chips).toEqual(['Końcówki', '51-100']);
    expect(screen.queryByText('Double-out')).toBeNull();
    expect(screen.queryByText(/^Kolejka/)).toBeNull();
    expect(screen.queryByRole('timer')).toBeNull();
  });

  it('offers Zakończ trening in checkout practice only after the first attempt', () => {
    const onEndPractice = vi.fn();
    const { unmount } = render(
      <MatchHeader
        state={checkoutPractice()}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={vi.fn()}
        onEndPractice={onEndPractice}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Zakończ trening' })).toBeNull();
    unmount();

    const tried = checkoutPractice(checkoutSession(checkoutHistory([false])));
    render(
      <MatchHeader
        state={tried}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={vi.fn()}
        onAbandon={vi.fn()}
        onEndPractice={onEndPractice}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Porzuć mecz' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Zakończ trening' }));
    expect(onEndPractice).toHaveBeenCalled();
  });

  it('keeps the voice toggle without a state', () => {
    const onVoiceChange = vi.fn();
    render(<MatchHeader state={null} voiceEnabled={false} onVoiceChange={onVoiceChange} effectsEnabled={true} onEffectsChange={vi.fn()} />);
    screen.getByRole('button', { name: 'Głos' }).click();
    expect(onVoiceChange).toHaveBeenCalledWith(true);
    expect(screen.queryByText('Double-out')).toBeNull();
  });

  it('turns the effects off from the header', () => {
    const onEffectsChange = vi.fn();
    render(
      <MatchHeader
        state={snapshot()}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={onEffectsChange}
      />,
    );
    const toggle = screen.getByRole('button', { name: 'Efekty dźwiękowe' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    toggle.click();
    expect(onEffectsChange).toHaveBeenCalledWith(false);
  });

  it('links the mark and the app name to the home page', () => {
    render(<MatchHeader state={null} voiceEnabled={false} onVoiceChange={vi.fn()} effectsEnabled={true} onEffectsChange={vi.fn()} />);
    const home = screen.getByRole('link', { name: 'Strona główna' });
    expect(home.getAttribute('href')).toBe('#/');
    expect(home.querySelector('svg')).not.toBeNull();
  });

  it('offers Porzuć mecz in a 1v1 from the start, before the first leg is completed', () => {
    render(
      <MatchHeader
        state={snapshot({ legIndex: 0 })}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={vi.fn()}
        onAbandon={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Porzuć mecz' })).toBeTruthy();
  });

  it('offers Porzuć mecz in a game in progress with a completed leg', () => {
    const onAbandon = vi.fn();
    render(
      <MatchHeader
        state={snapshot({ legIndex: 1 })}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={vi.fn()}
        onAbandon={onAbandon}
      />,
    );
    screen.getByRole('button', { name: 'Porzuć mecz' }).click();
    expect(onAbandon).toHaveBeenCalled();
    expect(screen.queryByText('Porzucony')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Wznów mecz' })).toBeNull();
  });

  it('shows the Porzucony badge and Wznów mecz in an abandoned game', () => {
    const onResume = vi.fn();
    const state = snapshot({ status: 'abandoned', abandonment: { playerId: 'p1', reason: null, at: '2026-10-15T19:00:00.000Z' } });
    render(
      <MatchHeader
        state={state}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={vi.fn()}
        onResume={onResume}
      />,
    );
    expect(screen.getByText('Porzucony')).toBeTruthy();
    screen.getByRole('button', { name: 'Wznów mecz' }).click();
    expect(onResume).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Porzuć mecz' })).toBeNull();
  });

  it('shows neither in a finished game', () => {
    render(
      <MatchHeader
        state={snapshot({ finished: true })}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Porzuć mecz' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Wznów mecz' })).toBeNull();
    expect(screen.queryByText('Porzucony')).toBeNull();
  });

  describe('practice', () => {
    const freeRun = (darts: number) =>
      snapshot({
        type: 'practice',
        practiceMode: 'free_run',
        startingScore: null,
        legsToWin: null,
        players: [player('p1', 'Anna', { remaining: null, dartsThrownInLeg: darts })],
      });

    it('offers Zakończ trening after the first dart', () => {
      const onEndPractice = vi.fn();
      render(
        <MatchHeader
          state={freeRun(1)}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onEndPractice={onEndPractice}
        />,
      );
      screen.getByRole('button', { name: 'Zakończ trening' }).click();
      expect(onEndPractice).toHaveBeenCalled();
      expect(screen.queryByText('Zakończony')).toBeNull();
    });

    it('offers only Zakończ trening in a Free run and in a Solo 501', () => {
      const { unmount } = render(
        <MatchHeader
          state={freeRun(1)}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onAbandon={vi.fn()}
          onEndPractice={vi.fn()}
        />,
      );
      expect(screen.queryByRole('button', { name: 'Porzuć mecz' })).toBeNull();
      unmount();

      const solo = snapshot({
        type: 'practice',
        practiceMode: 'solo_501',
        legsToWin: null,
        players: [player('p1', 'Anna', { dartsThrownInLeg: 3 })],
      });
      render(
        <MatchHeader
          state={solo}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onAbandon={vi.fn()}
          onEndPractice={vi.fn()}
        />,
      );
      expect(screen.queryByRole('button', { name: 'Porzuć mecz' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Zakończ trening' })).toBeTruthy();
    });

    it('hides Zakończ trening with 0 darts and in a 1v1', () => {
      const { unmount } = render(
        <MatchHeader
          state={freeRun(0)}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onEndPractice={vi.fn()}
        />,
      );
      expect(screen.queryByRole('button', { name: 'Zakończ trening' })).toBeNull();
      unmount();

      const match = snapshot({
        legIndex: 1,
        players: [player('p1', 'Anna', { legsWon: 1, dartsThrownInLeg: 3 }), player('p2', 'Bartek', { legsWon: 0, dartsThrownInLeg: 3 })],
      });
      render(
        <MatchHeader
          state={match}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onEndPractice={vi.fn()}
        />,
      );
      expect(screen.queryByRole('button', { name: 'Zakończ trening' })).toBeNull();
    });

    it('shows the Zakończony chip with an icon and no resume in an ended session', () => {
      const state = { ...freeRun(4), status: 'ended' as const, endedAt: '2026-10-15T19:00:00.000Z' };
      render(
        <MatchHeader
          state={state}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onEndPractice={vi.fn()}
          onResume={vi.fn()}
        />,
      );
      const chip = screen.getByText('Zakończony');
      expect(chip.querySelector('svg')).not.toBeNull();
      expect(screen.queryByRole('button', { name: 'Zakończ trening' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Wznów mecz' })).toBeNull();
    });
  });

  describe('menu', () => {
    function toggle(): HTMLElement {
      return screen.getByRole('button', { name: 'Menu gry' });
    }

    function panel(): HTMLElement {
      const panelElement = document.getElementById(toggle().getAttribute('aria-controls') ?? '');
      if (!panelElement) {
        throw new Error('no panel');
      }
      return panelElement;
    }

    it('opens and closes the panel with the toggle', () => {
      render(
        <MatchHeader
          state={snapshot({ legIndex: 1 })}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onAbandon={vi.fn()}
        />,
      );
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(within(panel()).getByRole('button', { name: 'Porzuć mecz' })).toBeTruthy();
      expect(within(panel()).getByRole('button', { name: 'Głos' })).toBeTruthy();
      expect(panel().contains(screen.getByText('Best of 3'))).toBe(false);

      fireEvent.click(toggle());
      expect(toggle().getAttribute('aria-expanded')).toBe('true');

      fireEvent.click(toggle());
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });

    it('closes on Escape and returns the focus to the toggle', () => {
      render(
        <MatchHeader state={snapshot()} voiceEnabled={false} onVoiceChange={vi.fn()} effectsEnabled={true} onEffectsChange={vi.fn()} />,
      );
      fireEvent.click(toggle());
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(toggle());
    });

    it('closes on a pointer down outside the menu and stays open on one inside it', () => {
      render(
        <MatchHeader
          state={snapshot({ legIndex: 1 })}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onAbandon={vi.fn()}
        />,
      );
      fireEvent.click(toggle());
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Porzuć mecz' }));
      expect(toggle().getAttribute('aria-expanded')).toBe('true');

      fireEvent.pointerDown(document.body);
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });

    it('calls onAbandon from the menu and closes it', () => {
      const onAbandon = vi.fn();
      render(
        <MatchHeader
          state={snapshot({ legIndex: 1 })}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onAbandon={onAbandon}
        />,
      );
      fireEvent.click(toggle());
      fireEvent.click(screen.getByRole('button', { name: 'Porzuć mecz' }));
      expect(onAbandon).toHaveBeenCalled();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });

    it('stays open after the voice toggle', () => {
      const onVoiceChange = vi.fn();
      render(
        <MatchHeader
          state={snapshot()}
          voiceEnabled={false}
          onVoiceChange={onVoiceChange}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
        />,
      );
      fireEvent.click(toggle());
      fireEvent.click(screen.getByRole('button', { name: 'Głos' }));
      expect(onVoiceChange).toHaveBeenCalledWith(true);
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
    });

    it('keeps the status chip in the bar, orders it before the actions and renders each action once', () => {
      const onResume = vi.fn();
      const state = snapshot({ status: 'abandoned', abandonment: { playerId: 'p1', reason: null, at: '2026-10-15T19:00:00.000Z' } });
      render(
        <MatchHeader
          state={state}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onResume={onResume}
        />,
      );
      const header = screen.getByRole('banner');
      const chip = screen.getByText('Porzucony');
      expect(header.contains(chip)).toBe(true);
      expect(panel().contains(chip)).toBe(false);
      expect(header.contains(screen.getByRole('timer'))).toBe(true);
      expect(panel().contains(screen.getByRole('timer'))).toBe(false);
      expect(chip.compareDocumentPosition(panel()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(panel()).getByRole('button', { name: 'Wznów mecz' })).toBeTruthy();
      for (const name of ['Wznów mecz', 'Głos', 'Efekty dźwiękowe', 'Menu gry']) {
        expect(screen.getAllByRole('button', { name })).toHaveLength(1);
      }
      fireEvent.click(toggle());
      fireEvent.click(screen.getByRole('button', { name: 'Wznów mecz' }));
      expect(onResume).toHaveBeenCalled();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });

    it('renders Porzuć mecz and Zakończ trening once', () => {
      const { unmount } = render(
        <MatchHeader
          state={snapshot({ legIndex: 1 })}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onAbandon={vi.fn()}
        />,
      );
      expect(screen.getAllByRole('button', { name: 'Porzuć mecz' })).toHaveLength(1);
      unmount();

      const onEndPractice = vi.fn();
      const freeRun = snapshot({
        type: 'practice',
        practiceMode: 'free_run',
        startingScore: null,
        legsToWin: null,
        players: [player('p1', 'Anna', { remaining: null, dartsThrownInLeg: 1 })],
      });
      render(
        <MatchHeader
          state={freeRun}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onEndPractice={onEndPractice}
        />,
      );
      expect(screen.getAllByRole('button', { name: 'Zakończ trening' })).toHaveLength(1);
      fireEvent.click(toggle());
      fireEvent.click(screen.getByRole('button', { name: 'Zakończ trening' }));
      expect(onEndPractice).toHaveBeenCalled();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });
  });

  describe('round and leg clock', () => {
    const NOW = '2026-10-21T18:10:41.000Z';
    const freeRun = (overrides: Partial<MatchSnapshot> = {}) =>
      snapshot({
        type: 'practice',
        practiceMode: 'free_run',
        startingScore: null,
        legsToWin: null,
        round: null,
        players: [player('p1', 'Anna', { remaining: null, dartsThrownInLeg: 1 })],
        ...overrides,
      });

    function renderHeader(state: MatchSnapshot) {
      return render(
        <MatchHeader state={state} voiceEnabled={false} onVoiceChange={vi.fn()} effectsEnabled={true} onEffectsChange={vi.fn()} />,
      );
    }

    function tick(ms: number): void {
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    }

    function startClock(): void {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(NOW));
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      ['a 1v1', snapshot({ round: 7 })],
      ['a casual game', casual(['Anna', 'Bartek', 'Celina'], { round: 7 })],
      ['Solo 501', snapshot({ type: 'practice', practiceMode: 'solo_501', legsToWin: null, round: 7, players: [player('p1', 'Anna')] })],
    ])('shows Kolejka 7 in %s', (_name, state) => {
      renderHeader(state);
      expect(screen.getByText('Kolejka 7')).toBeTruthy();
      expect(screen.getByRole('timer', { name: 'Czas lega 0 min 0 s' })).toBeTruthy();
    });

    it('shows only the session clock in Free run', () => {
      startClock();
      renderHeader(freeRun({ startedAt: '2026-10-21T18:00:00.000Z', legStartedAt: '2026-10-21T18:00:00.000Z' }));
      expect(screen.queryByText(/^Kolejka/)).toBeNull();
      expect(screen.getByRole('timer', { name: 'Czas sesji 10 min 41 s' }).textContent).toContain('10:41');
      expect(screen.queryByRole('timer', { name: /^Czas lega/ })).toBeNull();
    });

    it('ticks every second without aria-live', () => {
      startClock();
      renderHeader(snapshot({ legStartedAt: '2026-10-21T18:10:00.000Z' }));
      const timer = screen.getByRole('timer', { name: 'Czas lega 0 min 41 s' });
      expect(timer.textContent).toContain('0:41');
      expect(timer.hasAttribute('aria-live')).toBe(false);
      expect(timer.closest('[aria-live]')).toBeNull();
      tick(1000);
      expect(timer.textContent).toContain('0:42');
      expect(timer.getAttribute('aria-label')).toBe('Czas lega 0 min 42 s');
    });

    it('leaves out the closed pauses of the leg', () => {
      startClock();
      renderHeader(snapshot({ legStartedAt: '2026-10-21T18:00:00.000Z', legPausedMs: 300_000 }));
      expect(screen.getByRole('timer', { name: 'Czas lega 5 min 41 s' })).toBeTruthy();
    });

    it('stands still in an abandoned game', () => {
      startClock();
      const abandonment = { playerId: 'p1', reason: null, at: '2026-10-21T18:05:00.000Z' };
      renderHeader(snapshot({ status: 'abandoned', abandonment, round: 3, legStartedAt: '2026-10-21T18:00:00.000Z', legPausedMs: 60_000 }));
      expect(screen.getByText('Kolejka 3')).toBeTruthy();
      const timer = screen.getByRole('timer', { name: 'Czas lega 4 min 0 s' });
      tick(5000);
      expect(timer.textContent).toContain('4:00');
      expect(vi.getTimerCount()).toBe(0);
    });

    it('stands still at the end of an ended practice', () => {
      startClock();
      renderHeader(
        freeRun({
          status: 'ended',
          endedAt: '2026-10-21T18:02:03.000Z',
          startedAt: '2026-10-21T18:00:00.000Z',
          legStartedAt: '2026-10-21T18:00:00.000Z',
        }),
      );
      expect(screen.getByRole('timer', { name: 'Czas sesji 2 min 3 s' })).toBeTruthy();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('shows 0:00 and does not tick before the first dart of a leg', () => {
      startClock();
      renderHeader(snapshot({ legIndex: 1, startedAt: '2026-10-21T18:00:00.000Z', legStartedAt: null }));
      const timer = screen.getByRole('timer', { name: 'Czas lega 0 min 0 s' });
      expect(timer.textContent).toContain('0:00');
      expect(vi.getTimerCount()).toBe(0);
    });

    it('shows hours past an hour', () => {
      startClock();
      renderHeader(snapshot({ legStartedAt: '2026-10-21T17:08:38.000Z' }));
      expect(screen.getByRole('timer', { name: 'Czas lega 1 godz. 2 min 3 s' }).textContent).toContain('1:02:03');
    });

    it('shows neither round nor clock after the game ends', () => {
      renderHeader(
        snapshot({
          finished: true,
          round: null,
          startedAt: '2026-10-21T18:00:00.000Z',
          legStartedAt: '2026-10-21T18:00:00.000Z',
          finishedAt: NOW,
        }),
      );
      expect(screen.queryByText(/^Kolejka/)).toBeNull();
      expect(screen.queryByRole('timer')).toBeNull();
    });

    it('keeps round and clock outside the collapsible panel', () => {
      renderHeader(snapshot({ round: 7 }));
      const toggle = screen.getByRole('button', { name: 'Menu gry' });
      const panel = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(panel?.contains(screen.getByText('Kolejka 7'))).toBe(false);
      expect(panel?.contains(screen.getByRole('timer'))).toBe(false);
    });
  });

  describe('bar', () => {
    const abandoned = () =>
      snapshot({ status: 'abandoned', abandonment: { playerId: 'p1', reason: null, at: '2026-10-15T19:00:00.000Z' } });

    function renderHeader(state: MatchSnapshot) {
      return render(
        <MatchHeader state={state} voiceEnabled={false} onVoiceChange={vi.fn()} effectsEnabled={true} onEffectsChange={vi.fn()} />,
      );
    }

    it('lists the 1v1 settings without separators in the text and keeps leg and round outside the list', () => {
      renderHeader(snapshot({ round: 4 }));
      const list = screen.getByRole('list');
      expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Mecz 1v1', '501', 'Double-out', 'Best of 3']);
      expect(list.textContent).not.toContain('·');
      expect(list.contains(screen.getByText('Leg 1'))).toBe(false);
      expect(list.contains(screen.getByText('Kolejka 4'))).toBe(false);
    });

    it('shows the fixture label instead of Mecz 1v1 in a tournament match', () => {
      renderHeader(snapshot({ tournament: { id: 't1', name: 'Liga czwartkowa', fixtureId: 'g-7', label: 'Grupa, mecz 7' } }));
      expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Grupa, mecz 7', '501', 'Double-out', 'Best of 3']);
    });

    it('ends the 1v1 settings with Do 4 legów in a first to 4 match', () => {
      renderHeader(snapshot({ legsToWin: 4 }));
      expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Mecz 1v1', '501', 'Double-out', 'Do 4 legów']);
    });

    it.each([
      ['a 1v1 in progress', snapshot(), true],
      ['an abandoned 1v1', abandoned(), false],
      ['a finished 1v1', snapshot({ finished: true }), false],
    ])('shows the menu toggle as an icon and offers Porzuć mecz only in %s', (_name, state, offered) => {
      render(
        <MatchHeader
          state={state}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          onAbandon={vi.fn()}
        />,
      );
      const toggle = screen.getByRole('button', { name: 'Menu gry' });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.querySelector('svg')).not.toBeNull();
      expect(screen.queryByRole('button', { name: 'Porzuć mecz' }) !== null).toBe(offered);
    });
  });

  describe('Tury', () => {
    function renderHeader(turns?: { open: boolean; controls: string; onToggle(): void }) {
      return render(
        <MatchHeader
          state={snapshot()}
          voiceEnabled={false}
          onVoiceChange={vi.fn()}
          effectsEnabled={true}
          onEffectsChange={vi.fn()}
          turns={turns}
        />,
      );
    }

    it('has no Tury button without the turns prop', () => {
      renderHeader();
      expect(screen.queryByRole('button', { name: 'Tury' })).toBeNull();
    });

    it('shows the Tury button before the menu, pointing to the panel', () => {
      const onToggle = vi.fn();
      renderHeader({ open: false, controls: 'leg-info', onToggle });
      const button = screen.getByRole('button', { name: 'Tury' });
      expect(button.getAttribute('aria-expanded')).toBe('false');
      expect(button.getAttribute('aria-controls')).toBe('leg-info');
      expect(
        button.compareDocumentPosition(screen.getByRole('button', { name: 'Menu gry' })) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      fireEvent.click(button);
      expect(onToggle).toHaveBeenCalledOnce();
    });

    it('marks the open panel on the button', () => {
      renderHeader({ open: true, controls: 'leg-info', onToggle: vi.fn() });
      expect(screen.getByRole('button', { name: 'Tury' }).getAttribute('aria-expanded')).toBe('true');
    });
  });
});

describe('MatchHeader Do weryfikacji', () => {
  // Solo 501 przed pierwszą policzoną rzutką: nie da się go porzucić ani jeszcze zakończyć.
  const solo = snapshot({
    type: 'practice',
    practiceMode: 'solo_501',
    legsToWin: null,
    players: [player('p1', 'Anna', { dartsThrownInLeg: 0 })],
  });

  function toggle(): HTMLElement {
    return screen.getByRole('button', { name: 'Menu gry' });
  }

  it('shows the item with onFlag and calls it from the menu', () => {
    const onFlag = vi.fn();
    render(
      <MatchHeader
        state={snapshot()}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={vi.fn()}
        onAbandon={vi.fn()}
        onFlag={onFlag}
      />,
    );
    fireEvent.click(toggle());
    const item = screen.getByRole('button', { name: 'Do weryfikacji' });
    expect(item.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    const actions = item.parentElement?.querySelectorAll('button') ?? [];
    expect([...actions].map((button) => button.textContent)).toEqual(['Do weryfikacji', 'Porzuć mecz']);
    fireEvent.click(item);
    expect(onFlag).toHaveBeenCalledTimes(1);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('has no item without onFlag', () => {
    render(<MatchHeader state={snapshot()} voiceEnabled={false} onVoiceChange={vi.fn()} effectsEnabled={true} onEffectsChange={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Do weryfikacji' })).toBeNull();
  });

  it('keeps the menu toggle from lg when onFlag is the only action', () => {
    const { unmount } = render(
      <MatchHeader state={solo} voiceEnabled={false} onVoiceChange={vi.fn()} effectsEnabled={true} onEffectsChange={vi.fn()} />,
    );
    expect(toggle().className).toContain('lg:hidden');
    unmount();

    render(
      <MatchHeader
        state={solo}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={vi.fn()}
        onFlag={vi.fn()}
      />,
    );
    expect(toggle().className).not.toContain('lg:hidden');
    expect(screen.getByRole('button', { name: 'Do weryfikacji' }).parentElement?.className).toContain('lg:hidden');
    fireEvent.click(toggle());
    expect(screen.getByRole('button', { name: 'Do weryfikacji' }).parentElement?.className).toContain('lg:flex');
  });
});

describe('MatchHeader Snajper', () => {
  it('shows Snajper and not Free run', () => {
    render(
      <MatchHeader state={sniperPractice()} voiceEnabled={false} onVoiceChange={vi.fn()} effectsEnabled={true} onEffectsChange={vi.fn()} />,
    );
    const chips = screen.getAllByRole('listitem').map((chip) => chip.textContent);
    expect(chips).toEqual(['Snajper']);
    expect(screen.queryByText('Free run')).toBeNull();
    expect(screen.queryByText('Double-out')).toBeNull();
  });
});

describe('MatchHeader Finisher', () => {
  it('shows Finisher and not Free run', () => {
    render(
      <MatchHeader
        state={finisherPractice()}
        voiceEnabled={false}
        onVoiceChange={vi.fn()}
        effectsEnabled={true}
        onEffectsChange={vi.fn()}
      />,
    );
    expect(screen.getAllByRole('listitem').map((chip) => chip.textContent)).toEqual(['Finisher']);
  });
});
