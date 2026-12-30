/* city-life.js - the three behaviours the city did not have.

   One entry point, additive: it never edits city-real.js and never touches the
   page's camera or light.

     import { initCityLife } from './city-life.js';
     const life = initCityLife({ THREE, scene, real, stateUrl, meetingsUrl, buildsUrl });

     real.render = life.wrapRender(real.render);   // or call life.frame(dt) yourself

   What it adds:
     1. a crew of people who exist at street level, walk, and sit;
     2. a working day: they arrive in the morning, leave at the end of it, and the
        city is empty at night;
     3. meetings: the people named in a meeting walk to the room, climb to it and
        sit down, and the room shows them there;
     4. the build the vote makes: a structure from builds.json, put up in front of
        you piece by piece the first time it lands, and standing afterwards.

   Every one of those is driven by a file, not invented here. No meetings file and
   no meeting happens; no builds file and nothing is built. The page says so.

   Units: city-real builds its town in module units (1 unit = 3 m, a storey is
   1.00) and scales the whole group by K = 0.4. This module works in WORLD units,
   so every module number below is multiplied by K.
*/
var K = 0.4;                       // world units per city-real module unit
var STOREY = 1.0 * K;              // one storey, world
var PODIUM = 2 * K;                // the podium roof: floor 0 sits on it
var PERSON_H = 0.58 * K;           // 1.75 m
var WALK = 1.4 * K / 3;            // 1.4 m/s in world units per second
var DAY_START = 6 * 3600;          // the working day
var DAY_END = 17 * 3600;
var NIGHT = 20 * 3600;

var T = null, scene = null, real = null, root = null;
var clock0 = 0, clockHour = 12, elapsed0 = 0, fixed = null;
var state = null, meetings = [], builds = [];
var crew = [], rig = null;
var builtGroups = [];

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
  return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

function now() {
  if (fixed !== null) return fixed;
  return clockHour * 3600 + (performance.now() / 1000 - elapsed0);
}
function hhmm(sec) {
  var h = Math.floor(sec / 3600) % 24, m = Math.floor(sec / 60) % 60;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}
function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function lerp(a, b, t) { return a + (b - a) * t; }

// ---------------------------------------------------------------- the town
var BLD = {};                     // id -> {cx, cz, top} world
var HQ = null, TOWER = null;
var SEATS = [];                   // the meeting room: {x, y, z, yaw}
var MEET_FLOOR = 1;
var STAIR = null;                 // {foot:{x,z}, top:{x,z}, y, landing:{x,z}}

// The founder's room, on the roof of the HQ. His words: "My room as founder in
// top floor where I can held a group meeting with the CEO of different
// buildings." The tower's own top floor is under its roof and cannot be seen
// from the camera, so the room is built on the roof itself, glass on four sides
// and glass over the top, which is where he said it is and is visible from the
// district camera at the same time.
var ROOM = null;                  // {cx, cz, y, w, d, group}
var LIFT = null;                  // {x, z, y0, y1} - the car that carries them up
var car = null;

function foundersRoom() {
  var w = 3.2 * K, d = 2.8 * K;
  var cx = (TOWER.cx - TOWER.w * 0.16) * K;
  var cz = (TOWER.cz + TOWER.d * 0.18) * K;
  var y = TOWER.top * K;
  var g = new T.Group();
  var stone = new T.MeshLambertMaterial({ color: 0xcfc7b8 });
  var glass = new T.MeshLambertMaterial({ color: 0xbfd6de, transparent: true, opacity: 0.16, depthWrite: false, side: T.DoubleSide });
  var steel = new T.MeshLambertMaterial({ color: 0x6f7378 });
  var wood = new T.MeshLambertMaterial({ color: 0x8a6a48 });
  var warm = new T.MeshBasicMaterial({ color: 0xffd9a4 });
  var H = 0.30, P = 0.07;
  function box(m, w2, h2, d2, x, y2, z2) {
    var b = new T.Mesh(new T.BoxGeometry(w2, h2, d2), m);
    b.position.set(x, y2, z2); b.castShadow = b.receiveShadow = true; g.add(b); return b;
  }
  box(stone, w + 0.10, 0.04, d + 0.10, cx, y + 0.02, cz);
  [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (s) {
    box(stone, s[0] ? 0.05 : w + 0.10, P, s[1] ? 0.05 : d + 0.10,
      cx + s[0] * (w + 0.10) / 2, y + 0.04 + P / 2, cz + s[1] * (d + 0.10) / 2);
  });
  var gy = y + 0.04 + P + H / 2;
  [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (s) {
    box(glass, s[0] ? 0.012 : w, H, s[1] ? 0.012 : d, cx + s[0] * w / 2, gy, cz + s[1] * d / 2);
  });
  for (var i = 0; i <= 4; i++) {
    var t = i / 4 - 0.5;
    box(steel, 0.018, H, 0.018, cx + t * w, gy, cz + d / 2);
    box(steel, 0.018, H, 0.018, cx + t * w, gy, cz - d / 2);
    box(steel, 0.018, H, 0.018, cx + w / 2, gy, cz + t * d);
    box(steel, 0.018, H, 0.018, cx - w / 2, gy, cz + t * d);
  }
  var ry = y + 0.04 + P + H;
  [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (sd) {
    box(steel, sd[0] ? 0.03 : w + 0.06, 0.014, sd[1] ? 0.03 : d + 0.06,
      cx + sd[0] * (w + 0.06) / 2, ry + 0.008, cz + sd[1] * (d + 0.06) / 2);
  });
  var roof = new T.Mesh(new T.BoxGeometry(w, 0.012, d), glass);
  roof.position.set(cx, ry + 0.022, cz); roof.renderOrder = 6; g.add(roof);
  [-0.25, 0.25].forEach(function (t) { box(steel, w, 0.014, 0.014, cx, ry + 0.032, cz + t * d); });
  // the table and six chairs, so the room is a room and not a glass box
  var tw = 0.52, td = 0.26, fy = y + 0.04 + P;
  box(wood, tw, 0.02, td, cx, fy + 0.17, cz);
  box(wood, 0.035, 0.17, 0.035, cx - tw * 0.4, fy, cz);
  box(wood, 0.035, 0.17, 0.035, cx + tw * 0.4, fy, cz);
  var seats = [];
  for (var s2 = 0; s2 < 3; s2++) {
    var ox = (s2 - 1) * 0.17;
    seats.push({ x: cx + ox, y: fy, z: cz + 0.205, yaw: Math.PI });
    seats.push({ x: cx + ox, y: fy, z: cz - 0.205, yaw: 0 });
    box(wood, 0.055, 0.025, 0.055, cx + ox, fy + 0.045, cz + 0.205);
    box(wood, 0.055, 0.025, 0.055, cx + ox, fy + 0.045, cz - 0.205);
  }
  var glow = new T.Mesh(new T.PlaneGeometry(w * 0.8, d * 0.8), warm);
  glow.rotation.x = -Math.PI / 2; glow.position.set(cx, y + 0.046, cz); g.add(glow);
  return { group: g, seats: seats, cx: cx, cz: cz, y: y, w: w, d: d, top: ry };
}

