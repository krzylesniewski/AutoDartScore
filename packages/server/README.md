# @autoscore/server

Serwer API: REST i WebSocket na Fastify. Jest jedynym źródłem prawdy o stanie gry.

Serwer zapisuje jako wpis w logu zdarzeń w SQLite:

- każdą rzutkę,
- każdą próbę i każde pominięcie checkoutu,
- każdą rzutkę (trafienie albo pudło) i każde pominięcie pola w Snajperze,
- każdą próbę i każde pominięcie checkoutu w Finisherze,
- każdą zmianę kolejności w Snajperze i Finisherze,
- każde cofnięcie,
- każde oznaczenie rzutki do weryfikacji i każdą weryfikację,
- każde porzucenie i wznowienie gry,
- zakończenie treningu.

Stan gry nie jest zapisywany. Serwer odtwarza go przez silnik z `@autoscore/engine`: rzutki, cofnięcia, oznaczenia i weryfikacje przez `replayThrowLog`, a próby i pominięcia checkoutu, rzutki, pominięcia pól i zmiany kolejności w Snajperze oraz próby, pominięcia i zmiany kolejności w Finisherze przez `replayGame`. W Snajperze oznaczenia, weryfikacje i odrzucenia trafień z kamery nie idą do silnika, bo decyzję o trafieniu w pole trzyma wpis `sniper_dart`. Status porzucenia wynika z wpisów porzucenia i wznowienia, a status `ended` z wpisu zakończenia treningu. Komendy jednej gry wykonują się po kolei, a różne gry nie blokują się nawzajem.

Trening checkoutów:

- Wiersz gry ma zakres i ziarno losowania celów, które serwer losuje raz przy utworzeniu, oraz zasadę losowania w kolumnie `checkout_rule`.
- Nowe sesje mają `repeat_on_miss` (po nieudanej próbie cel zostaje). Migracja `0006_checkout_rule` daje sesjom zapisanym wcześniej `new_each_attempt` (nowy cel po każdej próbie), więc odtwarzają się jak dotąd. Inne gry mają `null`.
- Ziarno i zasada nie wychodzą poza serwer.
- Wpisy w logu: `checkout_attempt` (z `success`, a potrójne pudło z `success = 0` i `reason = 'triple_miss'`, bez migracji), `checkout_attempt_undone`, `checkout_skipped` (`POST /matches/:id/checkout-skips`) i `checkout_skip_undone`.
- Cofnięcie zdejmuje ostatni krok, próbę albo pominięcie. Wpis cofnięcia, który nie pasuje do ostatniego kroku, to uszkodzony log.

Trening Snajper:

- Wiersz gry ma pola w kolumnie `sniper_targets` (migracja `0015_sniper`, inne gry mają `null`): etykiety pól po przecinku w kolejności startowej, na przykład `D20,D6,25,Bull`. Zmiana kolejności pól tej kolumny nie zmienia. `S`, `D` i `T` z numerem to pole 1-20 z mnożnikiem 1, 2 albo 3, `25` to Outer Bull, a `Bull` to Bull. Tekst czyta dopiero konfiguracja gry, więc zła etykieta psuje tylko tę grę.
- Wpisy w logu: `sniper_dart` (z `success`: 1 to trafienie, 0 to pudło, a potrójne pudło ma `success = 0` i `reason = 'triple_miss'`, bez migracji, `POST /matches/:id/sniper/darts`), `sniper_skipped` (`POST /matches/:id/sniper/skip`), `sniper_players_reordered` i `sniper_targets_reordered` (`POST /matches/:id/sniper/order`) oraz `sniper_step_undone`.
- Nowa kolejność jest w kolumnie `match_events.sniper_order` (migracja `0016_sniper_order`, inne wpisy mają `null`). Kolejność graczy to ich id po przecinku (id nadaje serwer, to UUID), a kolejność pól ma format etykiet z `sniper_targets`. Brak, pusty albo nieczytelny `sniper_order` przy wpisie zmiany kolejności to uszkodzony log. Migawka pokazuje bieżącą kolejność w `players`, `sniper.players` i `sniper.targets`, a ruchome elementy w `sniper.movablePlayers` i `sniper.movableTargets`. Zegar gry (`startedAt`) rusza od pierwszej rzutki albo pominięcia, a nie od zmiany kolejności.
- Trafienie z kamery (`POST /matches/:id/throws`) dostaje wiersz w `throws` (dla `eventId`, źródła, `confidence`, opisu weryfikacji i `photoId`), ale nie wpis `throw`. Serwer porównuje je z bieżącym polem raz, przy zapisie: ten sam segment i mnożnik to trafienie, każde inne to pudło. Wpis `sniper_dart` trzyma tę decyzję i `throw_id` odczytu, a odtworzenie jej nie przelicza.
- Trafienie z `confidence` poniżej `AUTOSCORE_PENDING_CONFIDENCE` dostaje tylko `throw_flagged` i nie jest krokiem. Weryfikacja zapisuje `throw_verified` i `sniper_dart` z tym samym `throw_id`. Póki trafienie czeka, żaden krok się nie zapisuje: kolejne trafienie z kamery i zmiana kolejności dają 409 `turn_pending` (wtedy `sniper.movablePlayers` i `sniper.movableTargets` mają same `false`), a ręczna rzutka, pominięcie i cofnięcie najpierw odrzucają czekające trafienie wpisem `undo`. Dlatego pole przy weryfikacji to pole, w które rzucono.
- Jest jeden rodzaj cofnięcia, bo cofnięcie zawsze zdejmuje ostatni krok: rzutkę, pominięcie albo zmianę kolejności. Cofnięcie bez kroku do zdjęcia to uszkodzony log.
- Gra kończy się ostatnim polem ostatniego gracza. `finishedAt` to czas ostatniego kroku, który się liczy, a cofnięcie po końcu działa do `editableUntil`, jak w X01. `POST /matches/:id/end` daje 409 `not_endable`.
- Komenda najpierw sprawdza krok w silniku, potem go zapisuje i wysyła zdarzenia domenowe silnika przed `state_updated`.
- Snajper nie wchodzi do statystyk graczy, bilansu ani `/public/live`. Telefon dostaje go jako aktywną grę i wysyła do niego trafienia, ale zdjęć lotek Snajpera serwer nie przyjmuje (409 `throws_not_allowed`).

Trening Finisher:

- Wiersz gry ma checkouty w kolumnie `finisher_targets` (migracja `0017_finisher`, inne gry mają `null`): liczby po przecinku w kolejności startowej, na przykład `121,40,87`. Zmiana kolejności checkoutów tej kolumny nie zmienia. Tekst czyta dopiero konfiguracja gry, więc zła liczba psuje tylko tę grę.
- Wpisy w logu: `finisher_attempt` (z `success`: 1 to zamknięcie, 0 to nieudana próba, `POST /matches/:id/finisher/attempts`), `finisher_skipped` (`POST /matches/:id/finisher/skip`), `finisher_players_reordered` i `finisher_targets_reordered` (`POST /matches/:id/finisher/order`) oraz `finisher_step_undone`.
- Nowa kolejność jest w kolumnie `match_events.finisher_order` (też `0017_finisher`, inne wpisy mają `null`): id graczy po przecinku albo checkouty w formacie `finisher_targets`. Brak, pusty albo nieczytelny `finisher_order` przy wpisie zmiany kolejności to uszkodzony log. Migawka pokazuje bieżącą kolejność w `players`, `finisher.players` i `finisher.targets`. Zegar gry (`startedAt`) rusza od pierwszej próby albo pominięcia, a nie od zmiany kolejności.
- Cofnięcie zdejmuje ostatni krok: próbę, pominięcie albo zmianę kolejności. Cofnięcie bez kroku do zdjęcia to uszkodzony log.
- Gra kończy się ostatnim checkoutem ostatniego gracza. `finishedAt` to czas ostatniego kroku, który się liczy, a cofnięcie po końcu działa do `editableUntil`. `POST /matches/:id/end` daje 409 `not_endable`.
- Komenda najpierw sprawdza krok w silniku, potem go zapisuje i wysyła zdarzenia domenowe silnika przed `state_updated`. Powtórzoną komendę chroni opcjonalne `expectedSeq`.
- Finisher nie przyjmuje trafień z kamery: rzutka, `rest-miss`, oznaczenie, weryfikacja i zdjęcie z telefonu dają 409 `throws_not_allowed`. Telefon nigdy nie dostaje go jako aktywnej gry, więc jego trafienie do tej gry kończy się 403 `camera_forbidden`.
- Finisher nie wchodzi do statystyk graczy, bilansu ani `/public/live`.

Profil gracza też nie jest nadpisywany:

