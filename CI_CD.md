# Safe changes and deployment

Use one feature branch, one pull request and one check named **Tracker safety checks**. GitHub runs the [workflow](.github/workflows/ci.yml) on pull requests to `main` and again on the merged commit. Render deploys the merged commit when configured below. CI needs no Render, Tailscale or production database credentials.

## Activate once before merging

1. In Render, temporarily turn off auto-deploy. Leave the existing app and its database connected until ready for cutover. Verify that a [recoverable database backup](https://render.com/docs/postgresql-backups) exists. For the first conversion from the old single-document database, pause edits on every device until verification finishes. The previous worker can still write during pre-deploy.
2. Open the pull request. Once the check has run, [protect main](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) where your GitHub plan supports it. Require a pull request, the **Tracker safety checks** status and an up-to-date branch. Apply the rule to administrators, disable bypasses, force-pushes and deletion. A solo developer can use zero required reviewers and personally inspect the diff before merging. If private branch protection is unavailable, keep manual deploys for the strongest control.
3. In the target PostgreSQL instance, keep the original owner login. Provision a second plain login, `you_runtime`, with no elevated privileges, ownership or role memberships. Use a trusted admin connection. For example, in an interactive psql session as an administrator with role creation rights, run `CREATE ROLE you_runtime LOGIN;` and then `\password you_runtime` on a new line. This provisions credentials only. Migration 003 grants table permissions. The login must exist **before** 003 runs. Keep the same role name when rotating its password.
4. In the Render worker, use [Save only](https://render.com/docs/configure-environment-variables) when staging these changes. The old release lacks the pre-deploy script. Keep both URLs private, on the same internal host and database, without query parameters.

| Worker setting | Value |
| --- | --- |
| Branch | `main` |
| Build command | `bash deploy/render-build.sh` |
| Pre-deploy command | `npm run render:predeploy` |
| Start command | `bash deploy/render-start.sh` |
| `YOU_MIGRATION_URL` | Original owner’s internal database URL |
| `YOU_DATABASE_URL` | Same database with the restricted login and its encoded password |
| `YOU_PREFLIGHT` | `0` for actual deployment. `1` only checks connectivity and skips migrations. |

5. After the pull request passes, merge, confirm the merged commit passes and deploy that commit. Check pre-deploy logs for the applied migrations and permissions check. Reopen the installed app and verify existing goals and a completed review. Save a draft, refresh and check it on a second device.
6. Set [Auto-Deploy to After CI Checks Pass](https://render.com/docs/deploys#configuring-auto-deploys) for subsequent deployments. The [pre-deploy step](https://render.com/docs/deploys#pre-deploy-command) runs separately on paid Render workers. A failed check or migration should stop the rollout. Manual deploys can bypass CI. Leave build filters empty.

Render supplies service secrets to multiple phases. The scripts remove the owner URL from the build and app processes. A change to those scripts or pre-deploy code could still access it. Personally review changes to `.github`, `deploy`, `scripts`, migrations, database writes and dependency files. Keep agent credentials unable to merge or administer production. The app still needs permission to edit and delete user records. CI cannot guarantee every allowed write is correct.

## When you or an agent add a field

A goal builder field is an ordinary data row. A new persistent database column needs a migration.

1. Add the next file in `server/migrations`, for example `004_goal_note.sql`. Keep prior files and lock entries unchanged. Add compatible columns first. New tables need explicit runtime grants and backup coverage. Include required lookup data and backfills in the same migration series.
2. Inspect the SQL. Test how existing records behave when new values are absent. Avoid drops, renames, truncation or deleting old data. Those require a separate recovery plan and review. The checker flags common dangerous statements and catches schema SQL in app files. It cannot analyze arbitrary dynamic code.
3. From the repository root, with the Windows PostgreSQL cluster running, run

```powershell
npm.cmd run db:seal
npm.cmd run ci
```

4. Commit the new SQL, appended `server/migrations.lock` entries, tests and application changes together. Check both the migration and the code that reads old records. Avoid editing any already applied migration, including formatting changes.

The first Windows setup or upgrade uses `npm.cmd run db:up` once to provision the restricted login and run migrations. For later local upgrades, run `npm.cmd run db:migrate` before `npm.cmd run dev`. Normal startup and backup import verify migration history without applying SQL files.

## What the checks cover

- A real disposable PostgreSQL 18 service in CI. Local runs use randomly named temporary databases on the native cluster. No production URL is needed.
- Fresh creation of all tables, constraints, defaults and the six review prompts. A new installation has no sample goals or personal entries. User history comes from the existing database or a verified backup.
- Upgrade with saved records from 001, conversion of the former document store, replay without changes, rollback, concurrent saves, restricted writes and a backup restore.
- Locked dependencies, application tests, the production build, private HTTP checks and release packaging.

## If deployment fails

Keep writes paused during a failed conversion. Failed transactions roll back all pending SQL together. Check the migration name, login, backup and logs. If the migration committed and a later check failed, the schema stays upgraded. An older app can reject the newer schema. Prefer a forward fix. For recovery, restore a matching backup to a separate database and verify it before switching connections. See [database recovery](DATABASE_MIGRATION.md).