function makeCar() {
  var g = new T.Group();
  var glass = new T.MeshLambertMaterial({ color: 0x9fbec9, transparent: true, opacity: 0.35 });
  var steel = new T.MeshLambertMaterial({ color: 0x6f7378 });
  var lit = new T.MeshBasicMaterial({ color: 0xffe0b0 });
  var shell = new T.Mesh(new T.BoxGeometry(0.30, 0.36, 0.26), glass); shell.position.y = 0.18;
  var floorP = new T.Mesh(new T.BoxGeometry(0.30, 0.015, 0.26), lit); floorP.position.y = 0.008;
  var cap = new T.Mesh(new T.BoxGeometry(0.32, 0.02, 0.28), steel); cap.position.y = 0.365;
  var mast = new T.Mesh(new T.BoxGeometry(0.03, 0.03, 0.03), steel); mast.position.y = 0.39;
  g.add(shell, floorP, cap, mast);
  g.visible = false;
  return g;
}

function buildStair() {
  // three storeys of steps up the near (+x) face of the HQ to the meeting floor:
  // a stair you can watch them climb, not a door they vanish behind
  var right = (TOWER.cx + TOWER.w / 2) * K;
  var z0 = (TOWER.cz + 0.95) * K, z1 = (TOWER.cz - 0.45) * K;
  var topY = (2 + MEET_FLOOR) * K;
  return { x: right + 0.22, z0: z0, z1: z1, y: topY,
           landingX: (TOWER.cx + TOWER.w / 2 - 0.04) * K };
}

function pathLen(p) {
  var n = 0;
  for (var i = 1; i < p.length; i++) {
    var dx = p[i][0] - p[i - 1][0], dz = p[i][1] - p[i - 1][1], dy = (p[i][2] || 0) - (p[i - 1][2] || 0);
    n += Math.sqrt(dx * dx + dz * dz + dy * dy);
  }
  return n;
}
function samplePath(p, u) {
  var total = pathLen(p), want = clamp(u, 0, 1) * total, run = 0;
  for (var i = 1; i < p.length; i++) {
    var a = p[i - 1], b = p[i];
    var dx = b[0] - a[0], dz = b[1] - a[1], dy = (b[2] || 0) - (a[2] || 0);
    var seg = Math.sqrt(dx * dx + dz * dz + dy * dy);
    if (run + seg >= want || i === p.length - 1) {
      var t = seg ? (want - run) / seg : 0;
      return { x: a[0] + dx * t, y: (a[2] || 0) + dy * t, z: a[1] + dz * t,
               yaw: Math.atan2(dx, dz), moving: u > 0 && u < 1, seg: i };
    }
    run += seg;
  }
  var l = p[p.length - 1];
  return { x: l[0], y: l[2] || 0, z: l[1], yaw: 0, moving: false, seg: p.length - 1 };
}

