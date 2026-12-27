/* Operations City - the camera. city-cam.js
   Presets, damping, transitions, auto-orbit and every input the city takes.
   ---------------------------------------------------------------------------
   HOW THE CITY DESK LANDS THIS

     import { createCityCamera } from './city-cam.js';

     const cam = createCityCamera({ scene, camera, renderer });   // one call
     // optional, all of them:
     //   THREE, landmarks, onTap, mount, autoOrbit, damping

     cam.go('skyline');        // or 'home' | 'street' | 'roof' | 'water'
     cam.home();               // the frame he opens to
     cam.toggleAutoOrbit();
     cam.resize();             // if your own resize runs
     cam.update(now);          // if you drive the tick yourself
     cam.dispose();            // removes listeners, its bar and its loop

   WHAT IT TAKES OVER, and what you must stop doing:
     - It owns the camera AND the pointer/wheel input on the canvas. Its
       listeners sit in the capture phase on the canvas's parent, so the old
       orbit/pan handlers in city3d.js never see a real event. Delete your own
       pointerdown/pointermove/pointerup/wheel camera block when you land this.
     - It owns camera.position, camera.fov, camera.aspect and
       updateProjectionMatrix. Do not call applyCamera() from the loop.
       If you leave applyCamera() in place the module keeps working: each frame
       it also mirrors its orbit into window.__city3d.set()/target, so your
       applyCamera reproduces the same frame. That bridge is only a safety net.
     - It does NOT touch renderer flags, the scene, lights, fog, pixel ratio or
       the DOM outside the one small camera bar it adds at the bottom right.

   TAPS STILL OPEN BUILDINGS. A tap (under 8 px, under 400 ms) is not a camera
   gesture: the module replays it to the canvas, so whatever pick handler the
   page already has opens the building or the worker under the finger. If you
   would rather route it yourself, pass onTap(x, y) and the module will call
   that instead of replaying.

   Zero assets, no globals of its own, nothing runs at import.
   --------------------------------------------------------------------------- */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/* Preset table. `az`/`pol` are the orbit angles (pol = 0 is overhead, PI/2 is
   ground level), `fov` is the lens, and `look` says what the shot has to
   contain - the fitter turns that into a distance and a target for whatever
   aspect it is given, so the same preset frames the same things on a 1280 desk
   and a 360 phone. */
// The module that builds the city is the only thing that knows where the water is,
// so on a tall frame it gets to say where the opening shot looks. Nothing is
// hardcoded here: if the module is absent or says nothing, the fit below stands.
function realPortrait() {
  const m = (typeof globalThis !== 'undefined') ? globalThis.CITY_REAL : null;
  if (!m || !m.portrait) return null;
  try {
    const p = (typeof m.portrait === 'function') ? m.portrait() : m.portrait;
    if (!p || p.distance == null || !p.target) return null;
    const t = p.target;
    return {
      x: (t.x != null ? t.x : t[0]),
      y: (t.y != null ? t.y : t[1]),
      z: (t.z != null ? t.z : t[2]),
      distance: p.distance
    };
  } catch (e) { return null; }
}

const PRESETS = [
  { id: 'home',    label: 'Home',    az: -0.50, pol: 1.07, fov: 42, look: 'district+bridge', fill: 0.88, lift: 0.4 },
  { id: 'skyline', label: 'Skyline', az: -0.42, pol: 1.29, fov: 36, look: 'district+bridge', fill: 0.92, lift: 0.6 },
  { id: 'street',  label: 'Street',  az:  1.571, pol: 1.13, fov: 55, look: 'district', fill: 0.86, fillY: 0.66, lift: 0.1 },
  { id: 'roof',    label: 'Rooftop', az: -0.90, pol: 0.62, fov: 44, look: 'district', fill: 0.74 },
  { id: 'water',   label: 'Water',   az:  0.16, pol: 1.40, fov: 52, look: 'district+bridge', fill: 0.96, lift: 0.2 }
];

const BAR_CSS = `
.cc-bar{position:absolute;right:12px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:8;
  display:flex;flex-direction:column;align-items:flex-end;gap:6px;
  font:600 11px/1 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
  -webkit-tap-highlight-color:transparent}
.cc-list{display:flex;flex-direction:column;align-items:flex-end;gap:5px;
  opacity:0;transform:translateY(6px);pointer-events:none;transition:opacity .16s ease,transform .16s ease}
.cc-bar.open .cc-list{opacity:1;transform:none;pointer-events:auto}
.cc-chip{display:flex;align-items:center;gap:6px;height:30px;padding:0 10px;border-radius:9px;
  border:1px solid rgba(122,92,58,.30);background:rgba(255,252,245,.94);color:#2f2418;
  font:inherit;letter-spacing:.02em;box-shadow:0 2px 8px rgba(120,92,58,.16);cursor:pointer}
.cc-chip.is-on{background:#fff;border-color:#b4562a;color:#8d3524}
.cc-chip .k{width:5px;height:5px;border-radius:50%;background:rgba(122,92,58,.35)}
.cc-chip.is-on .k{background:#b4562a}
.cc-fab{width:42px;height:42px;border-radius:50%;border:1px solid rgba(122,92,58,.30);
  background:rgba(255,252,245,.96);color:#2f2418;box-shadow:0 4px 14px rgba(120,92,58,.22);
  display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}
.cc-fab svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.7;
  stroke-linecap:round;stroke-linejoin:round}
.cc-bar.open .cc-fab{border-color:#b4562a;color:#8d3524}
@media (max-width:520px){.cc-chip{height:28px;padding:0 9px;font-size:10.5px}.cc-fab{width:40px;height:40px}}
`;

