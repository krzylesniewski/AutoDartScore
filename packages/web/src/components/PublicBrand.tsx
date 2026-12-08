import type { ReactNode } from 'react';
import { pl } from '../i18n/pl';
import { AppMark } from './AppMark';

export interface PublicBrandProps {
  // Pigułka „podgląd publiczny” za znakiem aplikacji. Tryb kibica ma zamiast niej własne oznaczenie.
  preview?: boolean;
  // Treść za znakiem aplikacji, np. powrót i opis meczu w trybie kibica.
  children?: ReactNode;
  // Element przy prawej krawędzi, np. „Kibic” albo „Na żywo”.
  aside?: ReactNode;
}

// Pasek publicznego podglądu: znak aplikacji i oznaczenie podglądu, bez nawigacji aplikacji.
export function PublicBrand({ preview = true, children, aside }: PublicBrandProps) {
  return (
    <header className="sc-appbar shrink-0 gap-2.5 border-b border-(--color-border) pt-[env(safe-area-inset-top)] max-lg:px-4 lg:h-17">
      <AppMark className="size-[26px] lg:size-8" />
      <span className="flex h-12 items-center font-display text-[20px] font-extrabold tracking-[0.08em] whitespace-nowrap uppercase lg:h-auto lg:text-[24px]">
        {pl.appName}
      </span>
      {preview && (
        <span className="inline-flex min-h-7 items-center rounded-(--radius-pill) bg-(--color-surface-soft) px-3 text-sm whitespace-nowrap text-(--color-text-sub) shadow-(--shadow-inset-line)">
          {pl.publicPreview}
        </span>
      )}
      {children}
      {aside !== undefined && <span className="ml-auto flex shrink-0 items-center">{aside}</span>}
    </header>
  );
}
