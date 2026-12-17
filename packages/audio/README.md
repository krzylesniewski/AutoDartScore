# @autoscore/audio

Zamienia wiadomości na żywo i zdarzenia domenowe na komunikat głosowy (po polsku albo po angielsku) i efekt dźwiękowy. Nie używa API przeglądarki. Mowę i dźwięk dostarcza wywołujący przez interfejsy `Speaker` i `EffectPlayer`. Implementacje dla przeglądarki są w `packages/web/src/audio/` (`recorded-speaker.ts`, `web-speech-speaker.ts`, `web-audio-effect-player.ts`, `use-announcer.ts`).

## API

- `createAnnouncer(speaker, effects?, random?, options?)`: zwraca `Announcer` z metodami `handle(message)` dla każdej wiadomości WebSocket, `announce(events)` dla gotowej paczki zdarzeń domenowych jednej rzutki bez WebSocketa (tryb kibica) i `stop()`. `announce` porzuca niedokończoną paczkę z `handle`. `random` wybiera wariant nagrania i domyślnie jest `Math.random`. `options.zeroComments` to funkcja zwracająca, czy po turze za 0 grać komentarz. Announcer wywołuje ją przy każdym komunikacie. Bez niej komentarza nie ma. `options.language` to funkcja zwracająca język lektora (`pl` albo `en`), też czytana przy każdym komunikacie. Bez niej komunikaty są po polsku. `options.sniperClips` to funkcja zwracająca, czy głos lektora ma nagrania, które mają tylko głosy ElevenLabs (Snajper, Finisher i potrójne pudło), też czytana przy każdym komunikacie. Bez niej announcer zakłada, że ma. `options.requiredSentenceClips` to funkcja zwracająca, czy głos lektora ma nagrania całych zdań „Wymagane N”, też czytana przy każdym komunikacie. Bez niej announcer zakłada, że ma.
- `Speaker`: `speak(announcement)` i `cancel()`. Speaker gra części komunikatu po kolei i dla każdej sam wybiera, czy gra nagranie, czy czyta `text`. `cancel()` przerywa całą listę.
- `EffectPlayer`: `play(effect)` zwraca, ile ms głos ma czekać na koniec efektu, oraz `stop()`.
- `announcementFor(events, achievements, random, options?)`: komunikat dla zdarzeń i rodzajów osiągnięć (`AchievementKind`) jednej rzutki albo `null`. Bez głównego odczytu zwraca `null`, także z osiągnięciami, chyba że `turn_started` ma wynik do zamknięcia w jednej turze. Wtedy komunikat ma tylko wymagany wynik i rodzaj `required`. Paczka Snajpera albo Finishera bez żadnej części też daje `null`. Komunikat ma pola `kind` (`score`, `bust`, `winner`, `game_shot`, w Snajperze `sniper_target`, `sniper_miss`, `sniper_hit` albo `sniper_finished`, w Finisherze `finisher_failed`, `finisher_closed`, `finisher_finished` albo `required`, w treningu checkoutów `checkout_triple_miss`, a w X01 bez głównego odczytu `required`, rodzaj pierwszej części) i `parts`, niepustą listę części `{ text, clip }`. `random` zwraca liczbę z `[0, 1)` jak `Math.random` i jest wywoływane tylko przy wyborze wariantu: najpierw głównego odczytu, potem komentarza do zera. Komentarz do zera, a więc i jego losowanie, jest tylko z `options.zeroComments: true`. Domyślnie go nie ma. `options.language` (`pl` albo `en`, domyślnie `pl`) wybiera teksty i liczby. Ścieżki nagrań są w obu językach te same. `options.sniperClips: false` oznacza głos bez nagrań Snajpera, Finishera i potrójnego pudła. Wtedy każda część komunikatu Snajpera, także liczba rzutek, komunikat potrójnego pudła i części Finishera poza wymaganym wynikiem, także liczba podejść, mają `clip: null` i ten sam `text`. Domyślnie `true`. `options.requiredSentenceClips` wybiera formę wymaganego wyniku. `true` (domyślnie) daje jedną część z nagraniem całego zdania, na przykład `required/24.mp3`. `false` daje dwie: wstęp `events/required_prefix.mp3` i nagranie liczby `scores/24.mp3`.
- Paczka z `checkout_triple_miss` daje jedną część: „Potrójne pudło” (po angielsku „Triple miss”) z jednym z dwóch nagrań wybranym przez `random`. Bez efektu dźwiękowego.
- `clip` części: ścieżka nagrania względem folderu głosu lektora (w aplikacji `public/audio/<głos>/`), na przykład `scores/100.mp3` albo `events/bust_2.mp3`. `null` oznacza brak nagrania, wtedy zostaje odczyt `text`. Sumy 163, 166, 169, 172, 173, 175, 176, 178 i 179 nie mają nagrań, bo trzema rzutkami nie da się ich zdobyć.
- `EVENT_CLIPS`: ścieżki 16 nagrań zdarzeń (bust, game shot, zwycięzca, komentarze do zera i osiągnięcia), do wczytania z wyprzedzeniem.
- Nagrania Snajpera: zapowiedzi pól `targets/s1.mp3`-`targets/s20.mp3`, `targets/d1.mp3`-`targets/d20.mp3`, `targets/t1.mp3`-`targets/t20.mp3`, `targets/25.mp3` i `targets/bull.mp3` oraz `events/sniper_miss_1.mp3`, `events/sniper_miss_2.mp3`, `events/sniper_hit.mp3` i `events/sniper_game_over.mp3`. Nie ma ich w `EVENT_CLIPS`, bo oryginalny głos ich nie ma, a X01 ich nie potrzebuje.
- `CHECKOUT_TRIPLE_MISS_CLIPS`: `events/checkout_triple_miss_1.mp3` i `events/checkout_triple_miss_2.mp3`, nagrania potrójnego pudła w treningu checkoutów. Też poza `EVENT_CLIPS`, z tego samego powodu.
- `allSniperTargets()`, `sniperTargetClip(target)` i `sniperTargetText(target, texts, spoken)`: 62 pola Snajpera (S1-S20, D1-D20, T1-T20, 25 i Bull), ścieżka nagrania zapowiedzi pola i jej tekst, na przykład „Double dwadzieścia” albo „Treble nineteen”. `SNIPER_MISS_CLIPS`, `SNIPER_HIT_CLIP` i `SNIPER_GAME_OVER_CLIP` to ścieżki pozostałych nagrań. Plik `sniper-speech.ts` ma tylko importy typów, więc skrypt nagrań w `spikes/voice` wczytuje go wprost.
- `requiredScores()`, `isRequiredScore(remaining)`, `requiredClip(remaining)` i `requiredText(remaining, texts, spoken)`: 162 wyniki, które da się zamknąć w jednej turze z double-out (2-170 bez 159, 162, 163, 165, 166, 168 i 169), sprawdzenie wyniku, ścieżka nagrania całego zdania i jego tekst, na przykład „Wymagane dwadzieścia cztery” albo „Required twenty-four”. `REQUIRED_PREFIX_CLIP` to nagranie samego wstępu dla oryginalnego głosu. Tych nagrań nie ma w `EVENT_CLIPS`. Plik `required-speech.ts` też ma tylko importy typów i korzysta z niego skrypt nagrań.
- `FINISHER_FAILED_CLIPS` (`events/finisher_failed_1.mp3` i `events/finisher_failed_2.mp3`) i `FINISHER_CLOSED_CLIP` (`events/finisher_closed.mp3`): ścieżki nagrań nieudanego podejścia i zamknięcia w Finisherze. Nie ma ich w `EVENT_CLIPS`, bo oryginalny głos nie ma tych nagrań. Plik `finisher-speech.ts` nie ma importów i korzysta z niego skrypt nagrań.
- `ACHIEVEMENT_CLIPS`: ścieżka nagrania dla każdego rodzaju osiągnięcia, w kolejności odczytu.
- `spokenNumber(value)`: liczba słownie po polsku, na przykład „sto”, „czterdzieści pięć”.
- `spokenNumberEn(value)`: liczba słownie po angielsku jak u callera PDC, na przykład „one hundred and twenty-eight”, „eighty-eight”. Zero to „No score”.
- `AnnouncerLanguage` (`pl` albo `en`), `ANNOUNCER_LANGUAGES`, `announcerTexts(language)` i `spokenTotal(value, language)`: język lektora, jego teksty i suma tury słownie.
- `soundEffectFor(events)`: `bust`, `fanfare_short` (wygrany leg, miejsce poza pierwszym w zabawie), `fanfare_long` (wygrany mecz, pierwsze miejsce w zabawie) albo `null`.
- `effectTones(effect)` i `effectDurationMs(effect)`: tony efektu i jego długość.
- `pl`: teksty komunikatów („Bust”, „Zwycięzca”, „Game shot”), dwa komentarze do zera („Tarcza wisi trochę wyżej”, „Następnym razem będzie lepiej”) teksty osiągnięć, na przykład „Nowy rekord tury” albo „Pierwsza setka”, i teksty Snajpera („Pudło”, „Trafione”, „Koniec gry”, „Single”, „Double”, „Treble”, „Dwadzieścia pięć”, „Bull”). Klucz `required` to wstęp wymaganego wyniku („Wymagane”), a `finisherFailed` i `finisherClosed` to teksty Finishera („Nie tym razem”, „Zamknięte”). Speaker czyta je, gdy brakuje nagrania.
- `en`: te same klucze po angielsku w stylu callera: „Bust”, „Game shot”, „Game shot, and the match”, „First ton”, „New turn record”, w Snajperze „Miss”, „Hit”, „Game over”, dla klucza `required` „Required”, w Finisherze „Not this time”, „Checked out” i inne. Typ `AnnouncerTexts` pilnuje, żeby oba języki miały te same klucze.