- Wiersz w `players` zostaje taki, jak przy utworzeniu gracza. Każda zmiana imienia, avatara, koloru, archiwizacji albo zapisu gościa dopisuje do `player_changes` pełny profil z kolejnym `seq`.
- Każdy odczyt gracza bierze wiersz z najwyższym `seq`, więc gry, historia i ranking pokazują aktualne imię.
- Gracz bez wybranego koloru dostaje kolor 1-16 wyliczony z `id` (`defaultPlayerColor`), więc zawsze ten sam.
- Dwóch zapisanych, niezarchiwizowanych graczy nie może mieć tego samego imienia, bez względu na wielkość liter i nadmiarowe spacje. Dawne duplikaty zostają w danych, a serwer odrzuca z 409 `player_name_taken` tylko utworzenie albo zmianę, która tworzy nowy duplikat.

Weryfikacja rzutek:

| Zmienna | Domyślnie | Znaczenie |
|---|---|---|
| `AUTOSCORE_PENDING_CONFIDENCE` | `0.8` | Trafienie z `confidence` poniżej progu czeka na weryfikację. Pusta wartość daje domyślny próg, `0` wyłącza czekanie. Wartość inna niż liczba dziesiętna od 0 do 1 zatrzymuje start z błędem `Invalid AUTOSCORE_PENDING_CONFIDENCE: <wartość>`. |

- Rzutka poniżej progu dostaje w tej samej transakcji wpis `throw_flagged` z powodem z `review.reason` trafienia albo `low_confidence` i aktorem `system`. Trafienie na progu i powyżej liczy się od razu, a jego `review` zostaje tylko przy rzutce.
- `POST /matches/:id/throws/:throwId/flag` dopisuje `throw_flagged` z powodem `manual` i aktorem `player`. `POST /matches/:id/throws/:throwId/verify` dopisuje `throw_verified` z wartością rzutki i aktorem `player`. `GET /matches/:id/review-queue` zwraca rzutki czekające na weryfikację.
- Kolumny: `throws.review` (`HitReview` jako JSON, tylko gdy trafienie je miało) oraz `match_events.segment`, `multiplier` (wartość po weryfikacji) i `actor`. Powód oznaczenia jest w kolumnie `reason`. Dodaje je migracja `0013_throw_review`, a starsze wiersze mają `null`. Status `pending` wynika tylko z wpisów w logu, nigdy z porównania `confidence`, więc rzutki zapisane przed migracją dalej się liczą.
- `segment` i `multiplier` wiersza rzutki to zawsze pierwotny odczyt. Wartość po weryfikacji jest w logu, a statystyki, osiągnięcia, turniej i etykiety zdjęć biorą ją ze zdarzeń odtworzenia.
- Rzutka czekająca na weryfikację i rzutki za nią w tej samej turze nie liczą się i nie dają zdarzeń domenowych, więc głos czyta turę dopiero po weryfikacji. Czwarta rzutka takiej tury, `rest-miss` i koniec treningu dają 409 `turn_pending`.
- Komenda najpierw sprawdza w silniku stan z niezapisanym krokiem (`replayLog` z `extra`). Błąd silnika niczego nie zapisuje.

Turniej też ma log zdarzeń, opisany niżej w „Turnieje”.

Baza to SQLite przez wbudowany moduł `node:sqlite` i Kysely, bez natywnych bindingów. Migracje używają tylko typów text, integer i real i nie używają funkcji JSON, żeby dało się przejść na PostgreSQL.

## Uruchomienie

```sh
pnpm --filter @autoscore/server dev     # node --watch, restart po zmianie kodu
AUTOSCORE_AUTH=off pnpm --filter @autoscore/server start
```

Oba skrypty uruchamiają `src/main.ts` przez `jiti`, bez kroku budowania. Przy starcie serwer wykonuje migracje. `start` bez hasła wymaga `AUTOSCORE_AUTH=off`, inaczej serwer nie wstaje. `dev` ustawia `AUTOSCORE_AUTH=off`, chyba że zmienna jest już ustawiona. Z hasłem ustawionym w powłoce `pnpm dev` wymaga więc `AUTOSCORE_AUTH=on`, inaczej zatrzymuje się na błędzie konfliktu (niżej). Zmienne `PORT`, `HOST` i `DATABASE_PATH`, trasy API i przykład z curl opisuje [README w katalogu głównym](../../README.md).

## Hasło i CORS

Serwer może działać w internecie za jednym wspólnym hasłem. Hasło jest domyślnie wymagane: bez `AUTOSCORE_PASSWORD` serwer wstaje tylko z jawnym `AUTOSCORE_AUTH=off`, przeznaczonym do pracy lokalnej. Nagłówki CORS są domyślnie wyłączone (front w trybie dev woła API przez proxy Vite).

| Zmienna | Domyślnie | Znaczenie |
|---|---|---|
| `AUTOSCORE_AUTH` | `on` | `on` wymaga hasła. `off` wyłącza logowanie, a serwer zapisuje przy starcie ostrzeżenie `Authentication is off (AUTOSCORE_AUTH=off)` w logu. `off` razem z niepustym `AUTOSCORE_PASSWORD` zatrzymuje start błędem `AUTOSCORE_AUTH=off conflicts with AUTOSCORE_PASSWORD`. Pusta wartość znaczy `on`, a każda inna niż `on` i `off` daje `Invalid AUTOSCORE_AUTH`. |
| `AUTOSCORE_PASSWORD` | brak | Wspólne hasło. Przy `AUTOSCORE_AUTH=on` brak hasła albo pusta wartość zatrzymuje start błędem `Missing AUTOSCORE_PASSWORD`, a hasło przykładowe z `deploy/autoscore.env.example` (także ze spacjami wokół) błędem `Invalid AUTOSCORE_PASSWORD`. Przy `AUTOSCORE_AUTH=off` musi być puste, a `AUTOSCORE_TOKEN_SECRET` jest wtedy pomijany. |
| `AUTOSCORE_TOKEN_SECRET` | brak | Klucz do podpisu tokenów, co najmniej 32 znaki. Wymagany, gdy hasło jest ustawione. Bez niego serwer nie wstaje (`Missing AUTOSCORE_TOKEN_SECRET`), a za krótki daje `Invalid AUTOSCORE_TOKEN_SECRET`. |
| `AUTOSCORE_CORS_ORIGIN` | brak (wyłączone) | Lista originów frontu po przecinku, np. `https://front.example,http://localhost:5173`. Spacje i puste wpisy są pomijane. |
| `AUTOSCORE_TRUST_PROXY` | `off` | `on` bierze adres klienta z nagłówka `X-Forwarded-For`. Ustaw `on` tylko za reverse proxy, inaczej zostaw `off`. Pusta wartość znaczy `off`, a każda inna niż `on` i `off` zatrzymuje start błędem `Invalid AUTOSCORE_TRUST_PROXY`. |

Sekret wygenerujesz przez `openssl rand -hex 32`. Token jest podpisany HMAC-SHA256 i ważny 30 dni. Klucz podpisu powstaje z sekretu i hasła. Serwer nie przechowuje tych tokenów, więc nowe hasło albo nowy sekret wylogowuje wszystkie urządzenia zalogowane hasłem. Tokenów kamer to nie dotyczy (niżej, „Tokeny kamer”). Tokeny wydane przed tą wersją serwer odrzuca, więc każde urządzenie loguje się raz od nowa.

Każdy wpis w `AUTOSCORE_CORS_ORIGIN` musi być samym originem: schemat, host i opcjonalny port, bez ścieżki i bez końcowego ukośnika. `https://front.example/`, `https://front.example/app`, `*` albo `front.example` zatrzymują start błędem `Invalid AUTOSCORE_CORS_ORIGIN`, bo nigdy nie pasowałyby do nagłówka `Origin` z przeglądarki.

### HTTP

