#!/usr/bin/env bash
# Helpers for deploy.sh, backup.sh, pull-backup.sh and mail-backup.sh. Sourced,
# so it sets no shell options.

# Prints the value of KEY from a systemd env file, or nothing when KEY is
# missing. The file is never sourced, because the password may contain shell
# characters.
env_file_value() {
  local file="$1" key="$2" line value found=""
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line#"${line%%[![:space:]]*}"}"
    case "$line" in
      '' | '#'* | ';'*) continue ;;
    esac
    if [ "${line%%=*}" = "$key" ] && [ "$line" != "$key" ]; then
      value="${line#*=}"
      if [ "${#value}" -ge 2 ]; then
        case "$value" in
          \"*\" | \'*\') value="${value:1:${#value}-2}" ;;
        esac
      fi
      # systemd keeps the last assignment, so this does too.
      found="$value"
    fi
  done < "$file"
  printf '%s' "$found"
}

utc_stamp() {
  date -u +%Y%m%dT%H%M%SZ
}

# Days since 1970-01-01 for a Gregorian date (days_from_civil). Plain
# arithmetic works the same on GNU and BSD, unlike the flags of date.
days_from_civil() {
  local y="$1" m="$2" d="$3" era yoe doy doe
  if [ "$m" -le 2 ]; then
    y=$((y - 1))
    doy=$(((153 * (m + 9) + 2) / 5 + d - 1))
  else
    doy=$(((153 * (m - 3) + 2) / 5 + d - 1))
  fi
  era=$((y / 400))
  yoe=$((y - era * 400))
  doe=$((yoe * 365 + yoe / 4 - yoe / 100 + doy))
  echo $((era * 146097 + doe - 719468))
}

# Epoch seconds for a stamp like 20261115T031500Z. 10# keeps fields such as 08
# and 09 from being read as invalid octal.
stamp_epoch() {
  local s="$1" days
  days=$(days_from_civil "$((10#${s:0:4}))" "$((10#${s:4:2}))" "$((10#${s:6:2}))")
  echo $((days * 86400 + 10#${s:9:2} * 3600 + 10#${s:11:2} * 60 + 10#${s:13:2}))
}

# Keeps the newest files by name. The names start with a UTC timestamp, so
# byte order is time order.
prune_backups() {
  local dir="$1" keep="$2" LC_ALL=C
  local files=("$dir"/autoscore-*.sqlite)
  [ -e "${files[0]}" ] || return 0
  local count="${#files[@]}" i
  for ((i = 0; i < count - keep; i++)); do
    rm -f -- "${files[i]}"
    echo "removed old backup ${files[i]}"
  done
}

# Copies DB to FILE and checks the copy. .backup copies a consistent state
# even while the server writes. A broken copy is deleted, so it never pushes a
# good one out of the rotation and is never restored.
backup_database() {
  local db="$1" file="$2" result
  if ! result=$(sqlite3 "$db" ".backup '$file'" 2>&1); then
    rm -f -- "$file"
    echo "backup of $db failed:" >&2
    echo "$result" >&2
    return 1
  fi
  result=$(sqlite3 "$file" 'PRAGMA integrity_check;' 2>&1) || true
  if [ "$result" != "ok" ]; then
    rm -f -- "$file"
    echo "integrity check failed for the copy of $db:" >&2
    echo "$result" >&2
    return 1
  fi
}
