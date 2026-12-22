#!/usr/bin/env bash
# Mails the newest daily backup as a gzip attachment, run by cron as the
# autoscore user. It reads a finished copy and never the live database, so it
# cannot block a write during a game.
#
# Exit codes: 0 sent, 1 configuration or sending error, 2 the copy failed the
# integrity check, 3 the copy is older than 48 h, 4 the copy is too large to
# attach. With 2 and 4 a notice goes out without the file, with 3 the file
# goes out with a warning.
set -euo pipefail

# shellcheck source=deploy/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

max_age_hours=48
mail_env="${AUTOSCORE_MAIL_ENV_FILE:-/etc/autoscore/mail-backup.env}"
backup_dir="${AUTOSCORE_BACKUP_DIR:-/home/autoscore/backups}/daily"

die() {
  echo "$*" >&2
  exit 1
}

# An address goes into the envelope and into a header, so it must be one bare
# address: no spaces, no list, no angle brackets.
check_address() {
  local key="$1" value="$2"
  case "$value" in
    '' | *[[:space:]\<\>,\;\"\\]*) die "$key must be one e-mail address, got: $value" ;;
    *@*) ;;
    *) die "$key must be one e-mail address, got: $value" ;;
  esac
}

# Escapes a value for a double-quoted string in a curl config file.
curl_quote() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  printf '%s' "$s"
}

# 1234567 -> 1,1 (megabytes with a decimal comma, as the mail is in Polish).
megabytes() {
  printf '%d,%d' "$(($1 / 1048576))" "$(($1 % 1048576 * 10 / 1048576))"
}

# Rows in a table of the copy, or "?" when the table cannot be read.
count_rows() {
  sqlite3 -readonly "$file" "SELECT count(*) FROM $1;" 2> /dev/null || printf '?'
}

# Sends one mail: subject, file with the text, optional attachment. The login
# goes to curl on stdin, because arguments show up in the process list.
send_mail() {
  local subject="$1" text_file="$2" attachment="${3:-}"
  local args=(
    --silent --show-error --ssl-reqd --connect-timeout 30 --max-time 600
    --url "$smtp_url" --mail-from "$from" --mail-rcpt "$to"
    -H "From: AUTO Score <$from>"
    -H "To: <$to>"
    -H "Subject: $subject"
    -H "Date: $(LC_ALL=C date -u '+%a, %d %b %Y %H:%M:%S +0000')"
    -F "=<\"$(curl_quote "$text_file")\";type=text/plain; charset=utf-8;encoder=quoted-printable"
  )
  if [ -n "$attachment" ]; then
    args+=(-F "=@\"$(curl_quote "$attachment")\";type=application/gzip;encoder=base64")
  fi
  printf 'user = "%s"\n' "$(curl_quote "$smtp_user:$smtp_password")" |
    curl "${args[@]}" --config - ||
    die "sending the mail to $to failed"
}

echo "mail-backup $(date -u +%Y-%m-%dT%H:%M:%SZ)"

[ -r "$mail_env" ] || die "cannot read $mail_env"
smtp_url=$(env_file_value "$mail_env" MAIL_BACKUP_SMTP_URL)
smtp_user=$(env_file_value "$mail_env" MAIL_BACKUP_SMTP_USER)
smtp_password=$(env_file_value "$mail_env" MAIL_BACKUP_SMTP_PASSWORD)
from=$(env_file_value "$mail_env" MAIL_BACKUP_FROM)
to=$(env_file_value "$mail_env" MAIL_BACKUP_TO)
max_mb=$(env_file_value "$mail_env" MAIL_BACKUP_MAX_MB)

case "$smtp_url" in
  *[[:space:]]*) die "MAIL_BACKUP_SMTP_URL must not contain spaces" ;;
  smtp://?* | smtps://?*) ;;
  *) die "MAIL_BACKUP_SMTP_URL must start with smtp:// or smtps://, got: ${smtp_url:-nothing}" ;;
esac
[ -n "$smtp_user" ] || die "MAIL_BACKUP_SMTP_USER is not set in $mail_env"
case "$smtp_user" in
  *:*) die "MAIL_BACKUP_SMTP_USER must not contain a colon" ;;
esac
[ -n "$smtp_password" ] || die "MAIL_BACKUP_SMTP_PASSWORD is not set in $mail_env"
from="${from:-$smtp_user}"
check_address MAIL_BACKUP_FROM "$from"
check_address MAIL_BACKUP_TO "$to"
max_mb="${max_mb:-17}"
case "$max_mb" in
  *[!0-9]*) die "MAIL_BACKUP_MAX_MB must be a positive integer, got: $max_mb" ;;
