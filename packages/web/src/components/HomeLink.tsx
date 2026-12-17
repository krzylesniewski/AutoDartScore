import type { ReactNode } from 'react';
import { pl } from '../i18n/pl';

// Układ i pole kliknięcia podaje miejsce użycia, bo paski mają różne wysokości i odstępy.
export function HomeLink({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <a href="#/" aria-label={pl.homePage} className={className}>
      {children}
    </a>
  );
}
