# Snajper: trening trafiania w wybrane pola (S1-S7)

Źródło: rozmowa z autorem z 2026-12-11 i makieta zaakceptowana przez autora tego samego dnia (kanwa „AUTO Score: Snajper (makieta)”, https://claude.ai/artifact/Jhdrhuc9P3kKBgkUHBvhyK). Agenci nie otworzą kanwy, więc ekrany opisuje sekcja „Ekrany” poniżej i to ona jest wiążąca. Wiążą też `CLAUDE.md` (zasady nadrzędne, typy gier, konwencje), `design/scena/README.md` i `design/rwd.md`.

Rollout `autoscore-snajper` na gałęzi integracyjnej `feat/snajper` (z `main`). Do `main` gałąź wchodzi PR-em autora po zakończeniu rolloutu, na produkcję dopiero po jego zgodzie.

## Zasady gry (decyzje autora 2026-12-11, wiążące)

1. **Nazwa i miejsce:** „Snajper”, czwarta opcja treningu w kreatorze obok Free run, Solo 501 i Końcówek: `match.type = 'practice'`, `practiceMode = 'sniper'`. W przeciwieństwie do pozostałych treningów grać może od 1 do 4 graczy.
2. **Pola:** od 2 do 6 pól, wybranych w kreatorze spośród S, D i T od 1 do 20 oraz 25 (Outer Bull) i Bull. Pole może wystąpić tylko raz. Kolejność gry to kolejność wyboru; przycisk „Losuj” dobiera pola losowo.
3. **Przebieg:** pole po polu. W każdym polu gracze rzucają po kolei w kolejności z kreatora (taka sama w każdym polu). Gracz rzuca, aż trafi („do trafienia”, bez zmiany gracza co 3 rzutki), potem rzuca następny. Gdy wszyscy skończą pole, gra przechodzi do następnego pola.
4. **Wpis:** w trakcie gry liczy się tylko „Trafione” albo „Pudło”. Nie zapisujemy, w co poszła nietrafiona rzutka, i nie ma klawiatury z liczbami.
5. **Bez limitu rzutek.** Żeby gra zawsze się kończyła, jest „Pomiń pole”: gracz kończy bieżące pole bez trafienia, pole dostaje znak ✗, a w tabeli w nawiasie liczbę rzutek oddanych przed pominięciem.
6. **Wynik pola** to liczba rzutek do trafienia włącznie (trafienie 8. rzutką = 8).
7. **Ranking:** najpierw gracze z kompletem trafień, rosnąco po sumie rzutek. Za nimi gracze z co najmniej jednym ✗: malejąco po liczbie trafionych pól, potem rosnąco po sumie rzutek (z rzutkami z pominiętych pól). Równy wynik daje miejsce ex aequo (dwa razy 1., potem 3.).
8. **Statystyki:** tylko historia gier i strona gry z tabelą. Snajper nie zasila statystyk graczy, średnich ani % dubli (`countsToStats = false`); w statystykach nie ma nowej sekcji.
9. **Cofnij** działa jak w innych trybach: cofa ostatni wpis (pudło, trafienie albo pominięcie), także gdy po trafieniu zmienił się gracz albo pole. Po końcu gry Cofnij działa jeszcze przez `AUTOSCORE_MATCH_LOCK_MINUTES`, jak w X01.
10. **Głos:** nowe nagrania dla lektorów ElevenLabs (`pl-m`, `pl-f`, `en-m`, `en-f`). Komunikaty: zapowiedź pola na jego początku („Double dwadzieścia”), oprócz pierwszego pola gry (decyzja autora 2026-12-11, pytanie z briefu S5: gracze właśnie wybrali pola w kreatorze), „Pudło” po każdej nietrafionej rzutce, „Trafione” z liczbą rzutek po trafieniu („Trafione. Siedem”), „Koniec gry” na końcu. Głos OG (Liam) nie ma tych nagrań, więc czyta je syntezator przeglądarki (`clip: null`), jak każdy brakujący klip.
11. **Tryb kibica** (`/spectator`) pokaże Snajpera później, osobnym PR-em poza tym planem. Do tego czasu lista na żywo pomija Snajpera tak jak inne treningi.
12. **Kamera:** gdy telefon albo kamera wysyła trafienie (`HitEvent`) do gry Snajper, serwer porównuje segment i mnożnik z bieżącym polem i zapisuje tylko trafione albo pudło (S6).
13. **Bez porzucania** (decyzja autora 2026-12-11, pytanie z briefu S4): Snajper nie ma „Porzuć” ani „Zakończ” w UI. Niedokończona gra zostaje w „Gry do dokończenia”, dopóki ktoś jej nie dogra.

## Ekrany (z makiety, wiążące)

**Kreator, Trening › Snajper (tablet w poziomie):**
- Przełącznik rodzaju treningu z nową opcją „Snajper”. Pod nagłówkiem zdanie: „Wybierz 2–6 pól. Każdy gracz rzuca w pole, aż trafi. Wygrywa ten, kto potrzebował najmniej rzutek.”
- Lewa karta „Gracze” (1–4): wiersze z numerem, awatarem i imieniem, „+ Dodaj gracza” jak w kreatorze zabawy, pod spodem „Kolejność rzucania w każdym polu jest taka jak na liście.”
- Prawa karta „Pola do trafienia N z 6”: rząd 6 miejsc w kolejności (wybrane pole jako duży napis, np. „D20”, z numerem i przyciskiem usuwania; puste miejsca przerywaną ramką), przyciski „Losuj” i „Wyczyść”, przełącznik Single / Double / Treble (od `lg` pełne nazwy, niżej S / D / T, jak klawiatura gry) i siatka przycisków 1–20, 25 i Bull, które dodają pole na koniec listy. Przyciski z prefiksem bieżącego mnożnika („D1”…„D20”); 25 i Bull bez mnożnika.
- Stopka: podsumowanie („4 pola · 3 graczy · bez limitu rzutek · pole można pominąć (✗)”, a przy mniej niż 2 polach „Wybierz jeszcze N pola”) i czerwony przycisk „Start”, nieaktywny przy mniej niż 2 polach.

**Ekran gry (tablet w poziomie, 2 kolumny):**
- Lewa kolumna: tytuł „Snajper”; pasek pól (każde pole z napisem i stanem „✓ zrobione”, „teraz” z czerwoną ramką, „następne”); karta „Pole D6 · kolejka” z wierszami graczy (awatar, imię, stan: „✓ trafił D6” albo „✗ pominął”, „rzuca · 7 rzutek, bez trafienia”, „czeka”, oraz liczba rzutek w tym polu po prawej, rzucający z czerwoną ramką); karta „Suma rzutek” z każdym graczem, rozpisaniem po polach („D20 12 · D6 7…”, wielokropek przy polu w toku) i sumą, bez miejsc w trakcie gry.
- Prawa kolumna: karta bieżącego pola z czerwoną ramką: „Pole 2 z 4”, bardzo duży napis pola, awatar i „Kasia rzuca”, zdanie „Rzuca, aż trafi D6. Następny: Tomek.” i po prawej „Rzutki w tym polu” z dużą liczbą.
- Pod kartą: nagłówek „Rzutki Kasi w polu D6 · 7 pudeł” i rząd kółek: każde pudło to kółko z ikoną ✕ i numerem, następna rzutka to kółko z czerwoną ramką i numerem. Przy wielu rzutkach kółka są mniejsze i pogrupowane po 3 (jak wyjmowanie lotek z tarczy); gdy grupy zajęłyby więcej niż 2 rzędy, starsze grupy zwijają się w jeden znacznik „+N”, a widać ostatnie dwa rzędy. Licznik obok zawsze podaje dokładną liczbę.
- Dwa bardzo duże przyciski na resztę wysokości: „Pudło” (ikona ✕, podpis „klawisz Spacja”) i czerwony „Trafione D6” (ikona ✓, podpis „klawisz Enter”). Skróty: Spacja = Pudło, Enter = Trafione, oznaczone na przyciskach.
- Pod nimi „Cofnij” i „Pomiń pole (✗)”. Pominięcie wymaga potwierdzenia w oknie dialogowym (jedno stuknięcie nie może pominąć pola przypadkiem).

**Koniec gry:**
- Nagłówek „Snajper · koniec gry”, duży tytuł ze zwycięzcą („Marek wygrywa”, przy remisie „Marek i Tomek ex aequo”) i zdanie z wynikiem („Po 24 rzutki na 4 pola. Remis: wspólne 1. miejsce.”).
- Tabela: kolumny Miejsce, Gracz, po jednej kolumnie na pole (nagłówek to pole, np. „D20”), Suma. Najlepszy (najmniejszy) wynik w każdym polu w ramce i pogrubiony; pole pominięte jako „✗ (21)”; suma gracza z ✗ z dopiskiem „✗”. Pod tabelą legenda: „Ramka = najmniej rzutek w danym polu. ✗ = pole pominięte (w nawiasie rzutki oddane przed pominięciem); gracz z ✗ jest za wszystkimi z kompletem trafień.”
- Trzy kafelki: „Najszybciej trafione pole” (gracz, pole, rzutki), „Najtrudniejsze pole” (pole z najwyższą średnią rzutek), „Razem rzutek” (suma i czas gry).
- Przyciski „Na start” i czerwony „Jeszcze raz: te same pola” (nowa gra z tymi samymi graczami i polami).
- Ta sama tabela na stronie gry z historii.

**Telefon i inne rozmiary:** układ według `design/rwd.md`: na telefonie jedna kolumna (karta pola, rzutki, duże przyciski, Cofnij i Pomiń, niżej kolejka i suma), duże przyciski zawsze widoczne bez przewijania na 375×812. Tabela końcowa w poziomo przewijanym pudełku.

## Model danych i zdarzenia

- **Pole celu** w `packages/schema`: `SniperTarget` = `{ segment: 1-20 | 25, multiplier: 1 | 2 | 3 }` z zasadami jak w kontrakcie trafienia (25 tylko z mnożnikiem 1 lub 2; 25×2 to Bull) i funkcją etykiety („S6”, „D20”, „T19”, „25”, „Bull”) w jednym miejscu.
- **Kroki** jak w treningu Końcówek: `{ type: 'dart', hit: boolean }` i `{ type: 'skip' }`. Silnik nie dostaje segmentu.
- **Log** (zasada 4, nic nie nadpisujemy): nowe typy wpisów w `match_events` `sniper_dart` (z `success` 0/1), `sniper_skipped` oraz cofnięcie ostatniego kroku (wzorem `checkout_attempt_undone`; implementer może użyć jednego typu cofnięcia, jeśli odtworzenie zostaje jednoznaczne). Pola gry w nowej kolumnie `matches.sniper_targets` (tekst w prostym formacie, np. `D20,D6,D11,D1`, bez funkcji JSON specyficznych dla SQLite). Migracja `0015_sniper`.
- **Zdarzenia domenowe** z silnika (audio idzie za nimi, nie za kliknięciami): rozpoczęcie pola (z polem), pudło, trafienie (z liczbą rzutek w polu), pominięcie, koniec gry (z rankingiem). Nazwy ustala S1 w `packages/schema/src/domain-events.ts`.

## Zasady wspólne dla S1-S7

- Kolory tylko z `design/theme.css`, komponenty Sceny, teksty po polsku w `i18n/pl.ts`, typy i DTO tylko z `packages/schema`, kolor nigdy sam nie niesie znaczenia (✓, ✗, „teraz” mają też tekst lub ikonę).
- Snajper nie zmienia zachowania pozostałych trybów: testy X01, zabawy, treningów i turniejów przechodzą bez zmian, migawka `replay-golden` bez zmian.
- Zrzuty ekranu w opisie PR-a z frontem: 375×812, 768×1024, 1280×800 i 1920×1080.
- Agenci nie generują nagrań (klucz ElevenLabs nie jest dla agentów) i nie zmieniają `packages/web/public/audio/`.

---

## S1: silnik i kontrakt (engine, schema)

`practiceMode = 'sniper'` w `PracticeMode`, `SniperTarget` z etykietami, żądanie utworzenia gry (`playerIds` 1–4 tylko dla Snajpera, pozostałe treningi dalej dokładnie 1 gracz; `sniperTargets` 2–6 różnych pól, wymagane tylko dla Snajpera i odrzucane w innych trybach). Moduł `packages/engine/src/sniper.ts` z `create`, `apply` (krok `dart`/`skip`) i `replay`, podpięty w `game.ts`. Stan: bieżące pole, bieżący gracz, rzutki każdego gracza w każdym polu, wynik pola (trafione w N / pominięte po N), koniec gry i ranking z zasady 7. Zdarzenia domenowe z sekcji „Model danych”.

**Testy:** przebieg 1 gracza i 4 graczy; trafienie pierwszą rzutką (wynik 1); kolejność graczy taka sama w każdym polu; przejście do następnego pola po ostatnim graczu; pominięcie (✗ z liczbą rzutek), także jako pierwszy krok gracza; koniec gry po ostatnim graczu w ostatnim polu; krok po końcu gry odrzucony; ranking z remisem na 1. miejscu (1., 1., 3.), gracz z ✗ za graczem z kompletem mimo mniejszej sumy, dwóch graczy z ✗ (więcej trafionych pól wyżej, potem mniej rzutek); odtworzenie z kroków daje ten sam stan; walidacja pól (duplikat, 25×3, 1 pole, 7 pól) i liczby graczy.

## S2: serwer (server, schema)

Migracja `0015_sniper`, zapis pól gry, nowe wpisy logu i odtworzenie w `replay.ts`. Endpointy wzorem Końcówek: `POST /matches/:id/sniper/darts` (`{ hit: boolean }`) i `POST /matches/:id/sniper/skip`; Cofnij przez istniejący endpoint cofania (ostatni krok Snajpera). Migawka gry (`snapshot.ts`, WebSocket) z sekcją `sniper`: pola, indeks bieżącego pola, bieżący gracz, rzutki i wyniki każdego gracza w każdym polu, ranking po końcu. Historia gier: wiersz Snajpera (typ, pola, zwycięzca lub ex aequo, suma rzutek); strona gry z danymi do tabeli. `countsToStats = false`, Snajper pomijany w statystykach graczy, head-to-head i na liście `/public/live`. Porzucenie, wznowienie i blokada po końcu jak w innych trybach. Endpointy `sniper/*` dla gry innego typu: 409 `not_sniper`.

**Testy:** utworzenie gry z 1 i 4 graczami; odrzucenie złych pól; pełna gra przez API z pominięciem i remisem; cofanie przez granicę gracza i pola, cofanie pominięcia, cofanie po końcu w czasie blokady i odmowa po nim; idempotencja przy ponowieniu (jeśli endpoint przyjmuje `eventId`, jak trafienia); statystyki gracza bez zmian po grze w Snajpera; `/public/live` bez Snajpera; migracja na bazie z danymi z poprzednich migracji.

## S3: kreator (web)

Opcja „Snajper” w kroku treningu, wybór 1–4 graczy (komponenty z kreatora zabawy), karta „Pola do trafienia” z sekcji „Ekrany”: 6 miejsc, dodawanie z siatki z przełącznikiem mnożnika, usuwanie, „Losuj” (2–6 różnych pól; liczba jak obecnie wybranych, a gdy nic nie wybrano, 4), „Wyczyść”, podsumowanie i „Start” od 2 pól.

**Testy:** dodanie pól S/D/T, 25 i Bull; brak duplikatu; limit 6; usunięcie środkowego pola przesuwa kolejne; „Losuj” daje różne, poprawne pola; „Start” nieaktywny przy 0–1 polu; wysłane żądanie ma graczy i pola w kolejności; zrzuty.

## S4: ekran gry i koniec gry (web)

Ekran gry i ekran końca z sekcji „Ekrany”: pasek pól, kolejka pola, suma rzutek, karta bieżącego pola, rząd rzutek z grupami po 3 i zwijaniem „+N”, przyciski „Pudło” i „Trafione …” ze skrótami Spacja i Enter, „Cofnij”, „Pomiń pole (✗)” z potwierdzeniem; koniec gry z tabelą, kafelkami, „Na start” i „Jeszcze raz: te same pola”; tabela na stronie gry w historii. Układ na telefonie i tablecie w pionie według `design/rwd.md`.

**Testy:** komponenty (stany wierszy kolejki, licznik, zwijanie „+N” przy 37 i 70 pudłach, ramka najlepszego wyniku w polu, ✗ z nawiasem, remis w tytule); skróty klawiszowe nie działają, gdy otwarte jest okno potwierdzenia; e2e: gra 2 graczy na 2 pola z pudłami, trafieniem, pominięciem, cofnięciem przez granicę gracza i „Jeszcze raz: te same pola”; zrzuty w czterech rozmiarach, w tym stan z 30 pudłami.

## S5: głos (audio, web)

Teksty nowych komunikatów w `packages/audio/src/pl.ts` i `en.ts` oraz ich mapowanie ze zdarzeń domenowych Snajpera w `announcement.ts`: zapowiedź pola (62 komunikaty: S1–S20, D1–D20, T1–T20, 25, Bull; po polsku „Single sześć”, „Double dwadzieścia”, „Treble dziewiętnaście”, „Dwadzieścia pięć”, „Bull”), „Pudło” (2 warianty na zmianę, żeby nie męczyło), „Trafione” plus liczba rzutek (liczba z istniejących nagrań `scores/N.mp3` do 180, powyżej czytana tekstem), „Koniec gry”. Ścieżki nagrań w `events/sniper_*.mp3` i `targets/*.mp3`; brakujący plik nie psuje odczytu (tekst przez syntezator). Wpisy w `spikes/voice/lines.mjs`, żeby generator znał nowe linie. Ekran gry Snajpera używa tego samego `use-announcer` co gra (przełączniki głosu i efektów bez zmian).

**Poza zakresem agenta:** pliki mp3. Po scaleniu S5 nagrania generuje Claude w głównej sesji (`VOICE=… node spikes/voice/generate.mjs`, klucz z `.env` autora) i dodaje je osobnym commitem na `feat/snajper`; `packages/web/public/audio/pl/` (OG) zostaje nietknięty.

**Testy:** mapowanie każdego zdarzenia na części odczytu (klip i tekst) po polsku i angielsku; etykiety pól w odczycie; „Trafione” z liczbą 7, 180 i 181 (tekst); kolejność odczytu przy trafieniu kończącym pole (trafione, potem zapowiedź następnego pola przy nowym polu); brak odczytu po cofnięciu.

## S6: trafienia z kamery w Snajperze (server)

`HitEvent` z telefonu lub kamery do gry Snajper (ścieżka trafień na żywo z `0014_live_hits`) zamienia się na krok `dart` z `hit` = (segment i mnożnik równe bieżącemu polu). Rzutka `pending` czeka na potwierdzenie jak w X01 i dopiero potwierdzona staje się krokiem. Ręczny wpis na ekranie gry wygrywa z kamerą (zasada 5). Idempotencja po `eventId`.

**Testy:** trafienie w pole, trafienie w inny segment lub mnożnik (pudło), miss, Bull i 25 jako pola, `pending` potwierdzony i poprawiony, ponowione zdarzenie bez dublowania.

## S7: dokumentacja i porządek (docs, e2e)

README: opis Snajpera (zasady, ranking, Cofnij, skróty, głos). Sprawdzenie e2e całości po scaleniu S1-S6 (pełna gra 3 graczy na 4 pola z remisem i pominięciem) i dopisanie brakujących przypadków.

---

## Poza zakresem

- Tryb kibica dla Snajpera (osobny PR po wdrożeniu).
- Statystyki pól („rzutek na trafienie D20”) i wpływ na statystyki X01.
- Limit rzutek na pole, inna kolejność graczy w kolejnych polach, zmiana gracza co 3 rzutki.
- Turnieje w Snajpera.
- Porzucanie i wcześniejsze kończenie gry z UI (decyzja 2026-12-11).

## Otwarte pytania

Brak. Decyzje autora z 2026-12-11 są w sekcji „Zasady gry”.