// A PLACE ON THE OPEN PAVING. The crew used to stand on the ring round their
// own building, which is the pavement nobody sees: from the page's camera most
// of that ring is behind the tower it belongs to, so twenty-one people existed
// and none of them were on the paving. These posts are picked from the district's
// open ground instead - the plaza at its centre, the streets between the
// buildings - nearest the camera first, so the people who are drawn are the
// people in the foreground.
var POST_POOL = null;
function buildPostPool() {
  var ids = Object.keys(BLD);
  if (!ids.length) return [];
  var minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  ids.forEach(function (k) {
    var b = BLD[k];
    minX = Math.min(minX, b.cx - b.w / 2); maxX = Math.max(maxX, b.cx + b.w / 2);
    minZ = Math.min(minZ, b.cz - b.d / 2); maxZ = Math.max(maxZ, b.cz + b.d / 2);
  });
  var cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  var spanX = maxX - minX, spanZ = maxZ - minZ;
  var camX = camera && camera.position ? camera.position.x : cx;
  var camZ = camera && camera.position ? camera.position.z : cz;
  var pts = [], step = 0.45;
  var stg = document.getElementById('stage');
  var stgR = stg ? stg.getBoundingClientRect() : null;
  var stageL = stgR ? stgR.left : 0;
  var stageR = stgR ? stgR.right : (window.innerWidth || 390);
  // the open middle of the district first, out to just past the building line -
  // AND A LITTLE TOWARD THE VIEWER. The pool used to stop at 55 per cent of the
  // building box, which kept every post inside the block line and left the apron
  // in the near corner with nobody on it: measured, all eighteen crew projected
  // into the plaza but none of them below screen y 660 of 844, so the quarter the
  // eye lands on first read as empty ground. The box now leans 16 per cent of the
  // span toward the camera, and since the pool is handed out foreground first the
  // nearest posts go to the first crew rather than to nobody.
  var _nx = camX - cx, _nz = camZ - cz, _nl = Math.hypot(_nx, _nz) || 1;
  var _px = (_nx / _nl) * spanX * 0.30, _pz = (_nz / _nl) * spanZ * 0.30;
  window.__postBias = { px: _px, pz: _pz };
  for (var x = cx - spanX * 0.55 + _px; x <= cx + spanX * 0.55 + _px; x += step) {
    for (var z = cz - spanZ * 0.55 + _pz; z <= cz + spanZ * 0.55 + _pz; z += step) {
      var inside = false;
      for (var k2 = 0; k2 < ids.length; k2++) {
        var b2 = BLD[ids[k2]];
        if (Math.abs(x - b2.cx) < b2.w / 2 + 0.28 && Math.abs(z - b2.cz) < b2.d / 2 + 0.28) { inside = true; break; }
      }
      if (inside) continue;
      var sx = 0, sy = 0;
      try { var pr = window.__project(x, 0.1, z); sx = pr.x; sy = pr.y; } catch (e) { continue; }
      if (!isFinite(sx) || !isFinite(sy)) continue;
      if (sy < 0 || sy > (window.innerHeight || 900)) continue;      // on screen
      // INSIDE THE STAGE, NOT JUST ON SCREEN. The rail sits over the left of the
      // window, so a post projected at x 20 is on screen and behind the rail -
      // drawn, counted in the header, and invisible. Only posts the canvas
      // actually shows are allowed into the pool.
      if (sx < stageL + 12 || sx > stageR - 12) continue;
      pts.push({ x: x, z: z, sy: sy, d: Math.hypot(x - camX, z - camZ) });
    }
  }
  // foreground first, and never two people in the same square metre
  pts.sort(function (a, b) { return (b.sy - a.sy) || (a.d - b.d); });
  var chosen = [];
  for (var i = 0; i < pts.length && chosen.length < 64; i++) {
    var q = pts[i], ok = true;
    for (var j = 0; j < chosen.length; j++) if (Math.hypot(q.x - chosen[j].x, q.z - chosen[j].z) < 1.15) { ok = false; break; }
    if (ok) chosen.push(q);
  }
  return chosen;
}

function postFor(b, i, n) {
  // THE PAVEMENT THE CAMERA CAN SEE. This used to walk the whole ring round the
  // building from a corner, which put most of the crew on the far side of their
  // own tower where the facade hides them: twenty-one people in the scene and
  // not one of them on the paving anyone looks at. Now the ring is entered at
  // the side facing the camera and the group spreads along that arc, so the
  // same people stand on the near pavement - the plaza edge, the front street,
  // the riverside walk - instead of behind their building.
  var hw = b.w / 2 + 0.30, hd = b.d / 2 + 0.30;
  var camX = 0, camZ = 0;
  if (camera && camera.position) { camX = camera.position.x; camZ = camera.position.z; }
  var face = Math.atan2(camX - b.cx, camZ - b.cz);
  var spread = 1.1;
  var a = face + ((n > 1 ? (i / (n - 1)) - 0.5 : 0) * spread);
  var sx = Math.sin(a), cz2 = Math.cos(a);
  var reach = 1 / Math.max(Math.abs(sx) / hw, Math.abs(cz2) / hd);
  return { x: b.cx + sx * reach, z: b.cz + cz2 * reach };
}

// ---------------------------------------------------------------- the crew
var P = { torso: 0.092, torsoH: 0.088, head: 0.062, arm: 0.024, armH: 0.082,
          leg: 0.030, legH: 0.086, hipY: 0.086 };

function makeRig(n) {
  if (rig) {
    ['torso', 'head', 'arm', 'leg'].forEach(function (k) { root.remove(rig[k]); });
    rig = null;
  }
  if (!n) return;
  var box = new T.BoxGeometry(1, 1, 1);
  var mat = new T.MeshLambertMaterial({ color: 0xffffff });
  rig = {
    torso: new T.InstancedMesh(box, mat.clone(), n),
    head: new T.InstancedMesh(box, new T.MeshLambertMaterial({ color: 0xd3a882 }), n),
    arm: new T.InstancedMesh(box, mat.clone(), n * 2),
    leg: new T.InstancedMesh(box, new T.MeshLambertMaterial({ color: 0x3d4148 }), n * 2),
    n: n
  };
  rig.torso.castShadow = rig.head.castShadow = true;
  Object.keys(rig).forEach(function (k) { if (rig[k].isInstancedMesh) root.add(rig[k]); });
  var c = new T.Color();
  crew.forEach(function (p, i) { rig.torso.setColorAt(i, c.set(p.colour)); });
  if (rig.torso.instanceColor) rig.torso.instanceColor.needsUpdate = true;
}

