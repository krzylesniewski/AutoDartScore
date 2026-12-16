# P58-P61: „Potrójne pudło” w treningu końcówek, kolejność graczy i pól w Snajperze

Zgłoszenia graczy z 2026-12-14 (`feedback-graczy.md`), decyzje autora z 2026-12-15. Wspólne zasady z `design/rwd.md` obowiązują dalej. Kolory tylko z `design/theme.css`, teksty po polsku w `i18n/pl.ts`, typy i DTO tylko z `packages/schema`, kolor nigdy sam nie niesie znaczenia. Zdarzenia audio wyzwala silnik przez zdarzenia domenowe, nie kliknięcia w UI. Każda zmiana w `engine` ma testy. Nic w logu gry nie jest nadpisywane: nowe rzeczy to nowe wpisy, a stan wynika z odtworzenia.

Kolejność: P58 i P61 są niezależne. P60 czeka na P59.

## P58: przycisk „Potrójne pudło” w treningu „Końcówki” (schema, engine, server, web, audio)

**Prośba:** „do treningu końcówek potrzebujemy dodać jeden guzik, triple pudło. […] Potrójne pudło! Coś w tym stylu.”

**Decyzje autora 2026-12-15:**
- przycisk jest skrótem dla gracza, który trenuje sam: rzucił 3 lotki i żadna nie trafiła w cel końcówki (w inne pole albo poza tarczę, bez różnicy), więc klika „Potrójne pudło”;
- liczy się dokładnie jak „Nie udało się”: nieudana próba, ta sama skuteczność, ta sama zasada losowania następnej końcówki;
- na ekranie nie ma żadnego śladu potrójnego pudła: lista ostatnich prób, wszystkie próby i podsumowanie pokazują zwykłe „Nie udało się”. Różnica jest tylko w głosie;
- lektor mówi „Potrójne pudło!”, losowo jedno z dwóch nagrań, bez efektu dźwiękowego;
- skrót klawiszowy: T.

**Dziś:** `CheckoutPracticePanel.tsx` ma w siatce 2 kolumn „Nie udało się” (skrót 0) i „Udało się” (Enter albo 1), pod nimi „Nowa końcówka” (N) i „Cofnij” (Backspace). Próba to krok silnika `{ type: 'attempt', success }` (`packages/engine/src/checkouts.ts`); `applyCheckoutAttempt` nie zwraca żadnych zdarzeń domenowych, więc trening końcówek nie ma dziś głosu. Serwer: `POST /matches/:id/checkout-attempts` z `CheckoutAttemptRequest { success, expectedSeq? }`, w logu `checkout_attempt` (`success` 0 albo 1), cofanie przez `checkout_attempt_undone`.

