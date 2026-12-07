# @autoscore/vision

Geometria tarczy, interfejs detektora i ewaluacja detekcji. Pakiet ma model tarczy w mm, homografię z obrazu na płaską tarczę, kalibrację z czterech punktów, format klatki `Frame`, baseline, który odróżnia zmianę po rzucie od szumu, ale nie odczytuje segmentu, oraz detektor `tip`, który z pary zdjęć i kalibracji odczytuje trafienie z pewnością i kandydatami. Źródeł klatek (kamera, nagranie) jeszcze tu nie ma.

## Wejścia

| Import | Środowisko | Zawartość |
|---|---|---|
| `@autoscore/vision` (`src/index.ts`) | przeglądarka i Node | `Frame`, geometria tarczy, homografia, kalibracja (`calibrationPointsInOrder`, `rotateCalibration`, `viewingAngle`, `boardFramePercent`, `readingPrecision`, `calibrationErrorMm`, `boardOverlay`), `jpegSize`, wycinek tarczy (`boardCrop`), obserwator lotek (`createDartWatcher`), `Detector`, `DEFAULT_PENDING_CONFIDENCE`, `baselineDetector`, detektor `tip` (`createTipDetector`, `tipDetector`, `NEAR_WIRE_MM`), `DETECTORS`, protokół workera detekcji (`handleDetectorRequest`, `attachDetectorWorker`), automatyczna kalibracja (`detectBoard`, `resizeFrame`, `scaleCalibration`, `assessLighting`) |
| `@autoscore/vision/detector-worker` (`src/detector-worker.ts`) | Web Worker | wejście workera z detektorem `tip`, bez eksportów |
| `@autoscore/vision/node` (`src/node.ts`) | tylko Node | `readJpegFrame`, wczytywanie zestawu testowego, ewaluacja i komenda `eval`, tarcza syntetyczna (`renderBoardScene`, `SYNTHETIC_SCENES`), ewaluacja kalibracji i komenda `eval:calibration` |
| `@autoscore/vision/synthetic-scene` (`src/synthetic-scene.ts`) | testy e2e w Node | syntetyczne pary zdjęć z boku (`createScene`, `renderPair`, `boardPoint`, `segmentAngle`), aplikacja go nie importuje |

Główne wejście i wejście workera importują tylko `@autoscore/schema`, `zod` i własne moduły, bez `node:*` i bez globali Node (`process`, `Buffer`). Pilnują tego dwie rzeczy:

- `pnpm typecheck` sprawdza `src/index.ts` i `src/detector-worker.ts` drugi raz z `tsconfig.browser.json` (biblioteki DOM, bez typów Node),
- `browser-entry.test.ts` przechodzi grafy importów od `src/index.ts` i od `src/detector-worker.ts` i sprawdza listę zewnętrznych paczek. Żaden z nich nie sięga po ewaluację (`evaluation.ts`, `run-evaluation.ts`) ani po sceny testowe (`synthetic-scene.ts`, `synthetic-board.ts`), ani po ewaluację kalibracji (`calibration-eval.ts`).

`@autoscore/vision/node` nie eksportuje ponownie głównego wejścia. Czysty kod importuje się z `@autoscore/vision`.

## Format klatki

`Frame` ma pola `width`, `height`, `data` i `timestamp`.

- `data`: `Uint8Array` w RGBA, czyli 4 bajty na piksel (`FRAME_BYTES_PER_PIXEL`), wiersze od lewego górnego rogu, bez wyrównania. Długość to `width * height * 4`. To ten sam układ co `ImageData.data`, więc bufor z canvas staje się klatką bez kopiowania.
- `timestamp` w ms, ustawia go źródło klatek. `readJpegFrame` przyjmuje go jako argument (domyślnie 0).

`readJpegFrame(filePath, timestamp = 0)` dekoduje JPEG do `Frame` w czystym JS (`jpeg-js`), bez natywnych bindingów. Kanał alfa ma zawsze 255. Błąd ma postać `Cannot read JPEG <ścieżka>: <przyczyna>`.

## Geometria tarczy

`board.ts`, `homography.ts` i `calibration.ts` to czysty TypeScript bez OpenCV.

Współrzędne:

- tarcza: mm, środek w (0, 0), x w prawo, y w górę. Kąt liczony zgodnie z ruchem wskazówek zegara od góry,
- obraz: piksele, początek w lewym górnym rogu, y w dół.

