# Feedback od graczy

Uwagi z prawdziwych gier: co przeszkadza, czego brakuje, co się podoba. Plik zbiera surowe zgłoszenia; decyzje i plan zostają w `auto-score-dart-pomysly.md`, a zadania w rolloucie.

## Jak dopisywać

- Nowy wpis na górę sekcji „Wpisy”, jeden wpis na jedną sprawę.
- Słowa gracza zapisuj możliwie dosłownie, bez oceniania. Interpretację dopisz osobno w „Uwagach”.
- Kto zgłosił: imię albo „autor”. Bez danych kontaktowych.
- Gdy wpis trafi do planu, uzupełnij „Status” i link (PR, sekcja planu).
- Przebieg: wpis ze statusem `nowy` → kilka wpisów razem trafia do planu i manifestu rolloutu (`zaplanowany`) → rollout wdraża zmiany, a po scaleniu status `zrobiony` z numerem PR-a. Szczegóły w `CLAUDE.md`, sekcja „Feedback graczy: od zgłoszenia do rolloutu”.

**Rodzaj:** `błąd` · `utrudnienie` · `pomysł` · `pochwała`
**Obszar:** `ekran gry` · `klawiatura` · `głos` · `statystyki` · `kreator` · `historia` · `telefon` · `online` · `inne`
**Status:** `nowy` · `do decyzji` · `zaplanowany` · `zrobiony` · `odrzucony` (z powodem)

### Szablon

```markdown
### RRRR-MM-DD: krótki tytuł
- **Zgłosił:** …
- **Rodzaj / obszar:** … / …
- **Co powiedział:** „…”
- **Kontekst:** urządzenie, typ gry, sytuacja
- **Status:** nowy
- **Uwagi:** …
```

## Wpisy

### 2026-12-17: suma poza ekranem w tabeli końcowej Finishera na telefonie
- **Zgłosił:** Claude przy wdrażaniu Finishera, wpis na prośbę autora
- **Rodzaj / obszar:** utrudnienie / telefon
- **Co powiedział:** bez cytatu. Przy 3 lub więcej zakończeniach tabela końcowa przewija się w bok i kolumny „Suma” nie widać bez przewinięcia.
- **Kontekst:** telefon w pionie, koniec gry Finisher i strona tej gry otwarta z Historii
- **Status:** nowy
- **Uwagi:** tabela to `TargetGameResultsTable.tsx`, wspólna ze Snajperem, więc ten sam układ jest w obu grach (w Snajperze do sprawdzenia na telefonie). Kolumny idą w kolejności Miejsce, Gracz, po jednej na cel, Suma, a całość siedzi w pudełku `overflow-x-auto`. Przewijanie jest zgodne z planem (`design/plan-snajper.md`, „Telefon i inne rozmiary”), problemem jest to, że wynik, który decyduje o miejscu, stoi na końcu. Kierunek: poniżej `lg` „Suma” zaraz po graczu albo przyklejona do prawej krawędzi (`sticky right-0` z tłem z tokenów), cele dalej się przewijają; od `lg` bez zmian. Do rozstrzygnięcia: który z dwóch wariantów.

