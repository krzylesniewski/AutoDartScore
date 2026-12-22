# @autoscore/web

Front: SPA w React 19 i Vite, układ pod tablet w poziomie. Style to Tailwind 4 oparty tylko na tokenach motywu z [design/theme.css](../../design/theme.css), importowanych w `src/theme.css`. Teksty dla użytkownika są po polsku w `src/i18n/pl.ts`.

## Uruchomienie

```sh
pnpm --filter @autoscore/web dev
```

Front potrzebuje działającego serwera. Vite przekazuje `/api` (także WebSocket) do adresu z `AUTOSCORE_API_URL`, domyślnie `http://localhost:3000`, i obcina prefiks `/api`. Serwer Vite nasłuchuje na wszystkich interfejsach, więc tablet w sieci otwiera `http://<adres-IP-komputera>:5173`. Całość, czyli serwer i front razem, uruchamia `pnpm dev` w katalogu głównym, zobacz [README](../../README.md).

## Konfiguracja

| Zmienna | Domyślnie | Znaczenie | Przykład |
|---|---|---|---|
| `VITE_API_URL` | brak, front woła `/api` | Adres serwera API dla REST i połączenia na żywo. Wskazuje główny adres serwera, bez `/api`. | `https://api.example.com` |
| `VITE_BASE` | `/` | Ścieżka bazowa builda, gdy aplikacja jest pod podścieżką. Musi zaczynać się i kończyć na `/`. | `/autoscore/` |

Obie zmienne są czytane przy starcie Vite (`build` i `dev`), więc zmiana wymaga nowego builda albo restartu serwera Vite. Bez `VITE_API_URL` front woła `/api` przez proxy Vite. Z nią front woła API bezpośrednio, a WebSocket używa `wss://` albo `ws://` zależnie od schematu tego adresu. `VITE_BASE` pochodzi ze zmiennych środowiskowych powłoki, nie z plików `.env`:

```sh
VITE_BASE=/autoscore/ VITE_API_URL=https://api.example.com pnpm --filter @autoscore/web build
```

## Ekrany

Routing przez hash w `src/App.tsx`, z trasami opisanymi niżej.

Każdy inny adres przekierowuje na `#/`.

### `#/`: ekran startowy

Po lewej formularz nowej gry:

- Najpierw typ: „Mecz 1v1”, „Zabawa”, „Trening” albo „Turniej”.
- Potem gracze, od ostatnio aktywnego, z przyciskiem „+ Nowy gracz”. Nowy gracz ma imię, avatar emoji i jeden z 16 kolorów. Bez wyboru kolor jest dobrany automatycznie.
- Emoji wybiera się z siatki 3 grup po 10: „Film i gry”, „Sport”, „Postaci”. Można też wpisać jedno własne w polu „Inne emoji”, a „Bez emoji” zostawia inicjał.
- Opcje zależne od typu: punkty startowe, liczba legów albo tryb treningu (Free run, Solo 501, Końcówki, Snajper, Finisher). Przy „Końcówkach” dochodzi przedział „2-50” albo „51-100” (domyślnie 2-50).
- Trening poza Snajperem i Finisherem ma jednego gracza, więc wybór innego gracza zastępuje poprzedniego. Snajper i Finisher przyjmują od 1 do 6 graczy. Kolejność rzucania to kolejność wyboru, a zmieniają ją strzałki w liście „Kolejność rzucania” w podsumowaniu. Gracz dodany przez „+ Nowy gracz” jest od razu wybrany.
- Snajper ma kartę „Pola do trafienia” z licznikiem „N z 6”:
  - 6 miejsc na pola w kolejności gry. Każde wybrane pole ma przycisk usuwania („Usuń pole D20”), a puste miejsce jest przerywaną ramką,
  - przełącznik mnożnika S/D/T, od lg z pełnymi nazwami „Single”, „Double” i „Treble”. Mnożnik zostaje po dodaniu pola,
  - siatkę z 1-20 w wybranym mnożniku oraz „25” i „Bull”, które od mnożnika nie zależą. Pole już wybrane i cała siatka przy 6 polach są nieaktywne,
  - „Losuj”, który zastępuje listę losowymi polami: tyle, ile jest wybranych (co najmniej 2), a przy pustej liście 4,
  - „Wyczyść”, który czyści listę.
- Finisher ma kartę „Zakończenia” z licznikiem „N z 6”:
  - 6 miejsc na zakończenia w kolejności gry. Każde wybrane zakończenie ma przycisk usuwania („Usuń zakończenie 121”) i strzałki zmiany kolejności,
  - pole „Zakończenie (2–170)” z przyciskiem „Dodaj”. Enter w polu działa jak „Dodaj” i nie startuje gry. Po dodaniu pole jest puste i ma fokus. Przy 6 zakończeniach pole i „Dodaj” są nieaktywne, a fokus po dodaniu szóstego przechodzi na nagłówek karty,
  - komunikat przy polu, gdy liczba jest spoza 2–170, nie da się jej zamknąć trzema rzutkami (na przykład 159) albo jest już na liście. Znika przy pisaniu i przy zmianie listy,
  - „Zakres losowania”: „2–50”, „51–100”, „101–170” albo „Wszystkie” (domyślnie). Zmiana zakresu nie zmienia listy,
  - „Losuj” i „Wyczyść” jak w Snajperze. „Losuj” bierze tylko zakończenia z zakresu, które da się zamknąć trzema rzutkami.
- Snajper i Finisher pamiętają swoje listy przy zmianie trybu i typu gry.
- W Snajperze podsumowanie po prawej ma wiersze „Pola” (wybrane pola po kolei albo „Nie wybrano pól”) i „Zasady”. Linia w pasku ze „Start gry” (od sm) mówi „Wybierz jeszcze 2 pola” albo „Wybierz jeszcze 1 pole”, dopóki nie ma 2 pól, a potem na przykład „4 pola · 3 graczy · bez limitu rzutek · pole można pominąć (✗)”. „Start gry” działa od 2 pól i co najmniej jednego gracza.
- W Finisherze podsumowanie ma wiersze „Zakończenia” (na przykład „121 · 40 · 87” albo „Nie wybrano zakończeń”) i „Zasady”. Linia w pasku mówi „Wybierz jeszcze 2 zakończenia” albo „Wybierz jeszcze 1 zakończenie”, a od 2 zakończeń na przykład „4 zakończenia · 3 graczy · bez limitu podejść · zakończenie można pominąć (✗)”. „Start gry” działa od 2 zakończeń i co najmniej jednego gracza.
- Od lg kolumna z podsumowaniem i „Gry do dokończenia” w Snajperze i Finisherze się przewija. Podsumowanie z 6 graczami jest wtedy całe, a lista gier ma co najmniej 200 px wysokości.
- Turniej ma własny wybór graczy, osobny od pozostałych typów, więc przełączanie kafli go nie zmienia. „Mecz 1v1”, „Zabawa” i „Trening” dzielą jeden wybór, a zmiana typu przycina go do limitu nowego typu.

„Turniej” ma własne pola:

- „Nazwa turnieju”, domyślnie „Turniej DD.MM.YYYY” z dzisiejszą datą, do 60 znaków. Pusta nazwa blokuje start.
- „Format”: „Liga”, „Puchar” albo „Grupa + play-off” (domyślnie). Liga i grupa mają od 3 do 10 graczy, puchar od 3 do 16. Zmiana formatu przycina wybór do nowego limitu.
- „Zasady”: punkty startowe 301, 501 (domyślnie) albo 701, a w „Grupa + play-off” także „Do play-off” 2, 4 (domyślnie) albo 8 z podpowiedzią par.
- „Mecze dodatkowe” (poza ligą): „Mecz o 3. miejsce” w pucharze i w grupie, „Pocieszenie” tylko w grupie. Przełącznik, którego format nie rozegra (na przykład puchar 3 graczy), jest nieaktywny i pokazuje powód.
- „Długość meczów”: liczba wygranych legów od 1 do 9 dla każdej fazy, która się odbędzie, z przyciskami „−” i „+”.

Po prawej, zamiast podsumowania, panel „Plan turnieju” z liczbą meczów w każdej fazie i sumą „Razem meczów”. Liczy je silnik (`computeTournament` z `@autoscore/engine`), więc wolne losy i mecze, których format nie rozegra, nie wchodzą do sumy. Przy błędnych ustawieniach panel pokazuje pierwszy powód. Pod planem jest przełącznik „Publiczny link z kodem QR” (domyślnie włączony) i przycisk „Rozpocznij turniej”: od lg na dole panelu, poniżej lg w pasku pod ekranem. Start wysyła `POST /tournaments` i otwiera `#/tournaments/:id`. Gdy trwa już inny turniej, obok błędu jest link „Przejdź do turnieju”.

Po prawej (przy pozostałych typach) podsumowanie wybranych ustawień, a przy każdym typie lista gier do dokończenia (w trakcie i porzuconych, od najnowszej):

- Każdy wiersz ma przycisk „Dokończ”.
- „Porzuć” pojawia się przy meczu 1v1 i zabawie w toku, od startu, także przed pierwszą rzutką. Trening nie ma „Porzuć”.
- „Zakończ trening” (z potwierdzeniem) pojawia się w treningu po pierwszej rzutce, a w „Końcówkach” po pierwszej próbie. Snajper i Finisher go nie mają.
- Wiersz „Końcówek” pokazuje udane próby, wszystkie próby i skuteczność, np. „7/12” i „58%”.
- Wiersz Snajpera („Trening: Snajper”) pokazuje bieżące pole i rzucającego, np. „Pole 2 z 4 · rzuca Ola”, a obok etykietę pola. Ma tylko „Dokończ”, bez „Porzuć” i „Zakończ trening”, więc zostaje na liście, dopóki ktoś nie dokończy gry.
- Wiersz Finishera („Trening: Finisher”) ma tak samo tylko „Dokończ” i pokazuje np. „Zakończenie 2 z 4 · rzuca Ola”, a obok liczbę do zamknięcia.
- Zakończony trening znika z listy.

### `#/matches/:id`: ekran gry

Ekran ma:

- pasek wyników, trzy sloty rzutek, sumę tury i podpowiedź zamknięcia,
- klawiaturę: 1-20 w kolejności z tarczy, osobne „25” i „Bull”, „Miss”, „Reszta Miss” i S/D/T,
- „Cofnij”,
- „Porzuć mecz”, z potwierdzeniem, w meczu 1v1 i zabawie w toku, od startu,
- „Zakończ trening”, z potwierdzeniem, w treningu po pierwszej rzutce albo próbie, poza Snajperem i Finisherem,
- „Do weryfikacji”, gdy ostatnia tura ma rzutkę, którą da się oznaczyć,
- okno niepewnej lotki dla rzutki do weryfikacji. Rzutka z telefonu z `photoId` ma w oknie kwadratowy wycinek zdjęcia lotki wokół grotu z kółkiem na grocie (`DartPhoto`, `GET /matches/:id/throws/:throwId/photo`). Bez grotu okno pokazuje całe zdjęcie. Zdjęcie, które jeszcze nie doszło (`404`), telefon pyta jeszcze 3 razy co 2 s, a potem okno zostaje bez zdjęcia. Lotka, której telefon nie odczytał, ma zdanie „Kamera zauważyła lotkę, ale nie odczytała pola. Wybierz właściwe pole.” zamiast odczytu i bez przycisku potwierdzenia. Kto pierwszy wybierze, na laptopie albo na telefonie, ten rozstrzyga. Gdy wybór padnie na innym urządzeniu, okno znika, a ekran najwyżej przez 5 s pokazuje „Lotka N: wybrano … na innym urządzeniu.”. Ten sam tekst pojawia się, gdy weryfikacja z laptopa dostanie 409 `throw_not_pending`, a świeżo pobrany stan pokazuje rzutkę rozstrzygniętą,
- przełączniki głosu i efektów.

„Nowa runda” nie stoi na ekranie gry, dopóki nie dostanie działania.

#### Nagłówek i układ

- Nagłówek pokazuje „Kolejka N”, czyli kolejkę rzucającego w bieżącym legu. Free run nie ma kolejki.
- W meczu turnieju pierwsza pozycja ustawień w nagłówku to etykieta meczu, np. „Grupa, mecz 7” albo „Półfinał 2”, zamiast „Mecz 1v1”.
- Obok stoi zegar lega liczony od pierwszej rzutki lega, bez przerw między porzuceniem a wznowieniem. W Free run to zegar sesji.
- „Cofnij” stoi w klawiaturze. Po końcu Solo 501, gdy klawiatury już nie ma, stoi osobno pod slotami rzutek.
- Od lg karta zamknięcia stoi na dole prawej kolumny i wypełnia całą wolną wysokość pod klawiaturą, co najmniej 80 px. Trasa i etykieta rosną razem z kartą, a klawiatura nie zmienia przez to rozmiaru ani miejsca. Poniżej lg karta stoi pod slotami, nad klawiaturą.

#### Pasek wyników i panel lega

- Pasek wyników pokazuje punkty zbite w legu („▼ 131 w 2 turach”) i ostatnią turę czekających graczy („▼ 60” albo „Bust”).
- Poza treningiem „Końcówki” jest panel lega z historią tur i kafelkami „Najwyższa tura”, „Rzutek w legu” i „Busty”. W Free run panel nie ma kafelków.
- Od lg panel lega stoi w lewej kolumnie pod paskiem wyników, do dołu ekranu. Poniżej lg otwiera go przycisk „Tury” w nagłówku.

#### Klawiatura i skróty

- Liczby leżą domyślnie na kole z 20 na górze i z „25” i „Bull” w środku. Siatkę w tej samej kolejności można wybrać na ekranie „Ustawienia”.
- „25” i „Bull” nie zależą od S/D/T.
- „Reszta Miss” to jedna komenda (`POST /matches/:id/rest-miss`), po której serwer wpisuje Miss za każdą rzutkę, która została w turze.
- Rząd „Najczęstsze: <imię>” pokazuje do 6 najczęstszych trafień rzucającego z `GET /players/:id/frequent-hits` (zamknięte tury gier liczonych do statystyk, bez Miss, np. S20, T20, Bull). Klik wpisuje dokładnie to trafienie bez względu na S/D/T.
- W siatce ten rząd stoi nad liczbami. W kole jest tylko od lg, nad „Miss”. Miejsce na rząd jest zarezerwowane, więc klawiatura nie przesuwa się w trakcie ładowania, po błędzie ani po zmianie gracza.
- Kliknięcie albo dotknięcie karty zamknięcia wpisuje pierwszą rzutkę podpowiedzi.

