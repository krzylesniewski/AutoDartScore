# @autoscore/engine

Silnik gry. Czysta logika X01, zabawy, treningu i turniejów, bez I/O, UI i czasu systemowego. Dostaje stan i trafienie, zwraca nowy stan i zdarzenia domenowe (`turn_completed`, `bust`, `turn_started`, `leg_won`, `match_won`, `player_finished`, `casual_finished`, w Snajperze `sniper_target_started`, `sniper_missed`, `sniper_hit`, `sniper_skipped` i `sniper_finished`, w Finisherze `finisher_target_started`, `finisher_failed`, `finisher_closed`, `finisher_skipped` i `finisher_finished`, w treningu checkoutów `checkout_triple_miss`). Stan da się zawsze odtworzyć z listy trafień albo logu rzutek z oznaczeniami i weryfikacjami (w treningu checkoutów z listy prób i pominięć, w Snajperze z rzutek trafionych albo nie, pominięć pól i zmian kolejności, w Finisherze z prób, pominięć i zmian kolejności), więc serwer nie przechowuje go osobno.

Losowania też tu nie ma. Kto zaczyna, podaje wywołujący w konfiguracji (`firstPlayerIndex`). Ziarno celów treningu checkoutów (`seed`) i kolejność losowania turnieju (`order`) też podaje wywołujący.

## API

Każda funkcja `apply*` i `replay*` zwraca `ApplyResult<S>`: `{ state, events }` (`apply-result.ts`). Trafienie ma typ `Hit` z `@autoscore/schema`.

Zasady tury X01 (bust, zamknięcie, trzecia rzutka) są w jednym wewnętrznym module `x01-turn.ts`, wspólnym dla meczu 1v1, zabawy i Solo 501. Nie jest eksportowany.

W tych trzech trybach rzutka, która zamyka turę, kończy swoje zdarzenia `turn_started` z następnym rzucającym i jego wynikiem, o ile gra trwa dalej. Nie ma go przed pierwszą rzutką gry, w otwartej turze, po rzutce kończącej grę ani w pozostałych trybach.

Jedno wejście dla wszystkich typów gry (`game.ts`):

- `createGame(config)`, `applyGameThrow(game, hit)`, `replayGame(config, hits, checkoutSteps = [], sniperSteps = [], finisherSteps = [])` dla `GameConfig` i `GameState` z polem `type` (`match`, `casual`, `practice`) i `practiceMode`,
- `applyGameCheckoutAttempt(game, success, tripleMiss = false)`: próba w treningu checkoutów, `tripleMiss` to potrójne pudło,
- `applyGameCheckoutSkip(game)`: pominięcie celu w treningu checkoutów,
- `applyGameSniperDart(game, hit, tripleMiss = false)`: rzutka w Snajperze, `hit` to trafienie albo pudło, a `tripleMiss` to potrójne pudło,
- `applyGameSniperSkip(game)`: pominięcie pola w Snajperze,
- `applyGameSniperReorderPlayers(game, playerIds)` i `applyGameSniperReorderTargets(game, targets)`: zmiana kolejności graczy albo pól w Snajperze,
- `applyGameFinisherAttempt(game, success)`: próba w Finisherze, czyli jedno podejście do 3 rzutek,
- `applyGameFinisherSkip(game)`: pominięcie checkoutu w Finisherze,
- `applyGameFinisherReorderPlayers(game, playerIds)` i `applyGameFinisherReorderTargets(game, targets)`: zmiana kolejności graczy albo checkoutów w Finisherze,
- `replayGame` odtwarza trening checkoutów tylko z `checkoutSteps`, Snajpera tylko z `sniperSteps`, Finishera tylko z `finisherSteps`, a każdy inny tryb tylko z `hits`. Kroki innego rodzaju to `wrong_mode`,
- `isGameFinished(game)`: trening checkoutów i Free run nigdy się nie kończą. Snajper kończy się po ostatnim graczu w ostatnim polu, a Finisher po ostatnim graczu w ostatnim checkoucie,
- `currentRound(game)`: kolejka rzucającego w bieżącym legu, liczona od 1. Bust też jest turą. `null` po końcu gry, w Free run, w treningu checkoutów, w Snajperze i w Finisherze,
- `dartsInCurrentLeg(game)`: liczone rzutki bieżącego lega, `0` zaraz po wygranym legu i zawsze w treningu checkoutów, w Snajperze i w Finisherze,
- `countsToStats(config)`: `true` tylko dla meczu 1v1, zabawy i Solo 501, więc `false` dla Free run, treningu checkoutów, Snajpera i Finishera,
- `openTurnDarts(game)`: rzutki otwartej tury, `[]` w treningu checkoutów, w Snajperze i w Finisherze.

