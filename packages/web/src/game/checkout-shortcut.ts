import type { ShortcutKeyEvent } from './keypad-shortcut';

export type CheckoutShortcut = 'success' | 'failure' | 'triple_miss' | 'skip' | 'undo';

// Ctrl, Cmd i Alt zostają dla przeglądarki i systemu, jak w skrótach klawiatury rzutek.
export function checkoutShortcut(event: ShortcutKeyEvent): CheckoutShortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  switch (event.key) {
    case 'Enter':
    case '1':
      return 'success';
    case '0':
      return 'failure';
    case 't':
    case 'T':
      return 'triple_miss';
    case 'n':
    case 'N':
      return 'skip';
    case 'Backspace':
      return 'undo';
    default:
      return null;
  }
}