var _m = null, _q = null, _e = null, _v = null, _s = null;
function bootMath() {
  if (_m) return;
  _m = new T.Matrix4(); _q = new T.Quaternion(); _e = new T.Euler();
  _v = new T.Vector3(); _s = new T.Vector3();
}
function part(im, i, p, y, dx, dz, rx, w, h, d) {
  // a limb hinged at (dx, y, dz) in the figure's own frame, hanging down h
  _e.set(rx || 0, 0, 0);
  _q.setFromEuler(_e);
  var qy = new T.Quaternion().setFromEuler(new T.Euler(0, p.yaw, 0));
  _q.premultiply(qy);
  var ox = Math.cos(p.yaw) * dx + Math.sin(p.yaw) * dz;
  var oz = -Math.sin(p.yaw) * dx + Math.cos(p.yaw) * dz;
  _v.set(p.x + ox, y - h / 2, p.z + oz);
  var down = new T.Vector3(0, -h / 2, 0).applyQuaternion(_q);
  _v.y += h / 2; _v.add(down);
  _s.set(w, h, d);
  _m.compose(_v, _q, _s);
  im.setMatrixAt(i, _m);
}
function poseAll(dt) {
  if (!rig) return;
  bootMath();
  crew.forEach(function (p, i) {
    var bob = 0, swing = 0, hip = P.hipY, legA = 0, armA = 0;
    if (p.mode === 'walk') {
      p.phase += dt * 9.0;
      swing = Math.sin(p.phase) * 0.55;
      bob = Math.abs(Math.sin(p.phase)) * 0.006;
      legA = swing; armA = -swing * 0.7;
    } else if (p.mode === 'sit') {
      legA = 1.45; armA = 0.85; hip = P.hipY - 0.040;
    } else {
      p.phase += dt * 1.3;
      armA = Math.sin(p.phase) * 0.06;
    }
    var y = p.y + bob + (p.mode === 'sit' ? 0.0 : 0);
    part(rig.leg, i * 2, p, y + hip, -P.leg * 0.6, 0, legA, P.leg, P.legH, P.leg);
    part(rig.leg, i * 2 + 1, p, y + hip, P.leg * 0.6, 0, legA === 0 ? 0 : -legA * 0.0 + legA, P.leg, P.legH, P.leg);
    var ty = y + hip + P.torsoH;
    part(rig.torso, i, p, ty, 0, 0, 0, P.torso, P.torsoH, P.torso * 0.62);
    var hy = ty + P.head * 0.55;
    part(rig.head, i, p, hy, 0, 0, 0, P.head, P.head, P.head);
    var shX = P.torso / 2 + P.arm / 2;
    part(rig.arm, i * 2, p, y + hip + P.torsoH - 0.01, -shX, 0, armA, P.arm, P.armH, P.arm);
    part(rig.arm, i * 2 + 1, p, y + hip + P.torsoH - 0.01, shX, 0, armA, P.arm, P.armH, P.arm);
  });
  ['torso', 'head', 'arm', 'leg'].forEach(function (k) {
    if (rig[k]) rig[k].instanceMatrix.needsUpdate = true;
  });
}

// ---------------------------------------------------------------- the day
var ACCENT = { head: '#c9762f', research: '#2f8a86', production: '#c05a44', publishing: '#3f6fae',
  community: '#b5557f', learning: '#7a58a8', testing: '#4f8a52', infra: '#4a5f86',
  sales: '#a87c1f', analysis: '#1f6f8b' };

function secOfDay(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
}

function seatPaths(p) {
  // post -> the foot of the stair -> up it -> the landing -> the car -> the roof
  // -> the door of the founder's room -> the chair
  var s = STAIR, l = LIFT;
  return [
    [p.post.x, p.post.z, 0],
    [s.x, p.post.z, 0],
    [s.x, s.z0, 0],
    [s.x, s.z1, s.y],
    [l.x, l.z, l.y0],
    [l.x, l.z, l.y1],
    [(s.landingX + ROOM.cx) / 2, ROOM.cz + ROOM.d * 0.55, l.y1],
    [p.seat.x, p.seat.z, p.seat.y]
  ];
}
var RIDE_SEG = 5;

function exitPath(p) {
  var zEdge = p.post.z < 9 ? -3.0 : 21.5;
  return [[p.post.x, p.post.z, 0], [p.post.x, zEdge, 0]];
}

function makeCrew(st) {
  crew.length = 0;
  var byCompany = {};
  ((st && st.workers) || []).forEach(function (w) { (byCompany[w.company] = byCompany[w.company] || []).push(w); });
  Object.keys(byCompany).forEach(function (cid) {
    var b = BLD[cid] || BLD[cid === 'infra' ? 'infrastructure' : cid];
    if (!b) return;
    var list = byCompany[cid];
    list.forEach(function (w, i) {
      var post = postFor(b, i, list.length);
      crew.push({
        id: w.id, role: w.role, company: cid, colour: ACCENT[cid] || '#8a7357',
        post: post, seat: null, idx: crew.length,
        mode: 'stand', x: post.x, y: 0, z: post.z, yaw: 0, phase: crew.length * 1.7
      });
    });
  });
  // hand the open posts out, foreground first: the crew keep their company,
  // their state and their meeting, only the place they stand changes
  if (crew.length) {
    POST_POOL = buildPostPool();
    for (var pi = 0; pi < crew.length && pi < POST_POOL.length; pi++) {
      var pp = POST_POOL[pi];
      crew[pi].post = { x: pp.x, z: pp.z };
      crew[pi].x = pp.x; crew[pi].z = pp.z;
    }
    window.__postPool = POST_POOL.length;
  }

  // the meeting room holds six; a company sends its first person, and a meeting
  // that names a worker sends that worker
  var active = meetings[0] || null;
  if (active) {
    var want = (active.attendees || []).slice(0, SEATS.length);
    want.forEach(function (who, k) {
      var p = crew.filter(function (c) { return c.id === who || c.company === who; })[0];
      if (!p) return;
      p.seat = SEATS[k];
      p.meeting = active;
    });
  }
  makeRig(crew.length);
}