**Zmiana:**
1. **Schema:** `CheckoutAttemptRequest` dostaje opcjonalne `tripleMiss: true`, dozwolone tylko z `success: false` (inaczej 400). Nowe zdarzenie domenowe `checkout_triple_miss` (bez dodatkowych pól poza tymi, które mają inne zdarzenia z gracza, np. `playerId`) w unii zdarzeń i wiadomości na żywo.
2. **Engine:** krok próby dostaje opcjonalne `tripleMiss` (tylko przy nieudanej). Stan i statystyki treningu liczą się dokładnie jak przy zwykłej nieudanej próbie. `applyCheckoutAttempt` z potrójnym pudłem zwraca zdarzenie `checkout_triple_miss`; zwykła próba dalej nie zwraca żadnego. Odtworzenie logu z potrójnym pudłem daje ten sam stan co ze zwykłym pudłem.
3. **Server:** potrójne pudło zapisane w logu tak, żeby dało się je odróżnić (np. osobny typ wpisu albo `reason` przy `checkout_attempt`, wybór zgodny z komentarzem przy `MatchEventsTable` i bez migracji, jeśli się da). `checkout_attempt_undone` cofa je jak każdą próbę. Zdarzenie `checkout_triple_miss` idzie na żywo tylko przy zapisie nowej próby, nie przy odtwarzaniu ani cofaniu.
4. **Web:** trzeci przycisk „Potrójne pudło” w panelu, w tym samym stylu co „Nie udało się”, z oznaczeniem skrótu „T”. Układ: od `sm` trzy przyciski wyników w jednym rzędzie (Nie udało się, Potrójne pudło, Udało się), poniżej `sm` dwa rzędy tak, żeby żaden przycisk nie miał mniej niż 44 px wysokości i nic nie przewijało się w bok przy 375 px. Klawiatura i panel nie mogą wyjść poza ekran od `lg` (P31). Skrót T działa tak jak inne skróty panelu (blokada w trakcie zapisu, ignorowany w polach tekstowych).
5. **Audio:** `announcementFor` dla `checkout_triple_miss` daje komunikat z jedną częścią: tekst „Potrójne pudło” (pl) i „Triple miss” (en), klip `events/checkout_triple_miss_1.mp3` albo `events/checkout_triple_miss_2.mp3` losowo (`random` jak przy innych wariantach). Klipy są w głosach ElevenLabs (`pl-m`, `pl-f`, `en-m`, `en-f`); głos OG (`pl`) ich nie ma, więc dostaje `clip: null` i czyta tekst syntezatorem, tak jak Snajper (`sniperClips`). Ekran gry treningu końcówek przekazuje wiadomości na żywo do lektora tak jak inne tryby (sprawdzić, czy announcer jest już podpięty; jeśli nie, podpiąć).
6. **Skrypt nagrań:** w `spikes/voice/lines.mjs` dwie linie dla każdego głosu: pl `[excited] Potrójne pudło!` i `[laughs] Potrójne pudło!`, en `[excited] Triple miss!` i `[laughs] Triple miss!` (tekst z `packages/audio/src/pl.ts` i `en.ts`, jak przy Snajperze), w zestawie `all` i w osobnym zestawie `checkouts`. Bez plików mp3: nagrania dogra autor albo Claude po scaleniu (klucza ElevenLabs agent nie ma, a `packages/web/public/audio/**` jest zabronione).

**Testy:**
- engine: potrójne pudło liczy się jak nieudana próba (liczniki, skuteczność, losowanie następnej końcówki w obu zasadach), zwraca `checkout_triple_miss`, zwykła próba nie zwraca zdarzeń, odtworzenie i cofnięcie;
- schema: `tripleMiss` z `success: true` odrzucone;
- server: zapis i odczyt z logu, cofnięcie, zdarzenie na żywo tylko przy nowej próbie, 400 dla złego połączenia pól;
- audio: komunikat pl/en, dwa warianty klipu, `clip: null` dla OG;
- web: przycisk i skrót T wysyłają `{ success: false, tripleMiss: true }`, lista prób pokazuje „Nie udało się”; zrzuty treningu przy 375×812, 768×1024, 1280×800 i 1920×1080 w opisie PR-a.

**Poza zakresem:** głos dla „Udało się” i „Nie udało się”, liczniki potrójnych pudeł, statystyki, efekt dźwiękowy.

## P59: zmiana kolejności graczy i pól w Snajperze, silnik i serwer (schema, engine, server)

**Prośba:** „dobrze by było, żeby można było ręcznie sobie zmieniać kolejność graczy z menu po lewej stronie pod napisem Snajper. I graczy i co celujemy.”

**Decyzje autora 2026-12-15:**
- w trakcie gry zmieniać można tylko to, co jeszcze się nie zaczęło: graczy, którzy w bieżącym polu nie rzucili jeszcze żadnej lotki (w tym bieżącego gracza, jeśli ma 0 lotek w tym polu), i pola, w które nikt jeszcze nie rzucił (w tym bieżące pole, jeśli nikt w nim nie rzucał). Rozegranych pól i graczy, którzy już rzucali w bieżącym polu, nie ruszamy;
- nowa kolejność graczy obowiązuje od teraz do końca gry (w bieżącym polu dla graczy, którzy jeszcze nie rzucali, i we wszystkich następnych polach);
- na początku nowego pola nikt w nim jeszcze nie rzucał, więc wtedy da się ułożyć wszystkich graczy.