esac
max_mb=$((10#$max_mb))
[ "$max_mb" -gt 0 ] || die "MAIL_BACKUP_MAX_MB must be a positive integer, got: 0"

# The names start with a UTC timestamp, so the last one in byte order is the
# newest.
newest_backup() {
  local LC_ALL=C
  local files=("$backup_dir"/autoscore-*.sqlite)
  [ -e "${files[0]}" ] || return 0
  printf '%s' "${files[${#files[@]} - 1]}"
}
file=$(newest_backup)
[ -n "$file" ] || die "no autoscore-*.sqlite in $backup_dir"
name="${file##*/}"
case "$name" in
  autoscore-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z.sqlite) ;;
  *) die "unexpected backup file name: $name" ;;
esac
stamp="${name#autoscore-}"
stamp="${stamp%.sqlite}"
day="${stamp:0:4}-${stamp:4:2}-${stamp:6:2}"
taken="$day ${stamp:9:2}:${stamp:11:2} UTC"

work=$(mktemp -d "${TMPDIR:-/tmp}/mail-backup.XXXXXX")
trap 'rm -rf -- "$work"' EXIT
text="$work/text.txt"

# A file that is not a database makes sqlite3 itself fail. That is a failed
# check too, not a set -e exit.
result=$(sqlite3 -readonly "$file" 'PRAGMA integrity_check;' 2>&1) || true
if [ "$result" != "ok" ]; then
  echo "integrity check failed for $file:" >&2
  echo "$result" >&2
  cat > "$text" <<EOF
Najnowsza kopia bazy AUTO Score na serwerze jest uszkodzona, więc ten mail nie ma załącznika.

Plik na serwerze: $file
Kopia z: $taken
Wynik PRAGMA integrity_check:
$result

Sprawdź bazę i log /home/autoscore/logs/backup.log na serwerze.
EOF
  send_mail "AUTO Score: kopia bazy $day USZKODZONA, bez pliku" "$text"
  echo "sent a notice to $to: the copy is broken"
  exit 2
fi

raw_bytes=$(($(wc -c < "$file")))
packed="$work/$name.gz"
gzip -9 -c -- "$file" > "$packed"
packed_bytes=$(($(wc -c < "$packed")))

if [ "$packed_bytes" -gt $((max_mb * 1048576)) ]; then
  echo "$name.gz has $packed_bytes bytes, more than $max_mb MB" >&2
  cat > "$text" <<EOF
Kopia bazy AUTO Score jest za duża na załącznik, więc ten mail jej nie zawiera.

Plik na serwerze: $file
Kopia z: $taken
Rozmiar po spakowaniu: $(megabytes "$packed_bytes") MB, limit: $max_mb MB (MAIL_BACKUP_MAX_MB)

Pobierz kopię przez deploy/pull-backup.sh albo podnieś limit, jeśli Twoja poczta przyjmuje większe załączniki.
EOF
  send_mail "AUTO Score: kopia bazy $day BEZ pliku (limit rozmiaru)" "$text"
  echo "sent a notice to $to: the copy is too large"
  exit 4
fi

subject="AUTO Score: kopia bazy $day"
warning=""
age=$(($(date -u +%s) - $(stamp_epoch "$stamp")))
# A stamp in the future means clock skew, so it counts as fresh.
if [ "$age" -gt $((max_age_hours * 3600)) ]; then
  echo "newest backup $name is $((age / 3600)) h old, more than $max_age_hours h" >&2
  subject="$subject (UWAGA: stara kopia)"
  warning="UWAGA: ta kopia ma $((age / 3600)) h, czyli więcej niż $max_age_hours h. Codzienna kopia na serwerze najpewniej przestała działać. Sprawdź crona i log /home/autoscore/logs/backup.log.

"
fi

# The Polish quotation marks are part of the text.
# shellcheck disable=SC1111
cat > "$text" <<EOF
${warning}Kopia bazy AUTO Score w załączniku.

Kopia z: $taken
Plik: $name.gz ($(megabytes "$packed_bytes") MB, po rozpakowaniu $(megabytes "$raw_bytes") MB)
Gracze: $(count_rows players)
Gry: $(count_rows matches)
Rzutki: $(count_rows throws)
PRAGMA integrity_check: ok

Przywracanie: rozpakuj plik (gunzip $name.gz) i wykonaj kroki z deploy/README.md, sekcja „Przywracanie z kopii”.
EOF
send_mail "$subject" "$text" "$packed"
echo "sent $name.gz ($packed_bytes bytes) to $to"

if [ -n "$warning" ]; then
  exit 3
fi