function meetingWindow(m) {
  var start = m.at ? secOfDay(m.at) : (m.start_hour != null ? m.start_hour * 3600 : null);
  if (start === null) return null;
  var mins = m.minutes || 45;
  return { start: start, end: start + mins * 60 };
}

function activeMeeting(nowSec, pad) {
  // pad widens the window for the walk: people set off before the hour and are
  // still walking back after it. Anything that speaks to the user asks for the
  // meeting itself (pad 0), so a room never claims a meeting that is over.
  var P = pad == null ? 900 : pad;
  for (var i = 0; i < meetings.length; i++) {
    var w = meetingWindow(meetings[i]);
    if (!w) continue;
    if (nowSec >= w.start - P && nowSec <= w.end + P) return { m: meetings[i], start: w.start, end: w.end };
  }
  return null;
}

function paintCar() {
  if (!car) return;
  var rider = crew.filter(function (p) { return p.riding; })[0];
  if (!rider) { car.visible = false; return; }
  car.visible = true;
  car.position.set(rider.x, rider.y, rider.z);
}

// ------------------------------------------------------------ the idle stroll
// A person standing perfectly still for the whole visit is what makes a city
// page read as a screenshot. Anyone not in a meeting takes a slow unhurried
// loop round their own post: a couple of metres, a rest at each corner, no
// hurry, no destination. It is one position per person per frame on the rig
// that already exists, so it costs no draw call and no new geometry.
function strollAt(p, nowSec) {
  var R = 0.42 + (p.idx % 3) * 0.14;                 // world units round the post
  var corners = 3 + (p.idx % 2);
  var legLen = (2 * Math.PI * R / corners) / WALK;   // seconds to walk one side
  var rest = 2.5 + (p.idx % 4) * 1.5;                // seconds standing at a corner
  var leg = legLen + rest;
  var cycle = leg * corners;
  var t = (nowSec + p.idx * 11.3) % cycle;
  var k = Math.floor(t / leg);
  var u = (t - k * leg) / legLen;
  var phase = p.idx * 0.7;
  var a0 = (k / corners) * Math.PI * 2 + phase;
  var a1 = ((k + 1) / corners) * Math.PI * 2 + phase;
  if (u >= 1) {                                      // standing at the corner
    var cx = p.post.x + Math.sin(a1) * R, cz = p.post.z + Math.cos(a1) * R;
    return { x: cx, z: cz, yaw: Math.atan2(Math.sin(a1), Math.cos(a1)), mode: 'stand' };
  }
  var a = lerp(a0, a1, u);
  return { x: p.post.x + Math.sin(a) * R, z: p.post.z + Math.cos(a) * R,
           yaw: Math.atan2(Math.cos(a), -Math.sin(a)), mode: 'walk' };
}

function place(nowSec, dt) {
  var act = activeMeeting(nowSec);
  var seen = 0;
  crew.forEach(function (p, i) {
    var target = null, mode = 'away';
    var meet = (act && (p.company === act.m.place || true)) ? act : null;
    var mine = p.seat && meet && ((act.m.attendees || []).indexOf(p.id) >= 0 || (act.m.attendees || []).indexOf(p.company) >= 0);
    if (mine) {
      var inPath = seatPaths(p), outPath = inPath.slice().reverse();
      var travel = pathLen(inPath) / WALK;
      var delay = (p.idx % 6) * 6;                 // they do not set off together
      var u = (nowSec - (act.start + delay)) / travel;
      if (nowSec < act.start + delay) { target = { x: p.post.x, y: 0, z: p.post.z, yaw: 0 }; mode = 'stand'; }
      else if (u < 1) { target = samplePath(inPath, u); mode = 'walk'; }
      else if (nowSec <= act.end) { target = { x: p.seat.x, y: p.seat.y, z: p.seat.z, yaw: p.seat.yaw }; mode = 'sit'; }
      else {
        var v = (nowSec - act.end) / travel;
        if (v < 1) { target = samplePath(outPath, v); mode = 'walk'; }
      }
    }
    if (!target) {
      var arriveAt = DAY_START + (p.idx % 14) * 210;
      var leaveAt = DAY_END + (p.idx % 14) * 200;
      var ep = exitPath(p), outTravel = pathLen(ep) / WALK;
      if (nowSec < arriveAt) { mode = 'away'; }
      else if (nowSec < arriveAt + outTravel) {
        target = samplePath(ep.slice().reverse(), (nowSec - arriveAt) / outTravel); mode = 'walk';
      } else if (nowSec < leaveAt) {
        var st2 = strollAt(p, nowSec);
        target = { x: st2.x, y: 0, z: st2.z, yaw: st2.yaw }; mode = st2.mode;
      }
      else if (nowSec < leaveAt + outTravel) {
        target = samplePath(ep, (nowSec - leaveAt) / outTravel); mode = 'walk';
      } else { mode = 'away'; }
    }
    p.mode = mode;
    p.visible = mode !== 'away';
    p.riding = !!(mode === 'walk' && target && target.seg === RIDE_SEG);
    if (target) {
      if (mode === 'walk' && Math.abs(target.yaw || 0) > 0.001) p.yaw = target.yaw;
      p.x = target.x; p.y = target.y || 0; p.z = target.z;
    }
    if (p.visible) seen++;
  });
  paintCar();
  // hide the instances that are away by putting them under the ground
  if (rig) {
    crew.forEach(function (p, i) {
      if (!p.visible) { p.y = -50; }
    });
  }
  return seen;
}