Skróty na klawiaturze komputera:

- Spacja to Miss. S, D i T zmieniają mnożnik.
- Cyfry wpisują 1-20. Po 1 albo 2 ekran czeka do 1 s na drugą cyfrę, a Enter wpisuje od razu.
- B to 25, Shift+B to Bull, Backspace to „Cofnij”.
- Enter bez czekającej cyfry wpisuje pierwszą rzutkę podpowiedzi zamknięcia.
- Skróty nie działają w polach tekstowych, przy otwartym oknie i z wciśniętym Ctrl, Cmd albo Alt.
- Spacja i Enter z fokusem na przycisku, linku albo przełączniku poza klawiaturą rzutek klikają tę kontrolkę.

#### Komendy i błędy

- Rzutka, której nie udało się zapisać, odrzuca stuknięcia czekające za nią w kolejce. Błąd zostaje do następnej udanej akcji.
- Każde żądanie do API kończy się błędem po 8 s bez odpowiedzi.
- Po błędzie sieci rzutka idzie jeszcze raz, z tym samym `eventId`. „Reszta Miss” po błędzie sieci też idzie jeszcze raz, z tym samym `eventId`.
- „Cofnij”, „Reszta Miss”, próby i pominięcia końcówki, porzucenie, wznowienie i koniec treningu wysyłają ostatni `eventSeq`, który widział ekran.
- Odpowiedź `stale_state` pokazuje bieżący stan z serwera bez błędu, a komenda nie idzie drugi raz. Wyjątkiem są porzucenie, wznowienie i koniec treningu. Idą jeszcze raz z `eventSeq` stanu z odpowiedzi, a druga odmowa pokazuje zwykły błąd tej komendy.

#### Trening „Końcówki”

- Zamiast slotów, sumy tury i klawiatury jest karta celu: wylosowana końcówka, podpowiedź trasy na 3 rzutki i licznik, np. „7 z 12 · 58%”.
- Pod kartą stoją przyciski „Nie udało się”, „Potrójne pudło” i „Udało się” (od `sm` w jednym rzędzie, poniżej „Udało się” na całą szerokość pod dwoma pozostałymi), a pod nimi w jednym rzędzie „Nowa końcówka” i „Cofnij”.
- „Potrójne pudło” to trzy rzutki obok celu. Liczy się dokładnie jak „Nie udało się” i tak samo wygląda na liście prób i w podsumowaniu. Różni się tylko głosem: lektor mówi „Potrójne pudło!”. Oryginalny głos (`og`) czyta to przez Web Speech API.
- Po „Nie udało się” i „Potrójne pudło” końcówka zostaje do ponownej próby. Nowa losuje się po „Udało się” albo po „Nowa końcówka”.
- „Nowa końcówka” nie jest próbą, więc nie zmienia licznika ani listy prób.
- „Cofnij” cofa ostatnią próbę albo ostatnie pominięcie i przywraca poprzednią końcówkę.
- Pasek wyników pokazuje „Próby”, „Udane” i „Skuteczność”, a pod nim jest lista do 5 ostatnich prób.
- Nagłówek nie ma kolejki ani zegara.
- Skróty: Enter albo 1 to „Udało się”, 0 to „Nie udało się”, T to „Potrójne pudło”, N to „Nowa końcówka”, Backspace to „Cofnij”. Działają tylko w trwającej sesji z połączeniem z serwerem, z tymi samymi wyjątkami co na klawiaturze rzutek i bez reakcji na przytrzymany klawisz. Backspace bez prób i pominięć zostaje dla przeglądarki.
- Zakończony trening pokazuje podsumowanie z liczbą prób, udanych, skutecznością i listą wszystkich prób.

#### Trening „Snajper”

- Zamiast paska wyników, slotów, sumy tury i klawiatury ekran ma własny układ, od lg w dwóch kolumnach. Stan liczy serwer, a ekran tylko go pokazuje.
- Lewa kolumna ma tytuł „Snajper”, pod nim przycisk „Zmień kolejność” i trzy części:
  - pasek pól w kolejności gry, z etykietą pola i stanem „zrobione” (z ikoną), „teraz” albo „następne”. Pasek zawija się zamiast przewijać,
  - kolejkę bieżącego pola („Pole D20 · kolejka”) z graczami w kolejności rzucania i stanem każdego: „trafione D20” albo „pominięte” z liczbą rzutek, „rzuca” albo np. „rzuca · 7 rzutek, bez trafienia” oraz „czeka”,
  - „Suma rzutek”: przy każdym graczu pola, które już skończył (np. „D20 2 · T19 ✗ 2”), pole w trakcie u rzucającego z wielokropkiem i suma. Miejsca w trakcie gry nie ma, bo ranking powstaje dopiero na końcu.
- Prawa kolumna zaczyna się kartą bieżącego pola: „Pole N z M”, duża etykieta pola, avatar rzucającego z „X rzuca”, zdanie „Rzuca, aż trafi D20.” z „Następny: Y.” albo „Następne pole: T19.” i licznik „Rzutki w tym polu”.
- Pod kartą rząd rzutek: nagłówek „Rzutki w polu D20 · 2 pudła” zawsze z dokładną liczbą pudeł, kółko z ikoną pudła za każde pudło i obramowane kółko następnej rzutki, wszystkie z numerami. Do 9 kółek stoi w jednym rzędzie. Dłuższa seria ma mniejsze kółka w trójkach liczonych od pierwszej rzutki. Widać do 8 ostatnich trójek w dwóch rzędach, a wcześniejsze pudła zwijają się w „+N”.
- Przyciski: duże „Pudło” i „Trafione D20” z podpisami „klawisz Spacja” i „klawisz Enter”, pod „Pudło” niższe „Potrójne pudło” z podpisem „klawisz T”, a pod nimi „Cofnij” i „Pomiń pole (✗)”.
  - „Potrójne pudło” zapisuje trzy pudła bieżącego gracza jednym wpisem. Rzuca dalej ten sam gracz, a jedno „Cofnij” zdejmuje wszystkie trzy.
  - „Pudło”, „Potrójne pudło”, „Trafione …” i „Pomiń pole (✗)” wymagają połączenia z serwerem i trwającej gry.
  - „Cofnij” cofa ostatni wpis (pudło, trafienie, pominięcie albo zmianę kolejności), także przez granicę gracza i pola. Jest aktywne, gdy gra ma jakikolwiek wpis w logu, jest pudło albo zakończone pole, albo czeka trafienie z kamery. Dzięki temu cofa też zmianę kolejności sprzed pierwszej rzutki. Gdy wszystko jest już cofnięte, zostaje aktywne, a kliknięcie pokazuje „Nie ma czego cofnąć”. W porzuconej grze nie działa.
  - „Pomiń pole (✗)” otwiera okno „Pominąć pole D20?” ze zdaniem o ✗ i liczbie oddanych rzutek oraz przyciskami „Pomiń pole” i „Anuluj”. Okno zamyka się samo, gdy inne urządzenie zmieni rzucającego albo pole.
- „Zmień kolejność” włącza tryb zmiany kolejności, a w nim ten sam przycisk ma podpis „Gotowe” i kończy tryb. Tryb nie kończy się sam, gdy zmieni się to, co da się przesunąć.
  - Przycisk jest nieaktywny bez połączenia i w porzuconej grze. Gdy nic nie da się przesunąć, jest nieaktywny z podpowiedzią „Nie ma czego przesunąć. Gracze i pola, które już się zaczęły, zostają na miejscu.”.
  - W trybie gracze, którzy nie rzucali w bieżącym polu, mają w kolejce strzałki ↑ i ↓ („Przesuń w górę: Anna”), a pola, w które nikt nie rzucał, ← i → („Przesuń D20 w lewo”). Element zamienia się tylko z sąsiadem, który też jeszcze się nie zaczął, więc skrajne strzałki są nieaktywne. Rozegrane pola mają stan „rozegrane”, a zaczęte bieżące pole „zaczęte”, bez strzałek. Gdy czeka trafienie z kamery, strzałek nie ma wcale.
  - Każda strzałka od razu wysyła całą nową kolejność (`POST /matches/:id/sniper/order`). Ekran pokazuje kolejność dopiero z odpowiedzi serwera. Po błędzie widać „Nie udało się zmienić kolejności” i kolejność z serwera. Fokus zostaje na strzałce przesuniętego elementu.
  - W trybie pod przyciskiem stoi „Pudła i Trafione są wyłączone do „Gotowe”.”. „Pudło”, „Potrójne pudło”, „Trafione …”, Spacja, T i Enter nie działają do „Gotowe”, a „Cofnij” i „Pomiń pole (✗)” działają jak zwykle.
- Skróty: Spacja to „Pudło”, T to „Potrójne pudło”, Enter to „Trafione …”. Działają tylko wtedy, gdy te przyciski są aktywne, a nie działają w polach tekstowych, przy otwartym oknie, z wciśniętym Ctrl, Cmd albo Alt ani z fokusem na kontrolce spoza przycisków Snajpera. Przytrzymany klawisz zapisuje jedną rzutkę.
- Trafienie z kamery, które czeka na weryfikację, pokazuje nad przyciskami „Trafienie z kamery czeka na potwierdzenie. Pudło, Trafione albo Cofnij je zastąpi.”.
- Nagłówek nie ma „Porzuć mecz” ani „Zakończ trening”. Niedokończona gra czeka na liście „Gry do dokończenia”.
- Od lg lewa kolumna przewija się sama, a prawa dzieli wysokość okna, więc strona się nie przewija. Poniżej lg (telefon) jest jedna kolumna: najpierw karta pola, rząd rzutek i przyciski, a pod nimi tytuł, pasek pól, kolejka i „Suma rzutek”.

Koniec gry Snajper (i strona tej gry otwarta z historii):

- Nad tytułem stoi „Snajper · koniec gry”. Tytuł to „X wygrywa”, przy remisie na 1. miejscu „X i Y ex aequo”, a przy jednym graczu „X: N rzutek”.
- Zdanie pod tytułem: „N rzutek na M pola.”, przy remisie „Po N rzutek na M pola. Remis: wspólne 1. miejsce.”, a gdy prowadzący pominął pole, „Trafione H z M pól · N rzutek.”.
- Tabela „Wyniki gry” w kolejności rankingu: „Miejsce”, „Gracz”, kolumna na każde pole i „Suma”. W każdym polu ramkę ma każde trafienie z najmniejszą liczbą rzutek. Pominięte pole to „✗ (N)”, a suma gracza z pominięciem „N ✗”. Remisujący mają to samo miejsce i zostają w kolejności rzucania. Pod tabelą jest legenda ramki i ✗. Na wąskim ekranie przewija się w poziomie tylko tabela.
- Trzy kafelki: „Najszybciej trafione pole” (gracz, pole, rzutki), „Najtrudniejsze pole” (pole ze średnią rzutek wszystkich graczy, z pudłami przed pominięciem) i „Razem rzutek” z czasem gry („Czas gry …”), gdy jest znany.
- Pasek na dole ma „Cofnij” z odliczaniem, np. „Cofnij (4:12)”. Cofnięcie otwiera grę z powrotem. Po `editableUntil` przycisk znika, a ekran pokazuje kłódkę i „Mecz zamknięty, nie można go już zmienić”.
- „Na start” wraca na `#/`. Gdy grę otwarto z innego ekranu, ten link ma tekst „Zamknij” i wraca na tamten ekran.
- „Jeszcze raz: te same pola” zakłada nową grę z tymi samymi graczami i polami w tej samej kolejności i ją otwiera. Gdy to się nie uda, ekran pokazuje „Nie udało się utworzyć nowej gry”.

#### Trening „Finisher”

Finisher to ten sam rodzaj gry co Snajper. Oba ekrany składają się z tych samych komponentów `TargetGame*` na modelu z `game/target-game.ts`, a teksty i rozmiar grupy kółek dostają w propsach. Różnice:

- Celem jest zakończenie, czyli liczba 2-170, a próbą podejście do 3 rzutek. Aplikacja zapisuje tylko „Nie udało się” (Spacja) i „Udało się 121” (Enter), bez rzutek i pól. „Potrójne pudło” i skrót T nie istnieją.
- Karta ma pod zdaniem „Próbuje, aż zamknie 121.” rząd z podpowiedzianą trasą („Zamknięcie w 3 rzutkach” i rzutki z `suggestCheckout`). Trasa jest zawsze, bez względu na ustawienie podpowiedzi zamknięć, tak jak w „Końcówkach”.
- Kółko w rzędzie to całe podejście, więc długa seria nie ma trójek. Widać do 24 ostatnich kółek w dwóch rzędach po 12, a wcześniejsze zwijają się w „+N”. Nagłówek „Podejścia do zakończenia 121 · 30 nieudanych” zawsze podaje dokładną liczbę.
- „Suma podejść” ma dwukropek po zakończeniu, np. „121: 3 · 40: ✗ 2 · 87: 1…”.
- Komendy to `POST /matches/:id/finisher/attempts`, `/finisher/skip` i `/finisher/order`.
- Na końcu gry tabela ma kolumnę na każde zakończenie, a kafelki to „Najszybciej zamknięte”, „Najtrudniejsze zakończenie” i „Razem podejść”. „Jeszcze raz: te same zakończenia” zakłada nową grę z tymi samymi graczami i zakończeniami w tej samej kolejności.
- Lektor mówi „Nie tym razem” po nieudanym podejściu, „Zamknięte” z liczbą podejść po udanym, wymagany wynik na początku każdego zakończenia poza pierwszym i „Koniec gry”.

Oba ekrany mieszczą 6 graczy i 6 celów. W „Historii” awatary 5 i 6 graczy zachodzą na siebie mocniej, więc grupa ma tę samą szerokość co przy 4 graczach.

#### Koniec gry

