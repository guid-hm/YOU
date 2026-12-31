# Working on YOU

- Keep changes on a feature branch. Open a pull request for human review before merging. Leave deployment settings and production secrets alone unless the user requests a specific change.
- All tracker schema changes, reference data and backfills belong in a new consecutive SQL file under `server/migrations`. Never edit, reorder or delete an earlier migration or a recorded checksum. Keep migrations additive and compatible with the previous worker. Review new files, run `npm run db:seal`, then commit the new files and appended lock lines together.
- Ordinary tracker edits go through the app. Never run repair SQL, reset data, provision roles or point tests at a user's tracker. Test with synthetic data in temporary databases. Use explicit migration commands only on the intended database.
- Run `npm run ci` before proposing a merge. Include a preservation test when changing stored data. Explain failures, new permissions and rollback implications. Do not weaken a test, workflow or database guard to make a change pass.
- See [CI and deployment](CI_CD.md) for the release process.

## Render database login

The password manager entry for the Render PostgreSQL runtime login is `YOU Tracker - Render PostgreSQL - Runtime`. Its username is `you_runtime`. Keep the password and connection URLs out of this file and chat.