Oba układy używają typu `Point` (`{ x, y }`), zgodnego z `ImagePoint` z `@autoscore/schema`.

Tarcza (BDO/WDF, `BOARD_RADII`, promień w mm):

| Obszar | Promień r | Trafienie |
|---|---|---|
| Bull | 0 ≤ r ≤ 6.35 | 25×2 |
| Outer Bull | 6.35 < r ≤ 15.9 | 25×1 |
| Single wewnętrzny | 15.9 < r < 99 | S×1 |
| Treble | 99 ≤ r ≤ 107 | S×3 |
| Single zewnętrzny | 107 < r < 162 | S×1 |
| Double | 162 ≤ r ≤ 170 | S×2 |
| Miss | r > 170 | 0×0 |

`BOARD_SEGMENTS` to segmenty zgodnie z ruchem wskazówek zegara od góry: 20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5. Każdy ma 18°, a 20 jest wyśrodkowane na górze. Punkt dokładnie na drucie promieniowym należy do segmentu zgodnie z ruchem wskazówek zegara.

- `scorePoint(point)`: punkt na tarczy w mm daje `{ hit, wireDistance }`. `hit` to `Hit` z `@autoscore/schema`. `wireDistance` to odległość w mm do najbliższego drutu: jednego z sześciu okręgów albo jednego z 20 drutów promieniowych, które biegną od r = 15.9 do r = 170. Miss też ma `wireDistance`. Współrzędna nieskończona albo `NaN` daje błąd.
- `computeHomography(from, to)`: homografia z czterech par punktów (DLT z normalizacją Hartleya). Błąd, gdy trzy z czterech punktów w którymkolwiek zbiorze leżą na jednej prostej (także przy powtórzonym punkcie), gdy układ równań jest osobliwy albo gdy współrzędna nie jest skończona.
- `applyHomography(h, point)`: odwzorowuje punkt. Błąd, gdy punkt trafia w nieskończoność (w = 0).
- `invertHomography(h)`: odwrotna homografia. Błąd dla macierzy osobliwej.
- `Homography`: macierz 3×3 wierszami. Skala jest dowolna, więc porównuje się odwzorowane punkty, a nie elementy macierzy.

Kalibracja: `CameraCalibration` z `@autoscore/schema` ma rozmiar obrazu i cztery punkty na zewnętrznej krawędzi pierścienia double, na granicach 5|20, 13|6, 17|3 i 8|11, w tej kolejności (góra, prawo, dół, lewo tarczy w jej własnej orientacji). Kamera patrzy z boku i pod kątem, więc o orientacji decyduje kolejność punktów. `CALIBRATION_BOARD_POINTS` to te same punkty na tarczy (r = 170, kąty 351°, 81°, 171° i 261°). `calibrationHomography(calibration)` zwraca homografię obraz → tarcza. Tarcza → obraz to `invertHomography` jej wyniku.

Pomoc przy ręcznej kalibracji (`calibration-geometry.ts`, `board-overlay.ts`, `jpeg-size.ts`):

- `calibrationPointsInOrder(points)`: prawda, gdy cztery punkty tworzą czworokąt wypukły w kierunku zgodnym z ruchem wskazówek zegara na obrazie. Fałsz znaczy punkty w złej kolejności albo w złym miejscu.
- `rotateCalibration(calibration, segments)`: przesuwa etykietę 20 o `segments` pól zgodnie z ruchem wskazówek zegara i zwraca punkty w tym samym formacie. Nie przycina punktów do obrazu, więc wynik trzeba sprawdzić schematem `CameraCalibration`.
- `viewingAngle(calibration)`: kąt w stopniach między linią patrzenia a płaszczyzną tarczy (90 na wprost), ze stosunku osi elipsy, którą jest na obrazie zewnętrzna krawędź double. Błąd, gdy ta krawędź nie jest elipsą.
- `boardFramePercent(calibration)`: jaki procent kadru zajmuje tarcza (koło r = 170 mm przycięte do obrazu).
- `readingPrecision(calibration)`: najgorsza liczba mm tarczy na jeden piksel obrazu na pierścieniu double, w kierunku, w którym piksel obejmuje najwięcej tarczy. Na wprost, z okręgiem r = 170 mm o promieniu 340 px, to 0,5.
- `calibrationErrorMm(reference, candidate)`: `{ meanMm, maxMm }`. Środek tarczy, końce drutów 20 na zewnętrznej krawędzi double oraz środki pól na treble i double idą na obraz przez `reference` i wracają na tarczę przez `candidate`. Błąd, gdy rozmiary obrazów się różnią.
- `boardOverlay(calibration)`: sześć okręgów, 20 drutów promieniowych i 20 etykiet segmentów w pikselach obrazu, do narysowania siatki na zdjęciu. Błąd, gdy homografia go rzuca.
- `jpegSize(bytes)`: szerokość i wysokość z pierwszego znacznika SOF, bez dekodowania i bez obrotu z EXIF, tak jak `readJpegFrame`. Błąd dla pliku, który nie jest JPEG-iem, albo uciętego.