// ---------------------------------------------------------------- the stair
function buildStairMesh() {
  var s = STAIR;
  var g = new T.Group();
  var stone = new T.MeshLambertMaterial({ color: 0xb9b2a4 });
  var dark = new T.MeshLambertMaterial({ color: 0x8e8779 });
  var STEPS = 14;
  for (var i = 0; i < STEPS; i++) {
    var t = (i + 0.5) / STEPS;
    var z = lerp(s.z0, s.z1, t), y = t * s.y;
    var box = new T.Mesh(new T.BoxGeometry(0.34, 0.03, Math.abs(s.z1 - s.z0) / STEPS * 1.1), stone);
    box.position.set(s.x, y, z);
    box.castShadow = true; box.receiveShadow = true;
    g.add(box);
  }
  // stringers down both sides, so the flight reads as a stair and not as shelves
  [-0.17, 0.17].forEach(function (dx) {
    var run = Math.sqrt(Math.pow(s.z1 - s.z0, 2) + s.y * s.y);
    var st = new T.Mesh(new T.BoxGeometry(0.035, 0.09, run), dark);
    st.position.set(s.x + dx, s.y / 2 - 0.02, (s.z0 + s.z1) / 2);
    st.rotation.x = Math.atan2(s.y, Math.abs(s.z1 - s.z0));
    g.add(st);
  });
  // the landing into the floor plate
  var land = new T.Mesh(new T.BoxGeometry(Math.abs(s.x - s.landingX) + 0.06, 0.035, 0.34), stone);
  land.position.set((s.x + s.landingX) / 2, s.y - 0.018, s.z1);
  land.receiveShadow = true;
  g.add(land);
  return g;
}

// ---------------------------------------------------------------- the build
// What a passing vote puts in the city. The structure is chosen by kind, and it
// is put up in stages so it arrives by mechanism instead of appearing on a cut.
function buildStructure(spec) {
  var kind = spec.kind || 'park';
  var g = new T.Group();
  var stages = [];
  var w = spec.w || 1.6, d = spec.d || 1.2;
  var stone = new T.MeshLambertMaterial({ color: 0xcfc7b8 });
  var warm = new T.MeshLambertMaterial({ color: 0xb08a5a });
  var green = new T.MeshLambertMaterial({ color: 0x7d9459 });
  var steel = new T.MeshLambertMaterial({ color: 0x8e949a });
  function add(obj, at) { obj.visible = false; g.add(obj); stages.push({ o: obj, at: at }); return obj; }
  if (kind === 'park') {
    var bed = add(new T.Mesh(new T.BoxGeometry(w, 0.03, d), green), 0.02);
    bed.receiveShadow = true;
    var path = add(new T.Mesh(new T.BoxGeometry(w * 0.22, 0.035, d), stone), 0.18);
    path.receiveShadow = true;
    for (var t = 0; t < 5; t++) {
      var trunk = add(new T.Mesh(new T.CylinderGeometry(0.03, 0.04, 0.22, 6), warm), 0.3 + t * 0.09);
      trunk.position.set(spec.x - w * 0.3 + (t % 3) * w * 0.3, 0.11, spec.z - d * 0.25 + Math.floor(t / 3) * d * 0.45);
      var crown = add(new T.Mesh(new T.IcosahedronGeometry(0.13, 0), green), 0.36 + t * 0.09);
      crown.position.set(trunk.position.x, 0.28, trunk.position.z);
    }
    var bench = add(new T.Mesh(new T.BoxGeometry(0.34, 0.04, 0.09), warm), 0.62);
    bench.position.set(spec.x + w * 0.22, 0.10, spec.z);
  } else if (kind === 'works') {
    var base = add(new T.Mesh(new T.BoxGeometry(w * 0.5, 0.09, d * 0.5), stone), 0.02);
    base.position.set(spec.x, 0.045, spec.z);
    for (var lg = 0; lg < 4; lg++) {
      var a = lg * Math.PI / 2 + 0.78;
      var leg = add(new T.Mesh(new T.CylinderGeometry(0.012, 0.012, 0.52, 5), steel), 0.12 + lg * 0.02);
      leg.position.set(spec.x + Math.cos(a) * w * 0.16, 0.26, spec.z + Math.sin(a) * d * 0.16);
    }
    var tank = add(new T.Mesh(new T.CylinderGeometry(w * 0.26, w * 0.26, 0.22, 10), steel), 0.44);
    tank.position.set(spec.x, 0.58, spec.z);
    var cap = add(new T.Mesh(new T.ConeGeometry(w * 0.28, 0.10, 10), warm), 0.62);
    cap.position.set(spec.x, 0.74, spec.z);
  } else {                                   // a block: a small office / depot
    var found = add(new T.Mesh(new T.BoxGeometry(w, 0.05, d), stone), 0.02);
    found.position.set(spec.x, 0.025, spec.z);
    found.receiveShadow = true;
    var frame = add(new T.Mesh(new T.BoxGeometry(w * 0.94, spec.h || 0.6, d * 0.94), stone), 0.22);
    frame.position.set(spec.x, (spec.h || 0.6) / 2, spec.z);
    var band = add(new T.Mesh(new T.BoxGeometry(w * 0.96, 0.05, d * 0.96), warm), 0.55);
    band.position.set(spec.x, (spec.h || 0.6), spec.z);
    var roof = add(new T.Mesh(new T.BoxGeometry(w * 0.7, 0.06, d * 0.7), steel), 0.78);
    roof.position.set(spec.x, (spec.h || 0.6) + 0.06, spec.z);
  }
  return { group: g, stages: stages, spec: spec };
}

