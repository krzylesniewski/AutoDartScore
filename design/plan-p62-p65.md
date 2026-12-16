# P62-P65: „Wymagane N” przed pierwszą rzutką, klikalne logo, „Zamknij” wraca tam, skąd przyszedłeś

Zgłoszenia z 2026-12-16 (`feedback-graczy.md`), decyzje autora z 2026-12-16. Wspólne zasady z `design/rwd.md` obowiązują dalej. Kolory tylko z `design/theme.css`, teksty po polsku w `i18n/pl.ts`, typy i DTO tylko z `packages/schema`, kolor nigdy sam nie niesie znaczenia. Zdarzenia audio wyzwala silnik przez zdarzenia domenowe, nie kliknięcia w UI. Każda zmiana w `engine` ma testy. Nic w logu gry nie jest nadpisywane: stan wynika z odtworzenia.

Kolejność: P63 czeka na P62. P64 i P65 są niezależne od siebie i od P62/P63.

## P62: zdarzenie domenowe „początek tury” w X01 (schema, engine, server)

**Prośba:** „Jak gracz podchodzi do rzutu pierwszego z 3 i jego wynik jest poniżej 120, to może program by czytał: «Wymagane 24» / «Required 24». Tylko przed pierwszym rzutem.”

**Decyzje autora 2026-12-16:**
- komunikat działa we wszystkich grach X01: Mecz 1v1 (także w turniejach), Zabawa i Solo 501;
- zakres: każdy wynik, który da się zamknąć w jednej turze z double-out, czyli 2-170 bez 159, 162, 163, 165, 166, 168, 169;
- komunikat pada zaraz po odczycie poprzedniej tury (sumy, busta albo zamknięcia lega przez innego gracza w Zabawie), dla gracza, który teraz rzuca; w Solo 501 po każdej turze tego samego gracza;
- po „Cofnij” nie powtarzamy komunikatu: padnie znowu, gdy tura zostanie dokończona.

**Dziś:** głos czyta tylko to, co już się stało (`announcementFor` w `packages/audio/src/announcement.ts`). `turn_completed` i `bust` mają `remaining` gracza, który właśnie rzucał, ale żadne zdarzenie nie mówi, kto rzuca teraz i ile mu zostało.

**Zmiana:**
1. **Schema:** nowe zdarzenie domenowe `turn_started` z `playerId` i `remaining` (wynik gracza na początku tury) w unii zdarzeń i wiadomości na żywo.
2. **Engine (X01):** silnik zwraca `turn_started` w tej samej paczce zdarzeń, w której kończy się poprzednia tura i zaczyna nowa: po `turn_completed`, po `bust`, po zamknięciu lega przez gracza w Zabawie, gdy gra toczy się dalej (`player_finished` bez końca gry), i na starcie kolejnego lega po `leg_won` (z wynikiem startowym). Bez `turn_started` po `match_won` / `casual_finished` i na samym początku meczu (przed pierwszą rzutką meczu nikt nic nie słyszy, a wynik i tak jest powyżej 170). Zdarzenie jest tylko informacją dla głosu: nie zmienia stanu ani statystyk, a odtworzenie logu daje ten sam stan co dziś.
3. **Server:** `turn_started` idzie na żywo razem z resztą paczki tylko przy zapisie nowej rzutki (i potwierdzeniu rzutki z weryfikacji, jeśli to ona zamyka turę), nie przy odtwarzaniu, cofaniu ani restarcie serwera.

**Testy:** engine dla każdego typu gry X01 (Mecz: zwykła tura, bust, koniec lega, koniec meczu bez zdarzenia; Zabawa: zamknięcie lega przez gracza i gra toczy się dalej, ostatni gracz, bust u grającego, gdy inni skończyli; Solo 501: ten sam gracz), tura krótsza niż 3 rzutki przy zamknięciu, rzutka `pending` nie zamyka tury, więc bez zdarzenia; server: zdarzenie na żywo przy nowej rzutce, brak przy cofnięciu i odtworzeniu.

**Poza zakresem:** głos (P63), zmiany w UI.

## P63: „Wymagane N” / „Required N” w lektorze (audio, web, skrypt nagrań)

**Decyzje autora 2026-12-16:** jak w P62, plus:
- teksty: pl „Wymagane N” (np. „Wymagane dwadzieścia cztery”), en „Required N” („Required twenty-four”), liczba słownie przez `spokenNumber` / `spokenNumberEn`;
- głosy ElevenLabs (`pl-m`, `pl-f`, `en-m`, `en-f`) grają jedno nagranie pełnego zdania `required/N.mp3`;
- głos OG (`pl`) składa dwie części: nagrany wstęp `events/required_prefix.mp3` („Wymagane...”, ElevenLabs, wersja wybrana przez autora) i swoje istniejące nagranie liczby `scores/N.mp3`.

