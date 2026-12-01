# ARPG Seasons development and maintenance

A lightweight Windows-first desktop widget for ARPG season information and countdowns. Version 1.2 adds a resizable standard application mode with PoE 1 economy snapshots and external build resources; version 1.1 introduced signed, user-approved application updates through GitHub Releases.

## Stack

- Tauri 2
- React 19
- strict TypeScript
- Vite
- CSS Modules

## Prerequisites

- Node.js 22.18 or newer (the season publisher uses Node's built-in TypeScript support)
- Rust stable with Cargo
- Microsoft C++ Build Tools and WebView2 on Windows

## Commands

```sh
npm install
npm run dev
npm run typecheck
npm test
npm run build
npm run seasons:check
npm run seasons:update
npm run tauri dev
npm run tauri build
```

## Production build

For a manually installable standard client, run `npm run package:windows` on Windows. It builds the default application without the personal reviewer and writes `local-packages/ARPG-Seasons-<version>-Windows-x64.zip`. The archive contains a per-user NSIS installer, `INSTALL.txt`, and `SHA256SUMS.txt`. Generated packages are ignored by Git. This command does not require the updater signing password and disables updater artifact generation only for this build; it does not change the public signed-release configuration. Do not upload this local installer as a signed updater release.

The public GitHub README is intended for end users. Maintain installation guidance in `docs/INSTALL.md` and developer/reviewer instructions here.

The current development release is version `1.2.1`; updater support was introduced in `1.1.0`. Run `npm run release:windows` on Windows to build the per-user NSIS installer and its Tauri updater signature. Set `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` in the current shell first; the script uses the private key at `%USERPROFILE%\.tauri\arpg-seasons-updater.key` unless `TAURI_SIGNING_PRIVATE_KEY` specifies another key. The release script copies the distributable installer and `.sig` file to the project root. The installer adds ARPG Seasons to the Windows installed-apps list and provides standard uninstall support without requiring administrator access.

Release builds use the production icon set in `src-tauri/icons` and embed the ARPG Seasons product name, version, description, publisher, and copyright metadata. Builds are unsigned until a Windows code-signing certificate is configured, so local test installations may show a SmartScreen warning.

Before publishing a release, verify a clean install, first launch, tray behavior, launch-at-startup opt-in, upgrade over the previous version, and uninstall on a Windows test machine.

## Application releases and updates

Application updates are delivered from GitHub Releases and are separate from season-data refreshes. The widget checks for a newer signed release shortly after launch, every six hours, and on demand from Settings. It never installs without the user choosing **Update and restart**.

The private updater key must never be committed. Add its full contents to the `TAURI_SIGNING_PRIVATE_KEY` GitHub Actions secret and its password to `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep an independent secure backup of both: installed clients will reject releases signed by a different key.

To publish, update the version consistently in `package.json`, `src-tauri/Cargo.toml`, and `src-tauri/tauri.conf.json`, commit the changes, then push a matching tag such as `v1.2.0`. The Windows release workflow runs the tests, builds the NSIS installer and signature, creates the GitHub Release, and uploads `latest.json` for updater discovery. Version `1.0.0` does not contain the updater, so existing users must install `1.1.0` manually once; later versions can update in-app.

## Phase 1 structure

- `src/app`: application composition
- `src/components`: widget presentation components
- `src/data`: bundled fallback season data
- `src/features/seasons`: domain types, validation, loading, and date utilities
- `src/features/settings`: small, defensive local preference storage
- `src/platform`: isolated native-window calls
- `src/styles`: global tokens and base styles
- `src/themes`: typed, game-specific visual definitions
- `src-tauri`: minimal native application shell and configuration

## Season data

When a confirmed countdown reaches zero, its title and start date become the current season in both expanded and compact modes. The next-season panel resets to "Next season has not been announced" and the old progress bar disappears. This also works offline and on restart, while a background refresh checks for newer announcements. Estimated dates remain tentative and show the launch transition instead of becoming current. Derived rollover leaves source/cache timestamps unchanged so newer remote data can still replace it.

The maintainable static source is `data/seasons.json`, with a packaged fallback at `src/data/default-seasons.json`. `SeasonService` supports the required `remote → cache → bundled` fallback chain and also exposes separate local-load and refresh operations so the future UI can render immediately before attempting the network.

Applications built from this version fetch the repository's raw `data/seasons.json` shortly after launch and every six hours, caching only newer validated datasets. Previously installed builds retain their existing daily refresh interval until upgraded, but still receive published season updates automatically. Set `VITE_SEASON_DATA_URL` at build time only when a different static endpoint is required.

The `Monitor official season sources` GitHub Actions workflow checks all seven games every six hours and can also be dispatched manually. It extracts named season launches and precise timezone-qualified launch times, validates the resulting dataset with the same schema as the app, runs the tests, and commits verified changes to both season files on `main`. Installed clients receive these changes through their existing data refresh without a new installer. The schedule is best effort, not an instant notification service; source scanning and client refresh can together take about twelve hours, plus GitHub scheduling delays.

Sources are configured in `scripts/season-sources.mjs`: developer-published Steam announcements for Path of Exile, Path of Exile 2, and Last Epoch; Blizzard's official news feeds and article bodies for Diablo IV and Diablo II: Resurrected; and the official Project Diablo 2 and Torchlight: Infinite homepages. Third-party Steam news and off-site article links are rejected. Source failures preserve existing season information and appear in the scan report and review issue.

Automatic extraction is deliberately conservative. It does not interpret every possible announcement format. Missing times/timezones, conflicting titles or dates, changes to an already-confirmed launch, and preview/beta/stream announcements require review. When a year is omitted, the parser uses the nearest occurrence of that calendar date to the publication date, or to the scan date for an undated homepage. Equally near occurrences remain ambiguous. Invalid calendar dates and timezone abbreviations that disagree with daylight saving time are rejected. These cases retain the existing data and maintain a deduplicated `season-data` issue; no guessed countdown is published. Adding support for a new announcement format requires updating the extractor and its tests.

**PoE 1 launch-time policy:** An explicit `Path of Exile:` or `Path of Exile 1:` release/play headline with a date and PST/PDT marker may use the maintainer-authorized fallback of **4 PM America/New_York** on that date (EST in winter, EDT in summer). The scanner publishes this time as `estimated`, never `confirmed`. This exception applies only to PoE 1, not PoE 2 or other games. Explicit launch times take precedence over the fallback, including when they differ; conflicting explicit announcements still require review. Estimated dates never automatically promote a season to current. No desktop/schema update is needed for this policy: existing clients already support estimated countdowns.

The November 2026 Covens of Umbra update was missed upstream, rather than lost in the desktop cache: the public dataset still had an unknown next season while the monitor completed successfully. The announcement filter placed a word boundary after the colon in `Path of Exile:`, rejecting normal headlines followed by a space. Extraction also failed to trim `Releases` from season titles and required an explicit clock time absent from GGG's Steam release headline. Regression tests cover those formats, the PoE 1 time policy, DST, idempotence, and replacement by explicit official times. Publish the scanner changes and both JSON datasets to `main` to deliver this repair to installed clients; an application release is unnecessary.

### December 2026 season repair (1.2.1)

The monitor was running successfully but could not interpret the Diablo IV and PoE 2 announcements. Diablo IV's Tyrael article names prior seasons as well as its new season, describes launch as "Sanctuary starting", and uses regional `PT` rather than `PST`/`PDT`. The scanner now takes the season name from the headline, isolates the launch introduction from reward dates, and resolves `PT` with `America/Los_Angeles` on the launch day. UTC instants display in the user's local timezone, including the local time and timezone abbreviation. Repeated or nonexistent DST wall times still require review.

PoE 2's **Full Release on December 11 PST** headline lacked the colon/season wording required by the old filter. Its body names **Conquerors of Wraeclast Challenge League**, rather than using a `Path of Exile 2:` title. Both formats now have regression coverage. The official announcement supplies a calendar day but no hour; it is stored as:

```json
"nextSeason": {
  "title": "Conquerors of Wraeclast",
  "startDate": null,
  "status": "unknown",
  "announcedStart": {
    "date": "2026-12-11",
    "timeZone": "America/Los_Angeles"
  }
}
```

`announcedStart` is an optional, backwards-compatible schema-1 field for an official day with an unknown exact start time. Validate its calendar day and timezone. Expanded and compact modes show the day in its announced timezone with **Time TBA**. Without an hour, there is no unique instant to convert to a local day, count down to, or promote to current. A later precise announcement replaces this field with a confirmed UTC `startDate`. Older clients safely accept the data and show the upcoming title; install 1.2.1 for the day/time-TBA presentation and visible local launch times.

The corrected datasets and scanner must be published to `main` for installed clients to receive them. This does not require a binary update for Diablo IV's new current season or PoE 2's announced title. A signed 1.2.1 release is needed to deliver the new display through the in-app application updater. The local installer is for manual installation and is separate from the signed release.

Run `npm run seasons:check` for a dry run, or `npm run seasons:update` to write eligible updates locally. Both commands write `season-source-report.md`; neither pushes changes. The workflow saves this report as an artifact. After an automatic update, the scanner is idempotent and does not keep advancing timestamps for unchanged data.

Season datasets use schema version `1`. Each configured game requires current-season details, a `confirmed`, `estimated`, or `unknown` next-season status, per-game timestamps, and UTC ISO timestamps for every available date. Additions must also be registered in `GAME_IDS` and pass runtime validation.

The expanded widget is data-driven across all configured games and handles confirmed, estimated, and unknown dates. Its centralized countdown updates once per second when seconds are visible (or once per minute otherwise), aligns updates to clock boundaries, clamps at zero, and requests fresh season data once at transition. Each game resolves through a typed theme map, keeping visual identity separate from season behavior.

Compact mode persists locally, changes the native window to a 430×136 widget, and presents the selected season and a minute-level countdown in two lines.

With widget mode disabled, the standard window remembers its size and exposes build and market resources. For PoE 1 it uses GGG's public hourly Currency Exchange feed to capture a local Chaos/Divine history, calculate a 24-hour comparison, and display a compact currency watchlist. Raw hourly responses are validated and discarded; only normalized snapshots are retained locally. Personal stash valuation is not available until an approved OAuth client can request `account:stashes` access.

The system tray can restore the widget, switch games, open settings, toggle compact mode or always-on-top, request fresh season data, and explicitly exit. Closing the window hides it to the tray. Selected game, display mode, always-on-top, and window position persist locally; positions from disconnected monitors are rejected and recentered on an available display.

The settings panel controls native launch-at-startup registration, always-on-top, compact mode, countdown seconds, season progress, and manual data refresh while showing the dataset timestamp. Startup is disabled by default and reconciled with the saved preference when the application opens. Single-instance protection restores and focuses the existing widget when another launch is attempted.

### Troubleshooting missing season updates

To activate automatic publishing, commit and push the workflow and scripts to `main` and ensure GitHub Actions is enabled. The workflow requests `contents: write` and `issues: write`; repository/organization policies and branch protection must permit the Actions bot to push data commits to `main`. If a push is rejected, the workflow fails visibly instead of claiming publication. You can test activation with **Actions → Monitor official season sources → Run workflow**. No secret, API key, backend, or desktop scraping is required.

If an announcement needs review, verify it and update both `data/seasons.json` and `src/data/default-seasons.json`, advance the dataset `updatedAt` and affected game `lastUpdated`, then commit and push to `main`. Installed clients accept only newer validated datasets. Use **Check Season Data** to refresh immediately; no installer release is needed when the configured public data URL works. The monitor does not modify application binaries or publish an application release.

The configured raw GitHub URL must be accessible without signing in. A private repository returns HTTP 404 to installed clients even when Actions and authenticated Git operations succeed. Do not embed a GitHub token in the app. Either make the repository public with owner approval or publish data in a separate public repository and rebuild the app with `VITE_SEASON_DATA_URL` pointing there. The existing binary updater also requires publicly accessible GitHub Releases.

### Personal season reviewer

The personal Windows build adds a **Personal reviews** button and opens a review popup when it finds new pending announcements. Only ambiguous announcements enter this queue; verified announcements still publish automatically. Standard builds do not show review controls, fetch the review queue, or register the native publishing/credential commands.

To activate:

1. Push the monitor, `.github/workflows/season-review.yml`, scripts, and `data/season-reviews.json` to `main`. Both workflows need permission to push data commits to `main`; they share a concurrency group so scans and review decisions do not publish simultaneously.
2. Build your private installer with `npm run reviewer:build`, or run `npm run reviewer:dev` for development. These commands use the `personal-reviewer` Cargo feature and `src-tauri/tauri.reviewer.conf.json`. The separate **ARPG Seasons Reviewer** name and application identifier allow it to coexist with the public client. Do not distribute this installer as the public release. Public release workflows use the default build, which excludes the reviewer commands.
3. Install the reviewer build and open **Personal reviews**. Enter a fine-grained GitHub token belonging to **StephenBergman**, restricted to **ARPGTracker**, with **Actions: read/write**, **Contents: read**, and the automatically included Metadata access. Enter it only in the client, never in source files or this repository. The native process checks the account identity and stores the token in the current Windows user's Credential Manager. **Disconnect** removes that saved credential. No token is returned to JavaScript after setup, embedded in an installer, or sent to other clients.

Each pending item shows its game, official source, a short excerpt, the reason it needs review, and currently published season details. Correct the proposed title and choose current or next season. Enter launch times in **UTC**, and distinguish confirmed, estimated, or unknown dates. Unknown dates can publish an announced next-season title without creating a countdown.

**Approve & publish** dispatches the owner-only GitHub review workflow. It revalidates the queue and season schema, rejects a changed baseline, runs the tests, and commits the shared dataset and bundled fallback together with the decision record. The popup confirms publication only after the committed queue says approved. Other clients receive the change on their next automatic or manual season-data refresh. Workflow failures and pending publication remain visible instead of showing a false success.

**Deny** records the decision without changing public season data. The same evidence is suppressed on later scans, including automatic extraction; changed evidence can create a fresh review. Approvals, denials, source fingerprints, and short excerpts live in `data/season-reviews.json`. These are public repository metadata; the credential remains private. Stale proposals are superseded instead of overwriting newer data.

The personal client checks the queue at startup, every six hours, and when you choose **Refresh**. It briefly polls every five seconds while a submitted decision is publishing, for up to three minutes; otherwise it does not poll frequently. Closing a popup leaves its review pending. This build disables ordinary application update checks so a public installer cannot replace it and remove its review controls; update it by rebuilding/installing your personal build. Season-data updates continue normally. The personal installer does not generate signed updater artifacts.

PD2 Season 14: Alliance is recorded as October 23, 2026 at 17:00 UTC, interpreting the official homepage's "10am PST" as 10am Pacific local time (daylight time on that date), consistent with its prior reset convention. Season 13 remains current until the confirmed launch time; at that time the widget automatically displays Season 14 as current.
