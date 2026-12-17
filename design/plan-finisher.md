# Finisher: trening zamykania wybranych zakończeń (Z1-Z6)

Źródło: prośba i decyzje autora z 2026-12-17. Finisher łączy trening końcówek z treningiem doubli i gra się w niego tak jak w Snajpera (`design/plan-snajper.md`, README „Snajper w skrócie”). **Wszystko, czego ten plan nie mówi inaczej, działa jak w Snajperze na `main`**, łącznie ze zmianami po S1-S7 (zmiana kolejności w trakcie gry). Wiążą też `CLAUDE.md`, `design/scena/README.md` i `design/rwd.md`.

Rollout `autoscore-finisher` na gałęzi integracyjnej `feat/finisher` (z `main`). Do `main` gałąź wchodzi PR-em po decyzji autora.

## Zasady gry

**Decyzje autora 2026-12-17 (wiążące):**
1. **Nazwa i miejsce:** „Finisher”, nowa opcja treningu w kreatorze obok Snajpera: `match.type = 'practice'`, `practiceMode = 'finisher'`. Początek gry wygląda analogicznie do Snajpera.
2. **Gracze:** od 1 do 6. Przy okazji limit w **Snajperze rośnie z 4 do 6**. Pozostałe tryby bez zmian (Zabawa dalej do 4).
3. **Zakończenia:** gracz wybiera do 6 wyników z zakresu 2-170.
4. **Przebieg:** zakończenie po zakończeniu. Gracz ma kolejne podejścia do tego samego zakończenia, każde najwyżej 3 rzutki i każde od pełnego wyniku, aż zamknie albo pominie (✗). Potem rzuca następny gracz. Gdy wszyscy skończą, gra przechodzi do następnego zakończenia.
5. **Wpis:** liczy się tylko, czy podejście się udało. Wpisujemy „Udało się” albo „Nie udało się” po całym podejściu. Nie zapisujemy, które pola i w jakiej kolejności trafił gracz ani ile rzutek zużył.
6. **Wynik** zakończenia to liczba podejść do zamknięcia włącznie (zamknięte w trzecim podejściu = 3). Wygrywa najmniejsza suma podejść.
7. **Koniec gry:** podsumowanie w formie tabeli.

**Założenia wykonawcze (ze Snajpera, nie pytać o nie autora):**
8. Od 2 do 6 różnych zakończeń, w kolejności wyboru.
9. Zamknięcie to double-out. Wyników 159, 162, 163, 165, 166, 168 i 169 nie da się zamknąć trzema rzutkami, więc nie można ich wybrać.
10. Bez limitu podejść. „Pomiń zakończenie (✗)” wymaga potwierdzenia.
11. Ranking: najpierw gracze z kompletem zamknięć, rosnąco po sumie podejść. Za nimi gracze z co najmniej jednym ✗: malejąco po liczbie zamkniętych, potem rosnąco po sumie podejść (nieudane podejścia do pominiętych też się liczą). Remis to ex aequo, następne miejsce przepada (1., 1., 3.).
12. Tylko historia gier i strona gry z tabelą: `countsToStats = false`, bez wpływu na statystyki graczy, % doubli i liczby z treningu Końcówek.
13. Cofnij, blokada po końcu gry, zmiana kolejności, brak „Porzuć” w UI, „Gry do dokończenia” i brak w trybie kibica: jak w Snajperze.
14. Kamera: Finisher nie przyjmuje pojedynczych trafień, tak samo jak trening Końcówek. Trafienie z kamery lub telefonu jest odrzucane tym samym kodem błędu i nie zmienia gry.

## Ekrany (różnice względem Snajpera)

Komponenty, układ, tokeny i zachowanie na telefonie jak w Snajperze. Słowo „pole” zastępuje „zakończenie”, „rzutki” zastępują „podejścia”, etykietą jest sama liczba (np. „121”).

**Kreator:** zdanie pod nagłówkiem: „Wybierz 2–6 zakończeń. Każdy gracz próbuje, aż zamknie. Wygrywa ten, kto potrzebował najmniej podejść.” Karta „Zakończenia N z 6” ma te same 6 miejsc ze strzałkami i usuwaniem. Zamiast siatki pól:
- pole liczbowe (`inputmode="numeric"`, etykieta „Zakończenie (2–170)”) z przyciskiem „Dodaj”; Enter w polu dodaje i nie startuje gry, po dodaniu pole jest puste i zachowuje fokus;
- komunikat przy polu, gdy liczby nie można dodać: spoza zakresu („Podaj liczbę od 2 do 170.”), niemożliwa („159 nie da się zamknąć trzema rzutkami.”), powtórzona („121 jest już na liście.”). Przy 6 wybranych pole i „Dodaj” są nieaktywne;
- przełącznik zakresu losowania „2–50 / 51–100 / 101–170 / Wszystkie” (domyślnie „Wszystkie”) i przyciski „Losuj” (różne, możliwe wyniki z zakresu; liczba jak w Snajperze) oraz „Wyczyść”.

