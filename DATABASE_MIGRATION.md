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
| Schema and database operations | [server/migrations/001_relational.sql](server/migrations/001_relational.sql) and [server/store.js](server/store.js) |
| Connection selection and TLS | [server/config.js](server/config.js) |

Keep the credentials file private and outside the project. The setup command uses the cluster's PostgreSQL administrator to provision the database. The app connects as `you_app`. Keep the data directory and credentials together when retiring a computer. Export a verified full backup before reinstalling or changing major versions. The former Docker container is stopped and its restart policy is disabled. Its volume `you-tracker-pg17` and old `local.env` are left intact as a fallback. They do not receive subsequent edits.

## Moving from the original tracker

1. Stop writes from all devices, close the old app and take a database backup with the previous release or your host. Keep a copy of the matching app release.
2. For a completely fresh start, point the app at a new empty database. To preserve the current tracker, leave the connection unchanged. Keep the old app stopped during and after conversion.
3. Run `npm.cmd run db:migrate` with the schema owner. Startup also runs pending migrations on Windows, Linux and the Render worker with `YOU_PREFLIGHT=0`. Preflight mode leaves the database alone.
4. Check `npm.cmd run db:status`, then confirm a completed review, an entry, a goal and a draft. Close old installed app windows and reopen to load the new client. Older clients cannot submit full tracker saves.
5. Export and rehearse a new backup. The new CLI accepts relational backups made with the same migration version. For an old full backup, restore it with the matching previous release into a separate empty database, then upgrade that database. Settings still accepts portable tracker exports.

The first migration copies only the latest committed tracker from `you_data.revisions` when present. It leaves the old schema untouched as a fallback. No browser profile is imported. If conversion fails, the transaction rolls back and startup stops. Before any new saves, you can run the previous release against its original schema. After new saves, the previous schema is stale. Never alternate writers between the two releases.

## How storage works

The [relational schema](server/migrations/001_relational.sql) uses native PostgreSQL columns with foreign keys. The database stores no JSON documents in the active schema. JSON remains the HTTP and portable backup encoding.

| Table group | What it records |
| --- | --- |
| `settings`, `review_schedule` | Preferences, a concurrency counter and dated weekday changes |
| `categories`, `category_styles` | Category identity and historical names and colors |
| `goals`, `goal_versions`, `fields`, `field_versions`, `rules`, `charts` | Stable IDs and versioned goal definitions, including subgoals |
| `entries`, `daily_checkins`, `journal`, `letters` | Typed field values keyed by field and date, daily completion, lines and correspondence |
| `reviews`, `review_goals`, `review_checkins`, `review_answers` | Review periods, frozen versions, checked fields and individual answers |
| `drafts`, `draft_values`, `draft_answers` | Unfinished inputs kept separate from measured progress |

Each save updates changed records inside one transaction. A stale device must reload before saving. Correcting an entry updates the measurements used by historical reviews. Editing a goal creates a new definition for current and future reviews. Archiving keeps history intact.

**Recovery has changed.** The revision counter no longer stores the last 30 whole trackers. Arrange regular database backups and test a restore. Settings → Restore backup replaces the tracker for every connected device. A CLI export includes the relational rows and theme. Protect backups with encryption because they contain private text and undelivered letters.

## Before merging database changes

Append a numbered SQL file such as `002_add_units.sql` in `server/migrations`. Keep published files unchanged. The migration runner checks file names and checksums, serializes concurrent startups and rejects unknown newer schemas. Include new tables in the backup list and update the restore tests. Run `npm.cmd run test:db` against a running native PostgreSQL cluster and `npm.cmd run release` before merging. The database tests create and remove randomly named temporary databases. They use synthetic data and ignore the app connection URL.

For a production rollout, first test the upgrade on an isolated copy of the prior database. Add compatible columns before making them required or removing older columns. Back up before deployment and validate the result before reopening writes. Database migrations do not reverse automatically on a code rollback.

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

Keep the path in `$backup` for the remaining steps. The exporter writes a new file and checks its contents. Verification compares every exported row with the connected database. A later save will cause an older backup to differ.

Optional restore rehearsal on the native Windows installation

```powershell
npm.cmd run db:rehearse -- "$backup"
```

This creates a temporary database with a random name on the native cluster, restores and verifies every row, checks that an occupied destination rejects the import, then drops only that temporary database. The original database stays untouched.

## 2. Prepare the destination

Use a new PostgreSQL database or a dedicated empty `you` schema. The importer creates the schema and tables in a transaction. It refuses to overwrite existing tracker rows. It does not copy database users, passwords, unrelated schemas, server configuration or extensions.

### Supabase

1. Create or select a project. Keep `you` private and out of the schemas exposed by the Data API.
2. In the project's **Connect** panel, use a direct PostgreSQL connection if accessible. For an IPv4-only client, choose the shared **Session** pooler. Copy the exact hostname, database, port and username supplied for that endpoint. See [Supabase connection options](https://supabase.com/docs/guides/database/connecting-to-postgres).
3. Use a database login for the migration. The Supabase project URL and API keys cannot be used here. If the direct endpoint requires a CA, download the project's root certificate and set `YOU_DB_CA` below. See the [Supabase SSL guide](https://supabase.com/docs/guides/database/connecting-to-postgres/ssl).
4. If the migration role owns the new schema, give a dedicated runtime login the permissions below and switch to that login after verification. For a session pooler use the username format for the chosen role and project.

### Self-hosted PostgreSQL

Create a UTF-8 database, for example `you_tracker`, on a supported PostgreSQL server. Use a direct connection with a certificate valid for its hostname. Limit network access to the app host. The migration login needs permission to create a schema in the chosen database or ownership of an empty `you` schema. An administrator can prepare the latter with

```sql
CREATE SCHEMA you AUTHORIZATION you_migrator;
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

For a separate runtime login, run migrations as the schema owner before each release. Grant the runtime role access to application tables and read-only access to migration history. Reapply grants after adding tables.

```sql
GRANT USAGE ON SCHEMA you TO you_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA you TO you_app;
REVOKE INSERT, UPDATE, DELETE ON you.schema_migrations FROM you_app;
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

**If a save was accidental**, export the current state first. Restore a known good backup to a separate empty database with the matching release, run `db:verify`, then inspect it before switching the application connection. Keep both backups until you confirm recovery.