- `GET /health` zwraca `{ "status": "ok" }` i nigdy nie wymaga tokenu.
- `POST /auth/login` z `{ "password": "…" }` zwraca `{ "token": "…", "expiresAt": "…" }`. Trasa istnieje tylko z ustawionym hasłem, inaczej odpowiada 404. Złe hasło daje 401 `invalid_password`, a niepoprawne body 400.
- Po 10 nieudanych logowaniach z jednego adresu klienta w ciągu minuty serwer odpowiada temu adresowi 429 `too_many_attempts` z nagłówkiem `Retry-After` w sekundach, nawet na poprawne hasło. Po 100 nieudanych logowaniach w ciągu minuty ze wszystkich adresów razem 429 dostaje każdy klient. Oba limity są trzymane w pamięci, restart je zeruje.
- Z `AUTOSCORE_TRUST_PROXY=on` adres klienta pochodzi z `X-Forwarded-For`, który klient może podrobić, więc prawdziwą granicą jest limit dla wszystkich adresów.
- Z ustawionym hasłem każde inne żądanie HTTP poza `POST /cameras/pair`, także do nieznanej trasy, wymaga nagłówka `Authorization: Bearer <token>` z tokenem z logowania. Bez niego albo z nieważnym tokenem odpowiedź to 401 `unauthorized`. W tym samym nagłówku telefon wysyła token kamery, który działa tylko na trasach kamery (niżej), z hasłem i bez. `OPTIONS` oraz `GET` i `HEAD` do plików frontu (niżej) do trzech publicznych tras turnieju (`/public/tournaments/:id`, `/public/tournaments/:id/stats`, `/public/tournaments/:id/matches/:matchId`, opisane w „Turnieje”) i do dwóch tras trybu kibica (`/public/live`, `/public/live/:matchId`, opisane w „Tryb kibica”) nie wymagają tokenu, a WebSocket uwierzytelnia się pierwszą wiadomością (niżej). Hak sprawdza dopasowaną trasę, nie surowy adres, więc `POST` pod `/public/...` nie trafia w żadną trasę i bez tokenu daje 401, a z tokenem 404.
- Publiczne trasy turnieju mają limit 300 żądań na minutę z jednego adresu klienta (`PUBLIC_REQUESTS_PER_MINUTE`), liczony w stałym oknie od pierwszego żądania. Liczy się każde żądanie, także z odpowiedzią 404, więc zgadywanie id też zwalnia. Ponad limit odpowiedź to 429 `too_many_requests` z `Retry-After` w sekundach. Limitu dla wszystkich adresów razem nie ma, żeby jeden klient nie zablokował linku innym. Stan jest w pamięci, restart go zeruje. Z `AUTOSCORE_TRUST_PROXY=on` klient może podrobić adres, więc ten limit działa tylko na adres, nie na osobę.
- Z ustawionym `AUTOSCORE_CORS_ORIGIN` tylko wymienione originy dostają `Access-Control-Allow-Origin`, także na odpowiedzi 401. Preflight dopuszcza metody `GET`, `HEAD`, `POST`, `PUT`, `PATCH` i `DELETE` oraz nagłówki `Authorization` i `Content-Type`.

```sh
curl -s -X POST https://api.example/auth/login -H 'content-type: application/json' -d '{"password":"…"}'
curl -s https://api.example/players -H "authorization: Bearer $TOKEN"
```

#### Tokeny kamer

Telefon przy tarczy zostaje kamerą bez znajomości hasła. Laptop prosi o jednorazowy kod (`POST /cameras/pairing`). Kod jest ważny 5 minut, a nowy kod unieważnia poprzedni, więc otwarte jest jedno parowanie naraz. Kod jest tylko w pamięci, restart serwera go kasuje. Telefon wymienia kod na token urządzenia (`POST /cameras/pair`, bez tokenu aplikacji). Kod działa raz. Nieznany, przeterminowany i zużyty kod dają ten sam błąd 401 `invalid_pairing_code`. Nieudane parowania mają takie same limity jak logowanie (10 na minutę z jednego adresu, 100 na minutę ze wszystkich), ale liczone osobno, więc nieudane logowania nie blokują parowania. Ponad limit odpowiedź to 429 `too_many_attempts` z `Retry-After`.

Token kamery zaczyna się od `cam.` i jest ważny do odłączenia telefonu (`DELETE /cameras/:cameraId`). Baza trzyma tylko jego skrót SHA-256, więc token przetrwa restart, a zmiana hasła ani sekretu go nie unieważnia. Działa tylko na trasach kamery (`GET /cameras/me`, `GET /cameras/:cameraId/calibration`, `PUT /cameras/:cameraId/calibration`, `GET /cameras/:cameraId/active-match`, `POST /cameras/:cameraId/photos`, `GET /matches/:id` i `POST /matches/:id/throws/:throwId/verify`) i na trasach, które w ogóle nie wymagają tokenu. Odczyt gry i weryfikacja rzutki działają tylko na aktywnej grze kamery, czyli tej, którą zwraca `GET /cameras/:cameraId/active-match`. Na innej grze, także zakończonej, odpowiedź to 403 `camera_forbidden`, a serwer nic nie zapisuje. Na każdej innej trasie, także nieznanej, odpowiedź to 403 `camera_forbidden`. Nieznany albo odłączony token daje 401 `unauthorized` na każdej trasie, która wymaga tokenu. Oba sprawdzenia działają także z `AUTOSCORE_AUTH=off`, więc odłączony telefon dowiaduje się o tym bez hasła. Z ustawionym hasłem token kamery w wiadomości `auth` na WebSocket otwiera tylko kanał aktywnej gry kamery (niżej). Ostatni kontakt telefonu (`lastSeenAt`) serwer zapisuje najwyżej raz na minutę.

Kalibrację tarczy telefon zapisuje przez `PUT /cameras/:cameraId/calibration` i odczytuje przez `GET /cameras/:cameraId/calibration`. Body i odpowiedź to `CameraCalibration`. Token kamery sięga tylko własnego id, a na id innej kamery dostaje 403 `camera_forbidden`. Token aplikacji sięga każdej nieodłączonej kamery. `PUT` z body niezgodnym ze schematem daje 400 `invalid_request`, zanim serwer sprawdzi kamerę. Nieznane, niepoprawne albo odłączone id daje 404 `not_found` na obu trasach, a `GET` przed pierwszym zapisem też 404. Serwer sprawdza tylko schemat, nie geometrię punktów. Tabela `camera_calibrations` jest tylko dopisywana: każdy zapis to nowy wiersz z kolejnym `seq` kamery, wymiarami obrazu i 4 punktami w kolumnach `p1_x` … `p4_y`. Aktualna kalibracja ma najwyższy `seq`. Wiersze odłączonej kamery zostają w bazie.

Zdjęcia tarczy telefon wysyła w czasie gry (`POST /cameras/:cameraId/photos`). Grę bierze z `GET /cameras/:cameraId/active-match`. To najpóźniej zmieniona gra w trakcie, bez treningu checkoutów i Finishera, które nie mają rzutek, i bez Free run, który się nie kończy. Snajper może być aktywną grą, ale jego zdjęć serwer nie przyjmuje. Zdjęcie ma numer serii i numer lotki w serii: 0 to pusta tarcza po wyjęciu lotek, 1-3 to kolejne wbite lotki. Seria to pusta tarcza i lotki do następnego wyjęcia, a numeruje ją telefon, od 1 przez całą grę, bez podziału na legi. Serwer sprawdza nagłówek JPEG (`jpegSize` z `@autoscore/vision`) i rozmiar z kalibracji wycinka, zapisuje plik jako `<AUTOSCORE_PHOTOS_DIR>/<cameraId>/<photoId>.jpg` przez nazwę tymczasową i dopisuje wiersz do `camera_photos`. Wszystkie zapisy idą przez jedną kolejkę, więc równoległe zdjęcia nie przekroczą limitu ani nie zdublują `photoId`. Ponowne wysłanie tego samego `photoId` z tej samej kamery daje 200 bez zapisu, z innej kamery 409 `photo_conflict`. Gdy suma nieusuniętych zdjęć przekroczy `AUTOSCORE_PHOTOS_MAX_MB`, serwer usuwa najstarsze pliki (według `received_at`, potem `id`) i ustawia im `deleted_at`. Plik, którego już nie ma na dysku, też liczy się jako usunięty. Tabela `camera_photos` trzyma serię, lotkę, czasy, rozmiar, nazwę pliku względną do katalogu zdjęć i kalibrację wycinka w kolumnach jak `camera_calibrations`. Wiersz jest dopisywany raz, a jedyna zmiana to `deleted_at`, które ustawia limit, sprzątanie albo usunięcie eksportu. Limit zostaje ostatnią siatką bezpieczeństwa.

Trafienia z telefonu idą tą samą trasą co ręczny wpis (`POST /matches/:id/throws`), z tokenem kamery i tylko do aktywnej gry kamery, a inna gra daje 403 `camera_forbidden`. `checkCameraHit` w `routes/matches.ts` sprawdza je przed serwisem: `source` musi być `phone-<id tej kamery>` (`phoneHitSource` ze schematu), inaczej 400 `source_mismatch`, a telefon z wyłączonym przełącznikiem „Rzuty z kamery” dostaje 409 `camera_hits_off` i serwer nic nie zapisuje. Przełącznik to kolumna `cameras.live_hits` (domyślnie 1), zmienia go tylko token aplikacji przez `PATCH /cameras/:cameraId`, a telefon czyta go z `GET /cameras/:cameraId/active-match` (`liveHits`). Dalej trafienie z kamery liczy się jak każde inne: próg `AUTOSCORE_PENDING_CONFIDENCE` decyduje o weryfikacji, `review` z kandydatami i grotem trafia do `throws.review`, a cofnięcie, oznaczenie i weryfikacja działają tak samo, więc ręczna korekta wygrywa. Opcjonalne `photoId` trafia do `throws.photo_id`, a ponowne wysłanie tego samego `eventId` z innym `photoId` daje 409 `event_id_conflict`. Migracja `0014_live_hits` dodaje obie kolumny, a starsze kamery mają przełącznik włączony.

