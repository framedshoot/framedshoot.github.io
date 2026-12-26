# Live URLs

Every address we own, what it actually serves, and when it was last checked.
**Read this before you put a link in front of Ankit.** Last full check: **2026-12-26 13:50 NPT** (all rows fetched live and inspected, not copied from memory).

| # | Address | What it actually serves | Status | Checked |
|---|---------|------------------------|--------|---------|
| 1 | https://framedshoot.github.io/studio/ | Framed Studio — Owner & Agent Console (the dashboard he asked to be locked down). **A lock-down rebuild of this page is landing now**; until it does, this serves the older open version. | Live, changing today | 2026-12-26 13:50 |
| 2 | https://framedshoot.github.io/city/ | Operations City — the live agent city. Reads `city/state.json` beside it. | Live | 2026-12-26 13:50 |
| 3 | https://framedshoot.github.io/ | Aesthetic Frame landing page (the app download page, title "Aesthetic Frame — the camera that looks first"). | Live | 2026-12-26 13:50 |
| 4 | https://framedshoot.github.io/app.apk | The Android build itself (70 MB, `application/vnd.android.package-archive`). | Live | 2026-12-26 13:50 |
| 5 | https://framedshoot.github.io/update.json | Update manifest the app reads: `latestVersionCode` 33 / `3.5.7`. | Live | 2026-12-26 13:50 |
| 6 | https://framedclone-backend.ankitjpt7.workers.dev/ | Cloudflare Worker: the app's API, **not a page**. `/health` → `{"ok":true,"db":"up"}`, `/update.json` → manifest, `/stats` and `/visits` → 401 without the read key. | Live | 2026-12-26 13:50 |
| 7 | https://framedstudio.surge.sh/ | **STALE.** An older copy of the console ("Framed Studio v2 — Real-Data Owner & Agent Command Center"). It answers 200, which is exactly the trap: it looks live and is not the current build. Superseded by #1. **Never send this one.** | Stale — do not link | 2026-12-26 13:50 |

## Rules for using this file

- A link goes in front of Ankit only if it is in this table with status **Live** and a check from the same day.
- The Surge address stays listed so nobody rediscovers it and mistakes it for the current console.
- When you publish something new, add its row here with the check time. When something is replaced, mark it stale here rather than deleting the row.
- The worker endpoints are an API. Do not paste them to anyone as if they were a page to open.