Log rzutek z weryfikacją (`throw-log.ts`): `replayThrowLog(config, steps)` odtwarza kroki `ThrowLogStep` w kolejności z logu. Krok to `throw` (`throwId`, `hit`), `flag` (`throwId`), `verify` (`throwId`, `hit`) albo `undo` (`throwId`). Wynik (`ThrowLogReplay`) ma `state`, `events`, `throws` (niecofnięte rzutki w kolejności z logu, każda z `value`, `scoring` i `pending`), `counted` (id w kolejności liczenia), `lastTurn` (id rzutek tury ostatniej niecofniętej rzutki), `turnFull` i `finishedAtStep` (indeks kroku, po którym gra jest zakończona, albo `null`). Bez kroków `flag` i `verify` stan i zdarzenia są takie same jak z `replayGame`. Zasady:

- Oznaczona i niezweryfikowana rzutka czeka (`pending`). Ona i każda późniejsza rzutka tej tury mają `scoring: 'waiting'`, nie liczą się i nie dają zdarzeń.
- Kolejne rzutki są przyjmowane, dopóki liczone rzutki otwartej tury i czekające rzutki razem nie dają 3. Czwarta to `turn_pending`.
- `verify` ustawia wartość rzutki i liczy czekające rzutki po kolei aż do następnej oczekującej. Gdy liczona rzutka zamknie turę (trzecia rzutka, bust, zamknięcie) albo zakończy grę, pozostałe czekające dostają `scoring: 'void'`: nigdy się nie liczą i nie dają zdarzeń.
- `flag` działa tylko na nieunieważnioną rzutkę ostatniej tury, czyli tury ostatniej niecofniętej rzutki. Inna rzutka, także nieznana albo cofnięta, to `throw_not_flaggable`, a rzutka już czekająca to `throw_already_pending`. Oznaczenie liczonej rzutki przenosi ją i późniejsze rzutki jej tury (także unieważnione) z powrotem do czekających i przelicza stan od zera. Może więc otworzyć zamkniętą turę, wygrany leg albo zakończoną grę. Zweryfikowaną rzutkę da się oznaczyć ponownie.
- `verify` rzutki, która nie czeka, także nieznanej albo cofniętej, to `throw_not_pending`. Zła wartość to `invalid_hit`.
- `undo` zdejmuje ostatnią niecofniętą rzutkę z logu, bez względu na jej `scoring`. Inne `undo` i powtórzony `throwId` w krokach `throw` to uszkodzony log (zwykły `Error`).
- Rzutka w treningu checkoutów, w Snajperze i w Finisherze to dalej `wrong_mode`, a rzutka po końcu gry `match_finished`.

Mecz 1v1 do N wygranych legów, N od 1 do 9 (`x01-match.ts`):

- `createX01Match`, `applyThrow`, `replayX01Match`, `currentPlayerId`,
- wynik startowy to `StartingScore`, a dozwolone wartości (301, 501, 701) są w `STARTING_SCORES` z `@autoscore/schema`.

Zabawa dla 2-4 graczy z miejscami (`casual-match.ts`):

- `createCasualMatch`, `applyCasualThrow`, `replayCasualMatch`.

Trening Solo 501 (`solo-501.ts`):

- `createSolo501`, `applySolo501Throw`, `replaySolo501`, `SOLO_501_STARTING_SCORE`.

Trening Free run, bez zasad i bez zdarzeń domenowych (`free-run.ts`):

- `createFreeRun`, `applyFreeRunThrow`, `replayFreeRun`, `freeRunAverage` (średnia na 3 rzutki).

Trening checkoutów, bez rzutek (`checkouts.ts`). Jedyne zdarzenie domenowe to `checkout_triple_miss` dla odczytu głosowego:

- `CheckoutsConfig` ma `playerId`, `range`, `seed` i `rule` (`CheckoutRule`). `createCheckouts` odrzuca nieznaną zasadę błędem `invalid_config`,
- `CheckoutRule` z `@autoscore/schema`: `repeat_on_miss` (po nieudanej próbie cel zostaje, nowy po udanej) albo `new_each_attempt` (nowy cel po każdej próbie, zasada sesji zapisanych wcześniej),
- `CheckoutsState` ma bieżący `target`, `attempts`, `skips` i `draws` (ile razy zmienił się cel). Zawsze `target === checkoutTarget(seed, range, draws)`,
- `applyCheckoutAttempt(state, success, tripleMiss = false)`: zapisuje próbę na bieżącym celu i losuje nowy według zasady. Potrójne pudło (`tripleMiss`) zmienia stan dokładnie jak nieudana próba i zwraca jedno zdarzenie `checkout_triple_miss` z `playerId`. Inne próby i pominięcia nie zwracają zdarzeń. `tripleMiss` razem z `success` to `invalid_hit`,
- `applyCheckoutSkip(state)`: losuje nowy cel bez próby i zwiększa `skips`, w obu zasadach,
- `CheckoutStep`: `{ type: 'attempt', success, tripleMiss? }` albo `{ type: 'skip' }`,
- `replayCheckouts(config, steps)`: stan z prób i pominięć w kolejności z logu,
- `checkoutTarget(seed, range, n)`: cel numer `n` (od 0), wyliczony krokami `nextCheckoutTarget`,
- `nextCheckoutTarget(seed, range, previous, n)`: cel numer `n > 0`. Losowanie jest równomierne i nigdy nie powtarza poprzedniego celu,
- `CHECKOUT_RANGES` (`2-50`, `51-100`), `MAX_CHECKOUT_SEED` (`2 ** 31 - 1`, żeby ziarno mieściło się w kolumnie integer ze znakiem).

