import { useEffect, useLayoutEffect, useRef } from 'react';
import { sniperShortcut } from '../game/sniper-shortcut';
import { OPEN_DIALOG, isOtherControl, isTextField } from './shortcut-target';

export interface SniperShortcutOptions {
  enabled: boolean;
  onHit(): void;
  onMiss(): void;
  onTripleMiss(): void;
}

// Klawiatura rzutek nie jest w tym trybie wyrenderowana, więc jej skróty nie dublują tych.
export function useSniperShortcuts(options: SniperShortcutOptions): void {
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
      const shortcut = sniperShortcut(event);
      // Spacja i Enter na linku albo przycisku spoza akcji Snajpera zostają dla przeglądarki. W otwartym oknie nic nie zapisują.
      if (!shortcut || isTextField(event.target) || document.querySelector(OPEN_DIALOG) || isOtherControl(event.target)) {
        return;
      }
      // Także przy fokusie na przycisku Snajpera, żeby Spacja i Enter nie klikały go drugi raz, a Spacja nie przewijała strony.
      event.preventDefault();
      if (event.key === ' ') {
        spaceHandled = true;
      }
      // Przytrzymany klawisz nie może zapisać serii rzutek.
      if (event.repeat) {
        return;
      }
      switch (shortcut) {
        case 'hit':
          current.onHit();
          break;
        case 'miss':
          current.onMiss();
          break;
        case 'triple_miss':
          current.onTripleMiss();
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
