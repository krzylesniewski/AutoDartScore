# @autoscore/e2e

Testy end-to-end w Playwright, tylko Chromium. Uruchamiają aplikację tak jak produkcja: front zbudowany jak w `deploy/deploy.sh` (`VITE_BASE=/`, bezwzględne `VITE_API_URL`), serwer przez `pnpm --filter @autoscore/server start` z hasłem, frontem serwowanym przez `AUTOSCORE_WEB_DIR` i pustą bazą w katalogu tymczasowym.

Zestaw obejmuje:

- `game.spec.ts`: 401 bez tokenu, logowanie, dwóch nowych graczy, mecz 1v1 301 wpisany klawiszami na ekranie i skrótami, Cofnij, zamknięcie lega na D14, ekran końca meczu i statystyki zwycięzcy. Drugie okno śledzi grę na żywo przez WebSocket.
- `layout.spec.ts`: układ, którego testy jednostkowe w jsdom nie widzą. Przy 375×812, 768×1024, 1280×800 i 1920×1080:
  - Brak poziomego przewijania na ekranach nowej gry, kreatora turnieju, listy turniejów, statystyk, karty gracza, historii, ustawień, końca meczu, treningu końcówek oraz przebiegu Solo 501 i Free run.
  - W kreatorze turnieju (`#/tournaments/new`) przycisk „Rozpocznij turniej” mieści się w oknie, a „Start gry” go nie zastępuje. Na `#/tournaments` widać link „Nowy turniej”. `layout.spec.ts` tylko otwiera te strony i nie tworzy turnieju, bo trwający turniej we wspólnej bazie przekierowałby tam `#/tournaments`. Specy turniejów (`tournament*.spec.ts`) tworzą własne turnieje, a na końcu je kończą i archiwizują.
  - Pięć linków głównej nawigacji stoi w jednym wierszu (ta sama górna krawędź), każdy ma co najmniej 44 px wysokości i mieści się w oknie.
  - Ustawienia otwierają się z nawigacji, a statusy kamery i głosu w pasku są tam czytelne, nie tylko dla czytnika ekranu. Tak samo tytuł „Nowa gra”. Karty układu klawiatury w ustawieniach mają co najmniej 44 px wysokości.
  - „Rewanż” i „Nowy mecz” na końcu meczu oraz „Udało się”, „Nie udało się” i „Potrójne pudło” w treningu końcówek mieszczą się w oknie, mają co najmniej 56 px wysokości i da się je kliknąć. Nakładki ze statusem na końcu meczu i w grze przepuszczają kliknięcia.
  - Klawiatura mieści się w oknie i nie przesuwa się. W kole sprawdzają to rzutka, zmiana rzucającego, trasa zamknięcia, bust i komunikat o zerwanym połączeniu, a w siatce rzutka. W obu układach także przejście tury między graczem z najczęstszymi trafieniami a graczem bez nich.
  - Przy trasie zamknięcia i po buście (koło) pasek wyników nie zmienia wysokości, a baner „Bust” stoi nad klawiaturą i jej nie zasłania. Krótką etykietę karty zamknięcia widać poniżej xl, a etykietę z liczbą rzutek od xl.
  - W kole poniżej lg dok trzyma klawiaturę przy dolnej krawędzi okna, także po przewinięciu treści do końca. Pełne słowo mnożnika („Single”) widać od lg, a poniżej nie. Cofnij ma co najmniej 44 px wysokości.
  - Klawisze najczęstszych trafień i pola koloru w oknie nowego gracza mają co najmniej 44 px. Pola koloru mieszczą się w poziomie w panelu okna.
  - „Porzuć mecz” jest ukryte, dopóki nie otworzy się „Menu gry”, a potem da się je kliknąć nad klawiaturą. W oknie przeglądarki wysokim na 400 px panel okna porzucenia mieści się w nim i przewija się sam, a pierścienie w jego rogu nie łapią kliknięć.

  Osobny blok sprawdza kartę zamknięcia od lg przy 1024×768, 1280×800, 1440×810, 1920×1080 i 2560×1250:
  - W meczu 1v1 z kołem karta zaczyna się 18 px pod klawiaturą, kończy 12 px nad dołem main i ma szerokość klawiatury. Klawiatura ma to samo pudełko przy niewidocznej karcie, przy trasie „T20 T20 Bull” i przy trasie „Bull”, a niewidoczna karta ma pudełko widocznej. Ani dokument, ani main nie przewija się w pionie ani w poziomie.
  - Przy 1440×810 nie ma wolnego miejsca, więc karta ma 80 px, rzutki 52 px, a etykieta 19 px. Przy 1024×768 i 1280×800 karta ma ponad 100 px.
  - Trzy rzutki „T20 T20 Bull” stoją w jednym rzędzie wewnątrz karty i nie nachodzą na widoczną etykietę ani na znaczek Enter.
  - Tak samo karta wypełnia miejsce w siatce i w Solo 501 przy 1920×1080 oraz w zabawie z 4 graczami przy 2560×1250.

  Poniżej lg „Tury” zamienia pasek wyników, panel tury, kartę zamknięcia i statystyki meczu na historię tur bez ruszania klawiatury, a bieżąca tura jest widoczna. Od lg historia tur stoi stale w lewej kolumnie, która przewija się sama i kończy się w oknie, tabela historii zaczyna się od bieżącej tury, a „Menu gry” znika, gdy nie ma w nim akcji. Przebieg Solo 501 i Free run zaczyna się od bieżącej tury przy każdej szerokości.
