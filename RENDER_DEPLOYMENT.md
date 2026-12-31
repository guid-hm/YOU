# Host YOU privately on Render

This is a deployment guide for the existing single-user app. The examples assume a private GitHub repository, one Render workspace, a laptop and a phone signed into the same Tailscale account. You can keep your Windows app as it is. Include the optional deployment files linked in section 2 in the branch you deploy. This guide does not create cloud resources or move data.

## The access model

```text
Approved laptop and phone
        │ Tailscale, private HTTPS on port 443
        ▼
Render background worker
   Tailscale Serve → Node at 127.0.0.1:3000 → PWA and tracker API
                                             │ internal database connection
                                             ▼
                                    Render Postgres
```

Use **New → Background Worker**. A [Render worker](https://render.com/docs/background-workers) stays running without a Render inbound endpoint. The worker joins your Tailscale network via an outbound connection using [userspace networking](https://tailscale.com/docs/concepts/userspace-networking). Tailscale Serve receives the HTTPS requests and forwards them over loopback. This is a custom deployment pattern. Verify it first with an empty database. There is no public app URL, Docker setup, separate YOU password or need to expose the entire Render network.

[Render inbound IP rules](https://render.com/docs/inbound-ip-rules) are network allowlists. They cannot recognize your phone as it moves between Wi-Fi and cellular. Render's [Tailscale template](https://render.com/templates/tailscale) advertises a broad subnet. This app needs access to just one HTTPS endpoint. Leave Funnel and subnet routing off.

**Budget** for one paid worker, a small persistent disk for Tailscale's identity, and paid Postgres plus its storage. Check [current Render pricing](https://render.com/pricing) before confirming. [Free Postgres expires after 30 days](https://render.com/docs/free). Restrict administrative access to Render, your Git repository and Tailscale. Enforce MFA, since someone with deploy, shell or database privileges could read the tracker independently of the device rules.

## 1. Approve the laptop and phone

1. Install [Tailscale](https://tailscale.com/download) on both devices. Sign into the same account and leave both clients untagged so [Serve can provide your login](https://tailscale.com/docs/features/tailscale-serve). Turn on [device approval](https://tailscale.com/docs/features/access-control/device-management/device-approval) and verify both devices are approved. Review devices that were already enrolled.
2. In the [admin console](https://login.tailscale.com/admin/machines), note your login, the two devices' **Tailscale IPs** and your tailnet's DNS suffix. Enable MagicDNS and [HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates). Pick a neutral, unused hostname such as `you-tracker` because certificate transparency logs may include the name.
3. In **Access controls**, use a rule like this. Replace both source IPs. This minimal policy is for a dedicated tailnet. On a shared tailnet merge it into the existing policy, preserving any needed unrelated rules. Check that no broader grant or ACL also allows access to this tag. Grants are additive. See [grant syntax](https://tailscale.com/docs/reference/syntax/grants).

```json
{
  "tagOwners": { "tag:you-tracker": ["autogroup:admin"] },
  "grants": [
    {
      "src": ["100.100.10.11", "100.100.10.12"],
      "dst": ["tag:you-tracker"],
      "ip": ["tcp:443"]
    }
  ]
}
```

4. In **Settings → Keys**, generate a short-lived [one-off auth key](https://tailscale.com/docs/features/access-control/auth-keys) with `tag:you-tracker`, **Reusable** off, **Ephemeral** off. Pre-approve just this server key if device approval is enabled. Save it in a password manager for the first deployment. Never put it in Git or a build command. If a phone is lost, revoke the device and remove its IP from the policy.

## 2. Prepare the private repository

Use a deployment branch. Keep the deployment helpers below in the branch. They run only when selected in Render. Use **LF** line endings for shell scripts. Push the project source, including `package.json`, `package-lock.json`, `index.html`, `vite.config.js`, `src`, `public`, `server`, `scripts` and the new files to a **private** Git repository. Review the staged files. Exclude backups, credentials, .env files, Tailscale state, node_modules, dist and release. The previous Linux release archive is for systemd and lacks the build scripts needed here.

### [Build script](deploy/render-build.sh)

Pick a recent stable version from the [official static binaries list](https://pkgs.tailscale.com/stable/). Set `YOU_TS_VERSION` to the version number without a leading v. The build verifies the published checksum. Update the pinned version periodically.

### [Worker database and HTTP adapter](deploy/render-app.mjs)

The existing server already checks the exact Tailscale host, HTTPS forwarding headers and user login. Keep those checks. The adapter’s database-specific change is confined to the worker. [Render's internal Postgres certificates are self-signed](https://render.com/docs/postgresql-creating-connecting). This adapter requires TLS without CA or hostname verification for the named private Render host. It relies on Render's private network for endpoint identity. Local and external database clients keep their existing certificate verification. Never set `NODE_TLS_REJECT_UNAUTHORIZED=0`.

### [Worker startup script](deploy/render-start.sh)

The worker runs the daemon and the app together. A [persistent disk](https://render.com/docs/disks) preserves the server's identity across deployments. Protect it like a credential. The [auth key file](https://tailscale.com/docs/reference/tailscale-cli/up) is used only at enrollment. If the server name changes, the worker stops so you can check it.

## 3. Create Render Postgres

1. Open the [Render dashboard](https://dashboard.render.com/) and create a project for YOU. Pick **New → Postgres**. Choose a region near you, database name `you_tracker`, and a small paid instance. Choose PostgreSQL 18 if offered to match Windows. Use the same workspace and region for the worker.
2. Under **Info → Networking**, remove the default `0.0.0.0/0` entry and confirm **external access is disabled**. [Render documents this default and its private connection options](https://render.com/docs/postgresql-creating-connecting). Internal connections still work.
3. Note the **internal hostname** and **Internal Database URL** in the Connect menu. Keep the URL secret. The worker example accepts the short internal hostname beginning with `dpg-`. If the hostname format differs, check Render's connection details before proceeding. Do not paste the external URL into the worker.

## 4. Create the worker and check access

Select **New → Background Worker**, connect the private repository and choose your deployment branch. Give Render access only to the repository it needs. Use the project root as the working directory.

| Setting | Value |
| --- | --- |
| Runtime | Node |
| Region | Same as Postgres |
| Instance | Small paid instance, one replica |
| Build command | `bash deploy/render-build.sh` |
| Pre-deploy command | `npm run render:predeploy` |
| Start command | `bash deploy/render-start.sh` |
| Auto-deploy | Off during setup, then **After CI Checks Pass** |
| Persistent disk | Mount at `/var/data`, 1 GB is enough for identity state |
| `NODE_VERSION` | A supported Node 24 release, for example `24` |
| `YOU_TS_VERSION` | Exact stable Tailscale version number from section 2 |
| `YOU_DATABASE_URL` | Internal URL for the separate restricted app login |
| `YOU_MIGRATION_URL` | Internal URL for the owner of the same database. See [CI setup](CI_CD.md) before enabling deployment. |
| `YOU_RENDER_DB_HOST` | Internal hostname only, no port |
| `YOU_ORIGIN` | `https://you-tracker.example.ts.net` with your actual DNS suffix, no trailing slash |
| `YOU_TAILSCALE_LOGIN` | Exact Tailscale login of the person using both devices |
| `YOU_PREFLIGHT` | `1` until the migration is verified |

Use [Render environment settings](https://render.com/docs/configure-environment-variables) for these values. Add the one-off key as a **Secret File** named `you-ts-key` with just the key as its contents. Avoid `VITE_` prefixes on secrets. The app remains bound to 127.0.0.1. No Render public port or custom domain is necessary.

**Attach the disk before enrollment.** If the dashboard makes you create the worker first, omit the key until the disk is attached. The first start will stop with a missing-key error. Add the key after mounting the disk and deploy again. Keep the disk attached on subsequent deploys.

- Check the worker logs for the private HTTPS address from [Serve](https://tailscale.com/docs/reference/tailscale-cli/serve). Verify the assigned hostname and tag in Tailscale. If the name is different, update `YOU_ORIGIN` and restart. Never switch to Funnel.
- From both approved devices, open the exact HTTPS address in a browser. You should see **Private access and database TLS verified**. Try the phone over cellular. With Tailscale off in a fresh private browser window the URL should be unreachable. A third device outside the grant should also fail even when signed in. Correct any unexpected access before moving data.
- Remove the one-off key file from Render after enrollment. Redeploy with the disk still attached. Confirm that the same address and access checks work without the key. If the identity is lost, check the disk and the assigned Tailscale machine before enrolling again.

## 5. Transfer the current tracker once

If the existing Render database already holds your tracker, skip the transfer. Back up the database, stop the old worker and follow the [upgrade steps](DATABASE_MIGRATION.md#moving-from-the-original-tracker). With `YOU_PREFLIGHT=0`, Render runs the migration command in a separate pre-deploy step. Worker startup only checks the schema. Follow [the CI setup steps](CI_CD.md) before changing either login. For a fresh database, the steps below transfer the relational tables from Windows. Use the same release at both ends. Keep the old Windows database and an encrypted backup. Do not commit the backup or upload it to GitHub.

### Export on Windows

Finish saving and close local tracker tabs. Open a fresh PowerShell window in the project folder. Run the following without remote database overrides.

```powershell
if ($env:YOU_DATABASE_URL -or $env:YOU_DB_CONFIG -or $env:YOU_DB_CA) { throw 'Start with the local Windows configuration' }
node server/local.js ensure
if ($LASTEXITCODE) { throw 'Check Windows PostgreSQL' }
npm.cmd run db:status
if ($LASTEXITCODE) { throw 'Check the local database' }
$backup = Join-Path $HOME ".you-tracker\YOU-$(Get-Date -Format yyyyMMdd-HHmmss).you-backup"
npm.cmd run db:export -- $backup
if ($LASTEXITCODE) { throw 'Export failed' }
npm.cmd run db:verify -- $backup
if ($LASTEXITCODE) { throw 'Local verification failed' }
```

Record the active revision, custom goal count and other counts. If they look wrong, stop. Keep this PowerShell window open. The backup contains sensitive content in plain text.

### Import from the laptop using a temporary IP rule

In Render's database Networking section temporarily allow **only your current public IPv4 address** with `/32`. The IP must be the one Render sees on your internet connection. Avoid broad ranges and public Wi-Fi. If your network shares a public IP, the rule covers others using that IP too. PostgreSQL credentials and TLS are still required. If your security requirements forbid even temporary external database connections, leave it disabled and arrange an internal transfer instead.

Copy Render's **External Database URL**. Use the full external hostname and a connection string without query parameters. In the same PowerShell window, paste it at the masked prompt below. This keeps it out of command history. The script uses the existing verified TLS client and resets the process override on exit.

```powershell
$secret = Read-Host 'Render external Postgres URL' -AsSecureString
try {
  $env:YOU_DATABASE_URL = [System.Net.NetworkCredential]::new('', $secret).Password
  $target = [uri]$env:YOU_DATABASE_URL
  if ($target.Host -notlike '*.render.com' -or $target.AbsolutePath -ne '/you_tracker' -or $target.Query) {
    throw 'Check the full external hostname, database name and URL format'
  }
  $env:YOU_RUNTIME_ROLE = 'you_runtime'
  npm.cmd run db:migrate
  if ($LASTEXITCODE) { throw 'Migration failed' }
  npm.cmd run db:import -- $backup
  if ($LASTEXITCODE) { throw 'Import failed. Inspect the destination before retrying.' }
  npm.cmd run db:verify -- $backup
  if ($LASTEXITCODE) { throw 'Verification failed. Keep using the Windows copy.' }
  npm.cmd run db:status
  if ($LASTEXITCODE) { throw 'Status check failed' }
} finally {
  Remove-Item Env:YOU_DATABASE_URL, Env:YOU_RUNTIME_ROLE -ErrorAction SilentlyContinue
  $secret.Dispose()
  Remove-Variable secret, target -ErrorAction SilentlyContinue
}
```

**Immediately remove the temporary IP rule, including on failure.** Confirm external access is disabled again. Clear the copied database URL from your clipboard. The import only accepts an empty destination. If an import was interrupted, verify what is present before taking further action. Avoid deleting or reinitializing either database.

Compare the counts and look for successful full verification. When they match, change `YOU_PREFLIGHT` to `0` and redeploy the worker. Use the same private HTTPS address on both devices. Check your goals, a completed review and a draft.

## 6. Install, maintain and recover

- Open the private HTTPS address on both devices. Under **Settings → Install YOU**, use the browser install prompt or Safari's **Share → Add to Home Screen**. Install from the server address even if you previously installed a local copy. The interface can be cached. Reading and saving records requires a live Tailscale connection.
- Save a real draft on one device and verify it appears on the other after a refresh. Once you switch, use only the server URL for real entries. Your laptop's `npm.cmd run dev` remains local. The two databases do not synchronize.
- Check [Render Postgres backups and point-in-time recovery](https://render.com/docs/postgresql-backups) and keep periodic encrypted copies off Render. The Linux systemd backup timer from the earlier self-hosting guide does not run here. To make another full application backup, repeat the temporary IP step with a fresh filename and the export and verify commands in place of import. Close external access again.
- Before the first server edit, rollback is as simple as suspending the worker and returning to the Windows app. After any server edits, first pause writes and export the latest verified server backup. [Restore it to an empty destination](DATABASE_MIGRATION.md) to preserve both copies.
- A **403** points to the hostname, login, proxy headers or a tagged client. A timeout points to Tailscale connectivity, grants or a stopped worker. A database TLS error calls for checking the internal hostname and matching region. Keep external TLS verification enabled.
- Render can interrupt a single worker during deploys. Avoid redeploying while editing. Keep Tailscale and Node updated. After a release, close and reopen all PWA windows to activate any waiting update.
