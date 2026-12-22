# Wdrożenie na VPS (Mikr.us)

Ten katalog uruchamia aplikację jako usługę systemd na małym serwerze z Ubuntu 24.04. Ta sama usługa podaje front i API pod jednym adresem.

- `autoscore.service`: usługa systemd, działa jako użytkownik `autoscore` i wstaje ponownie po awarii.
- `autoscore.env.example`: wzór pliku ze zmiennymi serwera.
- `deploy.sh`: wdraża jeden commit z `main`, buduje front, robi kopię bazy, sprawdza `/health` i wycofuje zmianę, gdy coś pójdzie nie tak.
- `backup.sh`: codzienna kopia bazy, zostaje 14 najnowszych.
- `pull-backup.sh`: kopiuje najnowszą kopię z serwera na Maca, trzyma 30 najnowszych kopii lokalnie i kończy się błędem, gdy najnowsza kopia na serwerze ma więcej niż 48 h.
- `pl.autoscore.pull-backup.plist`: wzór zadania `launchd`, które codziennie uruchamia `pull-backup.sh` na Macu (patrz [Kopie na Macu](#kopie-na-macu)).
- `test-pull-backup.sh`: próba `pull-backup.sh` z atrapami `ssh` i `scp`, bez serwera.
- `mail-backup.sh`: wysyła najnowszą codzienną kopię mailem jako załącznik, raz w tygodniu z crona (patrz [Kopia na maila](#kopia-na-maila)).
- `mail-backup.env.example`: wzór pliku z ustawieniami wysyłki.
- `test-mail-backup.sh`: próba `mail-backup.sh` z atrapą `curl`, bez serwera i bez sieci.
- `migrate-db.sh`: jednorazowe przeniesienie lokalnej bazy na serwer. `test-migrate-db.sh` sprawdza go na bazach tymczasowych.
- `test-deploy.sh`: próba `deploy.sh` i rollbacku na tymczasowym klonie, bez serwera (patrz [Testy skryptów](#testy-skryptów)).

W przykładach `<host>` to adres serwera, `<port>` to port SSH, a `<admin>` to root albo użytkownik z `sudo` bez hasła.

## Instalacja na serwerze

Node 24 musi leżeć w `/usr/bin` albo `/usr/local/bin`, bo tylko tam systemd szuka polecenia `node`. Zainstaluj go na przykład z NodeSource, nie przez nvm. Potrzebne są też pnpm 12.10.1 (globalnie), `sqlite3`, `git` i `curl`.

```sh
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs sqlite3 git curl
sudo npm install -g pnpm@12.10.1
```

Sprawdź, że sesja SSH bez powłoki interaktywnej widzi oba polecenia. Wynik to dwie ścieżki:

```sh
ssh -p <port> <admin>@<host> 'command -v node pnpm'
```

## Użytkownik i katalogi

```sh
sudo adduser --disabled-password --gecos '' autoscore
sudo usermod -aG systemd-journal autoscore
sudo -u autoscore git clone https://github.com/<owner>/<repo>.git /home/autoscore/app
sudo -u autoscore mkdir -p /home/autoscore/data /home/autoscore/backups/daily /home/autoscore/backups/deploy /home/autoscore/logs
```

Grupa `systemd-journal` pozwala `deploy.sh` czytać log usługi bez sudo. Baza leży w `/home/autoscore/data`, poza katalogiem z kodem, więc `git checkout` jej nie dotyka.

## Subdomena

Darmowa subdomena Mikr.us dla portu 3000 nie wymaga ustawień w panelu, dlatego zostaw `PORT=3000`. Adres aplikacji, czyli frontu i API, ma postać `https://<serwer>-3000.mikrus.cloud`. HTTPS i proxy zapewnia Cloudflare, a aplikacja nasłuchuje po HTTP na IPv6 (`HOST=::`).

## Plik env i usługa

```sh
sudo install -d -m 755 /etc/autoscore
sudo install -m 640 -o root -g autoscore /home/autoscore/app/deploy/autoscore.env.example /etc/autoscore/autoscore.env
sudoedit /etc/autoscore/autoscore.env
```

Wpisz hasło, sekret i adres aplikacji w `AUTOSCORE_PUBLIC_URL`. `AUTOSCORE_CORS_ORIGIN` zostaw pustą, bo front i API działają pod jednym adresem. Serwer nie wstaje bez hasła, z hasłem przykładowym z pliku wzoru ani z `AUTOSCORE_AUTH=off` razem z hasłem. `AUTOSCORE_AUTH` zostaw na serwerze nieustawioną. Za reverse proxy hostingu ustaw `AUTOSCORE_TRUST_PROXY=on`, jak we wzorze. Bez tego wszystkie logowania mają jeden adres proxy i działa tylko limit wspólny dla wszystkich klientów. Tak samo wszyscy czytelnicy publicznego linku do turnieju mieliby adres proxy, a więc jeden wspólny limit 300 żądań na minutę. Znaczenie zmiennych `AUTOSCORE_*` opisuje [README serwera](../packages/server/README.md), a `PORT`, `HOST` i `DATABASE_PATH` [README w katalogu głównym](../README.md).

Instalacja usługi i pierwszy start:

```sh
sudo cp /home/autoscore/app/deploy/autoscore.service /etc/systemd/system/autoscore.service
sudo systemctl daemon-reload
sudo -u autoscore bash -c 'cd /home/autoscore/app && CI=true pnpm install --frozen-lockfile'
sudo -u autoscore bash -c 'cd /home/autoscore/app && VITE_API_URL=https://<serwer>-3000.mikrus.cloud VITE_BASE=/ NODE_OPTIONS=--max-old-space-size=512 pnpm --filter @autoscore/web build'
sudo systemctl enable --now autoscore
curl -s 'http://[::1]:3000/health'
journalctl -u autoscore -f
```

Build frontu przed startem jest potrzebny, bo serwer z ustawioną `AUTOSCORE_WEB_DIR` nie wstaje bez `index.html`. W `VITE_API_URL` wpisz ten sam adres co w `AUTOSCORE_PUBLIC_URL`. `/health` odpowiada `{"status":"ok"}`, a `https://<serwer>-3000.mikrus.cloud/` pokazuje ekran logowania. Po zmianie pliku env uruchom `sudo systemctl restart autoscore`. Po zmianie `autoscore.service` w repo skopiuj plik ponownie i wykonaj `sudo systemctl daemon-reload`.

## Sudo dla `autoscore`

`deploy.sh` zatrzymuje i uruchamia usługę przez `sudo -n`. Otwórz regułę przez `sudo visudo -f /etc/sudoers.d/autoscore` i wpisz jedną linię:

```
autoscore ALL=(root) NOPASSWD: /usr/bin/systemctl start autoscore, /usr/bin/systemctl stop autoscore, /usr/bin/systemctl restart autoscore
```

Reguła pozwala dokładnie na te trzy polecenia. Sprawdzenie: `sudo -u autoscore sudo -n systemctl restart autoscore`.

## Cron

Codzienna kopia o 3:15 czasu serwera. Wpisz linię przez `sudo -u autoscore crontab -e`:

```
15 3 * * * /home/autoscore/app/deploy/backup.sh >> /home/autoscore/logs/backup.log 2>&1
```

Kopie trafiają do `/home/autoscore/backups/daily`. Każda przechodzi `PRAGMA integrity_check`, a zostaje 14 najnowszych. Najnowszą kopię pobierzesz na Maca jako root albo użytkownik z grupy `autoscore`, bo katalog domowy `autoscore` jest zamknięty dla innych. Klucz wdrożeniowy tu nie zadziała.

```sh
deploy/pull-backup.sh --ssh <użytkownik>@<host> --port <port> --local-dir <katalog-na-kopie>
```

Codzienne pobieranie na Maca opisuje sekcja [Kopie na Macu](#kopie-na-macu). Cotygodniową wysyłkę mailem opisuje sekcja [Kopia na maila](#kopia-na-maila).

## Kopie na Macu

`pull-backup.sh` pobiera najnowszą kopię z serwera, sprawdza ją przez `PRAGMA integrity_check` i dopiero wtedy zapisuje pod docelową nazwą. Po każdej nowej, poprawnej kopii zostawia lokalnie najnowsze kopie, domyślnie 30. Liczbę zmienisz opcją `--keep <n>` albo zmienną `AUTOSCORE_LOCAL_BACKUP_KEEP`. Na koniec sprawdza wiek najnowszej kopii na serwerze. Gdy ma więcej niż 48 h, cron na serwerze najpewniej przestał działać i skrypt kończy się kodem 3, także gdy ten plik był już pobrany wcześniej.

| Kod | Znaczenie |
|---|---|
| 0 | Kopia pobrana albo już była lokalnie, najnowsza kopia na serwerze ma najwyżej 48 h. |
| 1 | Złe opcje (także `--keep`, które nie jest dodatnią liczbą całkowitą), błąd `ssh` albo `scp`, brak kopii na serwerze albo nieoczekiwana nazwa pliku. |
| 2 | Pobrany plik nie przeszedł `PRAGMA integrity_check` albo nie jest bazą. Nic nie zostaje zapisane ani usunięte. |
| 3 | Najnowsza kopia na serwerze ma więcej niż 48 h. Nowa, poprawna kopia i tak zostaje zapisana. |

Zadanie działa bez człowieka, więc `ssh` i `scp` działają w trybie `BatchMode`. Klucz SSH musi działać bez pytania o hasło, a serwer musi już być w `known_hosts`. Do `known_hosts` trafi po jednym ręcznym połączeniu. Klucz wdrożeniowy tu nie zadziała. Wystarczy zwykłe konto bez roota w grupie `autoscore`, bo skrypt tylko czyta kopie.

Instalacja:

1. Skopiuj wzór do `~/Library/LaunchAgents/`:

   ```sh
   cp deploy/pl.autoscore.pull-backup.plist ~/Library/LaunchAgents/
   ```

2. W skopiowanym pliku zamień znaczniki na wartości. `launchd` nie rozwija `~` ani zmiennych, więc ścieżki muszą być bezwzględne.
   - `__REPO_DIR__`: katalog repo.
   - `__LOG_FILE__`: plik logu, na przykład w `~/Library/Logs/` zapisany pełną ścieżką.
   - `__SSH_TARGET__`: `<użytkownik>@<host>`.
   - `__SSH_PORT__`: `<port>`.
   - `__LOCAL_DIR__`: katalog na kopie.

3. Załaduj zadanie:

   ```sh
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/pl.autoscore.pull-backup.plist
   ```

Zadanie rusza codziennie o 9:00 czasu Maca. Kopia na serwerze powstaje o 3:15 czasu serwera. Gdy Mac śpi o 9:00, `launchd` uruchamia zadanie raz po wybudzeniu. Gdy Mac jest wtedy wyłączony, ten dzień przepada. Limit 48 h przepuszcza jeden pominięty dzień.

Sprawdzenie, czy działa:

```sh
launchctl kickstart -k gui/$(id -u)/pl.autoscore.pull-backup
launchctl print gui/$(id -u)/pl.autoscore.pull-backup
```

W wyniku `launchctl print` szukaj `last exit code`, a szczegóły znajdziesz w pliku logu. Każde uruchomienie zaczyna się w nim linią `pull-backup <czas UTC>`.

Usunięcie:

```sh
launchctl bootout gui/$(id -u)/pl.autoscore.pull-backup
```

## Kopia na maila

`mail-backup.sh` bierze najnowszą kopię z `/home/autoscore/backups/daily`, sprawdza ją przez `PRAGMA integrity_check`, pakuje gzipem i wysyła jako załącznik przez SMTP poleceniem `curl`. Czyta gotową kopię z 3:15, a nie działającą bazę, więc nie zablokuje zapisu rzutki w trakcie gry. W treści maila są data kopii, rozmiar pliku oraz liczba graczy, gier i rzutek.

Połączenie z serwerem SMTP jest zawsze szyfrowane (`smtps://` albo `smtp://` ze STARTTLS). Login i hasło `curl` dostaje na standardowym wejściu, więc nie widać ich na liście procesów.

Instalacja:

1. Utwórz plik z ustawieniami z wzoru i wpisz wartości. Hasło zostaje tylko na serwerze.

   ```sh
   sudo cp /home/autoscore/app/deploy/mail-backup.env.example /etc/autoscore/mail-backup.env
   sudo chown root:autoscore /etc/autoscore/mail-backup.env
   sudo chmod 640 /etc/autoscore/mail-backup.env
   sudo nano /etc/autoscore/mail-backup.env
   ```

   W Gmailu `MAIL_BACKUP_SMTP_URL` to `smtps://smtp.gmail.com:465`, login to pełny adres, a hasło to hasło aplikacji (konto musi mieć weryfikację dwuetapową).

2. Wyślij pierwszy mail ręcznie i sprawdź skrzynkę:

   ```sh
   sudo -u autoscore /home/autoscore/app/deploy/mail-backup.sh
   ```

3. Dopisz linię do crona użytkownika `autoscore` (`sudo crontab -u autoscore -e`). Piątek, 18:00 czasu serwera:

   ```
   0 18 * * 5 /home/autoscore/app/deploy/mail-backup.sh >> /home/autoscore/logs/mail-backup.log 2>&1
   ```

| Kod | Znaczenie |
|---|---|
| 0 | Mail z kopią wysłany. |
| 1 | Brak albo błąd w ustawieniach, brak kopii w katalogu albo `curl` nie wysłał maila. Nic nie wyszło. |
| 2 | Najnowsza kopia nie przeszła `PRAGMA integrity_check` albo nie jest bazą. Wychodzi mail z ostrzeżeniem, bez pliku. |
| 3 | Najnowsza kopia ma więcej niż 48 h, więc codzienny cron najpewniej nie działa. Kopia wychodzi z ostrzeżeniem w temacie. |
| 4 | Kopia po spakowaniu jest większa niż `MAIL_BACKUP_MAX_MB` (domyślnie 17 MB). Wychodzi mail z ostrzeżeniem, bez pliku. |

Gdy serwer nie może połączyć się z SMTP albo logowanie się nie uda (kod 1), mail nie przychodzi wcale. Brak maila w piątek wieczorem oznacza więc, że trzeba zajrzeć do `/home/autoscore/logs/mail-backup.log`.

Kopia zawiera imiona graczy i wszystkie wyniki, a po wysłaniu leży w skrzynce odbiorcy. Wysyłaj ją tylko na własny adres.

Przywracanie z załącznika: rozpakuj plik przez `gunzip`, wgraj go na serwer i wykonaj kroki z sekcji [Przywracanie z kopii](#przywracanie-z-kopii) z tym plikiem jako źródłem.

## Klucz wdrożeniowy

Na Macu wygeneruj osobny klucz tylko do wdrożeń:

```sh
ssh-keygen -t ed25519 -N '' -C autoscore-deploy -f autoscore-deploy
```

Na serwerze dopisz klucz publiczny do `/home/autoscore/.ssh/authorized_keys` (katalog `700`, plik `600`, właściciel `autoscore`) w jednej linii:

```
command="/home/autoscore/app/deploy/deploy.sh",no-pty,no-port-forwarding,no-agent-forwarding,no-X11-forwarding ssh-ed25519 AAAA… autoscore-deploy
```

Ten klucz uruchamia tylko `deploy.sh`. Tekst polecenia z `ssh -p <port> autoscore@<host> <sha>` trafia do skryptu w `SSH_ORIGINAL_COMMAND`, a skrypt przyjmuje wyłącznie pełny SHA.

Sekrety i zmienne GitHuba dla tego klucza opisuje sekcja [Automatyczne wdrożenie](#automatyczne-wdrożenie).

## Automatyczne wdrożenie

Każdy merge do `main` z zielonym CI wdraża dokładnie ten commit, który sprawdziło CI (`.github/workflows/deploy.yml`). Log joba pokazuje wynik `deploy.sh`.

W GitHubie utwórz środowisko `production` (Settings → Environments) i w „Deployment branches and tags” ogranicz je do `main`. Zapisz w nim jako sekrety i zmienne środowiska, nie repozytorium:

- sekret `MIKRUS_SSH_KEY`: klucz prywatny `autoscore-deploy`,
- sekret `MIKRUS_KNOWN_HOSTS`: wynik `ssh-keyscan -p <port> <host>`,
- zmienna `MIKRUS_HOST`: `<host>`,
- zmienna `MIKRUS_SSH_PORT`: `<port>`.

Sekrety repozytorium dostają też workflowy pull requestów z gałęzi tego repozytorium, dlatego wartości leżą tylko w `production`.

`MIKRUS_HOST` musi być adresem SSH osiągalnym po IPv4, bo runnery GitHuba nie mają IPv6. `ssh-keyscan` uruchom z tym samym hostem i portem co w `MIKRUS_HOST` i `MIKRUS_SSH_PORT`. Przed zapisaniem sekretu porównaj odciski. Na Macu:

```sh
ssh-keyscan -p <port> <host> > known_hosts
ssh-keygen -lf known_hosts
```

Na serwerze `ssh-keygen -lf` dla każdego pliku `/etc/ssh/ssh_host_*_key.pub` musi pokazać te same odciski.

Ręczne uruchomienie: Actions → Deploy → Run workflow, tylko z `main`. Wdraża najnowszy commit `main` i nie czeka na CI. Ponowne uruchomienie starszego przebiegu Deploy wdraża ten starszy commit.

Przy błędzie job wypisuje kod wyjścia `deploy.sh` i jego znaczenie (patrz [kody wyjścia](#kody-wyjścia-deploysh)). Szczegóły są w `/home/autoscore/logs/deploy.log`.

Trwający deploy nigdy nie jest przerywany. GitHub trzyma jeden czekający przebieg, a nowszy merge go zastępuje. Ręczny `deploy.sh` w toku kończy job kodem 1 („another deploy is running”). Uruchom wtedy workflow ponownie.

## Przeniesienie bazy

1. Wdróż na serwer ten sam commit z `main`, na którym działa lokalny serwer (`git rev-parse HEAD`). `migrate-db.sh` odmawia, gdy baza na serwerze nie zna którejś migracji z lokalnej bazy.
2. Zatrzymaj lokalny serwer, żeby po kopii nie przybyły nowe rzutki.
3. Przenieś bazę jako `<admin>`. Klucz wdrożeniowy tu nie zadziała, bo uruchamia tylko `deploy.sh`.

```sh
deploy/migrate-db.sh packages/server/autoscore.sqlite --ssh <admin>@<host> --port <port> --remote-db /home/autoscore/data/autoscore.sqlite
```

Skrypt robi kopię przez `sqlite3 .backup`, sprawdza `integrity_check` i liczy wiersze w `players`, `matches`, `throws` i `match_events` lokalnie i po wysłaniu na serwer. Różnica przerywa pracę przed zatrzymaniem usługi. Baza na serwerze z wierszami w tych tabelach wymaga `--force`. Istniejąca baza trafia przed nadpisaniem do `<baza>.before-migrate-<czas UTC>`. Na koniec skrypt uruchamia usługę i czeka do 30 s na `/health`.

Próbę bez serwera zrobisz w trybie lokalnym: `deploy/migrate-db.sh --local packages/server/autoscore.sqlite /tmp/proba.sqlite`.

Od tej chwili źródłem prawdy jest baza na serwerze. Lokalna baza zostaje jako archiwum.

## Test WebSocketa

Zapisz jako `ws-test.mjs` i uruchom przez `AUTOSCORE_PASSWORD='…' node ws-test.mjs <id-gry>`. Node 24 ma globalny `WebSocket`.

```js
const api = 'https://<serwer>-3000.mikrus.cloud';
const response = await fetch(`${api}/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ password: process.env.AUTOSCORE_PASSWORD }),
});
const { token } = await response.json();
const socket = new WebSocket(`${api.replace('https://', 'wss://')}/matches/${process.argv[2]}/live`);
socket.addEventListener('open', () => socket.send(JSON.stringify({ type: 'auth', token })));
socket.addEventListener('message', (event) => console.log(event.data));
socket.addEventListener('close', (event) => console.log('close', event.code, event.reason));
```

Pierwsza wiadomość to `state_updated`. Kod 4401 oznacza zły token, a 4404 nieznaną grę.

## Przywracanie z kopii

```sh
ts=$(date -u +%Y%m%dT%H%M%SZ)
sudo systemctl stop autoscore
sudo -u autoscore mv /home/autoscore/data/autoscore.sqlite "/home/autoscore/data/autoscore.sqlite.old-$ts"
sudo -u autoscore rm -f /home/autoscore/data/autoscore.sqlite-journal
sudo -u autoscore cp /home/autoscore/backups/daily/autoscore-<czas>.sqlite /home/autoscore/data/autoscore.sqlite
sudo systemctl start autoscore
curl -s 'http://[::1]:3000/health'
```

Kopie sprzed wdrożeń leżą w `/home/autoscore/backups/deploy` z krótkim SHA poprzedniego commitu w nazwie. Kopia z nowszymi migracjami nie wystartuje na starszym kodzie.

## Ręczne wdrożenie i rollback

```sh
sudo -u autoscore /home/autoscore/app/deploy/deploy.sh <sha>
```

`<sha>` to pełny SHA commitu z `origin/main`. Skrypt odrzuca brudny katalog z kodem i drugi równoległy deploy. Potem przełącza kod, instaluje zależności i, gdy `AUTOSCORE_WEB_DIR` jest ustawiona, buduje front do `packages/web/dist.new`. Przez cały ten czas działa stara wersja. Nieudany checkout, instalacja albo build kończy wdrożenie przed zatrzymaniem usługi: skrypt przywraca poprzedni commit i zależności, a stara wersja działa dalej. Potem skrypt zatrzymuje usługę i kopiuje bazę do `backups/deploy` (zostaje 14 najnowszych). Kopia przechodzi `PRAGMA integrity_check`, a uszkodzona jest usuwana i przerywa wdrożenie. Następnie skrypt podmienia front: dotychczasowy `dist` zostaje jako `dist.prev`, a `dist.new` staje się `dist`. Na koniec uruchamia usługę i czeka do 30 s na `/health`.

Błąd po zatrzymaniu usługi przywraca poprzedni commit, a gdy kopia powstała, także bazę. Rollback przywraca front z `dist.prev` bez budowania. Buduje go tylko wtedy, gdy przed wdrożeniem nie było `dist`. Bazę po nieudanym wdrożeniu skrypt odkłada jako `<baza>.failed-<czas UTC>`. Log trafia do `/home/autoscore/logs/deploy.log`.

Wdrożenie, które przynosi ten sposób budowania frontu, wykonuje jeszcze stary `deploy.sh` i buduje front prosto do `dist`. Nowy przebieg działa od kolejnego wdrożenia.

Rollback do starszej wersji to wdrożenie starszego SHA z `main`. Gdy nowszy commit dodał migrację, starszy kod nie wystartuje na nowszej bazie i `deploy.sh` wróci do nowszego commitu. Wtedy:

1. Zatrzymaj usługę: `sudo systemctl stop autoscore`.
2. Przywróć kopię z `backups/deploy` zrobioną przed wdrożeniem nowszego commitu (jak w [Przywracanie z kopii](#przywracanie-z-kopii), bez startu usługi).
3. Uruchom `deploy.sh <starszy sha>`. Skrypt uruchomi usługę na starszym kodzie.

Rzutki zapisane od tamtego wdrożenia zostają tylko w odłożonym pliku.

## Przełączenie działającego serwera na front z serwera

Wdrożenie, które przynosi tę zmianę, wykonuje jeszcze stary `deploy.sh`. Skrypt jest już wczytany, gdy `git checkout` go podmienia, więc tym razem front się nie zbuduje. Kolejność:

1. Wdróż ten commit z pustą albo nieobecną `AUTOSCORE_WEB_DIR` w pliku env.
2. Dopisz do pliku env `AUTOSCORE_WEB_DIR` i `AUTOSCORE_PUBLIC_URL`, a `AUTOSCORE_CORS_ORIGIN` ustaw na pustą wartość.
3. Uruchom raz ręcznie `deploy.sh <ten sam sha>`. Ten przebieg buduje front i restartuje usługę.

`AUTOSCORE_WEB_DIR` ustawiona przed krokiem 1 zatrzymuje start nowego serwera (brak `index.html`) i uruchamia rollback.

## Kody wyjścia `deploy.sh`

| Kod | Znaczenie |
|---|---|
| 0 | Wdrożone, `/health` odpowiada 200. |
| 1 | Odrzucone albo błąd przed jakąkolwiek zmianą: zły SHA, commit spoza `origin/main`, brudny katalog, trwający deploy, brak albo zły `AUTOSCORE_PUBLIC_URL` przy ustawionej `AUTOSCORE_WEB_DIR`. |
| 2 | Wdrożenie nie wyszło, rollback się udał. Także nieudany build przed zatrzymaniem usługi, stara wersja działa dalej. |
| 3 | Rollback też nie wyszedł. Usługa może nie działać. |

Przy kodach 2 i 3 skrypt wypisuje ostatnie 50 linii `journalctl -u autoscore`.

## Testy skryptów

Job `deploy-scripts` w CI uruchamia `shellcheck -x deploy/*.sh`, `bash deploy/test-migrate-db.sh`, `bash deploy/test-deploy.sh`, `bash deploy/test-pull-backup.sh` i `bash deploy/test-mail-backup.sh`. Lokalnie, z katalogu głównego repo:

```sh
bash deploy/test-deploy.sh
```

Test potrzebuje tylko `git` i `sqlite3`. Uruchamia `deploy.sh` na tymczasowym klonie z atrapami `systemctl`, `sudo`, `curl` i `pnpm`, więc nie dotyka usługi ani sieci. Sprawdza udane wdrożenie, nieudany build, nieudany start, uszkodzoną bazę i nieudany rollback.

`bash deploy/test-pull-backup.sh` potrzebuje tylko `sqlite3` i `python3`. Udaje serwer lokalnym katalogiem z atrapami `ssh` i `scp`. Sprawdza kody wyjścia i pliki lokalne przy świeżej, starej, uszkodzonej i niebędącej bazą kopii, przycinanie przez `--keep`, błąd `ssh` oraz wzór `launchd`.

`bash deploy/test-mail-backup.sh` potrzebuje tylko `sqlite3` i `gzip`. Podstawia atrapę `curl`, więc nic nie wychodzi z maszyny. Sprawdza argumenty wysyłki, login podany na standardowym wejściu, zawartość załącznika, kody wyjścia przy starej, uszkodzonej i za dużej kopii, błąd `curl` oraz odrzucanie złych ustawień.