- `phone-camera.spec.ts`: telefon jako kamera w prawdziwym Chromium. Laptop (1440×900) ma otwarty mecz 1v1 301 utworzony przez API. Telefon to osobny kontekst przeglądarki (390×844) bez tokenu aplikacji, ze sztuczną kamerą: `navigator.mediaDevices` zwraca strumień z kanwy 960×540 (`helpers/fake-camera.ts`), na której test rysuje klatki tarczy wyrenderowane w Node przez `@autoscore/vision/synthetic-scene` (`helpers/board-frames.ts`):
  - Parowanie: kod z `POST /cameras/pairing` otwiera `#/camera?code=…`. Telefon pokazuje „Połączono z aplikacją”, `GET /cameras` ma jedną kamerę, a ustawienia laptopa jeden wiersz „Telefon”.
  - Kalibracja z pliku: kalibracja sceny idzie przez `PUT /cameras/:id/calibration` przed krokiem „Kalibracja”, bo ten czyta ją tylko raz. Telefon przechodzi „Dalej”, „Włącz kamerę”, „Dalej” i „Zbieraj zdjęcia” i pokazuje „Mecz w trakcie” oraz „Rzuty z kamery idą do gry”.
  - Klatki: pusta tarcza, potem lotka 1 w T20, lotka 2 przy drucie double 11 i lotka 3 przy zewnętrznym drucie pola 14 (czubki z syntetycznego testu detektora). T20 trafia od razu do slotu „Rzutka 1”. Lotka 2 czeka w oknie „Lotka 2” na obu urządzeniach, laptop wybiera „Pudło lub odbita”, a telefon pokazuje „Lotka 2: wybrano Miss na innym urządzeniu.”. Lotkę 3 rozstrzyga telefon, a komunikat pokazuje laptop.
  - Po turze `lastTurnThrows` z API ma trzy potwierdzone rzutki ze źródłem `phone-<id kamery>` i wartościami T20, Miss, Miss, rzucający ma 241 w API i w pasku wyników, telefon pokazuje „Wysłane zdjęcia: 3”, a wiersz telefonu w ustawieniach „Zdjęcia: 3 ·”.