function landedSec(spec) {
  var s = spec.landed_at ? secOfDay(spec.landed_at) : null;
  return s === null ? -1 : s;
}
function buildProgress(spec, nowSec) {
  var landed = landedSec(spec);
  if (landed < 0) return 1;                  // no time on it: it is simply there
  var BUILD_SECONDS = 90;                    // the whole structure, watched
  return clamp((nowSec - landed) / BUILD_SECONDS, 0, 1);
}
function makeBuilds(list) {
  builtGroups.forEach(function (b) { root.remove(b.group); });
  builtGroups = [];
  list.forEach(function (spec) {
    var b = buildStructure(spec);
    root.add(b.group);
    builtGroups.push(b);
  });
}
function paintBuilds(nowSec) {
  builtGroups.forEach(function (b) {
    var p = buildProgress(b.spec, nowSec);
    b.stages.forEach(function (st) {
      var local = clamp((p - st.at) / 0.14, 0, 1);
      st.o.visible = local > 0;
      if (local > 0 && local < 1) {
        st.o.scale.set(1, local, 1);
        st.o.position.y = st.o.position.y;   // grows up from its own base
      }
    });
    b.group.userData.progress = p;
  });
}


// ---------------------------------------------------------------- the note
// A room with nobody in it and a site with nothing on it both look broken if
// they say nothing. One short line on a tap, and only for this module's own
// objects: the page keeps its own picking and its own camera.
var camera = null, renderer = null, noteEl = null, noteUntil = 0;

function meetingNow() { return activeMeeting(now(), 0); }

function roomLine() {
  var act = meetingNow();
  if (!act) return 'The founder\u2019s room: no meeting right now.';
  var n = 0;
  crew.forEach(function (p) { if (p.mode === 'sit') n++; });
  return (act.m.title || 'A meeting') + ' \u2014 ' + n + (n === 1 ? ' person seated' : ' people seated');
}
function buildLine(b) {
  var p = buildProgress(b.spec, now());
  var name = b.spec.name || b.spec.id;
  if (p < 1) return name + ': going up, ' + Math.round(p * 100) + '% done.';
  return name + (b.spec.option ? ' \u2014 built from \u201c' + b.spec.option + '\u201d' : '') + '.';
}
function notice(kind) {
  if (kind === 'room') return roomLine();
  var b = builtGroups.filter(function (g) { return g.spec.id === kind || g.spec.name === kind; })[0];
  return b ? buildLine(b) : 'Nothing is built here yet.';
}
function showNote(text, x, y) {
  if (!noteEl) {
    noteEl = document.createElement('div');
    noteEl.id = 'cityLifeNote';
    noteEl.style.cssText = 'position:fixed;z-index:2147482000;pointer-events:none;' +
      'font:12.5px/1.35 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;' +
      'color:#2f2418;background:rgba(255,253,247,.96);border:1px solid rgba(122,92,58,.28);' +
      'border-radius:9px;padding:7px 10px;box-shadow:0 10px 26px -14px rgba(70,48,20,.5);' +
      'max-width:240px;transition:opacity .15s linear';
    document.body.appendChild(noteEl);
  }
  noteEl.textContent = text;
  var w = window.innerWidth || 360, h = window.innerHeight || 640;
  noteEl.style.left = Math.max(8, Math.min(x + 12, w - 250)) + 'px';
  noteEl.style.top = Math.max(8, Math.min(y + 12, h - 60)) + 'px';
  noteEl.style.opacity = '1';
  noteUntil = performance.now() + 4200;
}
function hideNote() { if (noteEl) noteEl.style.opacity = '0'; }

function installTap() {
  if (!camera || !renderer || !renderer.domElement) return false;
  var ray = new T.Raycaster(), v = new T.Vector2();
  var downX = 0, downY = 0, downT = 0;
  var el = renderer.domElement;
  el.addEventListener('pointerdown', function (e) { downX = e.clientX; downY = e.clientY; downT = Date.now(); });
  el.addEventListener('pointerup', function (e) {
    if (Math.abs(e.clientX - downX) > 6 || Math.abs(e.clientY - downY) > 6) return;
    if (Date.now() - downT > 500) return;
    var r = el.getBoundingClientRect();
    v.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    v.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    ray.setFromCamera(v, camera);
    var targets = [];
    if (ROOM) targets.push(ROOM.group);
    builtGroups.forEach(function (b) { targets.push(b.group); });
    var hits = ray.intersectObjects(targets, true);
    if (!hits.length) { hideNote(); return; }
    var o = hits[0].object, kind = null;
    while (o) {
      if (ROOM && o === ROOM.group) { kind = 'room'; break; }
      var bg = builtGroups.filter(function (b) { return b.group === o; })[0];
      if (bg) { kind = bg.spec.id; break; }
      o = o.parent;
    }
    if (kind) showNote(notice(kind), e.clientX, e.clientY); else hideNote();
  });
  return true;
}

// ---------------------------------------------------------------- wiring
function bust(url) {
  // a URL that already carries a query string gets '&t=', not a second '?'.
  // The old '?' after '?v=...' made one long value for the first parameter, so
  // the buster was inert and the file was re-downloaded on every load.
  return url + (url.indexOf('?') >= 0 ? '&t=' : '?t=') + Date.now();
}
function load(url, fallback) {
  return fetch(bust(url), { cache: 'no-store' })
    .then(function (r) { if (!r.ok) throw new Error('none'); return r.json(); })
    .catch(function () { return fallback; });
}

