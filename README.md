# YOU

A single-user annual goal tracker built with React, Vite, Lucide, DM Sans, Space Grotesk and IBM Plex Mono.

## Run locally

Use Node 22.12+ or 24 and the native Windows PostgreSQL 18 binaries. For a new computer, see [native setup](DATABASE_MIGRATION.md#everyday-use). From this folder in PowerShell, run the following commands on first setup.

```powershell
npm.cmd ci
npm.cmd run db:up
npm.cmd run dev
```

Open [YOU](http://127.0.0.1:5173/). For future sessions, use `npm.cmd run dev`. It starts your native PostgreSQL cluster if needed. Your data lives under `%LOCALAPPDATA%\YOU-Tracker\pgdata-18`. Stopping Vite leaves the database running. Use `npm.cmd run db:stop` for a clean database shutdown.

Run `npm.cmd run ci` for the full checks. See [safe changes and deployment](CI_CD.md) before merging. Both dev and preview include the Node API.

## Install YOU or host it privately

See the [Tailscale deployment guide](TAILSCALE_DEPLOYMENT.md) for a private HTTPS installation on a Linux server, data transfer, backups and rollback. The server checks your Tailscale login. Keep the app and PostgreSQL on loopback and use Tailscale Serve for remote access.

Run `npm.cmd run release` to test, build and package the app at `release/you-release.tar.gz`. It uses the system tar utility. Transfer database records separately using the guide.

To try the PWA locally, run `npm.cmd run build`, `npm.cmd run test:production` and `npm.cmd start`. Open [the production app](http://127.0.0.1:3000/) and choose **Settings → Install YOU**. This shares your local PostgreSQL database with development. The PWA caches interface files only. Loading and saving progress requires a connection. For access from multiple devices, install from the server's HTTPS URL on each device. A separate server database and your laptop database do not automatically synchronize.

## Start your own year

New trackers start empty. On migrated trackers, **Settings → Remove sample data** also removes entries you added to example goals. Export a backup first. Set your name and choose your weekly review day. New goals start today by default. Choose a past or future **Start date** to change when tracking begins. The default target date is December 31 of the current year or the start year, whichever is later. You can choose any deadline on or after the start date. Use the monthly calendar on **Today** to revisit previous dates.

Scheduled goals appear in Goals and join check-ins on their start date. For new goals, sums and counts on weekly and monthly subgoals are prorated by active days in each partial period. For example, a weekly target of 14 becomes 6 for three active days. The main goal keeps its full target. Existing goals keep their original dates and partial-period rules unless you change their dates. Entries outside a revised date range stay saved and are excluded from current progress.

Each goal has one main rule and any number of named weekly and monthly subgoals and charts. Intervals include both endpoints. Final partial weekly and monthly entries are recorded against the goal deadline.

Use **Goals → Categories** or create a category in the goal editor. Category colors apply to every goal in the group. Categories organize Goals, all-goal progress and all three check-in forms. **Archive goal** hides a goal throughout the app, including in past reviews and year summaries. Use **Settings → Archived goals** to restore it with its entries.

Starting December 20, Today offers to create a goal for the next calendar year. Change the annual reminder date in Settings. **Previous Years** groups goals by the year of their deadline. The full-year button is reserved for a future update.

## Check-ins and reviews

Every scheduled goal field is required. Zero and No count as answers. One Line a Day is optional. **Save draft** keeps partial responses separate from recorded entries. Use **Save check-in** to record values or replace the entries for that date. In-app navigation warns before discarding changes. Refreshing or closing a tab uses the browser’s own warning.

Reviews unlock after the daily check-in for their last day. When both end together, complete the weekly review first. Open a missed review from Reviews after saving the missing daily check-in. Changing the weekly day affects today and future dates. Saved reviews and drafts stay accessible.

In a review, **Save check-in** reveals results using the values just recorded. You can save a draft before or after this step. Answer at least one of the six reflection questions to complete a new review. Older reflections remain visible.

Completed reviews retain their goal and subgoal names, rules, dates, field definitions, categories and pace types. Later edits apply to open and future reviews. Correcting an entry recalculates past results against the saved rules. Older reviews retain their recorded details and use the configuration available at upgrade for details the app did not previously store.

## Review pace

Each goal and subgoal has its own **Pace type**. Continuous is the default and tracks fractional progress. Discrete expects whole units as they come due. A missing entry counts as zero for discrete pace, so no entry is needed to stay on track before the first unit is due. Full calendar months get equal weight for discrete schedules covering whole months. Other schedules use active days. Recurring subgoals reset with their period. Fixed thresholds such as averages are unchanged.

Changing pace type affects current progress and future reviews. Completed reviews remember the pace types used at completion. Older records without a pace type are read as Continuous. The setting never rewrites entries.

For sums and counts, each weekly or monthly summary compares actual progress with two targets. The consistent target is the original total divided across all goal days. The adaptive target distributes the amount remaining on the first morning of the period across all days left through the deadline. Both rates are multiplied by the number of active goal days in the review. Correcting an earlier entry recalculates later adaptive targets.

Green means both targets were met, yellow means only the adaptive target was met, and red means the adaptive target was missed. Gray indicates nothing is due for a discrete target. The difference shown for the period is relative to the adaptive target. Overall pace stays on the original schedule. Light markers on the progress bars show expected values. A range has two markers. Comparisons use unrounded values. Fixed thresholds for averages, latest values, minima and maxima do not change.

## Appearance

Use the sun or moon button in the navigation, or choose a preview under **Settings → Appearance**. Your theme follows your tracker in PostgreSQL.

## Storage

The app stores a single tracker across 22 relational PostgreSQL tables. Each ordinary save sends only changed records. All browsers using the same backend share that tracker. Before upgrading an existing database, follow the [migration and backup steps](DATABASE_MIGRATION.md#moving-from-the-original-tracker). Run `npm.cmd run db:up` once to provision the restricted local login and apply migrations. Subsequent upgrades use `npm.cmd run db:migrate`. App startup verifies the schema without changing it. Scheduled letters are hidden in the interface until delivery. Database records and backups include their text.

Use `npm.cmd run db:export` for a complete backup and keep an encrypted copy off this device. See [Database migration and recovery](DATABASE_MIGRATION.md) for setup, verification, recovery, Supabase and self-hosted PostgreSQL instructions.

## Star chart

Open **Ursa Major** on Today to inspect coordinates and apparent magnitudes for the Big Dipper. The fixed reference chart uses a polar equidistant projection of J2000.0 coordinates. It does not predict local sky visibility. The sidebar orbit represents the fraction of the calendar year elapsed.

The [chart](src/Atlas.jsx) and [cropped catalog](src/ursa-major.json) are adapted from [Astronexus HYG v4.1](https://github.com/astronexus/HYG-Database/tree/main/hyg) under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The excerpt includes stars brighter than magnitude 9 in the chart area. Rows contain right ascension in hours, declination in degrees, apparent magnitude and an optional star name. Coordinates are rounded for display.

## Previous artwork

The built-in ImageGen tool adapted the original night illustration for the [light mode dawn banner](public/observatory-dawn.png) using this prompt.

> Use case: lighting-weather. Reference image is the existing astronomy dashboard banner in night mode. Make a matching LIGHT MODE banner. Keep the very same extra-wide 3:1 composition, same detailed astronomical observatory with silver dome and telescope on the right, same mountains, same painterly gouache texture and scale, same delicate crescent moon and twinkling stars. Change the lighting to luminous pastel early dawn, rich soft periwinkle and lavender blues in the sky, with a peachy-pink and pale golden sunrise glow near the horizon and soft glowing wispy high clouds on the right, faint remnants of the Milky Way and a few glowing stars. The left 45% must be very light and quiet almost white silvery lavender-blue open sky with minimal detail, as it will be under dark text. The right half has distinctly richer, medium periwinkle sky. Beautiful deep indigo pine silhouettes and layered blue-violet alpine ridgelines at bottom, lovely bright warm sunrise sunlight on the observatory's silver dome. Maintain the same vertical placement as the reference and keep major subjects between 30% and 75% image height for a wide crop. Sky must be much brighter than the original, high key. No text, logos, people, layout or UI. Do not add a sun.

The [observatory illustration](public/observatory.png) was created with the built-in ImageGen tool using this prompt.

> Use case: illustration-story. Create an ultra-wide 3:1 aspect ratio full bleed panoramic illustrated landscape for a luxury astronomy app. No text or UI. A quiet mountain-top observatory under a star-filled midnight sky, cinematic and exquisite. A single iconic astronomical observatory on a dark indigo rocky outcrop at x=81% (very far right), crisp detailed silver lavender domed building with a short telescope sticking out pointing upper left and two tiny warmly glowing windows, rim-lit in peach, surrounded by a few silhouettes of conifers. Its dome apex at y=40%, its base at y=70%. A small glowing pale gold crescent moon suspended above the distant ranges at x=61%, y=36%. Fine powdery stars and a few striking 4-point twinkle stars in a gorgeous Milky Way nebula band streaming diagonally up from the horizon toward the upper right, with a single delicate shooting star. Very dark inky indigo sky on the left gradually brightening to rich ultramarine, periwinkle and violet with a luminous narrow band of dusty pink and apricot twilight low on the right horizon. Layers of distant jagged indigo mountains and pine forest in the bottom quarter only. Left 40% is empty dark blue night sky with sparse tiny stars for future type, no focal points on the left. Premium hand-painted landscape illustration with stylized graphic shapes, subtle atmospheric grain and delicate light, reminiscent of a beautiful vintage astronomy travel poster with modern digital gouache detail. Important elements are in the middle 55% of the height so top & bottom may be cropped. No people, no typography, no borders, no graphic overlay, no lettering, no labels or logos.