`GET /matches/:id/throws/:throwId/photo` oddaje zdjęcie lotki rzutki (`image/jpeg`, `cache-control: private`), tokenem aplikacji albo tokenem kamery w jej aktywnej grze. Serwer szuka rzutki w logu gry, a zdjęcia po jej `photoId` wśród nieusuniętych zdjęć tej samej gry. Rzutka bez `photoId`, zdjęcie, które jeszcze nie doszło, usunięte, z innej gry albo bez pliku na dysku dają 404 `not_found`, a serwer bez katalogu zdjęć 503 `photos_disabled`.

Sprzątanie usuwa zdjęcia gry, której nie da się już połączyć z rzutkami. Działa w tej samej kolejce co zapis zdjęć, na początku zapisu zdjęcia, odczytu licznika, eksportu i obu tras zapisu eksportu, a bez katalogu zdjęć nic nie robi. Gra jest rozstrzygnięta, gdy nie ma jej wiersza, gdy jest porzucona, gdy trening zakończono przyciskiem albo gdy od wpisu kończącego grę (rzutki albo weryfikacji) minęła blokada cofania (`AUTOSCORE_MATCH_LOCK_MINUTES`). Do końca blokady cofnięcie albo oznaczenie rzutki może jeszcze zmienić łączenie, więc zakończona gra czeka. Rozstrzygnięta gra bez żadnej sesji z etykietami traci wszystkie zdjęcia (plik i `deleted_at`). Gra w trakcie i gra z etykietami zostają. Gra, której odtworzenie rzuca błąd, zostaje bez zmian. Wznowiona porzucona gra traci zdjęcia sprzed wznowienia, a jej późniejsze zdjęcia już się nie łączą, więc znikają po jej końcu.

Eksport zapisuje w `camera_photo_exports` i `camera_photo_export_items`, które zdjęcia trafiły do pliku, czyli oba zdjęcia każdego zdarzenia, którego pliki są na dysku. Id zapisu idzie w nagłówku `x-autoscore-export-id` (CORS go udostępnia). `GET /cameras/:cameraId/photos/exports/:exportId` podaje liczbę i rozmiar zdjęć eksportu, które są jeszcze na serwerze. `DELETE` na tym adresie usuwa właśnie je i zwraca, ile zwolnił, więc ponowne usunięcie daje zera, a zdjęcia spoza eksportu zostają. Po usunięciu nieoznaczone zdjęcia tej samej gry przestają się łączyć i znikają przy następnym sprzątaniu. Obie trasy dają 404 dla nieznanej albo odłączonej kamery, nieznanego eksportu, id w złym formacie i eksportu innej kamery, a 503 `photos_disabled` bez katalogu zdjęć. Token kamery dostaje na nich 403 `camera_forbidden`, bo nie ma ich w `CAMERA_ROUTES`.

Zdjęcia łączą się z rzutkami dopiero przy odczycie licznika (`GET /cameras/:cameraId/photos`) i eksportu, dla całej gry naraz i tylko dla gry zakończonej: wygranego meczu 1v1, zabawy ze wszystkimi miejscami albo Solo 501 zamkniętego do zera. Gra w trakcie, porzucona i zakończony wcześniej trening zostają bez etykiet. Zła etykieta psuje zestaw testowy bardziej niż jej brak, dlatego gra dostaje etykiety w całości albo wcale, bez reguł czasowych:

- serie gry, które mają zdjęcie lotki, w kolejności numerów, odpowiadają po kolei turom gry z co najmniej jedną rzutką, która nie jest pudłem, przez wszystkie legi (odbita lotka i lotka poza tarczą nie zostawiają śladu, więc tura z samymi pudłami nie ma serii),
- liczba takich serii musi być równa liczbie takich tur, a każda seria musi mieć zdjęcia lotek dokładnie 1..N, gdzie N to liczba rzutek jej tury, które nie są pudłem,
- dwa zdjęcia tej samej lotki w tej samej serii, także dwie puste tarcze (na przykład telefon zaczął numerację od nowa), też zostawiają grę bez etykiet.

Gdy wszystko się zgadza, lotka D serii dostaje D-tą rzutkę jej tury, która nie jest pudłem, a jej zdjęcie „przed” to zdjęcie lotki D-1 tej samej serii (pustej tarczy dla D = 1) z tą samą kalibracją wycinka. Seria bez zdjęcia pustej tarczy liczy się do porównania, ale nie daje etykiet. Tak telefon wysyła serię po starcie obserwacji, bo nie widział wyjęcia, a szybkie wyjęcie lotek, które tkwiły w tarczy, wygląda wtedy jak lotka 1. Zdarzenie, którego zdjęcie „przed” ma inną kalibrację wycinka, odpada, a reszta gry zostaje. Numeracja serii nie zależy od legów, więc wynik kończący leg wpisany z opóźnieniem nie przesuwa serii. Błąd w jednej grze, na przykład fałszywe albo przeoczone wyjęcie, które zmienia liczbę serii albo lotek w serii, zostawia bez etykiet tę grę, a następna gra ma własną numerację. Dwa błędy, które znoszą się w liczbach, dają złe etykiety albo złe zdjęcie „przed”, na przykład przeoczona lotka i pudło wbite poza polem punktowym w tej samej serii albo fałszywe wyjęcie, po którym lotki zostały wyjęte szybciej niż w 1500 ms. Cofnięcie rzutki przed końcem gry zmienia tylko to, co serwer porównuje po jej końcu, a cofnięcie rzutki kończącej grę znowu ją otwiera. Tury są numerowane od 1 przez wszystkie legi i graczy, z kolejnych zdarzeń `turn_completed` i `bust` odtworzenia. Eksport (`GET /cameras/:cameraId/photos/export`) to ZIP bez kompresji w formacie sesji `/fixtures`: katalog `phone-<matchId>` (kolejne kalibracje tej samej gry jako `phone-<matchId>-2` i dalej) ze zdjęciami `tNNN-dD.jpg`, `labels.json` i `calibration.json` wycinka. Do `labels.json` trafiają tylko zdarzenia, których oba pliki są na dysku, a sesja bez zdarzeń znika. Każda lotka w etykietach ma `source` (`phone-<id kamery>` dla trafienia z telefonu, `manual` dla wpisu z klawiatury) i `verified`: wpis ręczny jest zawsze potwierdzony, a trafienie z telefonu tylko wtedy, gdy gracz rozstrzygnął je w oknie weryfikacji. Ewaluacja w `vision` domyślnie liczy tylko lotki potwierdzone, bo niepotwierdzony odczyt kamery sprawdzałby detektor nim samym. Serwer zbudowany bez opcji `photos` odpowiada na zapis i eksport 503 `photos_disabled`.

### WebSocket

- Przeglądarka nie ustawi nagłówka na WebSocket, a token w adresie trafiłby do logów proxy. Dlatego z ustawionym hasłem pierwsza wiadomość klienta to `{ "type": "auth", "token": "…" }`. Token w adresie jest pomijany.
- Bez tej wiadomości w ciągu 5 s, z niepoprawnym JSON, inną wiadomością albo złym tokenem serwer zamyka połączenie z kodem 4401. Do tego czasu serwer nie wysyła żadnej wiadomości. Po poprawnym `auth` pierwszą wiadomością jest `state_updated`, a nieznana gra zamyka połączenie z kodem 4404. Kolejne wiadomości klienta są pomijane.
- `/tournaments/:id/live` działa tak samo, ale pierwszą wiadomością jest `tournament_updated`, a 4404 oznacza nieznany turniej.
- Z ustawionym hasłem token kamery w wiadomości `auth` działa tylko na `/matches/:id/live` aktywnej gry kamery. Inna gra, `/tournaments/:id/live`, nieznany i odłączony token zamykają połączenie z kodem 4401 bez żadnej wiadomości. Serwer sprawdza aktywną grę raz, przy wiadomości `auth`, więc otwarte już połączenie zostaje po odłączeniu telefonu albo zmianie aktywnej gry.
- Z ustawionym `AUTOSCORE_CORS_ORIGIN` połączenie z nagłówkiem `Origin` spoza listy dostaje 403 przed zmianą protokołu. Brak nagłówka `Origin` (curl, skrypty) jest dopuszczony.
- Wiadomość klienta może mieć najwyżej 4 KiB. Większa zamyka połączenie z kodem 1009, zanim serwer ją odczyta.
- Z ustawionym hasłem na wiadomość `auth` może czekać naraz najwyżej 20 połączeń, licząc razem kanały gier i turniejów. Kolejne serwer zamyka od razu z kodem 4429. Miejsce zwalnia się po pierwszej wiadomości, po upływie 5 s albo po zamknięciu połączenia. Bez hasła ten limit nie obowiązuje.
- Serwer wysyła ramkę ping co 30 s na każdym połączeniu, z hasłem i bez, żeby reverse proxy nie zamknął bezczynnego połączenia. Połączenie, które nie odpowie ramką pong przed kolejnym pingiem, serwer zrywa.
- Klienta z ponad 1 MiB niewysłanych danych serwer rozłącza bez ramki zamknięcia, żeby wolny klient nie trzymał pamięci serwera. Klient w przeglądarce łączy się ponownie i dostaje świeży `state_updated`.