## Działanie announcera

- Serwer wysyła na jedną rzutkę paczkę wiadomości z tym samym `eventSeq`. Announcer zbiera zdarzenia domenowe i rodzaje osiągnięć (`achievement`) i reaguje raz, na `state_updated` z tym `eventSeq`. Wiadomość z innym `eventSeq` czyści oba bufory.
- Paczka daje najwyżej jeden komunikat. W X01 główny odczyt to zwycięzca (`match_won` albo pierwsze miejsce w zabawie, jedno z dwóch nagrań), bust (jedno z trzech nagrań), game shot albo suma tury, w tej kolejności ważności.
- Po sumie tury 0 idzie jeden z dwóch komentarzy, tylko gdy `options.zeroComments` zwraca `true`. Bust nigdy go nie dostaje.
- Potem idzie po jednym nagraniu na rodzaj osiągnięcia: `first_100`, `first_120`, `first_140`, `first_180`, `turn_record`, `checkout_record`, `shortest_leg`, `longest_leg`. Nagrania nie mają imienia, więc dwa `longest_leg` z jednego lega dają jedno nagranie.
- Na samym końcu idzie wynik wymagany od następnego gracza, na przykład „Wymagane dwadzieścia cztery”. Pochodzi z `turn_started` i jest tylko wtedy, gdy ten wynik da się zamknąć w jednej turze z double-out. Po cofnięciu lektor go nie powtarza, bo paczka cofnięcia nie ma `turn_started`.
- Game shot zastępuje sumę tury przy każdym `leg_won`, który nie kończy meczu (leg 1v1, zamknięcie w Solo 501), i przy drugim lub dalszym miejscu w zabawie.
- Najpierw gra efekt, potem głos. Głos czeka tyle ms, ile zwróci `EffectPlayer.play`.
- Nowy komunikat przerywa cały poprzedni. `throw_undone` też przerywa trwający komunikat. Paczka bez efektu i bez komunikatu (pierwsza i druga rzutka następnego gracza) niczego nie przerywa.
- Stan wysyłany po połączeniu nigdy nie jest czytany.