## Interfejs `Detector`

`detect({ before, after, calibration })` dostaje parę klatek i kalibrację (albo `null`) i zwraca `Detection`:

- `{ kind: 'dart', hit, confidence, candidates, reason?, tip? }`: `hit` to `Hit` albo `null` (brak odczytu, zawsze do potwierdzenia), `confidence` od 0 do 1, `candidates` to `Hit` z `probability`, jak `review.candidates` w kontrakcie. Opcjonalny `reason` (`near_wire`, `low_confidence` albo `occlusion`) i `tip` (czubek w pikselach klatek wejściowych) mają postać `review.reason` i `review.tip` z kontraktu. Pole nieustawione jest pominięte, a nie `undefined`,
- `{ kind: 'removal' }`: wyjmowanie lotek,
- `{ kind: 'none' }`: zmiana, która nie jest rzutem.

`DEFAULT_PENDING_CONFIDENCE` (0.8) to domyślny próg pewności, ten sam co domyślne `AUTOSCORE_PENDING_CONFIDENCE` serwera.

Nowy detektor dopisujemy do `DETECTORS` w `src/detectors.ts`. Są tam `baseline` i `tip`.

### Baseline

`baselineDetector` to metoda ze spike'a `spikes/camera/detect-events.mjs` przeniesiona na parę klatek. `measureChange` liczy jasność z R, G i B (alfę pomija) w 320×180 i zmienione piksele (różnica ponad 25) w kratkach 20×20. Mała zmiana, zmiana całego kadru (ekspozycja, autofocus) albo zmiana w mniej niż 2 kratkach to `none`. Reszta to lotka bez odczytu, więc każda wykryta lotka jest do potwierdzenia. Kalibracji baseline nie używa. Klatka musi mieć co najmniej 320×180, a obie klatki ten sam rozmiar.

Ograniczenie: baseline nigdy nie zwraca `removal`. Spike rozpoznawał wyjmowanie lotek po długości ruchu między klatkami, a para klatek tej informacji nie ma.

Progi baseline (`ANALYSIS_WIDTH`, `ANALYSIS_HEIGHT`, `MIN_EVENT_CHANGE`, `LARGE_CHANGE`, `GLOBAL_SPREAD`, `MIN_ACTIVE_CELLS`) są eksportowane, żeby obserwator lotek używał tych samych wartości.

### Detektor `tip`

`createTipDetector({ nearWireMm?, reviewBelow? })` (`tip-detector.ts`) tworzy detektor o nazwie `tip`. `tipDetector` to ten sam detektor z ustawieniami domyślnymi: `nearWireMm` to `NEAR_WIRE_MM` (2 mm), `reviewBelow` to `DEFAULT_PENDING_CONFIDENCE` (0.8). `nearWireMm` poniżej 0 i `reviewBelow` spoza (0, 1] dają błąd. Detektor odczytuje miejsce wbicia lotki z pary zdjęć „przed” i „po” wycinka tarczy z telefonu. Działa w przeglądarce, bez zależności od Node i bez losowania.

Rozmiary wejścia:

- obie klatki muszą mieć ten sam rozmiar, inaczej błąd jak w `measureChange`,
- bez kalibracji obowiązują zasady baseline (co najmniej 320×180),
- z kalibracją klatki muszą mieć rozmiar `imageWidth` × `imageHeight` z kalibracji, a każdy bok co najmniej 64 px (`MIN_CALIBRATED_SIDE`). Węższy wycinek niż 320 px jest dozwolony.

Bez kalibracji detektor klasyfikuje zdarzenie tak jak baseline i nigdy nie odczytuje segmentu. Lotka to wtedy `{ kind: 'dart', hit: null, confidence: 0, candidates: [], reason: 'low_confidence' }`.

Z kalibracją:

1. Reguły baseline na obu klatkach zmniejszonych do 320×180, tak jak w obserwatorze lotek: mała zmiana, zmiana całego kadru albo za mało kratek to `none`.
2. Maska zmian: największa różnica kanałów R, G, B ponad 30, średnio w komórkach krok × krok px (krok to dłuższy bok przez 512, zaokrąglony, co najmniej 1, czyli 1 px dla 640 i 2 px dla 1024), domknięta filtrem 3×3. Z maski powstają składowe spójne. Liczą się tylko te, które zachodzą na koło r = `BOARD_CROP_RADIUS_MM` (obszar tarczy). Składowej nie przycinamy do koła, bo lotki wystają poza nie.
3. Czubek, a nie środek lotki: na największej składowej oś główna i profil szerokości wzdłuż niej. Grot i trzonek są cienkie, a lotki szerokie, więc czubek leży na węższym końcu. Koniec ucięty krawędzią kadru nie jest czubkiem. Czubek doprecyzowuje skrajny zmieniony piksel w pełnej rozdzielczości, w małym oknie przy końcu maski. Gdy końców nie da się odróżnić, liczą się oba.
4. Czubek przechodzi przez homografię kalibracji na płaską tarczę, a `scorePoint` daje `hit`. Czubek dalej niż 170 mm od środka to miss (`segment: 0, multiplier: 0`).
5. Pewność: niepewność położenia czubka to dysk w pikselach obrazu (promień 2.5 px), większy, gdy końce są nieodróżnialne, lotka krótka albo zmiana rozbita na kawałki. 65 stałych punktów dysku (środek i spirala Vogela) przechodzi na tarczę. Udział punktów w danym polu to jego prawdopodobieństwo. Dysk jest w pikselach, więc wycinek w niskiej rozdzielczości obejmuje więcej mm i sam daje niższą pewność.

Wynik: `confidence` to prawdopodobieństwo `hit`. `candidates` ma najwyżej 3 różne trafienia malejąco, pierwszy to `hit` z `probability` równym `confidence`, a suma nie przekracza 1. `tip` to czubek w pikselach klatek (środek piksela w x + 0.5, y + 0.5), gdy leży w kadrze.

Reguły weryfikacji. Gdy pasuje kilka, wygrywa pierwsza:

1. `occlusion`: nowa lotka jest częściowo zasłonięta. Kryteria: druga składowa w obszarze tarczy ma co najmniej 10 mm² (coś przecina lotkę albo poruszyło się coś jeszcze), czubek leży na krawędzi kadru albo dotyka wcześniejszej lotki. Wcześniejsza lotka to piksele zdjęcia „przed” przy czubku, które odbiegają od typowego koloru swojego pola tarczy w otoczeniu czubka.
2. `near_wire`: czubek bliżej drutu niż `nearWireMm`. Wśród kandydatów jest trafienie po drugiej stronie najbliższego drutu (za zewnętrzną krawędzią double to miss).
3. `low_confidence`: każda inna pewność poniżej `reviewBelow`, także gdy oba końce lotki dają różne odczyty (oba są wtedy wśród kandydatów).
4. Pewność co najmniej `reviewBelow`: bez `reason`.

Przy `occlusion`, `near_wire` i różnych odczytach końców pewność wynosi najwyżej 0.9 × `reviewBelow`, a reszta prawdopodobieństwa przechodzi na wymagany odczyt (druga strona drutu, drugi koniec). Zmiana bez użytecznej składowej w obszarze tarczy daje `hit: null`, `confidence: 0`, puste `candidates` i `reason: 'low_confidence'` (albo `occlusion`, gdy składowej nie da się zmierzyć, a dotyka krawędzi kadru).

Ewaluacja syntetyczna (`tip-detector-synthetic.test.ts`): 62 pary z `synthetic-scene.ts`, telefon po obu stronach, tarcza widziana pod kątem około 46°. 47 wyraźnych lotek (wszystkie 20 single, 8 double, 8 treble, 4 Outer Bull, 4 Bull, 3 miss, co najmniej 3 mm od drutu) jest poprawnych, 7 lotek do 1 mm od drutu i 4 zasłonięte są do potwierdzenia, 4 zdarzenia `none` są poprawne. Błędnych: 0. Ograniczenia:

- obrazy są syntetyczne: płaskie kolory, równomierny szum, bez cieni, odbić, rozmycia i JPEG-a, a lotka ma kolory odróżnialne od tarczy,
- w `fixtures/` nie ma jeszcze zdjęć z telefonu, więc progi nie są strojone na prawdziwych zdjęciach,
- lotka na zdjęciu leży po stronie dalszej od telefonu. Przy krawędzi tarczy po tej stronie wycinek obcina większość lotki i reguły baseline dają `none`, tak samo jak w obserwatorze lotek.

### Worker detekcji

`@autoscore/vision/detector-worker` to wejście Web Workera. Woła tylko `attachDetectorWorker(self)` z detektorem `tip`. Strona tworzy go jako worker modułowy (`new Worker(url, { type: 'module' })`). Uruchamia go telefon w trybie pracy (rzuty z kamery) i w „Sprawdź lotkę” w kroku kalibracji (`packages/web/src/camera/detector-worker.ts`, import `?worker` z Vite), dopiero przy pierwszej lotce.

Protokół (`detector-worker-protocol.ts`):

- żądanie `DetectorRequest`: `{ id, before, after, calibration }`, klatki w formacie `Frame`, `calibration` może być `null`,
- odpowiedź `DetectorResponse`: `{ id, detection }` albo `{ id, error }`, z tym samym `id` co żądanie.

Błąd detektora i klatka, której `data.length` nie wynosi `width * height * 4`, dają `{ id, error }` z komunikatem błędu, a nie nieobsłużone odrzucenie. `handleDetectorRequest(request, detector?)` obsługuje jedno żądanie i nigdy nie odrzuca. `attachDetectorWorker(scope, detector?)` podpina go pod zdarzenie `message` zakresu `DetectorWorkerScope` (globalny `self` workera albo atrapa w testach).

## Wycinek tarczy

`boardCrop(calibration, { maxSide? })` (`board-crop.ts`) wyznacza prostokąt tarczy w pełnej klatce kamery: obrys koła r = `BOARD_CROP_RADIUS_MM` (187 mm, czyli zewnętrzna krawędź double plus 10 %) z 72 punktów rzutowanych na obraz, zaokrąglony na zewnątrz do pełnych pikseli i przycięty do obrazu. Wynik ma rozmiar wyjściowy z dłuższym bokiem najwyżej `maxSide` (domyślnie `MAX_CAMERA_PHOTO_SIDE`, czyli 1024 px), bez powiększania małej tarczy, oraz kalibrację przeniesioną do pikseli wycinka, zgodną ze schematem `CameraCalibration`. Prostokąt pusty po przycięciu, czyli tarcza poza obrazem, daje błąd.

## Obserwator lotek

`createDartWatcher(options?)` (`dart-watcher.ts`) dostaje kolejne klatki analizy wycinka tarczy (`WATCH_FRAME_WIDTH` × `WATCH_FRAME_HEIGHT`, czyli 320×180) i zwraca zdarzenie albo `null`. Czas płynie tylko z `frame.timestamp`.

- Ruch to zmiana między kolejnymi klatkami co najmniej `MIN_EVENT_CHANGE`. Obraz jest stały po `stillMs` (domyślnie 600 ms) bez ruchu. Epizod ruchu trwa od pierwszej do ostatniej klatki z ruchem.
- Pierwsza stała klatka (na starcie i po `reset()`) staje się odniesieniem i daje `start`. Obserwator nie widział wtedy wyjęcia, więc w tarczy mogą tkwić lotki, a ich szybkie wyjęcie (krócej niż `removalMs`) da `dart`.
- Epizod ruchu trwający co najmniej `removalMs` (domyślnie 1500 ms, ręka przed tarczą) daje `cleared` i zeruje licznik lotek.
- Inaczej stała klatka jest porównana z odniesieniem regułami baseline. Zmiana w jednym miejscu to lotka: `dart` z kolejnym numerem 1-3, a klatka staje się odniesieniem. Czwarta i dalsza lotka przed `cleared` nie daje zdarzenia, ale też przesuwa odniesienie. Zmiana całego kadru (ekspozycja, autofocus) po cichu staje się odniesieniem. Brak zmiany i zmiana w mniej niż `MIN_ACTIVE_CELLS` kratkach nie dają niczego i nie przesuwają odniesienia.
- Zmiana rozmiaru klatki bez `reset()` daje błąd.

Progi baseline i oba czasy da się nadpisać w `options`.

## Zestaw testowy

Ewaluacja czyta sesje z katalogu `fixtures/` w repo. Na tej gałęzi go jeszcze nie ma.

