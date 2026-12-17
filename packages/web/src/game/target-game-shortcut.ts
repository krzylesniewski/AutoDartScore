import type { ShortcutKeyEvent } from './keypad-shortcut';

export type TargetGameShortcut = 'success' | 'failure' | 'triple_miss';

// Ctrl, Cmd i Alt zostają dla przeglądarki i systemu, jak w skrótach klawiatury rzutek.
export function targetGameShortcut(event: ShortcutKeyEvent): TargetGameShortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  switch (event.key) {
    case 'Enter':
      return 'success';
    case ' ':
      return 'failure';
    case 't':
    case 'T':
      return 'triple_miss';
    default:
      return null;
  }
}