## Snajper

- Paczka ze zdarzeniem Snajpera daje komunikat tylko ze zdarzeń Snajpera, po jednej części na zdarzenie w kolejności paczki. Bez komentarzy do zera, osiągnięć, efektów i losowania.
- `sniper_missed` daje „Pudło”. Nieparzysta liczba rzutek w polu gra `events/sniper_miss_1.mp3`, parzysta `events/sniper_miss_2.mp3`. Z `tripleMiss: true` daje raz „Potrójne pudło” z nagraniami `events/checkout_triple_miss_1.mp3` i `_2.mp3` na zmianę, też według parzystości.
- `sniper_hit` daje „Trafione” i liczbę rzutek z nagraniem `scores/N.mp3`, na przykład „Trafione. Siedem”. Liczby bez nagrania sumy (na przykład 163) czyta syntezator, a powyżej 180 czyta cyfry.
- `sniper_target_started` zapowiada następne pole, na przykład „Double dwadzieścia”. Pierwszego pola lektor nie zapowiada, bo gracze właśnie wybrali pola w kreatorze.
- `sniper_finished` daje „Koniec gry”.
- Pominięcie pola (`sniper_skipped`) jest ciche. Pominięcie, które kończy pole albo grę, daje tylko zapowiedź następnego pola albo „Koniec gry”.
- Trafienie, które kończy pole, daje na przykład „Trafione. Siedem. Double sześć”, a ostatnie trafienie „Trafione. Siedem. Koniec gry”.
- Cofnięcie kroku Snajpera daje tylko `state_updated` z nowym `eventSeq`, więc niczego nie czyta.

