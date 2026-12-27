# Performance baseline

Numbers are only useful if you know what produced them. Every entry records the date,
the commit, the library and the measurement method, because all three change the answer.

## 2026-12-27 09:44 +05:45 - the city before city-real

Commit `618b5ed` (labels at 11px on a phone), live at https://framedshoot.github.io/city/

**Library:** the full UMD three bundle, `vendor/three.min.js`, 669,884 bytes. NOT the
tree-shaken build. The slim build was tried and reverted the same morning (`816aac5`)
because six symbols it had dropped left `city-light.js` dead inside a try/catch: the
city drew with no sun, no sky and no night, with no error on the page. If you compare
numbers against a run from between 09:22 and 09:37 that day, they were taken on the
slim bundle and the city had no lighting.

**Method:** `?3d=1`, real Chrome at a viewport whose `innerWidth` was asserted, read
from `window.CITY_ARCH.stats()` after the staged jobs reported 0.

| viewport | triangles | draw calls | staged | workers | trees | cars | houses | buildings |
|---|---|---|---|---|---|---|---|---|
| 360 x 640 (true, asserted) | 36,510 | 33 | 0 | 25 | 239 | 20 | 15 | 10 |
| 1280 x 800 | 18,546 | 22 | 2 | 25 | 239 | 20 | 15 | 10 |

The 1280 row was read mid-stage; the 360 row is the full city. Compare like with like.

**Load, throttled to stand in for a Mi A1** (CDP 4x CPU, 1.6 Mbps, 150 ms latency),
at 360 x 640:

- 4.3 s - `CITY_ARCH` first exists, 5 staged jobs outstanding
- 8.9 s - 8 of 10 buildings
- 14.7 s - staged 0, full city

**What this baseline cannot be used for.** `city-real` retires `city-light.js` and
brings its own rig, sun and fog. Triangle and draw counts after that are not
comparable to these, and neither is the load time, because the light module currently
owns the render call. Start a new entry when it lands.
