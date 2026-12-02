# Etap 2 w wariancie „telefon jako kamera” (F1-F14)

Źródło: rozmowa z autorem z 2026-11-30 i dwie inspiracje od autora (kreator „Ustaw telefon” z boku tarczy pod kątem 45° oraz okno „Lotka 2” z kadrem i trzema najbardziej prawdopodobnymi polami). Inspiracje nie są w repo; ich treść opisują sekcje „Ekrany” i decyzje poniżej. Wiążą `CLAUDE.md` (zasady nadrzędne, „Kontrakt zdarzenia trafienia”, „Weryfikacja rzutki”, „Detekcja: zasady pracy”), `design/scena/README.md` i `design/rwd.md`. Dane techniczne tarczy i część decyzji roboczych przejmujemy z `design/plan-etap2.md` (wymiary tarczy, punkty kalibracji, próg `pending`, `near_wire`).

Rollout `autoscore-telefon` na gałęzi integracyjnej `feat/phone-camera` (z `main`). Do `main` gałąź wchodzi PR-em autora po każdym kamieniu milowym. K1 może trafić na `main` i na produkcję bez detektora, jako samo zbieranie zdjęć (decyzja autora 2026-11-30).

## Miejsce w etapach

Telefon tymczasowo zastępuje kamerę USB z etapu 2 (decyzja autora 2026-11-30): jeśli telefon nie zda egzaminu, wracamy do kamery USB. Gałąź `feat/camera` (PR #76) zostaje nietknięta do czasu, aż przeniesiemy z niej to, co pasuje (F1, F3, F8, F9); potem PR #76 zamyka autor. Kod ffmpeg i AVFoundation (`CameraSource`) nie przechodzi do tego planu, ale zostaje w historii gałęzi na wypadek powrotu do USB. Etap 6 („dwie kamery”) dopiero po tym etapie; czy będą to dwa telefony, rozstrzygnie wynik tego etapu.

## Kamienie milowe

- **K1 telefon przy tarczy i zdjęcia (F1-F7, F14):** telefon paruje się z aplikacją przez QR, kreator ustawia go z boku tarczy i kalibruje (najpierw palcem, potem automatycznie z palcem jako zapasem), telefon zauważa wbitą lotkę i robi zdjęcie, które łączy się z rzutką wpisaną ręcznie na laptopie. Mecz liczy się jak dziś, z ręcznego wpisu. Efekt: działający telefon przy tarczy i rosnący, oznaczony zestaw zdjęć do budowy detektora. Kalibracja ręczna (F5) idzie przed automatyczną (F7), żeby zbieranie zdjęć nie czekało na zdjęcia do automatu.
- **K2 rozpoznawanie (F8-F13):** rzutki `pending` z weryfikacją, okno niepewnej lotki na laptopie i telefonie, detektor w przeglądarce telefonu oceniany na zdjęciach z K1, trafienia z telefonu na żywo w meczu.

## Decyzje (wiążące)

Ustalone z autorem 2026-11-30:

1. **Układ:** mecz na laptopie (ekran gry jak dziś), telefon stoi przy tarczy jako kamera, z boku tarczy, ok. 1 m od ściany, pod kątem ok. 45°.
2. **Detekcja w przeglądarce telefonu.** Telefon sam rozpoznaje trafienie i wysyła do API gotowe zdarzenie trafienia (`HitEvent` z `source`, `confidence`, kandydatami), jak dotąd zakładała kamera (zasada nadrzędna 2). Serwer nie przetwarza obrazu.
3. **Gdzie działa:** produkcja online (`https://lee110-3000.mikrus.cloud`), bo kamera w przeglądarce wymaga HTTPS. Praca lokalna z telefonem (certyfikat w sieci domowej) poza tym etapem.
4. **Gałąź `feat/camera`:** nowy plan na świeżej gałęzi z `main`; przenosimy geometrię tarczy, homografię, interfejs detektora, oczekujące rzutki z weryfikacją i kalibrację, bez ffmpeg i kamery USB. Migracje dostają nowe numery po `0008_tournaments` (na `feat/camera` są `0007_throw_review` i `0008_camera_calibrations`, które kolidują z `main`).
5. **Okno niepewnej lotki** na laptopie i na telefonie naraz; wybór na jednym urządzeniu zamyka okno na drugim.
6. **Parowanie:** laptop pokazuje kod QR, telefon go skanuje i zostaje kamerą tej tarczy na kolejne mecze, dopóki autor go nie odłączy.
7. **Kalibracja:** od razu automatyczna (telefon znajduje tarczę, kąt, położenie 20, ocenia światło), z ręcznym „Wskażę palcem” (4 punkty) jako wyjściem awaryjnym.
8. **Kolejność:** najpierw telefon i zbieranie zdjęć (K1), potem detektor i weryfikacja (K2).
9. **Zdjęcia, nie nagrania:** telefon robi zdjęcie, gdy zauważy wbitą lotkę, bez nagrywania wideo.
10. **Wygląd:** układ, treści i przepływ z inspiracji, kolory i komponenty z design systemu Scena (czerwień tarczy jako jedyny akcent; stan „gotowe” z ikoną i tekstem, bez zielonego tokenu).

Przyjęte przez autora 2026-11-30 (propozycje planu i odpowiedzi na otwarte pytania):

11. **Uprawnienia telefonu:** QR zawiera jednorazowy kod parowania (ważny 5 minut). Telefon wymienia go na token urządzenia z rolą `camera`, który pozwala tylko na endpointy kamery (kalibracja, zdjęcia, wysyłka trafień, podgląd aktywnego meczu). Hasła aplikacji telefon nie zna. Token jest unieważniany przy odłączeniu telefonu.
12. **Zdjęcia na serwerze, przycięte do tarczy:** telefon po kalibracji wysyła tylko wycinek z tarczą (z małym marginesem), więc pokój nie trafia na serwer. JPEG ok. 1024 px, osobny katalog na serwerze (`AUTOSCORE_PHOTOS_DIR`), limit miejsca (`AUTOSCORE_PHOTOS_MAX_MB`, domyślnie 500) i automatyczne usuwanie najstarszych po przekroczeniu. Autor pobiera sesję jako ZIP w formacie `/fixtures` i sam decyduje, co trafia do repo.
13. **Jedno zdjęcie na lotkę:** zdjęcie po wbiciu lotki; zdjęcie poprzedniej lotki z tej samej tury służy jako „przed” dla następnej, a na początku tury telefon robi zdjęcie pustej tarczy. Daje to pary przed/po bez wideo.
14. **Jedna tarcza, jeden telefon** w tym etapie; model danych zna `cameraId`, żeby drugi telefon nie wymagał migracji.
15. **Telefon to iPhone z Safari.** Wymagania i zapasy: kamera tylko przez HTTPS i po geście użytkownika (przycisk „Włącz kamerę”), `playsinline` na podglądzie; przybliżenie przez `zoom` z `MediaTrackCapabilities`, gdy Safari go poda, inaczej przycinanie obrazu w aplikacji; Screen Wake Lock, a gdy nie działa, komunikat „Wyłącz automatyczną blokadę ekranu”; tylna kamera główna (nie ultraszeroka), wybrana po `facingMode: environment` i etykiecie urządzenia; liczenie obrazu w Web Workerze z `OffscreenCanvas`. Android z Chrome nie jest testowany w tym etapie.
16. **Zbieranie zdjęć automatycznie:** sparowany i skalibrowany telefon robi zdjęcia w każdym meczu w trakcie, bez przełącznika na laptopie.
17. **Sprzątanie zdjęć bez pośpiechu (decyzja autora 2026-12-01):** serwer (Mikrus 2.1, 10 GB dysku) usuwa zdjęcia meczu, którego nie udało się połączyć z wynikami (także porzuconego), zaraz po rozstrzygnięciu łączenia; autor po pobraniu eksportu może usunąć pobrane zdjęcia z serwera jednym przyciskiem; limit `AUTOSCORE_PHOTOS_MAX_MB` (domyślnie 500) z usuwaniem najstarszych zostaje jako ostatni bezpiecznik. Bez usuwania po kilku minutach od meczu, bo zdjęcia mają poczekać na eksport.

## Ekrany

**Laptop:**
- „Ustawienia” → nowa sekcja „Kamera”: przycisk „Dodaj telefon” z kodem QR, lista sparowanych telefonów (nazwa, ostatni kontakt, stan kalibracji), „Odłącz”.
- Ekran gry: wskaźnik kamery (połączona, kalibracja OK, brak połączenia), przy rzutce `pending` slot z ikoną i tekstem „Do potwierdzenia” oraz okno niepewnej lotki (K2).

**Telefon (trasa `#/camera`, otwierana z QR, pełny ekran, w pionie):**
- Krok 1 „Ustaw telefon”: rysunek ustawienia (ściana, tarcza, telefon z boku, 45°, ok. 1 m, linia rzutu 2,37 m).
- Krok 2 „Kadr”: podgląd z kamery, przybliżenie (1x, 1,5x, 2x, 3x, „Dopasuj”), ekran nie gaśnie.
- Krok 3 „Kalibracja”: nałożona siatka tarczy, „20 nie tutaj” (obrót o segment), wskaźnik „Kąt patrzenia na tarczę” (płasko, cel 40-50°, na wprost), lista kontrolna (kąt i odległość, tarcza w kadrze w %, światło, dokładność odczytu), „Zapisz ustawienie”, „Sprawdź lotkę” (K2), „Wskażę palcem”.
- Tryb pracy: podgląd tarczy z ostatnią wykrytą lotką, stan połączenia z meczem, okno niepewnej lotki (K2).

**Okno niepewnej lotki (K2, oba urządzenia):** „Lotka N”, zdanie „Kamera widzi 5, ale nie jest pewna. Wybierz właściwe pole.”, kadr z kamery z zaznaczonym grotem, „Najbardziej prawdopodobne”: do trzech kandydatów z paskiem prawdopodobieństwa, procentem i punktami, przyciski „Pudło lub odbita” i „Inne pole” (klawiatura ręcznego wpisu), stopka „Wybór od razu przelicza turę. Zatwierdzasz ją na ekranie gry.”

## Zasady wspólne dla F1-F14

- Kolory tylko z `design/theme.css`, komponenty Sceny, teksty po polsku w `i18n/pl.ts`, typy i DTO tylko z `packages/schema`, kolor nigdy sam nie niesie znaczenia.
- Agenci nie mają telefonu ani tarczy: front telefonu testują na atrapie `getUserMedia` (obrazy z `/fixtures` jako klatki), detekcję i kalibrację na zdjęciach. Żywy telefon sprawdza autor po scaleniu kamienia.
- Agenci nie zmieniają `/fixtures` (`repo.forbid`). Nowe zdjęcia dodaje autor.
- Kod obrazu działa w przeglądarce: czysty TypeScript albo WASM, bez natywnych bindingów. Ciężkie liczenie w Web Workerze, żeby podgląd nie przycinał.
- Każdy PR, który zmienia detekcję albo automatyczną kalibrację, podaje w opisie wynik na całym zestawie testowym i nie obniża go.

---

## K1: telefon przy tarczy i zdjęcia

### F1: geometria tarczy i homografia w przeglądarce (vision, schema)

Przeniesienie z `feat/camera` czystych modułów `packages/vision` (wymiary tarczy, trafienie z punktu na płaskiej tarczy, homografia z 4 punktów, kalibracja, interfejs `Detector`, wczytywanie `/fixtures`) oraz `CameraCalibration` w `packages/schema`. Bez `CameraSource`, ffmpeg i AVFoundation. Pakiet budowalny dla przeglądarki (bez importów `node:` w kodzie używanym przez front; narzędzia CLI ewaluacji osobno). Testy przeniesione razem z kodem.

### F2: parowanie telefonu (schema, server)

Kody parowania (`POST /cameras/pairing`, jednorazowy, 5 minut), wymiana kodu na token urządzenia z rolą `camera` (`POST /cameras/pair`), lista i odłączanie telefonów (`GET /cameras`, `DELETE /cameras/:cameraId`), ograniczenie tokenu `camera` do endpointów kamery w kontroli dostępu, ostatni kontakt telefonu. Migracja `0009_cameras`. Testy: wygaśnięcie i ponowne użycie kodu, zakres uprawnień tokenu (404/403 dla reszty API), odłączenie unieważnia token, limit prób jak przy logowaniu.

### F3: kalibracja na serwerze (schema, server)

Przeniesienie zapisu kalibracji z C6 (`GET`/`PUT /cameras/:cameraId/calibration`) pod nowe urządzenia z F2, migracja `0010_camera_calibrations`. Bez wysyłki migawki przez `vision` (telefon robi to sam). Testy zapisu, walidacji i uprawnień.

### F4: telefon jako kamera, parowanie i kadr (web)

Sekcja „Kamera” w „Ustawieniach” z QR i listą telefonów. Trasa `#/camera` na telefonie: przyjęcie kodu z QR, zapis tokenu urządzenia, kroki 1 i 2 kreatora (rysunek ustawienia, podgląd tylnej kamery, przybliżenie, Wake Lock), komunikaty dla braku zgody na kamerę, braku HTTPS i nieobsługiwanej przeglądarki. Testy na atrapie `getUserMedia`; zrzuty telefonu 390×844 i laptopa 1440×900 w opisie PR-a.

### F5: kalibracja palcem w kreatorze (web, vision)

Krok 3 kreatora w wersji ręcznej: „Wskażę palcem”, 4 punkty dotykiem z powiększeniem (punkty z `design/plan-etap2.md`, jak C6), „20 nie tutaj” (obrót o segment), podgląd nałożonej siatki tarczy, lista kontrolna z tym, co da się policzyć z 4 punktów (kąt patrzenia z kształtu elipsy, procent kadru), „Zapisz ustawienie” przez F3. Tryb pliku: kalibracja zdjęcia wczytanego z dysku i pobranie `calibration.json` w formacie `/fixtures` (autor kalibruje nim zdjęcia do F7). Testy: kolejność i poprawka punktów, obrót 20, wyliczenie kąta i procentu kadru, zapis, tryb pliku; zrzuty 390×844.

### F6: zdjęcie wbitej lotki i oznaczony zestaw (vision, web, server, schema)

Telefon (sparowany i skalibrowany, w każdym meczu w trakcie) porównuje kolejne klatki w obszarze tarczy z kalibracji, czeka na uspokojenie obrazu po zmianie (lotka wbita, nie ręka w kadrze), robi zdjęcie (wycinek z tarczą) i wysyła je z numerem lotki w turze (`POST /cameras/:cameraId/photos`). Wyjmowanie lotek (ręka w kadrze dłużej niż ok. 1,5 s, potem pusta tarcza) daje zdjęcie pustej tarczy na nową turę. Serwer łączy zdjęcie z rzutką wpisaną ręcznie na laptopie (ten sam mecz, ta sama tura i lotka), trzyma zdjęcia z limitem z decyzji 12 i daje eksport ZIP sesji w formacie `/fixtures` (`GET /cameras/:cameraId/photos/export`). Ekran „Kamera” na laptopie: licznik zebranych zdjęć i przycisk eksportu. Migracja `0011_camera_photos`. Testy: wykrywanie zmiany na sekwencjach z `/fixtures`, łączenie z rzutką (też gdy zdjęcie albo rzutka przyjdzie później, undo, brak meczu), limit i usuwanie najstarszych, format ZIP.

### F14: sprzątanie zdjęć na serwerze (server, schema, web)

Wykonanie decyzji 17, po F6, przed wejściem K1 na `main`. Serwer: po rozstrzygnięciu łączenia meczu (z F6), gdy mecz zostaje bez oznaczeń, usuwa jego pliki i oznacza wiersze jako usunięte, jak przy limicie. Eksport ZIP zapamiętuje, co zawierał (np. identyfikator eksportu w odpowiedzi), a nowy endpoint usuwa z serwera zdjęcia z danego eksportu i tylko je (zdjęcia zrobione po eksporcie zostają). Ekran „Kamera” na laptopie: po pobraniu eksportu przycisk „Usuń pobrane zdjęcia z serwera” z potwierdzeniem i licznikiem, ile miejsca zwolni; licznik zajętego miejsca obok licznika zdjęć. Token `camera` nie ma dostępu do usuwania. Testy: usuwanie niepołączonego i porzuconego meczu, usuwanie tylko zdjęć z eksportu, zdjęcia po eksporcie zostają, ponowne usunięcie tego samego eksportu, uprawnienia, licznik miejsca.

### F7: automatyczna kalibracja (web, vision)

**Warunek startu:** w `/fixtures` jest zestaw zdjęć tarczy z iPhone'a (patrz „Dane”). Automatyczne wykrycie tarczy w kadrze (obrys pierścienia double jako elipsa, środek, położenie 20), wyliczenie 4 punktów i homografii, ocena światła (prześwietlenie, zbyt ciemno), pełna lista kontrolna z inspiracji, wskaźnik „Kąt patrzenia na tarczę” na żywo. Automat jest pierwszy, „Wskażę palcem” z F5 zostaje jako zapas. Liczenie w Web Workerze. Ewaluacja w opisie PR-a: na ilu zdjęciach automat znalazł tarczę i o ile milimetrów (na płaskiej tarczy) różni się od kalibracji ręcznej.

---

## K2: rozpoznawanie

### F8: rzutka `pending` i weryfikacja (schema, engine, server)

Przeniesienie C4 z `feat/camera` (status `pending`, pole `review`, `flag`, `verify`, `review-queue`, wiadomości WebSocket, odtwarzanie w silniku), dopasowane do turniejów i obecnego `main` (blokada Cofnij w turnieju, statystyki). Migracja `0012_throw_review`. Zakres testów jak w C4 (`design/plan-etap2.md`), plus mecz turniejowy z rzutką `pending`.

### F9: okno niepewnej lotki na laptopie (web)

Przeniesienie C5 (slot `pending`, potwierdzenie, poprawka, „Do weryfikacji”) i okno z sekcji „Ekrany” na ekranie gry: kandydaci, „Pudło lub odbita”, „Inne pole”. Bez kadru ze zdjęcia i bez zaślepki na niego: w trakcie gry zdjęcie nie jest jeszcze połączone z rzutką, a grot poda dopiero detektor, więc kadr dochodzi w F12 (decyzja autora 2026-12-01). Zrzuty w trzech rozmiarach.

### F10: okno niepewnej lotki na telefonie (web, server)

To samo okno w trybie pracy telefonu; telefon dostaje `throw_flagged` i `throw_verified` przez WebSocket z tokenem `camera`. Kto pierwszy wybierze, ten rozstrzyga; drugie urządzenie zamyka okno i pokazuje, co wybrano. Testy wyścigu (dwa `verify` naraz: drugi dostaje 409 i odświeża stan).

### F11: detektor w przeglądarce (vision)

**Warunek startu:** zestaw z F6 ma co najmniej 50 oznaczonych lotek, także double, triple, Outer Bull, Bull i lotki przy drucie. Lokalizacja grotu (nie środka lotki) na różnicy zdjęć przed/po, przejście przez homografię, trafienie, `confidence`, do trzech kandydatów i `review.reason` (`near_wire`, `low_confidence`, `occlusion`). Implementacja interfejsu `Detector` z F1, uruchamiana w Web Workerze. Wynik ewaluacji na całym zestawie w opisie PR-a: poprawne / do potwierdzenia / błędne. Kryterium: zero błędnych z wysoką `confidence` ważniejsze niż mało „do potwierdzenia”.

### F12: trafienia z telefonu na żywo (web, vision, server)

Telefon w trybie pracy uruchamia detektor na każdym zdjęciu z F6 i wysyła `HitEvent` do aktywnego meczu (`source: phone-<cameraId>`, `eventId` UUID, ponowienie bez dublowania). Ręczna korekta na laptopie wygrywa (zasada 5). „Sprawdź lotkę” w kreatorze: wbij lotkę, telefon pokazuje, co odczytał. Przełącznik na laptopie „Rzuty z kamery” (włączony, gdy telefon jest sparowany i skalibrowany) pozwala wrócić do samego ręcznego wpisu. Kadr w oknie niepewnej lotki (decyzja autora 2026-12-01, przeniesiony z F9): trafienie z telefonu niesie zdjęcie z F6, serwer udostępnia zdjęcie rzutki w trakcie gry (endpoint tylko dla zalogowanej aplikacji i tokenu `camera` tego meczu), a okno na laptopie i na telefonie pokazuje wycinek zdjęcia z zaznaczonym grotem (`review.tip`). Eksport ZIP oznacza źródło lotki (`source`: `manual` albo `phone-<cameraId>`, `verified`), a ewaluacja detektora domyślnie liczy tylko lotki ręczne lub potwierdzone przez gracza, żeby detektor nie był oceniany na własnych odczytach (decyzja 2026-12-02).

### F13: testy e2e i dokumentacja (e2e, docs)

Przebieg e2e z atrapą kamery: parowanie, kalibracja z pliku, mecz z trafieniami z telefonu, rzutka `pending` rozstrzygnięta na laptopie i na telefonie. README: jak ustawić telefon, wymagania przeglądarki, prywatność zdjęć, eksport zestawu.

---

## Dane

- **Przed F7:** autor robi iPhone'em 20-30 zdjęć tarczy z miejsca z decyzji 1 (różne światło, z lotkami i bez, kilka kątów 35-55°) i kalibruje je ręcznie trybem pliku z F5. Trafiają do `fixtures/phone-calibration/`.
- **Przed F11:** zestaw z F6 (eksport ZIP) z co najmniej 50 lotkami; autor przegląda zdjęcia i dodaje sesje do `fixtures/`.
- Dotychczasowe sesje z kamery USB (`fixtures/session-01` na `feat/camera`) zostają, ale detektor z F11 oceniamy osobno na zdjęciach z telefonu.

## Poza zakresem

- Praca lokalna bez internetu (HTTPS w sieci domowej), dwa telefony, nagrywanie wideo, ekran kolejki weryfikacji z historią, automatyczny koniec tury po wyjęciu lotek (zdjęcie pustej tarczy z F6 tylko zaczyna nową serię zdjęć), kamera USB.

## Otwarte pytania

Brak. Odpowiedzi autora z 2026-11-30 są w decyzjach 11-16 i w opisie kamieni.