Trening Snajper, tylko trafienie albo pudło, bez segmentów (`sniper.ts`):

- `SniperConfig` ma `playerIds` (1-6, startowa kolejność rzutów) i `targets` (2-6 różnych `SniperTarget` z `@autoscore/schema`, w startowej kolejności gry). `createSniper` odrzuca złą liczbę graczy, pusty albo powtórzony identyfikator, złą liczbę pól, złe pole (np. 25×3) i powtórzone pole błędem `invalid_config`,
- pola gra się po kolei, w bieżącej kolejności `targets` ze stanu. W każdym polu gracze rzucają w bieżącej kolejności `playerIds` ze stanu, każdy aż do trafienia, bez limitu rzutek. Gdy wszyscy skończą pole, gra przechodzi do następnego,
- `SniperState` ma `config` (kolejność startowa, bez zmian), `playerIds` i `targets` (bieżąca kolejność), `targetIndex`, `playerIndex`, `currentDarts` (pudła bieżącego gracza w bieżącym polu), `results[i][pole]` dla gracza `playerIds[i]` (`{ hit, darts }`, tylko zakończone pola), `finished` i `ranking` (pusty do końca gry). Bieżący gracz i pole zawsze pochodzą z `playerIds` i `targets`. Po końcu gry `targetIndex` i `playerIndex` zostają na ostatnim polu i graczu,
- `applySniperDart(state, hit, tripleMiss = false)`: pudło daje `sniper_missed` z liczbą rzutek w polu. Potrójne pudło dodaje trzy rzutki w jednym kroku i daje jedno `sniper_missed` z `tripleMiss: true`, a z trafieniem to `invalid_hit`. Trafienie zamyka pole gracza z wynikiem równym liczbie rzutek do trafienia włącznie (`sniper_hit`),
- `applySniperSkip(state)`: zamyka pole gracza bez trafienia, z liczbą pudeł przed pominięciem (`sniper_skipped`, `0` przy pominięciu od razu),
- po zamknięciu pola przez ostatniego gracza dochodzi `sniper_target_started` następnego pola, a w ostatnim polu `sniper_finished` z rankingiem. Rzutka albo pominięcie po końcu gry to `match_finished`,
- `applySniperReorderPlayers(state, playerIds)` i `applySniperReorderTargets(state, targets)`: nowa kolejność obowiązuje do końca gry. Przesunąć można tylko to, co się jeszcze nie zaczęło: graczy, którzy nie rzucili w bieżącym polu (także bieżącego z 0 rzutek), i pola, w które nikt nie rzucał (także bieżące, gdy nikt w nim nie rzucił). Pominięcie z 0 rzutkami też zaczyna gracza i pole. Lista o innej długości, niebędąca permutacją bieżącej, przesuwająca rozpoczęty element albo bez zmian to `invalid_order`, a po końcu gry `match_finished`. Liczby rzutek się nie zmieniają, a `results` przesuwają się razem z graczami. Zmiana graczy nie daje zdarzeń. Zmiana pól daje `sniper_target_started`, gdy zmienia się bieżące pole przy `targetIndex > 0`. Przy `targetIndex` 0 nikt jeszcze nie rzucał, a pierwszego pola lektor nie zapowiada,
- `sniperMovablePlayers(state)` i `sniperMovableTargets(state)`: po jednej wartości na gracza albo pole w bieżącej kolejności, `true` dla tego, co się jeszcze nie zaczęło. Rozpoczęte elementy zawsze tworzą prefiks. Po końcu gry same `false`,
- `SniperStep`: `{ type: 'dart', hit, tripleMiss? }`, `{ type: 'skip' }`, `{ type: 'reorder_players', playerIds }` albo `{ type: 'reorder_targets', targets }`,
- `replaySniper(config, steps)`: stan z kroków w kolejności z logu. Zdarzenia zaczynają się od `sniper_target_started` pierwszego pola z kolejności startowej, także dla pustej listy kroków,
- `sniperRanking(playerIds, results)`: więcej trafionych pól, potem mniej rzutek (także z pominiętych pól). Gracz ze wszystkimi trafionymi polami jest więc zawsze nad graczem z pominięciem. Równe wyniki dzielą miejsce, a następne miejsce przepada (1, 1, 3). Remisujący gracze zostają w bieżącej kolejności `playerIds`.

