# Deploy YOU privately with Tailscale

Use this guide for one owner, a Windows laptop and a phone. It assumes a dedicated Debian or Ubuntu server with systemd, SSH access, Node.js 24 and native PostgreSQL. No Docker or public web host is required. The laptop can keep its original database and development setup.

```text
Laptop or phone on Tailscale
  └── HTTPS on your server's .ts.net name, port 443
       └── Tailscale Serve → YOU on 127.0.0.1:3000
            └── PostgreSQL on 127.0.0.1:5432
```

**Choose one place for real check-ins.** After you move, use the same HTTPS address on both devices. Your Windows copy remains usable but the two databases do not synchronize. Keep the original copy untouched during the move. Stop at any failed command, especially a backup or verification failure.

## 1. Try the installable app locally

From PowerShell in the project folder, leave the usual `npm.cmd run dev` session on [port 5173](http://127.0.0.1:5173/) alone. In a second window run

```powershell
npm.cmd run build
npm.cmd run test:production
npm.cmd start
```

Open [the local production build](http://127.0.0.1:3000/) and look under **Settings → Install YOU**. Both local servers use your existing PostgreSQL settings. Edits here affect the same tracker. Press Ctrl+C in the second window to stop the production server. The development server skips service worker registration. An installation from the local address stays tied to that computer. Install from the private HTTPS address later for server use.

## 2. Prepare the server and private access

Install [Tailscale](https://tailscale.com/download) on all three devices and sign in. Keep your laptop and phone as personal, untagged devices. Install a supported [Node.js 24 release](https://nodejs.org/en/download) with npm system-wide. The service files expect `/usr/bin/node`. If your executable is elsewhere, update both service files and the database commands below. A Node installation inside a user's home directory will be inaccessible to the services.

On the server run

```bash
sudo apt update
sudo apt install postgresql
sudo systemctl enable --now postgresql tailscaled
sudo tailscale up
tailscale status
tailscale ip -4
sudo tailscale serve status
sudo tailscale funnel status
/usr/bin/node --version
npm --version
```

Skip `tailscale up` if already joined. Use an unused HTTPS root on port 443. If another service already owns it, use a separate machine or resolve the conflict first. Keep Funnel disabled for this address. Never forward ports 3000, 5173 or 5432 on the router or open them in an inbound firewall rule.

In the [Tailscale admin console](https://login.tailscale.com/admin/machines), copy the server's full MagicDNS name and your exact user login. Enable [HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates) if prompted. Choose a neutral machine name because public certificate logs can include it. The site itself stays private.

### Limit who can connect

In the tailnet access policy, grant only your account TCP 443 to the server. Merge the following example into the existing `grants` list, replacing the email and server Tailscale IP. Keep a working administration path such as SSH.

```json
{
  "grants": [
    { "src": ["alice@example.com"], "dst": ["100.101.102.103"], "ip": ["tcp:443"] }
  ]
}
```

Review all existing rules. A broad allow rule still grants access even after you add a narrower grant. Check that your intended devices are allowed and other users are denied before continuing. See [Tailscale grants](https://tailscale.com/docs/features/access-control/grants) and [default access policy](https://tailscale.com/docs/features/access-control/acls).

The Node server checks the HTTPS host and the exact `Tailscale-User-Login` that [Serve supplies](https://tailscale.com/docs/features/tailscale-serve). There is no separate YOU password. A tagged client lacks the required user identity. Run this on a server you control with trusted local users and processes, since a local program could imitate proxy headers. Keep Tailscale Serve as the direct proxy. Lock your devices and revoke lost devices promptly.

## 3. Build and transfer a release

In Windows PowerShell, substitute your SSH username and the server's full name. Use the same window for the later export. A fresh checkout needs `npm.cmd ci` first. The archive includes the runtime, the compiled PWA and the service templates. It excludes database credentials, backups and Windows dependencies.

```powershell
$server = 'admin@myserver.example.ts.net'
npm.cmd run release
if ($LASTEXITCODE) { throw 'Release checks or packaging failed' }
$release = Join-Path $PWD 'release\you-release.tar.gz'
scp $release "${server}:you-release.tar.gz"
```

On the Linux server, create a dedicated account and private configuration directory once.

```bash
sudo useradd --system --user-group --home-dir /var/lib/you-tracker --shell /usr/sbin/nologin you-tracker
sudo install -d -m 0750 -o root -g you-tracker /etc/you-tracker
sudo install -d -m 0700 -o you-tracker -g you-tracker /var/lib/you-tracker
sudo install -d -m 0755 /opt/you-releases
```

Stage each release in a fresh directory as your regular SSH user. Keep this server shell open so the `release` variable remains available.

```bash
stage=$(mktemp -d)
release="/opt/you-releases/$(date -u +%Y%m%d-%H%M%S)"
tar -xzf "$HOME/you-release.tar.gz" -C "$stage"
(cd "$stage" && npm ci --omit=dev --ignore-scripts)
sudo cp -a "$stage" "$release"
sudo chown -R root:you-tracker "$release"
sudo chmod -R u=rwX,g=rX,o= "$release"
sudo -u you-tracker /usr/bin/node --input-type=module -e "import('$release/server/production.js').then(m => m.productionServer({site:null}).close())"
```

After the check succeeds, link the first release. Keep secrets outside this directory.

```bash
sudo ln -s "$release" /opt/you-tracker
```

## 4. Configure PostgreSQL and the site

Start with a new database. The following commands are for first setup only. Use a unique password from a password manager. Keep the database bound to loopback.

```bash
sudo -u postgres createuser --pwprompt you_app
sudo -u postgres createuser --pwprompt you_runtime
sudo -u postgres createdb --owner=you_app you_tracker
sudo -u postgres psql -c 'SHOW listen_addresses;'
sudo touch /etc/you-tracker/{database,serve}.env
(umask 077 && touch "$HOME/you-owner.env")
sudo chown root:you-tracker /etc/you-tracker/database.env
sudo chmod 0640 /etc/you-tracker/database.env
sudo chmod 0600 /etc/you-tracker/serve.env
sudoedit /etc/you-tracker/database.env
```

Use the restricted login in `database.env`. Also configure `$HOME/you-owner.env` as your deployment user with the same format and the `you_app` login and its own password. For an upgrade from the owner-only installation, move the previous credentials into this private file and provision the restricted login before migrating. Replace the placeholder with the URL-encoded password. A random 64-character hexadecimal password needs no encoding. Avoid query parameters and keep credentials out of your shell history.

```dotenv
YOU_DATABASE_URL=postgresql://you_runtime:ENCODED_PASSWORD@127.0.0.1:5432/you_tracker
```

Run `sudoedit /etc/you-tracker/serve.env`. Replace both examples. Use lowercase HTTPS with the exact full server name, no trailing dot, slash, path or port. The service refuses to start without both values.

```dotenv
YOU_ORIGIN=https://myserver.example.ts.net
YOU_TAILSCALE_LOGIN=alice@example.com
```

If you change the backend port, set `YOU_PORT` here and match it in the Serve command. The laptop's `native.env` stays on the laptop. For an external PostgreSQL server see [database connection and migration](DATABASE_MIGRATION.md).

## 5. Move and verify your actual tracker

Finish saving changes and close the local tracker tabs. Keep Windows PostgreSQL running. In your project PowerShell window, export the **full** database backup, including all relational tracker tables and versioned goal definitions. The file includes journal entries and undelivered letters in plain text. Use a private directory and encrypted storage.

```powershell
node server/local.js ensure
if ($LASTEXITCODE) { throw 'Database unavailable' }
npm.cmd run db:status
if ($LASTEXITCODE) { throw 'Check the local database' }
$backup = Join-Path $HOME ".you-tracker\YOU-$(Get-Date -Format yyyyMMdd-HHmmss).you-backup"
npm.cmd run db:export -- $backup
if ($LASTEXITCODE) { throw 'Export failed' }
npm.cmd run db:verify -- $backup
if ($LASTEXITCODE) { throw 'Verification failed' }
ssh $server 'umask 077 && mkdir you-import'
if ($LASTEXITCODE) { throw 'Use a fresh private staging directory' }
scp $backup "${server}:you-import/tracker.you-backup"
```

On the server, install the transfer file privately. Define this Bash function again if you open another SSH session.

```bash
sudo install -o you-tracker -g you-tracker -m 0600 \
  "$HOME/you-import/tracker.you-backup" /var/lib/you-tracker/initial.you-backup

tracker_db() {
  sudo -u you-tracker env YOU_DB_CONFIG=/etc/you-tracker/database.env \
    YOU_BACKUP_DIR=/var/lib/you-tracker/backups \
    /usr/bin/node /opt/you-tracker/server/transfer.js "$@"
}

env YOU_DB_CONFIG="$HOME/you-owner.env" YOU_RUNTIME_ROLE=you_runtime /usr/bin/node /opt/you-tracker/server/transfer.js migrate &&
  tracker_db import /var/lib/you-tracker/initial.you-backup &&
  tracker_db verify /var/lib/you-tracker/initial.you-backup &&
  tracker_db status
```

Migrations prepare the schema. Import requires an empty tracker. Check for successful verification and compare the revision and counts with the Windows status. If they differ, stop here and check the connection. Do not initialize an empty tracker over missing progress. After successful verification, remove the temporary transfer copy from your SSH home directory and protect your original backup.

## 6. Start YOU and enable nightly backups

The [web service](deploy/you-tracker.service) runs as the dedicated user and requires the Tailscale configuration. The [backup service](deploy/you-backup.service) and [timer](deploy/you-backup.timer) create a full export at 03:15 server time and catch up after downtime.

```bash
sudo install -m 0644 /opt/you-tracker/deploy/you-{tracker.service,backup.service,backup.timer} /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now you-tracker.service you-backup.timer
sudo systemctl start you-backup.service
sudo systemctl status you-tracker.service you-backup.timer --no-pager
sudo journalctl -u you-backup.service -n 12 --no-pager
sudo ls -lh /var/lib/you-tracker/backups
sudo ss -lntp | grep -E ':(3000|5432)\b'
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/
```

Expect a verified backup, loopback listeners and **403** from the direct curl request because it bypasses Serve. Arrange an encrypted copy of backups off the server, check that you can restore one to an empty database, monitor disk space and prune older files according to your retention needs. The timer never deletes backups.

Now enable [Tailscale Serve in the background](https://tailscale.com/docs/reference/tailscale-cli/serve).

```bash
sudo tailscale serve --bg --https=443 http://127.0.0.1:3000
sudo tailscale serve status
```

Follow any HTTPS approval prompt. Confirm the output says the URL is available **within your tailnet**, matches `YOU_ORIGIN` and proxies the root to the Node port. If the hostname differs, correct `serve.env` and run `sudo systemctl restart you-tracker`. Do not use Funnel.

## 7. Check access and install

1. From a different device on Tailscale, open the exact HTTPS URL. Confirm your goals, recent entries and reviews match the laptop before making any edits. Check that a fresh private window with Tailscale disconnected cannot load the tracker. Reconnect afterward.
2. On the phone, open the same URL over cellular with Tailscale enabled. Save a real draft and confirm it arrives on the laptop at the HTTPS address after refresh. From now on, use that address for daily work.
3. Open **Settings → Install YOU** for installation help. In Chrome or Edge, use the install button when offered. On Android use Chrome's **Add to Home screen → Install**. On iPhone or iPad use Safari's **Share → Add to Home Screen**, enable **Open as Web App** if shown, then tap **Add**. Launch the icon and confirm it opens Today. [Installation support varies by browser](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable).

After the first successful visit, the service worker can cache the interface, icons and fonts. Tracker API responses stay out of that cache. **Loading and saving records requires a connection.** An already open screen may still show records from memory. If disconnected, keep the window open, reconnect and retry. Edits have no offline queue. If another device saved a newer version, copy unsaved changes before reloading and reapplying them.

## Updates and rollback

Before upgrades, save your work, close all tracker windows, run `sudo systemctl start you-backup.service` and confirm success. Repeat the release packaging, transfer and staging steps in section 3. Skip user creation, the first-release link and database import. In the shell with the newly staged `release` variable, switch the symlink and restart the app.

```bash
previous=$(readlink -f /opt/you-tracker)
echo "Previous release $previous"
env YOU_DB_CONFIG="$HOME/you-owner.env" YOU_RUNTIME_ROLE=you_runtime /usr/bin/node "$release/server/transfer.js" migrate || exit 1
sudo ln -sfnT "$release" /opt/you-tracker
sudo systemctl restart you-tracker
sudo systemctl status you-tracker --no-pager
```

Record the previous path. If the unit files changed, reinstall the three files from section 6, reload systemd and restart the affected services or timer. Visit the HTTPS site, then close all tabs and installed windows and reopen to let a waiting service worker activate. A release with database schema changes may need its own migration instructions.

- **Roll back this app release** by running `sudo ln -sfnT "$previous" /opt/you-tracker` and `sudo systemctl restart you-tracker` in the same shell. Restore the earlier units if you changed them. This leaves database records in place.
- **Stop serving** this dedicated mapping with `sudo tailscale serve --bg --https=443 off`, then `sudo systemctl disable --now you-tracker`. Verify with `sudo tailscale serve status`. The database and backup timer remain available.
- **Return to Windows** before any server edits by resuming `npm.cmd run dev`. If you already saved to the server, first stop writes, use `tracker_db export`, securely transfer the newest backup back to Windows and [restore and verify it in an empty database](DATABASE_MIGRATION.md). Preserve both copies until verified. There is no automatic merge.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Access denied | Use the full HTTPS address from a personal, untagged client. Check the exact Tailscale login, host and grants. Verify Serve proxies directly to the Node server. |
| App unavailable | Check `tailscale status`, `sudo tailscale serve status`, `sudo journalctl -u you-tracker -n 40 --no-pager`, PostgreSQL and `tracker_db status`. Reconnect and press Retry. |
| Missing progress | Confirm the address and database. Compare `tracker_db status` to the export. Avoid creating an empty tracker or saving over an unexpected copy. |
| Install button missing | Check the HTTPS certificate, use a supported browser outside private mode and look for an existing installation. Development mode skips the install panel. |
