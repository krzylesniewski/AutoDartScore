import { describe, expect, it } from 'vitest';
import { sniperShortcut } from './sniper-shortcut';

function key(value: string, modifiers: Partial<Record<'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey', boolean>> = {}) {
  return { key: value, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...modifiers };
}

describe('sniperShortcut', () => {
  it('reads Enter as a hit and Space as a miss', () => {
    expect(sniperShortcut(key('Enter'))).toBe('hit');
    expect(sniperShortcut(key(' '))).toBe('miss');
  });

  it.each(['ctrlKey', 'metaKey', 'altKey'] as const)('leaves keys with %s to the browser', (modifier) => {
    expect(sniperShortcut(key('Enter', { [modifier]: true }))).toBeNull();
    expect(sniperShortcut(key(' ', { [modifier]: true }))).toBeNull();
  });

  it.each(['0', '1', 'n', 'Backspace', 'Escape', 'Spacebar'])('ignores %s', (value) => {
    expect(sniperShortcut(key(value))).toBeNull();
  });
});
