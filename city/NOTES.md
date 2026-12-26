## 17:48 room polish + report sent
- 2D: fit-to-viewport scale (PX computed from window), labels deferred to a pass after all people are drawn, collision-shifted upward, clamped inside canvas, 6px bold, role only, state as a coloured dot.
- 3D: hands moved closer/lower (0.6 m) with four finger boxes.
- Deployed 9d5cf0c with a state refresh (17:48:14, 26/21/1/4/0).
- Verified live: noindex on /city/, /city/2d.html, /city/room.html; robots.txt 200 Disallow: /city/.
- Sent parent: access code WBZD-FLHN, the noindex URLs + responses, the two live frames (pair + full size), capacity line (all buildings, same weight), and the honest vote/command answer (missing write path; copy-order button vs tally spec).
- Open: parent to choose copy-order button or vote-tally spec. 2D furniture still slabs; front floor bare; FP hands blocky.

## 18:14 - board, ceiling, nameplates, shorter order, light falloff (c208c81)
- order sentence drops the state clause: "Instinct: Production, the Look test desk. Tell me what it is on and when it lands."
- ceiling underside is MeshBasic cream: a lit material up there renders black, so the room had a void for a sky.
- desk tags moved off the wall onto the desks as nameplates (y 0.99, scale 0.98x0.25), so nothing sits over the board.
- board carries rows [{label,value,tone}] from room-data.js; both views lay out one number per line with the value right-aligned.
- 3D board raised to centre 1.95, texture 512x320 rows at 46px.
- 2D board uses an affine transform onto the sheared parallelogram. Still spills past the board's lower edge: that board is only ~90px tall on screen and four labelled rows do not fit legibly. Open: show title + headline number only in iso, detail in first person.
- lighting: hemisphere 0.72->0.34, ambient 0.14->0.07, window 1.35->1.85, spots 3.0->4.4 tighter falloff. This is the single change that moves the room furthest toward the references.
- city default frame: OVERSCAN 0.78, desktop zoom 0.92 (a8abbef), trees 110. Near dead strip gone.
- state refreshed 18:09:07, 26/21/1/4/0.
