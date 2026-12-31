# YOU database migration and recovery

YOU uses native PostgreSQL 18 on Windows. To move the tracker, export a verified backup, import it into an empty destination, compare all records, then restart the app with the new connection. Keep the original database and backup until you have tested the new one.

Run these examples in **PowerShell from the project folder**. Node 22.12+ or 24 and `npm.cmd ci` are needed on a fresh checkout. The local database and the restore rehearsal use the same native PostgreSQL installation. A configured remote database needs only Node on the app machine.

## Everyday use

On this computer, run `npm.cmd run dev`. Its startup step starts the database under your Windows account if it is stopped. No administrator privileges or background Windows service are required. PostgreSQL keeps running after the app closes. To stop it, close the app and run `npm.cmd run db:stop`. The next dev or preview launch starts it again.

On a new Windows computer, install or extract the PostgreSQL 18 x64 binaries with the `bin`, `lib` and `share` folders together under `%LOCALAPPDATA%\Programs\YOU-PostgreSQL\18`. Alternatively set `$env:YOU_PG_BIN` to the full path of an existing PostgreSQL 18 bin directory in each session. Use an account with a free local port 5432. If you already run a separate PostgreSQL server, use the self-hosted instructions below.

To set up the dedicated cluster for the first time, run

```powershell
npm.cmd run db:up
npm.cmd run db:status
```