```
fixtures/
  <sesja>/
    labels.json        # opis sesji i lista zdarzeń z oczekiwanym wynikiem
    calibration.json   # opcjonalnie: CameraCalibration dla kamery tej sesji
    NN-before.jpg      # ostatnia stabilna klatka przed zdarzeniem
    NN-after.jpg       # pierwsza stabilna klatka po zdarzeniu
```

Sesja to podkatalog z `labels.json`. Inne podkatalogi i pliki (np. `README.md`) są pomijane, a sesje idą w kolejności nazw.

`labels.json`:

```json
{
  "session": "<sesja>",
  "events": [
    { "id": "01", "before": "01-before.jpg", "after": "01-after.jpg", "expected": { "kind": "none" } },
    { "id": "02", "before": "02-before.jpg", "after": "02-after.jpg", "expected": { "kind": "dart", "segment": 20, "multiplier": 3 } },
    { "id": "03", "before": "03-before.jpg", "after": "03-after.jpg", "expected": { "kind": "removal" } }
  ]
}
```

- `session` musi być nazwą katalogu sesji. Opcjonalne pola sesji to `recordedAt`, `camera` i `note`.
- Zdarzenie ma unikalne `id`, nazwy plików `before` i `after` w katalogu sesji (bez `/`, `\` i `..`), `expected` i opcjonalnie `afterTime` (s) oraz `comment`.
- Opcjonalne `source` i `verified` mówią, skąd jest etykieta lotki. Eksport zdjęć z serwera wpisuje je przy każdym zdarzeniu: `source` to `manual` dla wpisu z klawiatury albo `phone-<id kamery>` dla trafienia z telefonu, a `verified` jest `true` dla wpisu ręcznego i dla trafienia z telefonu rozstrzygniętego przez gracza. Etykieta bez tych pól liczy się jak ręczna i potwierdzona, więc starsze sesje działają bez zmian.
- `expected.kind`:
  - `dart`: wbita lotka z `segment` i `multiplier` w kodowaniu `Hit` z `@autoscore/schema`, opcjonalnie z `turn` i `comment`. Lotka poza polem punktowym to `segment: 0, multiplier: 0`,
  - `removal`: wyjmowanie lotek,
  - `none`: zmiana, która nie jest rzutem (autofocus, ekspozycja, dryf światła).

`loadFixtureSessions(dir)` i `loadFixtureSession(dir)` wczytują sesje i sprawdzają `labels.json` i `calibration.json` schematami Zod. Błąd podaje ścieżkę pliku i pola. Klatki dekoduje dopiero `loadEventFrames(event)`.

## Ewaluacja

```sh
pnpm --filter @autoscore/vision run eval
pnpm --filter @autoscore/vision run eval --detector baseline --threshold 0.8 --json /tmp/eval.json
```

Bez katalogu `fixtures/` komenda kończy się kodem 1 i błędem `Cannot read fixtures directory`. Tak jest na tej gałęzi, dopóki nie dojdą sesje z prawdziwej tarczy.

| Flaga | Domyślnie | Znaczenie |
|---|---|---|
| `--detector <nazwa>` | `baseline` | Detektor z `DETECTORS` (`baseline` albo `tip`). Nieznana nazwa daje błąd z listą dostępnych. |
| `--fixtures <katalog>` | `fixtures/` w repo | Katalog z sesjami. |
| `--threshold <liczba>` | `0.8` | Próg pewności od 0 do 1. Lotka poniżej progu trafia do potwierdzenia. |
| `--json <plik>` | brak | Zapis raportu w JSON. |
| `--all-sources` | wyłączone | Liczy też lotki z kamery bez potwierdzenia gracza. |

Domyślnie ewaluacja pomija lotki z `source` innym niż `manual` i `verified: false` (`selectEvaluatedEvents` w `event-filter.ts`), bo ich etykieta to odczyt tego samego detektora, który ewaluacja ocenia. Zdarzenia `removal` i `none` liczą się zawsze, a sesja, w której nic nie zostało, odpada. Gdy coś pominięto, komenda wypisuje „Pominięte lotki z kamery bez potwierdzenia: N (--all-sources liczy wszystkie)”.

Ścieżki względne liczą się od katalogu roboczego, pod `pnpm --filter` to `packages/vision`. Nieznana flaga, nieznany detektor, zły próg, brak sesji, błędny `labels.json` albo `calibration.json` i błąd detektora kończą komendę kodem 1, z komunikatem na stderr. Błędne detekcje nie są błędem: kod 0 znaczy, że ewaluacja się odbyła.

Wynik każdego zdarzenia:

- **poprawne**: dobry rodzaj zdarzenia, a dla lotki w sesji z kalibracją także dobry segment i mnożnik,
- **do potwierdzenia**: wykryta lotka bez odczytu (`hit: null`) albo z pewnością poniżej progu, tam gdzie lotka naprawdę była,
- **błędne**: zły rodzaj zdarzenia, zły odczyt pewnej lotki albo lotka (także niepewna) tam, gdzie nie było rzutu,
- **bez oceny**: pewna lotka w sesji bez `calibration.json`. Trafienie oceniamy tylko z kalibracją.

Raport JSON ma te same liczby: `totals`, `sessions`, `kinds` (rodzaj oczekiwany i wykryty), `hits` (trafienia z sesji z kalibracją, `skippedNoCalibration` i `byHit`) oraz `events` z wynikiem każdego zdarzenia. Nie ma w nim znaczników czasu ani ścieżek, więc dwa przebiegi na tym samym kodzie dają identyczny plik. Zmianę w detekcji porównujemy z raportem sprzed niej.

Ewaluacja sprawdza wynik detektora schematem Zod i zatrzymuje się z nazwą sesji i zdarzenia, gdy jest niepoprawny.

## Automatyczna kalibracja

Czysty TypeScript bez OpenCV, w głównym wejściu. Aplikacja uruchamia go w Web Workerze.

- `detectBoard(frame, options?)`: szuka tarczy i zwraca `{ status: 'found', calibration, quality, twenty }` albo `{ status: 'not_found', reason }`. `calibration` jest w pikselach `frame`, `quality` od 0 do 1. Klatki większe niż `options.maxSide` (domyślnie `BOARD_DETECT_MAX_SIDE` = 1024) zmniejsza sama. Działa dla klatek poziomych i pionowych. Wynik jest deterministyczny.
  - Kroki: maska nasyconych kolorów, pierścienie double i treble jako spójne składowe, dopasowanie elips, środek tarczy z pęku dwóch współśrodkowych okręgów (pod perspektywą to nie środek elipsy), potem dopasowanie homografii do krawędzi pięciu okręgów (double, treble, Outer Bull) metodą Levenberga–Marquardta.
  - Położenie pól daje naprzemienność czerwony/zielony na double i treble oraz ciemny/jasny na singlach (faza harmonicznej o okresie 36°). Spośród czerwonych pól 20 to to, które jest najbliżej góry obrazu. Cyfr nie czyta. `twenty` to `sure`, gdy to pole jest wyraźnie najbliżej góry, albo `guess`, gdy drugie czerwone pole jest bliżej niż 8° (np. kamera obrócona o ok. 15°): geometria jest wtedy tak samo pewna, a położenie 20 to lepszy z dwóch obrotów do potwierdzenia przez gracza („20 nie tutaj” w aplikacji).
  - `reason`: `no_board` (brak tarczy albo za niska jakość, próg `MIN_BOARD_QUALITY` albo `options.minQuality`), `partial` (zewnętrzna krawędź double albo jej otoczenie wychodzi poza kadr). Niepewne położenie 20 nie jest już `not_found`, tylko `found` z `twenty: 'guess'`, bo gracz poprawia je jednym przyciskiem, a przy niepewnej geometrii detektor dalej wybiera `not_found`.
- `resizeFrame(frame, maxSide)`: zmniejsza klatkę średnią po polu, tak żeby dłuższy bok miał `maxSide`. Nigdy nie powiększa.
- `scaleCalibration(calibration, imageWidth, imageHeight)`: te same punkty w innym rozmiarze tego samego obrazu, x i y skalowane osobno. Wynik przechodzi `CameraCalibration`.
- `assessLighting(frame, calibration)`: `{ status: 'ok' | 'dark' | 'overexposed', meanLuminance, clippedFraction }`. Z kalibracją mierzy wnętrze zewnętrznej krawędzi double, bez niej cały kadr. Progi `MIN_MEAN_LUMINANCE` (60) i `MAX_CLIPPED_FRACTION` (0,05 pikseli z luminancją od 250) są tymczasowe, do sprawdzenia na prawdziwych zdjęciach.

### Tarcza syntetyczna

`renderBoardScene(scene)` (tylko `@autoscore/vision/node`) rysuje płaską tarczę w znanej perspektywie i zwraca `{ frame, calibration }`. `calibration` to `CALIBRATION_BOARD_POINTS` rzutowane na obraz, czyli wzorzec.

- Kamera otworkowa w odległości 1,2 m: `viewingAngle` (90 na wprost), `side` (`left` albo `right`), `roll`, `span` (część krótszego boku na średnicę zewnętrznej krawędzi double) i rozmiar obrazu.
- Tarcza w standardowych kolorach, bez cyfr: single ciemne i kremowe (20 ciemne), double i treble czerwone i zielone (20 czerwone), Outer Bull zielony, Bull czerwony, ciemne obramowanie do r = 225 mm i jasne druty o szerokości 1 mm.
- Tło i zakłócenia: ściana, kształty na ścianie, szum Gaussa z ziarnem, rozmycie, gradient jasności, przyciemnienie i prześwietlenie.

`SYNTHETIC_SCENES` to stała lista dla testów i ewaluacji: `clean` (32: 960×540, kąty 35–55°, obie strony, obrót −5, 0 i 5°, oraz dwie sceny pionowe 540×960), `degraded` (10), `no_board` (3) i `partial` (3).

### Ewaluacja kalibracji

```sh
pnpm --filter @autoscore/vision run eval:calibration --synthetic
pnpm --filter @autoscore/vision run eval:calibration
pnpm --filter @autoscore/vision run eval:calibration --fixtures <katalog> --json /tmp/calibration.json
```

| Flaga | Domyślnie | Znaczenie |
|---|---|---|
| `--fixtures <katalog>` | `fixtures/phone-calibration/` w repo | Katalog ze zdjęciami tarczy. |
| `--synthetic` | wyłączone | Ocenia `SYNTHETIC_SCENES` zamiast plików. |
| `--json <plik>` | brak | Zapis raportu w JSON. |

Układ katalogu: każdy katalog (na dowolnej głębokości) z plikiem `calibration.json` to grupa. Każdy `*.jpg` bezpośrednio w nim to jeden przypadek oceniany względem tej kalibracji. `calibration.json` to plik, który pobiera ekran kalibracji z pliku.

```
fixtures/phone-calibration/
  stanowisko-1/
    calibration.json
    IMG_0001.jpg
    IMG_0002.jpg
  stanowisko-2/
    calibration.json
    IMG_0101.jpg
```

JPEG dekoduje `readJpegFrame`, bez obrotu z EXIF, jak w trybie pliku. Zdjęcie o innym rozmiarze niż jego `calibration.json` to błąd z nazwą pliku.

Raport dla każdego przypadku: nazwa, czy tarcza znaleziona, czy 20 jest złe (kandydat obrócony o całe pola pasuje do wzorca lepiej niż bez obrotu), `meanMm` i `maxMm` z `calibrationErrorMm`. Dla każdej grupy: znalezione / wszystkie, liczba złych 20, średnia ze średnich i najgorszy błąd. JSON nie ma znaczników czasu ani ścieżek bezwzględnych, więc dwa przebiegi dają identyczny plik.

Kody wyjścia jak w `eval`: brak katalogu kończy się kodem 1 i komunikatem `Cannot read …` na stderr, katalog bez przypadków kodem 1 i `No calibration photos in …`. Nieznalezione i złe detekcje nie są błędem: kod 0. Na tej gałęzi nie ma jeszcze `fixtures/phone-calibration/`, więc komenda bez `--synthetic` kończy się kodem 1.

## Testy

```sh
pnpm --filter @autoscore/vision test
```

Testy zapisują małe pliki JPEG i sesje w katalogu tymczasowym i usuwają je po sobie. Żaden test nie czyta katalogu `fixtures/` w repo.

Testy detektora `tip` biorą pary zdjęć z `synthetic-scene.ts`, tylko w pamięci. Moduł jest eksportowany jako `@autoscore/vision/synthetic-scene` tylko dla testów e2e. `createScene({ side, viewingAngle?, height?, width? })` ustawia aparat 600 mm od środka tarczy, z lewej albo z prawej, i daje kalibrację w pikselach obrazu. `renderPair(scene, { dart?, earlier?, occluder?, brightness?, seed? })` rysuje tarczę z szumem z ziarnem, nową lotkę na zdjęciu „po”, wcześniejsze lotki na obu zdjęciach i lotkę zasłaniającą nową. Pustą tarczę rysuje raz na stronę i rozmiar.
