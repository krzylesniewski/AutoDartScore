# @autoscore/vision

Geometria tarczy, interfejs detektora i ewaluacja detekcji. Pakiet ma model tarczy w mm, homografię z obrazu na płaską tarczę, kalibrację z czterech punktów, format klatki `Frame` i baseline, który odróżnia zmianę po rzucie od szumu, ale nie odczytuje segmentu. Źródeł klatek (kamera, nagranie) jeszcze tu nie ma.

## Wejścia

| Import | Środowisko | Zawartość |
|---|---|---|
| `@autoscore/vision` (`src/index.ts`) | przeglądarka i Node | `Frame`, geometria tarczy, homografia, kalibracja (`calibrationPointsInOrder`, `rotateCalibration`, `viewingAngle`, `boardFramePercent`, `boardOverlay`), `jpegSize`, wycinek tarczy (`boardCrop`), obserwator lotek (`createDartWatcher`), `Detector`, `baselineDetector`, `DETECTORS` |
| `@autoscore/vision/node` (`src/node.ts`) | tylko Node | `readJpegFrame`, wczytywanie zestawu testowego, ewaluacja i komenda `eval` |

Główne wejście importuje tylko `@autoscore/schema`, `zod` i własne moduły, bez `node:*` i bez globali Node (`process`, `Buffer`). Pilnują tego dwie rzeczy:

- `pnpm typecheck` sprawdza `src/index.ts` drugi raz z `tsconfig.browser.json` (biblioteki DOM, bez typów Node),
- `browser-entry.test.ts` przechodzi graf importów od `src/index.ts` i sprawdza listę zewnętrznych paczek.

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
- `boardOverlay(calibration)`: sześć okręgów, 20 drutów promieniowych i 20 etykiet segmentów w pikselach obrazu, do narysowania siatki na zdjęciu. Błąd, gdy homografia go rzuca.
- `jpegSize(bytes)`: szerokość i wysokość z pierwszego znacznika SOF, bez dekodowania i bez obrotu z EXIF, tak jak `readJpegFrame`. Błąd dla pliku, który nie jest JPEG-iem, albo uciętego.

## Interfejs `Detector`

`detect({ before, after, calibration })` dostaje parę klatek i kalibrację (albo `null`) i zwraca `Detection`:

- `{ kind: 'dart', hit, confidence, candidates }`: `hit` to `Hit` albo `null` (brak odczytu, zawsze do potwierdzenia), `confidence` od 0 do 1, `candidates` to `Hit` z `probability`, jak `review.candidates` w kontrakcie,
- `{ kind: 'removal' }`: wyjmowanie lotek,
- `{ kind: 'none' }`: zmiana, która nie jest rzutem.

Nowy detektor dopisujemy do `DETECTORS` w `src/detectors.ts`.

### Baseline

`baselineDetector` to metoda ze spike'a `spikes/camera/detect-events.mjs` przeniesiona na parę klatek. `measureChange` liczy jasność z R, G i B (alfę pomija) w 320×180 i zmienione piksele (różnica ponad 25) w kratkach 20×20. Mała zmiana, zmiana całego kadru (ekspozycja, autofocus) albo zmiana w mniej niż 2 kratkach to `none`. Reszta to lotka bez odczytu, więc każda wykryta lotka jest do potwierdzenia. Kalibracji baseline nie używa. Klatka musi mieć co najmniej 320×180, a obie klatki ten sam rozmiar.

Ograniczenie: baseline nigdy nie zwraca `removal`. Spike rozpoznawał wyjmowanie lotek po długości ruchu między klatkami, a para klatek tej informacji nie ma.

Progi baseline (`ANALYSIS_WIDTH`, `ANALYSIS_HEIGHT`, `MIN_EVENT_CHANGE`, `LARGE_CHANGE`, `GLOBAL_SPREAD`, `MIN_ACTIVE_CELLS`) są eksportowane, żeby obserwator lotek używał tych samych wartości.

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
| `--detector <nazwa>` | `baseline` | Detektor z `DETECTORS`. Nieznana nazwa daje błąd z listą dostępnych. |
| `--fixtures <katalog>` | `fixtures/` w repo | Katalog z sesjami. |
| `--threshold <liczba>` | `0.8` | Próg pewności od 0 do 1. Lotka poniżej progu trafia do potwierdzenia. |
| `--json <plik>` | brak | Zapis raportu w JSON. |

Ścieżki względne liczą się od katalogu roboczego, pod `pnpm --filter` to `packages/vision`. Nieznana flaga, nieznany detektor, zły próg, brak sesji, błędny `labels.json` albo `calibration.json` i błąd detektora kończą komendę kodem 1, z komunikatem na stderr. Błędne detekcje nie są błędem: kod 0 znaczy, że ewaluacja się odbyła.

Wynik każdego zdarzenia:

- **poprawne**: dobry rodzaj zdarzenia, a dla lotki w sesji z kalibracją także dobry segment i mnożnik,
- **do potwierdzenia**: wykryta lotka bez odczytu (`hit: null`) albo z pewnością poniżej progu, tam gdzie lotka naprawdę była,
- **błędne**: zły rodzaj zdarzenia, zły odczyt pewnej lotki albo lotka (także niepewna) tam, gdzie nie było rzutu,
- **bez oceny**: pewna lotka w sesji bez `calibration.json`. Trafienie oceniamy tylko z kalibracją.

Raport JSON ma te same liczby: `totals`, `sessions`, `kinds` (rodzaj oczekiwany i wykryty), `hits` (trafienia z sesji z kalibracją, `skippedNoCalibration` i `byHit`) oraz `events` z wynikiem każdego zdarzenia. Nie ma w nim znaczników czasu ani ścieżek, więc dwa przebiegi na tym samym kodzie dają identyczny plik. Zmianę w detekcji porównujemy z raportem sprzed niej.

Ewaluacja sprawdza wynik detektora schematem Zod i zatrzymuje się z nazwą sesji i zdarzenia, gdy jest niepoprawny.

## Testy

```sh
pnpm --filter @autoscore/vision test
```

Testy zapisują małe pliki JPEG i sesje w katalogu tymczasowym i usuwają je po sobie. Żaden test nie czyta katalogu `fixtures/` w repo.