- `sniper.spec.ts`: trening Snajper. Dwa pierwsze testy tworzą grę przez API, a trzeci przez formularz nowej gry.
  - Przy 1280×800 dwóch nowych graczy A i B gra na polach D20 i Bull. A ma dwa pudła spacją i trafienie Enterem, a B pudło przyciskiem „Pudło”. Dwa razy „Cofnij” wraca przez granicę graczy do A z dwoma pudłami. Potem A trafia D20 w 3, B w 2, A po czterech pudłach pomija Bull przez okno „Pominąć pole Bull?”, a B trafia Bull pierwszą rzutką. Ekran końca gry mówi „B wygrywa”, a tabela ma B na pierwszym miejscu z ramkami przy 2 i 1 oraz A z „✗ (4)” i sumą „7 ✗”. „Jeszcze raz: te same pola” otwiera nową grę z tymi samymi graczami i polami w tej samej kolejności (sprawdzone przez API). Strona starej gry dalej pokazuje tabelę, a `#/history` ma przy niej „Trening · Snajper”. Na końcu nowa gra jest porzucana przez API, także po błędzie.
  - Gra czterech graczy na sześciu polach z 30 pudłami z API. Przy 375×812, 768×1024, 1280×800 i 1920×1080 strona nie przewija się w poziomie, „Pudło” i „Trafione D20” mieszczą się w oknie bez przewijania, cztery przyciski akcji mają co najmniej 44 px wysokości, a widać znacznik „+9” i licznik „30 pudeł”. Od 1280×800 ani dokument, ani main nie przewija się w pionie. Potem API kończy grę, a ekran końca gry przy tych samych rozmiarach nie przewija się w poziomie.
  - Przy 1280×800 formularz nowej gry: „Trening”, „Snajper”, trzech nowych graczy A, C i B przez „+ Nowy gracz” i pola T19, D20, 25 i Bull z karty „Pola do trafienia” (mnożnik „T”, potem „D”). Przed startem strzałki zmieniają kolejność: „Przesuń w górę: B” w liście „Kolejność rzucania” w podsumowaniu daje A, B, C, a „Przesuń D20 w lewo” daje pola D20, T19, 25, Bull. Karta pokazuje „4 z 6”. Przy 375×812, 768×1024, 1280×800 i 1920×1080 każda strzałka w karcie pól i w liście ma co najmniej 44×44 px, a strona nie przewija się w poziomie. „Start gry” otwiera grę z graczami A, B, C i polami w tej kolejności (sprawdzone przez API). Gra idzie spacją i Enterem, z jednym kliknięciem „Pudło”: w D20 A trafia w 2, B w 3. Wtedy `#/` ma wiersz „Pole 1 z 4 · rzuca C” z „Dokończ”, bez „Porzuć” i „Zakończ trening”, a „Dokończ” wraca do tej gry. `GET /public/live` bez tokenu nie ma tej gry. Serwer pamięta tę listę przez 2 s, więc test na końcu czeka, aż pamięć wygaśnie, zanim ruszy następny spec. Potem C trafia D20 w 1, w T19 A i B trafiają w 1, a C po dwóch pudłach pomija pole przez okno „Pominąć pole T19?”. W 25 A trafia w 2, B i C w 1, a w Bull wszyscy w 1. Ekran końca gry mówi „A i B ex aequo” i „Po 6 rzutek na 4 pola. Remis: wspólne 1. miejsce.”. Tabela ma A i B na 1. miejscu z sumą 6, a C na 3. miejscu, ostatnie, z „✗ (2)” i sumą „5 ✗”, choć ma najmniejszą sumę. Ramki są przy każdym trafieniu w 1. `GET /players/:id/stats` daje `matchesPlayed` 0 dla całej trójki, a `#/history` ma przy grze „Trening · Snajper” i „Ex aequo”. Gra, która nie dojdzie do końca, jest porzucana przez API.
- `tournament-league.spec.ts`: liga trzech nowych graczy od kreatora do archiwum, przy 1280×800. W `#/tournaments/new` wybiera „Liga”, trzech graczy, „301” i długość meczu 1, sprawdza „Razem meczów” 3 w planie turnieju i klika „Rozpocznij turniej”. Trzy mecze startują z „Zagraj mecz”, rzutki przez API dają wygraną graczowi wyżej w ustalonej kolejności, a „Wróć do turnieju” pokazuje „Liga · 1 z 3 meczów” i „2 z 3”. Po trzecim meczu nagłówek ma „Turniej zakończony”, tabela kolejność A, B, C z punktami 4, 2 i 0, `placements` z API te same miejsca, a zakładka „Statystyki” podium z A na czele. `#/tournaments` nie przekierowuje i pokazuje „Zwycięzca: A”, a okno „Zarchiwizować turniej?” usuwa turniej z listy.
- `tournament-playoff.spec.ts`: grupa czterech graczy z play-off dla czterech, meczem o 3. miejsce i meczami do jednego lega, utworzona przez API z włączonym udostępnianiem (10 meczów). Grupa idzie przez API, wygrywa gracz wyżej w kolejności A, B, C, D. Przy 1280×800:
  - „Popraw wynik” zmienia mecz B–C na 1:0 dla C. Obie komórki B–C w tabeli krzyżowej mają „popr.”, tabela ma kolejność A, C, B, D, a półfinały to A–D i C–B.
  - Po starcie pierwszego półfinału kolejna korekta grupy pokazuje w oknie komunikat o meczu zależnym, a `eventSeq` turnieju się nie zmienia.
  - „Wycofaj gracza” w trakcie tego półfinału wycofuje D: drabinka pokazuje „Mecz #7 · walkower”, tabela grupy „wycofany”. Po drugim półfinale mecz o 3. miejsce jest walkowerem dla B.
  - Widok TV z trwającym finałem przy 1280×720 i 1920×1080 ma „Trwający mecz” z „Rzuca” w oknie, bez przewijania strony, z „wo” przy pierwszym półfinale na liście play-off i bez karty „Śledź turniej na telefonie”. Przy 390×844 nie przewija się w poziomie.
  - Po finale „Klasyfikacja końcowa” i `placements` mają A, C, B, D. Przy 390×844, 768×1024, 1280×800 i 1920×1080 zakładki „Play-off” i „Grupa” pokazują drabinkę i tabelę grupy bez poziomego przewijania strony.
  - Nowy kontekst przeglądarki bez tokenu otwiera `#/t/:id`: nazwa, „Zakończony”, podium z A, bez nawigacji i bez „Zaloguj”. Link finału w liście „Mecze” otwiera „Statystyki meczu”. Pod `127.0.0.1` okno „Udostępnij turniej” pokazuje uwagę o adresie w sieci zamiast linku i kodu QR. Po wyłączeniu udostępniania publiczna strona pokazuje „Ten turniej nie istnieje albo nie jest udostępniony.”, a `GET /public/tournaments/:id` daje to samo 404 co nieznane id.