If you are recovering data, import and verify the backup before launching the app. Then run `npm.cmd run dev` and open [YOU](http://127.0.0.1:5173/). The Node API talks to PostgreSQL. Keep the local app on loopback, even with a remote database. Anyone who can access the local app can see the tracker. Moving the database does not publish the app. To move the whole app and use your Tailscale identity for access, follow the [private server deployment guide](TAILSCALE_DEPLOYMENT.md).

| Component | Location |
| --- | --- |
| Local database | `you_tracker` at `127.0.0.1:5432` |
| Persistent data directory | `%LOCALAPPDATA%\YOU-Tracker\pgdata-18` |
| Native startup log | `$HOME\.you-tracker\postgres-18.log` |
| Generated local credentials | `$HOME\.you-tracker\native.env` |
| Full backups by default | `$HOME\.you-tracker\backups` |
| Schema and database operations | [server/schema.sql](server/schema.sql) and [server/store.js](server/store.js) |
| Connection selection and TLS | [server/config.js](server/config.js) |

Keep the credentials file private and outside the project. The setup command uses the cluster's PostgreSQL administrator to provision the database. The app connects as `you_app`. Keep the data directory and credentials together when retiring a computer. Export a verified full backup before reinstalling or changing major versions. The former Docker container is stopped and its restart policy is disabled. Its volume `you-tracker-pg17` and old `local.env` are left intact as a fallback. They do not receive subsequent edits.

## What gets transferred

- The private `you_data.revisions` table stores the last 30 successful saves. The highest revision is current. Each row contains a timestamp, appearance preference and a complete JSONB tracker. Thirty revisions represent 30 saves, including theme changes. A tracker includes its entire history of entries, reviews, goal versions, drafts, categories, archived goals, settings, journal lines and letters.
- The separate `you_data.browser_imports` table retains the original browser snapshot. Existing browser data remains in place as a fallback. Once a tracker is in PostgreSQL, that database takes priority. The old browser copy does not receive new edits.
- The first import can initialize an empty database from the old `you-yearly-v1` record at `http://127.0.0.1:5173`. A separate `localhost` dataset cannot replace the active tracker. If you expect a database backup, import it **before** starting the web app against an empty destination.
- A save uses the revision the browser loaded. A stale tab cannot replace a newer revision. Copy unsaved edits before reloading a tab after a conflict.
- **Settings → Export backup** downloads a JSON copy of the current tracker. **Restore backup** replaces the current tracker for all connected browsers. Use the full transfer below to include appearance, retained revisions and browser imports.
- Full backups contain private data in plain text, including letters awaiting delivery. Store an encrypted copy on another device or backup service you control. The data directory and retained revisions alone cannot protect against loss of this computer.

## 1. Freeze writes and export

Save any drafts and close all tracker tabs. Stop the app with Ctrl+C in its terminal. Leave the source database running. Open a fresh PowerShell window in the project folder. For the original local source, leave `YOU_DATABASE_URL`, `YOU_DB_CA` and `YOU_DB_CONFIG` unset.

```powershell
npm.cmd run db:status
$backup = Join-Path $HOME ('.you-tracker\backups\move-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.you-backup')
npm.cmd run db:export -- "$backup"
if ($LASTEXITCODE -ne 0) { throw "Export failed" }
npm.cmd run db:verify -- "$backup"
if ($LASTEXITCODE -ne 0) { throw "Source verification failed" }
```

Keep the path in `$backup` for the remaining steps. The exporter writes a new file and checks its contents. Verification compares every revision and browser import with the connected database. A later save will cause an older backup to differ.

Optional restore rehearsal on the native Windows installation

```powershell
npm.cmd run db:rehearse -- "$backup"
```

This creates a temporary database with a random name on the native cluster, restores and verifies every row, checks that an occupied destination rejects the import, tests concurrent saves with synthetic data, then drops only that temporary database. The original database stays untouched.

## 2. Prepare the destination

Use a new PostgreSQL database or a dedicated empty `you_data` schema. The importer creates the schema and tables in a transaction. It refuses to overwrite existing tracker rows. It does not copy database users, passwords, unrelated schemas, server configuration or extensions.

### Supabase

1. Create or select a project. Keep `you_data` private and out of the schemas exposed by the Data API.
2. In the project's **Connect** panel, use a direct PostgreSQL connection if accessible. For an IPv4-only client, choose the shared **Session** pooler. Copy the exact hostname, database, port and username supplied for that endpoint. See [Supabase connection options](https://supabase.com/docs/guides/database/connecting-to-postgres).
3. Use a database login for the migration. The Supabase project URL and API keys cannot be used here. If the direct endpoint requires a CA, download the project's root certificate and set `YOU_DB_CA` below. See the [Supabase SSL guide](https://supabase.com/docs/guides/database/connecting-to-postgres/ssl).
4. If the migration role owns the new schema, give a dedicated runtime login the permissions below and switch to that login after verification. For a session pooler use the username format for the chosen role and project.

### Self-hosted PostgreSQL

Create a UTF-8 database, for example `you_tracker`, on a supported PostgreSQL server. Use a direct connection with a certificate valid for its hostname. Limit network access to the app host. The migration login needs permission to create a schema in the chosen database or ownership of an empty `you_data` schema. An administrator can prepare the latter with

```sql
CREATE SCHEMA you_data AUTHORIZATION you_migrator;
```

Substitute your actual migration role. No Supabase-specific features are required.

## 3. Configure and import

Create a private file at `$HOME\.you-tracker\destination.env`. Leave `native.env` intact. Use the following format with your actual connection details. Percent-encode special characters in the password. Omit query parameters such as `?sslmode=require`. The Node server verifies TLS certificates for remote hosts. Include the optional CA line only when your server needs a custom trusted root.

```dotenv
YOU_DATABASE_URL=postgresql://USER:ENCODED_PASSWORD@HOST:5432/DATABASE
# YOU_DB_CA=C:/Users/your-name/.you-tracker/root.crt
```

Never prefix these settings with `VITE_`. Never put them in the client code or commit them. A process-level `YOU_DATABASE_URL` takes priority over the file. Check for overrides without printing secrets.

```powershell
if ($env:YOU_DATABASE_URL -or $env:YOU_DB_CA) { throw "Clear connection overrides first" }
$env:YOU_DB_CONFIG = Join-Path $HOME '.you-tracker\destination.env'
if (!(Test-Path -LiteralPath $env:YOU_DB_CONFIG)) { throw "Missing destination file" }
npm.cmd run db:import -- "$backup"
if ($LASTEXITCODE -ne 0) { throw "Import failed. Keep using the source." }
npm.cmd run db:verify -- "$backup"
if ($LASTEXITCODE -ne 0) { throw "Destination verification failed" }
npm.cmd run db:status
```

If you reopened PowerShell, set `$backup` to the saved file path first. Import checks all rows inside the transaction and again after commit. If interrupted, run verification before attempting a new import. A nonempty destination is protected.

## 4. Switch the app

For a separate runtime login, create the login securely through your database administration tools. As the schema owner grant it the following permissions, substituting the login name. Deletion on revisions allows the server to enforce retention.

```sql
GRANT USAGE ON SCHEMA you_data TO you_app;
GRANT SELECT, INSERT, DELETE ON you_data.revisions TO you_app;
GRANT SELECT, INSERT ON you_data.browser_imports TO you_app;
```

Put the runtime connection in a private `runtime.env` file with the same format. If the destination already uses a dedicated application role, keep using its config file. Run verification using the final login before making any edits.

```powershell
$env:YOU_DB_CONFIG = Join-Path $HOME '.you-tracker\runtime.env'
npm.cmd run db:verify -- "$backup"
if ($LASTEXITCODE -ne 0) { throw "Check the runtime connection and grants" }
npm.cmd run dev
```

Use `destination.env` in that command if it is also the runtime file. The variable applies to this PowerShell session. **Set it in each new session before starting the app** or set the per-user variable once after successful testing.

```powershell
[Environment]::SetEnvironmentVariable('YOU_DB_CONFIG', $env:YOU_DB_CONFIG, 'User')
```

Open Today, Goals and a completed review. Check your archived goals and drafts. Save a small edit, reload and verify it persisted. Configure backups at the new host. Leave the original native data directory available during the transition.

## Rollback and recovery

**Before new writes**, stop the app and return to the local configuration. If you persisted the destination setting, clear it for future sessions as well.

```powershell
[Environment]::SetEnvironmentVariable('YOU_DB_CONFIG', $null, 'User')
Remove-Item Env:YOU_DB_CONFIG -ErrorAction SilentlyContinue
npm.cmd run db:up
npm.cmd run db:status
npm.cmd run dev
```

**After new writes**, first export and verify the new database. The old copy is now behind. Use the same transfer steps with a fresh empty destination to preserve every change. Keep both copies until you have checked the result.

**If the database is unavailable**, check the native startup log and run `npm.cmd run db:up` locally, or verify the remote connection file and CA. Retry loading. Avoid creating an empty tracker if you expect existing records.

**If a save was accidental**, export the current database first. To recover a retained revision, inspect the revision numbers and timestamps in the full backup. This example writes a separate JSON file suitable for **Settings → Restore backup** and leaves the original backup unchanged.

```powershell
node -e "const fs=require('node:fs'),d=JSON.parse(fs.readFileSync(process.argv[1],'utf8')); console.table(d.revisions.map(({revision,saved_at})=>({revision,saved_at})))" "$backup"
$revision = Read-Host 'Revision to recover'
$out = Join-Path $HOME ".you-tracker\recovered-$revision.json"
node -e "const fs=require('node:fs'),d=JSON.parse(fs.readFileSync(process.argv[1],'utf8')),r=d.revisions.find(x=>x.revision===Number(process.argv[2])); if(!r)throw Error('Unknown revision'); fs.writeFileSync(process.argv[3],JSON.stringify(r.tracker),{flag:'wx'})" "$backup" "$revision" "$out"
```

An app restore creates a new revision and leaves the current theme in place. For disaster recovery on a new computer, install the project dependencies, start a fresh local database with `npm.cmd run db:up`, then run `db:import` and `db:verify` with the full backup before launching the app.