Trening Finisher, tylko udana albo nieudana próba, bez rzutek i segmentów (`finisher.ts`). Próba to jedno podejście do 3 rzutek:

- `FinisherConfig` ma `playerIds` (1-6, startowa kolejność rzutów) i `targets` (2-6 różnych `FinisherTarget` z `@autoscore/schema`, w startowej kolejności gry). `createFinisher` odrzuca złą liczbę graczy, pusty albo powtórzony identyfikator, złą liczbę checkoutów, checkout, którego nie da się zamknąć trzema rzutkami, i powtórzony checkout błędem `invalid_config`,
- w każdym checkoucie gracze grają w bieżącej kolejności, każdy aż do zamknięcia albo pominięcia. Limitu prób nie ma,
- `FinisherState` ma te same pola co `SniperState`, ale `currentAttempts` (nieudane próby bieżącego gracza w bieżącym checkoucie) zamiast `currentDarts`, a `results` to `{ closed, attempts }`,
- `applyFinisherAttempt(state, success)`: nieudana próba daje `finisher_failed` z liczbą nieudanych prób w checkoucie. Udana zamyka checkout gracza z wynikiem równym liczbie prób z udaną włącznie (`finisher_closed`),
- `applyFinisherSkip(state)`: kończy checkout gracza bez zamknięcia, z liczbą nieudanych prób przed pominięciem (`finisher_skipped`, `0` przy pominięciu od razu),
- po ostatnim graczu dochodzi `finisher_target_started` następnego checkoutu, a w ostatnim checkoucie `finisher_finished` z rankingiem. Każdy krok po końcu gry to `match_finished`,
- `applyFinisherReorderPlayers(state, playerIds)`, `applyFinisherReorderTargets(state, targets)`, `finisherMovablePlayers(state)` i `finisherMovableTargets(state)` mają te same zasady co w Snajperze. Próba i pominięcie (także z 0 prób) zaczynają gracza i checkout,
- `FinisherStep`: `{ type: 'attempt', success }`, `{ type: 'skip' }`, `{ type: 'reorder_players', playerIds }` albo `{ type: 'reorder_targets', targets }`,
- `replayFinisher(config, steps)`: stan z kroków w kolejności z logu. Zdarzenia zaczynają się od `finisher_target_started` pierwszego checkoutu z kolejności startowej, także dla pustej listy kroków,
- `finisherRanking(playerIds, results)`: więcej zamkniętych checkoutów, potem mniej prób (także z pominiętych). Remisy działają jak w Snajperze.

Wspólne zasady Snajpera i Finishera (kolejka, przejście dalej, pominięcie, zmiana kolejności, ranking) są w `target-practice.ts`. To moduł wewnętrzny, bez eksportu z pakietu.

Turniej (`tournament/tournament.ts`, drabinki w `tournament/bracket.ts`, miejsca w `tournament/placements.ts`). Trzy formaty: liga (`league`, każdy z każdym), puchar (`cup`, drabinka z losowania) i grupa z play-off (`group_playoff`, jedna grupa, potem drabinka):

- `computeTournament(input)`: stan turnieju liczony zawsze od nowa, nigdzie nieprzechowywany. `TournamentInput` ma `config` (`TournamentConfig`), `order` (ostatnie losowanie, permutacja `config.playerIds`), `matches`: jeden `FixtureFact` na rozpoczęty mecz, w kolejności rozpoczęcia, oraz opcjonalne `withdrawals` (identyfikatory wycofanych graczy w kolejności z logu) i `corrections` (`ResultCorrection` w kolejności z logu, dla jednego meczu liczy się ostatnia),
- `ResultCorrection` to `fixtureId` i `legs` ze zdarzenia `ResultCorrected` z `@autoscore/schema`. Nowy wynik ma dokładnie jedną stronę z `legsToWin` legów i może zmienić zwycięzcę. Rzutki meczu zostają, więc średnie też,
- `FixtureFact` ma `fixtureId`, `matchId`, `legs` (wygrane legi w kolejności slotów) i `scoring` (`FixtureScoring` dla obu slotów: punkty i rzutki z zamkniętych tur, bust za 0) albo `null`. Silnik nie zna darta, legi i punkty podaje serwer,
- `TournamentState` ma `fixtures` (`Fixture` z `@autoscore/schema`), `standings` (`StandingRow`), `nextFixtureId`, `liveFixtureId`, `status`, `placements` i `canRedraw`,
- mecz z wolnym losem w slocie jest `bye`, a mecz, w którym któryś slot nie jest jeszcze graczem, `waiting` (czeka na wynik innego meczu albo na koniec grupy), także gdy w drugim slocie jest wycofany gracz. Gdy w obu slotach są gracze, status wynika z pierwszej pasującej zasady:
  1. mecz ma korektę: `finished` z legami i zwycięzcą z ostatniej korekty i `corrected: true`, nawet gdy fakt po cofnięciu nie ma już zwycięzcy. `matchId` i `averages` są z faktu,
  2. jedna strona faktu ma `legsToWin` legów: `finished` z wynikiem i `corrected: false`,
  3. w slocie jest wycofany gracz: `walkover`. Rywal ma `legsToWin` legów, wycofany 0, `averages` to `null`, a `matchId` to mecz z faktu (przerwany) albo `null`. Gdy wycofali się obaj, przegrywa ten, kto zrobił to wcześniej,
  4. jest fakt bez zwycięzcy: `in_progress`,
  5. w pozostałych przypadkach `ready`.

  Każdy mecz ma własne `legsToWin` z `config.legsToWin`: `group` w grupie i w lidze, `r16`, `qf`, `sf` albo `final` według rundy drabinki, `thirdPlace` w meczu o 3. miejsce i `consolation` w każdym meczu pocieszenia,