- `tournament.spec.ts`: liga trzech nowych graczy do jednego wygranego lega, utworzona przez API. Przy 390×844, 768×1024, 1280×800 i 1920×1080 ekran turnieju nie przewija się w poziomie, a „Zagraj mecz” mieści się w oknie. Przy 1280×800 „Zagraj mecz” otwiera mecz z etykietą „Liga, mecz 1” w nagłówku, rzutki przez API kończą go 1:0, „Wróć do turnieju” wraca na ekran turnieju z wynikiem „1–0” w tabeli i stanem „Liga · 1 z 3 meczów”. Widok TV `#/tournaments/:id/tv` przy 1280×720 bez trwającego meczu pokazuje nazwę turnieju i „Następny mecz” bez przewijania strony w poziomie i w pionie. Potem, przy otwartej stronie, następny mecz startuje przez API, a bez przeładowania pojawia się region „Trwający mecz” z „Rzuca”, cały w oknie i bez przewijania strony. Przy 1920×1080 widok trwającego meczu przechodzi te same sprawdzenia, a przy 390×844 nie przewija się w poziomie. Trzy pudła przez API pokazują bez przeładowania „ostatnia tura 0”. Serwer testów działa pod `127.0.0.1` z wyłączonym udostępnianiem, więc kodu QR tam nie ma. Po testach pozostałe mecze kończą się przez API, a turniej idzie do archiwum.
- `forced-colors.spec.ts`: w trybie wymuszonych kolorów (wysoki kontrast) przycisk „Zaloguj” z fokusem przeniesionym klawiszem Tab z pola hasła ma ciągły obrys 2 px, bo ten tryb usuwa pierścień fokusu rysowany cieniem.

Każdy spec turnieju w `afterAll` kończy i archiwizuje swój turniej, także gdy test padnie w połowie. Dzięki temu trwający turniej nie zostaje we wspólnej bazie ani dla następnego pliku, ani dla powtórzenia z `--repeat-each`. `phone-camera.spec.ts` na końcu, także po błędzie, porzuca swój mecz i odłącza swoją kamerę, bo telefon pracuje na ostatnim trwającym meczu.

## Uruchomienie

Raz, przeglądarka dla Playwright:

```sh
pnpm --filter @autoscore/e2e exec playwright install chromium
```

Potem z katalogu głównego repozytorium:

```sh
pnpm e2e                    # cały zestaw
pnpm e2e --repeat-each=3    # każdy test trzy razy, bez ponowień
```

`pnpm test` nie uruchamia tych testów. CI uruchamia je w osobnym jobie `e2e`.

Serwer słucha na `127.0.0.1:3210`, więc ten port musi być wolny. Port i zmienne środowiskowe serwera są tylko w `playwright.config.ts`.

## Wyniki

Zbudowany front (`dist/web`) i wyniki testów (`dist/test-results`) trafiają do `e2e/dist/`, pomijanego przez git i ESLint. Przy błędzie szczegóły i ślad (`trace.zip`, otwiera go `pnpm --filter @autoscore/e2e exec playwright show-trace <plik>`) są w `e2e/dist/test-results`, a w CI w artefakcie `e2e-test-results`.
