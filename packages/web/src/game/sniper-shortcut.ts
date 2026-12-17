import type { ShortcutKeyEvent } from './keypad-shortcut';

export type SniperShortcut = 'hit' | 'miss' | 'triple_miss';

// Ctrl, Cmd i Alt zostają dla przeglądarki i systemu, jak w skrótach klawiatury rzutek.
export function sniperShortcut(event: ShortcutKeyEvent): SniperShortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  switch (event.key) {
    case 'Enter':
      return 'hit';
    case ' ':
      return 'miss';
    case 't':
    case 'T':
      return 'triple_miss';
    default:
      return null;
  }
}