- `nextFixtureId` to gotowy mecz o najniższym numerze, ale grać można dowolny gotowy. `liveFixtureId` to ostatnio rozpoczęty mecz w trakcie, więc przerwany mecz oddany walkowerem nigdy nim nie jest. Czy dwa mecze mogą trwać naraz, decyduje serwer,
- turniej kończy się, gdy każdy mecz jest rozegrany, oddany walkowerem albo jest wolnym losem. W lidze `placements` to wtedy miejsca z tabeli, wcześniej lista jest pusta. W drabinkach miejsce pojawia się, gdy tylko jest rozstrzygnięte (zasady niżej). `canRedraw` jest `true` tylko bez żadnego faktu. Wycofania i korekty go nie zmieniają.

Terminarz to metoda kołowa dla 3-10 graczy: każda para gra raz, przy nieparzystej liczbie graczy jeden pauzuje w każdej rundzie. Rundy grane są w całości. Silnik szuka w głąb takiej kolejności rund i meczów w rundach, żeby nikt nie grał dwóch meczów pod rząd, i bierze pierwszą znalezioną (najpierw kolejność kanoniczna). Dla 3 i 4 graczy takiej kolejności nie ma i zostaje kanoniczna. Mecze dostają numery 1..k i identyfikatory `g-<numer>`.

Tabela: 2 punkty za wygraną, 0 za porażkę, remisów nie ma. O kolejności decydują po kolei:

1. punkty,
2. różnica legów,
3. mecze bezpośrednie: przy dwóch graczach ich mecz, przy trzech i więcej mała tabela (punkty, potem różnica legów) z meczów między nimi. Gdy rozdzieli tylko część graczy, pozostałych rozstrzyga od nowa mała tabela samej tej podgrupy,
4. średnia na 3 rzutki (`null` niżej niż każda liczba),
5. pozycja w losowaniu.

Walkower liczy się w tabeli jak wygrana `legsToWin`:0 rywala, ale bez średnich. Mecze rozegrane przez wycofanego gracza zostają w tabeli, a jego wiersz ma `withdrawn: true`. Wycofany gracz zajmuje miejsce według zwykłych zasad, także w strefie awansu. Wtedy jest rozstawiony w play-off normalnie i przegrywa tam walkowerem. Korekta zmienia legi w tabeli, a drabinki i miejsca liczą się od nowa.

Średnia w tabeli to `3 * Σpunkty / Σrzutki` z rozegranych meczów gracza, które mają `scoring`, zaokrąglona do dwóch miejsc po przecinku (jak średnia w statystykach serwera). `null`, gdy rzutek jest 0. Porównywana jest wartość zaokrąglona, ta sama, którą widać. `averages` meczu są tylko w rozegranym meczu, w którym obie strony mają rzutki.

Drabinki:

- rozstawienie standardowe: zaczynając od `[1, 2]`, każde rozstawienie `s` zastępuje para `s, m + 1 - s` (m to podwojona długość listy), aż lista ma tyle pozycji, ile drabinka. Kolejne pary to mecze pierwszej rundy, niższe rozstawienie w slocie 0. Dla 8: 1-8, 4-5, 2-7, 3-6. Rozstawienia powyżej liczby uczestników to wolne losy (`{ kind: 'bye' }`), które nigdy nie trafiają na siebie,
- puchar (3-16 graczy): drabinka o rozmiarze najmniejszej potęgi dwójki ≥ n, rozstawienie k to `order[k - 1]`, slot `{ kind: 'player', playerId, seed: k }`. Tabeli nie ma (`standings` to pusta lista),
- grupa z play-off: grupa jak w lidze, tabela tylko z jej meczów, a `advances` jest `true` dla wierszy z miejscem ≤ `advance` (bieżąca strefa awansu, w lidze zawsze `false`). Drabinka play-off ma rozmiar `advance` (2, 4 albo 8), rozstawieniem jest miejsce w grupie. Do końca grupy sloty pierwszej rundy to `{ kind: 'standing', place }`, a mecze są `waiting`. Potem to gracze z `seed` równym miejscu w grupie,
- mecze drabinki mają fazę `playoff`, `bracketRound` według liczby graczy w rundzie (16 `r16`, 8 `qf`, 4 `sf`, 2 `final`), `round` od 1 i identyfikatory `p-<bracketRound>-<i>` liczone od góry, a finał `p-f`. W kolejnej rundzie slot 0 zasila mecz wyżej, slot 1 mecz niżej: `{ kind: 'winner_of', fixtureId }`, dopóki zwycięzca nie jest znany, potem gracz z jego rozstawieniem. Każdy slot rozstrzyga się osobno,
- wolny los: mecz `bye` bez `matchId`, wyniku, średnich i przegranego. Slot, który zasila, przejmuje jego drugi slot: gracza z rozstawieniem albo, w trakcie grupy, to samo miejsce w tabeli. Wolne losy są tylko w pierwszej rundzie,
- mecz o 3. miejsce (`thirdPlaceMatch`, puchar i grupa z play-off): `p-3rd`, faza `third_place`, `round: 1`, `bracketRound: null`, sloty `{ kind: 'loser_of' }` z `p-sf-1` i `p-sf-2`, potem gracze. Jest tylko wtedy, gdy drabinka ma półfinały i żaden nie jest wolnym losem, więc nie ma go przy `advance: 2` ani w pucharze dla 3 graczy,
- pocieszenie (`consolation`, tylko grupa z play-off): drabinka graczy z miejsc `advance + 1`..n, gdy jest ich co najmniej 2. Rozstawienie według względnego miejsca (najlepszy z nich ma 1), więc wolne losy dostają najwyżej rozstawieni, a `seed` w slocie to miejsce w grupie. Identyfikatory `c-<bracketRound>-<i>` i `c-f`, faza `consolation`,
- numeracja: mecze do rozegrania dostają 1..k w kolejności grupa (po rundach), rundy play-off przed finałem (po rundach, od góry), rundy pocieszenia (z `c-f`), `p-3rd`, a na końcu `p-f`. Wolne losy to nie mecze, więc mają kolejne numery po nich, od góry. `fixtures` jest posortowane po numerze. Przykład: 6 graczy, `advance: 4`, oba dodatki: `g-1`..`g-15`, `p-sf-1` 16, `p-sf-2` 17, `c-f` 18, `p-3rd` 19, `p-f` 20.

Miejsca w drabinkach są posortowane po miejscu, a przy miejscu dzielonym po rozstawieniu (w pucharze pozycja w losowaniu, w grupie z play-off miejsce w grupie):

- finał: zwycięzca 1, przegrany 2,
- `p-3rd`: zwycięzca 3, przegrany 4. Bez niego przegrani półfinałów dzielą 3. miejsce, gdy oba półfinały są rozstrzygnięte. W pucharze dla 3 graczy przegrany półfinału jest sam na 3. miejscu,
- wcześniejsze rundy play-off (`qf`, `r16`), gdy cała runda jest rozegrana albo jest wolnym losem: pierwsze miejsce rundy to 1 + liczba graczy, którzy przeszli dalej. W pucharze przegrani dzielą to miejsce, w grupie z play-off zajmują kolejne miejsca od niego według miejsca w grupie,
- pocieszenie: zwycięzca `c-f` ma `advance + 1`, przegrany `advance + 2`. Przegrani wcześniejszej rundy pocieszenia, gdy cała runda jest rozstrzygnięta, zajmują kolejne miejsca od `advance + 1` + liczba graczy, którzy przeszli dalej, według miejsca w grupie,
- bez pocieszenia (wyłączone albo mniej niż 2 graczy poza play-off): miejsca `advance + 1`..n według tabeli, gdy grupa się skończy,
- walkower rozstrzyga mecz tak samo jak wynik, więc jego zwycięzca i przegrany trafiają do slotów `winner_of` i `loser_of` oraz do miejsc,
- po końcu turnieju każdy gracz ma dokładnie jedno miejsce. Puchar dla 11 graczy bez meczu o 3. miejsce kończy się miejscami 1, 2, 3, 3, 5 (4 razy) i 9 (3 razy).

Wycofania i korekty (`tournament/tournament.ts`):