**Wybór graczy:** 1-6 w Finisherze i w Snajperze, razem z listą „Kolejność rzucania”.

**Ekran gry:** karta bieżącego zakończenia: „Zakończenie 2 z 4”, bardzo duża liczba, „Kasia rzuca”, „Próbuje, aż zamknie 121. Następny: Tomek.”, licznik „Podejścia do tego zakończenia” i proponowana trasa (`suggestCheckout`, jak na karcie celu w Końcówkach). Pod kartą rząd nieudanych podejść jak rząd pudeł w Snajperze, ale bez grupowania po 3 (każde kółko to całe podejście), ze zwijaniem starszych w „+N”. Duże przyciski „Nie udało się” (Spacja) i czerwony „Udało się 121” (Enter). Pod nimi „Cofnij” i „Pomiń zakończenie (✗)”. Bez przycisku „Potrójne pudło”.

**Koniec gry:** tabela jak w Snajperze: Miejsce, Gracz, kolumna na każde zakończenie, Suma; ramka = najmniej podejść, „✗ (4)” = pominięte po 4 nieudanych podejściach. Kafelki: „Najszybciej zamknięte”, „Najtrudniejsze zakończenie”, „Razem podejść”. Przyciski „Na start” i „Jeszcze raz: te same zakończenia”.

**Sześciu graczy (obie gry):** kolejka, suma i tabela muszą być czytelne przy 6 graczach i 6 polach lub zakończeniach. Na telefonie przyciski wyniku dalej widać bez przewijania (375×812), na monitorze przewija się najwyżej lewa kolumna.

## Model danych i zdarzenia

- **Wspólny rdzeń:** Finisher i Snajper to ta sama gra z innym celem i inną jednostką. Logikę kolejki, pominięć, zmiany kolejności i rankingu w silniku wydziel do wspólnego modułu zamiast kopiować. Publiczne API, zdarzenia, log i migawki Snajpera zostają bez zmian, a jego istniejące testy przechodzą bez edycji poza limitem graczy. We froncie tak samo: wspólne komponenty z tekstami i jednostką w propsach.
- **Schema:** `FinisherTarget` (liczba całkowita 2-170 bez wyników z zasady 9). Zasada „da się zamknąć trzema rzutkami” ma jedno źródło w `packages/schema`; `packages/audio/src/required-speech.ts` musi zostać plikiem z samymi importami typów (wczytuje go skrypt nagrań), więc jego lista zostaje, a test pilnuje zgodności obu. Żądanie utworzenia gry z `finisherTargets` (wymagane tylko dla Finishera, odrzucane w innych trybach). Sekcja migawki `finisher` analogiczna do `sniper`, z podejściami (`attempts`, `closed`) zamiast rzutek (`darts`, `hit`).
- **Limity graczy:** `MAX_SNIPER_PLAYERS` i limit Finishera = 6. Wspólne pola z limitem 4 (`Placement.place`, `MatchSnapshot.players`) rosną do 6, ale Zabawa, jej `placements` i widok kibica zostają przy 4.
- **Kroki silnika:** podejście (`success`), pominięcie, zmiana kolejności graczy, zmiana kolejności zakończeń.
- **Zdarzenia domenowe:** odpowiedniki zdarzeń Snajpera: `finisher_target_started`, `finisher_failed`, `finisher_closed` (z liczbą podejść), `finisher_skipped`, `finisher_finished` (z rankingiem).
- **Log:** nowe typy wpisów Finishera w `match_events`, startowe cele w nowej kolumnie `matches.finisher_targets` (tekst, np. `121,40,87`), zmiana kolejności w logu jak w Snajperze. Kolejna wolna migracja. Nic nie jest nadpisywane.

## Zasady wspólne dla Z1-Z6

- Kolory tylko z `design/theme.css`, teksty po polsku w `i18n/pl.ts`, typy i DTO tylko z `packages/schema`, kolor nigdy sam nie niesie znaczenia.
- Testy X01, Zabawy, pozostałych treningów i turniejów przechodzą bez zmian, migawka `replay-golden` bez zmian istniejących wpisów.
- PR-y z frontem mają zrzuty 375×812, 768×1024, 1280×800 i 1920×1080.
- Agenci nie generują nagrań i nie zmieniają `packages/web/public/audio/`.

---

## Z1: silnik i kontrakt (engine, schema)

Wszystko z „Modelu danych” dla `schema` i `engine`: tryb `finisher`, cele, żądanie, sekcja migawki, zdarzenia, wspólny rdzeń silnika, `createFinisher`, kroki i odtworzenie podpięte w `game.ts`, limit 6 graczy w obu grach. W `server`, `web` i `audio` tylko tyle, żeby typy i testy przechodziły (wyczerpujące `switch`, limit w testach); zachowanie dochodzi w następnych PR-ach. Do czasu Z2 serwer odrzuca utworzenie Finishera czytelnym błędem.

