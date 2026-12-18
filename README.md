# Bronco Forte Desk

A personal band-admin tool, installable as a phone app (PWA). It shows one band task for the
day, what is due in the next seven days, and who is owed a reply, and it captures new entries.
The Directory tab lists the band's resources: venues, studios, bands, people, vendors and so on.
The Projects tab gives each project (a tag of Kind `project`) a page with its goal, dates, next
steps, waiting-ons, the people and places involved, and a dated history from progress notes.

## How it fits together

- **Tracker:** the `Entries` tab of the Bronco Forte Tracker Google Sheet. The app reads columns
  A to O and writes status, closed date, deadline, start, tags, links and new rows. Column M (`Days left`) is a
  formula in the sheet; the app never writes to it. Column N (`Links`) holds resource IDs.
- **Directory:** the `Resources` tab (A to P, one row per R-### resource). The app adds rows
  (Add > Resource, status `valid`, source `App`) and edits B to K; it never changes Status.
  Entries take their city and state from the resources they link to.
- **Tags:** the `Tags` tab (Tag, Description, Added, Parent, Kind, Related). Parent rolls a tag
  up into a broader one; Kind groups tags, and Kind `project` marks a project.
  Project tags also use G Goal, H From, I To (yyyy-mm-dd) and J Status (active, paused, done).
- **On the device:** the last copy of the tracker, entries set aside with "Not today" (for that
  day only), and any changes made while signed out or offline. Those upload on the next sync.
- **Sign-in:** Google OAuth with the `spreadsheets` scope, by full-page redirect, using the same
  web client as Practice Console. The client ID in `index.html` is public by design. Access
  tokens last about an hour, so the app shows **Connect** when it needs a fresh one.
- **Apps Script connection (preferred):** `apps-script/band-desk-api.gs`, a second file in the
  tracker's Apps Script project, deployed as a web app (Execute as: Me, access: Anyone). The app
  POSTs `get` / `put` requests with a secret key (Script Properties `BAND_DESK_KEY`); requests
  without it are refused. It reads Entries A:O, Tags A:J, Resources A:P and writes only those
  columns, never Entries M; other tabs are out of reach. Once the device has the URL and key
  (footer > **Connection**, or the setup link that `bandDeskSetup` logs), the app never asks for
  Google sign-in. With no connection saved, it uses Google sign-in as below. Saved per device in
  `bd.conn`. Setup steps are at the top of the script.
- **Daily brief:** a separate scheduled task reads the same sheet each morning. It does not
  depend on this app.

## Files

- `index.html`: the whole app (markup, styles, script)
- `apps-script/`: `brief-email.gs` (daily brief email) and `band-desk-api.gs` (the app's backend)
- `sw.js`: service worker, network-first with a cached copy when offline
- `manifest.webmanifest`, `icons/`: install metadata

Hosted with GitHub Pages from the `main` branch root.

## Shared sign-in

Practice Console, Band Desk and Diet Desk are all served from christianklepac.github.io and use the
same Google OAuth client, so they share one Google pass in localStorage (`gh.auth`, with
`gh.consented` and `gh.silentAt`). All three request the same scopes (Sheets plus `drive.file`),
so a sign-in in any of them works for the others. When the pass expires, each app first tries a
silent renewal (`prompt=none`) and shows Connect only if Google needs the person.
Band Desk remembers the account that last loaded the tracker (`bd.acct`) and passes it as
`login_hint` on renewals, so a renewal doesn't drift to another signed-in Google account. The
footer names the signed-in account and has **Switch Google account**, which clears this app's
pass and the shared `gh.auth` and opens Google's account picker (`prompt=select_account`).
If Sheets answers 403 or 404, the app treats it as a wrong-account problem: the banner names the
account and offers Switch Google account, and queued changes stay on the device. Because the
apps share one origin they also share Cache Storage: each service worker deletes only its own
old caches (`pc-v*`, `bd-v*`, `kk-v*`), and `pc-img` holds Practice Console photos.