- `withdrawPlayer(input, playerId)`: `computeTournament` z graczem dopisanym na koniec `withdrawals`. Gracz przegrywa walkowerem każdy pozostały mecz, a jego mecz w trakcie staje się walkowerem z tym samym `matchId`. Działa w każdej chwili, także po końcu turnieju (wtedy tylko oznacza wiersz). Gracz spoza turnieju albo już wycofany to błąd `invalid_withdrawal`,
- `correctResult(input, correction)`: `computeTournament` z korektą dopisaną na koniec `corrections`. Sprawdza po kolei na bieżącym stanie: nieznany mecz, status inny niż `finished` (także `walkover` i `bye`) albo legi niezgodne z zasadą `ResultCorrection` to `invalid_correction`, rozpoczęty mecz zależny to `dependent_started`. Korekta poprawionego już meczu jest dozwolona,
- `hasStartedDependent(input, fixtureId)`: `true`, gdy ma fakt któryś mecz zależny od wyniku danego meczu. `correctResult` odrzuca wtedy korektę, a serwer ma tak samo blokować cofnięcie końca meczu turnieju. Zależności wynikają z planu drabinki, nie z rozstrzygniętych slotów. Od meczu drabinki zależy każdy mecz osiągalny przez sloty `winner_of` i `loser_of`, także przez wolne losy i walkowery bez faktu. Od meczu grupy w grupie z play-off zależą wszystkie mecze play-off, o 3. miejsce i pocieszenia, bo tabela je rozstawia. Mecz ligi nie ma zależnych. Nieznany mecz i złe wejście to błąd `invalid_config`.

Punkty (`points.ts`):

- `hitPoints(hit)`, `isDouble(hit)` (Bull też jest doublem), `isBust(after, hit)`.

Błędy (`errors.ts`): `EngineError` i `TournamentError`, obie z polem `code`. `EngineError` ma kody:

- `invalid_config`: zła konfiguracja gry, na przykład zła liczba graczy, ziarno checkoutów spoza `0..MAX_CHECKOUT_SEED` albo złe lub powtórzone pole Snajpera albo checkout Finishera. `createX01Match` odrzuca też `firstPlayerIndex` inny niż 0 lub 1 i `legsToWin` spoza 1-9 (`LegsToWin` z `@autoscore/schema`). `computeTournament` odrzuca liczbę graczy spoza `TOURNAMENT_PLAYER_LIMITS` formatu (liga i grupa z play-off 3-10, puchar 3-16), w grupie z play-off brak `advance`, `advance` inne niż 2, 4 i 8 albo większe od liczby graczy, kolejność losowania, która nie jest permutacją graczy, fakt z nieznanym albo powtórzonym `fixtureId`, fakt dla meczu, w którym nie ma graczy w obu slotach (`waiting` albo `bye`), pusty albo powtórzony `matchId`, legi spoza 0..`legsToWin` tego meczu albo obie strony z `legsToWin`, punkty lub rzutki, które nie są nieujemnymi liczbami całkowitymi, wycofanie gracza spoza turnieju albo powtórzone, korektę nieznanego meczu albo meczu bez faktu oraz korektę z legami, które nie są liczbami całkowitymi 0..`legsToWin` z dokładnie jedną stroną z `legsToWin`,
- `invalid_hit`: trafienie niezgodne z kodowaniem, a w treningu checkoutów potrójne pudło oznaczone jako udana próba,
- `invalid_order`: zła albo niezmieniona kolejność graczy lub celów w Snajperze i Finisherze,
- `match_finished`: rzutka po końcu gry, a w Snajperze i Finisherze każdy krok po końcu gry,
- `wrong_mode`: rzutka w treningu checkoutów, w Snajperze albo w Finisherze, krok Finishera w innym trybie, próba lub pominięcie checkoutu w innym trybie, rzutka trafiona albo nie lub pominięcie pola Snajpera w innym trybie,
- `turn_pending`: czwarta rzutka tury, w której rzutki czekają na weryfikację,
- `throw_not_flaggable`: oznaczenie rzutki spoza ostatniej tury, nieznanej, cofniętej albo unieważnionej,
- `throw_already_pending`: oznaczenie rzutki, która już czeka na weryfikację,
- `throw_not_pending`: weryfikacja rzutki, która nie czeka na weryfikację.

`TournamentError` to odrzucona komenda turnieju. Nie dziedziczy po `EngineError`, bo serwer mapuje kody `EngineError` zamkniętą listą. Kody:

- `invalid_withdrawal`: wycofanie gracza spoza turnieju albo już wycofanego,
- `invalid_correction`: korekta nieznanego meczu, meczu, który nie jest `finished`, albo ze złymi legami,
- `dependent_started`: korekta wyniku, od którego zależy rozpoczęty już mecz.

## Testy

```sh
pnpm --filter @autoscore/engine test
```

Testy liczą pokrycie (v8) i nie przechodzą, gdy spadnie ono poniżej progów w `vitest.config.ts`.

