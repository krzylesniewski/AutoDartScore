import { describe, expect, it } from 'vitest';
import { targetGameShortcut } from './target-game-shortcut';

function key(value: string, modifiers: Partial<Record<'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey', boolean>> = {}) {
  return { key: value, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...modifiers };
}

describe('targetGameShortcut', () => {
  it('reads Enter as a success and Space as a failure', () => {
    expect(targetGameShortcut(key('Enter'))).toBe('success');
    expect(targetGameShortcut(key(' '))).toBe('failure');
  });

  it('reads T as a triple miss, also with Shift', () => {
    expect(targetGameShortcut(key('t'))).toBe('triple_miss');
    expect(targetGameShortcut(key('T', { shiftKey: true }))).toBe('triple_miss');
  });

  it.each(['ctrlKey', 'metaKey', 'altKey'] as const)('leaves keys with %s to the browser', (modifier) => {
    expect(targetGameShortcut(key('Enter', { [modifier]: true }))).toBeNull();
    expect(targetGameShortcut(key(' ', { [modifier]: true }))).toBeNull();
    expect(targetGameShortcut(key('t', { [modifier]: true }))).toBeNull();
  });

  it.each(['0', '1', 'n', 'Backspace', 'Escape', 'Spacebar'])('ignores %s', (value) => {
    expect(targetGameShortcut(key(value))).toBeNull();
  });
});