**Dziś:** `SniperConfig` (`packages/engine/src/sniper.ts`) ma stałe `playerIds` i `targets`, a silnik idzie po indeksach (`playerIndex`, `targetIndex`). Kroki to `{ type: 'dart', hit }` i `{ type: 'skip' }`, w logu `sniper_dart`, `sniper_skipped` i `sniper_step_undone` (cofa ostatni krok). Pola są zapisane przy grze w `matches.sniper_targets` (np. `D20,D6,25,Bull`).

**Zmiana:**
1. **Engine:** nowe kroki zmiany kolejności: graczy (pełna nowa lista identyfikatorów) i pól (pełna nowa lista pól). Silnik sprawdza regułę „tylko niezaczęte”: lista musi być permutacją obecnej, a gracze i pola, które już się zaczęły, muszą zostać na swoich miejscach; inaczej błąd (jak inne niedozwolone kroki). Stan trzyma bieżącą kolejność graczy i pól; ranking, wyniki pól i koniec gry działają na niej. Zmiana kolejności pól, która zmienia bieżące niezaczęte pole, zwraca `sniper_target_started` dla nowego bieżącego pola (głos zapowie nowe pole, chyba że to pierwsze pole gry przed pierwszą rzutką, decyzja z P-Snajpera: pierwszego pola nie zapowiadamy). Krok zmiany kolejności nie zmienia liczby rzutek.
2. **Schema:** typy kroków i żądań; `SniperSession` w snapshocie pokazuje bieżącą kolejność pól i graczy oraz dla każdego gracza i pola, czy wolno go przesunąć (żeby web nie liczył reguły sam). Nowe zdarzenie domenowe zmiany kolejności tylko jeśli jest potrzebne do odświeżenia innych ekranów (zwykły `state_updated` może wystarczyć).
3. **Server:** endpointy `POST /matches/:id/sniper/order` z `{ playerIds }` albo `{ targets }` (jedno z dwóch) i `expectedSeq?`; 409 `not_sniper` dla innych gier, 409 dla gry zakończonej, 400/409 dla kolejności łamiącej regułę (kod błędu jak przy innych niedozwolonych krokach). Zapis w logu jako nowy typ wpisu z nową kolejnością; potrzebna kolumna na listę dochodzi migracją `0016_…` (bez nadpisywania `matches.sniper_targets`, które zostaje kolejnością startową). `sniper_step_undone` cofa też zmianę kolejności (to zwykły krok). Historia i strona gry pokazują pola w kolejności, w jakiej je rozegrano. Kibic (`/public/live`) dalej pomija Snajpera.

**Testy:**
- engine: zmiana kolejności graczy przed polem, w trakcie pola (tylko niezaczęci), próba przesunięcia gracza, który już rzucał (błąd); zmiana kolejności pól (tylko niezaczęte, bieżące pole bez rzutek też), próba przesunięcia rozegranego pola (błąd); nowa kolejność obowiązuje w następnych polach; ranking i wyniki po zmianach; odtworzenie i cofnięcie zmiany; `sniper_target_started` po zmianie bieżącego pola;
- server: endpointy, kody błędów, zapis i odtworzenie po restarcie, cofnięcie, migracja `0016` na bazie z grami z `0015_sniper`.

**Poza zakresem:** UI (P60, P61), dodawanie i usuwanie graczy albo pól w trakcie gry.

## P60: zmiana kolejności na ekranie gry Snajpera (web)

**Zależy od:** P59.

**Decyzja autora 2026-12-15:** strzałki ↑↓, nie przeciąganie.

