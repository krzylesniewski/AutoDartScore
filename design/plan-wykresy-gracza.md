# W1-W3: wykresy na ekranie gracza (ostatnie 7 dni)

Pomysł i decyzje autora z 2026-12-21. Ekran gracza w „Statystykach” (`PlayerCard` w `packages/web/src/screens/StatsScreen.tsx`) dostaje cztery wykresy zamiast jednego, wszystkie z tego samego okna: ostatnie 7 dni.

Wspólne zasady z `design/rwd.md` obowiązują dalej. Kolory tylko z `design/theme.css`, teksty po polsku w `i18n/pl.ts`, typy i DTO tylko z `packages/schema`, kolor nigdy sam nie niesie znaczenia. Statystyki liczone z rzutek przez odtworzenie zdarzeń, nie z osobnych liczników. Bez nowych zależności (wykresy dalej jako własny SVG).

Kolejność: W1, potem W2, potem W3 (każdy czeka na poprzedni).

## Decyzje autora 2026-12-21

- Cztery wykresy: (1) średnia każdej gry, (2) średnia całego dnia, (3) trzy linie: liczba T20, T19 i T18 na dzień, (4) % doubli na dzień.
- Okno dla wszystkich wykresów: ostatnie 7 dni. Wykres gier pokazuje wszystkie gry z tych dni, bez limitu liczby gier („najwyżej będzie gęsto”). Dotychczasowy limit 20 gier (`FORM_GAMES`) znika.
- % doubli to trafione duble do prób na dublu z całego dnia, ta sama definicja co „% doubli” w karcie statystyk.
- Wygląd wykresów ma być ładniejszy niż dziś; bez osobnej makiety, opis w sekcji „Wygląd” poniżej jest wiążący.

## Ustalenia planu (potwierdzone przez autora 2026-12-21)

- **Okno:** dziś i 6 poprzednich dni kalendarzowych w strefie `STATS_TIME_ZONE` (jak okres „Dziś”, nie ostatnie 168 godzin). Stała `TREND_DAYS = 7` w `packages/schema`. „Dziś” to zegar serwera.
- **Dzień gry** to dzień jej `createdAt` w tej strefie (tak samo filtr „Okres” przypisuje grę do okresu). Gra zaczęta przed północą i skończona po niej liczy się do dnia rozpoczęcia.
- **Filtr typu gier** („Wszystkie / Mecze / Zabawa / Trening”) działa na wszystkie cztery wykresy. **Filtr „Okres” ich nie dotyczy:** wykresy mają własne, stałe okno i mówi o tym podtytuł każdego panelu. Karta statystyk, zamknięcia na double i bilans 1v1 dalej słuchają „Okresu”.
- **Dzień bez gier** ma swoje miejsce na osi, ale nie ma punktu. Linia łączy sąsiednie punkty ponad pustym dniem. Zero trafień w dniu z grami to punkt na zerze, nie brak punktu.
- **Średnie** (gry i dnia) liczą tylko ukończone legi gracza, jak dzisiejsza forma i ranking. Średnia dnia to suma punktów do sumy rzutek ze wszystkich ukończonych legów tego dnia, nie średnia ze średnich gier.
- **T20/T19/T18 i duble** liczą zamknięte tury gier liczonych do statystyk (także niedokończonych), dokładnie jak `tallyGame` dla karty statystyk. % doubli dnia bez żadnej próby to brak punktu.
- Tylko gry z `countsToStats` (bez Free run, Snajpera i Finishera), jak wszystkie statystyki.

## Wygląd (wiążący dla W2 i W3)

Jeden wspólny komponent wykresu liniowego dla wszystkich czterech paneli. Zasady:

1. **Tło i siatka:** zaokrąglone pole wykresu jak dziś (`--color-bg` z przezroczystością), poziome linie siatki cienkie i przerywane w `--color-border`, 3-5 linii na okrągłych wartościach. Bez pionowej siatki, poza cienkimi kreskami rozdzielającymi dni na wykresie gier.
2. **Linia:** 2,5-3 px, zaokrąglone łączenia i końce, proste odcinki (bez wygładzania, które zmyśla wartości między punktami).
3. **Wypełnienie pod linią** na wykresach z jedną serią: kolor serii zanikający do zera przy dolnej krawędzi (gradient SVG ze `stop-color` z tokenu, przezroczystość liczbą). Wykres z trzema seriami bez wypełnienia.
4. **Punkty:** kropka z obwódką w kolorze karty; ostatni punkt z danymi większy, z poświatą (`--color-accent-glow` dla serii akcentu). Na wykresie gier przy więcej niż 30 grach kropki znikają (zostaje linia i ostatni punkt).
5. **Wartości przy punktach** na wykresach dziennych z jedną serią: liczba nad każdym punktem. Na wykresie gier: tylko najwyższa, najniższa i ostatnia. Na wykresie z trzema seriami bez liczb przy punktach (są w odczycie, punkt 7). Liczby osi i wartości są w HTML nad SVG (jak dziś), nie w tekście SVG, i nie wychodzą poza pole wykresu.
6. **Oś pozioma:** wykresy dzienne mają 7 równych miejsc z etykietą dnia: skrót dnia tygodnia i data (np. „pt 18.12”), ostatni dzień jako „dziś”; na telefonie sama data, a gdy etykiety by na siebie nachodziły, co druga (pierwsza i ostatnia zostają). Wykres gier: gry w kolejności rozegrania w równych odstępach, pod pierwszą grą każdego dnia data, między dniami cienka pionowa kreska; bez numerów gier.
7. **Odczyt:** nad polem wykresu, w wierszu z legendą, stoi odczyt jednego miejsca na osi (dnia albo gry): data i wartość każdej serii. Domyślnie ostatnie miejsce z danymi. Najechanie myszą, dotknięcie albo strzałki w lewo i w prawo na wykresie z fokusem przenoszą odczyt na inne miejsce i zaznaczają je pionową prowadnicą. Wykres jest jednym przystankiem klawiatury z widocznym fokusem (`--focus-ring`).
8. **Trzy serie (T20, T19, T18)** różnią się nie tylko kolorem: T20 to `--color-accent`, linia ciągła, kropka; T19 to `--color-text`, linia przerywana, kwadrat; T18 to `--color-text-muted`, linia kropkowana, trójkąt. Legenda pokazuje ten sam znacznik i wzór linii obok nazwy. Bez nowych kolorów w motywie.
9. **Skala pionowa:** średnie jak dziś (okrągłe wartości wokół danych, bez zaczynania od zera), liczba trafień od zera z całkowitymi krokami, % doubli z okrągłymi krokami w granicach 0-100 i znakiem „%” na osi.
10. **Stany:** ładowanie i błąd jak dziś w panelu formy; brak danych w oknie to tekst w panelu (np. „Brak gier w ostatnich 7 dniach.”), bez pustej siatki. Jeden punkt to kropka na swoim miejscu, bez linii.
11. **Dostępność:** SVG ma `role="img"` z krótkim opisem, a wartości są w liście tylko dla czytników (dzień po dniu, „brak gier” dla pustego dnia), jak dziś w `FormChart`. Tryb wymuszonych kolorów (`e2e/forced-colors.spec.ts`) nie gubi linii ani znaczników.
12. Wysokość pola wykresu jak dziś (około 176 px); wykres rozciąga się na szerokość panelu.

## W1: dane wykresów w API (schema, server, minimalna zmiana web)

**Dziś:** `GET /players/:id/form?type=&period=` zwraca średnią z ukończonych legów dla najwyżej `FORM_GAMES = 20` ostatnich gier w wybranym okresie (`packages/server/src/stats/form.ts`, `playerForm` w `stats-service.ts`, `PlayerForm` w `packages/schema/src/stats.ts`). Danych dziennych nie ma.

**Zmiana:**
1. **Schema:** stała `TREND_DAYS = 7`. `PlayerForm` bez limitu liczby punktów i bez pola `period`; `PlayerFormQuery` tylko z `type`. `FORM_GAMES` znika. Nowe DTO statystyk dziennych gracza: lista dokładnie `TREND_DAYS` dni od najstarszego, każdy z datą `YYYY-MM-DD` (dzień w `STATS_TIME_ZONE`), liczbą gier, średnią na 3 rzutki (`null` bez ukończonego lega), `t20Hits`, `t19Hits`, `t18Hits`, `doubleAttempts`, `doublesHit` i `doublesPercent` (`null` bez prób), z tymi samymi typami i zaokrągleniem co w `PlayerStats`.
2. **Server, czysta logika:** w `stats/period.ts` początek okna (północ dnia sprzed `TREND_DAYS - 1` dni w strefie, poprawnie przy zmianie czasu) i klucz dnia dla chwili; w nowym `stats/daily.ts` złożenie dni z gier (ukończone legi z `completedPlayerLegs`, liczniki z `tallyGame`). `buildForm` bez przycinania do N gier.
3. **Server, API:** `playerForm(playerId, filter)` bierze gry gracza utworzone od początku okna; nowy `GET /players/:id/daily?type=` z tym samym uwierzytelnieniem, walidacją i 404 dla nieznanego gracza co `/form`. Nieznany parametr `period` w `/form` nie jest błędem (stare karty przeglądarki).
4. **Web, minimum:** `getPlayerForm` bez okresu, podtytuł panelu formy „…, ostatnie 7 dni”, komentarz i README o „Okresie” poprawione. Wygląd wykresu bez zmian (to W2).