- Po końcu gry podsumowanie pokazuje zamiast kolejki i zegara „Czas gry” jako osobny element z dużą wartością.
- Podsumowanie meczu 1v1 pokazuje przy każdym legu jego czas z ikoną zegara. Trening nie pokazuje czasu lega.
- Podsumowanie pokazuje przy każdym gościu przycisk „Zapisz gracza”.
- Zakończony mecz 1v1 otwiera widok podsumowania z przyciskami „Rewanż” i „Nowy mecz”. Rewanż ma tych samych graczy, punkty i liczbę legów, a kto zaczyna, losuje serwer. W meczu turnieju zamiast „Rewanż” jest link „Wróć do turnieju”, a obok tytułu etykieta meczu z ustawieniami.
- „Zamknij”, „Zapisz i wyjdź” i link przy zakończonym treningu wracają na ostatni ekran aplikacji sprzed gry, np. na historię albo turniej. Bez takiego ekranu prowadzą na `#/`, a link przy treningu ma wtedy tekst „Ekran startowy”.
- Ekran powrotu zapamiętuje `App` w `sessionStorage` pod kluczem `autoscore.matchReturn`, osobno w każdej karcie przeglądarki. Przejście z gry do gry, np. przez „Rewanż”, go nie zmienia.
- Podsumowanie meczu 1v1 (pod kartami legów) i zabawy (pod tabelą) ma wykres „Leg N · zejście z wyniku”. Wykres pokazuje pozostały wynik po każdej rzutce ostatniego lega, jedną linię na gracza w kolorze avatara i z własnym wzorem. Bust jest oznaczony ikoną i tekstem „Bust”.
- Obok wykresu (od `xl`, poniżej pod nim) stoi ta sama tabela „Historia tur” co w trakcie gry (`LegReview`). W meczu 1v1 z więcej niż jednym legiem zakładki legów nad nimi przełączają naraz wykres i tabelę; bez wyboru pokazany jest ostatni leg. Tury legów pochodzą z `GET /matches/:id/legs`, a wykres wybranego lega jest liczony z tych samych tur (`game/leg-progress.ts`). Zabawa ma jeden leg, więc nie ma zakładek.
- Siatka wykresu ma linię co kolejkę (3 lotki) i co 50 punktów (301) albo 100 punktów (501, 701), a obie osie mają liczby. Trening nie ma wykresu.
- W zakończonej grze „Cofnij” odlicza czas do `editableUntil`, np. „Cofnij (4:12)”. Potem przycisk jest nieaktywny, a obok stoi kłódka i tekst „Mecz zamknięty, nie można go już zmienić”. Odliczanie idzie z zegara urządzenia, a o zamknięciu decyduje serwer.
- Porzucona gra jest tylko do odczytu, z przyciskiem „Wznów mecz”. Zakończony trening jest tylko do odczytu, bez wznowienia.

#### Osiągnięcia

Osiągnięcie meczu 1v1 (na przykład rekord tury albo najkrótszy leg) pokazuje na 5 s nakładkę z gwiazdką, imieniem gracza i wartością. Nakładka pojawia się także w widoku podsumowania zakończonego meczu i przy wyłączonym głosie.

### `#/stats`: ranking

- Ranking graczy po średniej z ukończonych legów.
- Czternaście kafelków z pierwszą piątką: „Win rate”, rekordowy leg, najwyższe zamknięcie, najkrótszy leg, najdłuższy wygrany leg, najwyższa tura z meczów 1v1, „Skuteczność na double” (od 10 rzutek na double) oraz trafienia T20, T19, T18, T5, T1, Bull (50) i Outer Bull (25).
- Pod kafelkami „Zamknięcia na double” na całą szerokość: wszystkie double, którymi zapisani gracze zamykali legi w wybranym filtrze i okresie (`GET /stats/finishing-doubles`), od najczęstszego, np. „D20 4 razy”, „Bull 1 raz”, z liczbą zamknięć w rogu. Pasek za wierszem pokazuje liczbę względem pierwszego, a najczęstszy double ma złotą etykietę.
- Filtr typu gier: „Wszystkie”, „Mecze 1v1”, „Turniej”, „Zabawa” i „Trening”. „Turniej” to tylko mecze 1v1 rozegrane w turniejach (`type=tournament`), a „Mecze 1v1” nadal je obejmuje.
- Filtr „Okres”: „Dzisiaj”, „7 dni”, „30 dni” albo „Cały czas”, domyślnie „Cały czas”. „Dzisiaj” to gry od północy czasu polskiego. Pozostałe okresy liczą się wstecz od zegara serwera, więc „7 dni” to ostatnie 7 dób, nie dni kalendarzowe.
- Podtytuł rankingu nazywa okres, np. „Ranking graczy z ostatnich 30 dni”.
- Wybór okresu jest wspólny dla rankingu i karty gracza. Zostaje na urządzeniu w `localStorage` pod kluczem `autoscore.statsPeriod`.
- „Win rate” liczy graczy z co najmniej 3 ukończonymi grami, a przy filtrze „Trening” pokazuje „Tylko mecze i zabawa”.
- Od xl kolumna kafelków przewija się osobno i można do niej przejść klawiszem Tab.

Przycisk „Overall” za „Trening” pokazuje wszystkie gry z wybranego okresu liczone do statystyk razem:

- łączną liczbę lotek,
- średnią ze średnich graczy (każdy gracz z ukończonym legiem waży tyle samo),
- liczbę gier i legów,
- graczy powyżej i poniżej tej średniej, z różnicą i liczbą lotek. Gracze bez ukończonego lega są na końcu.

### `#/stats/:playerId`: karta gracza

- Profil z avatarem i przyciskiem „Edytuj profil”: imię, avatar z tej samej siatki emoji i kolor. Niezmieniony avatar nie jest wysyłany, więc starszy avatar z tekstem zostaje.
- „Archiwizuj” (z potwierdzeniem) albo „Przywróć”. Na liście graczy są też zarchiwizowani, z napisem „Zarchiwizowany”.
- Pod profilem statystyki z tym samym filtrem typu gier co w rankingu, z „Turniej”, ale bez „Overall”. Obejmują też „Win rate” („—” bez ukończonych gier) i „Trafienia T20”.
- Pod statystykami cztery wykresy z ostatnich 7 dni dla tego samego filtra typu gier: „Forma”, „Średnia dnia”, „T20 / T19 / T18” i „% doubli”. Stoją w siatce 2×2, gdy kolumna mieści dwa panele po 340 px, a w węższej jeden pod drugim.
- „Forma”: średnia z ukończonych legów w każdej grze, z liniami siatki na okrągłych średnich. Pod pierwszą grą każdego dnia stoi data, a przy dzisiejszych grach „dziś”. Cienkie pionowe linie oddzielają dni. Wartości są przy najwyższej, najniższej i ostatniej grze. Odczyt nad wykresem („data · średnia”) zaczyna się od ostatniej gry i idzie za myszą, dotknięciem i strzałkami po przejściu na wykres klawiszem Tab. Dni liczą się w strefie statystyk, tak jak na serwerze.
- Trzy wykresy dzienne biorą dane z jednego zapytania `GET /players/:id/daily` i mają jedno miejsce na każdy z 7 dni, także na dzień bez gier. Dzień bez wartości nie ma punktu, a odczyt mówi dlaczego, np. „śr 16.12 · brak gier”. Odczyt działa tak jak w „Formie” i zaczyna się od ostatniego dnia z wartością.
  - „Średnia dnia”: średnia na 3 rzutki z ukończonych legów całego dnia, z wartością przy każdym punkcie.
  - „T20 / T19 / T18”: liczba trafień w trzech liniach z legendą, bez wartości przy punktach. Dzień z grami bez trafienia ma punkt na zerze.
  - „% doubli”: trafione do prób na double w pełnych procentach przy każdym punkcie, a w odczycie także liczby, np. „pt 18.12 · 33% · 4/12”.
- „Zamknięcia na double” pod wykresami: to samo co w rankingu, ale tylko zamknięcia tego gracza, z tym samym filtrem typu gier i okresem.
- Bilans 1v1 z wybranym rywalem z ukończonych meczów 1v1.
- Historia gier gracza.
- Ten sam filtr „Okres” co w rankingu zawęża statystyki, zamknięcia na double i bilans 1v1. Nie działa na cztery wykresy, które mają zawsze ostatnie 7 dni. Zmiana okresu zostawia wybranego rywala, a historia gier gracza zostaje pełna.

### `#/settings`: ustawienia

- Ustawienia tego urządzenia: układ klawiatury („Koło” albo „Siatka”), przełączniki „Głos”, „Efekty dźwiękowe” i „Komentarze do zera” oraz w sekcji „Gra” przełącznik „Podpowiedzi zamknięcia” (domyślnie włączony, `localStorage` pod kluczem `autoscore.checkoutHints`). Wyłączony chowa kartę zamknięcia na ekranie gry i wyłącza skrót Enter, a klawiatura bierze wolne miejsce. Widok TV i trening końcówek pokazują trasę bez zmian.
- „Komentarze do zera” są domyślnie wyłączone. Przy wyłączonym głosie przełącznik jest nieaktywny i pokazuje zapisany wybór.
- Wybór zostaje na urządzeniu w `localStorage` pod kluczami `autoscore.keypadLayout`, `autoscore.voice`, `autoscore.effects` i `autoscore.zeroComments`.
- Sekcja „Kamera” (prawa kolumna, pod „Gra”) nie jest ustawieniem urządzenia, tylko listą kamer (telefonów i kamer komputera) sparowanych z serwerem (`GET /cameras`). Wiersz ma nazwę kamery („Kamera”, gdy jej nie podała), datę sparowania, ostatni kontakt, przełącznik „Rzuty z kamery” („Włączone” albo „Wyłączone”, `aria-pressed`) i przycisk „Odłącz”. Przełącznik wysyła `PATCH /cameras/:id`, a błąd zostawia poprzednią wartość i pokazuje komunikat. Pusta lista to „Brak sparowanych kamer”.
- „Dodaj kamerę” otwiera okno z kodem QR linku `#/camera?code=…` (`POST /cameras/pairing`) i odliczaniem „Kod ważny jeszcze m:ss”. Po 5 minutach kod wygasa i okno pokazuje „Kod wygasł” z przyciskiem „Nowy kod”. Póki kod jest ważny, okno co 2 s pobiera listę telefonów i po pojawieniu się nowego pokazuje „Telefon sparowany”. Zamknięcie okna nie odwołuje kodu, kod po prostu wygasa.
- Na adresie `localhost` okno pokazuje tylko ostrzeżenie, bo telefon go nie otworzy. Na adresie `http://` w sieci pokazuje kod QR z ostrzeżeniem, że kamera w telefonie działa tylko przez HTTPS.
- „Odłącz” pyta „Odłączyć kamerę?” i wysyła `DELETE /cameras/:id`. Token odłączonego telefonu przestaje działać, więc trzeba go sparować od nowa. `404` też tylko odświeża listę.
- Link „Kalibracja zdjęcia z pliku” pod „Dodaj kamerę” prowadzi do `#/calibration`.
- Każdy wiersz telefonu pobiera licznik zdjęć (`GET /cameras/:id/photos`) i pokazuje „Zdjęcia: N · z rzutką: M”, gdzie M to liczba zdjęć lotek z etykietą rzutki. Błąd licznika pokazuje „Nie udało się pobrać liczby zdjęć.” z ikoną, a „Pobierz zdjęcia (ZIP)” i „Odłącz” działają dalej.
- „Pobierz zdjęcia (ZIP)” pobiera `GET /cameras/:id/photos/export` z limitem czasu 5 minut i zapisuje plik `autoscore-photos-<id>.zip`. Przycisk jest nieaktywny w czasie wczytywania licznika, przy zerze oznaczonych zdjęć i w trakcie pobierania („Pobieram zdjęcia…”). Błąd pobrania to komunikat „Nie udało się pobrać zdjęć. Spróbuj ponownie.” z ikoną.

### `#/history`: historia

Historia wszystkich gier, od ostatnio aktywnej, z filtrem typu (trening obejmuje też Free run). Każdy wiersz ma datę, typ, graczy z wynikiem, status z ikoną i tekstem oraz link „Szczegóły” do `#/matches/:id`. Mecz turniejowy ma pod typem link do `#/tournaments/:id` z nazwą turnieju i etykietą meczu, np. „Liga jesień · Półfinał 2”. Ten sam link jest w historii gier na karcie gracza.

Wybrany filtr zostaje po wyjściu z ekranu i powrocie w tej samej karcie przeglądarki. Jest w `sessionStorage` pod kluczem `autoscore.historyFilter`, a „Wszystkie” usuwa wpis.

### `#/tournaments`: turnieje

Wpis „Turniej” w nawigacji. Gdy trwa turniej, adres zmienia się na `#/tournaments/:id` przez `location.replace`, więc „Wstecz” nie wraca na listę. Bez trwającego turnieju lista zakończonych, od najnowszego: nazwa, format, data i zwycięzca, każdy z linkiem do turnieju. Link „Nowy turniej” jest zawsze.

Obok każdego zakończonego turnieju (poza linkiem) jest przycisk „Archiwizuj” z ikoną. Otwiera okno „Zarchiwizować turniej?” z informacją, że turniej zniknie z listy, a publiczny link przestanie działać, i że archiwizacji nie da się cofnąć. „Archiwizuj” w oknie wysyła `POST /tournaments/:id/archive` bez `eventSeq`, bo lista go nie zna. Po sukcesie wiersz znika bez ponownego pobierania listy, a po ostatnim pojawia się „Brak zakończonych turniejów.”. Błąd zostaje w oknie, a wiersz na liście.

### `#/tournaments/new`: nowy turniej

Ekran startowy z wybranym typem „Turniej”. W nawigacji zaznaczona jest „Nowa gra”.

### `#/tournaments/:id`: turniej

Ekran turnieju. Stan bierze z `GET /tournaments/:id`, a potem śledzi `tournament_updated` z WebSocketa `/tournaments/:id/live`, z tym samym logowaniem i ponownym łączeniem co ekran gry. Starszy `eventSeq` niczego nie zmienia, a równy wygrywa, bo zmiana legów w meczu turnieju przychodzi z tym samym `eventSeq`. Nieznany turniej pokazuje „Nie znaleziono turnieju.” z linkiem do `#/tournaments`.