**Zmiana:**
1. W lewej kolumnie pod nagłówkiem „Snajper” (od `lg`; poniżej `lg` w tej samej sekcji pod przyciskami) przycisk „Zmień kolejność” włącza tryb edycji, a „Gotowe” go kończy. W trybie edycji:
   - pasek pól (`SniperFieldBar.tsx`) pokazuje przy każdym niezaczętym polu strzałki „w lewo/w prawo” (albo ↑↓ w układzie pionowym), a pola rozegrane i zaczęte są bez strzałek, z opisem, dlaczego (np. „rozegrane”);
   - kolejka pola (`SniperQueue.tsx`) pokazuje przy każdym graczu, który może się ruszyć, strzałki ↑↓; gracze, którzy już rzucali w tym polu, są bez strzałek;
   - każda strzałka od razu wysyła nową kolejność (P59) i pokazuje wynik; przy błędzie komunikat i powrót do kolejności z serwera; skrajne strzałki nieaktywne.
2. W trybie edycji przyciski „Pudło”, „Trafione” i ich skróty (Spacja, Enter) są zablokowane, żeby nie rzucić przypadkiem; „Gotowe” je odblokowuje. Wejście w tryb edycji jest niemożliwe, gdy nic nie da się przesunąć (przycisk nieaktywny z podpowiedzią).
3. Dostępność: strzałki to przyciski z opisem („Przesuń Annę w górę”, „Przesuń D6 w prawo”), cel dotyku co najmniej 44 px, po przesunięciu fokus zostaje na przesuniętym elemencie.
4. Cofnij cofa ostatnią zmianę kolejności tak jak rzutkę.

**Testy:** komponentowe (strzałki tylko przy niezaczętych, wysyłka nowej kolejności, błąd, blokada Pudło/Trafione w trybie edycji, fokus); e2e: gra 3 graczy, zmiana kolejności graczy w trakcie pola i pól przed następnym polem, rozegranie do końca i tabela w nowej kolejności, Cofnij zmiany; zrzuty przy 375×812, 768×1024, 1280×800 i 1920×1080 w opisie PR-a, bez poziomego przewijania.

**Poza zakresem:** przeciąganie, zmiana kolejności w kreatorze (P61).

## P61: zmiana kolejności wybranych pól i graczy w kreatorze Snajpera (web)

**Decyzja autora 2026-12-15:** w kreatorze też da się przestawiać wybrane pola i graczy, bez odznaczania.

**Dziś:** kolejność gry to kolejność klikania: pola w slotach 1-6 (`SniperTargetPicker.tsx`), gracze w kolejności wyboru na liście graczy; zmiana wymaga odznaczenia i ponownego wybrania.

**Zmiana:**
1. Sloty pól: każdy zajęty slot ma strzałki „w lewo/w prawo” (skrajne nieaktywne), obok istniejącego ✕. Przesunięcie zamienia pole z sąsiednim slotem.
2. Gracze: w podsumowaniu kreatora (karta „Podsumowanie”, a poniżej `lg` w pasku na dole tam, gdzie widać wybranych graczy) lista wybranych graczy w kolejności rzucania ze strzałkami ↑↓. Tekst „Kolejność rzucania w każdym polu jest taka jak kolejność wyboru” zmienia się na taki, który mówi o tej liście.
3. Start gry wysyła pola i graczy w ustawionej kolejności (bez zmian w API).
4. Dostępność jak w P60 (opisy strzałek, 44 px, fokus zostaje na przesuniętym elemencie).

**Testy:** komponentowe (przesunięcie pola i gracza, skrajne strzałki, wysyłka kolejności przy starcie); e2e w istniejącym teście kreatora Snajpera: przestawienie pól i graczy przed startem i kolejność w grze; zrzuty kreatora przy 375×812 i 1920×1080 w opisie PR-a.

**Poza zakresem:** przestawianie graczy w kreatorze innych gier.

## Otwarte pytania

Brak.