## Finisher

- Paczka ze zdarzeniem Finishera daje komunikat tylko ze zdarzeń Finishera, w kolejności paczki. Bez komentarzy do zera, osiągnięć, efektów i losowania.
- `finisher_failed` daje „Nie tym razem”. Nieparzysta liczba nieudanych podejść gracza do zakończenia gra `events/finisher_failed_1.mp3`, parzysta `events/finisher_failed_2.mp3`.
- `finisher_closed` daje „Zamknięte” i liczbę podejść z nagraniem `scores/N.mp3`, na przykład „Zamknięte. Trzy”. Liczby bez nagrania sumy (na przykład 163) czyta syntezator, a powyżej 180 czyta cyfry.
- `finisher_target_started` zapowiada wymagany wynik zakończenia, na przykład „Wymagane czterdzieści”, w tej samej formie co w X01. Pierwszego zakończenia lektor nie zapowiada, bo gracze właśnie wybrali zakończenia w kreatorze.
- Gdy zmiana kolejności podmienia bieżące zakończenie, którego nikt nie zaczął, lektor czyta nowy wymagany wynik, chyba że to pierwsze zakończenie w grze.
- `finisher_finished` daje „Koniec gry” z nagraniem `events/sniper_game_over.mp3`.
- Pominięcie (`finisher_skipped`) jest ciche. Gdy po nim zaczyna się następne zakończenie albo kończy się gra, lektor czyta tylko wymagany wynik albo „Koniec gry”.
- Udane podejście, po którym zaczyna się następne zakończenie, daje na przykład „Zamknięte. Trzy. Wymagane czterdzieści”, a ostatnie w grze „Zamknięte. Trzy. Koniec gry”.
- Z `sniperClips: false` „Nie tym razem”, „Zamknięte”, liczbę podejść i „Koniec gry” czyta syntezator. Wymagany wynik zachowuje nagrania, bo ma je każdy głos, a ich formę wybiera tylko `requiredSentenceClips`.
- Cofnięcie kroku Finishera daje tylko `state_updated` z nowym `eventSeq`, więc niczego nie czyta.

## Testy

```sh
pnpm --filter @autoscore/audio test
```
