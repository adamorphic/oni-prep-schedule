# ONI Prep Schedule

The prep-bay TV board and the schedule app for Otto Nemenz International.

- **TV board:** `https://oni-prep-schedule.adam-50b.workers.dev/`
- **App (day / week / month / search / requests):** `…/app`

## How it fits together

```
Google Sheet ──► Apps Script (doGet) ──► src/worker.js ──► TV board (public/index.html + tv.js)
                        │
                        └──────────────────────────────► App (public/app.html + app.js) — still direct
```

- **`public/`** is the website. Cloudflare serves these files as they are.
- **`src/worker.js`** is the small server behind `/api/tv`. It pulls the schedule from
  Apps Script at most about once a minute and keeps the last good copy in Workers KV.
  If Google is slow or down, the TV gets that copy and shows an "out of date" bar once
  it's more than 8 minutes old.
- **`wrangler.jsonc`** is Cloudflare's settings for the above. If the Apps Script is ever
  redeployed as a *new* deployment, its URL changes: update `GAS_URL` there.
- Comments, requests and attachments in the app go to a separate Worker,
  `oni-schedule-api` (not in this repo).

## Making changes

Every push to **`main`** goes live on the main address within about a minute.

To try something first, push it to the **`preview`** branch. It appears at
`https://preview-oni-prep-schedule.adam-50b.workers.dev/` and leaves the main address alone.
Merge into `main` when it looks right.

## Sheet conventions

Day tabs are named by date, like `2026-12-2` (zero-padding such as `2026-12-02` also works).
Headers are found by name: Production Company, Job Name, Prep Location, Prep Tech, DP, AC,
Order No.