**Testy:** `period`: okno w dniu zmiany czasu (marzec i październik) i tuż po północy w Warszawie; `daily`: dzień bez gier, dzień z grami bez ukończonego lega (średnia `null`, liczniki z zamkniętych tur), dwa dni, gra zaczęta przed północą, dzień bez prób na dublu, filtr typu; `form`: gra sprzed okna odpada, ponad 20 gier w oknie zostaje; trasy: kształt odpowiedzi, 404, zły `type`, okno liczone od zegara serwera (wstrzykiwany `now`).

**Poza zakresem:** nowe wykresy i wygląd (W2, W3), zmiany w rankingu i karcie statystyk.

## W2: wspólny wykres liniowy i odświeżony wykres gier (web)

**Dziś:** `FormChart` (`packages/web/src/components/FormChart.tsx`) z układem z `game/form-chart.ts`: jedna seria, numery gier na osi, liczby osi w HTML.

**Zmiana:**
1. Układ i komponent wykresu liniowego według sekcji „Wygląd”: wiele serii, puste miejsca na osi (`null`), etykiety osi podawane z zewnątrz, format wartości z zewnątrz, odczyt z prowadnicą, legenda dla więcej niż jednej serii. Czysta funkcja układu (bez Reacta) z testami, komponent nad nią. `FormChart` i `form-chart.ts` zastąpione albo przebudowane, bez martwego kodu.
2. Panel „Forma” na nowym komponencie: wszystkie gry z okna, daty i kreski dni na osi, wartości przy najwyższej, najniższej i ostatniej grze, odczyt „data · średnia”.
3. Teksty w `i18n/pl.ts` (opis wykresu, pozycje listy dla czytników, etykieta „dziś”, pusty stan). Daty formatowane w `STATS_TIME_ZONE`.

**Testy:** układ: jedna seria, trzy serie, `null` w środku i na brzegach, jeden punkt, same równe wartości, skala od zera i skala procentowa, 40 punktów (kropki znikają), etykiety osi przy brzegach; komponent: opis i lista dla czytników, odczyt domyślny i po strzałkach, pusty stan; e2e: profil gracza z kilkoma grami pokazuje wykres bez poziomego przewijania przy 390, 768, 1180 i 1440 px; zrzuty panelu w opisie PR-a.

**Poza zakresem:** trzy nowe panele (W3), zmiany w API.

## W3: trzy nowe wykresy dzienne i układ sekcji (web)

**Zmiana:**
1. Klient API i pobieranie `GET /players/:id/daily` dla wybranego gracza i filtra typu (bez okresu), ze stanami ładowania i błędu jak forma.
2. Trzy panele na komponencie z W2:
   - **„Średnia dnia”**: średnia na 3 rzutki z całego dnia, jedna seria z wypełnieniem i wartościami przy punktach;
   - **„T20 / T19 / T18”**: liczba trafień na dzień, trzy serie z legendą, skala od zera, odczyt z trzema liczbami;
   - **„% doubli”**: trafione do prób na dublu na dzień, jedna seria, w odczycie także „trafione/próby” (np. „33% · 4/12”).
   Podtytuł każdego panelu kończy się na „ostatnie 7 dni”.
3. **Układ:** cztery panele wykresów stoją razem pod kartą statystyk w lewej kolumnie, w kolejności: Forma, Średnia dnia, T20 / T19 / T18, % doubli. Siatka przez container queries: dwie kolumny (2×2), gdy kolumna ma miejsce na dwa wykresy po co najmniej 340 px, inaczej jedna kolumna. „Zamknięcia na double” zostają pod wykresami. **Zmiana 2026-12-22 (decyzja autora po obejrzeniu):** wykresy stoją zawsze jeden pod drugim, na całą szerokość kolumny, bo są wtedy czytelniejsze; siatka 2×2 znika. Bez poziomego przewijania przy 390, 768, 1180 i 1440 px.
4. README (`packages/web/README.md`, opis ekranu gracza; README serwera, jeśli wymienia trasy) zgodne z nowym stanem.

**Testy:** web: każdy panel z danymi, z pustym oknem, z dniem bez gier w środku i z błędem pobierania; zmiana filtra typu pobiera dane ponownie, zmiana „Okresu” nie; e2e: po rozegraniu gier profil gracza pokazuje cztery wykresy z dzisiejszym punktem, układ przy czterech szerokościach; zrzuty czterech szerokości w opisie PR-a.

**Poza zakresem:** wykresy w rankingu, na ekranie turnieju i w podsumowaniu gry, eksport danych, wybór długości okna przez gracza.