- Nagłówek: „Turniej · format · punkty”, nazwa, stan fazy (np. „Faza grupowa · 9 z 15 meczów”, „Liga”, „Play-off” albo „Turniej zakończony”) i zakładki. Liga ma „Tabela”, grupa + play-off „Grupa” i „Play-off”, puchar „Drabinka”, a każdy format na końcu „Statystyki”. Domyślna zakładka (nigdy „Statystyki”) wynika z pierwszego widoku, a aktualizacje jej nie zmieniają. Strzałki w lewo i w prawo przechodzą między zakładkami.
- „Losuj ponownie” jest tylko przed startem pierwszego meczu (`POST /tournaments/:id/draw`).
- „Udostępnij” stoi w nagłówku obok zakładek w trwającym i zakończonym turnieju, a w zarchiwizowanym go nie ma. Otwiera okno „Udostępnij turniej” z przełącznikiem „Publiczny link z kodem QR”, który wysyła `POST /tournaments/:id/sharing` z bieżącym `eventSeq`. W trakcie zapisu przełącznik, Escape i „Zamknij” nic nie robią. Po sukcesie okno zostaje otwarte, a przełącznik idzie za widokiem turnieju, więc zmiana z innego urządzenia też go przestawia. Błąd pokazuje polski tekst w oknie, a turniej pobiera się jeszcze raz.
- W oknie „Udostępnij turniej” przy włączonym udostępnianiu jest pole „Adres publicznego linku” (adres strony ze ścieżką i `#/t/:id`), przycisk „Kopiuj link” i kod QR liczony w przeglądarce (`uqr`), więc adres nie trafia do żadnej usługi. Kopiowanie idzie przez schowek i kończy się „Skopiowano link.”. Bez schowka (np. `http://` po adresie IP nie jest bezpiecznym kontekstem) albo gdy schowek odmówi, okno zaznacza adres w polu i prosi o ręczne skopiowanie. Przy wyłączonym udostępnianiu zamiast linku i kodu jest „Udostępnianie jest wyłączone. Link i kod QR pojawią się po włączeniu.”. Pod adresem `localhost` albo `127.0.0.1` okno nie pokazuje linku, przycisku „Kopiuj link” ani kodu QR, bo taki link działa tylko na tym urządzeniu. Zamiast nich jest ikona ostrzeżenia i informacja, że udostępnianie wymaga otwarcia aplikacji po adresie w sieci (adres IP komputera albo adres publiczny). Przełącznik zostaje.
- „Widok TV” stoi w nagłówku obok „Udostępnij” w każdym turnieju, także w zarchiwizowanym, i otwiera `#/tournaments/:id/tv`.
- „Tabela” i „Grupa”: od sm tabela krzyżowa z wynikiem w legach od strony gracza z wiersza, numerem meczu w kółku dla meczu do rozegrania i kolumnami M, W, P, +/- i PKT. Zakończony mecz ma pod wynikiem średnią gracza z wiersza z tego meczu (dla czytników ekranu „średnia 40,33”), a walkower i poprawiony wynik mają w tym miejscu swoje oznaczenie. Legenda mówi „W komórce: wynik w legach i średnia gracza z tego meczu.”. Pod imieniem gracza w obu tabelach jest jego średnia z grupy („śr. 47,62”), gdy gracz ma rzutki. Mecz trwający, a bez niego następny, ma ramkę w kolorze akcentu i napis „trwa” albo „teraz”. Tabela przewija się w poziomie we własnej ramce. Poniżej sm krótka tabela: miejsce, gracz, W–P, +/- i PKT. W grupie + play-off miejsca dające awans mają strzałkę i tekst „awans do play-off” dla czytników ekranu.
- „Play-off” i „Drabinka”: drabinka z rundami w kolumnach od lewej do finału, z nazwą rundy i długością meczu („Półfinały · do 3”). W kolumnie mecze stoją w kolejności z drabinki, nie w kolejności gry. Pole meczu ma dwa wiersze: rozstawienie, avatar i imię albo źródło pustego miejsca („Zwycięzca półfinału 2”, „Przegrany półfinału 2”, „3. miejsce w grupie”, „Wolny los”), a po prawej legi. W zakończonym meczu (także o 3. miejsce i w pocieszeniu) zaraz za imieniem stoi średnia gracza z tego meczu, trwający mecz jej nie pokazuje. Zwycięzca ma pogrubione imię, jaśniejszy wiersz, pasek akcentu przy legach i tekst „zwycięzca” dla czytników ekranu. Trwający mecz ma ramkę w kolorze akcentu i legi z `GET /matches/:id`. Pod polem linia stanu, np. „Mecz #16 · zakończony”, „Mecz #17 · na żywo, leg 3”, „Mecz #20 · po półfinałach” albo „Awans bez meczu” przy wolnym losie. Drabinka przewija się w poziomie we własnej ramce, a strona nie. Pod kreską mecz o 3. miejsce i pocieszenie, gdy turniej je ma. Pocieszenie z jednym meczem ma tytuł z miejscami („Pocieszenie · 5. z 6. · do 2”), a dłuższe ma własną drabinkę.
- Prawa kolumna od lg, a poniżej lg nad tabelą albo drabinką: karta każdego trwającego meczu i karta „Następny mecz” z graczami, miejscem w tabeli, długością meczu i przyciskiem „Zagraj mecz”. Karta trwającego meczu ma nazwę meczu („Trwa: półfinał 2”), wynik w legach i numer lega z `GET /matches/:id` (bez nich „vs”) oraz link „Wróć do meczu”. Legi pobierają się przy każdym `tournament_updated`. Pod tabelą albo drabinką (od lg pod kartami) na zakładkach „Play-off” i „Drabinka” jest „Klasyfikacja końcowa”: znane miejsca z imieniem i meczem, w którym gracz skończył turniej (np. „pocieszenie 2–0”), a w trakcie turnieju też miejsca do rozstrzygnięcia („rozstrzygnie finał”). Pod nią „Kolejka” z pozostałymi gotowymi meczami, każdy z przyciskiem „Zagraj”, a pod kolejką „Rozegrane mecze”.
- „Statystyki”: zakładka na całą szerokość, bez kart meczów, kolejki i przycisków incydentów. Pobiera `GET /tournaments/:id/stats` dopiero po otwarciu i jeszcze raz przy każdym `tournament_updated`, a liczy się tylko ostatnia odpowiedź. Przed pierwszą odpowiedzią „Ładowanie…”, przy błędzie „Nie udało się pobrać statystyk turnieju” nad ostatnimi pobranymi statystykami. Od lg po lewej „Podium” (tylko w zakończonym turnieju, z numerem miejsca, imieniem i meczem, a bez meczu o 3. miejsce z dwoma 3. miejscami) i „Rekordy turnieju”: najwyższa średnia w meczu, najwyższe zamknięcie, najkrótszy leg i najwyższa tura, każdy z graczem, meczem i rywalem albo numerem lega oraz linkiem do strony meczu `#/tournaments/:id/matches/:matchId`. Brak rekordu to „—” bez linku. Po prawej „Gracze w turnieju”: miejsce, mecze, legi, +/-, średnia, First 9, 100+, 140+, 180, najwyższe zamknięcie i najlepszy leg. Nagłówki kolumn (poza graczem) sortują tabelę, drugie kliknięcie odwraca kierunek, a `aria-sort` ma tylko posortowana kolumna. Na start sortowanie po średniej malejąco. Brak wartości jest zawsze na końcu. Najlepsza wartość w kolumnie ma gwiazdkę, złoty kolor i tekst „najlepszy wynik” dla czytników ekranu, przy remisie u każdego gracza, a kolumna samych zer nie ma wyróżnienia. Tabela przewija się w poziomie we własnej ramce. Poniżej lg podium, rekordy i tabela stoją jedno pod drugim.
- Strona meczu `#/tournaments/:id/matches/:matchId` otwiera się z komórki zakończonego meczu w tabeli krzyżowej, z pola zakończonego albo trwającego meczu w drabince, z rekordów na zakładce „Statystyki” i z listy „Rozegrane mecze”. Komórka i pole mają dla czytników ekranu tekst „Szczegóły meczu #N”. Walkower i mecz do rozegrania nie mają linku. „Wróć do meczu” na karcie trwającego meczu prowadzi do ekranu gry `#/matches/:id`.
- „Rozegrane mecze”: zakończone mecze od ostatnio rozegranego, każdy z numerem, graczami, wynikiem turnieju w legach („3 : 1”, z „popr.” przy poprawionym wyniku) i linkiem „Szczegóły” (dla czytników ekranu „Szczegóły meczu #N”). Bez zakończonych meczów lista się nie pokazuje. Na telefonie krótka tabela nie ma komórek z wynikami, więc to jest tam droga do strony meczu.
- „Zagraj mecz” i „Zagraj” wysyłają `POST /tournaments/:id/fixtures/:fixtureId/start` z bieżącym `eventSeq` i otwierają `#/matches/:id`. W trakcie komendy przyciski są nieaktywne. Błąd pokazuje polski tekst przy przycisku i pobiera turniej jeszcze raz.
- Na końcu prawej kolumny, pod kolejką (poniżej lg pod tabelą albo drabinką), są dwa przyciski obok siebie: „Popraw wynik” i „Wycofaj gracza”. Nagłówek nie ma tych akcji. „Popraw wynik” jest widoczny w niezarchiwizowanym turnieju z co najmniej jednym zakończonym meczem, także w zakończonym turnieju. „Wycofaj gracza” jest widoczny tylko w trwającym, niezarchiwizowanym turnieju, gdy jest kogo wycofać. Bez obu przycisków wiersz się nie pokazuje. W trakcie komendy ekranu przyciski są nieaktywne.
- Okno „Popraw wynik”: lista „Mecz” z zakończonymi meczami (walkowerów nie ma), domyślnie ostatnio rozegrany, i „Nowy wynik w legach” z −/+ dla każdego gracza w zakresie od 0 do liczby legów meczu. Pod nimi zasada meczu, co się przeliczy (tabela ligi, tabela grupy i obsada play-off albo drabinka i klasyfikacja końcowa), nowy zwycięzca, gdy się zmienia, i informacja, że rzutki i statystyki rzutów zostają. Przycisk „Popraw wynik” jest nieaktywny przy błędnym albo niezmienionym wyniku. Wysyła `POST /tournaments/:id/fixtures/:fixtureId/result` z legami w kolejności slotów i bieżącym `eventSeq`.
- Okno „Wycofać gracza?”: karty graczy do wyboru, bez wycofanych i przegranych walkowerem, a w pucharze też bez odpadłych. Nic nie jest wybrane na start. Po wyborze okno mówi, ile meczów gracz przegra walkowerem, albo że nie ma już meczów do rozegrania, a przy trwającym meczu, że zostanie porzucony. Wysyła `POST /tournaments/:id/withdrawals` z bieżącym `eventSeq`.
- Po sukcesie okno się zamyka, a ekran pokazuje zwrócony widok. Błąd zostaje w oknie jako polski tekst, a turniej pobiera się jeszcze raz. Aktualizacja na żywo przy otwartym oknie zachowuje wybór, gdy wciąż jest dostępny, więc ponowna próba po `stale_state` idzie z nowym `eventSeq`.
- Oznaczenia: w tabeli krzyżowej komórka walkowera ma pod wynikiem „wo”, a poprawionego wyniku „popr.”, z pełnym tekstem („walkower”, „wynik poprawiony”) dla czytników ekranu. Legenda tłumaczy skrót tylko wtedy, gdy występuje w grupie. Wycofany gracz ma „wycofany” przy imieniu w obu tabelach. W drabince poprawiony mecz ma linię stanu „Mecz #N · zakończony, wynik poprawiony”, a walkower „Mecz #N · walkower”. Puchar nie ma tabeli, więc wycofanego gracza widać tam tylko po walkowerach.

### `#/tournaments/:id/matches/:matchId`: mecz turnieju

Strona jednego meczu turnieju, tylko do odczytu: bez Cofnij, bez komend i bez linku do ekranu gry. Jedyne przyciski to zakładki legów.

- Dane: widok turnieju z `GET /tournaments/:id` i `tournament_updated` (poprawki wyniku), stan meczu z WebSocketa `/matches/:id/live`, statystyki z `GET /matches/:id/summary` i przebieg legów z `GET /matches/:id/legs`. Podsumowanie i legi pobierają się przy każdym nowym `eventSeq` meczu, a zostaje odpowiedź z najwyższym `eventSeq`, więc trwający mecz aktualizuje się na żywo.
- Stany: „Ładowanie…” do pierwszego widoku turnieju i stanu meczu. Nieznany turniej, nieznany mecz albo mecz innego turnieju to „Nie znaleziono meczu w tym turnieju.” z linkiem „Wróć do turnieju”. Błąd turnieju to tylko „Nie udało się pobrać turnieju”, bo wynik w nagłówku zależy od widoku. W kartach „Ładowanie…” do pierwszej odpowiedzi, a błąd („Nie udało się pobrać podsumowania”, „Nie udało się pobrać przebiegu legów”) stoi nad ostatnimi danymi. Zamknięty kanał trwającego meczu pokazuje „Brak połączenia z serwerem. Łączę ponownie…”.
- Na górze link „‹ nazwa turnieju” do `#/tournaments/:id`, dla czytników ekranu z „Wróć do turnieju”.
- Nagłówek: etykieta meczu (np. „Finał · Mecz #20”, a w grupie i lidze sama etykieta, np. „Grupa, mecz 7”), długość meczu („do 4 wygranych legów · 501”), gracze z wynikiem w legach („4 : 2”) i data „16.11.2026 · 21:14 · 38 min” ze startu meczu i czasu gry bez przerw. Zwycięzca ma złoty pierścień przy avatarze, puchar i tekst „zwycięzca” dla czytników ekranu. Trwający mecz nie ma zwycięzcy, ma znacznik „na żywo, leg N” i nie ma czasu gry. Porzucony mecz bez walkowera ma „Porzucony”.
- Poprawiony wynik: nagłówek pokazuje wynik turnieju w kolejności graczy meczu, z „popr.” („wynik poprawiony” dla czytników ekranu) i dopiskiem „rozegrano X:Y” z legów z logu meczu. Walkower, który zachował id porzuconego meczu, pokazuje wynik walkowera z „wo” i „rozegrano X:Y”. Statystyki i przebieg legów zawsze pokazują mecz tak, jak go rozegrano.
- „Statystyki meczu”: tabela gracz A, statystyka, gracz B. Wiersze: wygrane legi, średnia, First 9, 100+, 140+, 180, najwyższe zamknięcie, najlepszy leg (mniej rzutek jest lepiej) i % doubli. Lepsza wartość jest większa i grubsza, z tekstem „lepszy wynik” dla czytników ekranu. Remis, także 0 i 0, nie ma wyróżnienia.
- „Przebieg lega”: zakładki „Leg N” ze zwycięzcą lega albo „trwa”. Strzałki w lewo i w prawo przechodzą między zakładkami. Na start wybrany jest ostatni leg i wybór idzie za nowym legiem na żywo, aż gracz sam wybierze zakładkę. Pod zakładkami zdanie, np. „Leg 4: zaczyna Anna, zamyka D20 w 26. rzutce (średnia lega 57,81).”, albo „Leg N: zaczyna X, leg trwa.”.
- Tabela tur: kolumny Zdobył, Zostało, Rzutki, Zdobył, Zostało i drugi wiersz nagłówka z imionami. Wiersz łączy kolejne zamknięte tury obu graczy. Rzutki to większa z sum rzuconych rzutek obu graczy do tego wiersza, a w wierszu zamknięcia rzutki zwycięzcy. Bust ma „Bust” i wynik sprzed tury, a liczy tyle rzutek, ile rzucono. Zamknięcie ma „40 · D20” w złotym kolorze z tekstem „zamknięcie” dla czytników ekranu. Tura 100+ jest grubsza. Leg bez zamkniętych tur ma „Brak zamkniętych tur.”. Otwartej tury tabela nie pokazuje. Tabela przewija się w poziomie we własnej ramce.
- Układ: poniżej lg jedna kolumna (nagłówek, statystyki, legi). Od lg nagłówek na całą szerokość, pod nim statystyki (do 560 px) i przebieg lega obok. Imiona się skracają, a strona nie przewija się w poziomie.

### `#/tournaments/:id/tv`: widok TV

Ekran tylko do odczytu na duży ekran przy tarczy. Wymaga logowania jak ekran turnieju. Nie ma nawigacji aplikacji, klawiatury, głosu, efektów, komunikatów ani żadnego przycisku. Wyjścia są dwa, oba w nagłówku: znak aplikacji i link „Wróć do turnieju”.

- Dane: widok turnieju z `GET /tournaments/:id` i `tournament_updated` z `/tournaments/:id/live`, stan trwającego meczu z WebSocketa `/matches/:id/live` i średnie z `GET /matches/:id/summary`, pobierane przy każdym nowym `eventSeq` meczu. Legi trwających meczów w liście play-off i w drabince idą z `GET /matches/:id`.
- Trwający mecz to `liveFixtureId` z widoku turnieju. Gdy `tournament_updated` przyniesie inny mecz, ekran sam zamyka kanał poprzedniego meczu i otwiera kanał nowego. Gdy trwającego meczu nie ma, ekran sam przechodzi do układu bez meczu. Porzucony mecz bez walkowera zostaje na ekranie z „Porzucony” zamiast „na żywo” i bez rzucającego.
- Nagłówek: znak aplikacji z linkiem do strony głównej `#/`, nazwa turnieju, przy meczu jego etykieta z długością („Półfinał 2 · do 3 wygranych legów”), a bez meczu stan fazy („Liga · 1 z 3 meczów”, „Turniej zakończony”). Przy trwającym meczu znacznik „na żywo” z kropką, przy porzuconym ikona pauzy i „Porzucony”. Zamknięty kanał turnieju albo meczu pokazuje pod nagłówkiem „Brak połączenia z serwerem. Łączę ponownie…”.
- Układ z meczem: od lg po lewej „Trwający mecz”, a po prawej kolumna szeroka na 400 px przy oknie 1280 px i 470 px od 1600 px. Dwie karty graczy w kolejności slotów, które się nie zamieniają: avatar, imię, „Rzuca” u rzucającego, linia „średnia meczu 41,72 · ostatnia tura 85” („bust” po turze z bustem, „—” bez danych), „Legi” i pozostały wynik jako największy tekst ekranu. Karta rzucającego ma ramkę w kolorze akcentu i jaśniejszy wynik. Pod kartami „Ta tura” z trzema miejscami na rzutki i sumą oraz karta „Zamknięcie” z trasą („T19 · D12”) albo „—”. Rozmiary rosną z oknem, więc panel mieści się bez przewijania od 1280×720 do 1920×1080.
- Prawa kolumna: w lidze i w fazie grupowej krótka tabela, a w play-off lista „Play-off” albo „Drabinka” z najwyżej 6 meczami wokół trwającego (bez niego wokół następnego), od dwóch meczów przed nim, chyba że lista dochodzi do końca. Wiersz ma etykietę, parę i legi, z „wo” przy walkowerze i „popr.” przy poprawionym wyniku. Trwający mecz ma ramkę w kolorze akcentu, ikonę i „na żywo”. Pod listą „Następny mecz”: etykieta i para („Finał: Anna – Zwycięzca tego meczu”) z długością. Gdy żaden mecz nie jest gotowy, karta pokazuje pierwszy czekający mecz w kolejności gry. Zakończony turniej ma puchar i „Turniej zakończony”.
- Układ bez meczu: „Następny mecz” na górze, a pod nim pełna tabela (liga i faza grupowa) albo drabinka, przewijana we własnej ramce.
- Karta „Śledź turniej na telefonie” z kodem QR publicznego linku `#/t/:id` pokazuje się tylko przy włączonym udostępnianiu, w niezarchiwizowanym turnieju i pod adresem innym niż `localhost` albo `127.0.0.1`. W innym przypadku nie ma ani karty, ani komunikatu.
- Poniżej lg jedna kolumna, która przewija się w pionie, a w poziomie nie.

### `#/t/:id`: publiczny podgląd turnieju

Podgląd turnieju dla każdego z linkiem, tylko do odczytu. Nie wymaga logowania, nie ma nawigacji aplikacji ani żadnej komendy, nie wysyła tokenu i nie otwiera WebSocketa. Na górze jest znak aplikacji z oznaczeniem „podgląd publiczny”.

- Dane: `GET /public/tournaments/:id` od razu, a potem 10 s po każdej odpowiedzi, więc zapytania nie nachodzą na siebie. Zakładka „Statystyki” pobiera `GET /public/tournaments/:id/stats` po otwarciu i przy każdym odpytanym widoku.
- Nagłówek: nazwa, linia „Zakończony · Grupa + play-off · 6 graczy · 501” (w trwającym turnieju „W toku”) i zakładki. Pierwsza jest „Wyniki”, potem zakładki formatu jak na ekranie turnieju („Tabela”, „Grupa” i „Play-off” albo „Drabinka”), a na końcu „Statystyki”. Na start wybrane są „Wyniki”.
- „Wyniki”: w zakończonym turnieju „Podium” z miejscami 1-3, numerem miejsca jako tekstem (dzielone miejsce ma dwa wiersze), avatarem, imieniem i średnią z tabeli grupy („śr. 47,62”), gdy gracz ją ma. Dalej „Mecze · dotknij, by zobaczyć mecz”: zakończone i trwające mecze od ostatniego, bez walkowerów. Każdy wiersz to link do `#/t/:id/matches/:matchId` z etykietą meczu, imionami i wynikiem turnieju w legach w kolejności slotów, z „popr.” przy poprawionym wyniku. Zwycięzca jest pogrubiony, z tekstem „zwycięzca” dla czytników ekranu. Trwający mecz ma „na żywo” zamiast legów. Bez takich meczów lista mówi „Żaden mecz jeszcze się nie zaczął.”. W lidze i grupie + play-off pod spodem jest krótka tabela.
- „Tabela”, „Grupa”, „Play-off”, „Drabinka” i „Statystyki” używają tych samych komponentów co ekran turnieju. Każdy link do meczu (komórka tabeli krzyżowej, pole drabinki, rekord) prowadzi do `#/t/:id/matches/:matchId`. Drabinka nie pokazuje legów trwającego meczu, bo wynik na żywo jest na publicznej stronie meczu.
- Stany: „Ładowanie…” do pierwszej odpowiedzi. `404` (nieznany, nieudostępniony albo zarchiwizowany turniej) pokazuje tylko „Ten turniej nie istnieje albo nie jest udostępniony.” i kończy odpytywanie. Inny błąd przed pierwszymi danymi to „Nie udało się pobrać turnieju”, a odpytywanie trwa dalej. Nieudane odświeżenie (np. `429` albo brak sieci) zostawia ostatnie dane z komunikatem „Nie udało się odświeżyć wyników. Spróbuję ponownie za chwilę.” nad nimi.
- Układ: na telefonie jedna kolumna bez przewijania strony w poziomie. Tabela krzyżowa i drabinka przewijają się we własnej ramce.

### `#/t/:id/matches/:matchId`: publiczny mecz

Publiczna wersja strony meczu turnieju. Tak jak podgląd turnieju nie wymaga logowania, nie ma nawigacji aplikacji, komend ani WebSocketa.

- Dane: `GET /public/tournaments/:id/matches/:matchId` (mecz, podsumowanie i legi) i `GET /public/tournaments/:id` (wynik turnieju i nazwa), każde co 10 s jak na podglądzie turnieju.
- Na górze link „‹ nazwa turnieju” do `#/t/:id`, dla czytników ekranu z „Wróć do turnieju”.
- Nagłówek, „Statystyki meczu” i „Przebieg lega” wyglądają jak na stronie meczu turnieju. Numer trwającego lega to liczba legów w odpowiedzi. Poprawiony wynik pokazuje wynik turnieju z „popr.” i „rozegrano X:Y”, a walkower, który zachował id meczu, „wo”. Statystyki i przebieg legów zawsze pokazują mecz tak, jak go rozegrano.
- Stany: „Ładowanie…” do obu pierwszych odpowiedzi. `404` turnieju to „Ten turniej nie istnieje albo nie jest udostępniony.”, a `404` meczu to „Nie znaleziono meczu w tym turnieju.” z linkiem „Wróć do turnieju” do `#/t/:id`. Inny błąd przed pierwszymi danymi to „Nie udało się pobrać turnieju” albo „Nie udało się pobrać meczu”. Nieudane odświeżenie zostawia ostatnie dane z tym samym komunikatem co podgląd turnieju.

### `#/spectator`: tryb kibica, lista gier

Otwarta lista gier, które teraz trwają. Jak publiczny podgląd turnieju nie wymaga logowania, nie ma nawigacji aplikacji, komend ani WebSocketa i nie wysyła tokenu. Krótki adres `/spectator` na serwerze przekierowuje tutaj.

- Dane: `GET /public/live` od razu, a potem 5 s po każdej odpowiedzi (`SPECTATOR_LIST_POLL_MS`).
- Pasek: znak aplikacji i „Kibic” po prawej, bez pigułki „podgląd publiczny”. Pod nim duży tytuł „Na żywo” i „N gry w trakcie · odświeża się samo” z zieloną kropką.
- Każda gra to karta-link do `#/spectator/:matchId`. Górna linia etykiet: typ gry albo etykieta meczu turnieju, punkty startowe i „bo3” w meczu 1v1 albo „3 graczy” w zabawie, a w meczu 1v1 po prawej „Leg N”. Gracze w wierszach z avatarem, imieniem i dużym pozostałym wynikiem. Wiersz rzucającego ma obwódkę akcentu i pod imieniem strzałkę z „rzuca teraz · legi N”, inni „legi N” (1v1). Gracz zabawy po zamknięciu ma zamiast wyniku złotą pigułkę z pucharem „N. miejsce”. Na dole „Od 18:06 · ostatni rzut przed chwilą” albo „… N min temu”, przed pierwszą rzutką „Czeka na pierwszą rzutkę”.
- Bez gier: karta z ikoną tarczy, „Teraz nikt nie gra” i „Gdy ktoś zacznie mecz albo zabawę, pojawi się tutaj sam. Nie trzeba odświeżać strony.” Błąd przed pierwszymi danymi to „Nie udało się pobrać listy gier.”, a nieudane odświeżenie zostawia ostatnie dane z komunikatem jak na podglądzie turnieju.
- Układ: jedna kolumna na telefonie, dwie od md, trzy od xl.

### `#/spectator/:matchId`: tryb kibica, mecz

Strona dla kibica, skupiona na tym, kto co rzucił. Wygląd jak na makiecie trybu kibica (telefon i TV). Bez logowania, nawigacji, komend i WebSocketa.

- Dane: `GET /public/live/:matchId` od razu, a potem 3 s po każdej odpowiedzi (`SPECTATOR_MATCH_POLL_MS`).
- Pasek: znak aplikacji i po prawej pigułka „Na żywo” z zieloną kropką (po końcu gry „Koniec”). Od lg w pasku są też link „‹ Wszystkie mecze” i linia „Mecz 1v1 · 301 · double-out · best of 3 · leg 2”, na telefonie oba pod paskiem (linia bez numeru lega). Imiona graczy („Anna kontra Bartek”) są w nagłówku tylko dla czytników ekranu.
- Tablica: karta każdego gracza z avatarem, imieniem, dużym pozostałym wynikiem, legami i stanem („rzuca” ze strzałką, „czeka”, w zabawie po zamknięciu „N. miejsce” z pucharem zamiast wyniku). Rzucający ma kartę z gradientem, obwódką i paskiem akcentu u góry, czekający płaską kartę i wynik w kolorze drugim. Na telefonie dwie karty obok siebie, od lg jedna pod drugą z wynikiem po prawej (128 px rzucający, 96 px czekający; w zabawie mniejsze).
- „Bieżąca tura” pod tablicą, tylko w trakcie gry: „ANNA · RZUTKA 2 Z 3” i „SUMA 65”, trzy sloty (rzucona rzutka, aktywny slot „teraz” z poświatą akcentu, pusty slot) i „Zostało N · zamknięcie: D4” z trasą z `suggestCheckout` (bez trasy samo „Zostało N”).
- Przełącznik legów (gdy legów jest więcej niż jeden) jak przełącznik Sceny: „Leg 1 · Anna D16” dla wygranego lega, „Leg 2 · teraz” dla trwającego. Wybrany leg jest na kremie (`aria-pressed`). Bez wyboru zaznaczony jest bieżący leg, więc widok idzie za nowym legiem.
- „Kto co rzucił”: tabela lega jak kredowa tablica, kolejka 1 na górze, otwarta tura w ostatniej kolejce z obwódką akcentu i „w trakcie”, a gracz, który w tej kolejce jeszcze nie rzucał, ma przerywaną ramkę „czeka”. Komórka ma rzutki z literą także dla singla („T20 · S20 · S5”, `fullHitLabel`), dużą sumę tury i „→ 216”. Bust ma ikonę i „BUST” zamiast sumy, tura zamykająca leg złotą obwódkę, puchar i „zamknięcie”. Na telefonie rzutki stoją nad wynikiem, od lg w meczu 1v1 jeden wiersz w komórce (rzutki · suma · zostaje) z objaśnieniem pod tabelą. W zabawie 3-4 graczy komórka zostaje dwuwierszowa i mniejsza.
- „Statystyki meczu”: tabela z kolumną na gracza: średnia (3 rzutki), first 9, rzutki, najwyższa tura (z zamkniętych tur wszystkich legów, bez bustów), „180 · 140+ · 100+”, „Na double” jako „1/4 · 25%” i najwyższe zamknięcie, pod tabelą „Z zamkniętych tur całego meczu · odświeża się co 3 s”.
- „Zostaje po kolejce”: wykres pozostałego wyniku każdego gracza po kolejnych kolejkach wybranego lega (z zamkniętych tur). Każdy gracz ma kolor avatara i własny styl linii (ciągła, przerywana, kropkowana, kreska-kropka), na końcu linii imię i wynik, pod wykresem legenda słowami, a `role="img"` z opisem dla czytników ekranu.
- Po końcu gry baner z pucharem „Wygrywa Anna” (w zabawie „Zabawa zakończona”). `404` (gra skończona ponad 15 min temu, trening albo nieznane id) to „Ten mecz już się skończył albo nie istnieje.” z linkiem do listy i koniec odpytywania.
- Głos lektora: w trakcie gry przycisk „Włącz głos” / „Wyłącz głos” (ikona głośnika, nazwa dla czytnika „Głos”, stan w `aria-pressed`), od lg w pasku obok pigułki „Na żywo”, na telefonie obok linku „‹ Wszystkie mecze”. Domyślnie wyłączony, żeby kilka telefonów w sali nie mówiło naraz. Wybór zostaje w `localStorage` pod `autoscore.spectatorVoice`, niezależnie od głosu ekranu gry (`autoscore.voice`). Nagrania i odtwarzacz powstają dopiero przy włączeniu (`use-spectator-voice.ts`). Po każdym odpytaniu `spectatorAnnouncement` (`game/spectator-announcements.ts`) porównuje nowy stan z poprzednim i buduje te same zdarzenia domenowe co silnik (`turn_completed`, `bust`, `leg_won`, `player_finished`, `match_won`), a lektor czyta je przez `Announcer.announce` z wybranym w Ustawieniach głosem i efektami tego urządzenia. Pierwsze załadowanie i stan w chwili włączenia niczego nie czytają. Kilka nowych tur naraz daje tylko ostatnią turę i ewentualny koniec lega albo gry. Zmieniona albo cofnięta tura niczego nie czyta. Osiągnięć („pierwsza setka”) nie ma, bo publiczne API ich nie podaje. Głos odzywa się do 3 s po rzutce.
- Układ: na telefonie jedna kolumna (tablica, bieżąca tura, legi, przebieg, statystyki, wykres). Od lg dwie kolumny (tablica, statystyki i wykres | przebieg), od xl trzy jak na TV: tablica z bieżącą turą, przebieg, statystyki z wykresem. W zabawie środkowa kolumna jest węższa, a kolumna statystyk szersza. Tabela przebiegu przewija się w poziomie we własnej ramce.

### `#/camera`: telefon jako kamera

Ekran telefonu przy tarczy (iPhone z Safari). Telefon nie zna hasła aplikacji, więc ekran działa bez logowania i bez nawigacji aplikacji, a `401` z innego żądania nie zasłania go ekranem logowania. Znak z nazwą aplikacji prowadzi na stronę główną `#/`, gdzie telefon bez hasła zobaczy ekran logowania. Układ jest pionowy, na pełną wysokość.

- Parowanie: link z kodu QR otwiera `#/camera?code=…`. Ekran od razu zamienia adres na `#/camera`, żeby odświeżenie nie wysłało zużytego kodu, i raz wysyła `POST /cameras/pair` bez tokenu i bez nazwy (także w `StrictMode`). Token kamery zostaje w `localStorage` pod kluczem `autoscore.cameraToken`, nigdy pod `autoscore.token`. Nowy kod paruje telefon od nowa i zastępuje stary token, a stary wpis zostaje na liście w laptopie do „Odłącz”.
- Błędy parowania: zużyty albo wygasły kod to „Kod wygasł albo został już użyty. Na laptopie wybierz „Nowy kod” i zeskanuj go ponownie.”, `429` to „Za dużo prób, spróbuj za minutę”, a błąd sieci pokazuje komunikat z przyciskiem „Spróbuj ponownie”, który wysyła ten sam kod.
- Bez kodu i bez tokenu ekran pokazuje „Kamera nie jest sparowana” i kroki na laptopie („Ustawienia”, sekcja „Kamera”, „Dodaj kamerę”).
- Sparowany telefon pyta `GET /cameras/me` z tokenem kamery przy wejściu, co 60 s i po powrocie na stronę. Status ma ikonę i tekst: „Połączono z aplikacją” albo „Brak połączenia z serwerem”. Błąd sieci nie usuwa tokenu i nie blokuje kreatora. `401` usuwa token kamery (token aplikacji zostaje) i pokazuje „Telefon został odłączony. Sparuj go ponownie kodem z laptopa.”
- Kreator ma trzy kroki ze wskaźnikiem „Krok n z 3” oraz przyciski „Wstecz” i „Dalej” w pasku na dole, nad `env(safe-area-inset-bottom)`.
- Krok 1 „Ustaw kamerę”: rysunek z góry (ściana, tarcza, kamera z boku tarczy ok. 1 m od ściany, obrócona o ok. 45°, linia rzutu 2,37 m) i ten sam opis słowami. Gdy kamera ma zapisaną kalibrację, nad rysunkiem jest szybki start „Kamera stoi jak ostatnio”: włącza kamerę (kliknięcie to gest wymagany przez iOS) i przechodzi od razu do kroku „Kalibracja”, z przybliżeniem zapisanym na tym urządzeniu. „Wstecz” z kalibracji prowadzi wtedy do kroku „Kadr”. Bez działającej kamery (start, odmowa, błąd) krok „Kalibracja” pokazuje to samo, co „Kadr” przed włączeniem kamery, z przyciskiem „Spróbuj ponownie”.
- Kreator pyta o zapisaną kalibrację (`GET /cameras/:id/calibration`) przy wejściu i przy każdym wejściu w krok „Kalibracja”, bo zapis mógł przyjść z innego urządzenia, np. z kalibracji z pliku. Błąd nic nie blokuje.
- Krok 2 „Kadr”: kamera włącza się dopiero przyciskiem „Włącz kamerę”, bo iOS wymaga gestu. Bez bezpiecznego kontekstu ekran prosi o HTTPS, a bez `getUserMedia` o otwarcie linku w Safari. Najpierw idzie strumień z `facingMode: environment` w 1920×1080 na telefonie, a na komputerze (`(pointer: fine)`) w rozdzielczości do 4K (`ideal` 3840×2160, 30 kl./s) i z `zoom: true`, bo Chrome i Edge pokazują zoom kamery USB dopiero po zgodzie na sterowanie kamerą. Wybrana kamera (`deviceId`) dostaje te same wymagania, a gdy po zgodzie etykiety kamer wskazują główny tylny aparat („Back Camera”, „Tylny aparat”), inny niż bieżący, ekran przełącza się na niego. Brak zgody, brak kamery i zajęta kamera mają własne komunikaty z przyciskiem „Spróbuj ponownie”.
- Przybliżenie „1x”, „1,5x”, „2x”, „3x” albo „Dopasuj”: w zakresie kamery idzie przez `applyConstraints({ advanced: [{ zoom }] })`, a resztę robi powiększenie podglądu w CSS. Zakres z maksimum powyżej 20 i minimum od 1 (np. 100–500 w kamerach Logitech) to jednostki urządzenia, gdzie minimum to 1x, więc poziom mnoży minimum. Gdy część przybliżenia jest tylko w podglądzie, pod przyciskami jest komunikat, że kalibracja i zdjęcia tego nie widzą („Ta kamera nie przybliża obrazu…” albo „Kamera nie przybliża aż tak…”). „Dopasuj” pokazuje cały kadr kamery. Wybór zostaje w `localStorage` pod kluczem `autoscore.cameraZoom` (domyślnie `1`).
- W kroku „Kadr” automat szuka tarczy tak samo jak w kalibracji, więc przy ustawianiu kamery od razu widać listę „Co widzi kamera” z OK/NOK, a po znalezieniu tarczy „Tarcza znaleziona. Możesz przejść do kalibracji.” i listę kontrolną (kąt, kadr, światło, dokładność). „Dalej” w tym kroku działa dopiero przy włączonej kamerze. Przybliżenie należy do całego kreatora (`useCameraZoom`), a nie do kroku „Kadr”, więc kamera dostaje je także po szybkim starcie.
- Krok 3 „Kalibracja”: z kamerą zaczyna od automatu: pokazuje cały kadr (bez przycięcia z podglądu) i co 0,5 s szuka na nim tarczy (`detectBoard` w Web Workerze `board-detect-worker.ts`, na klatce zmniejszonej do 1024 px, z wynikiem w pikselach pełnej klatki). Pod podglądem jest „Szukam tarczy…” albo „Tarcza znaleziona”. Znaleziona tarcza dostaje siatkę na podglądzie i listę kontrolną, a „Zapisz ustawienie” zapisuje pokazaną kalibrację. Wynik zostaje, dopóki przez 5 s nie przyjdzie żaden nowy. Potem ekran mówi „Nie widzę tarczy. Popraw pozycje z NOK poniżej albo wskaż punkty ręcznie.”. Od pierwszej nieudanej próbki do znalezienia tarczy pod podglądem jest lista „Co widzi kamera” z OK albo NOK przy każdym warunku i podpowiedzią przy NOK: „Tarcza w obrazie” (`no_board`), „Cała tarcza w kadrze” (`partial`), „Wiadomo, gdzie jest 20” i „Światło”. Warunki sprawdzane dopiero po wcześniejszych mają „–” i „sprawdzę, gdy punkty wyżej będą OK”. Tarcza znaleziona ze zgadniętym 20 (`twenty: 'guess'`) ma siatkę, listę kontrolną i zapis jak każda inna, a nad nimi tę samą listę z OK, OK i „?” przy „Wiadomo, gdzie jest 20”: „zgaduję: sprawdź numery na siatce, a jeśli 20 nie jest na swoim miejscu, naciśnij „20 nie tutaj””. Lista znika po pierwszym „20 nie tutaj”. Przy zgadniętym 20 kolejne próbki dostają obrót poprzedniego wyniku (`keepRotation`), żeby siatka nie przeskakiwała między dwoma możliwymi 20. „20 nie tutaj” działa na bieżący i każdy kolejny wynik.
- „Wskażę ręcznie” przełącza na tryb ręczny, a „Znajdź automatycznie” wraca do automatu (zdjęcie i jego punkty odpadają, obrót zostaje). W trybie ręcznym automat stoi, a przycisk „Zrób zdjęcie tarczy” zapisuje pełną klatkę `videoWidth × videoHeight` jako JPEG. Punkty startowe zdjęcia: punkty poprzedniego zdjęcia o tym samym rozmiarze, potem ostatni wynik automatu (z obrotem), potem zapisana kalibracja, gdy pasuje rozmiarem. Na zdjęciu wskazuje się po kolei cztery punkty na zewnętrznej krawędzi pierścienia double, na granicach 5|20, 13|6, 17|3 i 8|11. Obok jest schemat tarczy z bieżącym punktem. Od dotknięcia do podniesienia palca widać lupę z krzyżykiem nad palcem (przy górnej krawędzi pod nim), a punkt trafia tam, gdzie palec się podniesie. Przerwany dotyk nie ustawia punktu. Przyciski „1 · 5|20” do „4 · 8|11” wybierają punkt do poprawy, a „Wyczyść punkty” zaczyna od nowa.
- Po czterech punktach na zdjęciu pojawia się siatka tarczy z numerami pól. „20 nie tutaj” przesuwa numerację o jedno pole zgodnie z ruchem wskazówek zegara. Punkty w złej kolejności dają komunikat „Punkty nie układają się w tarczę…”, a numeracja, przy której część pierścienia double wypada poza kadr, komunikat z prośbą o kolejne „20 nie tutaj” albo zmianę kadru.
- Lista kontrolna pokazuje kąt patrzenia na tarczę (cel 40–50°, ze wskaźnikiem od „płasko” do „na wprost”), jaki procent kadru zajmuje tarcza (tylko informacja, bez progu: zdjęcia lotek to wycinek samej tarczy z pełnej klatki, więc liczy się dokładność odczytu), światło („za ciemno”, „prześwietlone” albo „w normie”; w trybie ręcznym z klatki zmniejszonej do 1024 px z chwili zdjęcia, na obszarze tarczy po ustawieniu punktów) i dokładność odczytu w mm tarczy na piksel (np. „0,5 mm/px”, powyżej tymczasowego progu 1,0 „za mało szczegółów: przysuń kamerę albo przybliż obraz w kroku „Kadr””). Wszystkie pozycje tylko informują i nie blokują zapisu.
- „Zapisz ustawienie” wysyła `PUT /cameras/:id/calibration` z tokenem kamery i pokazuje „Ustawienie zapisane”. Nowe wyniki automatu go nie kasują, a „20 nie tutaj”, zmiana punktów i przełączenie trybu tak. Błąd zostawia punkty. „Nowe zdjęcie” wraca do kamery. Nowe zdjęcie o tym samym rozmiarze zachowuje punkty. Przy wejściu w krok telefon raz pobiera zapisaną kalibrację (`GET /cameras/:id/calibration`).
- Blokada obrazu: przy zapisanej kalibracji, w kroku „Kalibracja” i w trybie pracy, 2 s po wejściu (czas na ostrość i ekspozycję) kamera dostaje `focusMode`, `exposureMode` i `whiteBalanceMode` = `manual` z bieżącą odległością ostrości, czasem naświetlania i temperaturą barwową (`lockCameraSettings`, każde ustawienie w osobnym zestawie `advanced`, plus bieżący `zoom`). Wynik pochodzi z `getSettings()` po zmianie i ekran pokazuje go pod przyciskami: „Ostrość, ekspozycja i balans bieli zablokowane…”, „Zablokowane: … Ta kamera nie pozwala zablokować: …” albo „Ta kamera nie pozwala zablokować ostrości, ekspozycji ani balansu bieli. Unikaj zmian światła w trakcie gry.”. Powrót do kroku „Kadr” oddaje te ustawienia automatowi (`continuous`), a nowy strumień i tak zaczyna w automacie.
- Przy zapisanej kalibracji automat porównuje znalezioną tarczę z zapisem (`calibrationShift`, najlepszy z 20 obrotów, bo inne „20” z automatu nie znaczy, że kamera się ruszyła). Przesunięcie punktów do 4 mm tarczy to „Kamera stoi jak przy zapisanym ustawieniu. Możesz od razu zbierać zdjęcia.”, większe to „Tarcza przesunęła się o około N mm od zapisanego ustawienia. Zapisz nowe, zanim zaczniesz zbierać zdjęcia.”, a inna rozdzielczość obrazu to prośba o nowy zapis. Po zapisie w tym kroku komunikat znika.
- „Sprawdź lotkę” obok „Zbieraj zdjęcia” (po zapisie kalibracji, przy działającej kamerze) to próba detektora bez gry. Telefon obserwuje tarczę jak w trybie pracy, a po wbitej lotce pokazuje wycinek zdjęcia z grotem, odczyt („Odczyt: T20”), pewność, powód niepewności i do 3 kandydatów z procentami. Lotka bez odczytanego pola albo błąd detektora dają „Telefon zauważył lotkę, ale nie odczytał pola.”. „Sprawdź kolejną lotkę” czeka na następną lotkę i porównuje ją z ostatnim zdjęciem, a „Zakończ sprawdzanie” wraca do kroku 3. Nic nie idzie na serwer.
- Współrzędne kalibracji to pełna klatka kamery z przybliżeniem ustawionym w kroku „Kadr”.
- Póki kamera działa, ekran trzyma blokadę wygaszania (`navigator.wakeLock`) i prosi o nią znowu po powrocie na stronę. Bez niej pokazuje, jak wyłączyć automatyczną blokadę w iOS.
- Kamera działa dalej przy przejściu z kroku „Kadr” do „Kalibracja” i z powrotem oraz w trybie pracy. Zatrzymuje się przy powrocie do kroku 1, przy `pagehide`, po odłączeniu telefonu i po zamknięciu ekranu.
- Tryb pracy „Zdjęcia lotek”: przycisk „Zbieraj zdjęcia” w kroku 3 pojawia się, gdy telefon ma zapisaną kalibrację (pobraną przy wejściu albo właśnie zapisaną) i działa kamera. Tryb zastępuje kroki, ale zostawia ten sam strumień i blokadę wygaszania. „Wróć do ustawień” wraca do kroku 3.
- Telefon co 5 s pyta `GET /cameras/:id/active-match` o grę w trakcie. Treningu checkoutów i Free run nie fotografuje, bo się nie kończą. Bez gry pokazuje „Brak meczu w trakcie. Zdjęcia ruszą, gdy na laptopie zacznie się mecz.”, z grą „Mecz w trakcie”.
- W czasie gry co 250 ms bierze klatkę 320×180 z wycinka tarczy (`boardCrop` z zapisanej kalibracji) i podaje ją `createDartWatcher` z `@autoscore/vision`, w głównym wątku. Wyjęcie lotek daje zdjęcie pustej tarczy (lotka 0), a wbita lotka zdjęcie lotki 1-3. Start obserwacji (start gry, wejście w tryb pracy i każdy restart obserwatora, na przykład po powrocie obrazu o rozmiarze z kalibracji) też zaczyna serię, ale bez zdjęcia pustej tarczy. Telefon nie widział wtedy wyjęcia, więc w tarczy mogą tkwić lotki, a ich szybkie wyjęcie wyglądałoby jak lotka 1. Serwer liczy taką serię do porównania, ale nie daje jej etykiet. Zdjęcie to wycinek pełnej klatki, JPEG o jakości 0,9 z dłuższym bokiem do 1024 px, wysłany przez `POST /cameras/:id/photos` z numerem serii, numerem lotki i kalibracją wycinka. Gdy rozmiar obrazu kamery różni się od zapisanej kalibracji, telefon nie zbiera zdjęć i pokazuje „Obraz kamery nie pasuje do kalibracji. Skalibruj tarczę ponownie.”
- Seria to pusta tarcza i lotki do następnego wyjęcia. Telefon nie numeruje tur ani legów, tylko serie od 1 przez całą grę. Numer seria dostaje przy pierwszej lotce. Zdjęcie pustej tarczy czeka do tej lotki i idzie razem z nią, a seria bez lotek nie trafia na serwer. Zmiana albo koniec gry zaczyna numerację od nowa.
- Serwer łączy serie z turami dopiero po zakończeniu gry, całą grę naraz albo wcale (opis w README serwera). Wynik wpisany z opóźnieniem, także wynik kończący leg, nie zmienia numeracji. Gdy fałszywe albo przeoczone wyjęcie zmienia liczbę serii albo lotek w serii, ta gra zostaje bez etykiet, a następna liczy się od nowa. Bez etykiet zostaje też gra z dwoma zdjęciami tej samej lotki tej samej serii (na przykład po przeładowaniu strony telefon numeruje od nowa) i gra, z której telefon nie widział części serii z lotkami (na przykład po wejściu w tryb pracy w trakcie gry), gdy żaden inny błąd nie wyrównuje liczby serii.
- Wysyłka idzie po jednym zdjęciu. Błąd sieci i `5xx` ponawiają to samo zdjęcie co 5 s, a inne `4xx` (także `401`) je porzucają. W kolejce czeka najwyżej 30 zdjęć, starsze odpadają. Ekran pokazuje „Wysłane zdjęcia: N” oraz „Czeka na wysłanie: N” i „Nie wysłano: N”, gdy nie są zerem, a pod spodem ostatnie zdjęcie lotki z podpisem „Seria S · lotka D”.
- Rzuty z kamery: przy włączonym przełączniku (`liveHits` z `GET /cameras/:id/active-match`) każda wbita lotka idzie do detektora grotu (`tipDetector` przez `@autoscore/vision/detector-worker`) w Web Workerze (`camera/detector-worker.ts`, worker tworzony dopiero przy pierwszej lotce), z limitem 10 s na odczyt. Wejście to zdjęcie „przed” (ostatnia lotka albo pusta tarcza) i zdjęcie lotki w przestrzeni wycinka. Trafienie (`HitEvent`, `liveHitEvent`) idzie przez `POST /matches/:id/throws` z tokenem kamery, źródłem `phone-<id kamery>`, `sequence` z serii i lotki, `photoId` zdjęcia tej lotki i `review` z kandydatami i grotem. Lotka bez odczytanego pola, błąd i przekroczony czas detektora idą jako pudło z `confidence: 0` i pustymi kandydatami, więc serwer stawia je do weryfikacji przy każdym progu `AUTOSCORE_PENDING_CONFIDENCE` poza `0`, a kolejność lotek w turze się nie przesuwa. Wycofanie lotki i odczyt bez lotki nic nie wysyłają. Trafienia idą po kolei w kolejności lotek, z ponowieniem tego samego `eventId` po błędzie sieci i `5xx` co 5 s, a inne `4xx` (także `409 camera_hits_off`) je porzucają. Ekran pokazuje „Rzuty z kamery idą do gry” albo „Rzuty z kamery wyłączone na laptopie. Telefon tylko robi zdjęcia.”, liczniki „Wysłane trafienia: N” (i czekające albo niewysłane, gdy nie są zerem) oraz ostatni odczyt pod ostatnim zdjęciem („Odczyt: T20 · pewność 87 %” albo „Nie odczytano pola”). Przy wyłączonym przełączniku telefon tylko zbiera zdjęcia, a wynik liczy się z ręcznego wpisu na laptopie.
- W trybie pracy, pod podpowiedzią i nad podglądem, telefon pokazuje okno niepewnej lotki dla każdej rzutki do weryfikacji w aktywnej grze. Stan gry bierze z `/matches/:id/live` z tokenem kamery w wiadomości `auth`, a wybór wysyła przez `POST /matches/:id/throws/:throwId/verify` z tym samym tokenem. Okno otwiera się samo. „Zamknij” je chowa, a przycisk „Lotka N: do potwierdzenia” otwiera je znowu.
- „Inne pole” pokazuje klawiaturę bez „Reszta Miss” i „Cofnij”, a pierwsze trafienie na niej rozstrzyga rzutkę. Telefon nie oznacza rzutek i nie cofa.
- Kto pierwszy wybierze, na laptopie albo na telefonie, ten rozstrzyga. Drugie urządzenie zamyka okno i pokazuje „Lotka N: wybrano … na innym urządzeniu.”. Gdy jego wybór dostanie 409 `throw_not_pending`, pobiera stan gry od nowa i pokazuje ten sam tekst, jeśli rzutka jest rozstrzygnięta. Inaczej pokazuje „Ta rzutka jest już rozstrzygnięta albo cofnięta”.

### `#/calibration`: kalibracja z pliku

Ekran laptopa do oznaczania zdjęć z telefonu dla zestawu testowego. Ma zakładkę „Ustawienia” w nawigacji i link powrotny do `#/settings`. Nie wysyła żadnych zapytań do API.

- „Wczytaj zdjęcie (JPEG)” otwiera wybór pliku. Rozmiar obrazu pochodzi z nagłówka SOF, a zdjęcie jest pokazane bez obrotu z EXIF, tak jak czytają je narzędzia zestawu testowego. Plik, który nie jest JPEG-iem, daje „Wybierz plik JPEG.” i zostawia poprzednie zdjęcie. Zdjęcia HEIC z iPhone'a trzeba najpierw wyeksportować do JPEG.
- Punkty, lupa, siatka, „20 nie tutaj” i lista kontrolna działają jak w kroku 3 telefonu.
- „Pobierz calibration.json” pobiera plik w formacie zestawu testowego (`CameraCalibration`, punkty zaokrąglone do 0,1 px). Przycisk działa dopiero przy poprawnych punktach.
- Kolejne zdjęcie o tym samym rozmiarze zachowuje punkty, więc seria zdjęć z jednego miejsca wymaga ich tylko raz. Inny rozmiar zaczyna od zera.

## Pierwsze ładowanie

Kod ekranów statystyk, historii, ustawień i turniejów (`#/tournaments`, `#/tournaments/:id`, `#/tournaments/:id/matches/:matchId` i `#/tournaments/:id/tv`), publicznego podglądu (`#/t/:id` i `#/t/:id/matches/:matchId`), telefonu-kamery (`#/camera`) oraz kalibracji z pliku (`#/calibration`) wczytuje się dopiero po wejściu na nie (`React.lazy` w `src/App.tsx`). W trakcie `LazyScreen` pokazuje „Ładowanie…”, a gdy kod się nie wczyta, na przykład po wdrożeniu nowej wersji przy otwartej karcie, „Nie udało się wczytać ekranu.” z przyciskiem „Odśwież stronę”. Fonty Barlow i Barlow Condensed idą tylko w podzbiorach `latin` i `latin-ext`, w którym są polskie litery.

## Okna i komunikaty

- Okna (nowy gracz, edycja i archiwizacja gracza, porzucenie meczu, koniec treningu, poprawa wyniku, wycofanie gracza i udostępnianie w turnieju, archiwizacja turnieju, parowanie i odłączenie telefonu) otwierają się jako natywny modalny `<dialog>`. Fokus zostaje w oknie, a strona pod spodem nie reaguje.
- Po zamknięciu fokus wraca do przycisku, który okno otworzył. Przy oknie otwartym z menu gry wraca do przycisku „Menu gry”.
- Gdy okno nowego gracza, edycji gracza, poprawy wyniku, wycofania gracza albo archiwizacji turnieju wysyła dane, Escape i „Anuluj” nic nie robią. W oknie udostępniania w trakcie zapisu przełącznika Escape i „Zamknij” nic nie robią.
- Czytniki ekranu ogłaszają od razu (`role="alert"`) komunikaty `Notice` o błędach i utracie połączenia, błąd startu gry, błędy w oknach gracza i błędy w oknach poprawy wyniku, wycofania gracza, udostępniania i archiwizacji turnieju. Komunikaty o grze tylko do odczytu i zamkniętym meczu, wynik kopiowania linku i nieudane odświeżenie publicznego podglądu idą jako `role="status"`.
- Błędy API przy starcie gry, w oknach gracza, przy komendach ekranu turnieju i w oknach poprawy wyniku, wycofania gracza, udostępniania i archiwizacji turnieju pokazują polski tekst wybrany po kodzie błędu (np. `dependent_started`, `already_withdrawn`, `tournament_not_finished`), nigdy angielski komunikat serwera.

## Logowanie

- Ekran logowania pojawia się tylko wtedy, gdy serwer ma ustawione hasło i odpowiada `401` z kodem `unauthorized`. Zastępuje bieżący ekran, a po zalogowaniu ten sam ekran wraca.
- Bez hasła na serwerze front działa jak wcześniej, bez logowania.
- Token zostaje w `localStorage` pod kluczem `autoscore.token`.
- Każde żądanie REST poza publicznym API wysyła token w nagłówku `Authorization: Bearer <token>`. Połączenie na żywo wysyła najpierw wiadomość `{ "type": "auth", "token": "…" }`.
- Wygasły token albo zmieniony klucz serwera kończy się odrzuceniem tokenu (`401` albo zamknięcie WebSocketa kodem `4401`). Front usuwa wtedy token i znów pokazuje ekran logowania.
- Publiczne trasy `#/t/:id` i `#/t/:id/matches/:matchId` oraz ekran telefonu `#/camera` nigdy nie pokazują ekranu logowania, także po `401` z innego żądania. Ich żądania do `/public/...` nie wysyłają tokenu, nawet zapisanego, a ich `401` nie usuwa tokenu.

## Struktura

- `src/api/`: klient REST, token i sygnał logowania (`session.ts`), token telefonu-kamery (`camera-session.ts`), generowanie `eventId`, hook stanu gry z WebSocketem i ponownym połączeniem, zasada „kto pierwszy wybierze” wspólna dla laptopa i telefonu (`use-first-choice.ts`), hook turnieju z tym samym kanałem na żywo (`use-tournament.ts`), hook legów trwających meczów turnieju (`use-running-legs.ts`), hook statystyk turnieju z wymiennym źródłem (`use-tournament-stats.ts`), hook odpytywania publicznego API co 10 s (`use-public-poll.ts`), hook podsumowania meczu i hook przebiegu legów meczu (`use-match-legs.ts`).
- `src/audio/`: głos z nagrań (`recorded-speaker.ts`) z Web Speech API jako zapasem, efekty przez Web Audio API, hook `useAnnouncer`.
- `src/components/`:
  - wspólne okno modalne (`Dialog`), komunikat (`Notice`), skrót z pełnym tekstem dla czytników ekranu (`Abbreviation`) i ekran wczytywany na żądanie (`LazyScreen`),
  - górna nawigacja, avatar, przełączniki, ikony,
  - formularz nowej gry z podsumowaniem, okno nowego gracza, lista gier do dokończenia,
  - historia gier (`MatchHistoryList`), ranking, profil gracza (`PlayerProfile`) z oknami edycji i archiwizacji,
  - wykres liniowy z odczytem (`LineChart`) i jego cztery wersje na karcie gracza: forma (`FormChart`), średnia dnia (`DailyAverageChart`), trafienia T20, T19 i T18 (`DailyTriplesChart`) i % doubli (`DailyDoublesChart`),
  - wykres zejścia z wyniku w ostatnim legu (`ScoreProgressChart`), bilans 1v1 (`HeadToHeadPanel`), panele statystyk i podsumowania meczu,
  - pasek wyników, panel tury, klawiatura, nagłówek gry, komunikaty osiągnięć (`AchievementNotices`), okna porzucenia meczu i zakończenia treningu,
  - ekran turnieju: zakładki (`TournamentTabs`), tabela krzyżowa i krótka (`StandingsTable`), karta następnego meczu (`NextFixtureCard`), kolejka (`FixtureQueue`), trwające mecze (`RunningFixtures`), drabinka z meczami dodatkowymi (`PlayoffBracket`), klasyfikacja końcowa (`PlacementsCard`), zakładka statystyk z podium, rekordami i sortowaną tabelą graczy (`TournamentStatsPanel`), lista rozegranych meczów (`PlayedFixtures`) oraz okna poprawy wyniku (`CorrectResultDialog`) i wycofania gracza (`WithdrawPlayerDialog`),
  - lista turniejów: okno archiwizacji turnieju (`ArchiveTournamentDialog`),
  - okno udostępniania turnieju (`ShareTournamentDialog`) z kodem QR jako SVG (`QrCode`, biblioteka `uqr`),
  - widok TV: trwający mecz z kartami graczy, turą i zamknięciem (`TvLiveMatch`), prawa kolumna (`TvSideColumn`) z listą play-off (`TvBracketList`), następny mecz (`TvNextFixture`) i karta z kodem QR publicznego linku (`TvFollowCard`),
  - strona meczu turnieju: nagłówek z wynikiem (`TournamentMatchHeader`), porównanie statystyk (`MatchComparisonTable`) i przebieg legów z zakładkami (`LegHistory`),
  - publiczny podgląd: pasek ze znakiem aplikacji (`PublicBrand`), podium (`PublicPodium`), lista meczów (`PublicMatchList`) i kontekst adresów stron meczów (`match-href-context.ts`), przez który tabela, drabinka i rekordy linkują do `#/t/...`,
  - kamera w ustawieniach: lista telefonów (`CameraSettings`) z licznikiem i pobraniem zdjęć (`CameraPhotoStatus`), okno parowania z kodem QR (`PairPhoneDialog`) i okno odłączenia (`DisconnectCameraDialog`),
  - telefon-kamera: kreator (`CameraWizard`) z krokami, strumieniem kamery i blokadą wygaszania (`CameraWizardSteps`), rysunek ustawienia telefonu (`CameraSetupDrawing`), podgląd kamery z przybliżeniem (`CameraPreview`), krok kalibracji (`CalibrationStep`), tryb pracy ze zdjęciami lotek (`CameraWorkMode`) i okno niepewnej lotki na telefonie (`CameraReview`),
  - kalibracja (telefon i `#/calibration`): edytor punktów na zdjęciu (`CalibrationEditor`) z lupą (`CalibrationLoupe`), siatką tarczy (`CalibrationOverlay`) i schematem punktów (`CalibrationPointGuide`) oraz lista kontrolna (`CalibrationChecklist`, `CalibrationChecklistItem`).
- `src/camera/`: link parowania i odczyt kodu z adresu (`camera-link.ts`), sprawdzenie obsługi kamery (`camera-support.ts`), rodzaj błędu kamery (`camera-error.ts`), wybór głównego tylnego aparatu (`back-camera.ts`), plan przybliżenia (`camera-zoom.ts`) i jego zapis (`zoom-setting.ts`), zdjęcie pełnej klatki kamery (`capture-frame.ts`), punkt na zdjęciu i układ lupy (`image-point.ts`), stan i ocena punktów kalibracji (`calibration-steps.ts`), wczytanie JPEG-a i plik `calibration.json` (`calibration-file.ts`), zdjęcie wycinka tarczy i klatka analizy (`board-photo.ts`), numer serii zdjęć w grze (`photo-series.ts`), kolejka wysyłki zdjęć (`photo-uploads.ts`) oraz hooki zbierania zdjęć (`use-photo-collector.ts`), podglądu aktywnej gry z weryfikacją rzutki na telefonie (`use-camera-review.ts`), parowania (`use-camera-pairing.ts`), połączenia z serwerem (`use-camera-link.ts`), strumienia kamery (`use-camera-stream.ts`) i blokady wygaszania ekranu (`use-wake-lock.ts`).
- `src/game/`: podpowiedź zamknięcia i jej trasa dla bieżącej tury (`checkout-route.ts`), skróty klawiatury (`keypad-shortcut.ts`) i składanie cyfr w liczbę (`shortcut-number.ts`), etykiety trafień, kolejność paska wyników, formatowanie statystyk, stan formularza nowej gry, teksty i data aktywności na liście gier do dokończenia, teksty wiersza historii (`history-row.ts`), współrzędne, siatka i etykiety osi wykresu liniowego (`line-chart.ts`), dane wykresu formy (`form-chart.ts`) i wykresów dziennych (`daily-charts.ts`), dni w strefie statystyk (`stats-day.ts`), wykres zejścia z wyniku (`score-progress-chart.ts`), teksty osiągnięć (`achievement-text.ts`), reguły porzucenia i zakończenia treningu, stan fazy turnieju i jego tekst (`tournament-progress.ts`), okno listy play-off i następny mecz na widoku TV (`tv-bracket-rows.ts`, `tv-next-fixture.ts`), komórki tabeli krzyżowej (`cross-table.ts`), strony meczu turnieju (`tournament-slot.ts`), etykiety meczów turnieju (`fixture-label.ts`), kolumny i linie stanu drabinki (`bracket.ts`), wiersze klasyfikacji końcowej (`placement-rows.ts`), kolor numeru miejsca (`place-color.ts`), sortowanie, najlepsze wartości i opisy rekordów w statystykach turnieju (`tournament-stats-table.ts`) reguły poprawy wyniku i wycofania gracza (`tournament-incidents.ts`), adresy strony meczu turnieju i publicznego podglądu (`tournament-match-href.ts`), mecze na liście publicznego podglądu (`public-matches.ts`), publiczny link i rozpoznanie adresu lokalnego (`share-url.ts`), ścieżka SVG kodu QR (`qr-path.ts`), wynik w jej nagłówku (`tournament-match-result.ts`), lepsza strona porównania (`better-side.ts`), wiersze tur i zdanie o legu (`leg-rows.ts`) oraz komunikat o rzutce rozstrzygniętej na innym urządzeniu (`resolved-notice.ts`).
- `src/screens/`: `HomeScreen`, `GameScreen`, `StatsScreen`, `HistoryScreen`, `SettingsScreen`, `TournamentsScreen`, `TournamentScreen`, `TournamentMatchScreen`, `TournamentTvScreen`, `PublicTournamentScreen`, `PublicMatchScreen`, `CameraScreen`, `CalibrationFileScreen` i `LoginScreen`.
- `src/i18n/`: teksty po polsku.

## Ikony i kolor przeglądarki

- Ikona karty to znak aplikacji w `public/favicon.svg` (kopia `design/scena/assets/Logo/autoscore-mark.svg`).
- Ikona ekranu głównego tabletu i telefonu to ten sam znak na tle sceny w `public/apple-touch-icon.png` (180 px).
- `theme-color` w `index.html` to kolor tła sceny (`--color-bg`).

## Dźwięk

- Głos i efekty są domyślnie włączone na każdym urządzeniu. Przełączniki są na ekranie gry i na ekranie „Ustawienia”. Wybór z nich zostaje w `localStorage` pod kluczami `autoscore.voice` i `autoscore.effects`.
- Na drugim ekranie wyłącz je ręcznie, żeby wynik nie był czytany dwa razy. Nic nie wyłącza ich automatycznie.
- Lektora wybiera się w „Ustawieniach”, w sekcji „Dźwięk”, w karcie „Lektor” (decyzja autora 2026-12-03). Do wyboru jest pięć głosów: `og` (oryginalne nagrania, domyślny), `pl-m` Adam, `pl-f` Aleksandra, `en-m` British i `en-f` Amelia. Wybór jest zapisany w `localStorage` pod kluczem `autoscore.announcerVoice`. Nieznana wartość oznacza `og`, a przy niedostępnym `localStorage` wybór działa do przeładowania strony. Interfejs zostaje po polsku, zmienia się tylko lektor.
- Głos gra nagrania wybranego lektora z `public/audio/<głos>/` (na przykład `public/audio/en-f/scores/100.mp3`). Oryginalne nagrania (`og`) zostały w `public/audio/pl/`. Ścieżki `scores/` i `events/` są w każdym folderze te same. Ekran gry sprawdza wybór przy każdej wiadomości na żywo: zmiana przerywa trwający komunikat, porzuca nagrania poprzedniego głosu (także te w trakcie wczytywania) i wczytuje tylko nagrania nowego. Komunikat to lista nagrań grana po kolei:
  1. wynik tury (albo bust, game shot, zwycięzca),
  2. po turze za 0 jeden z dwóch żartobliwych komentarzy, tylko gdy przełącznik „Komentarze do zera” w „Ustawieniach” jest włączony,
  3. po jednym nagraniu na każdy rodzaj osiągnięcia meczu 1v1,
  4. na końcu w grach X01 (mecz 1v1, także turniejowy, Zabawa i Solo 501) wynik wymagany od następnego gracza („Wymagane dwadzieścia cztery”), tylko gdy da się go zamknąć w jednej turze z double-out. Głosy ElevenLabs grają nagranie całego zdania `required/N.mp3`, a `og` dwa nagrania: wstęp `events/required_prefix.mp3` i liczbę `scores/N.mp3`. Po „Cofnij” lektor tego nie powtarza.
- W Snajperze lektor mówi „Pudło” po pudle, raz „Potrójne pudło” po potrójnym pudle, „Trafione” z liczbą rzutek po trafieniu, zapowiada następne pole po końcu poprzedniego i mówi „Koniec gry”. Pierwszego pola nie zapowiada, a pominięcie pola jest ciche. Głos `og` nie ma nagrań Snajpera, więc te komunikaty, z liczbą rzutek, czyta Web Speech API. Pozostałe głosy grają `targets/*.mp3` i `events/sniper_*.mp3` ze swojego folderu, a brakujące nagranie też czyta Web Speech API. Nagrania Snajpera wczytują się przy pierwszym użyciu.
- W Finisherze lektor mówi „Nie tym razem” po nieudanym podejściu, „Zamknięte” z liczbą podejść po udanym, zapowiada następne zakończenie („Wymagane czterdzieści”) i mówi „Koniec gry”. Pierwszego zakończenia nie zapowiada, a samo pominięcie jest ciche. Głos `og` nie ma nagrań Finishera, więc te komunikaty, z liczbą podejść, czyta Web Speech API. Wymagany wynik `og` gra ze swoich nagrań, jak w X01. Pozostałe głosy mają przypisane `events/finisher_*.mp3`, `scores/N.mp3`, `required/N.mp3` i `events/sniper_game_over.mp3` ze swojego folderu, a brakujące nagranie też czyta Web Speech API.
- Gdy nagrania brak albo nie da się go odtworzyć (błąd sieci, blokada autoodtwarzania), tę część czyta Web Speech API w języku lektora (`pl-PL` albo `en-GB`; płci głosu przeglądarki nie da się wybrać), a po odczycie gra następna.
- Nagrania powstają skryptem `spikes/voice/generate.mjs` (`VOICE=pl-m|pl-f|en-m|en-f|all`, zestaw `all`, sam Snajper `sniper`, sam wymagany wynik `required` albo sam Finisher `finisher`, `--dry-run` liczy klipy i znaki bez wywołania API).
- Ekran gry wczytuje 16 nagrań zdarzeń (także komentarze i osiągnięcia) od razu, a dla `og` także wstęp `events/required_prefix.mp3`. Nagrania sum i zdań `required/N.mp3` wczytują się przy pierwszym użyciu.
- Logikę komunikatów dostarcza [@autoscore/audio](../audio/README.md).

## Testy

```sh
pnpm --filter @autoscore/web test
```

Vitest z Testing Library w dwóch projektach z bloku `test.projects` w `vite.config.ts`. Projekt `node` uruchamia pliki `*.test.ts` w środowisku node, bez kosztu jsdom. Projekt `dom` uruchamia w jsdom wszystkie `*.test.tsx` i pliki `.ts` z listy `DOM_TESTS`, a środowisko przygotowuje mu `src/test-setup.ts`. Nowy test `.ts`, który potrzebuje DOM (na przykład `localStorage` albo `renderHook`), trzeba dopisać do `DOM_TESTS`. Jeden projekt uruchamia `pnpm --filter @autoscore/web exec vitest run --project node` (albo `dom`).

Testy jednostkowe sprawdzają zachowanie przez rolę, nazwę, tekst i stan (`aria-*`, `data-pressed`, `data-flash`, `checked`, `disabled`), a nie przez klasy Tailwinda. jsdom nie wczytuje CSS, więc układ (przewijanie, mieszczenie się w oknie, położenie klawiatury) sprawdza `e2e/layout.spec.ts` w prawdziwej przeglądarce. Klasę sprawdzamy tylko wtedy, gdy to ona jest znaczeniem, na przykład stały kolor awatara, i taka linia ma nad sobą komentarz z powodem.

## Katalog komponentów (describe-me)

Katalog pokazuje stany komponentów zapisane z testów Vitesta, klatka po klatce, oraz zakładkę Foundations z tokenami motywu. Na razie nagrywane są tylko `Scoreboard`, `Keypad` i `MatchEndView`.

```sh
pnpm --filter @autoscore/web test   # zapisuje dane do packages/web/.describe-me/
pnpm run docs                       # przeglądarka katalogu na http://localhost:6006
```

Sam `pnpm docs` uruchamia wbudowaną komendę pnpm, dlatego potrzebny jest `pnpm run docs`. Statyczną kopię katalogu zapisuje `pnpm --filter @autoscore/web docs:build` do `packages/web/describe-me-dist/`. Oba katalogi są tylko lokalne, git je ignoruje i nic ich nie publikuje.

Nowy komponent trafia do katalogu po dopisaniu jego pliku testów do `include` w `describeMe()` w `vite.config.ts`. Tokeny w Foundations pochodzą z `src/theme.css`, który nagrywane testy importują same.
