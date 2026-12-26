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

## 18:19 - password gate, isometric light slice
- gate.js: one hash, field is type=password, placeholder "password", no forced capitals, no mask. Old eight-character code and the first password both fail on the live page (tested with playwright at 430x860).
- final hash 34eb7658... only its SHA-256 is in the page; nothing else stored.
- room-2d.js: warm pool under each desk lamp (iso-projected rings, rgba(255,186,92)), window wedge widening off the wall (alpha .20), isometric board cut to title + headline number "5/5 at work".
- NEXT, in this order: (1) measure draw calls / triangles / frame time / fps on a throttled low-end profile at 360x800 and 1080x1920; (2) isometric density pass (books, floor boxes, cables, paper stacks, angled chair) with instancing and baked pools inside that budget; (3) tally field in state.json from build_state.py with an explicit unreadable state and a "not voted yet" line.

## 18:26 - decisions parked (no code)
- Analytics section: back in the rail as a section, but only when it has real numbers; otherwise "the channel numbers cannot be read right now". Source: the channel metrics desk is sending a fresh 7-day slice (per film: channel, publish date, views, subscribers gained). No YouTube integration exists in the tool surface, so the slice has to be handed over.
- state.json is in a PUBLIC repo. The gate hides the page, not the file. Public-safe only: views, publish date, channel, trend. Retention and anything Studio-only must never go in it.
- Chat view: parked pending Ankit's answer. The Cloudflare Worker + KV spec was accepted in shape but needs an account, so it is not built. The encrypted-file-in-the-repo alternative was rejected: git history is permanent, the ciphertext can be ground offline, so no agent conversation goes into a public repo even scrambled.
- If a Worker is ever approved: PBKDF2-SHA256 600k, AES-GCM 256, random salt+IV, WebCrypto only, rolling window, and two limits on the page ("as of <time>", "protected by the page password and nothing stronger"). Page must render normally when the feed is down.
- Queue: (1) performance measurement on a throttled low-end profile at his phone resolution - draw calls, triangles, frame time, fps - stated as a profile, not as his phone; (2) isometric density and baked lamp pools inside that budget, with instancing and no real-time shadows on phone; (3) tally field in state.json with an explicit unreadable state and a "not voted yet" line; (4) Analytics when the slice lands.

## 18:29 - queue after tonight's requests (nothing built)
1. performance measurement: draw calls, triangles, frame time, fps on a throttled low-end profile at 360x800 and 1080x1920; say "profile", not "his phone".
2. isometric density + baked lamp pools inside that budget (instancing, no real-time shadows on phone).
3. tally field in state.json with explicit unreadable state and a "not voted yet" line.
4. Analytics: slice file /downloads/youtube-slice-2026-12-26-10d6624d.json (15 films, Deep Index + ZippyCast, 20-26 Dec, views only). Builder fetches/merges into state.json as analytics {as_of, channels[{name, films[{title, published, views}]}]}. Draw: per-channel scale stated, films grouped by channel sorted by views with publish date, totals (Deep Index 2536/9, ZippyCast 127/6), and a line that a trend needs more than one slice. Do NOT claim a trend from one slice; the "views arrive late" reading was wrong - the two newest Deep Index films are the biggest (926, 755).
5. Settings page: password field that normalises + SHA-256s locally and shows a copyable "set the city password to <hash>" line; says it goes live when Instinct sets it; shows password last-changed from state.json; no localStorage change, nothing sent, no other toggles.
6. Events panel: events[{ts, kind, building, text}] in state.json from real sources (task completions/failures, todo status changes, commits/deploys, publishes). Rendered as a "today" list and hung on the building. Empty means "nothing recorded yet"; unreadable says so.
7. Chat view: parked pending Ankit's answer on the account. Encrypted-file-in-repo rejected (permanent git history + offline attack).

## 18:40 - the room as a place (from Ankit's hand sketch). NOT BUILT.
Sketch: /downloads/3457a4c1-a7eb-44bc-a430-df860e5d199f-8fb1f942-6e8574be.jpg
Layout: building name + back top left; numbered floor strip down the left edge; live workers top right; controls (view mode) on the right, both panels can be hidden; the office view is the centre and IS the interface - "no need for buttons around here, I can click on a worker directly and order him"; top floor has the CEO room and a meeting room; "when I call them they actually come in, using elevator or the stairs".

Pieces 1-3 (one run, after measurement + density):
- room-data.js gains floor + floors; header reads "floor N of M"; floor strip is real, floors with no plan say "no floor plan yet".
- delete the bottom order bar; click a worker -> card on them with the same sentence + Copy.
- live workers + controls become edge panels with a hide toggle, open on a fresh load.