export function createCityCamera(opts = {}) {
  const THREE = opts.THREE || (typeof globalThis !== 'undefined' ? globalThis.THREE : null);
  const scene = opts.scene || null;
  const camera = opts.camera;
  const renderer = opts.renderer;
  const canvas = renderer && renderer.domElement;
  if (!camera || !canvas) throw new Error('city-cam: needs { camera, renderer }');

  const cfg = {
    damping: opts.damping != null ? opts.damping : 0.05,    // OrbitControls dampingFactor
    minPolar: opts.minPolar != null ? opts.minPolar : 0.14,
    maxPolar: opts.maxPolar != null ? opts.maxPolar : 1.52, // the ground clamp
    minDistance: opts.minDistance != null ? opts.minDistance : 2.6,
    maxDistance: opts.maxDistance != null ? opts.maxDistance : 120,
    autoRotateSpeed: opts.autoRotateSpeed != null ? opts.autoRotateSpeed : 1.0,
    transition: opts.transition != null ? opts.transition : 0.55,
    tapSlop: 8,
    tapMs: 400
  };

  /* ---------------------------------------------------------------- world */
  // What is in the city, read off the scene it was handed: every mesh the page
  // tags with a building id is a tower, and its box is where the tower actually
  // stands and how tall it actually is. No hard-coded layout.
  const towers = [];
  if (THREE && scene) {
    const box = new THREE.Box3();
    scene.traverse((o) => {
      const id = o.userData && o.userData.building;
      if (!id || !o.geometry) return;
      box.setFromObject(o);
      if (!isFinite(box.min.x) || box.max.x - box.min.x <= 0) return;
      towers.push({
        id,
        x: (box.min.x + box.max.x) / 2,
        z: (box.min.z + box.max.z) / 2,
        w: box.max.x - box.min.x,
        d: box.max.z - box.min.z,
        top: box.max.y,
        base: box.min.y
      });
    });
  }

  // The ground the city stands on: the biggest flat mesh in the scene. A phone
  // frame is filled by the floor of the world, not by four rooftops.
  let plate = null;
  if (THREE && scene) {
    const pb = new THREE.Box3();
    scene.traverse((o) => {
      if (!o.geometry || !o.isMesh) return;
      pb.setFromObject(o);
      const dx = pb.max.x - pb.min.x, dz = pb.max.z - pb.min.z, dy = pb.max.y - pb.min.y;
      if (dy > 0.6 || dx < 4 || dz < 4) return;
      if (!plate || dx * dz > plate.area) plate = { x0: pb.min.x, x1: pb.max.x, z0: pb.min.z, z1: pb.max.z, area: dx * dz };
    });
  }

  const land = opts.landmarks || (typeof globalThis !== 'undefined' ? globalThis.__landmarks : null) || null;
  const RX0 = land && isFinite(land.RX0) ? land.RX0 : null;
  const RX1 = land && isFinite(land.RX1) ? land.RX1 : null;
  const BZ = land && isFinite(land.bz) ? land.bz : null;
  const FARM = land && isFinite(land.FARM) ? land.FARM : null;

  const bounds = towers.length
    ? towers.reduce((b, t) => ({
        x0: Math.min(b.x0, t.x - t.w / 2), x1: Math.max(b.x1, t.x + t.w / 2),
        z0: Math.min(b.z0, t.z - t.d / 2), z1: Math.max(b.z1, t.z + t.d / 2),
        top: Math.max(b.top, t.top)
      }), { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9, top: 0 })
    : null;

  const cx = bounds ? (bounds.x0 + bounds.x1) / 2 : 0;
  const cz = bounds ? (bounds.z0 + bounds.z1) / 2 : 0;
  const P = (x, y, z) => ({ x, y, z });
  const tall = towers.slice().sort((a, b) => b.top - a.top).slice(0, 3);

  const anchors = {
    // the downtown cluster: the tallest towers, from their roofs to their feet.
    // Their feet matter as much as their roofs - a frame fitted to rooftops
    // alone floats the city off the bottom of the screen.
    district() {
      if (!towers.length) return [P(cx, 1.2, cz), P(cx + 4, 1.2, cz + 4)];
      const a = [];
      towers.slice().sort((x, y) => y.top - x.top).slice(0, 4).forEach((t) => {
        a.push(P(t.x, t.top, t.z));
        a.push(P(t.x, 0.2, t.z));
      });
      return a;
    },
    // the two ends of the deck, at walking height
    bridge() {
      if (RX0 == null) return [];
      return [P(RX0 - 1.5, 0.7, BZ), P(RX1 + 1.5, 0.7, BZ)];
    },
    // the floor of the world, for frames that must fill the canvas
    plate() {
      if (!plate) return [];
      const y = 0.05;
      return [P(plate.x0, y, plate.z0), P(plate.x1, y, plate.z0),
              P(plate.x0, y, plate.z1), P(plate.x1, y, plate.z1)];
    },
    // the water itself, so the river reads as a river and not a blue edge
    water() {
      if (RX0 == null) return [];
      const out = [P((RX0 + RX1) / 2, 0, BZ)];
      if (FARM != null) out.push(P(FARM, 0, BZ));
      return out;
    }
  };

  /* ---------------------------------------------------------------- state */
  const cur = { az: PRESETS[0].az, pol: PRESETS[0].pol, dist: 30, fov: camera.fov || 42,
    tx: cx, ty: 1.2, tz: cz };
  const goal = Object.assign({}, cur);
  let tween = null;                 // { from, to, t0, dur }
  let presetId = null;
  let autoOrbit = !!opts.autoOrbit;
  let lastNow = 0;
  let disposed = false;
  let host = null;                  // window.__city3d, when the page publishes one
  let raf = 0;

  /* ---------------------------------------------------------------- fitting */
  // The usable part of the stage: whatever the page has already reserved with a
  // view offset (the left rail, the header) is taken off the frame, so a preset
  // is framed against the part of the canvas a person can actually see.
  function band() {
    const W = Math.max(1, canvas.clientWidth);
    const H = Math.max(1, canvas.clientHeight);
    let left = 0, top = 0;
    const v = camera.view;
    if (v && v.enabled) {
      left = clamp(-v.offsetX * 2, 0, W * 0.32);
      top = clamp(-v.offsetY * 2, 0, H * 0.34);
    }
    // On a phone the header and the count cards sit over the top of the canvas
    // and the page reserves nothing for them: keep the shot below that band.
    if (!top && W / H < 0.92) top = Math.min(H * 0.27, 215);
    return { W, H, x0: left, y0: top, x1: W, y1: H, w: W - left, h: H - top,
      cx: (left + W) / 2, cy: (top + H) / 2 };
  }

  const tmp = THREE ? new THREE.Vector3() : null;
  // where a world point lands on the canvas, through the camera as it is set now
  function project(p, b) {
    if (!tmp) return null;
    tmp.set(p.x, p.y, p.z).project(camera);
    return { x: (tmp.x * 0.5 + 0.5) * b.W, y: (-tmp.y * 0.5 + 0.5) * b.H };
  }

  function place(t, pol, az, dist) {
    const sp = Math.sin(pol), cp = Math.cos(pol);
    camera.position.set(t.x + dist * sp * Math.cos(az), t.y + dist * cp, t.z + dist * sp * Math.sin(az));
    camera.lookAt(t.x, t.y, t.z);
    camera.updateMatrixWorld();
  }

  /* Put a shot together: aim so the things that matter sit in the middle of the
     usable frame, then pull back until they all fit inside it. Five passes is
     enough for the perspective term to settle. */
  function frameShot(p, b) {
    if (p.look === 'street') return streetShot(b);

    const pts = [];
    if (p.look.indexOf('district') >= 0) pts.push.apply(pts, anchors.district());
    if (p.look.indexOf('bridge') >= 0) pts.push.apply(pts, anchors.bridge());
    if (p.look.indexOf('water') >= 0) pts.push.apply(pts, anchors.water());

    const npts = pts.concat(anchors.plate());

    // Aim at the district, fit everything. The bridge and the water are what the
    // shot has to CONTAIN, not what it is about: centring the whole anchor set
    // pushes the towers off the right edge, which is what the first cut did.
    const aim = anchors.district();
    let t = { x: 0, y: 0, z: 0 };
    if (aim.length) {
      aim.forEach((q) => { t.x += q.x; t.y += q.y; t.z += q.z; });
      t.x /= aim.length; t.y /= aim.length; t.z /= aim.length;
    } else { t = { x: cx, y: 1.4, z: cz }; }
    t.y = clamp(t.y + (p.lift || 0), 0.5, 8);

    let dist = Math.max(16, (bounds ? Math.max(bounds.x1 - bounds.x0, bounds.z1 - bounds.z0) : 12) * 1.7);
    const fill = p.fill || 0.92;
    const fovSave = camera.fov, aspectSave = camera.aspect;
    camera.fov = p.fov;
    camera.aspect = b.W / b.H;
    camera.updateProjectionMatrix();

    for (let i = 0; i < 7; i++) {
      place(t, p.pol, p.az, dist);
      let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
      for (let k = 0; k < pts.length; k++) {
        const s2 = project(pts[k], b);
        if (!s2) continue;
        if (s2.x < minx) minx = s2.x;
        if (s2.x > maxx) maxx = s2.x;
        if (s2.y < miny) miny = s2.y;
        if (s2.y > maxy) maxy = s2.y;
      }
      if (minx > maxx) break;
      // the cluster's own extent, for frames that are allowed to crop the world
      let ay0 = 1e9, ay1 = -1e9;
      for (let k = 0; k < aim.length; k++) {
        const s6 = project(aim[k], b);
        if (!s6) continue;
        if (s6.y < ay0) ay0 = s6.y;
        if (s6.y > ay1) ay1 = s6.y;
      }
      // slide the aim sideways (never up or down: a target under the ground is
      // not a camera, it is a bug) until the shot sits in the middle of the
      // usable frame, then pull back until it fills it
      let a0 = 1e9, a1 = -1e9;
      for (let k = 0; k < aim.length; k++) {
        const s4 = project(aim[k], b);
        if (!s4) continue;
        if (s4.x < a0) a0 = s4.x;
        if (s4.x > a1) a1 = s4.x;
      }
      const ex = (b.cx - (a0 > a1 ? (minx + maxx) / 2 : (a0 + a1) / 2)) / b.W;
      const sp = Math.sin(p.pol);
      const rx = sp * Math.sin(p.az), rz = -sp * Math.cos(p.az);   // camera right, on the ground
      const rl = Math.hypot(rx, rz) || 1;
      const wpp = (2 * dist * Math.tan(camera.fov * Math.PI / 360)) / b.H;
      t.x -= (rx / rl) * ex * b.W * wpp;
      t.z -= (rz / rl) * ex * b.W * wpp;
      // A tall frame fitted to width turns the city into a stripe. On a phone
      // the shot fills the height and is allowed to lose the edges of the world.
      const narrow = (b.W / b.H) < 0.92;
      let nscale = 0;
      if (narrow) {
        let ny0 = 1e9, ny1 = -1e9;
        for (let k = 0; k < npts.length; k++) {
          const s7 = project(npts[k], b);
          if (!s7) continue;
          if (s7.y < ny0) ny0 = s7.y;
          if (s7.y > ny1) ny1 = s7.y;
        }
        nscale = (ny0 <= ny1 ? ny1 - ny0 : (maxy - miny)) / (b.h * 0.95);
      }
      const scale = narrow ? nscale
        : Math.max((maxx - minx) / (b.w * fill), (maxy - miny) / (b.h * fill));
      dist = clamp(dist * scale, cfg.minDistance, cfg.maxDistance);
      if (Math.abs(scale - 1) < 0.006 && Math.abs(ex) < 0.004) break;
    }
    // Put the shot in the middle of the band vertically. Camera and target move
    // together, so this is a pan and the pitch stays where the preset put it.
    for (let jy = 0; jy < 3; jy++) {
      place(t, p.pol, p.az, dist);
      let y0 = 1e9, y1 = -1e9;
      for (let k = 0; k < pts.length; k++) {
        const s5 = project(pts[k], b);
        if (!s5) continue;
        if (s5.y < y0) y0 = s5.y;
        if (s5.y > y1) y1 = s5.y;
      }
      if (y0 > y1) break;
      const ey = (b.cy - (y0 + y1) / 2) / b.H;
      if (Math.abs(ey) < 0.004) break;
      const wpp3 = (2 * dist * Math.tan(camera.fov * Math.PI / 360)) / b.H;
      t.y = clamp(t.y + ey * b.H * wpp3, 0.2, 9);
    }

    // A phone frame is allowed to crop the world: once the world fits, move in
    // until the cluster itself carries the height.
    if ((b.W / b.H) < 0.92 && aim.length) {
      place(t, p.pol, p.az, dist);
      let ay0 = 1e9, ay1 = -1e9;
      for (let k = 0; k < aim.length; k++) {
        const s8 = project(aim[k], b);
        if (!s8) continue;
        if (s8.y < ay0) ay0 = s8.y;
        if (s8.y > ay1) ay1 = s8.y;
      }
      const span = ay1 - ay0, want = b.h * (p.fillY || 0.88);
      if (span > 4 && span < want) {
        dist = clamp(dist * Math.max(0.5, span / want), cfg.minDistance, cfg.maxDistance);
      }
    }

    // last word on the sideways framing: two passes at a fixed distance
    for (let j = 0; j < 3; j++) {
      place(t, p.pol, p.az, dist);
      let a0 = 1e9, a1 = -1e9;
      for (let k = 0; k < aim.length; k++) {
        const s3 = project(aim[k], b);
        if (!s3) continue;
        if (s3.x < a0) a0 = s3.x;
        if (s3.x > a1) a1 = s3.x;
      }
      if (a0 > a1) break;
      const ex2 = (b.cx - (a0 + a1) / 2) / b.W;
      if (Math.abs(ex2) < 0.003) break;
      const sp2 = Math.sin(p.pol);
      const rx2 = sp2 * Math.sin(p.az), rz2 = -sp2 * Math.cos(p.az);
      const rl2 = Math.hypot(rx2, rz2) || 1;
      const wpp2 = (2 * dist * Math.tan(camera.fov * Math.PI / 360)) / b.H;
      t.x -= (rx2 / rl2) * ex2 * b.W * wpp2;
      t.z -= (rz2 / rl2) * ex2 * b.W * wpp2;
    }
    camera.fov = fovSave;
    camera.aspect = aspectSave;
    camera.updateProjectionMatrix();
    // a tall frame opens on the module's framing rather than on the fitted one: the
    // fit cannot see the river, and on a phone that is the difference between a coast
    // and a strip of water at the edge
    if (p && p.id === 'home') {
      const rp = realPortrait();
      if (rp) {
        return { target: { x: rp.x, y: (rp.y != null ? rp.y : t.y), z: rp.z },
                 dist: Math.max(2.5, rp.distance) };
      }
    }
    return { target: t, dist: dist };
  }

  // street level: the camera stands in a road and looks down it, so the towers
  // either side make the canyon and the ones ahead close it off
  function streetShot(b) {
    if (!towers.length) return { target: { x: cx, y: 1.2, z: cz }, dist: 8 };
    const axisX = pickStreet();
    const t = { x: axisX, y: 0.95, z: cz + (bounds.z1 - bounds.z0) * 0.05 };
    const dist = clamp(4.4 + (bounds.x1 - bounds.x0) * 0.22, 5.2, 11);
    return { target: t, dist };
  }

  // the x of the widest gap between two neighbouring towers: that gap is a street
  function pickStreet() {
    const byX = towers.slice().sort((a, b) => a.x - b.x);
    let best = { gap: -1, x: cx };
    for (let i = 1; i < byX.length; i++) {
      const a = byX[i - 1], c = byX[i];
      const gap = (c.x - c.w / 2) - (a.x + a.w / 2);
      if (gap > best.gap) best = { gap: gap, x: (a.x + a.w / 2 + c.x - c.w / 2) / 2 };
    }
    return best.x;
  }

  /* ------------------------------------------------------------- label ties */
  // At a low pitch a label card floats in the sky with nothing joining it to the
  // roof it names. One dashed line per label, drawn only where the gap is big
  // enough to need it, so the framings where the card sits on its own roof are
  // left alone.
  const LABEL_NAMES = { head: 'HEAD OFFICE', research: 'RESEARCH', production: 'PRODUCTION',
    publishing: 'PUBLISHING', community: 'COMMUNITY', learning: 'LEARNING', testing: 'TESTING',
    infra: 'INFRASTRUCTURE', sales: 'SALES', analysis: 'ANALYSIS' };
  const SVG_NS = 'http://www.w3.org/2000/svg';
  let leadSvg = null, leads = [], leadKey = '';

  function setupLeads() {
    const stageEl = canvas.parentElement || canvas;
    const layer = stageEl && stageEl.querySelector ? stageEl.querySelector('.lab-layer') : null;
    if (!stageEl || !layer || !towers.length) return;
    const byName = {};
    towers.forEach((t) => {
      byName[(LABEL_NAMES[t.id] || String(t.id).toUpperCase())] = t;
      byName[String(t.id).toUpperCase()] = t;
    });
    leadSvg = document.createElementNS(SVG_NS, 'svg');
    leadSvg.setAttribute('class', 'cc-leads');
    leadSvg.setAttribute('aria-hidden', 'true');
    leadSvg.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:2;overflow:visible';
    stageEl.insertBefore(leadSvg, layer);
    Array.prototype.slice.call(layer.children).forEach((el) => {
      const t = byName[(el.textContent || '').trim().toUpperCase()];
      if (!t) return;
      const ln = document.createElementNS(SVG_NS, 'line');
      ln.setAttribute('stroke', 'rgba(70,48,28,.45)');
      ln.setAttribute('stroke-width', '1');
      ln.setAttribute('stroke-dasharray', '2 3');
      ln.setAttribute('stroke-linecap', 'round');
      ln.setAttribute('opacity', '0');
      leadSvg.appendChild(ln);
      leads.push({ el: el, t: t, ln: ln });
    });
  }

  function paintLeads() {
    if (!leadSvg || !leads.length || disposed) return;
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    const key = cur.az.toFixed(3) + '|' + cur.pol.toFixed(3) + '|' + cur.dist.toFixed(2) + '|' + W + 'x' + H;
    if (key === leadKey) return;
    leadKey = key;
    leadSvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    const stageEl = canvas.parentElement || canvas;
    const sr = stageEl.getBoundingClientRect ? stageEl.getBoundingClientRect() : { left: 0, top: 0 };
    const b = { W: W, H: H };
    for (let i = 0; i < leads.length; i++) {
      const L = leads[i];
      const el = L.el;
      if (!el.offsetWidth || el.style.visibility === 'hidden') { L.ln.setAttribute('opacity', '0'); continue; }
      const roof = project({ x: L.t.x, y: L.t.top, z: L.t.z }, b);
      if (!roof) { L.ln.setAttribute('opacity', '0'); continue; }
      const r = el.getBoundingClientRect();
      const lx = r.left - sr.left + r.width / 2;
      const ly = r.top - sr.top + r.height;
      const gap = roof.y - ly;
      // under a card's own roof, or off the canvas: no line
      if (gap < 16 || roof.y > H || lx < -40 || lx > W + 40) { L.ln.setAttribute('opacity', '0'); continue; }
      L.ln.setAttribute('x1', lx.toFixed(1)); L.ln.setAttribute('y1', (ly + 2).toFixed(1));
      L.ln.setAttribute('x2', roof.x.toFixed(1)); L.ln.setAttribute('y2', roof.y.toFixed(1));
      L.ln.setAttribute('opacity', String(Math.min(1, (gap - 16) / 26).toFixed(2)));
    }
  }

  /* -------------------------------------------------------------------- sky */
  // A flat clear colour reads as a blank cream band above the city at a low
  // pitch. A vertical gradient - warm at the horizon, cooler above - is one
  // canvas texture drawn behind everything. Saved and put back on dispose().
  let skyPrev = null, skyTex = null;
  function paintSky() {
    if (!THREE || !scene || opts.sky === false) return;
    const c = document.createElement('canvas');
    c.width = 4; c.height = 256;
    const g = c.getContext('2d');
    if (!g) return;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#dbe3e8');     // cool, high up
    grad.addColorStop(0.5, '#eae2d3');
    grad.addColorStop(1, '#f7ebd5');     // warm at the horizon, where the fog is
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 256);
    skyPrev = scene.background || null;
    skyTex = new THREE.CanvasTexture(c);
    skyTex.minFilter = THREE.LinearFilter;
    skyTex.magFilter = THREE.LinearFilter;
    skyTex.generateMipmaps = false;
    scene.background = skyTex;
  }

  /* ---------------------------------------------------------------- motion */
  function apply() {
    const sp = Math.sin(cur.pol), cp = Math.cos(cur.pol);
    camera.position.set(
      cur.tx + cur.dist * sp * Math.cos(cur.az),
      cur.ty + cur.dist * cp,
      cur.tz + cur.dist * sp * Math.sin(cur.az)
    );
    camera.lookAt(cur.tx, cur.ty, cur.tz);
    if (Math.abs(camera.fov - cur.fov) > 1e-4) {
      camera.fov = cur.fov;
      camera.updateProjectionMatrix();
    }
    // if the page still runs its own applyCamera(), hand it the same orbit so
    // its per-frame recompute lands on this frame instead of fighting it
    paintLeads();
    if (host && host.set) {
      host.set({ az: cur.az, pol: cur.pol, dist: cur.dist });
      if (host.target) { host.target.x = cur.tx; host.target.y = cur.ty; host.target.z = cur.tz; }
    }
  }

  const nowMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

  function go(id, o) {
    const p = PRESETS.filter((x) => x.id === id)[0] || PRESETS[0];
    const shot = frameShot(p, band());
    const to = { az: p.az, pol: clamp(p.pol, cfg.minPolar, cfg.maxPolar), fov: p.fov,
      dist: shot.dist, tx: shot.target.x, ty: shot.target.y, tz: shot.target.z };
    presetId = p.id;
    if (o && o.instant) {
      Object.assign(cur, to); Object.assign(goal, to); tween = null; apply();
    } else {
      Object.assign(goal, to);
      tween = { from: Object.assign({}, cur), to: to, t0: nowMs(),
        dur: (o && o.dur != null ? o.dur : cfg.transition) };
    }
    paintBar();
    return to;
  }

  function cancelTransition() {
    if (!tween) return;
    tween = null;
    Object.assign(goal, cur);
    presetId = null;
    paintBar();
  }

  function tick(now) {
    if (disposed) return;
    const dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0.016;
    lastNow = now;

    if (tween) {
      const k = clamp((now - tween.t0) / (tween.dur * 1000), 0, 1);
      const e = ease(k);
      for (const key in tween.to) cur[key] = tween.from[key] + (tween.to[key] - tween.from[key]) * e;
      if (k >= 1) { tween = null; Object.assign(goal, cur); }
    } else {
      // damping: 0.05 per sixtieth of a second, frame-rate independent
      const f = 1 - Math.pow(1 - cfg.damping, dt * 60);
      for (const key in goal) cur[key] += (goal[key] - cur[key]) * f;
      if (autoOrbit) {
        goal.az += (TAU / 60) * cfg.autoRotateSpeed * dt;   // one orbit a minute at speed 1
        cur.az = goal.az;
      }
    }
    apply();
    raf = requestAnimationFrame(tick);
  }

  /* ---------------------------------------------------------------- input */
  // Everything is captured on the canvas's parent: at the target the browser
  // runs listeners in the order they were added, and the page's own drag code
  // was added first. One level up, capture runs before it, so this module is
  // the only thing moving the camera.
  const surface = canvas.parentElement || canvas;
  const ptrs = new Map();
  let drag = null;          // { x, y, moved, t0, id, ctrl }
  let pinch = null;
  let ctrlHeld = false;     // the pan mode is armed while Ctrl is down
  const cursorBefore = surface.style.cursor || '';
  function armCursor(on, grabbing) {
    surface.style.cursor = on ? (grabbing ? 'grabbing' : 'grab') : cursorBefore;
  }

  function stop(e) { e.stopPropagation(); e.stopImmediatePropagation(); }

  function onDown(e) {
    if (e.__cityCam) return;
    stop(e);
    // Ctrl+drag pans. The browser would otherwise start a text selection, and on a
    // Mac Ctrl+click opens the context menu - neither is a camera move.
    if (e.ctrlKey && e.cancelable) e.preventDefault();
    cancelTransition();
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) {
      drag = { x: e.clientX, y: e.clientY, moved: 0, t0: nowMs(), id: e.pointerId, ctrl: !!e.ctrlKey };
      if (drag.ctrl) armCursor(true, true);
    }
    if (ptrs.size === 2) {
      const a = Array.from(ptrs.values());
      pinch = { d0: Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), dist0: cur.dist,
        mx: (a[0].x + a[1].x) / 2, my: (a[0].y + a[1].y) / 2 };
      drag = null;
    }
    if (surface.setPointerCapture) { try { surface.setPointerCapture(e.pointerId); } catch (err) {} }
  }

  function onMove(e) {
    if (e.__cityCam || !ptrs.has(e.pointerId)) return;
    stop(e);
    const prev = ptrs.get(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size >= 2 && pinch) {
      const a = Array.from(ptrs.values());
      const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
      if (pinch.d0 > 10 && d > 10) {
        goal.dist = clamp(pinch.dist0 * (pinch.d0 / d), cfg.minDistance, cfg.maxDistance);
        cur.dist = goal.dist;
      }
      const mx = (a[0].x + a[1].x) / 2, my = (a[0].y + a[1].y) / 2;
      panBy(mx - pinch.mx, my - pinch.my);
      pinch.mx = mx; pinch.my = my;
      return;
    }
    if (!drag) return;
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    if (drag.ctrl || e.ctrlKey) {
      panBy(dx, dy);                                          // Ctrl+drag slides the city
    } else {
      goal.az -= dx * 0.0055;                                 // plain drag turns the city
      goal.pol = clamp(goal.pol - dy * 0.0045, cfg.minPolar, cfg.maxPolar);
    }
    presetId = null;
  }

  function panBy(dx, dy) {
    const b = band();
    const wpp = (2 * cur.dist * Math.tan(cur.fov * Math.PI / 360)) / b.H;
    const rx = Math.sin(cur.az), rz = -Math.cos(cur.az);
    goal.tx -= rx * dx * wpp;
    goal.tz -= rz * dx * wpp;
    goal.tx += Math.sin(cur.az) * dy * wpp * Math.cos(cur.pol);
    goal.tz += Math.cos(cur.az) * dy * wpp * Math.cos(cur.pol);
    presetId = null;
  }

  function onUp(e) {
    if (e.__cityCam || !ptrs.has(e.pointerId)) return;
    stop(e);
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (drag && drag.id === e.pointerId) {
      const tap = drag.moved < cfg.tapSlop && nowMs() - drag.t0 < cfg.tapMs && !drag.ctrl;
      drag = null;
      armCursor(ctrlHeld, false);
      if (tap) tapAt(e.clientX, e.clientY);
    }
    if (surface.releasePointerCapture) { try { surface.releasePointerCapture(e.pointerId); } catch (err) {} }
  }

  function onWheel(e) {
    if (e.__cityCam) return;
    stop(e);
    if (e.cancelable) e.preventDefault();
    cancelTransition();
    const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    goal.dist = clamp(goal.dist * Math.pow(1.0016, step), cfg.minDistance, cfg.maxDistance);
    presetId = null;
  }

  // A tap is not a camera move. Hand it back to the page untouched so the pick
  // handler that opens a building still runs, or hand it to onTap if the desk
  // would rather route it itself.
  function tapAt(x, y) {
    if (typeof opts.onTap === 'function') { opts.onTap(x, y); return; }
    if (typeof PointerEvent !== 'function') return;
    ['pointerdown', 'pointerup'].forEach((type) => {
      const ev = new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y,
        pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, buttons: type === 'pointerdown' ? 1 : 0 });
      ev.__cityCam = true;
      canvas.dispatchEvent(ev);
    });
  }

  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = (e.target && e.target.tagName) || '';
    if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
    const n = parseInt(e.key, 10);
    if (n >= 1 && n <= PRESETS.length) { go(PRESETS[n - 1].id); e.preventDefault(); return; }
    if (e.key === 'ArrowLeft') { cancelTransition(); goal.az += 0.08; presetId = null; e.preventDefault(); }
    if (e.key === 'ArrowRight') { cancelTransition(); goal.az -= 0.08; presetId = null; e.preventDefault(); }
    if (e.key === 'ArrowUp') { cancelTransition(); goal.pol = clamp(goal.pol - 0.05, cfg.minPolar, cfg.maxPolar); presetId = null; e.preventDefault(); }
    if (e.key === 'ArrowDown') { cancelTransition(); goal.pol = clamp(goal.pol + 0.05, cfg.minPolar, cfg.maxPolar); presetId = null; e.preventDefault(); }
    if (e.key === 'r' || e.key === 'R') { toggleAutoOrbit(); e.preventDefault(); }
  }

  /* ---------------------------------------------------------------- the bar */
  let bar = null, barBtn = null, barList = null;
  function buildBar() {
    if (opts.controls === false || !surface || typeof document === 'undefined') return;
    const style = document.createElement('style');
    style.textContent = BAR_CSS;
    document.head.appendChild(style);
    bar = document.createElement('div');
    bar.className = 'cc-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Camera views');
    barList = document.createElement('div');
    barList.className = 'cc-list';
    PRESETS.forEach((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cc-chip';
      b.dataset.preset = p.id;
      b.innerHTML = '<span class="k"></span><span>' + p.label + '</span>';
      b.addEventListener('click', (ev) => { ev.stopPropagation(); go(p.id); bar.classList.remove('open'); });
      barList.appendChild(b);
    });
    const auto = document.createElement('button');
    auto.type = 'button';
    auto.className = 'cc-chip';
    auto.dataset.preset = 'auto';
    auto.innerHTML = '<span class="k"></span><span>Auto orbit</span>';
    auto.addEventListener('click', (ev) => { ev.stopPropagation(); toggleAutoOrbit(); });
    barList.appendChild(auto);
    barBtn = document.createElement('button');
    barBtn.type = 'button';
    barBtn.className = 'cc-fab';
    barBtn.setAttribute('aria-label', 'Camera views');
    barBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M3 8.5h3.2L8 6.4h8l1.8 2.1H21v9.1H3z"/><circle cx="12" cy="12.8" r="3.1"/></svg>';
    barBtn.addEventListener('click', (ev) => { ev.stopPropagation(); bar.classList.toggle('open'); });
    bar.appendChild(barList);
    bar.appendChild(barBtn);
    surface.appendChild(bar);
    paintBar();
  }

  function paintBar() {
    if (!bar) return;
    const list = barList.children;
    for (let i = 0; i < list.length; i++) {
      const id = list[i].dataset.preset;
      const on = id === 'auto' ? autoOrbit : id === presetId;
      list[i].classList.toggle('is-on', !!on);
    }
  }

  function toggleAutoOrbit() {
    autoOrbit = !autoOrbit;
    cancelTransition();
    goal.az = cur.az;
    paintBar();
    return autoOrbit;
  }

  /* ---------------------------------------------------------------- resize */
  function resize() {
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    if (Math.abs(camera.aspect - w / h) > 1e-6) camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // a preset is a framing, not a set of numbers: re-fit it for the new frame
    if (presetId) go(presetId, { instant: true });
  }

  /* ---------------------------------------------------------------- start */
  host = (typeof globalThis !== 'undefined' && globalThis.__city3d) || null;
  if (host && typeof globalThis.__moved === 'undefined') {
    // the page's own resize() would otherwise re-frame the city to its defaults
    // on the next rotate; the camera belongs to this module now
    globalThis.__moved = true;
  }

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Control' || ctrlHeld) return;
    ctrlHeld = true;
    if (!drag) armCursor(true, false);
  });
  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Control') return;
    ctrlHeld = false;
    if (!drag) armCursor(false, false);
  });
  // blur with Ctrl still down would leave the cursor armed forever
  window.addEventListener('blur', () => { ctrlHeld = false; if (!drag) armCursor(false, false); });
  // Ctrl+click on a Mac is a right-click: keep the menu out of a camera gesture
  surface.addEventListener('contextmenu', (e) => { if (e.ctrlKey) e.preventDefault(); }, true);
  surface.addEventListener('pointerdown', onDown, true);
  surface.addEventListener('pointermove', onMove, true);
  surface.addEventListener('pointerup', onUp, true);
  surface.addEventListener('pointercancel', onUp, true);
  surface.addEventListener('wheel', onWheel, { capture: true, passive: false });
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', resize);
  }
  let ro = null;
  if (typeof ResizeObserver === 'function' && canvas.parentElement) {
    let last = canvas.clientWidth + 'x' + canvas.clientHeight;
    ro = new ResizeObserver(() => {
      const key = canvas.clientWidth + 'x' + canvas.clientHeight;
      if (key === last) return;
      last = key;
      resize();
    });
    ro.observe(canvas.parentElement);
  }

  buildBar();
  paintSky();
  setupLeads();
  camera.fov = PRESETS[0].fov;
  camera.updateProjectionMatrix();
  go('home', { instant: true });
  raf = requestAnimationFrame(tick);

  /* ---------------------------------------------------------------- api */
  return {
    go: go,
    home: (o) => go('home', o),
    preset: () => presetId,
    presets: PRESETS.map((p) => ({ id: p.id, label: p.label })),
    setAutoOrbit(on) { autoOrbit = !!on; paintBar(); return autoOrbit; },
    toggleAutoOrbit: toggleAutoOrbit,
    isAutoOrbit: () => autoOrbit,
    update(now) { if (!raf) tick(now || nowMs()); },
    resize: resize,
    state: () => ({ preset: presetId, az: cur.az, pol: cur.pol, dist: cur.dist, fov: cur.fov,
      target: { x: cur.tx, y: cur.ty, z: cur.tz }, autoOrbit: autoOrbit }),
    limits(o) {
      if (!o) return Object.assign({}, cfg);
      for (const k in o) if (k in cfg) cfg[k] = o[k];
      goal.pol = clamp(goal.pol, cfg.minPolar, cfg.maxPolar);
      goal.dist = clamp(goal.dist, cfg.minDistance, cfg.maxDistance);
      return Object.assign({}, cfg);
    },
    dispose() {
      disposed = true;
      if (leadSvg && leadSvg.parentNode) leadSvg.parentNode.removeChild(leadSvg);
      leadSvg = null; leads = [];
      if (scene && skyTex) { scene.background = skyPrev; skyTex.dispose(); skyTex = null; }
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      surface.removeEventListener('pointerdown', onDown, true);
      surface.removeEventListener('pointermove', onMove, true);
      surface.removeEventListener('pointerup', onUp, true);
      surface.removeEventListener('pointercancel', onUp, true);
      surface.removeEventListener('wheel', onWheel, true);
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('resize', resize);
      }
      if (ro) ro.disconnect();
      if (bar && bar.parentElement) bar.parentElement.removeChild(bar);
    }
  };
}

export default createCityCamera;
