# Releasing

Run from a clean checkout of `main`. Only committed code is deployed. Each step can
be undone on its own; stop at the first one that fails.

1. **Merge and check.** `git merge --ff-only <release branch>`, `npm ci`, `npm test`,
   `npx tsc --noEmit`, `npm run build`. Then `git push`: it saves the code and
   deploys nothing.
2. **Database**, when the release adds files in `sql/`:
   `npm run deploy -- sql sql/<file>.sql`, then
   `npm run deploy -- sql sql/supabase-check.sql` - nothing should be missing.
   Undo: new tables can stay, the previous code does not read them.
3. **Caddy**, when a Caddyfile here changed: `npm run deploy -- caddy` (below).
   Before the website, so its first requests are already logged by the new rules.
4. **Website:** `npm run deploy`. It builds and smoke-tests on the server, and a
   failure there leaves the live site alone.
   Undo: `npm run deploy -- rollback`.
5. **Look:** `npm run deploy -- status`, open the site on a phone, sign in with the
   link from the email, open a group invite while signed out.

`npm run deploy -- db` is only for changes to the database services themselves. It
pulls and restarts them, so it is not the way to update Caddy.

## The Caddy change

The server's `/etc/caddy/Caddyfile` also holds other sites. `caddy.sh` handles only
the lines between the `# >>> tiyul+` and `# <<< tiyul+` markers, in this order:

1. builds the new file next to the old one, and stops if a line outside our markers
   would change;
2. `caddy validate`;
3. notes how every site on the server answers now;
4. saves `/etc/caddy/Caddyfile.bak-tiyulplus-blocks-<time>`;
5. `systemctl reload caddy`, never a restart: open connections continue;
6. asks every site again, and prints before and after;
7. sends made-up codes to our two hosts and reads the log to see they are hidden.

If the reload fails, a site that worked answers differently, or a made-up code shows
in the log, the saved file is put back and reloaded by the script itself.

**Undo later:** `npm run deploy -- caddy undo` puts our blocks from the newest backup
into the current file, so changes made since to the other sites are kept. Running it
twice redoes the change. By hand, on the server:

    cp -a /etc/caddy/Caddyfile.bak-tiyulplus-blocks-<time> /etc/caddy/Caddyfile
    caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile
    systemctl reload caddy

That restores the whole file, the other sites' lines included.

## What our logs keep

Time, address, status, duration, size and IP, for 14 days. Invite and share codes,
sign-in tokens and newsletter tokens are written as `[hidden]`, and the `Location`
header is left out because the sign-in redirect carries the session in it. One line is
outside our blocks: when a service behind Caddy is down, Caddy writes the failure, with
the full address, to its general log (`journalctl -u caddy`), which all sites share.