Piece 4 (own run): the arrival. Presence follows the data: working = in the room, waiting/idle = NOT in the room (empty chair). Calling an absent worker walks them in from the door/lift to their desk and they sit. Once called they stay seated until the data changes (per-session page memory, never in state.json); the card still shows the real state.
- One line in the room, once: calling a desk sends the order to the worker there; it is not a claim that an agent moved.
- Do NOT polish anything around the current room frame (the bottom bar especially) - it is being replaced.

Sitting (same run, second step, walk first): he can take a chair in the top-floor meeting room; seated eye height, collision with the table, roster of who else is in the meeting. Walk first, chair second; if the budget runs out after the walk, say so rather than ship a broken chair.
- Roster: STRICT. No meeting state added to worker data just to fill seats, no calendar read into a public file. Until a publishable roster exists the seats are empty and the room says no meeting is recorded. Desk names only if it is ever built, and that is Ankit's decision.
- His own chair is the only entry in the room that does not come from the data, because he is in it. Comment that in the code so nobody extends the exception.

## 18:50 - perf readout, the stall, the red light
- ?perf=1 on the city page shows a 10 s readout: fps, worst frame, draw calls, triangles, and a line saying it measured this device. Frame gaps > 3 s are ignored (tab backgrounded / screen off), otherwise a sleep reads as a nine-second frame.
- Profile: 6.6 fps, worst 400 ms, 55 draw calls, 40,441 triangles in software GL at 360x800. The fps is a container profile, not a phone; draw calls and triangles are the hardware-independent facts and they are small.
- STALL = shader compilation: 75% of samples in getProgramInfoLog (SwiftShader building programs). On a GPU it is smaller, but every new material type compiles a new program, so the density pass must reuse a small material palette, not one material per object.
- RED LIGHT: markBottleneck() puts one light on the building with the most waiting; no waiting = nothing in the scene (a real state). BUT the waiting building projects to x=401 on a 300 px canvas at 360x800 - it is off-frame, so the light cannot read. Fix is the HUD waiting pill naming the building (or an edge arrow); awaiting main's pick.
- UI notes for the room rebuild: floor strip lifts on TOUCH (pointerdown), not hover; one colour palette in one place (CSS variables) that the rail, panels, strip, cards and new sections all read from. Second time consistency has come up - do not type hex into panels.

## 18:54 - mockups first (new default), and what the mockups showed
- Standing instruction from main: for anything visual, the FIRST thing Ankit sees is a still of the intended result, labelled MOCKUP - not a working build. Build after he has looked. If the build differs, say why.
- Mockup harness (not deployed): /workspace/mock.html + /workspace/citytest/shootmock.js, 360x800 at DPR 3. Backgrounds are real renders from /city/room.html with the page's own chrome hidden (phoneframes.js). Output: /downloads/mock-iso.png, /downloads/mock-fp.png.
- The mockups show: building name + back (top left), numbered floor strip 1-7 with 3 current (left), live workers (top right), controls with the view toggle (right), both foldable, worker card with the order + Copy on the worker, arrival as a dotted path from the lift.
- Finding to settle: in portrait the isometric room only fills the middle third of the screen (wide room, tall viewport, fit-to-width). Recommend scaling up and cropping at the sides on phones rather than showing a whole office nobody can read.
- Still open from earlier: the HUD waiting pill must NAME the building (same words as the map label) and must not appear when nothing waits; two zeros say different things.

## 19:00 - mobile is 2D only; landscape attempted and reverted
- room.html no longer script-tags three.js. CITY_CAN_3D(): a touch-first screen under 820pt is a phone -> never offered 3D; anything else must return a WebGL context. CITY_LOAD_3D() injects vendor/three.min.js then room-3d.js on the First person click. Verified: 360x800 touch never requests three.js and hides the tab; 1280x800 loads both.
- Phone cost of the 2D room: ~30 KB (room-2d 15 + room-data 5 + state 6 + gate 4), one canvas paint, no loop. The 3D page was 705 KB including 654 KB of three.js.
- First person portrait: lens 57 deg, pitch -0.19, camera z = d - 0.85; workers panel folds to a pill under 520 px.
- LANDSCAPE (reverted, not deployed): removed the far box ring, added grass plane + river band + bank + instanced tree clumps, shrank the ground slab from W+50 to W+10 so the landscape can show. Measured draw calls went 55 -> 83 and triangles 40k -> 76k with only five new meshes, so the cost is unexplained. DO NOT ship until the number is explained. Note: the river is outside the default camera and does not read.
- Bridge / home side (main): two banks, work city one side, small repeated houses the other, one bridge, commuters that are the same people as the desks, crossing slowly. Same piece of work as the landscape.