## Front z serwera

| Zmienna | Domyślnie | Znaczenie |
|---|---|---|
| `AUTOSCORE_WEB_DIR` | brak (wyłączone) | Katalog zbudowanego frontu, zwykle `packages/web/dist`. Ścieżka względna liczy się od katalogu roboczego serwera. Pusta wartość wyłącza serwowanie plików. |

Z ustawioną zmienną serwer podaje pliki z tego katalogu obok API, więc cała aplikacja działa pod jednym adresem. `GET /` zwraca `index.html`, a każdy inny plik ma własną trasę `GET` (i `HEAD`) pod swoją ścieżką. Listę plików serwer czyta raz przy starcie. Pomija pliki i katalogi z kropką na początku oraz ścieżki ze znakami spoza `A-Z`, `a-z`, `0-9` i `._~/-`. Nie ma listowania katalogów ani przekierowania nieznanych ścieżek na `index.html`, bo front używa routingu po `#`.

Nagłówek `Cache-Control`:

- `/` i `/index.html`: `no-cache`,
- `/assets/*`: `public, max-age=31536000, immutable` (nazwy plików zawierają hash),
- `/audio/*`: `public, max-age=604800`,
- pozostałe pliki: `no-cache`.

Trasy API mają pierwszeństwo. Plik, którego pierwszy segment ścieżki pokrywa się z trasą API (`health`, `auth`, `players`, `cameras`, `matches`, `stats`, `tournaments`, `public`, `spectator`), jest pomijany z ostrzeżeniem w logu. Pliki frontu ładują się bez tokenu, żeby przeglądarka dostała ekran logowania. API dalej wymaga tokenu, a brakujący plik daje bez tokenu 401, z tokenem 404.

Gdy w katalogu nie ma czytelnego `index.html`, także gdy katalog nie istnieje, serwer nie wstaje z błędem `Missing index.html in AUTOSCORE_WEB_DIR: <katalog>`.

## Zamknięcie zakończonej gry

| Zmienna | Domyślnie | Znaczenie |
|---|---|---|
| `AUTOSCORE_MATCH_LOCK_MINUTES` | `5` | Ile minut po wpisie kończącym mecz 1v1, zabawę, Solo 501, Snajpera albo Finishera działa jeszcze cofnięcie, a w grach X01 także oznaczanie rzutek. `0` zamyka grę od razu. |

Stan gry podaje `finishedAt` (czas wpisu w logu, który zakończył grę: przyjęcia rzutki, weryfikacji albo kroku Snajpera lub Finishera) i `editableUntil` (`finishedAt` plus ta liczba minut). Oba pola są `null`, dopóki gra trwa. Od chwili `editableUntil` cofnięcie, oznaczenie i weryfikacja dostają 409 `match_locked`, a log się nie zmienia. Cofnięcie albo oznaczenie rzutki kończącej grę w oknie otwiera grę, a kolejne zakończenie liczy okno od nowa. W meczu turnieju oznaczenie rzutki zakończonego meczu przechodzi przez tę samą blokadę turnieju co cofnięcie. Wartość spoza samych cyfr albo większa niż `525600` (rok) zatrzymuje start z błędem `Invalid AUTOSCORE_MATCH_LOCK_MINUTES: <wartość>`.

Stan gry podaje też `round` (kolejka rzucającego w bieżącym legu, liczona od 1, `null` po końcu gry, w Free run, w treningu checkoutów, w Snajperze i w Finisherze), `startedAt` i `legStartedAt` (czas przyjęcia pierwszej liczonej rzutki gry i bieżącego lega, `null` przed nią i zawsze w treningu checkoutów, który nie ma rzutek. W Snajperze i Finisherze oba to czas pierwszego kroku, który się liczy i nie jest zmianą kolejności, a `null` przed nim) oraz `pausedMs` i `legPausedMs` (suma zamkniętych przerw od porzucenia do wznowienia, liczona od `startedAt` i od `legStartedAt`). Wszystkie czasy pochodzą z logu, więc cofnięcie rzutki przesuwa je razem ze stanem. Otwarte porzucenie nie wchodzi do sumy przerw.

Stan gry i pozycje listy `GET /matches` mają pole `tournament`. Mecz turnieju ma tam `id` i `name` turnieju, `fixtureId` i `label`, czyli polską nazwę meczu z jego id (np. „Liga, mecz 3”, „Półfinał 2”, „Finał”). Pozostałe gry mają `null`.

Pole `legTurns` to zamknięte tury bieżącego lega w kolejności rzutów. Każdy wpis ma gracza (`playerId`), numer tury (`turnIndex`), rzutki (`darts`), zdobyte punkty (`points`), wynik po turze (`remainingAfter`) i znacznik `bust`.

- Otwarta tura nie trafia na listę, jej rzutki są w `currentDarts`.
- Bust ma `points: 0` i `remainingAfter` równe wynikowi sprzed tury.
- Nowy leg zaczyna się z pustą listą, a po rzutce kończącej mecz zostają tury ostatniego lega.
- W Free run turą jest każde pełne podejście po 3 rzutki, a `remainingAfter` jest `null`.
- W treningu checkoutów, w Snajperze i w Finisherze lista jest zawsze pusta.
- Cofnięcie, oznaczenie i weryfikacja rzutki przeliczają listę z logu razem z resztą stanu. Free run składa podejścia z wartości po weryfikacji.

Pole `lastTurnThrows` to rzutki ostatniej tury, która ma choć jedną rzutkę (`ReviewedThrow`: odczyt, wartość, status `pending` albo `confirmed`, liczenie `counted`, `waiting` albo `void` i opis weryfikacji). `awaitingReview` jest `true`, gdy któraś rzutka czeka. W Snajperze lista ma najwyżej jedno trafienie z kamery, to czekające na weryfikację, a w Finisherze jest zawsze pusta.

## Powtórzone komendy

Cofnięcie, próba i pominięcie checkoutu, rzutka, pominięcie pola i zmiana kolejności w Snajperze, próba, pominięcie i zmiana kolejności w Finisherze, porzucenie, wznowienie, koniec treningu, `rest-miss`, oznaczenie i weryfikacja rzutki przyjmują opcjonalne `expectedSeq`. Serwer porównuje je z `seq` świeżo odtworzonego logu. Różnica daje 409 `stale_state` z bieżącym stanem, bez zapisu i bez wiadomości na kanale na żywo, więc ponowione po błędzie sieci cofnięcie nie zdejmie drugiej rzutki. `POST /matches/:id/rest-miss` zapisuje Missy na resztę tury jedną transakcją (`Store.appendThrows`). Pierwsza rzutka dostaje `eventId` z żądania, więc ponowne wysłanie daje 200 bez zapisu, nawet z nieaktualnym `expectedSeq`. Ponowne wysłanie rzutki do weryfikacji też niczego nie zapisuje i jej nie oznacza ponownie. Ten sam `eventId` z innym `review` daje 409 `event_id_conflict`. Oznaczenie i weryfikacja nie mają własnego identyfikatora, więc ponowienie po błędzie sieci chroni `expectedSeq`, a bez niego druga weryfikacja dostaje 409 `throw_not_pending`.

## Turnieje

Turniej to wiersz w `tournaments` (nazwa, format i reszta konfiguracji jako JSON w `config`), lista graczy w kolejności zgłoszenia w `tournament_players` i log `tournament_events`, do którego serwer tylko dopisuje. Wpisy logu: `draw` (wylosowana kolejność), `fixture_started` (mecz turnieju i id gry), `player_withdrawn`, `result_corrected`, `sharing_changed` i `archived`. Serwer zapisuje wszystkie, `sharing_changed` przez `POST /tournaments/:id/sharing`. Migracja `0008_tournaments` dodaje te tabele oraz kolumny `matches.tournament_id` i `matches.fixture_id`, które w pozostałych grach są `null`.