export function initCityLife(opts) {
  opts = opts || {};
  T = opts.THREE || (typeof globalThis !== 'undefined' && globalThis.THREE);
  if (!T) throw new Error('city-life: THREE is required');
  scene = opts.scene; real = opts.real;
  camera = opts.camera || null; renderer = opts.renderer || null;
  if (!scene || !real) throw new Error('city-life: scene and real are required');
  clockHour = opts.clockHour != null ? opts.clockHour : (real.hour ? real.hour() : 12);
  elapsed0 = performance.now() / 1000;

  root = new T.Group();
  root.name = 'city-life';
  scene.add(root);

  // buildings() carries the address and the top only; the footprint comes from
  // the plan, which city-real publishes as place.specs / place.spot()
  var plan = real.place || null;
  // the module's own record of what it built: id, centre, width, depth, height
  // in module units. place.specs/place.spot no longer exist on this module, so
  // every footprint here used to fall back to 0.9 x 0.9 world units - smaller
  // than a real tower - and the crew's posts landed inside their own buildings.
  var REC = null;
  try {
    real.group.traverse(function (o) {
      if (!REC && o.userData && Object.prototype.toString.call(o.userData.buildings) === '[object Array]' && o.userData.buildings.length) REC = o.userData.buildings;
    });
  } catch (e) { REC = null; }
  function recordFootprint(id) {
    if (!REC) return null;
    var r = null;
    for (var q = 0; q < REC.length; q++) { if (REC[q].id === id) { r = REC[q]; break; } }
    if (!r || !r.w || !r.d) return null;
    return { w: r.w * K, d: r.d * K };
  }
  function footprintOf(id) {
    if (!plan || !plan.specs) return null;
    var spec = plan.specs.filter(function (s) { return s.id === id; })[0];
    if (!spec) return null;
    var sp = plan.spot(spec);
    return { w: sp.w * K, d: sp.d * K };
  }
  (real.buildings ? real.buildings() : []).forEach(function (b) {
    var f = footprintOf(b.id) || recordFootprint(b.id);
    BLD[b.id] = { id: b.id, cx: b.cx, cz: b.cz, top: b.top,
                  w: f ? f.w : 0.9, d: f ? f.d : 0.9 };
  });
  HQ = BLD.head || null;
  TOWER = real.tower || null;
  if (TOWER && HQ) {
    STAIR = buildStair();
    root.add(buildStairMesh());
    ROOM = foundersRoom();
    root.add(ROOM.group);
    LIFT = { x: STAIR.x, z: STAIR.z1 + 0.18, y0: STAIR.y, y1: ROOM.y + 0.06 };
    car = makeCar();
    root.add(car);
    SEATS = (real.seats && real.seats()) || ROOM.seats;
  }

  var stateUrl = opts.stateUrl || 'state.json';
  var meetingsUrl = opts.meetingsUrl || 'meetings.json';
  var buildsUrl = opts.buildsUrl || 'builds.json';

  // The page has already asked for state.json by the time it builds the city.
  // When it hands that promise over we use it and do not ask again: same data,
  // one round trip, and the promise is what orders the two.
  var stateReq = opts.statePromise
    ? Promise.resolve(opts.statePromise)
        .then(function (j) { return j || load(stateUrl, null); })
        .catch(function () { return load(stateUrl, null); })
    : load(stateUrl, null);
  var ready = Promise.all([stateReq, load(meetingsUrl, null), load(buildsUrl, null)])
    .then(function (r) {
      state = r[0];
      meetings = (r[1] && r[1].meetings) || [];
      builds = (r[2] && r[2].builds) || [];
      if (TOWER && HQ) makeCrew(state);
      makeBuilds(builds);
      place(now(), 0.016);
      poseAll(0.016);
      api.tap = installTap();
      return api;
    });

  var api = {
    version: '0.1',
    root: root,
    ready: ready,
    setTime: function (sec) { fixed = sec; },
    frame: function (dt) {
      if (noteEl && noteUntil && performance.now() > noteUntil) { hideNote(); noteUntil = 0; }
      var n = now();
      place(n, dt || 0.016);
      poseAll(dt || 0.016);
      paintBuilds(n);
    },
    // one wrapper, so the page needs no change: the life steps just before the
    // frame is drawn
    wrapRender: function (render) {
      return function () { api.frame(0.016); return render.apply(real, arguments); };
    },
    report: function () {
      var n = now(), seen = 0, sitting = 0;
      crew.forEach(function (p) { if (p.mode !== 'away') seen++; if (p.mode === 'sit') sitting++; });
      var act = activeMeeting(n, 0);
      var built = builtGroups.map(function (b) {
        return (b.spec.name || b.spec.id) + ' ' + Math.round((b.group.userData.progress || 0) * 100) + '%';
      });
      return hhmm(n) + '  people ' + seen + '/' + crew.length +
        (sitting ? '  seated ' + sitting : '') +
        (act ? '  meeting ' + (act.m.title || act.m.id) + ' in the roof room' : (meetings.length ? '' : '  no meeting recorded')) +
        (built.length ? '  built ' + built.join(', ') : '');
    },
    notice: notice,
    showNote: showNote,
    seats: function () { return SEATS; },
    stair: function () { return STAIR; },
    crew: function () { return crew; }
  };
  return api;
}
