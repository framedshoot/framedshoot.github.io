# Live URLs

Every address we own, what it actually serves, and when it was last checked.
**Read this before you put a link in front of Ankit.** Last full check: **2026-12-30 16:59 NPT** (all rows fetched live and inspected, not copied from memory).

| # | Address | What it actually serves | Status | Checked |
|---|---------|------------------------|--------|---------|
| 1 | https://framedshoot.github.io/studio/ | Framed Studio — Owner & Agent Console (the dashboard he asked to be locked down). **A lock-down rebuild of this page is landing now**; until it does, this serves the older open version. | Live, changing today | 2026-12-26 13:50 |
| 2 | https://framedshoot.github.io/city/ | Operations City — the live agent city. Reads `city/state.json` beside it. Unchanged address when the front door changed on 30 Dec: the city did not move, it was already here. | Live | 2026-12-30 16:59 |
| 2a | https://framedshoot.github.io/city/2d.html | The 2D desk view of the city, same data. | Live | 2026-12-30 16:59 |
| 3 | https://framedshoot.github.io/ | **The front door.** Aesthetic Frame landing page — the app download page, title "Aesthetic Frame — the camera that looks first". Ankit's answer on 30 Dec 16:54: the app page is the front door, the city sits behind it. | Live | 2026-12-30 16:59 |
| 3a | https://framedshoot.github.io/app.html | Same page's old address. Now a one-line redirect to `/`, so every link already in the wild still lands on the current page instead of a stale copy. Kept, not deleted, for exactly that reason. | Redirects to `/` | 2026-12-30 16:59 |
| 4 | https://framedshoot.github.io/app.apk | The Android build itself — 75,056,139 bytes (71.6 MB), `application/vnd.android.package-archive`. Every download button points at this absolute URL, so it works from `/` and from any old path. | Live | 2026-12-30 16:59 |
| 5 | https://framedshoot.github.io/update.json | Update manifest the app reads: `latestVersionCode` 35 / `3.5.9 (test)`. | Live | 2026-12-30 16:59 |
| 6 | https://framedclone-backend.ankitjpt7.workers.dev/ | Cloudflare Worker: the app's API, **not a page**. `/health` → `{"ok":true,"db":"up"}`, `/update.json` → manifest, `/stats` and `/visits` → 401 without the read key. | Live | 2026-12-26 13:50 |
| 8 | https://framedshoot.github.io/work/ | The work page — the portfolio rows, including a link to the app page. | Live | 2026-12-30 16:59 |
| 7 | https://framedstudio.surge.sh/ | **STALE.** An older copy of the console ("Framed Studio v2 — Real-Data Owner & Agent Command Center"). It answers 200, which is exactly the trap: it looks live and is not the current build. Superseded by #1. **Never send this one.** | Stale — do not link | 2026-12-26 13:50 |

## Rules for using this file

- A link goes in front of Ankit only if it is in this table with status **Live** and a check from the same day.
- The Surge address stays listed so nobody rediscovers it and mistakes it for the current console.
- When you publish something new, add its row here with the check time. When something is replaced, mark it stale here rather than deleting the row.
- The worker endpoints are an API. Do not paste them to anyone as if they were a page to open.
