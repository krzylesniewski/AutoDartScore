import { useEffect, useLayoutEffect, useRef } from 'react';
import { targetGameShortcut } from '../game/target-game-shortcut';
import { OPEN_DIALOG, isOtherControl, isTextField } from './shortcut-target';

export interface TargetGameShortcutOptions {
  enabled: boolean;
  onSuccess(): void;
  onFailure(): void;
  onTripleMiss: (() => void) | undefined; // bez niego T zostaje dla przeglądarki
}

// Klawiatura rzutek nie jest w tym trybie wyrenderowana, więc jej skróty nie dublują tych.
export function useTargetGameShortcuts(options: TargetGameShortcutOptions): void {
  // Nasłuch jest jeden na cały czas życia, więc czyta najnowsze opcje z refa, a nie z domknięcia.
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    // Niektóre przeglądarki klikają przycisk z fokusem dopiero przy puszczeniu spacji.
    let spaceHandled = false;

    function onKeyDown(event: KeyboardEvent): void {
      const current = latest.current;
      if (!current.enabled || event.defaultPrevented || event.isComposing) {
        return;
      }
      const shortcut = targetGameShortcut(event);
      // Spacja i Enter na linku albo przycisku spoza akcji gry zostają dla przeglądarki. W otwartym oknie nic nie zapisują.
      if (!shortcut || isTextField(event.target) || document.querySelector(OPEN_DIALOG) || isOtherControl(event.target)) {
        return;
      }
      if (shortcut === 'triple_miss' && !current.onTripleMiss) {
        return;
      }
      // Także przy fokusie na przycisku gry, żeby Spacja i Enter nie klikały go drugi raz, a Spacja nie przewijała strony.
      event.preventDefault();
      if (event.key === ' ') {
        spaceHandled = true;
      }
      // Przytrzymany klawisz nie może zapisać serii prób.
      if (event.repeat) {
        return;
      }
      switch (shortcut) {
        case 'success':
          current.onSuccess();
          break;
        case 'failure':
          current.onFailure();
          break;
        case 'triple_miss':
          current.onTripleMiss?.();
          break;
      }
    }

    function onKeyUp(event: KeyboardEvent): void {
      if (event.key === ' ' && spaceHandled) {
        spaceHandled = false;
        event.preventDefault();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);
}