- `x01-turn.test.ts`: jedna rzutka w turze X01, otwarta tura, trzecia rzutka, trzy rodzaje bustu, zamknięcie na doublu i Bullu, zła rzutka, 4. rzutka w turze.
- `x01-match.test.ts`: konfiguracja, tura, bust, zamknięcie, legi i mecz, odtwarzanie.
- `casual-match.test.ts`: zabawa, kolejne zamknięcia, wypadanie z kolejki, ostatnie miejsce, bust po zamknięciu innych graczy, odtwarzanie.
- `solo-501.test.ts`: tura, bust, zamknięcie, odtwarzanie.
- `free-run.test.ts`: licznik sesji (rzutki, suma, średnia), odtwarzanie.
- `checkouts.test.ts`: powtarzalność celów, zakres, brak powtórki poprzedniego celu, rozkład na 10 000 celach, próby w obu zasadach, pominięcia, odtwarzanie mieszanych kroków.
- `sniper.test.ts`: pełna gra 1, 4 i 6 graczy, wynik pola, kolejność graczy, przejście do następnego pola, pominięcie (także od razu), koniec gry, kroki po końcu, ranking z remisem (1, 1, 3), z pominięciami i niepełnymi wynikami, odtwarzanie, konfiguracja, zmiana kolejności graczy i pól (tylko nierozpoczętych, `invalid_order`, zapowiedź nowego bieżącego pola, ranking po zmianie), flagi ruchomych graczy i pól.
- `finisher.test.ts`: pełna gra 1 i 6 graczy, zamknięcie w pierwszej próbie, pominięcie (także od razu), koniec gry i kroki po nim, ranking z remisem (1, 1, 3) i z pominięciami, zmiana kolejności, flagi ruchomych graczy i checkoutów, odtwarzanie, konfiguracja.
- `game.test.ts`: wspólne wejście, `countsToStats`, `isGameFinished`, `wrong_mode`, `openTurnDarts`, także dla Snajpera i Finishera.
- `replay-golden.test.ts`: odtworzenia meczu 1v1, zabawy, Solo 501, Free run i treningu checkoutów (także urwane w trakcie tury) porównane z migawką w `__snapshots__`, nagraną na silniku sprzed wspólnego rdzenia tury. Porównanie pomija `turn_started`, bo doszło po nagraniu. Migawki się nie nadpisuje. Scenariusze są w `replay-golden.scenarios.ts`.
- `throw-log.test.ts`: zgodność z `replayGame` bez oznaczeń (także na scenariuszach migawek), rzutka czekająca wstrzymuje turę, czekające rzutki liczą się po weryfikacji, korekty zmieniające sumę, bust (poniżej zera, dokładnie 1, zamknięcie bez doubla) i zamknięcie z unieważnieniem czekających, oznaczenie zwycięskiej rzutki i ostatniej rzutki zamkniętej tury, druga oczekująca unieważniona bustem, 4. rzutka, każdy kod błędu, cofnięcie rzutki w każdym stanie, zabawa, Solo 501, Free run, tura krótsza niż 3 rzutki i rzutka po końcu meczu.
- `tournament/round-robin.test.ts`: terminarz dla 3-10 graczy (każda para raz, gracz raz w rundzie, liczba rund, pauzy, brak meczów pod rząd od 5 graczy), wektory dla 3, 4, 5 i 6 graczy, zła liczba graczy i złe identyfikatory.
- `tournament/standings.test.ts`: wiersze tabeli, średnia ważona rzutkami, każdy poziom rozstrzygania remisów, remisy trzech graczy rozstrzygane małą tabelą.
- `tournament/bracket.test.ts`: rozstawienie dla 2, 4, 8 i 16, rozmiar drabinki, nazwy rund i zasilanie slotów, brak pary dwóch wolnych losów dla 3-16 uczestników.
- `tournament/tournament.test.ts`: numeracja i statusy meczów, tabela z makiety, mecz w trakcie, koniec ligi z miejscami, `canRedraw`, średnie meczów, puchar dla 3, 4, 5, 6, 8, 11 i 16 graczy z wolnymi losami, mecz o 3. miejsce, play-off dla `advance` 2, 4 i 8, numeracja turnieju z makiety z dodatkami i bez, pocieszenie dla 1-4 graczy poza play-off, `legsToWin` według fazy, strefa awansu, miejsca w trakcie i na końcu turnieju, odrzucane wejścia (także fakt dla meczu `waiting` i `bye`).
- `tournament/incidents.test.ts`: wycofanie w trakcie grupy (walkowery i tabela), wycofanie z półfinału w trakcie meczu (przerwany mecz jako walkower, mecz o 3. miejsce i miejsca), wycofania bez skutku poza oznaczeniem, koniec ligi przez walkowery, wycofanie obu graczy meczu, wycofany gracz w strefie awansu, korekta zmieniająca tabelę i play-off, dwie korekty jednego meczu, cofnięcie po korekcie, `hasStartedDependent` dla meczu grupy, slotu `loser_of`, drabinki 8 graczy przez walkower bez faktu i ligi, odrzucane komendy (`invalid_correction`, `invalid_withdrawal`, `dependent_started`) i odrzucane odtworzenia (`invalid_config`).