### 2026-12-17: przycisk „Potrójne pudło” w Snajperze
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / ekran gry, głos
- **Co powiedział:** „Czemu do gry snajper nie wszedł guzik »triple miss«? który dodaje 3 missy”
- **Kontekst:** ekran gry Snajpera, przyciski „Pudło” (Spacja) i „Trafione …” (Enter)
- **Status:** zrobiony (#210, poza rolloutem na prośbę autora 2026-12-17)
- **Uwagi:** P58 dodał „Potrójne pudło” tylko do treningu „Końcówki”, gdzie to jedna nieudana próba. W Snajperze liczy się każda rzutka, więc przycisk dopisuje bieżącemu graczowi trzy pudła jednym wpisem w logu (`sniper_dart` z `reason = 'triple_miss'`, bez migracji). Rzuca dalej ten sam gracz, jedno „Cofnij” zdejmuje wszystkie trzy, lektor mówi raz „Potrójne pudło!” nagraniami z Końcówek, skrót T. Przycisk stoi pod „Pudło” i jest niższy, żeby duże przyciski zostały na swoich miejscach. Na niskim ekranie laptopa napisy są mniejsze, a kolumna się przewija, zamiast nasuwać przyciski na „Cofnij”.

### 2026-12-16: „Zamknij” w szczegółach gry z Historii wraca na stronę główną
- **Zgłosił:** autor
- **Rodzaj / obszar:** utrudnienie / historia
- **Co powiedział:** „Jak wejdę Historia → Szczegóły i tam kliknę Zamknij, to wraca mnie na home page, a powinno na Historia.”
- **Kontekst:** Historia, link „Szczegóły” przy zakończonej grze
- **Status:** zrobiony (#205 w #208, wdrożony 2026-12-17; P65 w `design/plan-p62-p65.md`; decyzje autora 2026-12-16: „Zamknij” wraca na ekran, z którego otwarto grę, Historia z tym samym filtrem; bez ekranu źródłowego na stronę główną jak dziś)
- **Uwagi:** `MatchHistoryList.tsx` linkuje do `#/matches/:id`, a widoki końca gry (`MatchEndView.tsx` i podobne) mają na sztywno `HOME_HREF = '#/'`. Filtr typu w `HistoryScreen.tsx` jest stanem Reacta, więc ginie przy przejściu.

### 2026-12-16: logo zawsze klikalne, prowadzi na stronę główną
- **Zgłosił:** autor
- **Rodzaj / obszar:** utrudnienie / inne
- **Co powiedział:** „Logo zawsze powinno być klikalne i kierować na homePage.”
- **Kontekst:** każdy ekran z logo
- **Status:** zrobiony (#206 w #208, wdrożony 2026-12-17; P64 w `design/plan-p62-p65.md`; decyzje autora 2026-12-16: wszędzie w aplikacji, czyli menu, ekran gry, telefon jako kamera i TV turnieju; bez publicznych stron dla widzów i ekranu logowania)
- **Uwagi:** znak `AppMark.tsx` to samo SVG bez linku, używane w `AppNav`, `MatchHeader`, `CameraScreen`, `TournamentTvScreen`, `LoginScreen` i `PublicBrand`.

### 2026-12-16: „Wymagane 24” przed pierwszą rzutką, gdy da się zamknąć
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / głos
- **Co powiedział:** „Jak gracz podchodzi do rzutu pierwszego z 3 i jego wynik jest poniżej 120, to może program by czytał: «Wymagane 24» / «Required 24». Tylko przed pierwszym rzutem.”
- **Kontekst:** gry X01, odczyt głosowy na początku tury
- **Status:** zrobiony (#204, #207 w #208, wdrożony 2026-12-17; P62-P63 w `design/plan-p62-p65.md`; decyzje autora 2026-12-16: wszystkie gry X01, czyli Mecz 1v1, Zabawa i Solo 501; każdy wynik do zamknięcia w jednej turze, 2-170 bez 159, 162, 163, 165, 166, 168, 169; komunikat po każdej turze, po „Cofnij” bez powtórki; OG składa nagrany w ElevenLabs wstęp „Wymagane...” (wersja 3) ze swoim nagraniem liczby)
- **Uwagi:** dziś głos czyta tylko to, co już się stało: sumę tury, bust, wygraną (`announcementFor` w `packages/audio/src/announcement.ts`, wyzwalane zdarzeniami silnika). Zdarzenie `turn_completed` ma `remaining` gracza, który właśnie rzucał, ale nie ma informacji, kto rzuca następny i ile mu zostało, a zasada „zdarzenia audio z silnika” wymaga, żeby wiedział o tym silnik (np. nowe zdarzenie `turn_started` z `playerId` i `remaining` albo pole w istniejącym zdarzeniu). Kierunek: po odczycie sumy tury (albo busta, albo zamknięcia lega u innego gracza w Zabawie) dołożyć drugą część komunikatu „Wymagane N” dla następnego gracza, gdy jego wynik jest w zakresie. Na starcie lega komunikatu nie ma, bo wynik startowy jest powyżej 170. Do ustalenia w planie: czy po „Cofnij” komunikat ma paść ponownie; czy w Solo 501 czytać go po każdej turze (ten sam gracz). Nagrania z ElevenLabs (2026-12-16, eleven_v4, bez tagów nastroju, bo klipy liczb `scores/N.mp3` mają nastrój zależny od sumy i nie pasują): pełne zdania `required/N.mp3` dla pl-m, pl-f („Wymagane dwadzieścia cztery.”), en-m, en-f („Required twenty-four.”), po 162 na lektora, oraz trzy wersje wstępu `og/required_prefix_{1,2,3}.mp3` głosem pl-m (Adam) dla OG do wyboru; leżą w `spikes/voice/out/samples/required/` w głównej kopii roboczej (poza gitem).

### 2026-12-14: Snajper: zmiana kolejności graczy i pól w trakcie gry
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** pomysł / ekran gry
- **Co powiedział:** „dobrze by było, żeby można było ręcznie sobie zmieniać kolejność graczy z menu po lewej stronie pod napisem Snajper. I graczy i co celujemy.”
- **Kontekst:** ekran gry Snajpera od `lg`, lewa kolumna pod nagłówkiem „Snajper”: pasek pól (`SniperFieldBar.tsx`) i kolejka pola (`SniperQueue.tsx`)
- **Status:** zrobiony (#200, #201, #198 w #202, wdrożony 2026-12-16; P59-P61 w `design/plan-p58-p61.md`; decyzje autora 2026-12-15: tylko niezaczęci gracze i pola, nowa kolejność graczy do końca gry, strzałki ↑↓, także w kreatorze)
- **Uwagi:** dziś obie kolejności ustala kreator i nie da się ich zmienić w trakcie: gracze rzucają w kolejności wyboru, pola w kolejności wyboru (`SniperConfig` w `packages/engine/src/sniper.ts`: `playerIds` i `targets`; serwer zapisuje pola w `matches.sniper_targets`). Silnik przechodzi po stałych indeksach (`playerIndex`, `targetIndex`), a stan wynika z odtworzenia kroków `dart`/`skip`. Kierunek: przeciąganie albo strzałki góra/dół w kolejce graczy i na pasku pól, zapisane jako nowe zdarzenie w logu (np. `sniper_reordered` z nową kolejnością graczy albo pól), które silnik uwzględnia przy odtwarzaniu, z obsługą Cofnij; na telefonie te same listy są pod przyciskami. Do rozstrzygnięcia: czy zmieniać można tylko graczy, którzy jeszcze nie rzucali w bieżącym polu, i tylko pola jeszcze nie zaczęte (rozegranych nie ruszamy); czy zmiana kolejności graczy dotyczy też kolejnych pól, czy tylko bieżącego; czy pozwolić na to tylko przed pierwszą rzutką gry (wtedy prościej: ekran startowy zamiast zdarzeń w trakcie); czy podobnie w kreatorze dać przestawianie wybranych pól i graczy bez odznaczania.

### 2026-12-14: przycisk „Potrójne pudło” w treningu końcówek
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** pomysł / ekran gry, głos
- **Co powiedział:** „do treningu końcówek potrzebujemy dodać jeden guzik, triple pudło. […] Potrójne pudło! Coś w tym stylu.”
- **Kontekst:** trening „Końcówki” (`practiceMode: 'checkouts'`), ekran gry z przyciskami „Nie udało się” (0), „Udało się” (Enter albo 1) i „Nowa końcówka” (N)
- **Status:** zrobiony (#199 w #202, wdrożony 2026-12-16; P58 w `design/plan-p58-p61.md`; decyzje autora 2026-12-15: liczy się jak „Nie udało się”, na ekranie bez śladu, tylko głos z dwoma nagraniami na zmianę, bez efektu, skrót T)
- **Uwagi:** przyciski są w `CheckoutPracticePanel.tsx` (siatka 2 kolumn: „Nie udało się” i „Udało się”, pod nią „Nowa końcówka” i „Cofnij”). Próba to krok silnika `{ type: 'attempt', success }` w `packages/engine/src/checkouts.ts`, w logu `checkout_attempt` (`packages/server/src/db/database.ts`); ostatnie próby i podsumowanie (`CheckoutPracticeSummary.tsx`) znają tylko udane i nieudane. Trening końcówek nie ma dziś żadnego głosu. Kierunek: trzeci przycisk „Potrójne pudło” (żadna z 3 lotek nie trafiła w cel), zapisany jako nieudana próba z oznaczeniem potrójnego pudła (np. `tripleMiss: true` w kroku i w logu), z własnym skrótem klawiszowym i odczytem lektora „Potrójne pudło!”. Próbne nagrania ElevenLabs zrobione 2026-12-14 (po 2 warianty na lektora: pl „[excited]/[laughs] Potrójne pudło!”, en „Triple miss!”) leżą w `spikes/voice/out/samples/triple-miss/` w głównej kopii roboczej (poza gitem); docelowo klip `events/checkout_triple_miss_N.mp3` dla pl-m, pl-f, en-m, en-f, a OG przez syntezator (`clip: null`), jak w Snajperze. Do rozstrzygnięcia: co dokładnie znaczy „potrójne pudło” (3 lotki poza celem końcówki czy 3 lotki poza tarczą); czy liczy się jako zwykła nieudana próba w skuteczności; czy pokazać liczbę potrójnych pudeł w podsumowaniu i na liście ostatnich prób; skrót klawiszowy (np. T albo 3); czy dorzucić efekt dźwiękowy.

### 2026-11-27: przebieg meczu w tabeli tur na podsumowaniu
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / podsumowanie meczu
- **Co powiedział:** „w podsumowaniu meczu fajnie by było mieć opcję też zobaczyć przebieg meczu w tabeli takiej samej jak podczas gry. Może być obok wykresu”
- **Kontekst:** ekran końca meczu 1v1 i zabawy (`MatchEndView.tsx`), obok wykresu przebiegu lega
- **Status:** zrobiony (PR #150, poza rolloutem na prośbę autora; z wyborem lega, który przełącza wykres i tabelę)
- **Uwagi:** tabela z gry to `TurnHistory.tsx` (w panelu `LegInfo.tsx`), zasilana przez `state.legTurns`, czyli tury bieżącego lega ze stanu gry. Podsumowanie pokazuje dziś tylko wykres ostatniego lega (`ScoreProgressChart` z `summary.lastLegProgress`). Kierunek: ta sama tabela na podsumowaniu obok wykresu, od `lg` w jednym rzędzie, poniżej pod wykresem. Dla ostatniego lega dane są już w stanie gry; wcześniejsze legi meczu 1v1 daje `GET /matches/:id/legs` (`useMatchLegs`, używane na stronie meczu turniejowego), więc da się dodać wybór lega bez zmian na serwerze. Do rozstrzygnięcia: tylko ostatni leg czy wybór lega (wtedy wykres powinien iść za wyborem, a serwer daje dziś postęp tylko ostatniego lega); czy tabela ma być widoczna od razu, czy pod przyciskiem.

### 2026-11-27: wyłączanie podpowiedzi zamknięcia w ustawieniach
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** pomysł / ekran gry, ustawienia
- **Co powiedział:** gracze „chcieliby mieć opcję w ustawieniach, żeby można było wyłączyć podpowiedzi w trakcie gry”
- **Kontekst:** ekran gry, karta zamknięcia pod klawiaturą; ekran „Ustawienia”
- **Status:** zrobiony (PR #149, poza rolloutem na prośbę autora)
- **Uwagi:** podpowiedź to karta zamknięcia (`CheckoutCard.tsx`, trasa z `game/checkout-route.ts`) i skrót Enter w `Keypad.tsx`, który wpisuje pierwszą rzutkę trasy. Kierunek: przełącznik „Podpowiedzi zamknięcia” w nowej sekcji „Gra” na ekranie „Ustawienia”, zapis na urządzeniu jak układ klawiatury (`autoscore.checkoutHints`), domyślnie włączony. Wyłączony chowa kartę i skrót Enter na ekranie gry. Bez zmian zostają widok TV, trening końcówek i najczęstsze trafienia przy klawiaturze. Do potwierdzenia z graczami, czy chodziło też o najczęstsze trafienia.

### 2026-11-27: więcej kafelków w rankingu statystyk: T19, T18, T5, T1, double, najdłuższy leg
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / statystyki
- **Co powiedział:** „dodajemy jeszcze więcej statystyk na główną stronę: 1. ilość rzuconych T19, T18, T5, T1. 2. Procent skuteczności na double. 3. mamy najkrótszy leg, to teraz dodaj najdłuższy wygrany leg”
- **Kontekst:** ekran „Statystyki”, ranking z kafelkami rekordów (R12)
- **Status:** zrobiony (PR #148, poza rolloutem na prośbę autora)
- **Uwagi:** kafelki biorą listy ze `StatsRankings` (`packages/schema/src/stats.ts`), liczone w `packages/server/src/stats/rankings.ts` z sum z `tally.ts`; front to `RankingBoard.tsx`. Decyzje autora 2026-11-27: cztery osobne kafelki trafień (jak T20, bez graczy z 0 trafień); skuteczność na double od 10 rzutek na double w filtrze i okresie (`MIN_DOUBLE_ATTEMPTS_FOR_RANKING`); zmiana tylko w rankingu, strona gracza bez zmian. Najdłuższy wygrany leg liczy te same legi co najkrótszy (wygrane legi meczów, zamknięcia w zabawie i Solo 501).

### 2026-11-26: okresy w statystykach: 7 dni zamiast kwartału
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / statystyki
- **Co powiedział:** „w statystykach zamieniłbym 30 dni, kwartał, all time na 7 dni, 30 dni, all time”
- **Kontekst:** ekran „Statystyki”, filtr okresu z R11 i R14
- **Status:** zrobiony (PR #146, poza rolloutem na prośbę autora)
- **Uwagi:** okresy są w `StatsPeriod` w `packages/schema/src/stats.ts` (`30d`, `90d`, `all`) i w `STATS_PERIOD_DAYS`; przyciski w `StatsScreen.tsx`, opisy w `i18n/pl.ts` („Kwartał”, „z ostatniego kwartału”). Kierunek: `7d` w miejsce `90d` w kontrakcie, na serwerze i we froncie, kolejność przycisków „7 dni / 30 dni / Cały czas”. Wybrany okres jest zapamiętywany na urządzeniu (`readStatsPeriod`), więc zapisane `90d` musi wrócić do domyślnego. Domyślny okres zostaje „Cały czas”.

### 2026-11-16: karta zakończenia za mała na dużych ekranach
- **Zgłosił:** autor
- **Rodzaj / obszar:** utrudnienie / ekran gry
- **Co powiedział:** „Na dużych ekranach »zakończenie« jest niepotrzebnie małe, bo jest miejsce nad nim. Pytanie, czy można zrobić je dynamicznie, tak żeby wykorzystywało całe wolne miejsce?”
- **Kontekst:** monitor około 2560×1250, zabawa 4 graczy; zrzut w `feedback_img/` (lokalnie, poza repo)
- **Status:** zrobiony (Q18, PR #115)
- **Uwagi:** koło klawiatury ma górny limit 600 px (`clamp(…, 600px)` w `Keypad.tsx`), a karta zamknięcia stałe 80 px (`CheckoutCard.tsx`, rząd `auto` w siatce `GameScreen.tsx`), więc na wysokim ekranie między klawiaturą a kartą zostaje około 230 px pustego miejsca. Kierunek: od `lg` karta bierze całą wolną wysokość pod klawiaturą (rząd `1fr`, minimum 80 px), a rozmiar trasy rośnie z wysokością karty przez jednostki kontenera, z górnym limitem. Karta rośnie wszędzie, gdzie jest wolne miejsce, także na 1280×800 i 1024×768 (decyzja autora 2026-11-16); 80 px zostaje tam, gdzie miejsca nie ma.

### 2026-11-15: filtr statystyk po czasie
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / statystyki
- **Co powiedział:** „Statystyki powinny dostać też filtr po czasie, na przykład: ostatnie 30 dni, ostatni kwartał, all time, myślę, że takie 3 wystarczą. Popraw API, jeśli nie można pobierać danych w taki sposób.”
- **Kontekst:** ekran „Statystyki” po redesignie
- **Status:** zrobiony (R11 i R14, PR #94 i #97)
- **Uwagi:** API statystyk przyjmuje dziś tylko `type`, więc dochodzi parametr `period` (`30d`, `90d`, `all`). Założenie: kwartał to ostatnie 90 dni, a gra należy do okresu według daty utworzenia.

### 2026-11-15: win rate i trafienia T20 w rankingach
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / statystyki
- **Co powiedział:** „Do tej scrollowalnej części dodajemy co najmniej dwie statystyki: WinRate oraz ilość rzuconych triple 60.”
- **Kontekst:** ekran „Statystyki”, kafelki rankingów
- **Status:** zrobiony (R12 i R13, PR #95 i #96)
- **Uwagi:** „triple 60” to trafienie T20. Win rate liczony z ukończonych meczów 1v1 i zabaw, w rankingu od 3 gier.

### 2026-11-15: przewijana prawa kolumna statystyk
- **Zgłosił:** autor
- **Rodzaj / obszar:** utrudnienie / statystyki
- **Co powiedział:** „Prawa strona z mniejszymi tabelami powinna być scrollowalna.”
- **Kontekst:** ekran „Statystyki”, kafelki rankingów w siatce 2×2
- **Status:** zrobiony (R13, PR #96)
- **Uwagi:** siatka `sm:grid-rows-2` w `RankingBoard.tsx` wciska cztery kafelki w wysokość ekranu, więc kolejne się nie mieszczą.

### 2026-11-10: czas trwania meczu w podsumowaniu
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / statystyki
- **Co powiedział:** „Do podsumowania meczu dodaj długość jego trwania”
- **Kontekst:** ekran końca meczu 1v1 i podsumowanie zabawy
- **Status:** zrobiony (P57, PR #78, `design/plan-p55-p57.md`; decyzja autora 2026-11-10: czas gry wyraźniej w karcie wyniku oraz czas każdego lega na liście legów)
- **Uwagi:** czas gry już jest (P39), ale tylko małym drukiem w linii ustawień pod wynikiem („301 · Double-out · Best of 1 · Czas gry 9:07”, `setupLine` w `MatchEndView.tsx`) i jako zwykła linia w `MatchSummaryPanel.tsx`. Czasu legów nie ma: `MatchSummaryLeg` (`packages/schema/src/stats.ts`) nie ma pola czasu, a `tallyGame` (`packages/server/src/stats/tally.ts`) liczy ze zdarzeń bez czasu. Kierunek: `durationMs` lega liczone w serwerze z `receivedAt` rzutek minus przerwy, jak zegar lega z P39 (`closedPauses`, `pausedSince` w `replay.ts`); czas gry jako osobny element w karcie zwycięzcy.

### 2026-11-10: dokładniejsze wykresy, zwłaszcza oś lotek
- **Zgłosił:** autor
- **Rodzaj / obszar:** utrudnienie / statystyki
- **Co powiedział:** „Wykresy dokładniejsze, zwłaszcza pozioma z ilością lotek w podsumowaniu meczu”
- **Kontekst:** wykres „Zejście z wyniku” na ekranie końca meczu, też „Forma” na karcie gracza
- **Status:** zrobiony (P56, PR #79, `design/plan-p55-p57.md`; decyzja autora 2026-11-10: siatka co turę na osi lotek, co 50 lub 100 punktów na osi wyniku, bez podglądu punktu)
- **Uwagi:** `ScoreProgressChart.tsx` podpisuje oś poziomą tylko „0 · Lotki · max”, a pionową „wynik startowy · Pozostało · 0”; siatka to dwie linie (góra i dół). `FormChart.tsx` ma na osi tylko min i max średniej. Kierunek: linie i podpisy liczone czystymi funkcjami w `score-progress-chart.ts` i `form-chart.ts`, podpisy w HTML poza SVG (przez `preserveAspectRatio="none"`).

### 2026-11-10: większe proponowane zakończenie
- **Zgłosił:** autor
- **Rodzaj / obszar:** utrudnienie / ekran gry
- **Co powiedział:** „Proponowane zakończenia tak ok. 15-20% większe”
- **Kontekst:** karta zamknięcia na ekranie gry
- **Status:** zrobiony (P55, PR #77, `design/plan-p55-p57.md`; decyzja autora 2026-11-10: wspólny chip rośnie w grze i w treningu „Końcówki”)
- **Uwagi:** chip trasy `ROUTE_CHIP` w `TurnPanel.tsx` ma `clamp(28px,8cqi,44px)` i jest wspólny z `CheckoutPracticePanel.tsx`. Kierunek: około +18% (`clamp(33px,9.5cqi,52px)`), karta od `lg` zostaje przy `lg:h-20`, więc klawiatura się nie przesuwa (P31).

### 2026-10-29: „Brak odczytu” zamiast „Potwierdź Miss” dla rzutki z kamery bez odczytu
- **Zgłosił:** autor (z pytania recenzenta briefu C8)
- **Rodzaj / obszar:** utrudnienie / ekran gry
- **Co powiedział:** (bez cytatu; autor wybrał wariant „OK do C7, poprawka frontu później”)
- **Kontekst:** etap 2, kamera z detektorem bazowym z C3, zanim wejdzie detektor z C7
- **Status:** nowy
- **Uwagi:** detektor bazowy nie odczytuje segmentu, więc każda rzutka z kamery przychodzi jako `pending` z odczytem 0×0 (`confidence` 0, bez kandydatów). Panel z C5 (`PendingThrowPanel`) pokazuje wtedy „Odczyt: Miss” i główny przycisk „Potwierdź Miss”, więc jedno dotknięcie zapisuje pudło za lotkę, która pewnie trafiła. Kierunek: przy `confidence` 0 i braku kandydatów pokazać „Brak odczytu” (ikona i tekst), bez przycisku potwierdzenia, tylko poprawka z klawiatury. Powiązane: przy `AUTOSCORE_PENDING_CONFIDENCE=0` takie odczyty liczyłyby się od razu jako miss, więc serwer mógłby zawsze traktować rzutkę z kamery bez odczytu jako `pending`.

### 2026-10-28: zakładka „Overall” ze statystykami wszystkich graczy razem
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** pomysł / statystyki
- **Co powiedział:** „W settingsach nowa zakładka overall. I tam liczba lotek całkowita, średnia z 3 całkowita. I może statystyki kto jest powyżej, a kto poniżej”
- **Kontekst:** podsumowanie wszystkich gier, nie jednego gracza
- **Status:** zrobiony (P53, PR #64)
- **Uwagi:** dziś ranking (`#/stats`, `buildRankings` w `packages/server/src/stats/rankings.ts`, `StatsRankings` w `packages/schema/src/stats.ts`) ma już łączną liczbę gier i legów oraz średnią na 3 rzutki każdego gracza (z ukończonych legów, ranking od `MIN_LEGS_FOR_AVERAGE` legów, filtr po typie gry). Brakuje łącznej liczby lotek, łącznej średniej wszystkich graczy i porównania z nią. Kierunek: serwer liczy z tej samej tabeli rzutek (zasada: statystyki z rzutek, nie z liczników) i tym samym filtrem `countsToStats` oraz typem gry; front pokazuje zakładkę z kafelkami i listą graczy podzieloną na „powyżej średniej” i „poniżej średniej”, z różnicą (np. „+4,2”) pokazaną liczbą i znakiem, a nie samym kolorem. Propozycje Claude do tej zakładki: łączne punkty, gry i legi; łączna liczba 180, 140+, 100+ i 60+; łączny % doubli; najczęstsze trafienie wszystkich graczy (jest już `buildFrequentHits` dla jednego gracza w `frequent-hits.ts`); rekordy wszech czasów (najwyższe zakończenie, najkrótszy leg, najwyższa tura) w skrócie z linkiem do rankingu; gracz z największą liczbą lotek („najbardziej zapracowany”); wykres łącznej średniej w czasie (wzór `FormChart`). Decyzje autora 2026-10-28: zakładka „Overall” na ekranie Statystyki, na prawo od „Trening” w przełączniku typu gier (Wszystkie / Mecze 1v1 / Zabawa / Trening / Overall; w zgłoszeniu „settingsy” oznaczały ten przełącznik); średnia ogólna to średnia ze średnich graczy (każdy gracz waży tyle samo); do porównania powyżej/poniżej wchodzą wszyscy gracze, także poniżej progu legów rankingu; na razie z propozycji Claude tylko liczba lotek każdego gracza. Do potwierdzenia przy planowaniu: Overall liczy wszystkie gry wliczane do statystyk razem (jak „Wszystkie”, bez Free run), a gracz bez ukończonego lega nie ma średniej i nie wchodzi do porównania. Decyzja autora 2026-10-28 przy briefie: średnie i różnice z dwoma miejscami po przecinku, jak w rankingu (`formatAverage`).

### 2026-10-28: wyłączanie komentarzy do tury za zero w ustawieniach
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / głos
- **Co powiedział:** „Zmiana w wymaganiach. Komunikaty przy wynikach 0 z trzech lotek w każdym trybie gry powinny mieć opcję wyłączenia ich w settingsach”
- **Kontekst:** wszystkie typy gier, w których czytana jest suma tury
- **Status:** zrobiony (P52, PR #62)
- **Uwagi:** zmiana wymagań względem P51 (PR #59), który miał w „Poza zakresem” „ustawienie wyłączające same komentarze”. Dziś komentarz dokleja `announcementFor` w `packages/audio/src/announcement.ts` (warunek `main.kind === 'score'` i suma 0, losowo `zero_1`/`zero_2`), bez żadnego przełącznika; da się go uciszyć tylko wyłączając cały głos. Kierunek: nowy przełącznik „Komentarze do zera” w sekcji dźwięku na ekranie „Ustawienia” (`SettingsScreen.tsx`, obok `VoiceToggle` i `EffectsToggle`), zapis per urządzenie w localStorage jak głos i efekty (`use-announcer.ts`, np. klucz `autoscore.zeroComments`), a `announcementFor` dostaje opcję pomijającą komentarz. Suma 0 i osiągnięcia czytane dalej. Decyzje autora 2026-10-28: komentarze domyślnie wyłączone (brak wpisu w localStorage oznacza wyłączone, inaczej niż przy głosie i efektach); przy wyłączonym głosie przełącznik jest nieaktywny.

### 2026-10-26: śmieszny komentarz do tury za zero
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / głos
- **Co powiedział:** „A jakieś 2-3 śmieszne komentarze do wyniku zero?”
- **Kontekst:** odczyt wyniku po turze
- **Status:** zrobiony (P51 PR #59, `design/plan-p48-p51.md`)
- **Uwagi:** dziś po turze gra tylko nagranie sumy (`scores/<suma>.mp3`), żarty mają tylko nagrania busta (`events/bust_1..3.mp3`, `packages/audio/src/announcement.ts`). Autor nagrał dwa komentarze w ElevenLabs (`events/zero_1.mp3`, 6,1 s, i `events/zero_2.mp3`, 4,9 s, w `packages/web/public/audio/pl/`). Decyzje autora 2026-10-26: po sumie 0 gra losowo jeden z komentarzy, przy każdej takiej turze (nie przy buście); najpierw suma, potem komentarz, potem ewentualne osiągnięcia; nagrania zostają w obecnej długości. Nagrania do 100, 120, 140 i 180 okazały się nagraniami pierwszych razy i należą do wpisu o osiągnięciach.

### 2026-10-26: osiągnięcia, np. rekord życiowy z 3 lotek
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** pomysł / ekran gry
- **Co powiedział:** „Przydałyby się osiągnięcia. Czyli podczas gry jak gracz rzuci swoją życiową wartość z 3 rzutów”
- **Kontekst:** w trakcie gry
- **Status:** zrobiony (P50 PR #57, P51 PR #59, `design/plan-p48-p51.md`)
- **Uwagi:** dziś najwyższa tura, najwyższy checkout i najlepszy leg są liczone tylko w statystykach, po fakcie (`packages/server/src/stats/tally.ts`, `rankings.ts`); w trakcie gry nic nie porównuje wyniku z rekordem gracza. Kierunek: serwer wykrywa osiągnięcia przy zamknięciu tury i lega i wysyła je na żywo (P50), ekran gry pokazuje komunikat z ikoną i tekstem, a głos czyta nagranie po odczycie wartości (P51). Silnik bez zmian. Osiągnięcia w paczce (autor, 2026-10-26): rekord tury z 3 lotek, rekord checkoutu, najkrótszy leg, najdłuższy leg („trochę złośliwości się przyda”), pierwsze 100+, 120+, 140+ i 180. Nagrania autora z ElevenLabs w `packages/web/public/audio/pl/events/` (`achievement_*.mp3`, `first_*.mp3`). Decyzje autora 2026-10-26: tylko mecze 1v1 i tylko profile (goście bez osiągnięć); od drugiej gry profilu, także pierwsze razy; najdłuższy leg z każdego lega gracza, także przegranego; najpierw wartość, potem komentarz do zera, potem osiągnięcia, wszystko po kolei; nagrania w obecnej długości. Odłożone: rekord średniej w legu i Bull na zamknięcie (brak nagrań). Na później: seria wygranych meczów, licznik meczów (10, 50, 100), seria udanych prób w treningu końcówek.

### 2026-10-26: powtórka tej samej końcówki po nieudanej próbie
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / inne (trening końcówek)
- **Co powiedział:** „Chcę kilka razy próbować jedną końcówkę. Czyli fail, niech nie losuje nowej. Nowa to 3 opcja poniżej”
- **Kontekst:** trening „Końcówki”, po nieudanej próbie
- **Status:** zrobiony (P49 PR #58, `design/plan-p48-p51.md`)
- **Uwagi:** dziś każda próba, udana czy nie, losuje nowy cel: `applyCheckoutAttempt` w `packages/engine/src/checkouts.ts` zawsze woła `nextCheckoutTarget`. Kierunek: po „Nie udało się” cel zostaje, a losowanie nowego idzie do osobnego, trzeciego przycisku pod dwoma obecnymi (`CheckoutActions` w `packages/web/src/components/CheckoutPracticePanel.tsx`). „Nowa końcówka” bez próby to nowe zdarzenie w logu (pominięcie), żeby odtworzenie dawało ten sam cel. Decyzje autora 2026-10-26: po „Udało się” losuje się nowa końcówka, po „Nie udało się” zostaje ta sama; „Nowa końcówka” (skrót N) nie liczy się do licznika prób, Cofnij cofa też ją; stare sesje odtwarzają się jak dziś.

### 2026-10-26: brak efektu kliknięcia w treningu końcówek
- **Zgłosił:** autor
- **Rodzaj / obszar:** utrudnienie / inne (trening końcówek)
- **Co powiedział:** „Brakuje efektu kliknięcia w treningu końcówek”
- **Kontekst:** trening „Końcówki”, przyciski wyniku próby
- **Status:** zrobiony (P48 PR #56, `design/plan-p48-p51.md`)
- **Uwagi:** przyciski „Udało się”, „Nie udało się” i „Cofnij” w `CheckoutActions` (`packages/web/src/components/CheckoutPracticePanel.tsx`) to zwykłe `<button>` bez stanu wciśnięcia i bez mignięcia, a klawiatura ekranu gry ma oba (`KeypadKey` z `flashOnPress`, P22). Kierunek: ten sam efekt wciśnięcia co na klawiaturze, z tokenów motywu.

### 2026-10-26: trening „Końcówki”
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / kreator
- **Co powiedział:** „W sekcji nowa gra, trening, przygotuj nowy tryb gry: końcówki. I tam powinna się losować końcówka lega w dwóch przedziałach: 0-50 i 51-100. I podczas treningu zaznaczam, czy mi się udało, czy nie. Jest to trening per osoba”
- **Kontekst:** kreator gry, trening jednego gracza
- **Status:** zrobiony (P46 PR #53, P47 PR #54, `design/plan-p46-p47.md`)
- **Uwagi:** dziś trening ma tylko Free run i Solo 501 (`PracticeMode` w `packages/schema/src/match.ts`). Silnik nie losuje, więc serwer losuje ziarno przy tworzeniu gry, a silnik wylicza z niego kolejne końcówki deterministycznie (ta sama końcówka po odświeżeniu i na drugim ekranie). Wynik próby to nowe zdarzenie w logu. Decyzje autora 2026-10-26: przedział wybierany w kreatorze (2-50 albo 51-100, od 2, bo 0 i 1 nie da się zamknąć); jedna tura (3 lotki) na końcówkę, bez wpisywania lotek; przyciski „Udało się” i „Nie udało się”; sesja bez limitu do „Zakończ trening”, z licznikiem prób i procentem udanych; nie wchodzi do statystyk X01.

### 2026-10-26: wykres zejścia z wyniku na podsumowaniu gry
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / statystyki
- **Co powiedział:** „Nowy wykres na widoku zakończonej gry/podsumowanie. Pod Leg 1 wykres, na którym są stan punktów, a na poziomej ilość lotek. Chcę zobaczyć, jak szybko schodzimy z wyniku”
- **Kontekst:** podsumowanie zakończonej gry, pod kartą lega („Leg 1”)
- **Status:** zrobiony (P45, PR #51, `design/plan-p45.md`)
- **Uwagi:** dziś zakończony mecz 1v1 pokazuje `MatchEndView` (`packages/web/src/components/MatchEndView.tsx`) z kartami legów (`LegCards`), a zakończona zabawa `MatchSummaryPanel`. Oba biorą dane z `GET /matches/:id/summary` (`MatchSummary` w `packages/schema/src/stats.ts`, liczone w `packages/server/src/stats-service.ts` i `stats/tally.ts` ze zdarzeń domenowych). Podsumowanie nie ma przebiegu wyniku. Kierunek: `MatchSummary` rozszerzone o przebieg ostatniego lega (wynik każdego gracza po każdej lotce, z oznaczeniem bustu), liczony na serwerze przez odtworzenie zdarzeń, i wykres SVG na froncie bez nowej biblioteki (wzór: `FormChart`). Zakończona gra otwarta z Historii trafia do tych samych widoków. Decyzje autora 2026-10-26: wszyscy gracze lega na jednym wykresie, każdy swoją linią (kolor awatara plus legenda z imieniem); oś pionowa to pozostały wynik, oś pozioma to dokładna liczba lotek, punkt po każdej lotce; przy buście linia wraca do wyniku sprzed tury, ze znacznikiem „Bust”; wykres tylko dla ostatniego lega; mecz 1v1 i zabawa tak, trening (Solo 501 i Free run) bez wykresu. Opis także w `auto-score-dart-pomysly.md` (sekcja „Wykres zejścia z wyniku na podsumowaniu gry”).

### 2026-10-22: podpowiedź zamknięcia z T1 zamiast pojedynczej 3
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** utrudnienie / ekran gry
- **Co powiedział:** „co do zakończeń: jak mam 43 punkty do końca, to nie pokazuj T1 D20, tylko 3 + D20”
- **Kontekst:** panel zamknięcia na ekranie gry (np. 43 do końca, początek tury)
- **Status:** zrobiony (P44, PR #49, `design/plan-p43-p44.md`; decyzja autora 2026-10-22: przegląd wszystkich tras według jawnych reguł)
- **Uwagi:** przyczyna w kodzie: `suggestCheckout` (`packages/web/src/game/checkout.ts`) bierze pierwszą pasującą rzutkę przygotowującą z listy `SETUP`, a ta zaczyna się od trebli (T20…T1), dopiero potem są single. Gdy przygotowanie to wielokrotność 3 do 18, wygrywa mała trebla zamiast singla o tej samej wartości. Dotyczy 19 wyników: 7 (T1 D2), 11, 15, 19, 23, 27, 35 (T1 z D4…D16), 43-58 co 3 (T1…T6 D20) i 103-118 co 3 (T20 T1…T6 D20). Kierunek poprawki: rzutka przygotowująca o wartości do 20 to singiel (43 → 3 D20, 46 → 6 D20, 106 → T20 6 D20), trebla tylko powyżej 20; reszta tras bez zmian. Panel i Enter (P34) korzystają z tej samej trasy (`checkoutRoute`), więc zmiana obejmie oba. Singiel już dziś wyświetla się jako sama liczba („3”), bez „S”. Decyzja autora 2026-10-22: „3 + D20” to tylko przykładowy zapis, wygląd panelu zostaje bez zmian (osobne kafelki, singiel jako sama liczba); zmienia się tylko wybór rzutki przygotowującej. Decyzja autora 2026-10-22: przeglądamy wszystkie trasy według jawnych reguł (plan P44).

### 2026-10-22: przewijanie karty gracza działa tylko nad danymi
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** błąd / statystyki
- **Co powiedział:** „W szczegółach statystyk dla jednej osoby scroll działa tylko, jak masz kursor nad danymi. Popraw tak, żeby działał nie ważne, gdzie jest”
- **Kontekst:** karta gracza (`#/stats/:id`), monitor lub laptop z myszą, kursor na pustym marginesie obok kolumny z danymi
- **Status:** zrobiony (P43, PR #48, `design/plan-p43-p44.md`)
- **Uwagi:** przyczyna w kodzie: na karcie gracza przewija się `<main>` z `mx-auto max-w-4xl overflow-auto` (`PlayerCard` w `packages/web/src/screens/StatsScreen.tsx`), czyli tylko wyśrodkowana kolumna o szerokości 896 px. Kółko myszy nad pustymi marginesami po bokach nic nie przewija. Kierunek poprawki: `<main>` na całą szerokość pod paskiem nawigacji jako element przewijany (`flex-1 overflow-auto`), a w nim wyśrodkowana kolumna `mx-auto max-w-4xl` z dotychczasowymi odstępami. Testy do dopasowania: „scales the player card…” w `StatsScreen.test.tsx` sprawdza odstępy na `<main>`. Ranking (`#/stats`) i Historia mają `<main>` na całą szerokość, więc ich to nie dotyczy.

### 2026-10-22: zniknęła opcja porzucenia partii
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** błąd / ekran gry
- **Co powiedział:** „zniknęła opcja porzucenia partii, albo nie możemy jej znaleźć”
- **Kontekst:** ekran gry w trakcie meczu, po zmianie domyślnych ustawień na 301 i best of 1 (P32)
- **Status:** zrobiony (P41, PR #45, `design/plan-p41-p42.md`; decyzje autora 2026-10-22: porzucenie meczu i zabawy od startu gry, także przed pierwszą rzutką; trening (Free run i Solo 501) tylko z „Zakończ trening”; porzucona gra bez ukończonego lega nie liczy się do statystyk; na telefonie przycisk zostaje w menu, a porzucić grę można też z ekranu Historia)
- **Uwagi:** przycisk „Porzuć mecz” istnieje, ale pokazuje się tylko po co najmniej jednym ukończonym legu (`canAbandon` w `packages/web/src/game/can-abandon.ts`, reguła od P10): w meczu 1v1 przy `legIndex >= 1`, w zabawie gdy ktoś zajął już miejsce, w treningu nigdy. Od P32 mecz domyślnie ma best of 1, więc jedyny leg kończy mecz i w meczu 1v1 przycisk w praktyce nie pojawia się wcale. Ta sama reguła ukrywa ikonę porzucenia na liście niedokończonych gier na ekranie startowym (`UnfinishedGames.tsx`). Dodatkowo poniżej `lg` przycisk jest schowany w menu gry (ikona ☰ w `MatchHeader.tsx`), więc na telefonie i tablecie w pionie łatwo go przeoczyć. Serwer porzucenia nie ogranicza (komentarz w `can-abandon.ts`). Decyzja autora 2026-10-22: porzucenie od pierwszej rzutki w każdym typie gry, także w treningu (gra bez ukończonego lega też może trafić do porzuconych). Zmiana w `canAbandon` (front) i w testach, serwer już na to pozwala. Do ustalenia przy planowaniu: czy przed pierwszą rzutką też (dziś pusta gra zostaje na liście do dokończenia); jak porzucenie ma się do „Zakończ trening” w Free run (dwa przyciski czy jeden); czy porzucona gra bez ukończonego lega liczy się do statystyk (dziś przerwany leg porzuconego meczu nie wchodzi do średniej ani rankingu). Decyzja autora 2026-10-22 (telefon): „Porzuć mecz” nie wychodzi z menu gry; zamiast tego porzucenie ma być dostępne także z ekranu Historia (dziś `HistoryScreen.tsx` go nie ma, jest tylko ikona na liście niedokończonych gier na ekranie startowym), z tym samym oknem `AbandonDialog`.

### 2026-10-22: więcej niż top 3 w kafelkach rankingu statystyk
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / statystyki
- **Co powiedział:** „zobacz jeszcze, czy to celowo w statystykach pokazujemy top 3? Bo jeśli tak, zwiększyłbym to do top 5 albo nawet 10. Jak się nie zmieści, to dodałbym scrolla”
- **Kontekst:** ekran statystyk, ranking (kafelki obok listy średnich)
- **Status:** zrobiony (P42, PR #44, `design/plan-p41-p42.md`; decyzja autora 2026-10-22: top 5, przewijanie w kafelku jak dziś tylko od `xl`, bez wyróżnienia podium, próg „za mało graczy” zostaje na 3)
- **Uwagi:** tak, celowo: top 3 jest od pierwszej wersji ekranu statystyk (P10, makieta motywu A, `design/mockups/theme-a-stats.png`) i potem potwierdzone w `design/stats-highest-turn.md` („Ranking top 3”). Dotyczy tylko czterech kafelków: najlepsza średnia lega, najwyższe zakończenie, najkrótszy leg, najwyższa tura. Lista średnich po lewej pokazuje już wszystkich graczy z przewijaniem. Limit jest w serwerze (`const TOP = 3` w `packages/server/src/stats/rankings.ts`, remisy dzielą miejsce, więc wpisów może być więcej niż 3), schema go nie ogranicza. Front ma przewijanie w kafelku tylko od `xl` (`xl:overflow-y-auto` w `RankingBoard.tsx`), a komunikat „za mało graczy” pokazuje się przy mniej niż 3 wpisach (stała 3 też w `RankingBoard.tsx`). Do decyzji: 5 czy 10; przewijanie w kafelku na wszystkich szerokościach czy tylko na monitorze (na telefonie kafelki są jeden pod drugim, więc 10 wierszy × 4 kafelki to długa strona); czy wyróżnić podium (1-3) na tle reszty; czy próg „za mało graczy” zostaje na 3.

### 2026-10-21: wybór klawiatury kołowej albo starej prostokątnej w ustawieniach
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** pomysł / klawiatura
- **Co powiedział:** „czy już jest zaplanowane włączenie w settingsach nowe kołowej albo starej prostokątnej klawiatury”
- **Kontekst:** po zaplanowaniu klawiatury po kole (P33)
- **Status:** zrobiony (P40, PR #43, `design/plan-p36-p40.md`; decyzja 2026-10-21: wybór układu na nowym ekranie „Ustawienia” zamiast przełącznika przy klawiaturze, bez wariantu 1-20)
- **Uwagi:** P33 ma przełącznik „Koło” / „Siatka”, ale różni się od prośby w dwóch miejscach: (1) przełącznik jest małym przyciskiem w obrębie klawiatury, zapamiętanym na urządzeniu (`localStorage`, `autoscore.keypadLayout`), a nie w ustawieniach, bo ekranu „Ustawienia” jeszcze nie ma (w `AppNav.tsx` jest nieaktywna pozycja „Ustawienia · wkrótce”); (2) „Siatka” to nie stara klawiatura: liczby są w kolejności z tarczy, a nie 1-20, do tego duży Miss, „Reszta Miss” i osobne 25 i Bull. Do decyzji: czy zostawić siatkę z kolejnością z tarczy, czy dodać trzeci wariant ze starą kolejnością 1-20 (albo przełącznik kolejności w siatce); czy wybór ma trafić do ekranu „Ustawienia” (wtedy razem z innymi ustawieniami urządzenia, np. głosem), czy wystarczy przełącznik przy klawiaturze. Zmiana przed startem P33 to tylko poprawka planu.

### 2026-10-21: czas trwania lega na ekranie gry
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** pomysł / ekran gry
- **Co powiedział:** „W widoku trwającego lega trzeba by gdzieś pokazać […] może czas trwania”
- **Kontekst:** ekran gry w trakcie lega
- **Status:** zrobiony (P39, PR #42, `design/plan-p36-p40.md`; decyzja 2026-10-21: czas lega na żywo, czas gry w podsumowaniu, bez przerw między porzuceniem a wznowieniem)
- **Uwagi:** dziś ekran gry nie pokazuje czasu. Czas trwania meczu był już świadomie wyłączony z zakresu ekranu końca meczu („Poza zakresem” w `design/rwd.md`, makieta ma to pole). Dane są: każdy wpis w logu zdarzeń ma `created_at`, a snapshot ma `createdAt`, więc czas da się wyliczyć w serwerze lub froncie (silnik bez czasu systemowego). Do decyzji: czas lega czy całego meczu (albo oba); od czego liczyć (utworzenie meczu czy pierwsza rzutka lega); co z przerwą przy porzuceniu i wznowieniu; licznik na żywo czy tylko w podsumowaniu; gdzie na ekranie, żeby nie przesuwać klawiatury (P31). Warto połączyć z czasem na ekranie końca meczu.

### 2026-10-21: numer kolejki na ekranie gry
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** pomysł / ekran gry
- **Co powiedział:** „W widoku trwającego lega trzeba by gdzieś pokazać, która to już jest kolejka”
- **Kontekst:** ekran gry w trakcie lega
- **Status:** zrobiony (P39, PR #42, `design/plan-p36-p40.md`; decyzja 2026-10-21: kolejka = numer tury rzucającego w legu, tura z bustem też się liczy)
- **Uwagi:** dziś ekran gry nie pokazuje numeru kolejki (w planie, makietach i kodzie `web` brak takiego pola). „Kolejka” rozumiana jako runda: każdy grający rzucił raz po 3 rzutki (do potwierdzenia z graczami). Numer wynika z odtworzenia rzutek lega, więc nie wymaga nowego zapisu. Do decyzji: liczyć w silniku i oddawać w snapshocie (schema) czy we froncie; jak liczyć w zabawie, gdy gracze wypadają z kolejki; czy pokazywać w Free run; miejsce na ekranie bez przesuwania klawiatury (P31), np. przy etykiecie „Kolejka rzutów” lub numerze lega.

### 2026-10-21: zakończonego meczu nie powinno dać się zmienić po czasie
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** utrudnienie / historia, ekran gry
- **Co powiedział:** „Zakończonego meczu po jakimś czasie nie powinno dać się już zmienić”
- **Kontekst:** mecz po wygranej (ekran końca meczu)
- **Status:** zrobiony (P38, PR #35, `design/plan-p36-p40.md`; decyzja 2026-10-21: Cofnij jeszcze 5 minut po rzutce kończącej grę)
- **Uwagi:** dziś `POST /matches/:id/undo` blokuje tylko mecz porzucony i zakończony trening, a mecz wygrany cofa bez limitu czasu (`match-service.ts:199-221`, nie ma sprawdzenia `isGameFinished`). Ekran końca meczu ma przycisk Cofnij (`MatchEndView.tsx:207-238`). Cofnięcie ostatniej rzutki „odkończa” mecz, więc zmienia wynik i statystyki (np. wygrane mecze, head-to-head) nawet długo po grze. Do decyzji: po jakim czasie mecz się zamyka (np. kilka minut po `match_won`, przy starcie następnej gry albo po wyjściu z ekranu końca meczu); czy liczyć czas od zdarzenia w logu (silnik bez czasu systemowego, więc sprawdzenie w serwerze); co z weryfikacją rzutek (`verify`) i ręczną korektą w zamkniętym meczu (zasada 5 i 7); czy zamknięcie to jawne zdarzenie w logu (zasada 4); komunikat w UI zamiast aktywnego przycisku Cofnij.

### 2026-10-21: kolor awatara zmienia się między zakładkami
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** błąd / inne (awatary na wszystkich ekranach)
- **Co powiedział:** „kolory w awatarach różnią się w zależności od zakładki. Dodaj prosty kolor picker z 16 kolorów podczas tworzenia usera i edycji”
- **Kontekst:** ten sam gracz na ekranie startowym, w grze, w statystykach i na końcu meczu
- **Status:** zrobiony (P36, PR #37, `design/plan-p36-p40.md`)
- **Uwagi:** przyczyna w kodzie: gracz nie ma zapisanego koloru. `Avatar` dostaje `colorIndex`, czyli pozycję gracza na liście danego ekranu (np. `known.findIndex` w `HomeScreen.tsx:81` i `StatsScreen.tsx:160`, kolejność w meczu w `MatchEndView.tsx:105`), a kolor to ta pozycja modulo 4 (`--color-avatar-1..4`). Inna lista = inny kolor. Prośba graczy: wybór koloru z 16 przy tworzeniu i edycji gracza. Do rozwiązania przy planowaniu: pole koloru w profilu gracza (schema, zapis w `player_changes`, migracja), 16 tokenów `--color-avatar-*` w `design/theme.css` z kontrastem tekstu na awatarze, domyślny kolor dla istniejących graczy i gości (np. stały, wyliczony z id), wszystkie ekrany biorą kolor z gracza zamiast z pozycji.

### 2026-10-21: można utworzyć graczy o tych samych nazwach
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** błąd / kreator
- **Co powiedział:** „da się utworzyć userów o tych samych nazwach”
- **Kontekst:** dodawanie gracza („+ Nowy gracz” w kreatorze)
- **Status:** zrobiony (P37, PR #41, `design/plan-p36-p40.md`; decyzja 2026-10-21: blokada duplikatu bez wielkości liter i spacji, goście i zarchiwizowani nie blokują)
- **Uwagi:** serwer nie sprawdza unikalności imienia: `POST /players` i `PATCH /players/:id` przyjmują dowolne imię, a tabela `players` nie ma ograniczenia na nazwę (jedyne `unique` w migracjach dotyczy `event_id`). Do decyzji: blokować duplikat (np. błąd 409 i komunikat w kreatorze) czy tylko ostrzegać; czy porównywać bez wielkości liter i spacji; jak traktować gości i zarchiwizowanych graczy. Zmiana nazwy nie może dawać duplikatu tak samo jak nowy gracz.

### 2026-10-20: klawiatura na ekranie gry skacze
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** utrudnienie / klawiatura, ekran gry
- **Co powiedział:** „klawiatura na widoku gry skacze. nie da się wygodnie z niej korzystać”
- **Kontekst:** urządzenie i moment skoku nieznane, poprawka obejmuje wszystkie szerokości
- **Status:** zrobiony (P31, PR #32, `design/plan-p31-p32.md`)
- **Uwagi:** prawdopodobne przyczyny w kodzie (do potwierdzenia na urządzeniu):
  - `EventBanner` (bust, wygrana) renderuje się pod klawiaturą w tym samym przyklejonym do dołu bloku (`GameScreen.tsx:103-124`), więc na telefonie jego pojawienie się podnosi klawiaturę,
  - panel zamknięcia (`TurnPanel`, np. „D12”) pojawia się i znika zależnie od wyniku (`return null`), co zmienia wysokość nad klawiaturą na tablecie i monitorze,
  - zmiany w pasku wyników (rotacja kolejki) i w blokach porzucenia lub końca treningu nad klawiaturą.
  - Kierunek poprawki: stałe miejsce na baner i panel zamknięcia (zarezerwowana wysokość albo nakładka), żeby klawiatura nie zmieniała położenia.

### 2026-10-20: domyślnie 301 i best of 1 przy nowej grze
- **Zgłosił:** gracze (przekazał autor)
- **Rodzaj / obszar:** utrudnienie / kreator
- **Co powiedział:** „default na start nowej gry daj 301 i best of 1”
- **Kontekst:** start nowej gry w kreatorze
- **Status:** zrobiony (P32, PR #31, `design/plan-p31-p32.md`)
- **Uwagi:** dziś domyślnie 501 i best of 3: kreator (`INITIAL_SETUP` w `packages/web/src/game/game-setup.ts`) i domyślne wartości API (`CreateMatchRequest` w `packages/schema`). Decyzja dopisana do `CLAUDE.md` (2026-10-20): domyślnie 301 i best of 1.

### 2026-10-20: wyłączenie komentarzy w nagraniach
- **Zgłosił:** autor
- **Rodzaj / obszar:** pomysł / głos
- **Co powiedział:** „pierwsza opcja [w ustawieniach] to wyłączenie tych dodatkowych nagrań komentujących rzuty typu »za dużo dobrego«”
- **Kontekst:** po wdrożeniu nagranych komunikatów (P21)
- **Status:** odrzucony (decyzja autora 2026-10-20: zamykamy temat bez wdrażania, nagrania zostają jak są)
- **Uwagi:** „Za dużo dobrego” to część nagrania busta (`bust_1`); wszystkie trzy nagrania busta mają żart, neutralnego „Bust.” nie ma. Do ustalenia: co grać przy wyłączonych komentarzach, czy wyłączać też emocje w odczycie wyniku, nowa zakładka „Ustawienia”.

### 2026-10-20: z odczytem wyniku gra się lepiej
- **Zgłosił:** autor
- **Rodzaj / obszar:** pochwała / głos
- **Co powiedział:** „po kilku testach bez i z wynikami lepiej gra się, jak wynik jest odtwarzany”
- **Kontekst:** gry na kilku urządzeniach
- **Status:** zrobiony
- **Uwagi:** zniesiono zasadę „audio hosta”: głos i efekty domyślnie włączone na każdym urządzeniu (commit `d1f3317`).

### 2026-10-20: brak reakcji klawiatury na dotyk
- **Zgłosił:** autor
- **Rodzaj / obszar:** utrudnienie / klawiatura
- **Co powiedział:** dotknięcie przycisku na telefonie i tablecie nie daje żadnej reakcji, nie wiadomo, czy trafienie się zapisało
- **Kontekst:** telefon, tablet
- **Status:** zrobiony
- **Uwagi:** stan wciśnięcia i mignięcie po trafieniu (P22, PR #20).

### 2026-10-20: statystyki nieczytelne na telefonie
- **Zgłosił:** autor
- **Rodzaj / obszar:** utrudnienie / statystyki, telefon
- **Co powiedział:** górny pasek zajmuje 3 wiersze, treść nachodzi na pasek, filtry i kafle się zawijają, liczby z kropką
- **Kontekst:** iPhone 375×812, ranking i karta gracza
- **Status:** zrobiony
- **Uwagi:** P23 (PR #21). Do sprawdzenia: procent doubli przy szerokości 640-720 px może wyjść poza kolumnę.