**Zmiana:**
1. **Audio:** gdy paczka zdarzeń ma `turn_started` z `remaining` w zakresie z P62, `announcementFor` dokłada na końcu komunikatu (po głównej części, komentarzu do zera i osiągnięciach) część „Wymagane N”. Gdy paczka ma tylko `turn_started` w zakresie bez innej głównej części (nie powinno się zdarzyć, ale zabezpieczyć), komunikat składa się z samej tej części. Wynik spoza zakresu albo brak `turn_started` nic nie zmienia. Rodzaj komunikatu (`kind`) zostaje rodzajem głównej części. Opcja w `AnnouncementOptions` mówi, czy głos ma pełne nagrania zdań (ElevenLabs) czy składa wstęp z liczbą (OG); domyślnie jak dla głosów ElevenLabs. Bez nagrań (`clip: null`) tekst czyta syntezator, jak dziś.
2. **Web:** wybór głosu przekazuje lektorowi właściwą opcję (OG → wstęp + liczba, pozostałe → pełne zdanie), tak jak dziś `sniperClips`. Ekrany X01 już przekazują zdarzenia do lektora; sprawdzić, że `turn_started` dochodzi także na ekranie turniejowym i w Solo 501.
3. **Lista nagrań:** jeśli w kodzie jest lista ścieżek nagrań do sprawdzenia lub wczytania z wyprzedzeniem (np. `EVENT_CLIPS`), dopisać do niej nowe ścieżki.
4. **Skrypt nagrań:** w `spikes/voice/lines.mjs` zestaw `required` z liniami `required/N.mp3` dla 2-170 bez liczb z P62 (pl „Wymagane N.”, en „Required N.”, tekst z `packages/audio/src/pl.ts` i `en.ts`), także w zestawie `all`; obsługa nazwy zestawu w `generate.mjs`. Bez plików mp3: nagrania (`required/N.mp3` dla 4 głosów i `events/required_prefix.mp3` dla OG) dogra Claude po scaleniu (klucza ElevenLabs agent nie ma, a `packages/web/public/audio/**` jest zabronione).

**Testy:** audio pl i en: zdanie dla ElevenLabs, dwie części dla OG, granice zakresu (1 i 171 bez komunikatu, 2 i 170 z komunikatem, 159 i 169 bez), kolejność części za osiągnięciami i za bustem, brak komunikatu bez `turn_started`; announcer: ten sam bufor zdarzeń daje jeden komunikat; web: wybór OG przekazuje opcję składania.

**Poza zakresem:** podpowiedzi zamknięcia (np. „T20, T20, D12”), komunikat przed pierwszą rzutką meczu, inne tryby niż X01.

## P64: logo prowadzi na stronę główną (web)

**Prośba:** „Logo zawsze powinno być klikalne i kierować na homePage.”

**Decyzje autora 2026-12-16:** wszędzie w aplikacji, gdzie jest znak `AppMark`: pasek menu (`AppNav`), nagłówek ekranu gry (`MatchHeader`), ekran telefonu jako kamery (`CameraScreen`) i widok TV turnieju (`TournamentTvScreen`). Bez publicznych stron turnieju i meczu (`PublicBrand`), bo widz bez hasła zobaczyłby logowanie, i bez ekranu logowania.

**Zmiana:** znak (razem z nazwą aplikacji obok, jeśli stoi przy nim) jest linkiem do `#/` z dostępną nazwą „Strona główna” (`i18n/pl.ts`), widocznym fokusem i polem klikalnym co najmniej 44×44 px bez zmiany wyglądu i wysokości paska. Na ekranie gry kliknięcie tylko wychodzi z gry: gra zostaje niezakończona jak dziś przy przejściu przez menu (bez okna potwierdzenia). Układ pasków przy 375, 768, 1280 i 1920 px bez przesunięć.

**Testy:** web dla każdego miejsca (link, nazwa dostępna, `href`), e2e: kliknięcie logo z Historii i z ekranu gry prowadzi na stronę główną; zrzuty pasków w opisie PR-a.

**Poza zakresem:** zmiany wyglądu logo, publiczne strony.

## P65: „Zamknij” w szczegółach gry wraca tam, skąd przyszedłeś (web)

**Prośba:** „Jak wejdę Historia → Szczegóły i tam kliknę Zamknij, to wraca mnie na home page, a powinno na Historia.”

**Decyzje autora 2026-12-16:** „Zamknij” (i inne przyciski powrotu na zakończonej grze, które dziś prowadzą na `#/`) wraca na ekran aplikacji, z którego otwarto grę: Historia, Statystyki, Kibic, turniej itd. Bez takiego ekranu (np. gra otwarta z linku albo zaraz po rozegraniu ze strony głównej) wraca na stronę główną jak dziś. Historia po powrocie ma ten sam filtr typu gry, który był ustawiony.

**Dziś:** `MatchHistoryList` linkuje do `#/matches/:id`; `MatchEndView` (i podobne widoki końca gry: Snajper, trening, Zabawa) mają `HOME_HREF = '#/'` przy „Zamknij”. Filtr typu w `HistoryScreen` to stan Reacta, więc ginie przy przejściu.

**Zmiana:**
1. Aplikacja pamięta ekran, z którego weszło się na grę (np. `sessionStorage` z ostatnim hashem listy przy przejściu na `#/matches/:id`, albo parametr w linku; wybór i uzasadnienie w opisie PR-a). Przeładowanie strony szczegółów nie psuje powrotu.
2. „Zamknij” i równoważne przyciski na zakończonej grze każdego typu (X01, Zabawa, Solo 501, Free run, Końcówki, Snajper) prowadzą na zapamiętany ekran, inaczej na `#/`. Przyciski „Nowa gra”, „Rewanż” i podobne bez zmian.
3. Filtr typu w Historii przeżywa wyjście i powrót (np. `sessionStorage`), a pierwsze wejście w karcie przeglądarki zaczyna od „Wszystkie” jak dziś.

**Testy:** web: powrót z Historii, z innego ekranu i bez ekranu źródłowego, filtr Historii po powrocie; e2e: Historia (z filtrem) → Szczegóły → Zamknij wraca do Historii z tym samym filtrem.

**Poza zakresem:** przycisk „Wstecz” przeglądarki, przewinięcie listy Historii.
