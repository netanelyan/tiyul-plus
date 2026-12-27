#!/usr/bin/env bash
# Puts the two tiyul+ Caddy blocks from this repo on the server, or puts the
# previous ones back. Run by `npm run deploy -- caddy [undo]`, as root.
#
#   bash caddy.sh          apply deploy/Caddyfile.tiyulplus and deploy/db/Caddyfile.tiyulplus-db
#   bash caddy.sh undo     put back the tiyul+ blocks from the newest backup made here
#   bash caddy.sh undo <f> the same, from a specific backup
#
# Other sites live in the same Caddyfile. Only the lines between our own markers
# change, Caddy is reloaded and never restarted, and every other site has to
# answer afterwards as it did before. If any check fails, the file that was there
# before is put back and Caddy is reloaded with it.
#
# Not cutover.sh --now, which also restarts the website, and not db/install.sh,
# which also pulls and restarts the database stack.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
CF=${CADDYFILE:-/etc/caddy/Caddyfile}
LOGS=${CADDY_LOGS:-/var/log/caddy}
NODE=${NODE:-/opt/node24/bin/node}
BACKUPS=$CF.bak-tiyulplus-blocks
MARKS=("tiyul+ website" "tiyul+ database")

work=$(mktemp -d); trap 'rm -rf "$work"' EXIT

case "${1:-apply}" in
  apply) cat "$HERE/Caddyfile.tiyulplus" "$HERE/db/Caddyfile.tiyulplus-db" > "$work/ours" ;;
  undo)
    from=${2:-$(ls -1 "$BACKUPS"-* 2>/dev/null | tail -1)}
    [ -n "$from" ] && [ -f "$from" ] || { echo "no backup to undo to" >&2; exit 1; }
    echo "==> taking the tiyul+ blocks from $from"
    cp "$from" "$work/ours" ;;
  *) echo "usage: caddy.sh [undo [backup]]" >&2; exit 1 ;;
esac

# ---- the new file: our blocks replaced where they stand ---------------------
block() { # <file> <name> - the lines of one block, markers included
  awk -v a="# >>> $2" -v b="# <<< $2" 'index($0,a)==1{on=1} on{print} index($0,b)==1{on=0}' "$1"
}
others() { # <file> - everything that is not ours
  awk 'index($0,"# >>> tiyul+ ")==1{on=1} !on{print} index($0,"# <<< tiyul+ ")==1{on=0}' "$1"
}
cp "$CF" "$work/new"
for m in "${MARKS[@]}"; do
  for f in "$CF" "$work/ours"; do
    [ "$(grep -cF "# >>> $m" "$f")" = 1 ] && [ "$(grep -cF "# <<< $m" "$f")" = 1 ] ||
      { echo "!! expected exactly one '$m' block in $f - nothing was changed" >&2; exit 1; }
  done
  block "$work/ours" "$m" > "$work/block"
  awk -v a="# >>> $m" -v b="# <<< $m" -v f="$work/block" \
    'index($0,a)==1{while((getline l < f)>0) print l; on=1} !on{print} index($0,b)==1{on=0}' "$work/new" > "$work/next"
  mv "$work/next" "$work/new"
done
cmp <(others "$CF") <(others "$work/new") ||
  { echo "!! the change would touch another site's lines - nothing was changed" >&2; exit 1; }
if cmp -s "$CF" "$work/new"; then echo "already in place - nothing to do"; exit 0; fi

# ---- validate ---------------------------------------------------------------
# As root, `caddy validate` creates a missing log file that the caddy user then
# cannot open, and the reload fails (see cutover.sh).
for l in tiyulplus.log tiyulplus-db.log; do
  [ -e "$LOGS/$l" ] || install -o caddy -g caddy -m 644 /dev/null "$LOGS/$l"
done
caddy validate --adapter caddyfile --config "$work/new" > "$work/validate" 2>&1 ||
  { tail -5 "$work/validate" >&2; echo "!! not valid - nothing was changed" >&2; exit 1; }

# ---- how every site on this server answers ----------------------------------
caddy adapt --adapter caddyfile --config "$CF" 2>/dev/null | "$NODE" -e '
  const hosts = new Set();
  const walk = (v) => { if (v && typeof v === "object") for (const [k, x] of Object.entries(v))
    k === "host" && Array.isArray(x) ? x.forEach((h) => hosts.add(h)) : walk(x); };
  walk(JSON.parse(require("fs").readFileSync(0, "utf8")).apps.http.servers);
  for (const h of hosts) if (!h.includes("*")) console.log(h);' > "$work/hosts"
[ -s "$work/hosts" ] || { echo "!! could not list the sites - nothing was changed" >&2; exit 1; }

status() { # <host> - 000 when there is no answer at all
  curl -s -o /dev/null -m 20 -w '%{http_code}' --resolve "$1:443:127.0.0.1" "https://$1/" 2>/dev/null || true
}
declare -A before
while read -r h; do before[$h]=$(status "$h"); done < "$work/hosts"

sites_ok() {
  local h now bad=0
  while read -r h; do
    now=$(status "$h")
    # A site that was down before us stays its owner's business, and is only shown.
    if [ "$now" != "${before[$h]}" ] && [[ ${before[$h]} != 000 && ${before[$h]} != 5* ]]; then
      sleep 3; now=$(status "$h")
      [ "$now" = "${before[$h]}" ] || bad=1
    fi
    echo "  $h: ${before[$h]} -> $now"
  done < "$work/hosts"
  return $bad
}

# The filter is only worth having if it works on this server, with made-up values.
log_ok() { # <host> <log> <path before the value>
  local v="probe$RANDOM$RANDOM$RANDOM"
  curl -s -o /dev/null -m 20 --resolve "$1:443:127.0.0.1" -A "tiyulplus-log-check/$v" \
    -e "https://$1$3$v" "https://$1$3$v" || true
  for _ in 1 2 3 4 5; do
    sleep 1
    tail -n 200 "$LOGS/$2" | grep -F "tiyulplus-log-check/$v" > "$work/line" || continue
    ! sed "s|tiyulplus-log-check/$v||" "$work/line" | grep -qF "$v" && grep -qF '[hidden]' "$work/line" && return 0
    return 1
  done
  return 1
}

# ---- go ---------------------------------------------------------------------
backup=$BACKUPS-$(date +%Y%m%d-%H%M%S)
cp -a "$CF" "$backup"
echo "==> backup: $backup"

put_back() {
  echo "!! $1 - putting the previous file back" >&2
  install -m 644 -o root -g root "$backup" "$CF"
  systemctl reload caddy || echo "!! the reload failed too: journalctl -u caddy -n 100" >&2
  rm -f "$backup" # the same as the live file again; undo must not pick it
  sites_ok || true
  exit 1
}
install -m 644 -o root -g root "$work/new" "$CF"
systemctl reload caddy || put_back "the reload failed"
sleep 2
echo "==> sites, before -> after"
sites_ok || put_back "a site answers differently"
if [ "${1:-apply}" = apply ]; then
  log_ok www.tiyulplus.com tiyulplus.log "/join/" || put_back "the website log still shows an invite code"
  log_ok db.tiyulplus.com tiyulplus-db.log "/log-check?token=" || put_back "the database log still shows a token"
  echo "==> both logs hide codes and tokens"
fi
echo "==> done. To undo: npm run deploy -- caddy undo"
