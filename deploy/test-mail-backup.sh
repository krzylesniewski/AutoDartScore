#!/usr/bin/env bash
# Dry run of mail-backup.sh against a temporary backup directory, with a stub
# for curl, so nothing leaves the machine. Needs only sqlite3 and gzip and
# runs on macOS and Linux.
set -euo pipefail

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mail="$repo/deploy/mail-backup.sh"
work=$(mktemp -d "${TMPDIR:-/tmp}/test-mail-backup.XXXXXX")
trap 'rm -rf -- "$work"' EXIT

unset AUTOSCORE_MAIL_ENV_FILE AUTOSCORE_BACKUP_DIR

bin="$work/bin"
mkdir "$bin"

# Records every call: arguments one per line, stdin (the login), and copies of
# the text and the attachment, because the script deletes both when it exits.
cat > "$bin/curl" <<'EOF'
#!/bin/sh
n=$(($(cat "$STUB_DIR/calls" 2> /dev/null || echo 0) + 1))
echo "$n" > "$STUB_DIR/calls"
cat > "$STUB_DIR/config.$n"
: > "$STUB_DIR/args.$n"
for arg in "$@"; do
  printf '%s\n' "$arg" >> "$STUB_DIR/args.$n"
  case "$arg" in
    '=<"'*)
      path=${arg#'=<"'}
      cp "${path%%\"*}" "$STUB_DIR/text.$n"
      ;;
    '=@"'*)
      path=${arg#'=@"'}
      cp "${path%%\"*}" "$STUB_DIR/attachment.$n"
      ;;
  esac
done
if [ -e "$STUB_DIR/curl-fails" ]; then
  echo "curl: (67) Login denied" >&2
  exit 67
fi
EOF
chmod +x "$bin"/*

passed=0
failed=0
scenario=0
name=""
dir=""
daily=""
stub=""
code=0

setup() {
  scenario=$((scenario + 1))
  name="$1"
  dir="$work/$scenario"
  daily="$dir/backups/daily"
  stub="$dir/stub"
  mkdir -p "$daily" "$stub" "$dir/tmp"
  : > "$dir/out.log"
  : > "$dir/err.log"
  cat > "$dir/mail.env" <<'EOF'
# comment
MAIL_BACKUP_SMTP_URL=smtps://smtp.example.com:465
MAIL_BACKUP_SMTP_USER=sender@example.com
MAIL_BACKUP_SMTP_PASSWORD=secret
MAIL_BACKUP_TO=owner@example.com
EOF
}

pass() {
  passed=$((passed + 1))
  echo "ok $scenario: $name"
}

fail() {
  failed=$((failed + 1))
  echo "FAIL $scenario: $name: $1"
  sed 's/^/    /' "$dir/out.log" "$dir/err.log"
}

run_mail() {
  code=0
  PATH="$bin:$PATH" STUB_DIR="$stub" TMPDIR="$dir/tmp" \
    AUTOSCORE_MAIL_ENV_FILE="$dir/mail.env" AUTOSCORE_BACKUP_DIR="$dir/backups" \
    bash "$mail" > "$dir/out.log" 2> "$dir/err.log" || code=$?
}

# The env file keeps the last assignment of a key, so a new line overrides.
set_key() {
  printf '%s\n' "$1" >> "$dir/mail.env"
}

drop_key() {
  grep -v "^$1=" "$dir/mail.env" > "$dir/mail.env.new"
  mv -- "$dir/mail.env.new" "$dir/mail.env"
}

stamp_at() {
  date -u -d "@$1" +%Y%m%dT%H%M%SZ 2> /dev/null || date -u -r "$1" +%Y%m%dT%H%M%SZ
}

# Backup file name stamped the given number of hours before now.
backup_name() {
  echo "autoscore-$(stamp_at $(($(date -u +%s) - $1 * 3600))).sqlite"
}

# 2026-12-25 for autoscore-20261225T021500Z.sqlite.
day_of() {
  local s="${1#autoscore-}"
  echo "${s:0:4}-${s:4:2}-${s:6:2}"
}

good_db() {
  sqlite3 "$1" "CREATE TABLE throws (id integer PRIMARY KEY, segment integer NOT NULL);
INSERT INTO throws (segment) VALUES (20), (5), (1);"
}

# The file opens but fails integrity_check. Some builds of the sqlite3 shell,
# such as Ubuntu's, start in defensive mode, which forbids writing the schema.
corrupt_db() {
  sqlite3 -cmd '.dbconfig defensive off' "$1" "CREATE TABLE t (x, y);
CREATE INDEX i ON t (x);
WITH RECURSIVE n (v) AS (SELECT 1 UNION ALL SELECT v + 1 FROM n WHERE v < 300)
INSERT INTO t SELECT v, 300 - v FROM n;
PRAGMA writable_schema = ON;
UPDATE sqlite_schema SET sql = 'CREATE INDEX i ON t (y)' WHERE name = 'i';" > /dev/null
}

calls() {
  cat "$stub/calls" 2> /dev/null || echo 0
}

# True when the first curl call got exactly this argument.
has_arg() {
  grep -Fxq -- "$1" "$stub/args.1"
}

tmp_is_empty() {
  [ -z "$(ls -A "$dir/tmp")" ]
}

setup "fresh copy is sent"
file=$(backup_name 15)
good_db "$daily/$file"
run_mail
if [ "$code" != 0 ]; then
  fail "exited $code"
elif [ "$(calls)" != 1 ]; then
  fail "curl ran $(calls) times, expected 1"
elif ! has_arg --ssl-reqd; then
  fail "curl ran without --ssl-reqd"
elif ! has_arg smtps://smtp.example.com:465; then
  fail "wrong server"
elif [ "$(grep -A1 -Fx -- --mail-from "$stub/args.1" | tail -1)" != sender@example.com ]; then
  fail "wrong envelope sender"
elif [ "$(grep -A1 -Fx -- --mail-rcpt "$stub/args.1" | tail -1)" != owner@example.com ]; then
  fail "wrong envelope recipient"
elif ! has_arg "From: AUTO Score <sender@example.com>" || ! has_arg "To: <owner@example.com>"; then
  fail "wrong From or To header"
elif ! has_arg "Subject: AUTO Score: kopia bazy $(day_of "$file")"; then
  fail "wrong subject"
elif [ "$(cat "$stub/config.1")" != 'user = "sender@example.com:secret"' ]; then
  fail "wrong login on stdin: $(cat "$stub/config.1")"
elif grep -q secret "$stub/args.1"; then
  fail "the password is in the arguments"
elif ! grep -Fq "$file.gz\";type=application/gzip;encoder=base64" "$stub/args.1"; then
  fail "the attachment is not named $file.gz"
elif ! gzip -dc "$stub/attachment.1" > "$dir/unpacked.sqlite"; then
  fail "the attachment is not gzip"
elif [ "$(sqlite3 "$dir/unpacked.sqlite" 'SELECT count(*) FROM throws;')" != 3 ]; then
  fail "the unpacked attachment is not the copy"
elif ! grep -q "^Rzutki: 3$" "$stub/text.1"; then
  fail "the text does not count the throws"
elif ! grep -q "^Gracze: ?$" "$stub/text.1"; then
  fail "a missing table is not shown as ?"
elif ! tmp_is_empty; then
  fail "temporary files were left behind"
else
  pass
fi

setup "newest of several copies"
good_db "$daily/$(backup_name 63)"
good_db "$daily/$(backup_name 39)"
file=$(backup_name 15)
good_db "$daily/$file"
sqlite3 "$daily/$file" "INSERT INTO throws (segment) VALUES (19);"
run_mail
if [ "$code" != 0 ]; then
  fail "exited $code"
elif ! grep -q "^Rzutki: 4$" "$stub/text.1"; then
  fail "the text is not about the newest copy"
elif ! grep -Fq "$file.gz" "$stub/args.1"; then
  fail "the attachment is not the newest copy"
else
  pass
fi

setup "password with a quote and a backslash"
good_db "$daily/$(backup_name 15)"
set_key 'MAIL_BACKUP_SMTP_PASSWORD=pa\ss"word'
run_mail
if [ "$code" != 0 ]; then
  fail "exited $code"
elif [ "$(cat "$stub/config.1")" != 'user = "sender@example.com:pa\\ss\"word"' ]; then
  fail "wrong login on stdin: $(cat "$stub/config.1")"
else
  pass
fi

setup "sender apart from the login"
good_db "$daily/$(backup_name 15)"
set_key 'MAIL_BACKUP_FROM=backup@example.com'
run_mail
if [ "$code" != 0 ]; then
  fail "exited $code"
elif [ "$(grep -A1 -Fx -- --mail-from "$stub/args.1" | tail -1)" != backup@example.com ]; then
  fail "wrong envelope sender"
elif ! has_arg "From: AUTO Score <backup@example.com>"; then
  fail "wrong From header"
elif [ "$(cat "$stub/config.1")" != 'user = "sender@example.com:secret"' ]; then
  fail "the login changed"
else
  pass
fi

setup "copy 49 h old"
file=$(backup_name 49)
good_db "$daily/$file"
run_mail
if [ "$code" != 3 ]; then
  fail "exited $code, expected 3"
elif [ "$(calls)" != 1 ] || [ ! -e "$stub/attachment.1" ]; then
  fail "the copy was not sent"
elif ! has_arg "Subject: AUTO Score: kopia bazy $(day_of "$file") (UWAGA: stara kopia)"; then
  fail "the subject does not warn"
elif ! grep -q "^UWAGA: ta kopia ma 49 h" "$stub/text.1"; then
  fail "the text does not warn"
else
  pass
fi

setup "copy 47 h old"
good_db "$daily/$(backup_name 47)"
run_mail
if [ "$code" != 0 ]; then
  fail "exited $code"
elif grep -q UWAGA "$stub/args.1" "$stub/text.1"; then
  fail "a fresh copy got a warning"
else
  pass
fi

setup "corrupt copy"
file=$(backup_name 15)
corrupt_db "$daily/$file"
run_mail
if [ "$code" != 2 ]; then
  fail "exited $code, expected 2"
elif [ "$(calls)" != 1 ]; then
  fail "curl ran $(calls) times, expected 1 notice"
elif [ -e "$stub/attachment.1" ]; then
  fail "a broken copy was attached"
elif ! has_arg "Subject: AUTO Score: kopia bazy $(day_of "$file") USZKODZONA, bez pliku"; then
  fail "wrong subject"
elif ! tmp_is_empty; then
  fail "temporary files were left behind"
else
  pass
fi

setup "copy is not a database"
echo "not a database" > "$daily/$(backup_name 15)"
run_mail
if [ "$code" != 2 ]; then
  fail "exited $code, expected 2"
elif [ "$(calls)" != 1 ] || [ -e "$stub/attachment.1" ]; then
  fail "expected one notice without a file"
else
  pass
fi

setup "copy too large to attach"
file=$(backup_name 15)
good_db "$daily/$file"
sqlite3 "$daily/$file" "CREATE TABLE blobs (data blob); INSERT INTO blobs VALUES (randomblob(2500000));"
set_key 'MAIL_BACKUP_MAX_MB=1'
run_mail
if [ "$code" != 4 ]; then
  fail "exited $code, expected 4"
elif [ "$(calls)" != 1 ] || [ -e "$stub/attachment.1" ]; then
  fail "expected one notice without a file"
elif ! has_arg "Subject: AUTO Score: kopia bazy $(day_of "$file") BEZ pliku (limit rozmiaru)"; then
  fail "wrong subject"
elif ! grep -q "limit: 1 MB" "$stub/text.1"; then
  fail "the text does not name the limit"
elif ! tmp_is_empty; then
  fail "temporary files were left behind"
else
  pass
fi

setup "no copies on the server"
run_mail
if [ "$code" != 1 ]; then
  fail "exited $code, expected 1"
elif [ "$(calls)" != 0 ]; then
  fail "curl ran"
else
  pass
fi

setup "unexpected file name"
good_db "$daily/autoscore-latest.sqlite"
run_mail
if [ "$code" != 1 ]; then
  fail "exited $code, expected 1"
elif [ "$(calls)" != 0 ]; then
  fail "curl ran"
else
  pass
fi

setup "curl fails"
good_db "$daily/$(backup_name 15)"
touch "$stub/curl-fails"
run_mail
if [ "$code" != 1 ]; then
  fail "exited $code, expected 1"
elif ! grep -q "sending the mail to owner@example.com failed" "$dir/err.log"; then
  fail "stderr does not say that sending failed"
elif grep -q "^sent " "$dir/out.log"; then
  fail "the log claims the mail was sent"
elif ! tmp_is_empty; then
  fail "temporary files were left behind"
else
  pass
fi

setup "no settings file"
good_db "$daily/$(backup_name 15)"
rm -- "$dir/mail.env"
run_mail
if [ "$code" != 1 ]; then
  fail "exited $code, expected 1"
elif [ "$(calls)" != 0 ]; then
  fail "curl ran"
else
  pass
fi

# Each bad setting stops the run before curl. "-KEY" drops the key.
for bad in \
  "-MAIL_BACKUP_SMTP_URL" \
  "MAIL_BACKUP_SMTP_URL=http://smtp.example.com" \
  "MAIL_BACKUP_SMTP_URL=smtp://" \
  "-MAIL_BACKUP_SMTP_USER" \
  "MAIL_BACKUP_SMTP_USER=sender:x@example.com" \
  "-MAIL_BACKUP_SMTP_PASSWORD" \
  "-MAIL_BACKUP_TO" \
  "MAIL_BACKUP_TO=owner" \
  "MAIL_BACKUP_TO=owner@example.com, other@example.com" \
  "MAIL_BACKUP_TO=owner@example.com,other@example.com" \
  "MAIL_BACKUP_TO=<owner@example.com>" \
  "MAIL_BACKUP_FROM=AUTO Score <backup@example.com>" \
  "MAIL_BACKUP_MAX_MB=0" \
  "MAIL_BACKUP_MAX_MB=x"; do
  setup "bad setting: $bad"
  good_db "$daily/$(backup_name 15)"
  case "$bad" in
    -*) drop_key "${bad#-}" ;;
    *) set_key "$bad" ;;
  esac
  run_mail
  if [ "$code" != 1 ]; then
    fail "exited $code, expected 1"
  elif [ "$(calls)" != 0 ]; then
    fail "curl ran"
  elif ! grep -q "MAIL_BACKUP_" "$dir/err.log"; then
    fail "stderr does not name the setting"
  else
    pass
  fi
done

if [ "$failed" -gt 0 ]; then
  echo "$passed passed, $failed failed"
  exit 1
fi
echo "$passed passed"
