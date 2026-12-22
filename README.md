# AUTO Score

AUTO Score automatycznie liczy wynik w darcie. Trafienia wpisuje się ręcznie na klawiaturze w aplikacji (symulator trafień). Drugim źródłem trafień jest na razie telefon przy tarczy jako kamera, a kamera USB zostaje w planie jako zapas. Wyjście to wynik na żywo, głosowy odczyt wyniku i efekty dźwiękowe. Projekt działa lokalnie: serwer, baza i front stoją na jednym komputerze w sieci domowej, bez internetu. Da się go też wdrożyć na serwer za wspólnym hasłem, zobacz [deploy/README.md](deploy/README.md).

## Stan projektu

Działa dziś:

- Typy gier: mecz 1v1 (X01, best of 1, 3 lub 5), zabawa dla 2-4 graczy z rankingiem miejsc i trening. Trening ma pięć trybów:
  - Free run: swobodne rzucanie z licznikiem sesji, bez statystyk,
  - Solo 501: zejście z 501 do zera na zasadach X01,
  - „Końcówki”: losowe końcówki z przedziału 2-50 albo 51-100, z podpowiedzią trasy i przyciskami „Udało się”, „Nie udało się”, „Potrójne pudło” (skrót T, liczy się jak „Nie udało się”, a lektor mówi „Potrójne pudło!”) i „Nowa końcówka”. Po pudle końcówka zostaje do ponownej próby,
  - „Snajper”: 1-6 graczy rzuca w 2-6 wybranych pól, w każde aż do trafienia. Pole można pominąć, a tabela pokazuje wtedy ✗. Wygrywa najmniejsza liczba rzutek, a równe wyniki dzielą miejsce (ex aequo). Snajper nie liczy się do statystyk. Zasady są w sekcji [Snajper w skrócie](#snajper-w-skrócie),
  - „Finisher”: 1-6 graczy zamyka 2-6 wybranych wyników z przedziału 2-170, każdy aż do zamknięcia, w podejściach do 3 rzutek. Zakończenie można pominąć, a tabela pokazuje wtedy ✗. Wygrywa najmniejsza liczba podejść, a równe wyniki dzielą miejsce (ex aequo). Finisher nie liczy się do statystyk. Zasady są w sekcji [Finisher w skrócie](#finisher-w-skrócie).
- Formularz nowej gry na ekranie startowym: typ gry, gracze, dodawanie gracza (imię, avatar emoji, kolor, gość), punkty startowe, liczba legów, tryb treningu, przedział końcówek, w Snajperze karta „Pola do trafienia”, a w Finisherze karta „Zakończenia”. Obok lista gier do dokończenia.
- Ekran gry: pasek wyników z kolejką rzutów, trzy sloty rzutek, suma tury, karta zamknięcia, klawiatura (1-20, 25, Bull, Miss, „Reszta Miss”, S/D/T) ze skrótami klawiszowymi, „Cofnij”, panel lega z historią tur i przełączniki głosu i efektów. Rzutka do weryfikacji ma slot „do potwierdzenia” i okno niepewnej lotki z kandydatami, „Pudło lub odbita” i „Inne pole”, a „Do weryfikacji” w menu gry oznacza rzutkę ostatniej tury. Gdy rzutkę pierwsze rozstrzygnie inne urządzenie, na przykład telefon, okno znika, a ekran pokazuje „Lotka N: wybrano … na innym urządzeniu.”
- Stan na żywo przez WebSocket, z ponownym połączeniem po zerwaniu.
- Głosowy odczyt wyniku tury, komunikaty „Bust” i „Zwycięzca”, komunikaty osiągnięć i efekty dźwiękowe. W grach X01 lektor mówi po turze, ile potrzebuje następny gracz, na przykład „Wymagane dwadzieścia cztery”, gdy da się to zamknąć w jednej turze. W Snajperze lektor zapowiada kolejne pola, mówi „Pudło”, „Trafione” z liczbą rzutek i „Koniec gry”. W Finisherze mówi „Nie tym razem”, „Zamknięte” z liczbą podejść, „Wymagane …” przed następnym zakończeniem i „Koniec gry”.
- Statystyki: ranking graczy z kafelkami rekordów, karta gracza z profilem i czterema wykresami z ostatnich 7 dni (forma, średnia dnia, trafienia T20 / T19 / T18 i % doubli), bilans 1v1 (head-to-head) i widok „Overall” ze wszystkimi grami liczonymi do statystyk razem. Ranking i karta gracza mają filtr typu gier, a wszystkie te widoki poza wykresami także filtr okresu. Wykresy pokazują zawsze ostatnie 7 dni.
- Historia wszystkich gier z filtrem typu.
- Porzucanie i wznawianie gry.
- Ustawienia urządzenia: układ klawiatury (koło albo siatka), głos, efekty, komentarze do tury za 0 i podpowiedzi zamknięcia na ekranie gry. W sekcji „Kamera” paruje się telefon kodem QR, a lista pokazuje sparowane telefony z ostatnim kontaktem, licznikiem zdjęć („Zdjęcia: N · z rzutką: M”), zajętym miejscem („Miejsce: 12,3 MB”), przełącznikiem „Rzuty z kamery”, przyciskiem „Pobierz zdjęcia (ZIP)” i przyciskiem „Odłącz”. Po pobraniu pojawia się „Usuń pobrane zdjęcia z serwera”. Okno potwierdzenia pokazuje liczbę zdjęć i zwolnione miejsce, a usuwa tylko zdjęcia z pobranego pliku. Przycisk znika po wyjściu z ekranu. Zdjęcia gry, której nie da się już połączyć z rzutkami, serwer usuwa sam.
- Podsumowanie po końcu gry. Mecz 1v1 ma karty legów z czasem, wykres zejścia z wyniku w ostatnim legu oraz przyciski „Rewanż” i „Nowy mecz”. Zabawa ma tabelę miejsc i ten sam wykres.
- Opcjonalne logowanie wspólnym hasłem, gdy serwer ma ustawione `AUTOSCORE_PASSWORD`.
- Turnieje w trzech formatach: liga (każdy z każdym), puchar (drabinka) oraz grupa z play-off. Puchar i play-off mogą mieć mecz o 3. miejsce, a grupa z play-off także pocieszenie dla graczy spoza play-off. Turniej zakłada kreator w formularzu nowej gry. Ekran turnieju ma tabelę, drabinkę i kolejkę meczów, a mecze turnieju gra się jak zwykłe mecze 1v1. Gracza da się wycofać (jego mecze stają się walkowerami), wynik meczu poprawić, a zakończony turniej zarchiwizować. Są też statystyki turnieju, strona meczu z przebiegiem legów, publiczny link tylko do odczytu z kodem QR i widok TV.

- Rzuty z kamery telefonu. Sparowany telefon (`#/camera`) pokazuje rysunek ustawienia i podgląd tylnej kamery z przybliżeniem oraz sam znajduje tarczę do kalibracji, a cztery punkty wskazane palcem na zdjęciu zostają jako zapas. Po zapisie kalibracji „Sprawdź lotkę” pokazuje odczyt detektora dla wbitej lotki (pole, pewność, powód niepewności i kandydaci) bez wysyłania czegokolwiek na serwer. W trybie pracy telefon fotografuje każdą wbitą lotkę i pustą tarczę po wyjęciu lotek, odczytuje lotkę detektorem w osobnym wątku i wysyła trafienie do aktywnej gry jak ręczny wpis, ze źródłem `phone-<id kamery>`. Odczyt z pewnością od progu `AUTOSCORE_PENDING_CONFIDENCE` liczy się od razu. Odczyt poniżej progu i lotka bez odczytanego pola (wysyłana z pewnością 0) czekają na weryfikację z kandydatami detektora, o ile próg nie jest ustawiony na `0`. Okno niepewnej lotki, na laptopie i na telefonie, pokazuje wycinek zdjęcia tej lotki z zaznaczonym grotem. Kto pierwszy wybierze, na laptopie albo na telefonie, ten rozstrzyga. Ręczna korekta i „Cofnij” zawsze wygrywają z kamerą. Przełącznik „Rzuty z kamery” w ustawieniach wyłącza wysyłanie trafień z danego telefonu, a zdjęcia dalej się zbierają. Laptop eksportuje zdjęcia jako zestaw oznaczony rzutkami gry, gdy w zakończonej grze serie zdjęć zgadzają się z turami, a każda lotka w etykietach ma źródło i znacznik potwierdzenia.

Jeszcze nie ma:

- Zmierzonej trafności detektora na prawdziwej tarczy. Zestaw `/fixtures` czeka na pierwsze nagrania, więc odczyt z telefonu warto na razie sprawdzać okiem.
- Przycisku „Nowa runda”. Nie ma go na ekranie gry, dopóki nie dostanie działania.
- Widoku TV ani nakładki dla zwykłej gry. Widok TV ma tylko turniej.
- W turniejach: kilku grup, kilku tarcz w interfejsie, drabinki podwójnej eliminacji i setów.

Plan ma 8 etapów:

1. Mac bez kamery: silnik, API, front z symulatorem, statystyki, audio.
2. Kamera przy tarczy: na razie telefon, kamera USB jako zapas.
3. Redesign wyglądu „Scena”.
4. Wzmocnienie po audycie kodu.
5. Turnieje.
6. Dwie kamery USB.
7. Mini PC.
8. Wersja online.

## Telefon jako kamera

iPhone przy tarczy fotografuje lotki i wysyła trafienia do gry w trakcie. Trasy, formaty i liczniki opisują [README serwera](packages/server/README.md) i [README frontu](packages/web/README.md).

### Ustawienie telefonu

1. Na laptopie otwórz „Ustawienia” i w sekcji „Kamera” wybierz „Dodaj telefon”.
2. Zeskanuj kod QR aparatem iPhone'a i otwórz link w Safari. Kod jest ważny 5 minut i działa raz. Nowy kod zastępuje poprzedni.
3. Postaw telefon z boku tarczy, około 1 m od ściany, i obróć go o około 45° w stronę tarczy. Linia rzutu jest 2,37 m od ściany, więc telefon nie stoi na drodze rzutek.
4. Przejdź kroki kreatora:
   - „Ustaw telefon”: rysunek ustawienia z góry.
   - „Kadr”: „Włącz kamerę” i przybliżenie „1x”, „1,5x”, „2x”, „3x” albo „Dopasuj”.
   - „Kalibracja”: telefon sam szuka tarczy. „20 nie tutaj” przesuwa numerację pól o jedno pole. Gdy automat nie znajdzie tarczy, „Wskażę palcem” pozwala wskazać cztery punkty na zdjęciu. „Zapisz ustawienie” zapisuje kalibrację. Potem „Sprawdź lotkę” pokazuje odczyt wbitej lotki bez wysyłania czegokolwiek na serwer, a „Zbieraj zdjęcia” włącza tryb pracy.

W trybie pracy zdjęcia i trafienia idą do ostatnio zmienionej gry w trakcie, poza treningiem „Końcówki” i Free run. Niepewną lotkę rozstrzyga ten, kto pierwszy wybierze, na laptopie albo na telefonie. Przełącznik „Rzuty z kamery” w ustawieniach wyłącza trafienia z telefonu, a zdjęcia dalej się zbierają. Ręczny wpis i „Cofnij” zawsze wygrywają z kamerą. „Odłącz” w ustawieniach unieważnia token telefonu, więc żeby go znowu użyć, trzeba go sparować od nowa.

### Wymagania przeglądarki

- iPhone z Safari. Android z Chrome nie jest testowany.
- Kamera działa tylko przez HTTPS, czyli pod adresem produkcyjnym z [deploy/README.md](deploy/README.md). Po zwykłym `http` z sieci domowej telefon się sparuje, ale zamiast kamery pokaże prośbę o HTTPS.
- Pod `localhost` albo `127.0.0.1` laptop nie pokazuje kodu QR, tylko prośbę o otwarcie aplikacji po adresie w sieci.
- Kamera włącza się dopiero po dotknięciu „Włącz kamerę”, bo iOS wymaga gestu.
- Póki kamera działa, telefon trzyma ekran włączony przez Screen Wake Lock. Przeglądarka bez tej funkcji pokazuje uwagę, a wtedy trzeba wyłączyć automatyczną blokadę: Ustawienia → Ekran i jasność → Automatyczna blokada → Nigdy.

### Prywatność zdjęć

- Z telefonu wychodzi tylko wycinek z tarczą i małym marginesem (promień o 10 % większy od zewnętrznej krawędzi pierścienia double), jako JPEG z dłuższym bokiem do 1024 px. Reszta kadru zostaje na telefonie.
- Zdjęcia leżą tylko na serwerze aplikacji, w katalogu `AUTOSCORE_PHOTOS_DIR`. Po przekroczeniu `AUTOSCORE_PHOTOS_MAX_MB` (domyślnie 500) serwer usuwa najstarsze.
- Zdjęcia gry, której nie da się już połączyć z rzutkami, na przykład porzuconej, serwer usuwa sam.
- Token kamery działa tylko na trasach kamery, a odczyt gry i weryfikacja rzutki tylko w aktywnej grze tej kamery.

### Eksport zestawu

- „Pobierz zdjęcia (ZIP)” przy telefonie w sekcji „Kamera” daje plik w formacie sesji `/fixtures`: zdjęcia lotek, `labels.json` i `calibration.json` wycinka.
- Etykiety mają tylko zakończone gry, w których serie zdjęć zgadzają się z turami. Gra dostaje etykiety w całości albo wcale.
- Każda lotka w etykietach ma źródło (`manual` albo `phone-<id kamery>`) i znacznik `verified`. Wpis ręczny jest zawsze potwierdzony, a trafienie z telefonu tylko po rozstrzygnięciu w oknie niepewnej lotki.
- Po pobraniu „Usuń pobrane zdjęcia z serwera” usuwa tylko zdjęcia z tego pliku.
- O tym, co trafi do `/fixtures`, decyduje autor projektu.

## Wymagania

- Node 24. `nvm use` czyta wersję z `.nvmrc`.
- pnpm 12. Dokładna wersja jest w polu `packageManager` w `package.json`.
- Dziś macOS. Docelowo mini PC z Linuksem.

## Instalacja i uruchomienie

```sh
nvm use
pnpm install
pnpm dev
```

`pnpm dev` uruchamia równolegle serwer (`http://localhost:3000`) i front (domyślnie `http://localhost:5173`). Aplikację otwierasz pod adresem frontu. Serwer z `pnpm dev` działa bez hasła, bo skrypt ustawia `AUTOSCORE_AUTH=off`, chyba że zmienna jest już ustawiona.

Tablet w tej samej sieci otwiera `http://<adres-IP-komputera>:5173`. Tablet potrzebuje tylko portu 5173, bo front przekazuje zapytania do API przez proxy `/api`. Jeśli macOS pyta o połączenia przychodzące, zezwól na nie w zaporze (Ustawienia systemowe, Sieć, Zapora).

Serwer przy starcie wykonuje migracje bazy. Plik bazy powstaje domyślnie w `packages/server/autoscore.sqlite`, bo pnpm uruchamia skrypty w katalogu pakietu. Pliki `*.sqlite` są w `.gitignore`.

Sam serwer, bez frontu, bez trybu watch i bez hasła:

```sh
AUTOSCORE_AUTH=off pnpm --filter @autoscore/server start
```

## Konfiguracja

Konfiguracja idzie przez zmienne środowiskowe.

| Zmienna | Domyślnie | Znaczenie |
|---|---|---|
| `PORT` | `3000` | Port serwera API. |
| `HOST` | `0.0.0.0` | Adres nasłuchu serwera. Domyślny pozwala połączyć się z innych urządzeń w sieci. |
| `DATABASE_PATH` | `autoscore.sqlite` | Ścieżka pliku SQLite, względna wobec katalogu, w którym działa proces serwera. |
| `AUTOSCORE_AUTH` | `on` | `on` wymaga hasła w `AUTOSCORE_PASSWORD`, bez niego serwer nie wstaje. `off` wyłącza logowanie, tylko do pracy lokalnej. `AUTOSCORE_PASSWORD`, `AUTOSCORE_TOKEN_SECRET` i błędy startu opisuje [README serwera](packages/server/README.md). |
| `AUTOSCORE_API_URL` | `http://localhost:3000` | Adres serwera, na który proxy Vite przekazuje `/api`. |
| `AUTOSCORE_MATCH_LOCK_MINUTES` | `5` | Ile minut po wpisie kończącym grę (rzutce albo weryfikacji) da się jeszcze cofać i oznaczać rzutki. `0` zamyka grę od razu. Wartość spoza samych cyfr albo większa niż `525600` (rok) zatrzymuje start z błędem `Invalid AUTOSCORE_MATCH_LOCK_MINUTES`. |
| `AUTOSCORE_PENDING_CONFIDENCE` | `0.8` | Próg pewności trafienia. Rzutka z `confidence` poniżej progu czeka na weryfikację (`pending`). Pusta wartość daje domyślny próg, `0` wyłącza czekanie. Wartość inna niż liczba dziesiętna od 0 do 1 (na przykład `0.65` albo `1`) zatrzymuje start z błędem `Invalid AUTOSCORE_PENDING_CONFIDENCE`. |
| `AUTOSCORE_PHOTOS_DIR` | `autoscore-photos` | Katalog na zdjęcia tarczy z telefonu, względny wobec katalogu, w którym działa proces serwera. Pusta wartość daje domyślny katalog. |
| `AUTOSCORE_PHOTOS_MAX_MB` | `500` | Limit miejsca na zdjęcia w MB. Po jego przekroczeniu serwer usuwa najstarsze zdjęcia. Wartość spoza samych cyfr, `0` albo większa niż `1000000` zatrzymuje start z błędem `Invalid AUTOSCORE_PHOTOS_MAX_MB`. |

`PORT` musi składać się z samych cyfr i nie przekraczać 65535. Inaczej serwer kończy pracę przy starcie z błędem `Invalid PORT`. Po zmianie `PORT` ustaw `AUTOSCORE_API_URL` na ten sam port, na przykład:

```sh
PORT=3100 AUTOSCORE_API_URL=http://localhost:3100 pnpm dev
```

## Trasy frontu

Front ma trasy w hashu adresu. Nieznana trasa przekierowuje na `#/`. Kolumna „Logowanie” dotyczy serwera z hasłem (`AUTOSCORE_AUTH=on`). Przy `AUTOSCORE_AUTH=off` żadna trasa nie pyta o hasło. Szczegóły ekranów są w [README frontu](packages/web/README.md#ekrany).

| Trasa | Ekran | Logowanie |
|---|---|---|
| `#/` | Nowa gra: formularz nowej gry i lista gier do dokończenia | tak |
| `#/matches/:id` | Ekran gry | tak |
| `#/stats` | Ranking graczy z kafelkami rekordów | tak |
| `#/stats/:playerId` | Karta gracza | tak |
| `#/history` | Historia gier | tak |
| `#/settings` | Ustawienia urządzenia | tak |
| `#/calibration` | Kalibracja z pliku | tak |
| `#/tournaments` | Zakończone turnieje. Trwający turniej przekierowuje na swój ekran | tak |
| `#/tournaments/new` | Kreator turnieju | tak |
| `#/tournaments/:id` | Turniej: tabela, drabinka, kolejka meczów i statystyki | tak |
| `#/tournaments/:id/matches/:matchId` | Mecz turnieju ze statystykami i przebiegiem legów | tak |
| `#/tournaments/:id/tv` | Widok TV turnieju | tak |
| `#/t/:id` | Publiczny podgląd turnieju, tylko do odczytu | nie |
| `#/t/:id/matches/:matchId` | Publiczny mecz turnieju | nie |
| `#/spectator` | Tryb kibica: gry w trakcie (krótki adres `/spectator` przekierowuje tutaj) | nie |
| `#/spectator/:matchId` | Tryb kibica: kto co rzucił, wynik na żywo i statystyki meczu | nie |
| `#/camera` | Telefon jako kamera: parowanie kodem, kreator i tryb pracy | nie, telefon dostaje token kamery z kodu |

### Tryb kibica i prywatność

`/spectator` (i `#/spectator`) jest otwarty bez hasła, także na serwerze z `AUTOSCORE_AUTH=on`. Każdy, kto zna adres serwera, widzi gry, które właśnie trwają (mecze 1v1 i zabawy, bez treningów): imiona graczy, avatar tylko jako emoji (zdjęcie nigdy nie wychodzi), kolor, pozostały wynik, legi, rzutki każdej tury i statystyki meczu. Gra znika z listy po zakończeniu albo po 60 min bez rzutki, a strona meczu jest dostępna jeszcze 15 min po rzutce kończącej. Nie da się stąd niczego zmienić: zapis dalej wymaga tokenu.

## API w skrócie

Typy żądań, odpowiedzi i wiadomości są zdefiniowane tylko w [packages/schema](packages/schema/README.md) (Zod).

| Metoda | Ścieżka | Opis |
|---|---|---|
| `GET` | `/players` | Lista graczy bez gości, posortowana po imieniu. |
| `POST` | `/players` | Nowy gracz (`CreatePlayerRequest`: `name` 1-40 znaków po obcięciu spacji, opcjonalny `avatar` (dokładnie jedno emoji, np. 🎯, 👍🏽 albo 🇵🇱; tekst daje 400), opcjonalny `color` 1-16, `guest` domyślnie `false`). Bez `color` gracz dostaje stały kolor wyliczony z `id`. Odpowiedź 201 z `Player`. Imię zajęte przez innego zapisanego, niezarchiwizowanego gracza daje 409 `player_name_taken` (nie dotyczy gości). |
| `POST` | `/matches` | Nowa gra (`CreateMatchRequest`, rodzaj w polu `type`). Odpowiedź 201 z `MatchSnapshot`. |
| `GET` | `/matches` | Lista gier (`MatchListItem`). Parametry: `status=unfinished`, `playerId`, `type` i `tournamentId`, łączone przez AND. Nieznany `tournamentId` daje pustą listę. Niepoprawna wartość parametru daje 400 `invalid_request`. |
| `GET` | `/matches/:id` | Bieżący stan gry (`MatchSnapshot`). Token kamery działa tylko na aktywnej grze kamery (tej z `GET /cameras/:cameraId/active-match`), a na każdej innej, także zakończonej, dostaje 403 `camera_forbidden`. |
| `POST` | `/matches/:id/throws` | Rzutka (`HitEvent`). Odpowiedź 201 z `{ throw, events, state }`. Rzutka z `confidence` poniżej `AUTOSCORE_PENDING_CONFIDENCE` czeka na weryfikację: tura się nie zamyka, a `events` są puste do czasu weryfikacji. Czwarta rzutka, gdy w turze czekają rzutki, daje 409 `turn_pending`. Opcjonalne `photoId` łączy rzutkę ze zdjęciem lotki z telefonu. Token kamery działa tylko na aktywnej grze kamery (inna daje 403 `camera_forbidden`) i tylko ze źródłem `phone-<id kamery>` (inne daje 400 `source_mismatch`). Kamera z wyłączonym przełącznikiem „Rzuty z kamery” dostaje 409 `camera_hits_off`. W Snajperze serwer porównuje trafienie z bieżącym polem: ten sam segment i mnożnik to trafienie, każde inne, także Miss, to pudło. Gdy czeka trafienie do weryfikacji, kolejne daje 409 `turn_pending`, a po ostatnim polu trafienie daje 409 `match_finished`. Trening checkoutów i Finisher dają 409 `throws_not_allowed`. |
| `GET` | `/matches/:id/throws/:throwId/photo` | Zdjęcie lotki rzutki (`image/jpeg`), czyli zdjęcie o `photoId` tej rzutki. Rzutka bez `photoId`, zdjęcie, które jeszcze nie doszło albo zostało usunięte, zdjęcie innej gry i nieznana gra albo rzutka dają 404 `not_found`, serwer bez katalogu zdjęć 503 `photos_disabled`. Token kamery działa tylko na aktywnej grze kamery. |
| `POST` | `/matches/:id/throws/:throwId/flag` | Oznaczenie rzutki ostatniej tury do weryfikacji przez gracza (`reason: "manual"`). Body jest opcjonalne (`CommandRequest`: `{ expectedSeq }`). Odpowiedź 200 z `{ throw, events, state }` (`ReviewResult`, `events` zawsze puste). Oznaczenie liczonej rzutki cofa ją i późniejsze rzutki tury do oczekiwania, więc może otworzyć zamkniętą turę, wygrany leg albo zakończoną grę. W zakończonej grze działa do `editableUntil`, a w meczu turnieju tylko do startu meczu zależnego od jego wyniku, jak cofnięcie. Rzutka z innej tury albo nieliczona daje 409 `throw_not_flaggable`, rzutka już czekająca 409 `throw_already_pending`. |
| `POST` | `/matches/:id/throws/:throwId/verify` | Weryfikacja rzutki czekającej na weryfikację (`VerifyThrowRequest`: `{ segment, multiplier, expectedSeq? }`). Odpowiedź 200 z `ReviewResult`, w którym `events` to zdarzenia doliczone tą weryfikacją. Rzutka dostaje podaną wartość, a czekające za nią rzutki tury liczą się po kolei. Gdy któraś zamknie turę (bust, zamknięcie lega albo trzecia rzutka), dalsze czekające nie liczą się wcale (`scoring: "void"`). Rzutka, która nie czeka na weryfikację, daje 409 `throw_not_pending`. Dwie weryfikacje tej samej rzutki naraz, na przykład z laptopa i z telefonu, idą po kolei: pierwsza wygrywa, druga dostaje 409 `throw_not_pending`. W Snajperze weryfikacja porównuje podaną wartość z bieżącym polem i zapisuje trafienie albo pudło. Token kamery działa tylko na aktywnej grze kamery, a na innej dostaje 403 `camera_forbidden` i serwer nic nie zapisuje. |
| `GET` | `/matches/:id/review-queue` | Rzutki czekające na weryfikację w kolejności z logu (`ReviewQueue`: `{ matchId, eventSeq, throws }`). |
| `POST` | `/matches/:id/checkout-attempts` | Próba w treningu checkoutów (`CheckoutAttemptRequest`: `{ success, tripleMiss?, expectedSeq? }`). `tripleMiss: true` (potrójne pudło) tylko z `success: false`, inaczej 400 `invalid_request`. Potrójne pudło liczy się jak nieudana próba. Odpowiedź 201 z `MatchSnapshot`. Po udanej próbie `checkouts` ma nowy cel, po nieudanej ten sam. Sesje zapisane przed wprowadzeniem tej zasady dostają nowy cel po każdej próbie. Inna gra daje 409 `not_checkouts`, zakończony trening 409 `practice_ended`, a porzucony 409 `match_abandoned`. |
| `POST` | `/matches/:id/checkout-skips` | Pominięcie celu w treningu checkoutów: nowy cel bez próby. Body jest opcjonalne (`CommandRequest`: `{ expectedSeq }`, patrz niżej). Odpowiedź 201 z `MatchSnapshot`, w którym `attempts`, `successes` i `history` się nie zmieniają, a `skips` rośnie o 1. Błędy jak przy próbie, nieznana gra daje 404 `not_found`. |
| `POST` | `/matches/:id/sniper/darts` | Rzutka w Snajperze (`SniperDartRequest`: `{ hit, tripleMiss?, expectedSeq? }`): trafienie albo pudło w bieżące pole rzucającego. `tripleMiss: true` (potrójne pudło) dodaje trzy pudła jednym wpisem, więc jedno cofnięcie zdejmuje wszystkie trzy. Może być tylko z `hit: false`, inaczej 400. Odpowiedź 201 z `MatchSnapshot`. Trafienie zamyka pole gracza i przekazuje rzut dalej. Po ostatnim polu ostatniego gracza gra jest zakończona, a `sniper.ranking` i `placements` mają miejsca. Wpis ręczny wygrywa z kamerą: trafienie z kamery czekające na weryfikację odpada przed zapisem rzutki. Inna gra daje 409 `not_sniper`, porzucona 409 `match_abandoned`, a zakończona 409 `match_finished`. Złe body daje 400 `invalid_request`. |
| `POST` | `/matches/:id/sniper/skip` | Pominięcie bieżącego pola rzucającego w Snajperze: pole zostaje bez trafienia, z dotychczasowymi pudłami. Body jest opcjonalne (`CommandRequest`: `{ expectedSeq }`, patrz niżej). Odpowiedź 201 z `MatchSnapshot`. Czekające trafienie z kamery odpada jak przy rzutce. Błędy jak przy rzutce w Snajperze, nieznana gra daje 404 `not_found`. |
| `POST` | `/matches/:id/sniper/order` | Zmiana kolejności graczy albo pól w trakcie gry Snajper (`SniperOrderRequest`: `{ playerIds }` albo `{ targets }`, dokładnie jedno z dwóch, oraz `expectedSeq?`). Lista to pełna nowa kolejność. Przesunąć można tylko to, co się jeszcze nie zaczęło: graczy, którzy nie rzucili w bieżącym polu (także rzucającego z 0 rzutek), i pola, w które nikt nie rzucał. Rozegrane pola i gracze, którzy już rzucali w bieżącym polu, zostają na miejscu, a `sniper.movablePlayers` i `sniper.movableTargets` mówią, co jest ruchome. Nowa kolejność graczy obowiązuje do końca gry. Odpowiedź 201 z `MatchSnapshot`. Gdy gra jest już w drugim albo dalszym polu, a zmiana pól podmienia bieżące pole, przed `state_updated` idzie `sniper_target_started` nowego pola. Inna gra daje 409 `not_sniper`, nieaktualne `expectedSeq` 409 `stale_state`, porzucona gra 409 `match_abandoned`, czekające trafienie z kamery 409 `turn_pending` (trafienie dalej czeka), zakończona gra 409 `match_finished`, a lista o innej długości, niebędąca permutacją bieżącej, przesuwająca rozpoczęty element albo bez zmian 409 `invalid_order`. Złe body, także z oboma albo żadnym z `playerIds` i `targets`, daje 400 `invalid_request`, nieznana gra 404 `not_found`. „Cofnij” zdejmuje zmianę kolejności jak każdy krok. |
| `POST` | `/matches/:id/finisher/attempts` | Próba w Finisherze (`FinisherAttemptRequest`: `{ success, expectedSeq? }`): udane albo nieudane podejście rzucającego, do 3 rzutek, do bieżącego checkoutu. Odpowiedź 201 z `MatchSnapshot`. Nieudana próba zostawia rzut temu samemu graczowi, a udana zamyka checkout i przekazuje rzut dalej. Po ostatnim checkoucie ostatniego gracza gra jest zakończona, a `finisher.ranking` i `placements` mają miejsca. Inna gra daje 409 `not_finisher`, nieaktualne `expectedSeq` 409 `stale_state`, porzucona gra 409 `match_abandoned`, a zakończona 409 `match_finished`. Złe body daje 400 `invalid_request`, nieznana gra 404 `not_found`. |
| `POST` | `/matches/:id/finisher/skip` | Pominięcie bieżącego checkoutu rzucającego w Finisherze: checkout zostaje niezamknięty, z dotychczasowymi nieudanymi próbami. Body jest opcjonalne (`CommandRequest`: `{ expectedSeq }`, patrz niżej). Odpowiedź 201 z `MatchSnapshot`. Błędy jak przy próbie w Finisherze. |
| `POST` | `/matches/:id/finisher/order` | Zmiana kolejności graczy albo checkoutów w trakcie gry Finisher (`FinisherOrderRequest`: `{ playerIds }` albo `{ targets }`, dokładnie jedno z dwóch, oraz `expectedSeq?`). Lista to pełna nowa kolejność. Przesunąć można tylko to, co się jeszcze nie zaczęło: graczy bez próby i pominięcia w bieżącym checkoucie i checkouty, do których nikt nie podchodził. Mówią o tym `finisher.movablePlayers` i `finisher.movableTargets`. Nowa kolejność graczy obowiązuje do końca gry. Odpowiedź 201 z `MatchSnapshot`. Gdy gra jest już w drugim albo dalszym checkoucie, a zmiana podmienia bieżący, przed `state_updated` idzie `finisher_target_started` nowego checkoutu. Lista o innej długości, niebędąca permutacją bieżącej, przesuwająca rozpoczęty element albo bez zmian daje 409 `invalid_order`. Złe body, także z oboma albo żadnym z `playerIds` i `targets`, daje 400 `invalid_request`. Pozostałe błędy jak przy próbie w Finisherze. „Cofnij” zdejmuje zmianę kolejności jak każdy krok. |
| `POST` | `/matches/:id/rest-miss` | Miss na resztę tury rzucającego (`RestMissRequest`: `{ eventId, expectedSeq? }`). Zapisuje 3, 2 albo 1 rzutkę (przy 0, 1 albo 2 rzutkach w turze) w jednej transakcji, ze `source: "rest-miss"`. Pierwsza dostaje `eventId` z żądania. Odpowiedź 201 z `{ throws, events, state }` (`RestMissResult`). Ponowne wysłanie tego samego `eventId` daje 200 z `throws: []`. Błędy jak przy rzutce: zakończona gra daje 409 `match_finished`, trening checkoutów, Snajper i Finisher 409 `throws_not_allowed`. Gdy w turze czeka rzutka do weryfikacji, daje 409 `turn_pending`. |
| `POST` | `/matches/:id/undo` | Cofnięcie ostatniej rzutki w kolejności z logu, także czekającej na weryfikację albo nieliczonej. Body jest opcjonalne (`CommandRequest`: `{ expectedSeq }`, patrz niżej). Odpowiedź 200 z `{ undoneThrowId, state }`. W zakończonej grze działa do `editableUntil` ze stanu gry (`finishedAt` plus `AUTOSCORE_MATCH_LOCK_MINUTES`), potem daje 409 `match_locked`. W meczu turnieju cofnięcie rzutki, która zakończyła mecz, daje 409 `match_locked` także przed `editableUntil`, gdy zaczął się już mecz zależny od jego wyniku (w grupie z play-off każdy mecz drabinki, w pucharze kolejne mecze drabinki). `editableUntil` tego nie uwzględnia. W treningu checkoutów cofa ostatnią próbę albo ostatnie pominięcie, przywraca poprzedni cel i zwraca `undoneThrowId: null`. W Snajperze najpierw odrzuca trafienie z kamery czekające na weryfikację i zwraca jego id, a kroki zostają bez zmian. Bez takiego trafienia cofa ostatni krok (rzutkę, pominięcie pola albo zmianę kolejności), także przez granicę gracza i pola. `undoneThrowId` to wtedy id trafienia z kamery, z którego powstał krok, a `null` dla wpisu ręcznego i zmiany kolejności. W Finisherze cofa ostatni krok (próbę, pominięcie checkoutu albo zmianę kolejności), także przez granicę gracza i checkoutu, i zawsze zwraca `undoneThrowId: null`. Zakończoną grę Snajper albo Finisher cofnięcie otwiera z powrotem, ale tylko do `editableUntil`, potem daje 409 `match_locked`. |
| `GET` | `/matches/:id/summary` | Podsumowanie gry (`MatchSummary`). Każdy wygrany leg w `legs` ma `durationMs`: czas od pierwszej do zamykającej rzutki lega w milisekundach, bez przerw między porzuceniem a wznowieniem. Zabawa ma pustą listę `legs`. Nieznana gra daje 404 `not_found`. |
| `GET` | `/matches/:id/legs` | Historia legów meczu 1v1, także turniejowego (`MatchLegs`). Jeden leg na każdy `legIndex` od 0 do bieżącego lega: zaczynający (`starterId`, na przemian od wylosowanego gracza), zwycięzca, zamknięcie i rzutki zwycięzcy (`null` w legu bez zwycięzcy), średnia i rzutki obu graczy w legu oraz zamknięte tury (`LegTurn`). Średnia lega liczy zamknięte tury gracza, a bust liczy rzutki za 0 punktów, więc w wygranym legu równa się średniej z `GET /matches/:id/summary`. Otwarta tura jest tylko w `currentDarts` stanu gry. Po wygranym legu trwającego meczu następny leg ma `turns: []`. Porzucony mecz zwraca to, co ma, z `finished: false`. Zabawa i trening dają 409 `not_a_match`, nieznana gra 404 `not_found`. |
| `GET` | `/players/:id/stats` | Statystyki gracza (`PlayerStats`), w tym `winRate` (procent wygranych z ukończonych meczów 1v1 i gier w zabawie, z jednym miejscem po przecinku, `null` bez ukończonych gier) i `t20Hits` (trafienia T20 w zamkniętych turach, także z bustem). Parametry: `type` (`all`, `match`, `casual`, `practice` albo `tournament`, domyślnie `all`) i `period` (`today`, `7d`, `30d` albo `all`, domyślnie `all`). `7d` i `30d` liczą tylko gry z `createdAt` nie starszym niż zegar serwera minus 7 albo 30 dni. `match` obejmuje wszystkie mecze 1v1, także turniejowe, a `tournament` tylko mecze 1v1 z turniejów. Odpowiedź ma pola `filter` i `period`. Nieznana wartość parametru daje 400 `invalid_request`, nieznany gracz 404 `not_found`. |
| `GET` | `/players/:id/form` | Forma gracza (`PlayerForm`): średnia z ukończonych legów każdej gry z ostatnich 7 dni, od najstarszej. Okno to dzisiaj i 6 poprzednich dni kalendarzowych w strefie `Europe/Warsaw` według zegara serwera, a gra należy do dnia swojego `createdAt`. Parametr `type` (`all`, `match`, `casual`, `practice` albo `tournament`, domyślnie `all`). `match` obejmuje wszystkie mecze 1v1, także turniejowe, a `tournament` tylko mecze 1v1 z turniejów. `period` jest pomijany. Odpowiedź ma pole `filter`. Nieznana wartość `type` daje 400 `invalid_request`, nieznany gracz 404 `not_found`. |
| `GET` | `/players/:id/daily` | Statystyki gracza dzień po dniu (`PlayerDailyStats`): 7 dni w tym samym oknie co forma, od najstarszego, ostatni to dzisiaj. Każdy dzień (`PlayerDay`) ma `date` (`YYYY-MM-DD`), `games`, `average` (suma punktów przez sumę rzutek ukończonych legów tego dnia, `null` bez nich), `t20Hits`, `t19Hits`, `t18Hits`, `doubleAttempts`, `doublesHit` i `doublesPercent` (`null` bez prób na double). Trafienia i double liczą zamknięte tury wszystkich gier dnia, także niezakończonych. Parametr `type` jak w formie, `period` jest pomijany. Nieznana wartość `type` daje 400 `invalid_request`, nieznany gracz 404 `not_found`. |
| `GET` | `/players/:id/head-to-head/:opponentId` | Bilans dwóch graczy z ukończonych meczów 1v1 (`HeadToHead`). Liczą się też mecze turniejowe. Parametr `period` (`today`, `7d`, `30d` albo `all`, domyślnie `all`). `7d` i `30d` liczą tylko gry z `createdAt` nie starszym niż zegar serwera minus 7 albo 30 dni. Odpowiedź ma pole `period`. Nieznana wartość parametru albo ten sam gracz dwa razy daje 400 `invalid_request`. |
| `GET` | `/stats/rankings` | Ranking graczy i rekordy (`StatsRankings`), w tym lista `winRate` (gracze z co najmniej 3 ukończonymi meczami 1v1 albo grami w zabawie, pusta dla `practice`), listy `t20Hits`, `t19Hits`, `t18Hits`, `t5Hits` i `t1Hits` (trafienia w potrójne pola) oraz `bullHits` i `outerBullHits` (trafienia Bull za 50 i Outer Bull za 25), wszystkie bez graczy z 0 trafień, lista `doublesPercent` (skuteczność na double, gracze z co najmniej 10 rzutkami na double) i lista `longestLeg` (najwięcej rzutek w wygranym legu). Parametry: `type` (`all`, `match`, `casual`, `practice` albo `tournament`, domyślnie `all`) i `period` (`today`, `7d`, `30d` albo `all`, domyślnie `all`). `7d` i `30d` liczą tylko gry z `createdAt` nie starszym niż zegar serwera minus 7 albo 30 dni. `match` obejmuje wszystkie mecze 1v1, także turniejowe, a `tournament` tylko mecze 1v1 z turniejów. Odpowiedź ma pola `filter` i `period`. Nieznana wartość parametru daje 400 `invalid_request`. |
| `GET` | `/stats/overall` | Wszystkie gry liczone do statystyk razem, bez filtra po typie (`StatsOverall`). Parametr `period` (`today`, `7d`, `30d` albo `all`, domyślnie `all`). `7d` i `30d` liczą tylko gry z `createdAt` nie starszym niż zegar serwera minus 7 albo 30 dni. Odpowiedź ma pole `period`. Nieznana wartość parametru daje 400 `invalid_request`. |
| `GET` | `/stats/finishing-doubles` | Double, którymi zamykano legi w grach liczonych do statystyk (`FinishingDoubles`): wszystkie użyte, od najczęstszego, przy remisie wyższy segment (Bull przed D20). Rzutka zamykająca to ostatnia rzutka tury, która zeszła do zera. Parametry `type` i `period` jak w rankingu, opcjonalny `playerId` zawęża do jednego gracza (nieznany gracz daje 404). Bez `playerId` liczą się wszyscy zapisani gracze, bez gości. |
| `POST` | `/tournaments` | Nowy turniej (`CreateTournamentRequest`). Serwer losuje kolejność graczy. Odpowiedź 201 z `TournamentView` (`eventSeq: 1`). Nieznany gracz daje 400 `unknown_player`, zarchiwizowany 400 `archived_player` (goście są dozwoleni). Gdy inny turniej trwa i nie jest zarchiwizowany, 409 `tournament_active`. |
| `GET` | `/tournaments` | Lista turniejów (`TournamentListItem`), od najnowszego. Parametry: `status` (`in_progress` albo `finished`) i `archived=include`. Bez `archived=include` zarchiwizowane turnieje są ukryte. |
| `GET` | `/tournaments/:id` | Bieżący widok turnieju (`TournamentView`), także zarchiwizowanego. Średnie meczów (`Fixture.averages`) i tabeli (`StandingRow.average`) liczą zamknięte tury powiązanych meczów, a bust liczy rzutki za 0 punktów. Mecz ma średnie tylko w statusie `finished`, gdy obaj gracze mają zamkniętą turę. Walkower nie ma ich nigdy. Tabela sumuje mecze grupy bez walkowerów. Nieznany turniej daje 404 `not_found`. |
| `GET` | `/tournaments/:id/stats` | Statystyki turnieju (`TournamentStats`), także zarchiwizowanego. Jeden wiersz na gracza w kolejności zgłoszenia, z gośćmi. Bilans i legi liczą każdy mecz z wynikiem w każdej fazie, także walkower (N:0) i korektę. Rzutki, średnia, First 9, 100+, 140+, 180, najwyższe zamknięcie i najlepszy leg liczą tylko mecze o statusie `finished`. Rekordy (`records`): najwyższa średnia meczu, najwyższe zamknięcie, najkrótszy leg i najwyższa tura, z graczem, meczem turnieju i grą, przy remisie pierwszy osiągnięty, `null` bez wartości. Nieznany turniej daje 404 `not_found`. |
| `POST` | `/tournaments/:id/draw` | Ponowne losowanie kolejności. Body jest opcjonalne (`CommandRequest`). Odpowiedź 200 z `TournamentView`. Po starcie pierwszego meczu daje 409 `tournament_started`. |
| `POST` | `/tournaments/:id/fixtures/:fixtureId/start` | Start meczu turnieju jako zwykłego meczu 1v1. Body jest opcjonalne (`CommandRequest`). Odpowiedź 201 z `StartFixtureResult` (`{ matchId, tournament }`). Ponowny start tego samego meczu daje 200 z tym samym `matchId` i niczego nie zapisuje. Mecz, który nie jest gotowy (czeka na wyniki albo jest wolnym losem), daje 409 `fixture_not_ready`, a nieznany mecz 404 `not_found`. |
| `POST` | `/tournaments/:id/archive` | Archiwizacja zakończonego turnieju. Body jest opcjonalne (`CommandRequest`). Odpowiedź 200 z `TournamentView` z `archivedAt`. Trwający turniej daje 409 `tournament_not_finished`, a zarchiwizowany 409 `tournament_archived`. |
| `POST` | `/tournaments/:id/withdrawals` | Wycofanie gracza (`WithdrawPlayerRequest`: `{ playerId, expectedSeq? }`). Jego pozostałe mecze stają się walkowerami (`legsToWin`:0 dla rywala), rozegrane zostają w tabeli. Jego trwający mecz turnieju zostaje porzucony w tym samym zapisie i nie da się go wznowić. Odpowiedź 201 z `TournamentView`. Gracz spoza turnieju daje 400 `not_a_participant`, zakończony turniej 409 `tournament_finished`, a ponowne wycofanie 409 `already_withdrawn`. |
| `POST` | `/tournaments/:id/fixtures/:fixtureId/result` | Ręczna korekta wyniku zakończonego meczu turnieju (`CorrectResultRequest`: `{ legs, expectedSeq? }`, legi w kolejności slotów). Odpowiedź 200 z `TournamentView`, a wynik meczu ma `corrected: true`. Rzutki meczu się nie zmieniają. Działa też w zakończonym turnieju. Przy kilku korektach jednego meczu liczy się ostatnia. Nieznany mecz daje 404 `not_found`, mecz bez wyniku z gry (także walkower) 409 `fixture_not_finished`, zwycięzca bez dokładnie `legsToWin` legów albo przegrany z co najmniej tyloma 400 `invalid_result`, a mecz, od którego wyniku zależy mecz już rozpoczęty, 409 `dependent_started`. |
| `POST` | `/tournaments/:id/sharing` | Włączenie albo wyłączenie publicznego linku (`SharingRequest`: `{ sharing, expectedSeq? }`). Odpowiedź 200 z `TournamentView` z nowym `sharing`. Zmiana dopisuje `sharing_changed` i wysyła `tournament_updated`, a ta sama wartość niczego nie zapisuje. Działa też w zakończonym turnieju. Zarchiwizowany turniej daje 409 `tournament_archived`, niepoprawne body 400 `invalid_request`, nieznany turniej 404 `not_found`. |
| `GET` | `/public/tournaments/:id` | Publiczny widok turnieju (`PublicTournamentView`), bez tokenu. Gracze mają tylko imię, avatar emoji i kolor. Nieznane id, wyłączone udostępnianie i zarchiwizowany turniej dają tę samą odpowiedź 404 `not_found`. |
| `GET` | `/public/live` | Tryb kibica: gry w trakcie (`SpectatorList`), bez tokenu. Tylko mecze 1v1 i zabawy, bez treningów, porzuconych i zakończonych gier oraz bez gier bez wpisu od ponad 60 min. Najświeższa aktywność pierwsza. Odpowiedź jest pamiętana do 2 s. |
| `GET` | `/public/live/:matchId` | Tryb kibica: jeden mecz (`SpectatorMatch`: stan, rzutki otwartej tury, zamknięte tury każdego lega i `MatchSummary`), bez tokenu. Dostępny w trakcie gry i do 15 min po rzutce kończącej. Trening, porzucona, dawniej zakończona i nieznana gra dają tę samą odpowiedź 404 `not_found`. |
| `GET` | `/public/tournaments/:id/stats` | Publiczne statystyki turnieju (`PublicTournamentStats`), bez tokenu. Ta sama odpowiedź 404 co wyżej. |
| `GET` | `/public/tournaments/:id/matches/:matchId` | Publiczny mecz turnieju (`PublicTournamentMatch`: stan meczu, `MatchSummary` i `MatchLegs`), bez tokenu. Mecz spoza turnieju i nieznany mecz też dają tę samą odpowiedź 404. Publiczne trasy turnieju i trybu kibica mają wspólny limit 300 żądań na minutę z jednego adresu klienta, licząc też odpowiedzi 404. Ponad limit odpowiedź to 429 `too_many_requests` z `Retry-After`. Udane odpowiedzi są pamiętane do 5 s, a każda zmiana turnieju rozsyłana przez serwer od razu je czyści. |
| `POST` | `/cameras/pairing` | Jednorazowy kod parowania telefonu jako kamery. Odpowiedź 201 z `CameraPairingCode` (`code`, `expiresAt`). Kod jest ważny 5 minut. Nowy kod unieważnia poprzedni, niewykorzystany. |
| `POST` | `/cameras/pair` | Telefon wymienia kod na token urządzenia (`PairCameraRequest`: `code`, opcjonalne `name` 1-40 znaków). Nie wymaga tokenu. Odpowiedź 201 z `PairCameraResponse` (`token`, `camera`). Nieznany, przeterminowany albo zużyty kod daje 401 `invalid_pairing_code`. Po 10 nieudanych próbach w ciągu minuty z jednego adresu 429 `too_many_attempts` z `Retry-After`. |
| `GET` | `/cameras` | Lista sparowanych, nieodłączonych telefonów (`Camera`) z czasem parowania i ostatniego kontaktu oraz przełącznikiem `liveHits`, od najstarszego. |
| `PATCH` | `/cameras/:cameraId` | Przełącznik „Rzuty z kamery” (`UpdateCameraRequest`: `{ liveHits }`). Odpowiedź 200 z `Camera`. Nowy telefon ma go włączonego. Body niezgodne ze schematem daje 400 `invalid_request`, nieznana albo odłączona kamera 404 `not_found`. Tylko token aplikacji. |
| `GET` | `/cameras/me` | Kamera, do której należy token urządzenia (`Camera`). Bez tokenu kamery albo z tokenem aplikacji daje 401 `unauthorized`. |
| `DELETE` | `/cameras/:cameraId` | Odłączenie telefonu. Odpowiedź 204 bez body. Token tej kamery od razu przestaje działać. Nieznane albo już odłączone id daje 404 `not_found`. |
| `GET` | `/cameras/:cameraId/calibration` | Aktualna kalibracja tarczy kamery (`CameraCalibration`), czyli ostatnio zapisana. Token kamery działa tylko na własnym id, na innym daje 403 `camera_forbidden`. Nieznana albo odłączona kamera i kamera bez kalibracji dają 404 `not_found`. |
| `PUT` | `/cameras/:cameraId/calibration` | Zapis kalibracji tarczy (`CameraCalibration`: `imageWidth`, `imageHeight` i 4 punkty w obrazie). Odpowiedź 200 z zapisaną kalibracją. Każdy zapis dopisuje nowy wiersz, poprzednie zostają. Body niezgodne ze schematem daje 400 `invalid_request`, nieznana albo odłączona kamera 404 `not_found`, a token innej kamery 403 `camera_forbidden`. |
| `GET` | `/cameras/:cameraId/active-match` | Gra, którą telefon fotografuje (`CameraActiveMatch`): najpóźniej zmieniona gra w trakcie (`{ "match": { "id": … }, "liveHits": true }`, gdzie `liveHits` to przełącznik „Rzuty z kamery”), bez treningu checkoutów, Finishera i Free run. Bez takiej gry `{ "match": null, "liveHits": … }`. `liveHits` jest w odpowiedzi zawsze. Token kamery działa tylko na własnym id. Nieznana albo odłączona kamera daje 404 `not_found`. |
| `POST` | `/cameras/:cameraId/photos` | Zdjęcie tarczy z telefonu (`UploadCameraPhotoRequest`: `photoId`, `matchId`, `series` od 1 przez całą grę, `dart` 0-3 w serii, `takenAt`, kalibracja wycinka i JPEG w base64 do 2 MiB, bok do 1024 px). Odpowiedź 201 z `CameraPhoto`. Ponowne wysłanie tego samego `photoId` z tej samej kamery daje 200 z zapisanym zdjęciem i niczego nie zapisuje, z innej kamery 409 `photo_conflict`. Plik, który nie jest JPEG-iem, albo rozmiar inny niż w kalibracji daje 400 `invalid_photo`, nieznana gra 404 `not_found`, trening checkoutów, Snajper i Finisher 409 `throws_not_allowed`, a serwer bez katalogu zdjęć 503 `photos_disabled`. Zakończona albo porzucona gra przyjmuje zdjęcia. Body ponad 3 MiB daje 400 `invalid_request`. |
| `GET` | `/cameras/:cameraId/photos` | Licznik zdjęć kamery (`CameraPhotoSummary`: `photos`, `labelled`, `bytes`), bez zdjęć usuniętych przez limit, sprzątanie albo usunięcie eksportu. `labelled` to liczba zdjęć lotek z etykietą rzutki, czyli zdarzeń eksportu, gdy wszystkie ich pliki są na dysku. Tylko token aplikacji. |
| `GET` | `/cameras/:cameraId/photos/export` | Oznaczone zdjęcia kamery jako ZIP (`application/zip`, plik `autoscore-photos-<cameraId>.zip`) w formacie sesji `/fixtures`: katalog na grę i kalibrację wycinka z `labels.json`, `calibration.json` i zdjęciami `tNNN-dD.jpg`. Etykiety mają tylko zakończone gry, w których serie zdjęć zgadzają się z turami (opis w README serwera). Bez oznaczonych zdjęć pusty ZIP. Nagłówek `x-autoscore-export-id` niesie id zapisu eksportu, który pamięta zdjęcia z pliku. Serwer bez katalogu zdjęć daje 503 `photos_disabled`. Tylko token aplikacji. |
| `GET` | `/cameras/:cameraId/photos/exports/:exportId` | Zapis eksportu (`CameraPhotoExport`: `id`, `cameraId`, `createdAt`, `photos`, `bytes`). `photos` i `bytes` liczą zdjęcia eksportu, które są jeszcze na serwerze. Nieznany eksport, id w złym formacie i eksport innej kamery dają 404 `not_found`, serwer bez katalogu zdjęć 503 `photos_disabled`. Tylko token aplikacji. |
| `DELETE` | `/cameras/:cameraId/photos/exports/:exportId` | Usuwa z serwera zdjęcia eksportu, których jeszcze nie usunięto. Odpowiedź 200 z `CameraPhotoExportDeletion` (`photos`, `bytes` zwolnione tym wywołaniem). Ponowne usunięcie daje 200 z zerami. Zdjęcia spoza eksportu zostają. Błędy jak w `GET` tego adresu. Tylko token aplikacji. |
| WebSocket | `/matches/:id/live` | Strumień stanu i zdarzeń jednej gry. Token kamery działa tylko na aktywnej grze kamery. |
| WebSocket | `/tournaments/:id/live` | Widok jednego turnieju (`tournament_updated`). |

Rodzaje gry w `POST /matches`:

- `match`: dokładnie 2 różnych graczy w `playerIds`, `startingScore` 301, 501 lub 701 (domyślnie 301) i długość meczu: `bestOf` 1, 3 lub 5 albo `legsToWin` 1-9 (do N wygranych legów), nigdy oba naraz. Bez żadnego z nich mecz to best of 1. Oba pola naraz dają 400 `invalid_request`,
- `casual`: 2-4 różnych graczy i `startingScore` (domyślnie 301),
- `practice`: `practiceMode` `free_run`, `solo_501` albo `checkouts` i jeden gracz albo `sniper` lub `finisher` i 1-6 różnych graczy. `checkouts` wymaga `checkoutRange` (`2-50` albo `51-100`), a inne tryby go nie przyjmują. `sniper` wymaga `sniperTargets`: 2-6 różnych pól (`{ segment, multiplier }`, segment 1-20 z mnożnikiem 1-3 albo 25 z mnożnikiem 1 lub 2) w kolejności startowej. Inne tryby nie przyjmują pól. `finisher` wymaga `finisherTargets`: 2-6 różnych wyników 2-170, które da się zamknąć trzema rzutkami (bez 159, 162, 163, 165, 166, 168 i 169), w kolejności startowej. Inne tryby nie przyjmują tych wyników. Snajper i Finisher nie wchodzą do statystyk (`countsToStats: false`).

Okres statystyk (`period`): `today` liczy gry od północy dzisiejszego dnia w Polsce (strefa `Europe/Warsaw`, `STATS_TIME_ZONE`), niezależnie od strefy serwera. `7d` i `30d` liczą tylko gry, których `createdAt` jest nie starsze niż teraz minus 7 albo 30 dni (gra sprzed dokładnie 30 dni wchodzi do `30d`). „Teraz” to zegar serwera, nie urządzenia. Oba okresy są ruchome, nie kalendarzowe. `all` nie ma granicy i daje te same liczby co zapytanie bez parametru. Najczęstsze trafienia i podsumowanie gry nie mają okresu.

### Zdarzenie trafienia (`HitEvent`)

```json
{
  "eventId": "6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b",
  "matchId": "<MATCH_ID>",
  "source": "keypad",
  "sequence": 0,
  "segment": 20,
  "multiplier": 3,
  "confidence": 1,
  "detectedAt": "2026-10-18T18:30:12.345Z"
}
```

- `eventId`: UUID (małe lub wielkie litery). Ten sam `eventId` wysłany ponownie do tej samej gry nie dubluje rzutki.
- `source`: niepusty tekst, na przykład `keypad` albo `camera-1`.
- `sequence`: liczba całkowita od 0.
- `segment`: 0-20 albo 25. `multiplier`: 0-3.
- `confidence`: liczba od 0 do 1.
- `detectedAt`: data ISO w UTC zakończona `Z`. Przesunięcie strefy, na przykład `+02:00`, jest odrzucane.
- `review` (opcjonalne, od detektora): `reason` (`low_confidence`, `near_wire`, `detector_disagreement` albo `occlusion`), `candidates` (najwyżej 10 odczytów z `probability` od 0 do 1, domyślnie pusta lista), opcjonalne `frames` (`before` i `after`, ścieżki względne bez `..`) i opcjonalne `tip` (`{ x, y }` w pikselach). Serwer zapisuje je przy rzutce.

Rzutka z `confidence` poniżej `AUTOSCORE_PENDING_CONFIDENCE` (domyślnie 0.8) czeka na weryfikację. Serwer oznacza ją w logu z powodem z `review.reason` albo `low_confidence` i aktorem `system`. Rzutka na progu i powyżej liczy się od razu, nawet z `review`. Stan gry pokazuje rzutki ostatniej tury w `lastTurnThrows` (status `pending` albo `confirmed`, liczenie `counted`, `waiting` albo `void`), a `awaitingReview` mówi, czy któraś czeka.

Kodowanie: miss to `segment: 0, multiplier: 0`. Outer Bull to `segment: 25, multiplier: 1` (25 pkt). Bull to `segment: 25, multiplier: 2` (50 pkt, liczy się jako double). `segment: 25, multiplier: 3` jest odrzucane.

### Idempotencja i błędy

Ponowne wysłanie rzutki z tym samym `eventId` do tej samej gry daje 200 z zapisaną rzutką i `events: []`, jeśli `source`, `sequence`, `segment`, `multiplier`, `confidence`, `detectedAt`, `review` i `photoId` są takie same jak w zapisanej rzutce. Brak `photoId` po jednej stronie i jego obecność po drugiej to inna treść. Powtórzona rzutka do weryfikacji nie dostaje drugiego oznaczenia. Inna treść daje 409 `event_id_conflict`. W obu przypadkach serwer nic nie zapisuje i nic nie wysyła przez WebSocket. Ponowne wysłanie `rest-miss` z tym samym `eventId` działa tak samo i daje 200 z `throws: []`. Cofnięcie jest nowym wpisem w logu. Wiersz rzutki zostaje w bazie.

Dwadzieścia jeden komend przyjmuje opcjonalne `expectedSeq`: cofnięcie, próba i pominięcie checkoutu, rzutka, pominięcie pola i zmiana kolejności w Snajperze, próba, pominięcie checkoutu i zmiana kolejności w Finisherze, `rest-miss`, porzucenie (`POST /matches/:id/abandon`, `AbandonMatchRequest`), wznowienie (`POST /matches/:id/resume`), koniec treningu (`POST /matches/:id/end`), oznaczenie i weryfikacja rzutki oraz w turnieju ponowne losowanie, start meczu, archiwizacja, wycofanie gracza, korekta wyniku i udostępnianie (`POST /tournaments/:id/sharing`, `SharingRequest`). `expectedSeq` to ostatni `eventSeq`, który widział klient. Inna wartość niż bieżący `eventSeq` gry daje 409 `stale_state` z bieżącym stanem, a serwer nic nie zapisuje i nic nie wysyła przez WebSocket. Bez `expectedSeq` komenda działa na bieżącym stanie, więc dwa cofnięcia z rzędu zdejmują dwie rzutki. Cofnięcie, wznowienie, koniec treningu, pominięcie checkoutu (także w Finisherze), pominięcie pola w Snajperze, oznaczenie rzutki i trzy komendy turnieju czytają body jako JSON przy każdym `content-type`. Pusty albo niepoprawny JSON i wartość, która nie jest obiektem, znaczą brak body. Obiekt z niepoprawnym `expectedSeq`, na przykład `-1` albo `"3"`, daje 400 `invalid_request`. Kolejność sprawdzeń: błąd body (400), nieznana gra (404), błędy, które nie zależą od logu (`not_checkouts`, `not_sniper`, `not_finisher`, `not_practice`, `not_endable`, `not_a_participant`, `throws_not_allowed`), w `rest-miss` ponowne wysłanie, przy oznaczeniu i weryfikacji rzutka spoza logu tej gry (404), potem `stale_state`, a na końcu błędy zależne od logu, na przykład `match_finished`, `turn_pending` albo `nothing_to_undo`. Oznaczenie i weryfikacja sprawdzają je w kolejności `practice_ended`, `match_abandoned`, `match_locked`, a potem błędy silnika (`throw_not_flaggable`, `throw_already_pending`, `throw_not_pending`). Weryfikacja w Snajperze sprawdza tylko `match_abandoned`, a potem `throw_not_pending`. Dlatego powtórzony `rest-miss` daje 200 także z nieaktualnym `expectedSeq`.

W komendach turnieju `expectedSeq` porównujemy z `eventSeq` widoku turnieju, czyli najwyższym `seq` logu turnieju. Rzutki w meczach turnieju go nie zmieniają. `stale_state` ma wtedy pole `tournament` z bieżącym widokiem zamiast `state` (`TournamentStaleStateError`). Kolejność sprawdzeń: błąd body (400), nieznany turniej (404), przy starcie meczu ponowny start, przy wycofaniu gracz spoza turnieju (400 `not_a_participant`), potem `stale_state`, `tournament_archived`, a na końcu pozostałe błędy. Dlatego powtórzony start meczu daje 200 także z nieaktualnym `expectedSeq`. Przy wycofaniu te pozostałe błędy to kolejno `tournament_finished` i `already_withdrawn`. Przy korekcie to nieznany mecz (404), `fixture_not_finished`, `invalid_result` i `dependent_started`.

Każdy błąd ma postać `{ "error": "<kod>", "message": "<opis>" }` (`ApiError`). `stale_state` ma dodatkowo pole `state` z bieżącym `MatchSnapshot` (`StaleStateError`), a w komendach turnieju pole `tournament` z bieżącym `TournamentView` (`TournamentStaleStateError`).

| Kod | HTTP | Kiedy |
|---|---|---|
| `invalid_request` | 400 | Body nie pasuje do schematu, niepoprawny JSON, brak lub zły `content-type`. |
| `invalid_config` | 400 | Silnik odrzucił konfigurację gry albo turnieju. |
| `unknown_player` | 400 | `playerIds` zawiera nieznanego gracza. |
| `archived_player` | 400 | `playerIds` nowego turnieju zawiera zarchiwizowanego gracza. |
| `match_mismatch` | 400 | `matchId` w body różni się od `:id` w adresie. |
| `source_mismatch` | 400 | Rzutka z tokenem kamery, której `source` nie jest `phone-<id tej kamery>`. |
| `invalid_photo` | 400 | Zdjęcie z telefonu nie jest JPEG-iem albo ma inny rozmiar niż kalibracja wycinka. |
| `invalid_pairing_code` | 401 | Kod parowania kamery jest nieznany, przeterminowany albo już użyty. |
| `camera_forbidden` | 403 | Token kamery na trasie, która nie jest trasą kamery, albo na trasie innej kamery. Działa tylko na `GET /cameras/me`, `GET` i `PUT /cameras/:cameraId/calibration`, `GET /cameras/:cameraId/active-match` i `POST /cameras/:cameraId/photos` własnej kamery, na `GET /matches/:id`, `POST /matches/:id/throws`, `GET /matches/:id/throws/:throwId/photo` i `POST /matches/:id/throws/:throwId/verify` aktywnej gry kamery i na trasach publicznych. Inna gra daje 403. Oznaczenie rzutki, kolejka weryfikacji, przełącznik „Rzuty z kamery”, licznik, eksport i usuwanie zdjęć są tylko dla tokenu aplikacji. |
| `not_found` | 404 | Nieznana gra (GET, rzutka, cofnięcie, zdjęcie z telefonu, zdjęcie lotki), rzutka bez zdjęcia lotki, rzutka spoza logu gry przy oznaczeniu i weryfikacji, nieznany turniej albo mecz turnieju, nieznana albo odłączona kamera na trasach kamery, kamera bez kalibracji, nieznany eksport zdjęć albo eksport innej kamery, albo nieznana ścieżka. |
| `tournament_active` | 409 | Nowy turniej, gdy inny trwa i nie jest zarchiwizowany. |
| `tournament_started` | 409 | Ponowne losowanie po starcie pierwszego meczu turnieju. |
| `fixture_not_ready` | 409 | Start meczu turnieju, który czeka na wyniki innych meczów, jest wolnym losem albo już ma wynik. |
| `tournament_not_finished` | 409 | Archiwizacja trwającego turnieju. |
| `tournament_archived` | 409 | Komenda w zarchiwizowanym turnieju. |
| `match_finished` | 409 | Rzutka po końcu gry, także rzutka, pominięcie pola albo zmiana kolejności w zakończonym Snajperze i próba, pominięcie checkoutu albo zmiana kolejności w zakończonym Finisherze. |
| `throws_not_allowed` | 409 | Rzutka, `rest-miss`, oznaczenie albo weryfikacja rzutki lub zdjęcie z telefonu w treningu checkoutów i w Finisherze, które mają własne komendy zamiast rzutek. W Snajperze `rest-miss`, oznaczenie rzutki i zdjęcie z telefonu. |
| `not_checkouts` | 409 | Próba albo pominięcie checkoutu w grze, która nie jest treningiem checkoutów. |
| `not_sniper` | 409 | Rzutka, pominięcie pola albo zmiana kolejności Snajpera w grze, która nie jest Snajperem. |
| `not_finisher` | 409 | Próba, pominięcie checkoutu albo zmiana kolejności Finishera w grze, która nie jest Finisherem. |
| `not_endable` | 409 | Koniec treningu (`POST /matches/:id/end`) w Snajperze i Finisherze. Snajper kończy się ostatnim polem albo porzuceniem, a Finisher ostatnim checkoutem albo porzuceniem. Serwer nic nie zapisuje. |
| `not_a_match` | 409 | Historia legów (`GET /matches/:id/legs`) gry, która nie jest meczem 1v1. |
| `event_id_conflict` | 409 | `eventId` jest już użyty w innej grze albo w tej samej grze z innym trafieniem. |
| `stale_state` | 409 | `expectedSeq` różni się od bieżącego `eventSeq` gry albo turnieju. Body ma pole `state` z bieżącym stanem gry albo `tournament` z bieżącym widokiem turnieju. Serwer nic nie zapisuje. |
| `nothing_to_undo` | 409 | W logu nie ma rzutki do cofnięcia, w treningu checkoutów próby ani pominięcia, w Snajperze rzutki, pominięcia pola ani zmiany kolejności, a w Finisherze próby, pominięcia checkoutu ani zmiany kolejności. |
| `player_name_taken` | 409 | Imię zajęte przez innego zapisanego, niezarchiwizowanego gracza. Wielkość liter i nadmiarowe spacje się nie liczą. |
| `match_locked` | 409 | Cofnięcie, oznaczenie albo weryfikacja w zakończonej grze po `editableUntil` albo cofnięcie lub oznaczenie rzutki w zakończonym meczu turnieju, gdy zaczął się mecz zależny od jego wyniku. Serwer nic nie zapisuje. |
| `turn_pending` | 409 | Czwarta rzutka tury, gdy w turze czekają rzutki do weryfikacji, albo `rest-miss` lub koniec treningu, gdy któraś rzutka czeka. W Snajperze trafienie z kamery, gdy czeka poprzednie, i zmiana kolejności, gdy czeka trafienie z kamery (trafienie dalej czeka). Serwer nic nie zapisuje. |
| `invalid_order` | 409 | Zmiana kolejności w Snajperze albo Finisherze z listą o innej długości, niebędącą permutacją bieżącej kolejności, przesuwającą gracza, pole albo checkout, które już się zaczęły, albo bez zmian. Serwer nic nie zapisuje. |
| `throw_not_flaggable` | 409 | Oznaczenie rzutki spoza ostatniej tury, cofniętej albo nieliczonej (`void`). |
| `throw_already_pending` | 409 | Oznaczenie rzutki, która już czeka na weryfikację. |
| `throw_not_pending` | 409 | Weryfikacja rzutki, która nie czeka na weryfikację, także cofniętej albo już zweryfikowanej. |
| `fixture_not_finished` | 409 | Korekta wyniku meczu turnieju, który nie ma wyniku z gry (czeka, jest gotowy, trwa, jest walkowerem albo wolnym losem). |
| `invalid_result` | 400 | Korekta, w której zwycięzca nie ma dokładnie `legsToWin` legów meczu albo przegrany ma ich tyle samo lub więcej. |
| `dependent_started` | 409 | Korekta wyniku meczu turnieju, od którego zależy mecz już rozpoczęty. |
| `already_withdrawn` | 409 | Ponowne wycofanie tego samego gracza z turnieju. |
| `tournament_finished` | 409 | Wycofanie gracza z zakończonego turnieju. |
| `player_withdrawn` | 409 | Wznowienie porzuconego meczu turnieju, gdy jeden z jego graczy wycofał się z turnieju. |
| `camera_hits_off` | 409 | Rzutka z telefonu, który ma wyłączony przełącznik „Rzuty z kamery”. |
| `photo_conflict` | 409 | Zdjęcie z telefonu z `photoId`, który ma już zdjęcie innej kamery. |
| `not_a_participant` | 400 | Porzucenie gry (`POST /matches/:id/abandon`) z `playerId` gracza, który w niej nie gra, albo wycofanie z turnieju gracza, który w nim nie gra. |
| `too_many_requests` | 429 | Ponad 300 żądań na minutę z jednego adresu klienta do publicznych tras turnieju i trybu kibica (`/public/...`). Odpowiedź ma nagłówek `Retry-After` z liczbą sekund do ponownej próby. |
| `internal_error` | 500 | Nieoczekiwany błąd serwera. |
| `photos_disabled` | 503 | Zapis, eksport albo zapis eksportu (odczyt i usunięcie) zdjęć z telefonu na serwerze uruchomionym bez katalogu zdjęć. Serwer z `main.ts` zawsze ma katalog (`AUTOSCORE_PHOTOS_DIR`), więc ten kod daje tylko aplikacja zbudowana bez opcji `photos`, na przykład w testach. |

Żądania POST z body muszą mieć nagłówek `content-type: application/json`. Bez niego curl wysyła dane formularza, a serwer odpowiada 400 `invalid_request` („Unsupported Media Type”). Cofnięcie, wznowienie, koniec treningu, pominięcie checkoutu (także w Finisherze), pominięcie pola w Snajperze, oznaczenie rzutki oraz ponowne losowanie, start meczu i archiwizacja turnieju działają z tym nagłówkiem i bez niego.

### WebSocket

Adres bezpośredni: `ws://localhost:3000/matches/:id/live`. Przez proxy frontu: `/api/matches/:id/live`.

- Po połączeniu serwer wysyła jedno `state_updated` z bieżącym stanem.
- Po każdej nowej rzutce z `POST /matches/:id/throws`: `throw_registered`, przy rzutce do weryfikacji `throw_flagged`, potem zdarzenia domenowe, potem `state_updated`. Wszystkie mają ten sam `eventSeq`, czyli `seq` ostatniego zapisanego wpisu. Rzutka do weryfikacji nie daje zdarzeń domenowych.
- Po oznaczeniu rzutki: `throw_flagged`, potem `state_updated`, bez zdarzeń domenowych. Po weryfikacji: `throw_verified`, zdarzenia domenowe doliczone weryfikacją, osiągnięcia, potem `state_updated`. W obu paczkach wszystkie wiadomości mają ten sam `eventSeq`. `throw_flagged` i `throw_verified` niosą rzutkę jako `ReviewedThrow`. Przy dwóch weryfikacjach tej samej rzutki naraz `throw_verified` przychodzi raz, od tej, która wygrała.
- Po `rest-miss`: jedno `throw_registered` na każdą zapisaną rzutkę, każde z `eventSeq` swojej rzutki, potem zdarzenia domenowe i `state_updated` z `eventSeq` ostatniej rzutki. Wcześniejszy `eventSeq` mają tylko `throw_registered` poprzednich rzutek.
- W meczu 1v1 po zdarzeniach domenowych, a przed `state_updated`, mogą przyjść wiadomości `achievement` (rekord gracza albo pierwsza tura 100+, 120+, 140+ lub 180), z tym samym `eventSeq` co `state_updated`.
- Po cofnięciu: `throw_undone`, potem `state_updated`. W treningu checkoutów po próbie, pominięciu i cofnięciu tylko `state_updated`, a po potrójnym pudle `checkout_triple_miss`, potem `state_updated`, oba z tym samym `eventSeq`.
- W Snajperze po rzutce i pominięciu pola: zdarzenia domenowe (`sniper_missed`, po potrójnym pudle jedno z `tripleMiss: true`, `sniper_hit` albo `sniper_skipped`, po zamknięciu pola `sniper_target_started` następnego pola albo `sniper_finished` po ostatnim), potem `state_updated`, wszystkie z tym samym `eventSeq`. Trafienie z kamery daje najpierw `throw_registered`, a przy trafieniu do weryfikacji `throw_flagged` bez zdarzeń domenowych. Gdy rzutka albo pominięcie odrzuca czekające trafienie z kamery, najpierw przychodzi `throw_undone` z `eventSeq` odrzucenia. Po cofnięciu kroku tylko `state_updated`, a po odrzuceniu czekającego trafienia `throw_undone` i `state_updated`. Po zmianie kolejności graczy też tylko `state_updated`. Po zmianie kolejności pól tak samo, chyba że gra jest już w drugim albo dalszym polu, a zmiana podmienia bieżące pole. Wtedy przed `state_updated` przychodzi `sniper_target_started` nowego pola z tym samym `eventSeq`.
- W Finisherze po próbie i pominięciu checkoutu: zdarzenia domenowe (`finisher_failed`, `finisher_closed` albo `finisher_skipped`, a gdy ostatni gracz skończył checkout, `finisher_target_started` następnego albo `finisher_finished` po ostatnim), potem `state_updated`, wszystkie z tym samym `eventSeq`. Po cofnięciu i po zmianie kolejności graczy tylko `state_updated`. Po zmianie kolejności checkoutów tak samo, chyba że gra jest już w drugim albo dalszym checkoucie, a zmiana podmienia bieżący. Wtedy przed `state_updated` przychodzi `finisher_target_started` nowego checkoutu z tym samym `eventSeq`.
- Po wycofaniu gracza z turnieju mecz, który to wycofanie porzuciło, dostaje `state_updated` z ustawionym `abandonment`. Mecz porzucony już wcześniej nie dostaje nic.
- Nieznana gra: serwer zamyka połączenie z kodem 4404.
- Telefon łączy się z tokenem kamery w wiadomości `auth`. Z ustawionym hasłem działa to tylko na kanale aktywnej gry kamery. Inna gra, kanał turnieju, nieznany i odłączony token zamykają połączenie z kodem 4401 bez żadnej wiadomości (szczegóły w README serwera).

Zdarzenia domenowe: `turn_completed`, `bust`, `turn_started`, `leg_won`, `match_won`, `player_finished`, `casual_finished`. `turn_started` (kto teraz rzuca i ile mu zostało) jest ostatnim zdarzeniem domenowym paczki, która w grze X01 otwiera nową turę. Cofnięcie, oznaczenie rzutki i połączenie nigdy go nie wysyłają. Pełna unia wiadomości to `LiveMessage`.

Turniej ma osobny kanał: `ws://localhost:3000/tournaments/:id/live` (przez proxy frontu `/api/tournaments/:id/live`), z tymi samymi zasadami połączenia i hasła co kanał gry. Jedyna wiadomość to `tournament_updated` z pełnym `TournamentView` (`TournamentLiveMessage`). Serwer wysyła ją po połączeniu, po każdej komendzie turnieju, która coś zapisała, i po każdej zmianie wygranych legów w meczu turnieju (wygrany leg, także po weryfikacji, albo cofnięcie lub oznaczenie rzutki, która go wygrała). Nieznany turniej zamyka połączenie z kodem 4404.

### Przykład z curl

Serwer musi działać na `http://localhost:3000`. Identyfikatory z odpowiedzi wstaw w miejsce `<PLAYER_1_ID>`, `<PLAYER_2_ID>`, `<MATCH_ID>`.

1. Dwóch graczy (201):

   ```sh
   curl -i -X POST http://localhost:3000/players -H 'content-type: application/json' -d '{"name":"Anna","avatar":"🎯"}'
   curl -i -X POST http://localhost:3000/players -H 'content-type: application/json' -d '{"name":"Bartek"}'
   ```

2. Mecz 1v1 (201):

   ```sh
   curl -i -X POST http://localhost:3000/matches -H 'content-type: application/json' \
     -d '{"type":"match","playerIds":["<PLAYER_1_ID>","<PLAYER_2_ID>"],"startingScore":501,"bestOf":3}'
   ```

3. Jedna rzutka, T20 (201). Własny `eventId` daje `uuidgen`, a bieżący czas w UTC `date -u +%Y-%m-%dT%H:%M:%SZ`. Ten sam `eventId` w kolejnej grze daje 409 `event_id_conflict`, więc przy następnej grze wstaw nowy UUID.

   ```sh
   curl -i -X POST http://localhost:3000/matches/<MATCH_ID>/throws -H 'content-type: application/json' \
     -d '{"eventId":"6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b","matchId":"<MATCH_ID>","source":"curl","sequence":0,"segment":20,"multiplier":3,"confidence":1,"detectedAt":"2026-10-18T18:30:12Z"}'
   ```

4. To samo body jeszcze raz (200 z `"events":[]`): powtórz polecenie z kroku 3.

5. Cofnięcie (200 z `undoneThrowId` równym `id` rzutki z kroku 3):

   ```sh
   curl -i -X POST http://localhost:3000/matches/<MATCH_ID>/undo
   ```

## Struktura repozytorium

```
packages/
  engine/   silnik gry: czysta logika X01, zabawy, treningów (w tym Snajpera i Finishera) i turniejów
  schema/   kontrakt: schematy Zod i typy wspólne dla wszystkich pakietów
  server/   API REST i WebSocket, log zdarzeń w SQLite
  web/      front React (ekran startowy, ekran gry z klawiaturą, statystyki, historia, ustawienia, turnieje z widokiem TV i publicznym linkiem)
  audio/    głos i efekty dźwiękowe z wiadomości na żywo
  vision/   detekcja: geometria tarczy, homografia, kalibracja, interfejs detektora i ewaluacja
e2e/        testy end-to-end (Playwright) na konfiguracji produkcyjnej
deploy/     skrypty wdrożenia i kopie zapasowe (opis w deploy/README.md)
design/     tokeny motywu i makiety
spikes/     eksperymenty z kamerą, poza buildem i lintem
rollout/    manifest planu PR-ów
```

Pakiet `vision` ma czysty kod do przeglądarki (model tarczy w mm, homografię, kalibrację, format klatki, interfejs `Detector` i baseline) oraz narzędzia Node do ewaluacji. Źródła klatek i katalog `fixtures` jeszcze nie istnieją.

README pakietów: [engine](packages/engine/README.md), [schema](packages/schema/README.md), [server](packages/server/README.md), [web](packages/web/README.md), [audio](packages/audio/README.md), [vision](packages/vision/README.md).

## Komendy

```sh
pnpm test        # testy wszystkich pakietów (Vitest)
pnpm typecheck   # tsc w każdym pakiecie
pnpm lint        # ESLint na całym repo, ostrzeżenie też jest błędem
pnpm format      # formatuje repo Prettierem
pnpm format:check   # sprawdza formatowanie bez zmiany plików
pnpm e2e         # testy end-to-end w Chromium (opis w e2e/README.md)
pnpm --filter @autoscore/engine test   # testy jednego pakietu
```

Kod formatuje Prettier według `.prettierrc.json`: pojedyncze cudzysłowy i szerokość linii 140. Markdown i HTML nie są formatowane, listę wyłączeń ma `.prettierignore`. Commit jednorazowego formatowania jest w `.git-blame-ignore-revs`, więc `git blame` go pomija (lokalnie po `git config blame.ignoreRevsFile .git-blame-ignore-revs`, GitHub sam).

ESLint sprawdza reguły typescript-eslint z informacją o typach, a w `packages/web` także reguły React hooks. Testy `engine` i `schema` liczą pokrycie i nie przechodzą poniżej progów z ich `vitest.config.ts`.

CI (`.github/workflows/ci.yml`) ma 8 jobów:

- `test`: `pnpm test`, w tym progi pokrycia w `engine` i `schema`,
- `typecheck`: `pnpm typecheck`,
- `lint`: `pnpm lint` i `pnpm format:check`,
- `build`: build frontu z `VITE_BASE=/`, jak przy wdrożeniu,
- `smoke`: start serwera bez hasła na pustej bazie i `GET /players` z odpowiedzią 200,
- `e2e`: `pnpm e2e` na zbudowanym froncie i serwerze z hasłem,
- `deploy-scripts`: shellcheck i testy skryptów z `deploy/`,
- `audit`: `pnpm audit --prod --audit-level high`, nie przechodzi przy podatnościach wysokich i krytycznych w zależnościach produkcyjnych.

Dependabot co tydzień proponuje aktualizacje npm i GitHub Actions.

## Zasady gry (X01) w skrócie

- Wyjście double-out: leg zamyka double albo Bull.
- Bust, gdy wynik spadłby poniżej zera, zostałaby dokładnie 1 albo zero padłoby bez doubla. Gracz wraca do wyniku sprzed tury, a tura się kończy.
- Rzutka poza tarczą lub odbita to miss za 0 pkt.
- Wejście straight-in: punkty liczą się od pierwszej rzutki.
- Punkty startowe: 301, 501 lub 701 (domyślnie 301).
- Mecz 1v1: best of 1, 3 lub 5 legów (domyślnie 1). Pierwszego rzucającego losuje serwer, kolejne legi zaczynają gracze na przemian.
- Zabawa dla 2-4 graczy: kto zamknie leg, zajmuje kolejne miejsce i wypada z kolejki. Ostatni grający dostaje ostatnie miejsce.
- Trening: Free run to swobodne rzucanie bez końca, które nie liczy się do statystyk. Solo 501 to zejście z 501 do zera na zasadach X01. Trening checkoutów losuje cel z zakresu `2-50` albo `51-100`, nigdy ten sam dwa razy z rzędu. Gracz zgłasza, czy zamknął. Po pudle cel zostaje, a nowy cel losuje się po udanej próbie albo po pominięciu („Nowa końcówka”). Pominięcie nie jest próbą. Sesja nie liczy się do statystyk.

Pełne zasady są w [CLAUDE.md](CLAUDE.md).

## Snajper w skrócie

- Snajper to czwarty tryb treningu: Trening › „Snajper”. Gra w niego od 1 do 6 graczy, tak jak w Finishera, a pozostałe tryby treningu są dla jednego gracza.
- Gra ma od 2 do 6 pól, każde najwyżej raz: S, D albo T z 1-20, 25 (Outer Bull) i Bull. Kolejność startowa to kolejność pól na karcie, domyślnie kolejność wyboru. Strzałki ← i → na miejscu pola w formularzu przestawiają pola bez odznaczania. „Losuj” losuje tyle pól, ile jest wybranych (co najmniej 2), a przy pustej liście 4. „Wyczyść” czyści listę. „Start gry” działa od 2 pól.
- Gra idzie pole po polu. Gracze zaczynają w kolejności z listy „Kolejność rzucania” w podsumowaniu formularza. Lista zaczyna się w kolejności wyboru, a strzałki ↑ i ↓ ją zmieniają. Gracz rzuca, aż trafi, a potem rzuca następny. Gdy wszyscy skończą, gra przechodzi do następnego pola. W trakcie gry `POST /matches/:id/sniper/order` zmienia kolejność graczy albo pól, ale tylko tego, co się jeszcze nie zaczęło. Nowa kolejność graczy obowiązuje do końca gry. Bez takiej zmiany gracze rzucają w każdym polu w tej samej kolejności.
- Na ekranie gry „Zmień kolejność” pod tytułem włącza tryb zmiany kolejności. Gracze, którzy nie rzucali w bieżącym polu, dostają strzałki ↑ i ↓, a pola, w które nikt nie rzucał, ← i →. Każda strzałka od razu wysyła nową kolejność. W tym trybie „Pudło”, „Potrójne pudło” i „Trafione …” są wyłączone, a „Gotowe” kończy tryb.
- Gracz wpisuje tylko „Pudło”, „Potrójne pudło” (trzy pudła naraz, rzuca dalej ten sam gracz) albo „Trafione …”. Nie ma klawiatury rzutek, a pole, w które poszło pudło, nie jest zapisywane.
- Nie ma limitu rzutek. „Pomiń pole (✗)” po potwierdzeniu kończy bieżące pole gracza bez trafienia. Tabela pokazuje wtedy ✗ z liczbą rzutek oddanych przed pominięciem, na przykład „✗ (4)”.
- Wynik pola to liczba rzutek do trafienia włącznie: trafienie ósmą rzutką daje 8.
- Ranking: najpierw gracze, którzy trafili każde pole, od najmniejszej sumy rzutek. Za nimi gracze z co najmniej jednym ✗, od największej liczby trafionych pól, potem od najmniejszej sumy rzutek (rzutki z pominiętych pól też się liczą). Równe wyniki dzielą miejsce, a następne miejsce przepada (1., 1., 3.).
- Przykład remisu na 4 polach: A ma 2, 1, 2 i 1 rzutkę, czyli 6. B ma 3, 1, 1 i 1, też 6. C ma 1, ✗ po 2 rzutkach, 1 i 1, czyli 5. A i B zajmują ex aequo 1. miejsce, a C jest 3., bo pominął pole, choć ma najmniejszą sumę.
- „Cofnij” cofa ostatni wpis (pudło, trafienie, pominięcie albo zmianę kolejności), także przez granicę gracza i pola. Po końcu gry działa jeszcze przez `AUTOSCORE_MATCH_LOCK_MINUTES` (domyślnie 5 min), jak w X01.
- Skróty na ekranie gry: Spacja to „Pudło”, Enter to „Trafione …”. Są podpisane na przyciskach i nie działają przy otwartym oknie.
- Głos: lektor zapowiada pole na początku każdego pola poza pierwszym (np. „Double dwadzieścia”), mówi „Pudło” po każdym pudle, „Trafione” z liczbą rzutek po trafieniu i „Koniec gry” na końcu. Gdy gra jest już w drugim albo dalszym polu, a zmiana kolejności pól podmienia bieżące pole, lektor zapowiada nowe pole. Pominięcie pola jest ciche. Głos `og` nie ma nagrań Snajpera, więc te komunikaty czyta syntezator mowy przeglądarki. Cztery głosy ElevenLabs mają nagrania.
- Trafienie z kamery albo telefonu liczy się jako trafienie, gdy segment i mnożnik są równe bieżącemu polu. Każde inne, także Miss, to pudło. Ręczny wpis wygrywa z kamerą.
- Ekran Snajpera nie ma przycisków „Porzuć mecz” ani „Zakończ trening”, a lista gier do dokończenia nie ma przy nim „Porzuć: …” ani „Zakończ trening: …”. Niedokończona gra czeka w „Gry do dokończenia”, aż ktoś ją dokończy.
- Snajper nie liczy się do statystyk graczy, średnich ani % doubli (`countsToStats: false`). Jest w historii gier, a strona gry pokazuje tabelę wyników.
- Tryb kibica (`/spectator`) nie pokazuje jeszcze Snajpera, tak jak pozostałych treningów.
- Ekran końca gry pokazuje „Snajper · koniec gry”, tytuł „X wygrywa” albo „X i Y ex aequo”, tabelę wyników z ramką przy najlepszym trafieniu w każdym polu, trzy kafelki („Najszybciej trafione pole”, „Najtrudniejsze pole”, „Razem rzutek”) i przyciski „Na start” oraz „Jeszcze raz: te same pola”. Gdy grę otwarto z innego ekranu niż startowy, zamiast „Na start” jest „Zamknij” i wraca na tamten ekran.

Szczegóły ekranów są w [packages/web/README.md](packages/web/README.md). Endpointy Snajpera (`POST /matches/:id/sniper/darts`, `POST /matches/:id/sniper/skip`, `POST /matches/:id/sniper/order`, `POST /matches/:id/undo`) opisuje tabela API wyżej.

## Finisher w skrócie

- Finisher to piąty tryb treningu: Trening › „Finisher”. Gra w niego od 1 do 6 graczy. Zasady są takie jak w Snajperze, tylko celem jest zakończenie, a liczą się podejścia zamiast rzutek.
- Gra ma od 2 do 6 różnych zakończeń, czyli wyników z przedziału 2-170. Wyników 159, 162, 163, 165, 166, 168 i 169 nie da się zamknąć trzema rzutkami, więc aplikacja ich nie przyjmuje. Zamknięcie to double-out.
- Karta „Zakończenia” w formularzu ma pole „Zakończenie (2–170)”. Wpisany wynik dodaje „Dodaj” albo Enter, a Enter w tym polu nie zaczyna gry. Strzałki ← i → przestawiają zakończenia. „Zakres losowania” ma „2–50”, „51–100”, „101–170” i „Wszystkie” (domyślnie). „Losuj” losuje tyle zakończeń, ile jest wybranych (co najmniej 2), a przy pustej liście 4. „Wyczyść” czyści listę. „Start gry” działa od 2 zakończeń.
- Gra idzie zakończenie po zakończeniu. Gracze rzucają w kolejności z listy „Kolejność rzucania” w podsumowaniu formularza. Gracz ma kolejne podejścia do 3 rzutek, każde od pełnego wyniku, aż zamknie zakończenie albo je pominie. Potem rzuca następny. Gdy wszyscy skończą, gra przechodzi do następnego zakończenia.
- Po całym podejściu gracz wpisuje tylko „Nie udało się” albo „Udało się …”. Aplikacja nie zapisuje pól ani liczby rzutek, a „Potrójne pudło” tu nie istnieje. Karta bieżącego zakończenia zawsze pokazuje podpowiedzianą trasę.
- Nie ma limitu podejść. „Pomiń zakończenie (✗)” po potwierdzeniu kończy bieżące zakończenie gracza bez zamknięcia. Tabela pokazuje wtedy ✗ z liczbą nieudanych podejść, na przykład „✗ (4)” po 4 nieudanych.
- Wynik zakończenia to liczba podejść z udanym włącznie: zamknięcie w trzecim podejściu daje 3.
- Ranking: najpierw gracze, którzy zamknęli wszystko, od najmniejszej sumy podejść. Za nimi gracze z co najmniej jednym ✗, od największej liczby zamkniętych zakończeń, potem od najmniejszej sumy podejść (nieudane podejścia do pominiętych zakończeń też się liczą). Równe wyniki dzielą miejsce, a następne miejsce przepada (1., 1., 3.).
- Przykład remisu na 4 zakończeniach: A ma 2, 1, 2 i 1 podejście, czyli 6. B ma 3, 1, 1 i 1, też 6. C ma 1, ✗ po 2 podejściach, 1 i 1, czyli 5. A i B zajmują ex aequo 1. miejsce, a C jest 3., bo pominął zakończenie, choć ma najmniejszą sumę.
- „Zmień kolejność” działa jak w Snajperze. Przesunąć można tylko graczy, którzy nie zaczęli bieżącego zakończenia, i zakończenia, których nikt nie zaczął. Nowa kolejność graczy obowiązuje do końca gry. W tym trybie „Nie udało się” i „Udało się …” są wyłączone, a „Gotowe” kończy tryb.
- „Cofnij” cofa ostatni krok (podejście, pominięcie albo zmianę kolejności), także przez granicę gracza i zakończenia. Po końcu gry działa jeszcze przez `AUTOSCORE_MATCH_LOCK_MINUTES` (domyślnie 5 min).
- Skróty na ekranie gry: Spacja to „Nie udało się”, Enter to „Udało się …”. Nie działają przy otwartym oknie ani w trybie „Zmień kolejność”.
- Głos: lektor mówi „Nie tym razem” po nieudanym podejściu i „Zamknięte” z liczbą podejść po udanym („Zamknięte. Trzy”). Na początku każdego zakończenia poza pierwszym mówi „Wymagane …”, a na końcu gry „Koniec gry”. Gdy gra jest już w drugim albo dalszym zakończeniu, a zmiana kolejności podmienia bieżące, lektor zapowiada nowe. Pominięcie i „Cofnij” same są ciche.
- Nagrania: głos `og` ma w Finisherze własne nagrania tylko do „Wymagane …”. Pozostałe komunikaty Finishera, razem z liczbą podejść, czyta przy nim syntezator mowy przeglądarki. Cztery głosy ElevenLabs mają nagrania Finishera, a gdy pliku brakuje, komunikat czyta syntezator.
- Finisher nie przyjmuje pojedynczych trafień. Trafienie wysłane do gry dostaje 409 `throws_not_allowed` i jej nie zmienia. Sparowany telefon nigdy nie dostaje Finishera jako aktywnej gry, więc trafienie z jego tokenem kończy się 403 `camera_forbidden`.
- W interfejsie nie ma przy Finisherze „Porzuć” ani „Zakończ trening”. Niedokończona gra czeka w „Gry do dokończenia”, aż ktoś ją dokończy.
- Finisher nie liczy się do statystyk graczy, średnich ani % doubli (`countsToStats: false`). Jest w historii gier, a strona gry pokazuje tabelę wyników. Tryb kibica (`/spectator`) go nie pokazuje.
- Ekran końca gry pokazuje „Finisher · koniec gry” i tytuł „X wygrywa” albo „X i Y ex aequo”, a przy jednym graczu imię z liczbą podejść. Pod nim jest tabela wyników z ramką przy najmniejszej liczbie podejść do każdego zakończenia i trzy kafelki: „Najszybciej zamknięte”, „Najtrudniejsze zakończenie” i „Razem podejść”. Przyciski to „Na start” i „Jeszcze raz: te same zakończenia”. Gdy grę otwarto z innego ekranu niż startowy, zamiast „Na start” jest „Zamknij”.

Szczegóły ekranów są w [packages/web/README.md](packages/web/README.md). Endpointy Finishera (`POST /matches/:id/finisher/attempts`, `POST /matches/:id/finisher/skip`, `POST /matches/:id/finisher/order`, `POST /matches/:id/undo`) opisuje tabela API wyżej.

## Motyw i makiety

Motyw „Scena” to światło nad tarczą w ciemnej sali: ciepła czerń, kremowy tekst, czerwień tarczy jako jedyny akcent oraz fonty Barlow Condensed i Barlow. [design/theme.css](design/theme.css) to jedyne źródło kolorów, fontów, rozmiarów, promieni i cieni. Front importuje go w `packages/web/src/theme.css`. Kolor nie może sam nieść znaczenia: bust, wygrana i weryfikacja mają mieć też ikonę i tekst.

Zasady użycia motywu są w [design/scena/README.md](design/scena/README.md), wartości tokenów w [design/scena/tokens.json](design/scena/tokens.json), a makiety ekranów w [design/mockups/scena/](design/mockups/scena/). Liczby i gracze na makietach są przykładowe. Pliki `design/mockups/theme-a-*` to już tylko historyczne makiety dawnego motywu.

## Jak rozwijamy projekt

Projekt rośnie małymi PR-ami, po jednym kroku w każdym. PR trafia do `main` dopiero wtedy, gdy przechodzi wszystkie 8 jobów CI. Plan i decyzje są w [auto-score-dart-pomysly.md](auto-score-dart-pomysly.md), a zasady dla osób i agentów rozwijających kod w [CLAUDE.md](CLAUDE.md).