Widoku turnieju (`TournamentView`) serwer nie zapisuje. Każdy odczyt, komenda i wiadomość na kanale na żywo liczy go od nowa funkcją `computeTournament` z silnika, z konfiguracji, ostatniego losowania, wpisów logu i wygranych legów powiązanych meczów. Legi pochodzą z odtworzenia logów tych meczów przez pamięć podręczną odtworzeń. Mecz, którego nie da się wczytać albo odtworzyć, kończy odczyt turnieju błędem 500, bo pominięcie go zmieniłoby wynik. Odrzucenie zapisanych danych przez silnik to uszkodzony log, więc też daje 500, a nie 400.

Średnie w widoku też pochodzą z odtworzeń. Serwer podaje silnikowi dla każdego rozpoczętego meczu punkty i rzutki obu graczy z zamkniętych tur (`tallyGame`, bust liczy rzutki za 0 punktów). Silnik wpisuje z nich `Fixture.averages` tylko w statusie `finished`, gdy obaj gracze mają zamkniętą turę, i sumuje je w `StandingRow.average` z meczów grupy bez walkowerów. Mecze play-off nie zmieniają tabeli. Średnie meczu są więc równe średnim z `GET /matches/:id/summary`. Cofnięcie rzutki kończącej mecz bez korekty przywraca status `in_progress` i średnie znikają.

`GET /tournaments/:id/stats` liczy `buildTournamentStats` z widoku, tych samych odtworzeń i kolejności `fixture_started`. Bilans i legi pochodzą z `result` każdego meczu z wynikiem, więc obejmują walkowery (N:0) i korekty. Rzutki i rekordy liczą się tylko z meczów o statusie `finished`, także po korekcie wyniku. Trwający, porzucony i zamieniony w walkower mecz nic do nich nie wnosi. Rekordy sprawdzają mecze w kolejności startu, zdarzenia w kolejności logu i slot 0 przed slotem 1, a zmieniają się tylko na wartość ściśle lepszą.

- Id turnieju to `t_` i 128 losowych bitów (`randomBytes(16)` w base64url), bo posłuży też za publiczny link.
- Start meczu turnieju zapisuje w jednej transakcji wiersz gry z `tournament_id` i `fixture_id`, jej graczy w kolejności slotów i wpis `fixture_started`. Ponowny start zwraca tę samą grę.
- Mecz turnieju to zwykły mecz 1v1. Porzucenie i wznowienie działają jak w każdej grze, a mecz turnieju zostaje `in_progress` z tym samym `matchId`. Wyjątek: po wycofaniu jednego z graczy z turnieju wznowienie daje 409 `player_withdrawn`, bo zamieniłoby walkower z powrotem w rozgrywany mecz.
- Gdy rzutka, reszta tury jako Miss albo cofnięcie zmieni wygrane legi meczu turnieju, serwer po wiadomościach gry wysyła `tournament_updated` na kanale turnieju. Błąd tej wysyłki trafia do logu serwera i nie zmienia odpowiedzi gry.
- Wycofanie gracza (`POST /tournaments/:id/withdrawals`) zapisuje w jednej transakcji (`Store.withdrawPlayer`) porzucenie każdego jego trwającego meczu turnieju, z wycofanym graczem w `player_id` i bez powodu, oraz wpis `player_withdrawn`. Mecz porzucony już wcześniej nie dostaje drugiego porzucenia. Silnik zamienia pozostałe mecze gracza w walkowery, także mecz z faktem bez zwycięzcy, który zachowuje `matchId`. Po zapisie serwer wysyła `tournament_updated`, a potem `state_updated` na kanale każdego porzuconego meczu.
- Korekta wyniku (`POST /tournaments/:id/fixtures/:fixtureId/result`) dopisuje `result_corrected` i nie zmienia rzutek meczu. Silnik nakłada ostatnią korektę meczu na jego legi i odrzuca ją, gdy zaczął się mecz zależny od wyniku.
- Cofnięcie rzutki, która zakończyła mecz turnieju, przechodzi przez `TournamentService.guardUndo`. Pod kluczem turnieju sprawdza ono, czy zaczął się mecz zależny (`hasStartedDependent`), i dopiero wtedy zapisuje cofnięcie albo daje 409 `match_locked`. Dzięki temu mecz zależny nie wystartuje między sprawdzeniem a zapisem. W lidze nic od niczego nie zależy, więc blokada nie działa. `editableUntil` w stanie gry zostaje czasowe.
- Gry i turnieje mają jedną wspólną kolejkę (`SerialQueue`) bez wielowejściowości. Komendy jednej gry i komendy jednego turnieju wykonują się po kolei. Wszystkie utworzenia turniejów idą jednym kluczem, więc dwa równoległe nie przejdą razem sprawdzenia `tournament_active`. Zadanie trzymające klucze gier może czekać na klucz turnieju, nigdy odwrotnie, a kilka kluczy gier bierze w kolejności posortowanych id. Tak działa rzutka, która zmienia legi, cofnięcie z blokadą i wycofanie gracza. Wycofanie najpierw bez kluczy czyta, które mecze gracza trwają, a jeśli pod kluczami ten zbiór jest inny, zwalnia je i zaczyna od nowa.
- Ponowne losowanie, start meczu, archiwizacja, wycofanie gracza, korekta wyniku i przełączenie udostępniania przyjmują opcjonalne `expectedSeq`, porównywane z najwyższym `seq` logu turnieju (`eventSeq` widoku). Zmiana legów w meczu nie zmienia `eventSeq` turnieju.
- Przełączenie udostępniania (`POST /tournaments/:id/sharing`, `SharingRequest`) dopisuje `sharing_changed` i wysyła `tournament_updated`. Ta sama wartość co `sharing` widoku niczego nie zapisuje i niczego nie wysyła. Działa też w zakończonym turnieju, a zarchiwizowany daje 409 `tournament_archived`.

Publiczny link do turnieju to jego id. `PublicTournamentService` czyta przez `TournamentService`, `MatchService` i `StatsService`, nie przez bazę:

- `GET /public/tournaments/:id` daje `PublicTournamentView`, `GET /public/tournaments/:id/stats` daje `PublicTournamentStats`, a `GET /public/tournaments/:id/matches/:matchId` daje `PublicTournamentMatch` (stan meczu, `MatchSummary` i `MatchLegs`).
- Nieznane id, wyłączone udostępnianie i zarchiwizowany turniej dają tę samą odpowiedź 404 `not_found` z komunikatem `Not found`, bez id i powodu. Taką samą dostaje mecz spoza turnieju i nieznany mecz.
- `src/public/redact.ts` przepisuje pola gracza po kolei, bez rozpakowania prywatnego obiektu. Avatar przechodzi tylko jako jedno emoji (`isSingleEmoji`), inna zapisana wartość, np. adres zdjęcia, daje `null`. Widok nie ma `sharing`, `canRedraw`, `eventSeq` ani `archivedAt`, a gracz nie ma `guest`.
- Udane odpowiedzi trafiają na 5 s (`PUBLIC_CACHE_TTL_MS`) do pamięci podręcznej w procesie, po id turnieju i trasie. Każda zmiana, którą `TournamentService` rozsyła (komendy, udostępnianie, archiwizacja, zmiana legów w meczu turnieju), od razu czyści wpisy tego turnieju przez `onPublished`. Odczyt, który zaczął się przed wyczyszczeniem, nie zapisuje już swojej odpowiedzi. Rzutka bez zmiany legów i zmiana profilu gracza pojawiają się najpóźniej po 5 s.

## Tryb kibica

Otwarty podgląd gier w trakcie, bez tokenu i bez udostępniania. `SpectatorService` (`src/spectator-service.ts`) czyta przez `MatchService` i `StatsService`, nie przez bazę:

- `GET /public/live` daje `SpectatorList`: mecze 1v1 i zabawy ze statusem `in_progress`, których ostatni wpis w logu (albo utworzenie) jest najwyżej 60 min (`SPECTATOR_IDLE_MINUTES`) przed zegarem serwera. Treningi, porzucone i zakończone gry nie wchodzą. Kolejność jak w liście gier: najświeższa aktywność pierwsza. Cała odpowiedź jest pamiętana przez 2 s (`SPECTATOR_LIST_TTL_MS`), bo lista przechodzi przez wszystkie gry, a telefony pytają co 5 s.
- `GET /public/live/:matchId` daje `SpectatorMatch`: `PublicMatch`, `placements`, `legIndex`, rzutki otwartej tury (`currentDarts`), legi z zamkniętymi turami i `MatchSummary`. W meczu 1v1 legi pochodzą z `StatsService.matchLegs`, a w zabawie to jeden leg z `legTurns` stanu gry. Gra w trakcie jest dostępna bez limitu bezczynności (kto ma link, widzi ją po przerwie), a zakończona przez 15 min (`SPECTATOR_FINISHED_MINUTES`) od `finishedAt`. Trening, porzucona, dawniej zakończona i nieznana gra dają tę samą odpowiedź 404 `not_found` z komunikatem `Not found`.
- Gracze przechodzą przez `publicMatchPlayer` z `src/public/redact.ts`, więc avatar jest tylko emoji, a gracz nie ma `guest`.
- Obie trasy są w tym samym zakresie co publiczne trasy turnieju, więc liczą się do tego samego limitu 300 żądań na minutę z jednego adresu.
- Z `AUTOSCORE_WEB_DIR` serwer ma też `GET /spectator`, które przekierowuje (302) na `/#/spectator`. To krótki adres do wpisania w telefonie. Segment `spectator` jest zarezerwowany, więc plik frontu o tej nazwie jest pomijany.

## Lista gier i statystyki

Lista gier, ranking, `GET /stats/overall`, statystyki gracza i rekordy do osiągnięć odtwarzają logi wielu gier. Żeby nie robić tego przy każdym żądaniu, serwer trzyma w procesie pamięć podręczną odtworzeń. Wpis to wynik odtworzenia logu jednej gry (rzutki, które się liczą, stan silnika, zdarzenia, czasy), zapisany pod kluczem `(matchId, seq)`, gdzie `seq` to ostatni wpis wczytanego logu.

Przed użyciem wpisu serwer jednym zapytaniem czyta najwyższy `seq` każdej gry. Gra z nowym wpisem w logu jest wczytywana i odtwarzana od nowa, także gdy zapis przyszedł z innego procesu. Pamięć mieści najwyżej 500 gier (`REPLAY_CACHE_MAX_MATCHES`) i usuwa najdawniej używaną. Testy mogą ją wyłączyć przez `AppOptions.replayCacheSize: 0`. Po restarcie jest pusta.

To nie jest licznik. Migawki, profile graczy i sumy statystyk są liczone przy każdym żądaniu z odtworzenia, więc zmianę imienia widać od razu. Komendy, `GET /matches/:id` i kanał na żywo zawsze odtwarzają świeżo wczytany log i nie używają pamięci podręcznej.

Gracze i logi gier z listy są wczytywane zbiorczo, a filtry `type`, `playerId` i `tournamentId` listy gier działają już w zapytaniu. Filtr `status` wymaga odtworzenia, więc działa po nim. Migracja `0007_list_indexes` dodaje indeksy na `throws(match_id)` i `match_players(player_id)`. `match_events` nie potrzebuje osobnego indeksu, bo wyszukiwanie po `match_id` obsługuje klucz główny `(match_id, seq)`.

Uszkodzona gra (log, którego nie da się odtworzyć, albo brak wymaganego pola w wierszu gry) trafia do logu serwera jako ostrzeżenie i jest pomijana w liście gier, rankingu, `GET /stats/overall`, statystykach gracza, bilansie, formie, najczęstszych trafieniach i rekordach do osiągnięć. `GET /matches/:id` i podsumowanie `GET /matches/:id/summary` dla takiej gry nadal kończą się błędem 500.

## Struktura

- `src/main.ts`: start procesu (konfiguracja, baza, migracje, nasłuch).
- `src/app.ts`: `buildApp`, czyli aplikacja Fastify z trasami i obsługą błędów.
- `src/config.ts`: `loadConfig`, czyli odczyt zmiennych środowiskowych.
- `src/errors.ts`: mapowanie błędów na `ApiError` (dla `stale_state` na `StaleStateError` z bieżącym stanem albo `TournamentStaleStateError` z bieżącym widokiem turnieju) i kody HTTP.
- `src/auth/`: `credentials.ts` (tokeny HMAC i porównanie hasła), `login-limiter.ts` (limit nieudanych logowań, osobna instancja liczy nieudane parowania), `access.ts` (CORS i sprawdzanie tokenu aplikacji albo kamery przed trasami), `camera-token.ts` (id kamery, token `cam.` i jego skrót), `pairing-codes.ts` (jednorazowe kody parowania w pamięci), `camera-scope.ts` (`cameraScopeError`, czyli sprawdzenie, czy token kamery może użyć trasy).
- `src/routes/`:
  - `health.ts`: `GET /health`.
  - `web-app.ts`: pliki frontu z `AUTOSCORE_WEB_DIR`.
  - `auth.ts`: `POST /auth/login`.
  - `cameras.ts`: kod parowania, parowanie telefonu, lista kamer, `GET /cameras/me`, przełącznik „Rzuty z kamery” (`PATCH`), odłączenie oraz zapis i odczyt kalibracji. `CAMERA_ROUTES` to lista tras dla tokenu kamery, z niej korzysta `access.ts`.
  - `camera-photos.ts`: gra w trakcie dla telefonu, zapis zdjęcia, zdjęcie lotki rzutki, licznik zdjęć, eksport ZIP oraz odczyt i usunięcie zapisu eksportu.
  - `players.ts`: utworzenie, lista z `?archived=include` i `PATCH /players/:id` do zmiany profilu.
  - `matches.ts`: gry, lista gier z filtrami `status`, `playerId`, `type` i `tournamentId`, rzutki, reszta tury jako Miss (`rest-miss`), próby i pominięcia checkoutu, rzutki, pominięcia pól i zmiany kolejności w Snajperze, próby, pominięcia i zmiany kolejności w Finisherze, cofnięcie, porzucenie, wznowienie, zakończenie treningu, oznaczenie i weryfikacja rzutki oraz kolejka weryfikacji. Cofnięcie, wznowienie, zakończenie, pominięcie checkoutu (także w Finisherze), pominięcie pola Snajpera i oznaczenie rzutki czytają z body tylko `expectedSeq`, a pusty albo niepoprawny JSON i wartość, która nie jest obiektem, traktują jak brak body.
  - `tournaments.ts`: `POST /tournaments`, lista z filtrami `status` i `archived=include`, `GET /tournaments/:id`, `GET /tournaments/:id/stats`, ponowne losowanie, start meczu turnieju, archiwizacja, wycofanie gracza, korekta wyniku i przełączenie udostępniania. Losowanie, start i archiwizacja czytają z body tylko `expectedSeq`, jak cofnięcie. Wycofanie, korekta i udostępnianie mają ścisłe body JSON, jak utworzenie turnieju.
  - `public.ts`: trzy publiczne trasy `GET` turnieju bez tokenu (`PUBLIC_TOURNAMENT_ROUTES`, z nich korzysta `access.ts`) z limitem żądań w osobnym zakresie Fastify.
  - `command-body.ts`: parser body komend, które czytają tylko `expectedSeq`, wspólny dla gier i turniejów.
  - `live.ts`: WebSocket gry (`/matches/:id/live`) i turnieju (`/tournaments/:id/live`) z wiadomością `auth` i pingiem.
  - `stats.ts`: statystyki gracza, `GET /players/:id/head-to-head/:opponentId`, `GET /players/:id/form`, `GET /players/:id/daily`, `GET /players/:id/frequent-hits`, podsumowanie meczu, historia legów meczu 1v1 (`GET /matches/:id/legs`), ranking graczy, `GET /stats/overall` i `GET /stats/finishing-doubles`. Statystyki gracza, bilans, ranking i `GET /stats/overall` przyjmują `?period=today`, `7d`, `30d` albo `all` (domyślnie `all`). Forma i statystyki dzienne przyjmują tylko `?type=` i liczą gry z ostatnich 7 dni kalendarzowych. Statystyki gracza, forma, statystyki dzienne i ranking przyjmują też `?type=tournament`, czyli tylko mecze 1v1 z turniejów.