**Testy:** 1 i 6 graczy; zamknięcie w pierwszym podejściu (wynik 1); przejście do następnego gracza i zakończenia; pominięcie, także jako pierwszy krok; koniec gry i krok po końcu odrzucony; ranking z remisem 1., 1., 3. i z ✗; zmiana kolejności dozwolona i odrzucona; odtworzenie daje ten sam stan; walidacja celów (1, 171, każdy z siedmiu niemożliwych, 2 i 170 poprawne, duplikat, 1 i 7 celów) i liczby graczy (7 odrzucone, Zabawa z 5 odrzucona); Snajper z 6 graczami.

## Z2: serwer (server)

Migracja, zapis, odtworzenie i endpointy wzorem Snajpera: `POST /matches/:id/finisher/attempts` (`{ success: boolean }`), `/finisher/skip`, `/finisher/order`, Cofnij istniejącym endpointem. Migawka na żywo, historia gier, strona gry z danymi do tabeli. Endpointy Finishera dla innej gry: 409 `not_finisher`. Trafienia z kamery według zasady 14. Finisher pomijany w statystykach i na `/public/live`.

**Testy:** utworzenie z 1 i 6 graczami (oba tryby); złe cele; pełna gra z pominięciem i remisem; cofanie przez granicę gracza i zakończenia, po końcu w czasie blokady i po niej; zmiana kolejności; ta sama ochrona przed podwójnym zapisem co w Snajperze; trafienie z kamery odrzucone bez zmiany stanu; restart serwera; statystyki bez zmian; migracja na bazie z danymi.

## Z3: kreator (web)

Opcja „Finisher” i karta „Zakończenia” z sekcji „Ekrany”, wybór 1-6 graczy w Finisherze i Snajperze (także podpowiedź o liczbie graczy), podsumowanie i „Start gry” od 2 zakończeń.

**Testy:** dodanie przyciskiem i Enterem (Enter nie startuje gry); każdy komunikat błędu; limit 6; usuwanie i strzałki; „Losuj” w każdym zakresie daje różne, możliwe wyniki; żądanie ma graczy i cele w kolejności; 6 graczy w obu grach; przełączanie trybów nie gubi wyboru w Snajperze; e2e startu gry.

## Z4: ekran gry i koniec gry (web)

Ekran gry, koniec gry i tabela w historii z sekcji „Ekrany”, układ dla 6 graczy w obu grach, wiersze w „Grach do dokończenia” i w Historii, skróty Spacja i Enter, „Jeszcze raz: te same zakończenia”.

**Testy:** stany kolejki; licznik i zwijanie „+N”; trasa na karcie; ✗ z nawiasem; remis w tytule; skróty wyłączone przy oknie i w trybie zmiany kolejności; Snajper wygląda i działa jak dotąd; e2e: 2 graczy na 2 zakończenia z nieudanymi podejściami, pominięciem, cofnięciem przez granicę gracza i rewanżem; zrzuty obu gier z 6 graczami i 6 celami.

## Z5: głos (audio, web)

- Początek zakończenia (oprócz pierwszego w grze): „Wymagane N” / „Required N”, tym samym kodem i nagraniami co w X01, także złożenie wstępu z liczbą dla głosu OG.
- Nieudane podejście: „Nie tym razem” / „Not this time”, 2 warianty na zmianę (`events/finisher_failed_1.mp3`, `_2.mp3`).
- Zamknięcie: „Zamknięte” / „Checked out” (`events/finisher_closed.mp3`) i liczba podejść z `scores/N.mp3` („Zamknięte. Trzy”).
- Koniec gry: istniejące nagranie `events/sniper_game_over.mp3`. Pominięcie i Cofnij są ciche.
- Głos OG nie ma nowych nagrań, więc te teksty czyta syntezator (`clip: null`), jak w Snajperze. Brak pliku nie psuje odczytu.
- Zestaw `finisher` w `spikes/voice/lines.mjs` i `generate.mjs`, także w `all`. Pliki mp3 (3 na głos, 4 głosy) dogra Claude w głównej sesji po scaleniu.

**Testy:** każde zdarzenie po polsku i angielsku, oba sposoby odczytu „Wymagane N”, kolejność przy zamknięciu kończącym zakończenie (zamknięte, potem następne „Wymagane”), brak zapowiedzi pierwszego, cisza po cofnięciu i pominięciu.

## Z6: dokumentacja i pełny przebieg (docs, e2e)

README „Finisher w skrócie” wzorem Snajpera (zasady, ranking, skróty, głos, kamera), limit 6 graczy w opisie Snajpera, e2e pełnej gry 3 graczy na 4 zakończenia z remisem i pominięciem oraz brakujące przypadki.

---

## Poza zakresem

Tryb kibica, statystyki Finishera, trafienia z kamery, turnieje, limit podejść, zapis pól i liczby rzutek, „Potrójne pudło” w Finisherze.

## Otwarte pytania

Brak.