- `src/match-service.ts`: komendy gry (utworzenie, rzutka, reszta tury jako Miss, próba i pominięcie checkoutu, rzutka, pominięcie pola i zmiana kolejności w Snajperze, próba, pominięcie i zmiana kolejności w Finisherze, cofnięcie, oznaczenie i weryfikacja rzutki, kolejka weryfikacji, porzucenie, wznowienie, zakończenie treningu, lista, subskrypcja), sprawdzenie `expectedSeq` opisane w „Powtórzone komendy” i `publishState`, czyli wysyłka stanu gry bez brania kolejki, dla wycofania gracza z turnieju.
- `src/replay.ts`: kroki silnika z wpisów rzutek, cofnięć, oznaczeń i weryfikacji, próby i pominięcia checkoutu oraz kroki Snajpera i Finishera, które się liczą, konfiguracja gry z wiersza, opis weryfikacji każdej rzutki, stan porzucenia, czas zakończenia treningu i odtworzenie stanu w silniku. `replayLog` daje z wczytanego logu cały wynik odtworzenia (`ReplayedMatch`), a z niezapisanymi krokami (`extra`) sprawdza komendę przed zapisem.
- `src/sniper-targets.ts`: zapis pól Snajpera w kolumnach `sniper_targets` i `sniper_order` oraz ich odczyt.
- `src/finisher-targets.ts`: zapis checkoutów Finishera w kolumnach `finisher_targets` i `finisher_order` oraz ich odczyt.
- `src/replay-cache.ts`: pamięć podręczna odtworzeń dla list i statystyk (`createReplayCache`, `REPLAY_CACHE_MAX_MATCHES`), opisana wyżej w „Lista gier i statystyki”.
- `src/snapshot.ts`: budowa `MatchSnapshot` ze stanu silnika.
- `src/leg-turns.ts`: `buildLegTurns`, czyli zamknięte tury bieżącego lega (`legTurns`) ze zdarzeń odtworzenia, a w Free run z pełnych podejść po 3 rzutki. `legTurnsOf` daje zamknięte tury dowolnego lega.
- `src/stats-service.ts` i `src/stats/`: statystyki liczone z odtworzenia logu. Gry spoza okresu albo okna formy odrzuca już zapytanie w `store.ts`, więc nie są odtwarzane. Średnia na 3 rzutki na karcie gracza, w rankingu, w bilansie i na wykresie formy liczy tylko ukończone legi. W `src/stats/` są:
  - `tally.ts`: sumy gracza w grze, także trafienia T20.
  - `completed-legs.ts`: punkty i rzutki w ukończonych legach.
  - `rankings.ts`: ranking graczy, rekordy oraz listy procentu wygranych, skuteczności na double i trafień T20, T19, T18, T5, T1, Bull i Outer Bull.
  - `overall.ts`: łączna liczba lotek, średnia ze średnich graczy, gracze powyżej i poniżej niej.
  - `head-to-head.ts`: bilans dwóch graczy z ukończonych meczów 1v1, także turniejowych.
  - `form.ts`: średnia z każdej gry okna 7 dni.
  - `daily.ts`: statystyki gracza dzień po dniu w oknie 7 dni: gry, średnia z ukończonych legów dnia, trafienia T20, T19, T18 i double.
  - `frequent-hits.ts`: do 6 najczęstszych trafień gracza bez Miss, według liczby, potem punktów, potem segmentu.
  - `finishing-doubles.ts`: double zamykające legi (ostatnia rzutka tury, która zeszła do zera), wszystkie, według liczby, potem segmentu.
  - `leg-progress.ts`: pozostały wynik po każdej rzutce ostatniego lega z zamkniętych tur, do podsumowania gry.
  - `match-legs.ts`: historia legów meczu 1v1 do `GET /matches/:id/legs`, czyli zaczynający, zwycięzca, zamknięcie, rzutki, średnia graczy w legu i zamknięte tury.
  - `leg-durations.ts`: czas każdego wygranego lega z rzutek, które się liczą, bez przerw przyciętych do lega.
  - `achievements.ts`: rekordy gracza i wykrywanie osiągnięć.
  - `period.ts`: `periodStart`, czyli najstarsze `createdAt` gry w okresie statystyk liczone od zegara serwera z `AppOptions.now`, oraz okno formy: `dayKey` (dzień chwili w `Europe/Warsaw`), `trendDays` (7 dni, ostatni to dzisiaj) i `trendStart` (północ najstarszego dnia, poprawna także przy zmianie czasu w oknie).
- `src/achievement-reference.ts`: rekordy gracza z ukończonych meczów 1v1 do wykrywania osiągnięć. Osiągnięcia (`achievement` na WebSocket) dotyczą tylko meczów 1v1 i zapisanych profili, od drugiego ukończonego meczu 1v1 gracza. Liczymy je z logu, z pamięcią podręczną w procesie, i niczego nie zapisujemy.
- `src/tournament-service.ts`: komendy turnieju (utworzenie, lista, odczyt, statystyki, ponowne losowanie, start meczu, archiwizacja, wycofanie gracza, korekta wyniku, przełączenie udostępniania, subskrypcja), blokada cofnięcia końca meczu (`guardUndo`) i wysyłka widoku po zmianie legów w meczu turnieju.
- `src/public-tournament-service.ts`: publiczne odczyty turnieju, jego statystyk i jednego meczu, ze wspólną odpowiedzią 404.
- `src/public/`: `redact.ts` (publiczny widok i mecz bez prywatnych pól), `rate-limiter.ts` (limit żądań na adres klienta) i `response-cache.ts` (pamięć podręczna publicznych odpowiedzi z generacją na turniej).
- `src/tournament/`: `view.ts` (wejście silnika `tournamentInput` i budowa `TournamentView` z konfiguracji, logu turnieju i odtworzeń powiązanych meczów, z sumami rzutów do średnich), `stats.ts` (`buildTournamentStats`, czyli wiersze graczy i rekordy turnieju), `fixture-label.ts` (polska nazwa meczu turnieju z jego id) i `shuffle.ts` (losowanie kolejności graczy).
- `src/live-hub.ts`: rozsyłanie wiadomości do subskrybentów jednej gry albo, w drugim hubie, jednego turnieju.
- `src/serial-queue.ts`: kolejka komend z kluczem gry albo turnieju, jedna wspólna dla obu serwisów (kolejność kluczy opisana w „Turnieje”).
- `src/store/store.ts`: warstwa dostępu do danych.
- `src/store/camera-store.ts`: sparowane telefony (`cameras`) i ich kalibracje (`camera_calibrations`, wiersze tylko dopisywane). Aktualizuje wiersze `cameras`: ostatni kontakt i czas odłączenia.
- `src/store/camera-photo-store.ts`: zdjęcia z telefonu (`camera_photos`) i zapisy eksportów (`camera_photo_exports`, `camera_photo_export_items`). Jedyna aktualizacja to `deleted_at`, gdy plik usunie limit miejsca, sprzątanie albo usunięcie eksportu.
- `src/camera-photo-service.ts`: gra w trakcie dla telefonu, zapis zdjęcia w kolejce z limitem miejsca, sprzątanie zdjęć bez etykiet, licznik, eksport ZIP i usunięcie pobranych zdjęć.
- `src/camera-photos/`: `match-turns.ts` (tury zakończonej gry z odtworzenia), `pairing.ts` (łączenie serii zdjęć z turami zakończonej gry w sesje zestawu testowego), `zip.ts` (strumień ZIP bez kompresji) i `test-unzip.ts` (czytnik ZIP tylko dla testów).
- `src/db/`: połączenie z bazą, adapter `node:sqlite`, migracje.

## Testy

```sh
pnpm --filter @autoscore/server test
```

Testy budują aplikację na bazie SQLite w pamięci (`:memory:`, zobacz `src/test-helpers.ts`). `AppOptions.auth` jest wymagane, więc każde wywołanie `buildApp` wybiera tryb logowania jawnie. `setup()` buduje aplikację z wpisanym `auth: null`, a test z hasłem podaje własne `auth`. `src/restart.test.ts` używa pliku w katalogu tymczasowym, żeby sprawdzić stan po ponownym uruchomieniu, także z logiem z oznaczeniami i weryfikacjami. `src/routes/review.test.ts` sprawdza rzutki do weryfikacji: próg, oznaczenie, weryfikację, kolejkę, cofnięcie, `turn_pending`, kolejność wiadomości WebSocket, 403 dla tokenu kamery na oznaczeniu i kolejce, odczyt i weryfikację tokenem kamery tylko w aktywnej grze oraz dwie weryfikacje naraz z tokenem aplikacji i kamery. Kanał na żywo z tokenem kamery sprawdza `src/routes/cameras.test.ts`. Weryfikację w meczu turnieju sprawdza `src/routes/tournament-incidents.test.ts`, a migracje `0013_throw_review` i `0014_live_hits` `src/db/migrations.test.ts`. Trafienia z telefonu (źródło, przełącznik, `photoId`, korekta po trafieniu z kamery) sprawdza `src/routes/phone-hits.test.ts`, a zdjęcie lotki rzutki `src/routes/throw-photo.test.ts`.

```sh
pnpm --filter @autoscore/server bench
```

`scripts/bench-lists.ts` wypełnia przez HTTP bazę w katalogu tymczasowym (ponad 300 gier wszystkich typów i ponad 45 tys. rzutek) i mierzy `GET /matches`, `GET /matches?status=unfinished`, `GET /stats/rankings`, `GET /stats/overall` i `GET /players/:id/stats`. Dla każdego adresu podaje pierwsze wywołanie na świeżej aplikacji i medianę z 5 kolejnych. Katalog jest na końcu usuwany.
