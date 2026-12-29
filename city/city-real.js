/* city-real.js - the "looks like a place" pass for Operations City.

 One entry point:

   import { initCityReal } from './city-real.js';
   const real = initCityReal({ THREE, scene, camera, renderer });

 Built beside city-arch.js, not on top of it: the live city keeps working and
 the desk swaps this in when the look is approved.

 The three things that make a model read as a photograph, in order of how much
 they matter, are proportion, material and light - not polygon count. So the
 numbers here are real ones, converted at 1 unit = 3 metres:

   storey        3.0 m   1.00 unit
   floor slab    0.35 m  0.117 unit
   window head   2.6 m   0.867 unit
   person        1.75 m  0.58 unit
   desk          1.4 m   0.47 unit
   chair seat    0.45 m  0.15 unit

 Everything is derived from those, so a desk is desk-sized against a person
 and a person is person-sized against a floor, and the eye can check the whole
 picture against the one thing it knows the size of.
*/

var M = 1 / 3;                    // one metre, in units
var STOREY = 3.0 * M;             // 1.00
var SLAB = 0.35 * M;              // 0.117
var HEAD = 2.6 * M;               // 0.867
var PERSON = 1.75 * M;            // 0.58

// r8: one accent per company, desaturated, for the fascia band and the lobby
// wall. The mass of every building is glass and stone; ten saturated towers is
// what made the city read as a toy. The page matches these hexes for the labels.
var ACCENTS = {
  head: '#b08a4e', research: '#6f8f88', learning: '#8f7f9c', production: '#a3705e',
  analysis: '#b6a488', publishing: '#74889e', testing: '#7f9179',
  community: '#a67f8c', sales: '#b09a5c', infra: '#7e8592'
};

var PAL = {
  sky: '#f3d9b4', skyTop: '#a8c2d8', sun: '#ffd9a0',
  glass: '#8fa9b4', glassDark: '#5d7681', mullion: '#4c5358', spandrel: '#b9b2a4',
  concrete: '#cfc7b8', concreteDark: '#a49b8b', stone: '#9a8d7a',
  floor: '#cda877', floorDark: '#a8845a', core: '#6b6456',
  desk: '#cfc9bd', deskTop: '#e2dccf', chair: '#33383d',
  steel: '#8e949a', rail: '#b6bcc0', cornice: '#c8bda7', road: '#4a4a4c', marking: '#e8e3d4',
  // the cutaway palette, sampled from the design desk's references: the section
  // cut is the brightest thing on a building, the interior is warm, the glass is
  // cool, and nothing is pure black or pure white
  cut: '#e6e3da', ceil: '#ffc98f', iwall: '#c6bdad', frame: '#63665c',
  woodDk: '#594b3b', woodFloor: '#8c7f6d', soil: '#6a5744', waterC: '#8fb6ba',
  water: '#2c4a52', grass: '#7d9459', earth: '#8a7454',
  shirt: '#efe7d6', skin: '#d3a882'
};

var T, scene, camera, renderer;

// EVERY TEXTURE IN THIS CITY IS GENERATED, and every one of them used
// Math.random: the board's mottle, the paving grain, the glass's opposite
// skyline, the noise on the trim. So two loads of the same page drew two
// different cities from identical geometry - same camera, different picture.
// That is a large part of why three desks spent an evening describing three
// different pictures of one page. One seeded generator, fixed by default: the
// city is now the same city on every load, and two stills at the same camera
// can be compared pixel for pixel. Pass opts.seed to get a different one.
var RND_STATE = 1;
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
var rnd = mulberry32(RND_STATE);
function reseed(seed) {
  RND_STATE = (seed == null) ? 1 : (seed | 0) || 1;
  rnd = mulberry32(RND_STATE);
}
var NIGHT = null;   // night props, driven from the same hour as the rig
// day only: he removed night on 27 Dec. The props are off unless a page asks for
// them explicitly, so the night pass costs nothing on a phone by default.
var NIGHT_ENABLED = false;

// ---------------------------------------------------------------- geometry kit
var _v, _s, _e, _q, _m4, _c;
function boot(T2) {
  T = T2;
  _v = new T.Vector3(); _s = new T.Vector3(); _e = new T.Euler();
  _q = new T.Quaternion(); _m4 = new T.Matrix4(); _c = new T.Color();
}

var PRIM = null;
function prims() {
  if (PRIM) return PRIM;
  PRIM = {
    box: new T.BoxGeometry(1, 1, 1),
    plane: new T.PlaneGeometry(1, 1),
    cyl: new T.CylinderGeometry(0.5, 0.5, 1, 12),
    cyl6: new T.CylinderGeometry(0.5, 0.5, 1, 6),
    cyl24: new T.CylinderGeometry(0.5, 0.5, 1, 24),
    ico: new T.IcosahedronGeometry(0.5, 0),
    ico1: new T.IcosahedronGeometry(0.5, 1)
  };
  return PRIM;
}

// A Part collects transformed primitives with a colour each and merges them
// into one geometry: a floor of furniture is one draw call.
function Part() { this.parts = []; this.vary = 0; }

// Real surfaces are never one value: nudge each primitive a little so a facade
// reads as material instead of as a fill.
var _vc = null;
function varyColor(hex, amt) {
  if (!_vc) _vc = new T.Color();
  _vc.set(hex);
  var k = 1 + (rnd() - 0.5) * amt;
  _vc.multiplyScalar(k);
  return '#' + _vc.getHexString();
}

// Distance haze, baked into the colour. The module cannot own scene fog - the
// page does - so aerial perspective is mixed into the vertex colours instead.
function haze(hex, dist, near, far, tint) {
  if (!_vc) _vc = new T.Color();
  var c = new T.Color(hex), h = new T.Color(tint || '#f0d2a4');
  var t = Math.min(1, Math.max(0, (dist - near) / (far - near)));
  t = t * t * (3 - 2 * t) * 0.82;
  return '#' + c.lerp(h, t).getHexString();
}
Part.prototype.add = function (geo, x, y, z, sx, sy, sz, color, ry, rx, rz) {
  if (this.vary) color = varyColor(color, this.vary);
  _v.set(x, y, z); _s.set(sx, sy, sz);
  _e.set(rx || 0, ry || 0, rz || 0); _q.setFromEuler(_e);
  _m4.compose(_v, _q, _s);
  this.parts.push({ g: geo, m: _m4.clone(), c: color, sx: sx, sy: sy, sz: sz });
  return this;
};
Part.prototype.box = function (w, h, d, x, y, z, color, ry) {
  return this.add(prims().box, x, y + h / 2, z, w, h, d, color, ry);
};
Part.prototype.slab = function (w, h, d, x, y, z, color, ry) {
  return this.add(prims().box, x, y, z, w, h, d, color, ry);
};
Part.prototype.cyl = function (r, h, x, y, z, color, seg) {
  var g = seg === 6 ? prims().cyl6 : seg === 24 ? prims().cyl24 : prims().cyl;
  return this.add(g, x, y + h / 2, z, r * 2, h, r * 2, color);
};
Part.prototype.build = function () {
  if (!this.parts.length) return null;
  var geos = [], total = 0;
  for (var i = 0; i < this.parts.length; i++) {
    var p = this.parts[i];
    var g = p.g.clone();
    worldUV(g, p.sx, p.sy, p.sz);
    g.applyMatrix4(p.m);
    var n = g.attributes.position.count;
    var col = new Float32Array(n * 3);
    _c.set(p.c);
    for (var k = 0; k < n; k++) { col[k * 3] = _c.r; col[k * 3 + 1] = _c.g; col[k * 3 + 2] = _c.b; }
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    total += g.index ? g.index.count / 3 : n / 3;
    geos.push(g);
  }
  var out = mergeGeos(geos);
  out.userData.tris = total;
  return out;
};

function mergeGeos(list) {
  var pos = [], nor = [], col = [], uvA = [], idx = [], off = 0;
  list.forEach(function (g) {
    var p = g.attributes.position.array, n = g.attributes.normal.array, c = g.attributes.color.array;
    var uva = g.attributes.uv ? g.attributes.uv.array : null;
    for (var i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(n[i]); col.push(c[i]); }
    if (uva) { for (var u = 0; u < uva.length; u++) uvA.push(uva[u]); }
    else { for (var u2 = 0; u2 < g.attributes.position.count * 2; u2++) uvA.push(0); }
    if (g.index) {
      var ix = g.index.array;
      for (var j = 0; j < ix.length; j++) idx.push(ix[j] + off);
    } else {
      for (var k2 = 0; k2 < g.attributes.position.count; k2++) idx.push(k2 + off);
    }
    off += g.attributes.position.count;
    g.dispose();
  });
  var out = new T.BufferGeometry();
  out.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  out.setAttribute('uv', new T.Float32BufferAttribute(uvA, 2));
  out.setIndex(idx);
  return out;
}

// A texture is only worth having if it is the right size on the surface it
// sits on, so UVs are written in world units here and every material tiles at
// its own rate. One tile per UVTILE units, which is about 2.7 m.
var UVTILE = 0.9;
function worldUV(g, sx, sy, sz, tile) {
  var uv = g.attributes.uv;
  if (!uv) return;
  var t = tile || UVTILE;
  var ax = Math.abs(sx), ay = Math.abs(sy), az = Math.abs(sz);
  if (uv.count === 24) {                            // a box: six faces
    var dims = [[az, ay], [az, ay], [ax, az], [ax, az], [ax, ay], [ax, ay]];
    for (var f = 0; f < 6; f++) {
      var su = Math.max(0.03, dims[f][0]) / t, sv = Math.max(0.03, dims[f][1]) / t;
      for (var i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
  } else if (uv.count === 4) {                      // a plane: width by depth
    for (var q = 0; q < 4; q++) uv.setXY(q, uv.getX(q) * ax / t, uv.getY(q) * ay / t);
  } else {                                          // a cylinder or a blob
    var cu = Math.PI * Math.max(ax, az) / t;
    for (var r = 0; r < uv.count; r++) uv.setXY(r, uv.getX(r) * cu, uv.getY(r) * ay / t);
  }
  uv.needsUpdate = true;
}

// ---------------------------------------------------------------- occlusion
// Nothing darkens where two surfaces meet, and that is most of why objects
// read as pasted on rather than standing in the scene. True AO is too slow at
// runtime, so it is baked once into the vertex colours: each vertex darkens by
// how crowded it is with other geometry, and everything near the ground
// darkens again by how close it is to it.
function bakeAO(geo, radius, strength, floorK) {
  var pos = geo.attributes.position, col = geo.attributes.color;
  if (!pos || !col) return geo;
  var n = pos.count, i, j;
  var R = radius || 0.24, S = strength === undefined ? 0.62 : strength;
  var FK = floorK === undefined ? 0.34 : floorK;
  var key = function (x, y, z) {
    return Math.round(x * 300) + ',' + Math.round(y * 300) + ',' + Math.round(z * 300);
  };
  var uniq = [], seen = new Map(), map = new Int32Array(n);
  for (i = 0; i < n; i++) {
    var k = key(pos.getX(i), pos.getY(i), pos.getZ(i));
    var u = seen.get(k);
    if (u === undefined) {
      u = uniq.length; seen.set(k, u);
      uniq.push([pos.getX(i), pos.getY(i), pos.getZ(i)]);
    }
    map[i] = u;
  }
  var buckets = new Map();
  var cell = R;
  for (i = 0; i < uniq.length; i++) {
    var b = Math.floor(uniq[i][0] / cell) + ',' + Math.floor(uniq[i][1] / cell) + ',' + Math.floor(uniq[i][2] / cell);
    var arr = buckets.get(b); if (!arr) { arr = []; buckets.set(b, arr); }
    arr.push(i);
  }
  var occ = new Float32Array(uniq.length), R2 = R * R;
  for (i = 0; i < uniq.length; i++) {
    var p0 = uniq[i], bx = Math.floor(p0[0] / cell), by = Math.floor(p0[1] / cell), bz = Math.floor(p0[2] / cell), cnt = 0;
    for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) for (var dz = -1; dz <= 1; dz++) {
      var a2 = buckets.get((bx + dx) + ',' + (by + dy) + ',' + (bz + dz));
      if (!a2) continue;
      for (j = 0; j < a2.length; j++) {
        var q = uniq[a2[j]];
        var ddx = q[0] - p0[0], ddy = q[1] - p0[1], ddz = q[2] - p0[2];
        if (ddx * ddx + ddy * ddy + ddz * ddz <= R2) cnt++;
      }
    }
    occ[i] = cnt - 1;
  }
  var c = new T.Color();
  for (i = 0; i < n; i++) {
    var ao = 1 - Math.min(S, Math.max(0, occ[map[i]]) * 0.17);
    var y = pos.getY(i);
    var fy = y < 0.32 ? 1 - FK * Math.max(0, 1 - y / 0.32) : 1;
    c.setRGB(col.getX(i), col.getY(i), col.getZ(i)).multiplyScalar(ao * fy);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
  return geo;
}

function uvPlane(w, d, ru, rv) {
  var g = new T.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  var uv = g.attributes.uv;
  for (var i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (ru || 1), uv.getY(i) * (rv || 1));
  uv.needsUpdate = true;
  return g;
}

// ---------------------------------------------------------------- sky and env
// The glass has nothing to reflect unless there is a sky to reflect, and a
// reflected warm horizon is most of what makes glass read as glass.
var SKY = null;
function paintSky(size, top, mid, hor, ground) {
  var faces = [];
  for (var f = 0; f < 6; f++) {
    var c = SKY && SKY.canvases[f] ? SKY.canvases[f] : document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d');
    if (f === 2) {                                  // +Y: straight up
      g.fillStyle = top; g.fillRect(0, 0, size, size);
    } else if (f === 3) {                           // -Y: the ground
      g.fillStyle = ground; g.fillRect(0, 0, size, size);
    } else {
      var grad = g.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, top);
      grad.addColorStop(0.46, mid);
      grad.addColorStop(0.60, hor);
      grad.addColorStop(1, hor);
      g.fillStyle = grad; g.fillRect(0, 0, size, size);
      // what the glass actually reflects: a warm horizon with a town standing
      // on it. Without this a pane has nothing to show and reads as a tint.
      g.fillStyle = 'rgba(120,104,86,0.30)';
      var bw = size / 16;
      for (var bi2 = 0; bi2 < 16; bi2++) {
        var bh2 = size * (0.030 + ((bi2 * 37) % 11) / 11 * 0.055);
        g.fillRect(bi2 * bw + 1, size * 0.60 - bh2, bw - 2, bh2);
      }
      g.fillStyle = 'rgba(255,244,214,0.20)';
      g.fillRect(0, size * 0.585, size, size * 0.012);
    }
    faces.push(c);
  }
  return faces;
}

// The glass has nothing to reflect unless there is a sky to reflect, and a
// reflected warm horizon is most of what makes glass read as glass. The faces
// are kept, so setHour can repaint the same sky at a different hour.
function skyCube(size) {
  var faces = paintSky(size, PAL.skyTop, '#dfe3dd', PAL.sky, '#6d6a58');
  var tex = new T.CubeTexture(faces);
  tex.needsUpdate = true;
  tex.colorSpace = T.SRGBColorSpace;
  SKY = { tex: tex, canvases: faces, size: size };
  return tex;
}

// Procedural textures. A flat colour reads as plastic at any distance; a
// mottle of two or three tones of the same colour reads as a surface.
function canvasTex(size, paint, srgb) {
  var c = document.createElement('canvas');
  c.width = c.height = size;
  paint(c.getContext('2d'), size);
  var t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  if (srgb !== false) t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function grassTex() {
  return canvasTex(128, function (g, s) {
    g.fillStyle = '#6f6b63'; g.fillRect(0, 0, s, s);
    for (var i = 0; i < 2200; i++) {
      var x = rnd() * s, y = rnd() * s, r = 0.8 + rnd() * 2.6, t = rnd();
      g.fillStyle = t < 0.42 ? 'rgba(104,100,93,0.55)'
        : t < 0.78 ? 'rgba(126,121,112,0.40)'
        : 'rgba(146,140,128,0.26)';
      g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
    }
  });
}

// the presentation board: warm white, two tones, no colour of its own. The
// district's own paving is grey and olive; the board under it must not be.
function boardTex() {
  return canvasTex(256, function (g, sz) {
    g.fillStyle = '#f4efe3'; g.fillRect(0, 0, sz, sz);
    for (var i = 0; i < 1100; i++) {
      var x = rnd() * sz, y = rnd() * sz, r = 2 + rnd() * 11;
      g.fillStyle = (i % 2) ? 'rgba(233,227,214,0.45)' : 'rgba(251,248,241,0.5)';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
  });
}

function pavingTex() {
  return canvasTex(256, function (g, s) {
    var n = 4, cell = s / n;
    g.fillStyle = '#8d8577'; g.fillRect(0, 0, s, s);
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        var v = 0.90 + rnd() * 0.16;
        var r = Math.round(214 * v), gg = Math.round(204 * v), b = Math.round(186 * v);
        g.fillStyle = 'rgb(' + r + ',' + gg + ',' + b + ')';
        g.fillRect(x * cell + 1.5, y * cell + 1.5, cell - 3, cell - 3);
        // a little grain inside each slab
        for (var k = 0; k < 40; k++) {
          g.fillStyle = 'rgba(120,112,98,' + (0.03 + rnd() * 0.06) + ')';
          g.fillRect(x * cell + rnd() * cell, y * cell + rnd() * cell, 2, 2);
        }
      }
    }
  });
}

function asphaltTex() {
  return canvasTex(128, function (g, s2) {
    g.fillStyle = '#6a6459'; g.fillRect(0, 0, s2, s2);
    for (var i = 0; i < 3200; i++) {
      var v = rnd();
      g.fillStyle = v < 0.5 ? 'rgba(88,83,76,0.55)' : v < 0.85 ? 'rgba(120,114,104,0.45)' : 'rgba(52,49,45,0.40)';
      g.fillRect(rnd() * s2, rnd() * s2, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  });
}

// A detail map: near white, so it multiplies whatever colour the vertex
// carries rather than imposing one, with the structure that particular
// material has - grain and form-work on concrete, courses and joints on stone,
// aggregate on asphalt. This is what stops every surface being one flat tone.
function detailTex(kind) {
  return canvasTex(128, function (g, s) {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
    var i, v, t;
    if (kind === 'asphalt') {
      for (i = 0; i < 2800; i++) {
        t = rnd();
        g.fillStyle = t < 0.50 ? 'rgba(74,72,68,0.50)'
          : t < 0.86 ? 'rgba(196,194,188,0.42)' : 'rgba(44,42,40,0.42)';
        g.beginPath();
        g.arc(rnd() * s, rnd() * s, 0.6 + rnd() * 1.7, 0, 6.2832);
        g.fill();
      }
    } else {
      for (i = 0; i < 5200; i++) {
        v = Math.round(255 * (0.82 + rnd() * 0.18));
        g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.16 + rnd() * 0.22) + ')';
        g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
      }
    }
    if (kind === 'stone') {
      for (var y = 0; y < s; y += 16) {
        g.fillStyle = 'rgba(118,114,104,0.34)'; g.fillRect(0, y, s, 1.6);
        for (var x = (y / 16) % 2 ? 14 : 32; x < s; x += 34) {
          g.fillStyle = 'rgba(118,114,104,0.28)'; g.fillRect(x, y, 1.6, 16);
        }
      }
    } else if (kind === 'concrete') {
      for (var y2 = 0; y2 < s; y2 += 34) {
        g.fillStyle = 'rgba(138,134,126,0.15)'; g.fillRect(0, y2, s, 1);
      }
      for (var b = 0; b < 24; b++) {
        var x2 = rnd() * s, w2 = 1 + rnd() * 3;
        g.fillStyle = 'rgba(148,144,136,' + (0.05 + rnd() * 0.07) + ')';
        g.fillRect(x2, 0, w2, s * (0.3 + rnd() * 0.7));
      }
    }
  });
}

// A facade: a panel joint grid with a faint vertical rib, so a wall is a
// surface made of pieces rather than one extruded tone.
function facadeTex() {
  return canvasTex(128, function (g, s) {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, s, s);
    for (var i = 0; i < 3000; i++) {
      var v = Math.round(255 * (0.86 + rnd() * 0.14));
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.14 + rnd() * 0.18) + ')';
      g.fillRect(rnd() * s, rnd() * s, 1 + rnd() * 2, 1 + rnd() * 2);
    }
    // the joint between panels, and the shadow under the one above
    g.fillStyle = 'rgba(112,108,100,0.42)'; g.fillRect(0, 0, s, 3);
    g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(0, 3, s, 2);
    g.fillStyle = 'rgba(112,108,100,0.34)'; g.fillRect(0, 0, 3, s);
    g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(3, 0, 2, s);
    // the window rhythm: two bays across, one storey down, each a dark inset
    // with a light reveal on top. This is what stops a block reading as filler.
    for (var wx = 0; wx < 2; wx++) {
      var x0 = s * (0.14 + wx * 0.50), ww = s * 0.30;
      g.fillStyle = 'rgba(74,82,88,0.55)';
      g.fillRect(x0, s * 0.22, ww, s * 0.50);
      g.fillStyle = 'rgba(255,252,240,0.42)';
      g.fillRect(x0 - 2, s * 0.22 - 3, ww + 4, 3);
      g.fillStyle = 'rgba(60,64,66,0.35)';
      g.fillRect(x0 - 2, s * 0.72, ww + 4, 3);
      g.fillStyle = 'rgba(255,255,255,0.22)';
      g.fillRect(x0 + ww * 0.47, s * 0.22, 2, s * 0.50);
    }
    g.fillStyle = 'rgba(96,92,86,0.16)'; g.fillRect(0, s * 0.78, s, 2);
  });
}

// ripple normals, so the river is not a mirror of plate glass. Pure sine
// waves tile into a visible diamond lattice, so the height field is value
// noise over three octaves with a slow swell on top of it: irregular at every
// scale, and it wraps so the tile is seamless.
function waterNormalTex() {
  var s = 128, i, x, y;
  var seed = 1337;
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  var grid = [];
  var oct = [{ f: 4, a: 1.0 }, { f: 9, a: 0.55 }, { f: 21, a: 0.28 }, { f: 47, a: 0.12 }];
  oct.forEach(function (o) {
    var n = o.f, g = new Float32Array(n * n);
    for (i = 0; i < n * n; i++) g[i] = rnd();
    grid.push({ n: n, g: g, a: o.a });
  });
  function sample(l, u, v) {
    var n = l.n, fu = u * n, fv = v * n;
    var x0 = Math.floor(fu), y0 = Math.floor(fv);
    var tx = fu - x0, ty = fv - y0;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    var x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
    x0 = ((x0 % n) + n) % n; y0 = ((y0 % n) + n) % n;
    var a = l.g[y0 * n + x0], b = l.g[y0 * n + x1], c = l.g[y1 * n + x0], d = l.g[y1 * n + x1];
    return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }
  var h = new Float32Array(s * s);
  for (y = 0; y < s; y++) {
    for (x = 0; x < s; x++) {
      var u = x / s, v = y / s, val = 0;
      for (i = 0; i < grid.length; i++) val += sample(grid[i], u, v) * grid[i].a;
      // one long swell, so the water has a direction as well as chop
      val += Math.sin((u * 2 + v) * 6.2832) * 0.30;
      h[y * s + x] = val;
    }
  }
  return canvasTex(s, function (g) {
    var img = g.createImageData(s, s);
    for (y = 0; y < s; y++) {
      for (x = 0; x < s; x++) {
        var l = h[y * s + ((x + s - 1) % s)], r = h[y * s + ((x + 1) % s)];
        var d = h[((y + s - 1) % s) * s + x], u2 = h[((y + 1) % s) * s + x];
        var nx = (l - r) * 2.2, ny = (d - u2) * 2.2, nz = 1, len = Math.sqrt(nx * nx + ny * ny + 1);
        var i2 = (y * s + x) * 4;
        img.data[i2] = (nx / len * 0.5 + 0.5) * 255;
        img.data[i2 + 1] = (ny / len * 0.5 + 0.5) * 255;
        img.data[i2 + 2] = (nz / len * 0.5 + 0.5) * 255;
        img.data[i2 + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }, false);
}

function makeMaterials(env) {
  var mat = {};
  mat.trim = new T.MeshStandardMaterial({
    vertexColors: true, roughness: 0.86, metalness: 0.02,
    map: detailTex('concrete'),
    envMap: env, envMapIntensity: 0.30
  });
  // the town's walls get a facade, not a concrete pour
  mat.facade = new T.MeshStandardMaterial({
    vertexColors: true, roughness: 0.82, metalness: 0.03,
    map: facadeTex(),
    envMap: env, envMapIntensity: 0.30
  });
  // the inside of a floor plate has no sky to see and no sun reaches it: it
  // gets its own material with a warm floor of light, or the cutaway is black
  // A cut-open floor is lit by its own ceiling, not by the sun, so the material
  // carries the light: a warm emissive floor of its own. Without it every floor
  // in the section renders as a dark shelf, which is exactly how a cutaway dies.
  mat.inside = new T.MeshStandardMaterial({
    vertexColors: true, roughness: 0.90, metalness: 0.0,
    emissive: new T.Color('#ffd9a8'), emissiveIntensity: 0.88,
    envMap: env, envMapIntensity: 0.12
  });
  // the pool of warm light each floor plate sits in
  mat.glow = new T.MeshBasicMaterial({
    map: canvasTex(128, function (g, sz) {
      var rg = g.createRadialGradient(sz / 2, sz / 2, 2, sz / 2, sz / 2, sz / 2);
      rg.addColorStop(0, 'rgba(255,226,178,0.85)');
      rg.addColorStop(0.45, 'rgba(255,208,150,0.34)');
      rg.addColorStop(1, 'rgba(255,200,140,0)');
      g.fillStyle = rg; g.fillRect(0, 0, sz, sz);
    }),
    transparent: true, opacity: 0.055, depthWrite: false,
    blending: T.AdditiveBlending, side: T.DoubleSide
  });
  mat.trimFlat = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  mat.glass = new T.MeshStandardMaterial({
    color: new T.Color('#9fbec9'), metalness: 1.0, roughness: 0.062,
    envMap: env, envMapIntensity: 3.10, transparent: true, opacity: 0.74,
    side: T.DoubleSide, depthWrite: false
  });
  // A pane of glass at golden hour is mostly a picture of the sky: a warm band
  // low down and a cool one high up, brighter toward the sun. Without that the
  // glass is a faint tint and the tower reads as an open shelf.
  // A curtain wall at golden hour is mostly a picture of what is opposite it:
  // sky above, warm horizon in the middle, the town in silhouette below, dark
  // at the reveals. Painted once and mapped over the pane.
  mat.glassSheen = new T.MeshBasicMaterial({
    map: canvasTex(256, function (g, sz) {
      var gr = g.createLinearGradient(0, 0, 0, sz);
      gr.addColorStop(0, '#7ea3bd');
      gr.addColorStop(0.30, '#a9c4cf');
      gr.addColorStop(0.52, '#e4d3ae');
      gr.addColorStop(0.66, '#ffcf92');
      gr.addColorStop(0.80, '#c99a68');
      gr.addColorStop(1, '#4a4038');
      g.fillStyle = gr; g.fillRect(0, 0, sz, sz);
      // the town opposite, in silhouette along the lower band
      g.fillStyle = 'rgba(64,58,52,0.55)';
      var x = 0;
      while (x < sz) {
        var bw = 10 + rnd() * 26, bh = 12 + rnd() * 46;
        g.fillRect(x, sz - bh - 18, bw, bh + 20);
        x += bw + 2;
      }
      // sun glint high on one side
      var rg = g.createRadialGradient(sz * 0.30, sz * 0.30, 2, sz * 0.30, sz * 0.30, sz * 0.55);
      rg.addColorStop(0, 'rgba(255,246,220,0.85)');
      rg.addColorStop(1, 'rgba(255,246,220,0)');
      g.fillStyle = rg; g.fillRect(0, 0, sz, sz);
      // darker at the reveals
      var eg = g.createLinearGradient(0, 0, sz, 0);
      eg.addColorStop(0, 'rgba(40,44,46,0.55)');
      eg.addColorStop(0.12, 'rgba(40,44,46,0)');
      eg.addColorStop(0.88, 'rgba(40,44,46,0)');
      eg.addColorStop(1, 'rgba(40,44,46,0.55)');
      g.fillStyle = eg; g.fillRect(0, 0, sz, sz);
    }),
    transparent: true, opacity: 0.72, depthWrite: false, side: T.DoubleSide
  });
  mat.water = new T.MeshStandardMaterial({
    color: new T.Color('#3a5a56'), metalness: 1.0, roughness: 0.13,
    envMap: env, envMapIntensity: 0.95,
    normalMap: waterNormalTex(), normalScale: new T.Vector2(0.14, 0.14),
    transparent: false, opacity: 1.0
  });
  mat.grass = new T.MeshStandardMaterial({
    map: grassTex(), color: 0xffffff,   // the surround reads as dry ground, not as lawn roughness: 0.98, metalness: 0.0,
    envMap: env, envMapIntensity: 0.16
  });
  mat.asphalt = new T.MeshStandardMaterial({
    map: asphaltTex(), roughness: 0.95, metalness: 0.0,
    bumpMap: detailTex('asphalt'), bumpScale: 0.02,
    envMap: env, envMapIntensity: 0.14
  });
  mat.paving = new T.MeshStandardMaterial({
    map: pavingTex(), roughness: 0.90, metalness: 0.02,
    bumpMap: detailTex('stone'), bumpScale: 0.015,
    envMap: env, envMapIntensity: 0.20
  });
  mat.road = new T.MeshLambertMaterial({ color: new T.Color(PAL.road) });
  mat.board = new T.MeshStandardMaterial({
    map: boardTex(), color: new T.Color('#ffffff'),
    roughness: 0.97, metalness: 0.0, envMap: env, envMapIntensity: 0.08
  });
  mat.concrete = new T.MeshStandardMaterial({
    vertexColors: true, color: new T.Color('#ffffff'),
    roughness: 0.92, metalness: 0.02,
    map: detailTex('stone'), envMap: env, envMapIntensity: 0.18
  });
  // the ceiling line: emissive geometry, never a light object. The doc's
  // #ffe3bd at full basic brightness is what makes the interior glow warm
  // against the cool glass, and it is the whole reason the references look
  // expensive at a glance.
  // unlit AND per-vertex: a Basic material without vertexColors throws away the
  // colour each part was given, which is why the warm band kept coming out
  // cream whatever hex it was handed
  mat.lit = new T.MeshBasicMaterial({ color: new T.Color('#ffffff'), vertexColors: true });
  // the section cut is unlit on purpose. The cut faces are the shadow side of
  // the building, and a lit rim there is a rim you cannot see: the doc calls the
  // cut edge the brightest thing on the building, so it is drawn flat pale.
  mat.cut = new T.MeshBasicMaterial({ color: new T.Color('#efece3') });
  return mat;
}

// ---------------------------------------------------------------- the tower
// One tower, cut open on the near corner, with floors you can read: desks,
// chairs, people, ceiling light, a core with a stair and lift doors.
function buildTower(spec, MAT) {
  var w = spec.w, d = spec.d, floors = spec.floors;
  var H = floors * STOREY;
  var cx = spec.x + w / 2, cz = spec.z + d / 2;
  // THE CUT BAY: one structural bay at the +x/+z corner, 6.5 m deep, fixed for
  // the life of the model. It is declared HERE, at the top, because the podium
  // below is cut on the same bay: declared further down (it was, at the cut
  // section) `var` hoists it as undefined and `pw - undefined` put NaN into
  // every position of the podium's two wall boxes, 144 of 144 floats.
  var CUT_BAY = Math.min(Math.max(0.22 * Math.min(w, d), 6.5 * M), 0.46 * Math.min(w, d));

  var skin = new Part(), inside = new Part(), detail = new Part(), lightPart = new Part();
  var wall = new Part(), glow = new Part(), rim = new Part();
  skin.vary = 0.05; detail.vary = 0.05; inside.vary = 0.05;
  // the curtain wall is per face, so the faces the cut removes take their
  // mullions with them - otherwise the section is seen through a black cage
  var mull = { px: new Part(), nx: new Part(), pz: new Part(), nz: new Part() };

  // Four floor finishes, so no two neighbouring plates read the same. Warm
  // timber, pale carpet, grey stone, darker timber.
  var FIN = [
    { a: '#8c7f6d', b: '#6f6455', c: '#9a8d7a' },   // herringbone office floor
    { a: '#c6bdad', b: '#a79a87', c: '#d2c9b8' },   // pale stone
    { a: '#7f7362', b: '#655b4c', c: '#8f8371' },   // darker timber
    { a: '#b3a898', b: '#948a7b', c: '#c2b7a6' }    // warm concrete screed
  ];

  // ---- podium: two storeys of glass on a stone base, wider than the shaft
  var podH = 2.35 * STOREY;   // a taller first storey, so the base reads as a base
  var pw = w * 1.34, pd = d * 1.34;
  detail.slab(pw * 1.04, 0.12, pd * 1.04, cx, 0.06, cz, PAL.stone);        // base plinth
  // the podium is opened at the same corner, so the cut runs to the ground and
  // the lobby is seen through it. Two boxes make the L.
  wall.box(pw - CUT_BAY, podH, pd, cx - CUT_BAY / 2, 0.12, cz, PAL.stone);
  wall.box(CUT_BAY, podH, pd - CUT_BAY, cx + pw / 2 - CUT_BAY / 2, 0.12, cz - CUT_BAY / 2, PAL.stone);
  detail.slab(pw * 1.02, SLAB, pd * 1.02, cx, podH + 0.06, cz, PAL.concreteDark);
  // podium glazing, deep-set, with a stone pier at each corner
  ['pz', 'nz', 'px', 'nx'].forEach(function (k) {
    var lz = (k === 'pz' || k === 'nz');
    var span = lz ? pw : pd;
    var ax = cx, az = cz;
    if (k === 'pz') az = cz + pd / 2;
    if (k === 'nz') az = cz - pd / 2;
    if (k === 'px') ax = cx + pw / 2;
    if (k === 'nx') ax = cx - pw / 2;
    for (var q = 0; q < 4; q++) {
      var t = (q + 0.5) / 4 - 0.5;
      var ox = lz ? ax + t * span * 0.92 : ax;
      var oz = lz ? az : az + t * span * 0.92;
      mull[k].slab(lz ? span * 0.18 : 0.03, podH * 0.86, lz ? 0.03 : span * 0.18,
        ox, podH * 0.5, oz, PAL.glassDark);
    }
    // corner piers
    mull[k].box(0.10, podH, 0.10, ax + (k === 'px' ? -0.05 : k === 'nx' ? 0.05 : -span * 0.5 + 0.05),
      podH * 0.06, az + (k === 'pz' ? -0.05 : k === 'nz' ? 0.05 : -span * 0.5 + 0.05), PAL.stone);
  });

  // ---- THE CUT. One bay at the +x/+z corner, fixed for the life of the model.
  // Two faces open at a corner stay legible through about 180 degrees of orbit;
  // a single open face closes at 90 and reads as a missing wall. 6.5 m deep
  // (2.167 units) is one structural bay, and the wall behind it is solid, so
  // the plate behind the cut is dark and costs nothing. +x/+z is the arris the
  // district camera looks at first.
  // (CUT_BAY is declared above, with the podium: the podium's two L-shaped
  // walls are cut on the same bay, and it used to be declared down here, which
  // left it undefined at the podium's first use and put NaN in every position
  // of those two boxes.)
  var cxCut = cx + w / 2 - CUT_BAY;      // back wall, parallel to the +x face
  var czCut = cz + d / 2 - CUT_BAY;      // back wall, parallel to the +z face
  var cutL = cx + w / 2 - CUT_BAY / 2;   // centre of the open bay, in x
  var cutM = cz + d / 2 - CUT_BAY / 2;   // centre of the open bay, in z

  // ---- the lobby: stone floor, a reception desk, a bench, and a straight
  // flight crossing the two-storey void behind the open corner
  inside.slab(pw * 0.97, 0.022, pd * 0.97, cx, 0.13, cz, '#cfc7b8');
  inside.box(0.62, 0.34, 0.20, cx - pw * 0.14, 0.15, cz + pd * 0.18, PAL.woodFloor);
  inside.box(0.58, 0.05, 0.25, cx - pw * 0.14, 0.49, cz + pd * 0.18, PAL.deskTop);
  inside.box(0.50, 0.10, 0.17, cx + pw * 0.16, 0.15, cz - pd * 0.20, PAL.woodDk);
  inside.box(0.05, 0.15, 0.15, cx + pw * 0.16 - 0.21, 0.15, cz - pd * 0.20, '#4a463c');
  inside.box(0.05, 0.15, 0.15, cx + pw * 0.16 + 0.21, 0.15, cz - pd * 0.20, '#4a463c');
  for (var lb = 0; lb < 10; lb++) {
    inside.box(0.30, 0.032, 0.13, cx + pw / 2 - 0.36, 0.13 + (lb + 0.5) * (podH - 0.13) / 10,
      cz + pd / 2 - 0.30 - (lb + 0.5) * 0.125, PAL.cut);
  }

  // ---- the shaft
  var shaftW = w, shaftD = d;
  for (var f = 0; f < floors; f++) {
    var y = podH + f * STOREY;
    var top = y + STOREY;
    var fin = FIN[f % FIN.length];

    // floor: structure, then the finish, then a darker edge line
    inside.slab(shaftW, SLAB, shaftD, cx, y - SLAB / 2, cz, '#c6c0b3');
    inside.slab(shaftW * 0.985, 0.018, shaftD * 0.985, cx, y + 0.009, cz, fin.a);
    // the ceiling of the room: a warm plane under the slab above, so a floor
    // reads as a room with a lit lid rather than a shelf with an edge
    inside.slab(shaftW * 0.985, 0.012, shaftD * 0.985, cx, top - 0.014, cz, '#efe2c9');
    // the ceiling shadows the floor at the window, so the plate has a dark
    // border and its bright edge stops reading as a shelf
    var bw2 = shaftW * 0.14, bd2 = shaftD * 0.14;
    inside.slab(shaftW, 0.010, bd2, cx, y + 0.020, cz + shaftD / 2 - bd2 / 2, '#9a9486');
    inside.slab(shaftW, 0.010, bd2, cx, y + 0.020, cz - shaftD / 2 + bd2 / 2, '#9a9486');
    inside.slab(bw2, 0.010, shaftD, cx + shaftW / 2 - bw2 / 2, y + 0.020, cz, '#9a9486');
    inside.slab(bw2, 0.010, shaftD, cx - shaftW / 2 + bw2 / 2, y + 0.020, cz, '#9a9486');
    // the section cut: a thin bright line along the slab edge, which is most
    // of what makes a cutaway read as a section rather than a shelf
    detail.slab(shaftW * 1.012, 0.026, 0.026, cx, y + SLAB * 0.30, cz + shaftD / 2, PAL.cut);
    detail.slab(shaftW * 1.012, 0.026, 0.026, cx, y + SLAB * 0.30, cz - shaftD / 2, PAL.cut);
    detail.slab(0.026, 0.026, shaftD * 1.012, cx + shaftW / 2, y + SLAB * 0.30, cz, PAL.cut);
    detail.slab(0.026, 0.026, shaftD * 1.012, cx - shaftW / 2, y + SLAB * 0.30, cz, PAL.cut);
    // spandrel band at the plate edge: dark, so the floors do not read as
    // bright stacked shelves from outside
    var spC = '#a7a9a4';
    detail.slab(shaftW * 1.006, SLAB * 1.7, 0.02, cx, y - SLAB / 2, cz + shaftD / 2, spC);
    detail.slab(shaftW * 1.006, SLAB * 1.7, 0.02, cx, y - SLAB / 2, cz - shaftD / 2, spC);
    detail.slab(0.02, SLAB * 1.7, shaftD * 1.006, cx + shaftW / 2, y - SLAB / 2, cz, spC);
    detail.slab(0.02, SLAB * 1.7, shaftD * 1.006, cx - shaftW / 2, y - SLAB / 2, cz, spC);

    // ceiling light: a strip per bay, just under the slab above, and a warm
    // pool on the floor below it so each plate catches its own light
    var stripZ = [-0.26, 0.26];
    for (var si = 0; si < 2; si++) {
      var sz = cz + stripZ[si] * shaftD;
      lightPart.slab(shaftW * 0.52, 0.012, 0.040, cx + shaftW * 0.06, top - 0.040, sz, '#d8c49e');
      glow.add(prims().plane, cx + shaftW * 0.06, y + 0.035, sz, shaftW * 0.42, shaftD * 0.26, 1, '#ffcf9a', 0, -Math.PI / 2, 0);
    }
    lightPart.slab(shaftW * 0.10, 0.012, 0.038, cx + shaftW * 0.30, top - 0.040, cz, '#d8c49e');

    // ---- the cut box. Everything furnished is inside it: a solid back wall,
    // the bright section rim, the warm ceiling band, the stair in the open
    // corner and one floor of office. The plate behind the back wall is dark
    // and never seen, so it carries no furniture at all.
    inside.box(0.05, STOREY, CUT_BAY, cxCut, y, cz + d / 2 - CUT_BAY / 2, PAL.iwall);
    inside.box(CUT_BAY, STOREY, 0.05, cutL, y, czCut, PAL.iwall);
    // THE RIM: every cut slab edge, wall arris and soffit line in the section
    // colour. This is the single most important detail on the building. Without
    // it a cut reads as a missing wall, i.e. a bug.
    var RW = 0.050;      // 0.15 m, the doc's rim, at 1 unit = 3 m
    rim.slab(CUT_BAY + RW, 0.034, RW, cutL, y + SLAB * 0.30, cz + d / 2, PAL.cut);
    rim.slab(RW, 0.034, CUT_BAY + RW, cx + w / 2, y + SLAB * 0.30, cutM, PAL.cut);
    rim.slab(CUT_BAY + RW, 0.026, 0.026, cutL, top - 0.032, cz + d / 2, PAL.cut);
    rim.slab(0.026, 0.026, CUT_BAY + RW, cx + w / 2, top - 0.032, cutM, PAL.cut);
    rim.box(RW, STOREY, RW, cxCut, y, cz + d / 2 - RW / 2, PAL.cut);
    rim.box(RW, STOREY, RW, cx + w / 2 - RW / 2, y, czCut, PAL.cut);
    // the warm band, twice: a lit ceiling strip for a level view, and a warm
    // pool on the floor for the district camera, which looks down into the cut
    // and would otherwise see only the ceiling's shadow side
    lightPart.slab(CUT_BAY * 0.92, 0.034, CUT_BAY * 0.66, cutL - CUT_BAY * 0.03,
      top - 0.090, cutM - CUT_BAY * 0.12, PAL.ceil);
    // the floor pool sits ON TOP of the floor finish (the finish tops out at
    // 0.027): at 0.026 it was buried inside it and the warm band did not read
    // at all on the phone
    lightPart.slab(CUT_BAY * 0.98, 0.008, CUT_BAY * 0.98, cutL, y + 0.034, cutM, '#ffcf9c');

    // ---- a desk run along the back wall: four desks, each a top, two legs, a
    // dark monitor, a dark chair. The run reads as a line from outside.
    var dkr = 4;
    for (var dk = 0; dk < dkr; dk++) {
      var dz2 = cz + d / 2 - CUT_BAY + 0.30 + dk * ((CUT_BAY - 0.58) / (dkr - 1));
      var dx2 = cxCut + 0.30;
      inside.box(0.22, 0.030, 0.42, dx2, y + 0.246, dz2, '#a08a6c');
      inside.box(0.19, 0.230, 0.022, dx2 - 0.01, y, dz2 - 0.20, PAL.woodDk);
      inside.box(0.024, 0.246, 0.38, dx2 - 0.09, y, dz2, PAL.concrete);
      inside.box(0.024, 0.246, 0.38, dx2 + 0.09, y, dz2, PAL.concrete);
      inside.box(0.020, 0.095, 0.155, dx2 + 0.03, y + 0.283, dz2, '#15181b');
      inside.box(0.135, 0.018, 0.135, dx2 + 0.215, y + 0.145, dz2, '#2b2f33');
      inside.box(0.018, 0.155, 0.135, dx2 + 0.275, y + 0.155, dz2, '#23272b');
      inside.box(0.024, 0.145, 0.024, dx2 + 0.215, y, dz2, '#7c8288');
    }
    // a person at one of them, two floors in three
    if (f % 3 !== 1) {
      var pxs = cxCut + 0.46, pzs = cz + d / 2 - CUT_BAY + 0.30 + (f % 3) * 0.55;
      var shirt = (f % 3) === 0 ? '#e6dfd0' : (f % 3) === 2 ? '#5d7d9a' : '#8a6f5c';
      inside.box(0.115, 0.170, 0.085, pxs, y + 0.165, pzs, shirt);
      inside.box(0.058, 0.070, 0.058, pxs, y + 0.285, pzs, PAL.skin);
      inside.box(0.110, 0.045, 0.070, pxs, y + 0.100, pzs - 0.01, '#4a4f54');
    }
    // one enclosed meeting room on alternate floors: a framed glass partition,
    // a table and six chairs. It is the thing that says "office" instantly.
    if (f % 2 === 0) {
      var mxx = cxCut + CUT_BAY * 0.60, mzz = czCut + 0.30;
      inside.box(CUT_BAY * 0.50, 0.030, 0.115, mxx, y + 0.240, mzz, '#a08a6c');
      inside.box(0.024, 0.240, 0.024, mxx - CUT_BAY * 0.19, y, mzz, PAL.steel);
      inside.box(0.024, 0.240, 0.024, mxx + CUT_BAY * 0.19, y, mzz, PAL.steel);
      for (var mc = 0; mc < 3; mc++) {
        var mqx = mxx - CUT_BAY * 0.16 + mc * CUT_BAY * 0.16;
        inside.box(0.085, 0.016, 0.085, mqx, y + 0.140, mzz + 0.135, '#585d62');
        inside.box(0.085, 0.016, 0.085, mqx, y + 0.140, mzz - 0.135, '#585d62');
      }
      for (var pv = 0; pv < 4; pv++) {
        detail.box(0.016, 0.255, 0.016, mxx - CUT_BAY * 0.25 + pv * (CUT_BAY * 0.167), y, mzz + 0.245, PAL.frame);
      }
      detail.slab(CUT_BAY * 0.52, 0.018, 0.018, mxx, y + 0.255, mzz + 0.245, PAL.frame);
    }
    // two plants a floor: dark foliage, one pot
    inside.box(0.075, 0.075, 0.075, cxCut + 0.17, y, czCut + 0.15, '#8a8072');
    inside.box(0.100, 0.115, 0.100, cxCut + 0.17, y + 0.075, czCut + 0.15, '#383c33');
    inside.box(0.075, 0.075, 0.075, cx + w / 2 - 0.22, y, cz + d / 2 - 0.66, '#8a8072');
    inside.box(0.100, 0.115, 0.100, cx + w / 2 - 0.22, y + 0.075, cz + d / 2 - 0.66, '#4c544c');

    // ---- the stair: a switchback in the open corner, two runs a floor with a
    // landing at the half storey. It is the strongest rhythm on the building
    // and it is the one thing that still reads at 8 px, so it is cut colour.
    var stXa = cx + w / 2 - 0.24, stXb = cx + w / 2 - 0.52;
    var stZ0 = cz + d / 2 - 0.18, stRun = 0.112, stN = 5, stW2 = 0.28;
    for (var sk = 0; sk < stN; sk++) {
      var t3 = (sk + 0.5) / stN;
      inside.box(stW2, 0.030, stRun * 1.06, stXa, y + t3 * STOREY * 0.5, stZ0 - (sk + 0.5) * stRun, '#efece3');
      inside.box(stW2, 0.030, stRun * 1.06, stXb, y + STOREY * 0.5 + t3 * STOREY * 0.5,
        stZ0 - (stN - 0.5 - sk) * stRun, PAL.cut);
    }
    inside.slab(stW2 * 2.05, 0.030, 0.19, (stXa + stXb) / 2, y + STOREY * 0.5,
      stZ0 - stN * stRun - 0.095, PAL.cut);
    detail.slab(0.016, 0.050, stN * stRun, stXa + stW2 / 2 + 0.012, y + STOREY * 0.26,
      stZ0 - stN * stRun / 2, PAL.woodDk);
    detail.slab(0.016, 0.050, stN * stRun, stXb + stW2 / 2 + 0.012, y + STOREY * 0.76,
      stZ0 - stN * stRun / 2, PAL.woodDk);
  }

  // ---- the curtain wall: a mullion every 1.5 m, a spandrel at every slab
  var bays = Math.max(5, Math.round(w / (1.5 * M)));
  for (var b = 0; b <= bays; b++) {
    var bx = cx - w / 2 + (b / bays) * w;
    if (bx < cx + w / 2 - CUT_BAY) mull.pz.box(0.024, H - podH, 0.024, bx, podH, cz + d / 2, PAL.mullion);
    mull.nz.box(0.024, H - podH, 0.024, bx, podH, cz - d / 2, PAL.mullion);
  }
  var baysD = Math.max(5, Math.round(d / (1.5 * M)));
  for (var b2 = 0; b2 <= baysD; b2++) {
    var bz = cz - d / 2 + (b2 / baysD) * d;
    if (bz < cz + d / 2 - CUT_BAY) mull.px.box(0.024, H - podH, 0.024, cx + w / 2, podH, bz, PAL.mullion);
    mull.nx.box(0.024, H - podH, 0.024, cx - w / 2, podH, bz, PAL.mullion);
  }
  mull.pz.box(0.045, H - podH, 0.045, cx + w / 2 - CUT_BAY, podH, cz + d / 2, PAL.mullion);
  mull.px.box(0.045, H - podH, 0.045, cx + w / 2, podH, cz + d / 2 - CUT_BAY, PAL.mullion);
  for (var f2 = 0; f2 <= floors; f2++) {
    var sy = podH + f2 * STOREY;
    mull.pz.slab(w - CUT_BAY, SLAB * 0.85, 0.035, cx - CUT_BAY / 2, sy - SLAB / 2, cz + d / 2, PAL.spandrel);
    mull.nz.slab(w, SLAB * 0.85, 0.035, cx, sy - SLAB / 2, cz - d / 2, PAL.spandrel);
    mull.px.slab(0.035, SLAB * 0.85, d - CUT_BAY, cx + w / 2, sy - SLAB / 2, cz - CUT_BAY / 2, PAL.spandrel);
    mull.nx.slab(0.035, SLAB * 0.85, d, cx - w / 2, sy - SLAB / 2, cz, PAL.spandrel);
  }

  // ---- roof: plant room, lift overrun, railing, antenna
  var roofY = podH + floors * STOREY;
  detail.slab(w * 1.03, SLAB, d * 1.03 - CUT_BAY, cx, roofY - SLAB / 2, cz - CUT_BAY / 2, PAL.concreteDark);
  detail.slab(w * 1.03 - CUT_BAY, SLAB, CUT_BAY, cx - CUT_BAY / 2, roofY - SLAB / 2,
    cz + d * 1.03 / 2 - CUT_BAY / 2, PAL.concreteDark);
  // plant equipment is never the brightest thing on a roof: weathered grey,
  // and each box sits in its own shadow so it does not float on the slab
  detail.slab(w * 0.44, 0.02, d * 0.32, cx - w * 0.20, roofY + 0.004, cz - d * 0.24, '#4a443a');
  detail.box(w * 0.40, 0.50, d * 0.28, cx - w * 0.20, roofY, cz - d * 0.24, '#8b8578');
  detail.slab(w * 0.21, 0.02, d * 0.19, cx + w * 0.26, roofY + 0.004, cz + d * 0.22, '#4a443a');
  detail.box(w * 0.18, 0.72, d * 0.16, cx + w * 0.26, roofY, cz + d * 0.22, '#7d776b');
  detail.slab(w * 0.20, 0.03, d * 0.18, cx + w * 0.26, roofY + 0.73, cz + d * 0.22, PAL.concreteDark);
  detail.box(w * 0.24, 0.10, d * 0.20, cx - w * 0.02, roofY + 0.50, cz + d * 0.02, PAL.steel);
  var railH = 0.15;
  [[-1, 0], [0, -1], [0, 1]].forEach(function (sd) {
    var rw2 = sd[1] === 1 ? w - CUT_BAY : w;
    detail.slab(sd[0] ? 0.018 : rw2, railH, sd[1] ? 0.018 : d,
      cx + sd[0] * w / 2 + (sd[1] === 1 ? -CUT_BAY / 2 : 0), roofY + railH / 2,
      cz + sd[1] * d / 2, PAL.rail);
  });
  detail.cyl(0.010, 2.2, cx + w * 0.16, roofY + 0.5, cz - d * 0.16, PAL.steel, 6);

  // ---- built, not extruded. Four moves, chosen because each one survives at
  // district distance where a 0.03 reveal is a third of a pixel: things that
  // change the silhouette, or put a light edge where the eye goes.
  // 1) corner piers: a stone quoin up each arris, so a corner is an edge with a
  //    face of its own rather than two identical faces meeting at a hairline
  var qS = 0.09, qP = 0.024;
  [[1, -1], [-1, 1], [-1, -1]].forEach(function (cq) {
    detail.box(qS, roofY + 0.02, qS,
      cx + cq[0] * (w / 2 - qS / 2 + qP), (roofY + 0.02) / 2, cz + cq[1] * (d / 2 - qS / 2 + qP),
      PAL.cornice);
  });
  // 2) cornice: a proud light band under the roof, which is the one line on a
  //    tower that catches the sky and makes the top edge read as a top edge
  detail.slab(w * 1.03, 0.075, d * 1.03 - CUT_BAY, cx, roofY - 0.145, cz - CUT_BAY / 2, ACCENTS.head);
  detail.slab(0.075, 0.075, d * 1.03 - CUT_BAY, cx - w * 0.515, roofY - 0.145, cz - CUT_BAY / 2, ACCENTS.head);
  detail.slab(w * 1.07, 0.05, d * 1.07 - CUT_BAY, cx, roofY - 0.045, cz - CUT_BAY / 2, PAL.cornice);
  detail.slab(w * 1.07 - CUT_BAY, 0.05, CUT_BAY, cx - CUT_BAY / 2, roofY - 0.045,
    cz + d * 1.07 / 2 - CUT_BAY / 2, PAL.cornice);
  // 3) parapet: a solid band round the roof instead of a hairline rail. At
  //    distance the rail disappeared and the roof read as a bare slab
  detail.box(w * 1.03, 0.13, 0.05, cx, roofY + 0.075, cz - d * 0.515, PAL.concrete);
  detail.box(0.05, 0.13, d * 1.03, cx - w * 0.515, roofY + 0.075, cz, PAL.concrete);
  detail.box(w * 1.03 - CUT_BAY, 0.13, 0.05, cx - CUT_BAY / 2, roofY + 0.075,
    cz + d * 0.515, PAL.concrete);
  detail.box(0.05, 0.13, d * 1.03 - CUT_BAY, cx + w * 0.515, roofY + 0.075,
    cz - CUT_BAY / 2, PAL.concrete);
  // the parapet across the cut faces is the section, so it is section colour
  rim.box(CUT_BAY, 0.13, 0.05, cutL, roofY + 0.075, cz + d * 0.515, PAL.cut);
  rim.box(0.05, 0.13, CUT_BAY, cx + w * 0.515, roofY + 0.075, cutM, PAL.cut);
  // 4) the entrance: a recessed door, a canopy over it and two steps down to
  //    the paving. This is the only place on the tower where a person's size is
  //    the measure, so it is what makes the base read as a building people use
  var ez = cz + pd / 2;
  detail.box(0.46, 0.34, 0.06, cx, 0.29, ez - 0.015, PAL.glassDark);          // the door, set back
  detail.box(0.05, 0.40, 0.07, cx - 0.25, 0.32, ez - 0.005, PAL.cornice);     // jambs
  detail.box(0.05, 0.40, 0.07, cx + 0.25, 0.32, ez - 0.005, PAL.cornice);
  detail.slab(0.74, 0.035, 0.30, cx, 0.52, ez + 0.14, PAL.cornice);           // canopy
  detail.box(0.035, 0.20, 0.035, cx - 0.33, 0.42, ez + 0.27, PAL.steel);      // its two stays
  detail.box(0.035, 0.20, 0.035, cx + 0.33, 0.42, ez + 0.27, PAL.steel);
  detail.slab(0.70, 0.05, 0.13, cx, 0.085, ez + 0.09, PAL.concrete);          // steps
  detail.slab(0.78, 0.05, 0.24, cx, 0.035, ez + 0.17, PAL.concrete);

  return {
    id: spec.id, cx: cx, cz: cz, w: w, d: d, top: roofY, floors: floors,
    cut: { bay: CUT_BAY, sx: 1, sz: 1 },
    parts: { skin: skin, inside: inside, detail: detail, light: lightPart, wall: wall, mull: mull, glow: glow, rim: rim }
  };
}

// ---------------------------------------------------------------- the water
function buildRiver(spec, MAT) {
  var root = new T.Group();
  var len = spec.length, wide = spec.width;
  var g = uvPlane(wide, len, wide / 3.4, len / 3.4);
  var water = new T.Mesh(g, MAT.water);
  water.position.set(spec.x, spec.y, spec.z);
  water.rotation.y = spec.rot;
  water.receiveShadow = true;
  root.add(water);

  // the river bed, so the water has something under it and reads as deep
  var bed = new T.Mesh(uvPlane(wide * 1.02, len * 1.02, 1, 1), new T.MeshLambertMaterial({ color: new T.Color('#3a4a44') }));
  bed.position.set(spec.x, spec.y - 0.35, spec.z);
  bed.rotation.y = spec.rot;
  root.add(bed);

  // banks: a stone edge and a grass verge on each side
  var banks = new Part();
  [-1, 1].forEach(function (side) {
    var ox = Math.cos(spec.rot) * side * (wide / 2 + 0.18);
    var oz = -Math.sin(spec.rot) * side * (wide / 2 + 0.18);
    banks.slab(0.30, 0.42, len, spec.x + ox, spec.y - 0.16, spec.z + oz, PAL.stone, spec.rot);

  });
  var bm = new T.Mesh(banks.build(), MAT.trim);
  bm.receiveShadow = true; bm.castShadow = true;
  root.add(bm);
  return root;
}

// ---------------------------------------------------------------- the bridge
// A concrete deck on two piers standing in the water, with a pier cap, a
// sidewalk and a railing on each side, lamps, and lane markings.
function buildBridge(spec, MAT) {
  var root = new T.Group();
  var p = new Part(), lit = new Part();
  p.vary = 0.05;
  var len = spec.length, wd = spec.width;
  var x0 = spec.x - len / 2, y = spec.y, z = spec.z;
  var deckT = 0.30;

  p.slab(len, deckT, wd, spec.x, y - deckT / 2, z, PAL.concrete);            // deck
  p.slab(len, 0.06, wd * 0.86, spec.x, y + 0.03, z, PAL.road);               // asphalt
  p.slab(len, 0.10, wd, spec.x, y - deckT - 0.05, z, PAL.concreteDark);      // soffit beam
  // sidewalk kerbs
  [-1, 1].forEach(function (side) {
    p.slab(len, 0.10, 0.28, spec.x, y + 0.05, z + side * (wd / 2 - 0.14), PAL.concrete);
    // railing: posts and two rails
    p.slab(len, 0.05, 0.03, spec.x, y + 0.62, z + side * (wd / 2 - 0.04), PAL.rail);
    p.slab(len, 0.04, 0.03, spec.x, y + 0.36, z + side * (wd / 2 - 0.04), PAL.rail);
    for (var k = 0; k <= 12; k++) {
      p.box(0.035, 0.62, 0.035, x0 + (k / 12) * len, y + 0.08, z + side * (wd / 2 - 0.04), PAL.rail);
    }
  });
  // centre line
  for (var m = 0; m < 9; m++) {
    p.slab(0.5, 0.012, 0.05, x0 + 0.4 + m * (len - 0.8) / 9, y + 0.065, z, PAL.marking);
  }
  // piers: a rectangular shaft and a cap, standing in the water
  spec.piers.forEach(function (px) {
    p.box(0.62, spec.waterY - 0.55 - (y - deckT - 0.10), 0.62, px, y - deckT - 0.10 - (spec.waterY - 0.55 - (y - deckT - 0.10)) + spec.waterY - 0.55, z, PAL.concrete);
    p.slab(1.05, 0.16, wd * 0.92, px, y - deckT - 0.14, z, PAL.concreteDark);  // cap
  });
  // lamps
  [-1, 1].forEach(function (side) {
    for (var l = 0; l < 3; l++) {
      var lx = x0 + len * (0.2 + l * 0.3);
      p.box(0.03, 0.9, 0.03, lx, y + 0.08, z + side * (wd / 2 - 0.06), PAL.steel);
      p.box(0.16, 0.03, 0.05, lx, y + 0.98, z + side * (wd / 2 - 0.12), PAL.steel);
      lit.slab(0.10, 0.012, 0.04, lx, y + 0.96, z + side * (wd / 2 - 0.13), '#ffe9c0');
    }
  });

  var m1 = new T.Mesh(p.build(), MAT.trim);
  m1.castShadow = true; m1.receiveShadow = true;
  root.add(m1);
  return root;
}


// ---------------------------------------------------------------- the town
// A tower alone in a field can never look like a city, so the ground is a town
// edge: a quay road along the river, two cross streets, blocks crowding the
// tower on both banks, and grass only where grass belongs - on the banks.

// ---------------------------------------------------------------- the plan
// The dashboard owns the plan and the props desk consumes it, so it does not
// move: city3d lays the town out on 3 x 4 plots of PLOT 3.9 units with ROAD
// 1.05 between them, and CITY_PLACE hands vehicles and houses that grid. This
// module works in its own units (1 unit = 3 m, so a storey is 1.00) and one
// city3d unit is 2.5 of them, hence U. The whole town is built in these units
// and the group is scaled by K at the end, so the module keeps its proportions
// and the world stays in city3d's units for everything outside it.
//
// HEIGHTS ARE THE ONE PLACE THE SPEC IS NOT TAKEN LITERALLY. city3d stores h in
// world pixels at 60 per tile, which puts every building at about 1.3 : 1
// height to width - a flat town. The company ranking and the ratios between
// companies are kept exactly, and one stated vertical factor of 1.8 is applied
// to all ten, which restores the skyline that was approved. Do not "correct"
// this to 1.0 without looking at the town first.
var K = 0.4;                       // world units per module unit
var HX = 1.8;                      // the vertical factor described above
var DEFAULT_BUILDINGS = [
  { id:'head', plot:[0,0], ox:0.22, oy:0.22, w:2.55, d:2.55, h:196, roof:'tank', body:'#cf8f45', tiers:[[0,0.66],[0.34,0.22],[0.62,0.12]], crown:true },
  { id:'research', plot:[2,2], ox:0.34, oy:0.34, w:2.30, d:2.30, h:96, roof:'ac', body:'#7fa79c', prop:'dome' },
  { id:'learning', plot:[1,1], ox:0.26, oy:0.26, w:2.45, d:2.45, h:152, roof:'garden', body:'#ab84b8', tiers:[[0,0.52],[0.30,0.26],[0.58,0.14],[0.82,0.08]] },
  { id:'production', plot:[0,2], ox:0.10, oy:0.10, w:3.15, d:3.05, h:64, roof:'vents', body:'#c4735a', prop:'chimney' },
  { id:'analysis', plot:[1,0], ox:0.40, oy:0.40, w:2.30, d:2.30, h:300, roof:'antenna', body:'#d9bd90', spire:true, tiers:[[0,0.82],[0.20,0.18]] },
  { id:'publishing', plot:[0,1], ox:0.34, oy:0.34, w:2.20, d:2.20, h:148, roof:'dish', body:'#7f97bb', prop:'stack', tiers:[[0,0.84],[0.22,0.16]] },
  { id:'testing', plot:[1,2], ox:0.32, oy:0.32, w:2.25, d:2.25, h:78, roof:'ac', body:'#8aa87e', tiers:[[0,0.62],[0.34,0.38]] },
  { id:'community', plot:[1,3], ox:0.30, oy:0.30, w:2.55, d:2.55, h:46, roof:'garden', body:'#c8829c', prop:'wings' },
  { id:'sales', plot:[2,1], ox:0.36, oy:0.36, w:2.20, d:2.20, h:118, roof:'tank', body:'#cfa847', tiers:[[0,0.80],[0.26,0.20]] },
  { id:'infra', plot:[2,0], ox:0.46, oy:0.46, w:2.15, d:2.15, h:214, roof:'dish', body:'#8f98ad', tiers:[[0,0.78],[0.26,0.22]], crown:true }
];

function headOf(specs, id) {
  for (var i = 0; i < specs.length; i++) if (specs[i].id === id) return specs[i];
  return null;
}

function cityPlan(opts) {
  var U = 1 / K;
  var PLOT = 3.9 * U, ROAD = 1.05 * U, PITCH = PLOT + ROAD;
  var COLS = 3, ROWS = 4;
  var TOWN_W = COLS * PLOT + (COLS - 1) * ROAD;
  var TOWN_D = ROWS * PLOT + (ROWS - 1) * ROAD;
  // the town starts at the origin on purpose: city3d's plots begin at 0, and
  // CITY_PLACE hands the props desk coordinates in that frame, so a vehicle
  // at tile (2,1) has to land on our plot (2,1) without a translation step
  var X0 = 0, Z0 = 0;
  var specs = opts.buildings
    || (typeof window !== 'undefined' && window.CITY_BUILDINGS)
    || DEFAULT_BUILDINGS;
  function spot(b) {
    var w = b.w * U, d = b.d * U;
    return {
      id: b.id,
      cx: X0 + b.plot[0] * PITCH + (b.ox || 0) * U + w / 2,
      cz: Z0 + b.plot[1] * PITCH + (b.oy || 0) * U + d / 2,
      w: w, d: d, h: (b.h / 60) * U * HX
    };
  }
  return { K: K, U: U, PLOT: PLOT, ROAD: ROAD, PITCH: PITCH, COLS: COLS, ROWS: ROWS,
           TOWN_W: TOWN_W, TOWN_D: TOWN_D, X0: X0, Z0: Z0, HX: HX,
           specs: specs, spot: spot };
}

function buildTown(MAT, towerSpec, PLAN) {
  var world = new T.Group();
  var U = PLAN.U, PLOT = PLAN.PLOT, ROAD = PLAN.ROAD, PITCH = PLAN.PITCH;
  var X0 = PLAN.X0, Z0 = PLAN.Z0, TOWN_W = PLAN.TOWN_W, TOWN_D = PLAN.TOWN_D;
  var ROADW = ROAD * 0.55;                       // carriageway inside the gap
  var WALK = (ROAD - ROADW) / 2;                 // footway each side of it
  var KERB = ROADW / 2;

  // ---- the river runs past the east edge of the town, a quay on each bank
  // the river is city3d's own band, in city3d's units: it refuses placements
  // between W+3.2 and W+9.9 (plus a margin), so the water sits at exactly that
  // column and a vehicle at a dry tile stays dry after the swap
  var RIVER_X0 = TOWN_W + 3.2 * U, RIVER_X1 = TOWN_W + 9.9 * U;
  var RIVER_W = RIVER_X1 - RIVER_X0;
  var RIVER_X = (RIVER_X0 + RIVER_X1) / 2;
  var RIVER_LEN = TOWN_D + 8;
  world.add(buildRiver({ x: RIVER_X, y: -0.05, z: TOWN_D / 2, width: RIVER_W, length: RIVER_LEN, rot: 0 }, MAT));

  // the streets, on the plots' own grid: one line at every plot boundary, and
  // two more rings past the ten so the district has blocks behind streets
  // instead of buildings standing on a lawn. The plots themselves do not move:
  // CITY_PLACE still addresses them at 0..2, 0..3.
  // r8: the map is the district, one object on a page. The two rings of context
  // blocks that used to sit outside the ten plots are gone with the outer city:
  // anything that cannot stand on the base slab comes out.
  var RING = 0;
  var SX = [], SZ = [], c, r;
  for (c = -RING; c <= PLAN.COLS + RING; c++) SX.push(X0 + c * PITCH - ROAD / 2);
  for (r = -RING; r <= PLAN.ROWS + RING; r++) SZ.push(Z0 + r * PITCH - ROAD / 2);
  var BRIDGE_Z = SZ[2 + RING];
  // nothing but the bridge goes in the water: every scatter below tests this
  function inRiver(x) { return x > RIVER_X0 - 0.8 && x < RIVER_X1 + 0.8; }
  function onLand(sx) { return sx < RIVER_X0 - 2.2; }

  // the deck sits just above the quay and the water, so it reads as a crossing
  // between two banks rather than a viaduct over a gorge: at 1.10 it floated a
  // storey over the water with no ramp at either end
  world.add(buildBridge({
    x: RIVER_X, y: 0.24, z: BRIDGE_Z, waterY: -0.05,
    length: RIVER_W + 7.0, width: 2.5,
    piers: [RIVER_X - RIVER_W * 0.28, RIVER_X + RIVER_W * 0.28]
  }, MAT));

  // ---- THE BASE SLAB. The city is one object on a page, not a landscape: a
  // board with a thin earth edge, a pale rim and one soft contact shadow under
  // it, and nothing beyond it. The 440-unit ground plane and its baked haze are
  // gone - that plane was the tan band across the top of the frame, and a
  // horizon is the opposite of a diorama.
  var SLAB_M = 4.0;
  var SX0 = X0 - SLAB_M, SX1 = RIVER_X1 + SLAB_M;
  var SZ0 = Z0 - SLAB_M, SZ1 = Z0 + TOWN_D + SLAB_M;
  var SW = SX1 - SX0, SD = SZ1 - SZ0;
  var SCX = (SX0 + SX1) / 2, SCZ = (SZ0 + SZ1) / 2;
  var TOPY = -0.09;
  var board = new T.Mesh(uvPlane(SW, SD, SW / 6.0, SD / 6.0), MAT.board);
  board.position.set(SCX, TOPY, SCZ);
  board.receiveShadow = true;
  world.add(board);
  // the edge: 0.9 m of soil, then a 0.15 m pale rim right under the surface, so
  // the board ends in a bright line instead of a dark slab of dirt
  var boardEdge = new Part();
  boardEdge.box(SW, 0.30, SD, SCX, TOPY - 0.30, SCZ, PAL.soil);
  boardEdge.box(SW + 0.03, 0.05, SD + 0.03, SCX, TOPY - 0.05, SCZ, PAL.cut);
  var boardMesh = new T.Mesh(boardEdge.build(), MAT.trim);
  boardMesh.receiveShadow = true;
  world.add(boardMesh);
  // the contact shadow: one soft blob under the board, offset a little to the
  // lower right. It is what makes the board sit on the page instead of float.
  var shadowTex = canvasTex(256, function (g, sz) {
    var rg = g.createRadialGradient(sz / 2, sz / 2, sz * 0.10, sz / 2, sz / 2, sz * 0.50);
    rg.addColorStop(0, 'rgba(56,60,51,0.85)');
    rg.addColorStop(0.55, 'rgba(56,60,51,0.45)');
    rg.addColorStop(1, 'rgba(56,60,51,0)');
    g.fillStyle = rg; g.fillRect(0, 0, sz, sz);
  });
  var shadowPlane = new T.Mesh(new T.PlaneGeometry(SW * 1.42, SD * 1.42),
    new T.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: 0.26, depthWrite: false }));
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(SCX + SW * 0.015, TOPY - 0.34, SCZ + SD * 0.015);
  shadowPlane.renderOrder = -1;
  world.add(shadowPlane);

  // ---- the district floor is paving, not lawn: the reference has tight lots
  // and every gap between buildings is paving, kerb, road or a planted bed
  // (computed from the plan, not from X_A/X_B: those are declared with the
  // street geometry further down, and reading them here gave NaN positions)
  // the paving runs to the board's own edge on every side. It used to stop a
  // pitch short of the south edge and two roads past the north one, and the
  // bare board showing past the last block is the pale wedge that crosses the
  // frame: the board is the page, not the ground, so nothing of it may be left
  // showing between the paving and the rim. East it stops at the quay and the
  // far bank gets its own strip.
  var PX0 = SX0, PX1 = RIVER_X0 - 1.2;
  var PZ0 = SZ0;
  var PZ1 = SZ1;
  var PAVE = { x0: PX0, x1: PX1, z0: PZ0, z1: PZ1 };

  // ---- paving: the open plot is the town square, and the HQ gets a forecourt
  var plaza = new T.Mesh(uvPlane(PLOT * 0.96, PLOT * 0.96, 4, 4), MAT.paving);
  plaza.position.set(X0 + 2 * PITCH + PLOT / 2, -0.045, Z0 + 3 * PITCH + PLOT / 2);
  plaza.receiveShadow = true;
  world.add(plaza);
  var fore = new T.Mesh(uvPlane(PLOT * 0.9, ROAD * 0.9, 3, 2), MAT.paving);
  fore.position.set(X0 + PITCH * 0.5, -0.045, Z0 - ROAD * 0.55);
  fore.receiveShadow = true;
  world.add(fore);

  // ---- streets: carriageway, footway, kerb, markings, crossings
  var roads = new Part();
  roads.vary = 0.05;
  var Z_A = Z0 - RING * PITCH - ROAD, Z_B = Z0 + TOWN_D + (RING - 1) * PITCH + ROAD;
  var X_A = X0 - RING * PITCH - ROAD, X_B = RIVER_X0 - 2.9;

  // the district floor: paving, laid as slabs before the streets so the
  // carriageways sit on top of it. The reference has no lawn between blocks.
  (function () {
    var floor = new Part();
    var nx = 6, nz = 8;
    var sw = (PAVE.x1 - PAVE.x0) / nx, sd = (PAVE.z1 - PAVE.z0) / nz;
    // four tones, dealt out so neighbouring blocks differ: one pale floor from
    // edge to edge puts the brightest thing in the frame under the eye
    var TONES = ['#c2b8a6', '#b6ac9a', '#ccc2ae', '#aba290'];
    for (var i = 0; i < nx; i++) {
      for (var j = 0; j < nz; j++) {
        var tone = TONES[(i * 3 + j * 5 + (i * j) % 3) % TONES.length];
        floor.slab(sw + 0.02, 0.05, sd + 0.02,
          PAVE.x0 + sw * (i + 0.5), -0.055, PAVE.z0 + sd * (j + 0.5), tone);
      }
    }
    // the far bank: the same paving between the water and the board's east
    // edge, so the bridge lands on paving and the board's east rim is not a
    // pale strip either
    var bankW = SX1 - (RIVER_X1 + 0.35);
    if (bankW > 0.4) {
      var bn = 2, bsw = bankW / bn, bsd = (SZ1 - SZ0) / nz;
      for (var bi = 0; bi < bn; bi++) {
        for (var bj = 0; bj < nz; bj++) {
          var btone = TONES[(bi * 3 + bj * 5 + (bi * bj) % 3) % TONES.length];
          floor.slab(bsw + 0.02, 0.05, bsd + 0.02,
            RIVER_X1 + 0.35 + bsw * (bi + 0.5), -0.055, SZ0 + bsd * (bj + 0.5), btone);
        }
      }
    }
    // its own mesh, on the vertex-coloured trim material: the occlusion bake
    // then darkens the floor where it meets a building, which is the contact
    // shadow that stops a paved lot reading as a sheet of card
    var floorMesh = new T.Mesh(floor.build(), MAT.trim);
    floorMesh.receiveShadow = true;
    world.add(floorMesh);
  })();

  function vStreet(sx) {
    var len = Z_B - Z_A, midz = (Z_A + Z_B) / 2;
    roads.slab(ROADW, 0.06, len, sx, -0.03, midz, '#3f4042');
    roads.slab(WALK, 0.12, len, sx - KERB - WALK / 2, -0.03, midz, '#bdb6a7');
    roads.slab(WALK, 0.12, len, sx + KERB + WALK / 2, -0.03, midz, '#bdb6a7');
    roads.slab(0.07, 0.145, len, sx - KERB, -0.03, midz, '#e2dccd');
    roads.slab(0.07, 0.145, len, sx + KERB, -0.03, midz, '#e2dccd');
    for (var mq = 0; mq * 1.9 < len; mq++) roads.slab(0.045, 0.012, 0.72, sx, 0.01, Z_A + 0.6 + mq * 1.9, PAL.marking);
  }
  function hStreet(sz, xa, xb) {
    var wid = xb - xa, midx = (xa + xb) / 2;
    roads.slab(wid, 0.06, ROADW, midx, -0.03, sz, '#3f4042');
    roads.slab(wid, 0.12, WALK, midx, -0.03, sz - KERB - WALK / 2, '#c6c0b2');
    roads.slab(wid, 0.12, WALK, midx, -0.03, sz + KERB + WALK / 2, '#c6c0b2');
    roads.slab(wid, 0.145, 0.07, midx, -0.03, sz - KERB, '#e2dccd');
    roads.slab(wid, 0.145, 0.07, midx, -0.03, sz + KERB, '#e2dccd');
    for (var mx2 = 0; mx2 * 1.9 < wid; mx2++) roads.slab(0.72, 0.012, 0.045, xa + 0.6 + mx2 * 1.9, 0.01, sz, PAL.marking);
  }
  var SX_LAND = SX.filter(onLand);
  SX_LAND.forEach(vStreet);
  SZ.forEach(function (sz) { hStreet(sz, X_A, X_B); });
  // the middle street carries on east, over the bridge and up the far bank
  hStreet(BRIDGE_Z, X_B, RIVER_X0 - 1.6);
  hStreet(BRIDGE_Z, RIVER_X1 + 1.6, RIVER_X1 + 11);

  // crossings where a street meets a street
  SX_LAND.forEach(function (sx) {
    SZ.forEach(function (sz) {
      for (var cb = 0; cb < 5; cb++) {
        roads.slab(ROADW * 0.92, 0.012, 0.12, sx, 0.012, sz + (cb - 2) * 0.24, '#efeade');
        roads.slab(0.12, 0.012, ROADW * 0.92, sx + (cb - 2) * 0.24, 0.012, sz, '#efeade');
      }
    });
  });
  var roadMesh = new T.Mesh(roads.build(), MAT.trim);
  roadMesh.receiveShadow = true;
  world.add(roadMesh);

  // ---- the ten companies, one per plot
  var bodies = new Part(), lits = new Part(), roofs = new Part();
  // the other two towers: a cut corner each, with floors, rim, warm band and a
  // desk run, and no stair, no meeting room and no lobby (they are not the hero)
  var cutIn = new Part(), rimT = new Part();
  bodies.vary = 0.045;
  var BUILDINGS = [];
  var rnd = 11;
  function rnd01() { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; }

  function roofKit(kind, bx, y, bz, w, d, c) {
    var i;
    if (kind === 'tank') {
      roofs.box(w * 0.26, 0.26, d * 0.24, bx - w * 0.16, y, bz - d * 0.14, '#9a938a');
      roofs.cyl(w * 0.10, 0.34, bx + w * 0.20, y, bz + d * 0.12, '#8d8578', 12);
      for (i = 0; i < 4; i++) {
        roofs.box(0.035, 0.12, 0.035, bx + w * 0.20 + (i < 2 ? 0.06 : -0.06), y + 0.34, bz + d * 0.12 + (i % 2 ? 0.06 : -0.06), '#6f6a60');
      }
    } else if (kind === 'ac') {
      for (i = 0; i < 4; i++) {
        roofs.box(w * 0.14, 0.10, d * 0.12, bx + (i % 2 ? 1 : -1) * w * 0.18,
          y, bz + (i < 2 ? 1 : -1) * d * 0.16, '#a8a49c');
      }
    } else if (kind === 'garden') {
      // a planted roof is beds with edges, low planting and a path: one green
      // rectangle reads as a lawn dropped on the deck at every scale
      roofs.slab(w * 0.9, 0.04, d * 0.9, bx, y + 0.02, bz, '#8d8578');
      var bedW2 = w * 0.30, bedD2 = d * 0.30;
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) {
        var cx2 = bx + q[0] * w * 0.23, cz2 = bz + q[1] * d * 0.23;
        roofs.slab(bedW2, 0.10, bedD2, cx2, y + 0.06, cz2, '#5f7040');
        roofs.slab(bedW2 + 0.06, 0.05, 0.05, cx2, y + 0.11, cz2 - bedD2 / 2, '#c9c2b4');
        roofs.slab(bedW2 + 0.06, 0.05, 0.05, cx2, y + 0.11, cz2 + bedD2 / 2, '#c9c2b4');
        roofs.slab(0.05, 0.05, bedD2, cx2 - bedW2 / 2, y + 0.11, cz2, '#c9c2b4');
        roofs.slab(0.05, 0.05, bedD2, cx2 + bedW2 / 2, y + 0.11, cz2, '#c9c2b4');
        for (var hj = 0; hj < 3; hj++) {
          roofs.add(prims().ico, cx2 + (rnd01() - 0.5) * bedW2 * 0.7, y + 0.15 + rnd01() * 0.05,
            cz2 + (rnd01() - 0.5) * bedD2 * 0.7, 0.22, 0.20, 0.22, hj % 2 ? '#4f6b33' : '#5c7740');
        }
      });
    } else if (kind === 'vents') {
      for (i = 0; i < 5; i++) {
        roofs.box(w * (0.10 + rnd01() * 0.05), 0.07 + rnd01() * 0.05, d * 0.10,
          bx + (rnd01() - 0.5) * w * 0.6, y, bz + (rnd01() - 0.5) * d * 0.6, '#9d9890');
      }
    } else if (kind === 'antenna') {
      roofs.box(0.05, 1.15, 0.05, bx + w * 0.12, y, bz - d * 0.10, '#8b8f93');
      roofs.box(0.30, 0.03, 0.03, bx + w * 0.12, y + 0.80, bz - d * 0.10, '#8b8f93');
      roofs.box(0.03, 0.03, 0.26, bx + w * 0.12, y + 0.62, bz - d * 0.10, '#8b8f93');
      roofs.cyl(0.10, 0.05, bx - w * 0.16, y + 0.12, bz + d * 0.14, '#b7b2a8', 12);
    } else if (kind === 'dish') {
      roofs.add(prims().cyl24, bx + w * 0.14, y + 0.22, bz + d * 0.10, 0.44, 0.07, 0.44, '#c3bdb0', 0, -0.5, 0);
      roofs.box(0.05, 0.22, 0.05, bx + w * 0.14, y, bz + d * 0.10, '#8b8f93');
    }
  }

  function companyBuilding(b) {
    var sp = PLAN.spot(b);
    var bx = sp.cx, bz = sp.cz, w = sp.w, d = sp.d, h = sp.h;
    var body = b.body || '#cfc7b8';
    var dd = Math.sqrt((bx - towerSpec.x) * (bx - towerSpec.x) + (bz - towerSpec.z) * (bz - towerSpec.z));
    // the mass is stone, and the company colour is an accent only
    var accent = ACCENTS[b.id] || '#a89a86';
    var bodyC = haze('#cfc7b8', dd, 45, 230);
    var trimC = haze('#e6e3da', dd, 45, 230);
    var roofC = haze('#a2967f', dd, 45, 230);
    var floors = Math.max(2, Math.round(h / STOREY));
    // the two towers of the ten that get a cut corner, per the doc's mix
    var isCut = (b.id === 'analysis' || b.id === 'infra' || b.id === 'sales');
    // the three nearest towers carry a WIDER opening on their street face: the
    // 6.5 m corner bay reads as a stripe at district distance, and a room that
    // reads as a room is the whole point of the reference set. Same depth, more
    // width, so it costs a few desks and no new structure.
    var WIDE = (b.id === 'analysis' || b.id === 'infra' || b.id === 'sales');
    var CBAY = Math.min(Math.max(0.22 * Math.min(w, d), 6.5 * M), 0.46 * Math.min(w, d));
    // the open corner is at +x/-z: that is the corner the live default camera
    // (az -0.78) looks at. zs is the sign of the open face in z.
    var zs = -1;
    function zAt(k) { return bz + zs * (d / 2 - k); }
    var WN = WIDE ? Math.min(w * 0.56, w - CBAY) : CBAY;   // width of the street-face opening
    var tiers = (b.tiers && b.tiers.length) ? b.tiers : [[0, 1]];
    var y = 0;
    // a darker plinth, so the building meets the pavement instead of floating
    bodies.box(w * 1.02, 0.34, d * 1.02, bx, 0, bz, haze('#6f6a60', dd, 45, 230));
    for (var t = 0; t < tiers.length; t++) {
      var th = h * tiers[t][1];
      var tw = w * (1 - 0.085 * t), td = d * (1 - 0.085 * t);
      if (isCut) {
        // the mass is an L: the +x/-z corner is left open full height
        bodies.box(tw, th, td - CBAY, bx, y, bz + zs * CBAY / 2, bodyC);
        bodies.box(tw - WN, th, CBAY, bx - WN / 2, y, bz + zs * (td / 2 - CBAY / 2), bodyC);
      } else {
        bodies.box(tw, th, td, bx, y, bz, bodyC);
      }
      // the tier plate is INSET flush with the body, not proud of it: at 1.045
      // it stood 0.30 m out of every facade, and at 390 that edge is ~3 px of
      // anti-aliased trim, so each building read as a ladder of bright rungs
      // across the ground. 0.995 keeps it a hair inside the wall plane so the
      // two faces never land coplanar and z-fight.
      bodies.slab(tw * 0.995, 0.055, td * 0.995, bx, y + th, bz, trimC);
      // window bands, one per storey, with a lit one here and there
      var nf = Math.max(1, Math.round(th / STOREY));
      var cols = Math.max(2, Math.round(tw / 0.78));
      for (var f = 0; f < nf; f++) {
        var wy = y + f * (th / nf) + (th / nf) * 0.26;
        var wh = (th / nf) * 0.44;
        bodies.slab(tw * 0.9, wh, 0.03, bx, wy + wh / 2, bz + td / 2 + 0.008, '#82929a');
        bodies.slab(isCut ? tw * 0.9 - WN : tw * 0.9, wh, 0.03,
          isCut ? bx - WN / 2 : bx, wy + wh / 2, bz - td / 2 - 0.008, '#82929a');
        bodies.slab(0.03, wh, td * 0.86, bx + tw / 2 + 0.008, wy + wh / 2, bz, '#82929a');
        bodies.slab(0.03, wh, td * 0.86, bx - tw / 2 - 0.008, wy + wh / 2, bz, '#82929a');
        if (f === 0) {
          // pilasters: four fins a face, so a wall has edges and shadow instead
          // of reading as a stack of horizontal stripes at distance
          var pf2 = [0.18, 0.39, 0.61, 0.82];
          for (var pi3 = 0; pi3 < pf2.length; pi3++) {
            var off2 = (pf2[pi3] - 0.5) * tw;
            bodies.box(0.07, th, 0.07, bx + off2, y, bz + td / 2 + 0.02, trimC);
            bodies.box(0.07, th, 0.07, bx + off2, y, bz - td / 2 - 0.02, trimC);
            bodies.box(0.07, th, 0.07, bx + tw / 2 + 0.02, y, bz + (pf2[pi3] - 0.5) * td, trimC);
            bodies.box(0.07, th, 0.07, bx - tw / 2 - 0.02, y, bz + (pf2[pi3] - 0.5) * td, trimC);
          }
        }
        if (rnd01() < 0.16) lits.slab(tw * 0.84, wh * 0.82, 0.02, bx, wy + wh / 2, bz + td / 2 + 0.02, '#e6e3da');
        if (rnd01() < 0.12) lits.slab(0.02, wh * 0.82, td * 0.8, bx - tw / 2 - 0.02, wy + wh / 2, bz, '#e6e3da');
        if (rnd01() < 0.12) lits.slab(tw * 0.84, wh * 0.82, 0.02, bx, wy + wh / 2, bz - td / 2 - 0.02, '#e6e3da');
      }
      y += th;
    }
    // parapet
    [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (sd) {
      var tw2 = w * (1 - 0.085 * (tiers.length - 1)), td2 = d * (1 - 0.085 * (tiers.length - 1));
      roofs.slab(sd[0] ? 0.05 : tw2, 0.14, sd[1] ? 0.05 : td2,
        bx + sd[0] * tw2 / 2, y + 0.07, bz + sd[1] * td2 / 2, roofC);
    });
    if (isCut) {
      // floors you can read, one plate at a time, across the whole opening
      var nfc = Math.max(1, Math.round(h / STOREY));
      var cHalf = CBAY / 2;
      var obx = bx + w / 2 - WN / 2;         // centre of the opening
      var wallX = bx + w / 2 - WN;           // the return wall
      for (var fc = 1; fc <= nfc; fc++) {
        var fy = fc * STOREY;
        // the plate and its finish, across the full opening
        cutIn.slab(WN, SLAB, CBAY, obx, fy - SLAB / 2, zAt(cHalf), '#c6c0b3');
        cutIn.slab(WN, 0.016, CBAY, obx, fy + 0.008, zAt(cHalf), '#8c7f6d');
        // the back wall and the return wall
        cutIn.box(WN, STOREY, 0.05, obx, fy, zAt(CBAY), PAL.iwall);
        cutIn.box(0.05, STOREY, CBAY, wallX, fy, zAt(cHalf), PAL.iwall);
        // the unlit section rim: slab edge, soffit line, the two arrises
        rimT.slab(WN + 0.05, 0.034, 0.05, obx, fy + SLAB * 0.30, zAt(0), PAL.cut);
        rimT.slab(WN + 0.05, 0.024, 0.024, obx, fy + STOREY - 0.03, zAt(0), PAL.cut);
        rimT.box(0.05, STOREY, 0.05, wallX, fy, zAt(0.025), PAL.cut);
        rimT.box(0.05, STOREY, 0.05, bx + w / 2 - 0.025, fy, zAt(CBAY), PAL.cut);
        // the warm band across the whole opening
        lits.slab(WN * 0.97, 0.008, CBAY * 0.96, obx, fy + 0.030, zAt(cHalf), '#ffcf9c');
        // a desk run across the opening: top, monitor, chair
        var nd = WIDE ? 5 : 3;
        for (var dk2 = 0; dk2 < nd; dk2++) {
          var dx4 = obx - (nd - 1) * 0.26 / 2 + dk2 * 0.26;
          var dz4 = zAt(CBAY - 0.34);
          cutIn.box(0.22, 0.030, 0.42, dx4, fy + 0.246, dz4, '#a08a6c');
          cutIn.box(0.020, 0.095, 0.155, dx4, fy + 0.283, dz4 - zs * 0.05, '#15181b');
          cutIn.box(0.135, 0.018, 0.135, dx4, fy + 0.145, dz4 - zs * 0.24, '#2b2f33');
        }
      }
      // the roof edge across the open corner is section too
      rimT.slab(WN + 0.05, 0.13, 0.05, obx, y + 0.02, zAt(0), PAL.cut);
      rimT.slab(0.05, 0.13, CBAY + 0.05, bx + w / 2, y + 0.02, zAt(cHalf), PAL.cut);
    }

    var topW = w * (1 - 0.085 * (tiers.length - 1));
    var topD = d * (1 - 0.085 * (tiers.length - 1));
    // the accent, twice and only twice: a fascia band under the parapet and a
    // lobby wall at the base. Everything between them is glass and stone.
    bodies.slab(topW * 1.006, 0.075, topD * 1.006, bx, y - 0.085, bz, accent);
    bodies.slab(w * 1.004, 0.115, d * 1.004, bx, 0.185, bz, accent);
    roofKit(b.roof, bx, y, bz, topW, topD, roofC);
    if (b.prop === 'dome') {
      roofs.add(prims().ico, bx, y + 0.10, bz, topW * 0.46, topW * 0.34, topW * 0.46, haze('#cfd6cd', dd, 45, 230));
    } else if (b.prop === 'chimney') {
      roofs.cyl(0.16, 0.95, bx + topW * 0.26, y, bz - topD * 0.22, '#b3aa9d', 12);
    } else if (b.prop === 'stack') {
      roofs.cyl(0.11, 0.62, bx - topW * 0.24, y, bz + topD * 0.20, '#a8a29a', 12);
      roofs.cyl(0.11, 0.78, bx - topW * 0.06, y, bz + topD * 0.26, '#a8a29a', 12);
    } else if (b.prop === 'wings') {
      roofs.box(topW * 0.34, 0.20, topD * 1.06, bx - topW * 0.62, 0, bz, bodyC);
      roofs.box(topW * 0.34, 0.20, topD * 1.06, bx + topW * 0.62, 0, bz, bodyC);
    }
    if (b.crown) {
      for (var ci2 = 0; ci2 < 8; ci2++) {
        var ang = (ci2 / 8) * Math.PI * 2;
        roofs.box(0.06, 0.34, 0.06, bx + Math.cos(ang) * topW * 0.44, y + 0.10, bz + Math.sin(ang) * topD * 0.44, '#c9c2b4');
      }
      roofs.slab(topW * 0.98, 0.05, topD * 0.98, bx, y + 0.46, bz, '#c9c2b4');
    }
    if (b.spire) {
      roofs.cyl(0.05, 1.5, bx, y + 0.1, bz, '#9aa0a6', 6);
      roofs.cyl(0.02, 0.5, bx, y + 1.6, bz, '#9aa0a6', 6);
    }
    BUILDINGS.push({ id: b.id, cx: bx, cz: bz, w: topW, d: topD, h: y, floors: floors, spec: b });
  }
  // every company gets a building, except the HQ: that plot is the hero tower
  // below, with the cutaway interior, and a second box on the same plot would
  // put two HQs in the town
  PLAN.specs.forEach(function (b) { if (b.id !== towerSpec.id) companyBuilding(b); });
  BUILDINGS.push({ id: towerSpec.id,
                   cx: towerSpec.x + towerSpec.w / 2, cz: towerSpec.z + towerSpec.d / 2,
                   w: towerSpec.w, d: towerSpec.d, h: towerSpec.top,
                   floors: towerSpec.floors, spec: headOf(PLAN.specs, towerSpec.id) });

  if (NIGHT_ENABLED) {
  // ---- night props: lamps along every street, beacons on anything tall
  var lampPos = [];
  SX_LAND.forEach(function (sx) {
    for (var l1 = Z_A; l1 <= Z_B; l1 += 3.4) lampPos.push([sx - KERB - WALK * 0.5, l1]);
  });
  SZ.forEach(function (sz) {
    for (var l2 = X_A; l2 <= X_B; l2 += 3.4) lampPos.push([l2, sz + KERB + WALK * 0.5]);
  });

  var lampPosts = new Part();
  lampPos.forEach(function (q) { lampPosts.box(0.045, 0.92, 0.045, q[0], 0, q[1], '#3a3934'); });
  var lampPostMesh = new T.Mesh(lampPosts.build(), MAT.trim);
  lampPostMesh.castShadow = true;
  world.add(lampPostMesh);

  var glowTex = canvasTex(64, function (g, sz) {
    var rg = g.createRadialGradient(sz / 2, sz / 2, 0, sz / 2, sz / 2, sz / 2);
    rg.addColorStop(0, 'rgba(255,236,205,1)');
    rg.addColorStop(0.35, 'rgba(255,206,140,0.55)');
    rg.addColorStop(1, 'rgba(255,180,90,0)');
    g.fillStyle = rg; g.fillRect(0, 0, sz, sz);
  });

  function pointCloud(list, size, color) {
    var g = new T.BufferGeometry();
    var arr = new Float32Array(list.length * 3);
    for (var i = 0; i < list.length; i++) { arr[i * 3] = list[i][0]; arr[i * 3 + 1] = list[i][1]; arr[i * 3 + 2] = list[i][2]; }
    g.setAttribute('position', new T.BufferAttribute(arr, 3));
    var m = new T.PointsMaterial({
      map: glowTex, size: size, sizeAttenuation: true, transparent: true,
      opacity: 0, depthWrite: false, blending: T.AdditiveBlending,
      color: new T.Color(color)
    });
    var pts = new T.Points(g, m);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    return pts;
  }

  var lampPts = pointCloud(lampPos.map(function (q) { return [q[0], 1.02, q[1]]; }), 2.2, '#ffd8a2');
  world.add(lampPts);
  var poolPts = pointCloud(lampPos.map(function (q) { return [q[0], 0.06, q[1]]; }), 5.0, '#c88a45');
  poolPts.material.opacity = 0;
  world.add(poolPts);

  var beaconHeads = [];
  BUILDINGS.forEach(function (b) {
    if (b.floors >= 6) beaconHeads.push([b.cx, b.h + 0.40, b.cz]);
  });
  beaconHeads.push([towerSpec.x, towerSpec.top + 0.9, towerSpec.z]);
  var beaconPts = pointCloud(beaconHeads, 1.1, '#ff5a3c');
  world.add(beaconPts);

  // lit windows: small emissive quads on the street faces, in one merged buffer
  var winParts = new Part();
  BUILDINGS.forEach(function (b, bi) {
    var cols = Math.max(2, Math.floor(b.w / 0.62));
    var rows = Math.max(1, Math.floor(b.floors));
    [[0, 1], [0, -1], [1, 0], [-1, 0]].forEach(function (nrm, fi) {
      if (((bi + fi) % 4) === 3) return;
      for (var r3 = 0; r3 < rows; r3++) {
        for (var c3 = 0; c3 < cols; c3++) {
          if (rnd01() > 0.11) continue;
          var t3 = (c3 + 0.5) / cols - 0.5;
          var wy = 0.20 + r3 * STOREY + STOREY * 0.52;
          if (wy > b.h - 0.1) continue;
          var col3 = rnd01() < 0.3 ? '#e6e3da' : '#ffd08c';
          if (nrm[1] !== 0) {
            winParts.add(prims().plane, b.cx + t3 * b.w * 0.9, wy, b.cz + nrm[1] * (b.d / 2 + 0.012),
              0.30, 0.26, 1, col3, 0, nrm[1] > 0 ? 0 : Math.PI, 0);
          } else {
            winParts.add(prims().plane, b.cx + nrm[0] * (b.w / 2 + 0.012), wy, b.cz + t3 * b.d * 0.9,
              0.30, 0.26, 1, col3, 0, nrm[0] > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
          }
        }
      }
    });
  });
  var winMat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false });
  var winMesh = new T.Mesh(winParts.build(), winMat);
  winMesh.renderOrder = 5;
  world.add(winMesh);

  NIGHT = {
    lampPts: lampPts, beaconPts: beaconPts, winMesh: winMesh, poolPts: poolPts,
    poolMat: poolPts.material,
    lampMat: lampPts.material, beaconMat: beaconPts.material, winMat: winMat
  };
  }

  var bodyMesh = new T.Mesh(bodies.build(), MAT.facade);
  bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
  world.add(bodyMesh);
  var litMesh = new T.Mesh(lits.build(), MAT.lit);
  world.add(litMesh);
  var roofGeo2 = roofs.build();
  if (roofGeo2) {
    var roofMesh = new T.Mesh(roofGeo2, MAT.trim);
    roofMesh.castShadow = true; roofMesh.receiveShadow = true;
    world.add(roofMesh);
  }
  var cutInGeo = cutIn.build();
  if (cutInGeo) {
    var cutInMesh = new T.Mesh(cutInGeo, MAT.inside);
    cutInMesh.castShadow = true; cutInMesh.receiveShadow = true;
    world.add(cutInMesh);
  }
  var rimTGeo = rimT.build();
  if (rimTGeo) {
    var rimTMesh = new T.Mesh(rimTGeo, MAT.cut);
    world.add(rimTMesh);
  }

  // ---- the town edge: plain blocks outside the plot grid, so the ten
  // companies sit in a district rather than in a field. They are not
  // addressable and they never stand on a plot, so CITY_PLACE is untouched.
  var ctx = new Part(), ctxRoof = new Part();
  ctx.vary = 0.06;
  function contextBlock(bx, bz, bw, bd, fl) {
    var bh = fl * STOREY;
    var dd = Math.sqrt((bx - towerSpec.x) * (bx - towerSpec.x) + (bz - towerSpec.z) * (bz - towerSpec.z));
    var bodyC = haze('#c9c2b2', dd, 50, 250);
    var roofC = haze('#a2967f', dd, 50, 250);
    ctx.box(bw, bh, bd, bx, 0, bz, bodyC);
    ctx.slab(bw * 1.05, 0.06, bd * 1.05, bx, bh, bz, haze('#efe7d5', dd, 50, 250));
    ctxRoof.box(bw * 0.22, 0.22, bd * 0.20, bx - bw * 0.18, bh, bz - bd * 0.16, roofC);
    for (var f = 0; f < fl; f++) {
      var wy = f * STOREY + 0.30;
      var wh = STOREY * 0.42;
      ctx.slab(bw * 0.86, wh, 0.03, bx, wy + wh / 2, bz + bd / 2 + 0.008, '#5a636d');
      ctx.slab(bw * 0.86, wh, 0.03, bx, wy + wh / 2, bz - bd / 2 - 0.008, '#5a636d');
      ctx.slab(0.03, wh, bd * 0.82, bx + bw / 2 + 0.008, wy + wh / 2, bz, '#5a636d');
      ctx.slab(0.03, wh, bd * 0.82, bx - bw / 2 - 0.008, wy + wh / 2, bz, '#5a636d');
    }
  }
  for (c = -RING; c < PLAN.COLS + RING; c++) {
    for (r = -RING; r < PLAN.ROWS + RING; r++) {
      if (c >= 0 && c < PLAN.COLS && r >= 0 && r < PLAN.ROWS) continue;   // the plots
      var ccx = X0 + c * PITCH, ccz = Z0 + r * PITCH;
      if (ccx > RIVER_X0 - PLOT) continue;                                // keep off the water
      if (rnd01() < 0.12) continue;                                       // a gap, not a wall
      var nblk = rnd01() < 0.42 ? 2 : 1;
      for (var nb = 0; nb < nblk; nb++) {
        var bw2 = PLOT * (nblk === 2 ? 0.40 : 0.58 + rnd01() * 0.22);
        var bd2 = PLOT * (0.48 + rnd01() * 0.26);
        var bx2 = nblk === 2 ? ccx + (nb === 0 ? bw2 * 0.60 : PLOT - bw2 * 0.60) : ccx + PLOT * 0.5;
        var bz2 = ccz + PLOT * (0.46 + rnd01() * 0.16);
        contextBlock(bx2, bz2, bw2, bd2, 2 + Math.floor(rnd01() * 4));
      }
    }
  }
  // a planted bed at the edge of each plot: green where it is meant to be
  var beds = new Part();
  PLAN.specs.forEach(function (b) {
    var sp = PLAN.spot(b);
    var bx0 = X0 + b.plot[0] * PITCH, bz0 = Z0 + b.plot[1] * PITCH;
    var bedW = PLOT - 0.9;
    beds.slab(bedW, 0.10, 0.55, bx0 + PLOT / 2, 0.02, bz0 + 0.45, '#5f7040');
    beds.slab(bedW, 0.10, 0.55, bx0 + PLOT / 2, 0.02, bz0 + PLOT - 0.45, '#5f7040');
    beds.slab(0.55, 0.10, PLOT - 0.9, bx0 + 0.45, 0.02, bz0 + PLOT / 2, '#5f7040');
    beds.slab(0.55, 0.10, PLOT - 0.9, bx0 + PLOT - 0.45, 0.02, bz0 + PLOT / 2, '#5f7040');
  });
  var bedMesh = new T.Mesh(beds.build(), MAT.trim);
  bedMesh.receiveShadow = true;
  world.add(bedMesh);

  // an empty part builds to null: with no ring of context blocks there is
  // nothing to add, and a Mesh needs a geometry
  var ctxGeo = ctx.build();
  if (ctxGeo) {
    var ctxMesh = new T.Mesh(ctxGeo, MAT.facade);
    ctxMesh.castShadow = true; ctxMesh.receiveShadow = true;
    world.add(ctxMesh);
  }
  var ctxRoofGeo = ctxRoof.build();
  if (ctxRoofGeo) {
    var ctxRoofMesh = new T.Mesh(ctxRoofGeo, MAT.trim);
    ctxRoofMesh.castShadow = true;
    world.add(ctxRoofMesh);
  }

  // ---- trees: along the plot margins, in the square, and in the far belt
  var trees = new Part();
  trees.vary = 0.12;
  function tree(x, z, h, simple) {
    var r = h * 0.24;
    var kind = rnd01();
    var leafA = kind < 0.26 ? '#4a5c38' : (kind < 0.55 ? '#58703c' : (kind < 0.8 ? '#65803f' : '#51663a'));
    var leafB = kind < 0.26 ? '#55693f' : (kind < 0.55 ? '#647d46' : (kind < 0.8 ? '#728d50' : '#5f7443'));
    if (simple) {
      trees.add(prims().ico, x, -0.05 + h * 0.52, z, r * 4.2, r * 3.0, r * 4.2, leafA);
      return;
    }
    trees.cyl(0.028 * h, h * 0.40, x, -0.05, z, '#54432f', 6);
    if (kind < 0.22) {
      trees.add(prims().ico, x, -0.05 + h * 0.62, z, r * 2.0, r * 4.6, r * 2.0, leafA);
      trees.add(prims().ico, x, -0.05 + h * 1.02, z, r * 1.5, r * 2.6, r * 1.5, leafB);
      return;
    }
    trees.add(prims().ico, x, -0.05 + h * 0.60, z, r * 2.9, r * 3.1, r * 2.9, leafA);
    trees.add(prims().ico, x, -0.05 + h * 0.90, z, r * 2.0, r * 1.9, r * 2.0, leafB);
    trees.add(prims().ico, x + r * 0.72, -0.05 + h * 0.52, z - r * 0.40, r * 1.7, r * 1.5, r * 1.7, '#374926');
    trees.add(prims().ico, x - r * 0.70, -0.05 + h * 0.56, z + r * 0.46, r * 1.7, r * 1.4, r * 1.7, '#435729');
  }
  // r8: no trees inside the district. The plot-corner planting and the street
  // rows are off - he asked for a clean district on a presentation slab, and a
  // street lined with trees is the thing he pointed at twice. The quay palms
  // stay: they are on the water's edge, not in a block. The loop bodies are left
  // in place and their counts set to zero so the record shows what was cut.
  for (c = 0; c < 0; c++) {
    for (r = 0; r < PLAN.ROWS; r++) {
      if (c === 2 && r === 3) continue;                 // the square keeps its palms
      var px = X0 + c * PITCH, pz = Z0 + r * PITCH;
      [[0.55, 0.55], [PLOT - 0.55, 0.55], [0.55, PLOT - 0.55], [PLOT - 0.55, PLOT - 0.55]].forEach(function (q) {
        if (rnd01() < 0.35) return;
        tree(px + q[0], pz + q[1], 1.15 + rnd01() * 0.65);
      });
    }
  }
  // a row along every street, on the footway, so the streets read as streets
  SX_LAND.forEach(function (sx) {
    for (var t1 = Z_A + 1.5; t1 < Z_A; t1 += 2.6) {
      if (rnd01() < 0.18) continue;
      tree(sx - KERB - WALK * 0.5, t1, 1.05 + rnd01() * 0.55);
      tree(sx + KERB + WALK * 0.5, t1 + 1.3, 1.05 + rnd01() * 0.55);
    }
  });
  SZ.forEach(function (sz) {
    for (var t2 = X_A + 1.5; t2 < X_A; t2 += 2.6) {
      if (rnd01() < 0.22) continue;
      tree(t2, sz - KERB - WALK * 0.5, 1.05 + rnd01() * 0.55);
      tree(t2 + 1.3, sz + KERB + WALK * 0.5, 1.05 + rnd01() * 0.55);
    }
  });

  // the far bank: a green park along the water
  // r8: the two river-bank scatters are gone. A random sprinkle along 80 units
  // of bank is not a park, it is confetti across open ground, and it was one of
  // the two things he was pointing at. Street rows and plot corners stay: those
  // are where a city has trees. The counts are left in place and set to zero so
  // the record shows what was cut, not a line rewritten to look tidy.
  for (var t3 = 0; t3 < 0; t3++) {
    tree(RIVER_X1 + 2.4 + rnd01() * 9.0, -RIVER_LEN / 2 + rnd01() * RIVER_LEN, 1.2 + rnd01() * 0.9);
  }
  for (var t4 = 0; t4 < 0; t4++) {
    tree(RIVER_X0 - 2.4 - rnd01() * 1.8, -RIVER_LEN / 2 + rnd01() * RIVER_LEN, 1.2 + rnd01() * 0.8);
  }
  // the far belt: trees and low sprawl hazed almost into the sky
  var TCX = X0 + TOWN_W / 2, TCZ = Z0 + TOWN_D / 2;
  // The scattered trees that used to stand here are gone. A sprinkle of single
  // trees across open ground is what made the surround read as a model on a
  // table: trees belong along streets, in pits and in copses, and the outer
  // city now provides the distance. Nothing is planted on open ground.
  // (the old scattered far blocks are gone: they stood on open grass with no
  // street near them, which is what the district grid was added for)
  // ---- the outer city: beyond the district the town keeps going. Same
  // vocabulary - blocks on a street grid with roads between them - at a coarser
  // pitch and one box plus a roof each, so it costs triangles and no draw
  // calls. It runs out to 150 module units (60 world units), which is past the
  // fog's reach, so the plane never ends inside the frame.
  var outer = new Part();
  // r8: the outer ring is off. It stood on open ground past the district, and
  // nothing stands past the slab any more. The loop bounds are left in place and
  // set to zero so the record shows what was cut.
  var OUTER_ON = false;
  outer.vary = 0.06;
  var OPITCH = 13.5;
  // greyer and darker than the district: the outer city is the surround, and a
  // surround lighter than the subject pulls the eye off it
  var OUTER_C = ['#8f8880', '#9b948a', '#7f7a72', '#a49c8f', '#8a8478', '#96908a'];
  for (var oi = -11; OUTER_ON && oi <= 11; oi++) {
    for (var oj = -11; OUTER_ON && oj <= 11; oj++) {
      var ocx = oi * OPITCH + OPITCH * 0.5, ocz = oj * OPITCH + OPITCH * 0.5;
      var orad = Math.sqrt(ocx * ocx + ocz * ocz);
      if (orad < 36 || orad > 152) continue;
      // keep clear of the district itself and of the water
      if (ocx > -14 && ocx < TOWN_W + 14 && ocz > -14 && ocz < TOWN_D + 14) continue;
      if (ocx > RIVER_X0 - 9 && ocx < RIVER_X1 + 9) continue;
      if (rnd01() < 0.22) continue;                       // gaps: yards, parks, car parks
      var bw5 = OPITCH * (0.40 + rnd01() * 0.26);
      var bd5 = OPITCH * (0.40 + rnd01() * 0.26);
      // low-rise fabric, not a second skyline: taller than the district's
      // blocks and the surround turns into a wall of cardboard
      var bh5 = 1.2 + rnd01() * 3.0;
      if (rnd01() < 0.06) bh5 = 5.0 + rnd01() * 2.6;     // the odd taller slab
      var oc5 = OUTER_C[Math.floor(rnd01() * OUTER_C.length)];
      // haze is baked, as everywhere else: the far city loses contrast first
      var od = Math.sqrt(ocx * ocx + ocz * ocz);
      outer.box(bw5, bh5, bd5, ocx, 0, ocz, haze(oc5, od, 90, 260, '#b9b3a6'));
      outer.slab(bw5 * 1.05, 0.16, bd5 * 1.05, ocx, bh5, ocz, haze('#5b5750', od, 90, 260, '#a8a294'));
      // a service box on some roofs, so the skyline is not all flat tops
      if (rnd01() < 0.30) {
        outer.box(bw5 * 0.26, 0.9, bd5 * 0.24, ocx + bw5 * 0.16, bh5 + 0.16, ocz - bd5 * 0.14,
          haze('#7d776b', od, 90, 260, '#a8a294'));
      }
    }
  }
  var outerGeo = outer.build();
  if (outerGeo) {
    var outerMesh = new T.Mesh(outerGeo, MAT.trim);
    world.add(outerMesh);
  }

  // across the water: a low belt of blocks, so the city does not end at the
  // river and then become a field
  var bank = new Part();
  bank.vary = 0.06;
  // r8: the belt across the water is off as well - it stood past the slab edge
  for (var bb = 0; bb < 0; bb++) {
    var bz4 = -RIVER_LEN / 2 + 6 + bb * (RIVER_LEN / 17);
    var bd4 = 3.0 + rnd01() * 3.4;
    var bx4 = RIVER_X1 + 5.5 + rnd01() * 7.0;
    var bw4 = 3.4 + rnd01() * 4.6;
    var bh4 = (1 + Math.floor(rnd01() * 4)) * STOREY;
    var dd4 = Math.sqrt((bx4 - TCX) * (bx4 - TCX) + (bz4 - TCZ) * (bz4 - TCZ));
    bank.box(bw4, bh4, bd4, bx4, 0, bz4, haze('#8d8578', dd4, 60, 240, '#c9c0ae'));
    bank.slab(bw4 * 1.06, 0.07, bd4 * 1.06, bx4, bh4, bz4, haze('#6f6a60', dd4, 60, 240, '#c9c0ae'));
  }
  var bankGeo = bank.build();
  if (bankGeo) {
    var bankMesh = new T.Mesh(bankGeo, MAT.trim);
    bankMesh.castShadow = true; bankMesh.receiveShadow = true;
    world.add(bankMesh);
  }

  // ---- palms: along both quays and around the square
  var palms = new Part();
  function palm(x, z, h) {
    var lean = 0.18 * h;
    for (var pi2 = 0; pi2 < 5; pi2++) {
      var t0 = pi2 / 5, t1 = (pi2 + 1) / 5;
      var x0 = x + lean * t0 * t0, z0 = z + lean * 0.4 * t0 * t0;
      var x1 = x + lean * t1 * t1, z1 = z + lean * 0.4 * t1 * t1;
      palms.add(prims().cyl6, (x0 + x1) / 2, -0.05 + h * (t0 + t1) / 2, (z0 + z1) / 2,
        h * 0.075, (h / 5) * 1.06, h * 0.075, '#6d5b45', 0, 0, 0);
    }
    var topX = x + lean, topZ = z + lean * 0.4, topY = -0.05 + h;
    for (var pf = 0; pf < 10; pf++) {
      var pa = (pf / 10) * Math.PI * 2 + 0.3;
      var ca = Math.cos(pa), sa = Math.sin(pa);
      var leaf = pf % 2 ? '#4f6b33' : '#40592a';
      palms.add(prims().plane, topX + ca * h * 0.13, topY + h * 0.035, topZ + sa * h * 0.13,
        h * 0.30, h * 0.085, 1, leaf, -pa, -0.30, 0);
      palms.add(prims().plane, topX + ca * h * 0.34, topY - h * 0.045, topZ + sa * h * 0.34,
        h * 0.28, h * 0.075, 1, leaf, -pa, -0.85, 0);
    }
    palms.add(prims().ico, topX, topY - h * 0.02, topZ, h * 0.10, h * 0.10, h * 0.10, '#6b5a3f');
  }
  for (var pq = 0; pq < 14; pq++) {
    palm(RIVER_X0 - 1.5, -RIVER_LEN / 2 + 6 + pq * 3.6, 2.1 + rnd01() * 0.6);
    palm(RIVER_X1 + 1.5, -RIVER_LEN / 2 + 8 + pq * 3.6, 2.0 + rnd01() * 0.6);
  }
  // a row down the street nearest the water, so the coast reads from the
  // default camera and not only from the quay
  for (var pe = 0; pe < 0; pe++) {
    palm(X_B - 1.1, Z_A + 4 + pe * 3.4, 1.9 + rnd01() * 0.5);
  }
  var SQX = X0 + 2 * PITCH + PLOT / 2, SQZ = Z0 + 3 * PITCH + PLOT / 2;
  [].forEach(function (pp) {
    palm(SQX + pp[0], SQZ + pp[1], 2.2 + rnd01() * 0.5);
  });
  var palmMesh = new T.Mesh(palms.build(), MAT.trim);
  palmMesh.castShadow = true; palmMesh.receiveShadow = true;
  world.add(palmMesh);

  // ---- people at street level: a person is 0.58 of a unit, so they can be
  // checked against a car and against a floor
  var people = new Part();
  var SHIRTS = ['#e6dfd0', '#5d7d9a', '#8a6f5c', '#6f7f6a', '#c4a06a', '#8d5f5f'];
  function person(px, pz, ang) {
    var sc = 0.92 + rnd01() * 0.16;
    var shirt = SHIRTS[Math.floor(rnd01() * SHIRTS.length)];
    people.add(prims().box, px, -0.05 + PERSON * 0.28 * sc, pz,
      PERSON * 0.17, PERSON * 0.56, PERSON * 0.14, '#3d4148', ang, 0, 0);
    people.add(prims().box, px, -0.05 + PERSON * 0.70 * sc, pz,
      PERSON * 0.32, PERSON * 0.36, PERSON * 0.20, shirt, ang, 0, 0);
    people.add(prims().box, px, -0.05 + PERSON * 0.97 * sc, pz,
      PERSON * 0.16, PERSON * 0.16, PERSON * 0.16, PAL.skin, ang, 0, 0);
  }
  for (var pp2 = 0; pp2 < 16; pp2++) {
    person(RIVER_X0 - 1.1 - rnd01() * 0.7, -RIVER_LEN / 2 + 8 + pp2 * 3.0 + rnd01(), rnd01() * Math.PI);
    person(RIVER_X1 + 1.1 + rnd01() * 0.7, -RIVER_LEN / 2 + 9 + pp2 * 3.0 + rnd01(), rnd01() * Math.PI);
  }
  for (var pp3 = 0; pp3 < 14; pp3++) {
    person(SQX + (rnd01() - 0.5) * PLOT * 0.8, SQZ + (rnd01() - 0.5) * PLOT * 0.8, rnd01() * Math.PI);
  }
  for (var pp4 = 0; pp4 < 16; pp4++) {
    person(X_A + rnd01() * (X_B - X_A), BRIDGE_Z + (rnd01() - 0.5) * ROAD * 0.7, rnd01() * Math.PI);
  }
  // THE FIGURES ARE NOT DRAWN HERE. city-life.js owns the people layer and its
  // crew walks the same streets, so the module's baked figures came out: two
  // people layers on one page is the kind of wrong a viewer feels before they
  // can name it. The person() calls above stay, because they draw from the
  // seeded rnd01() sequence and every placement after this point (trees, cars,
  // street furniture) would move if the number of draws changed.
  // To bring the baked figures back: new T.Mesh(people.build(), MAT.trim) and
  // add it to world.

  // with the district cleared of trees this part can be empty, and an empty
  // part builds to null: a Mesh needs a geometry
  var treesGeo = trees.build();
  if (treesGeo) {
    var treeMesh = new T.Mesh(treesGeo, MAT.trim);
    treeMesh.castShadow = true; treeMesh.receiveShadow = true;
    world.add(treeMesh);
  }

  world.userData.buildings = BUILDINGS;
  return world;
}

// ---------------------------------------------------------------- the light
// Golden hour: a low warm sun, a cool sky bounce, long soft shadows, and a
// warm haze that puts the horizon back where it belongs.
function buildLightRig(opts) {
  var rig = new T.Group();
  var sun = new T.DirectionalLight(new T.Color('#ffc48c'), 3.4);
  sun.position.set(46, 20.0, 14);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  var sc = sun.shadow.camera;
  sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 220;
  sc.updateProjectionMatrix();
  sun.shadow.bias = -0.0012;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  rig.add(sun, sun.target);

  var hemi = new T.HemisphereLight(new T.Color('#9cc0e8'), new T.Color('#4a4636'), 0.58);
  rig.add(hemi);
  // the inside of a cut-open floor has no sky to see: without a little ambient
  // it renders as a black box and the whole cutaway is wasted
  var amb = new T.AmbientLight(new T.Color('#6a8cb4'), 0.34);
  rig.add(amb);

  // a dim fill from the opposite side, so the shadow side is not black
  var fill = new T.DirectionalLight(new T.Color('#7fa6d6'), 0.26);
  fill.position.set(12, 6, -10);
  rig.add(fill);
  rig.userData.refs = { sun: sun, hemi: hemi, amb: amb, fill: fill };
  return rig;
}

// ---------------------------------------------------------------- entry
export function initCityReal(opts) {
  opts = opts || {};
  reseed(opts.seed);
  var T2 = opts.THREE || (typeof globalThis !== 'undefined' && globalThis.THREE);
  if (!T2) throw new Error('city-real: THREE is required');
  boot(T2);
  scene = opts.scene; camera = opts.camera; renderer = opts.renderer;
  prims();

  var env = skyCube(opts.envSize || 128);
  var MAT = makeMaterials(env);
  var drawn = { triangles: 0, calls: 0 };
  var group = new T.Group();
  group.name = 'city-real';

  // ---- the plan first: the hero tower is the HQ plot, so it stands where the
  // dashboard's own HQ stands and the rest of the town is laid out around it
  var PLAN = cityPlan(opts);
  var headSpec = PLAN.specs.filter(function (b) { return b.id === 'head'; })[0] || PLAN.specs[0];
  var headSpot = PLAN.spot(headSpec);
  // buildTower takes x/z as the tower's corner, so the HQ is placed by its
  // centre on the head plot rather than hanging half a footprint over the plot
  // next door
  var towerSpec = opts.tower || {
    id: headSpec.id, x: headSpot.cx - headSpot.w / 2, z: headSpot.cz - headSpot.d / 2,
    w: headSpot.w, d: headSpot.d,
    floors: Math.max(4, Math.round(headSpot.h / STOREY))
  };
  var tower = buildTower(towerSpec, MAT);
  // hand the town the tower's real top and floor count, so its anchor and the
  // page's camera fit both measure the building that was actually built
  towerSpec.top = tower.top;
  towerSpec.floors = tower.floors || towerSpec.floors;

  NIGHT_ENABLED = opts.night === true;
  var world = buildTown(MAT, towerSpec, PLAN);
  group.add(world);
  var BUILT = (world.userData && world.userData.buildings) || [];
  // the town is built in module units and handed to the world in city3d's, so
  // CITY_PLACE, the props desk and the camera all agree on one scale
  group.scale.setScalar(PLAN.K);

  // Bake the occlusion into the vertex colours, once, at build time. The big
  // flat sheets are skipped: a ground plane has nothing above it to be
  // occluded by, and the floor term would darken the whole field.
  var SKIP = [MAT.grass, MAT.water, MAT.paving, MAT.asphalt, MAT.lit, MAT.glow];
  world.traverse(function (o) {
    if (!o.isMesh || SKIP.indexOf(o.material) >= 0) return;
    bakeAO(o.geometry);
  });

  // ---- assemble the tower meshes
  var tw = tower.parts;
  var skinGeo = tw.skin.build(), inGeo = tw.inside.build(), detGeo = tw.detail.build();
  var wallGeo = tw.wall.build(), lightGeo = tw.light.build();
  [skinGeo, detGeo, wallGeo].forEach(function (g) { if (g) bakeAO(g, 0.30, 0.55, 0.20); });
  // the interior gets a light occlusion pass only: 12 per cent is the doc's
  // number, and the heavy pass was crushing the section to a black cavity
  if (inGeo) bakeAO(inGeo, 0.30, 0.16, 0.12);
  var meshes = {};
  if (skinGeo) { meshes.skin = new T.Mesh(skinGeo, MAT.trim); meshes.skin.castShadow = true; }
  if (inGeo) { meshes.inside = new T.Mesh(inGeo, MAT.inside); meshes.inside.castShadow = true; meshes.inside.receiveShadow = true; }
  if (detGeo) { meshes.detail = new T.Mesh(detGeo, MAT.trim); meshes.detail.castShadow = true; meshes.detail.receiveShadow = true; }
  if (wallGeo) { meshes.wall = new T.Mesh(wallGeo, MAT.concrete); meshes.wall.castShadow = true; meshes.wall.receiveShadow = true; }
  if (lightGeo) { meshes.light = new T.Mesh(lightGeo, MAT.lit); }
  var rimGeo = tw.rim.build();
  if (rimGeo) { meshes.rim = new T.Mesh(rimGeo, MAT.cut); }
  var glowGeo = tw.glow.build();
  if (glowGeo) { meshes.glow = new T.Mesh(glowGeo, MAT.glow); meshes.glow.renderOrder = 2; }
  // The cut is built at the +x/+z corner. The live default camera sits at
  // az -0.78, i.e. +x/-z of the target, so a cut at +z faces away from it and
  // reads as a closed box - which is exactly what he saw. The tower is built in
  // +z form and mirrored in z here, which puts the open corner on the two faces
  // the camera actually sees without touching the camera.
  var twGroup = new T.Group();
  Object.keys(meshes).forEach(function (k) { twGroup.add(meshes[k]); });

  var mullMeshes = [];
  ['px', 'nx', 'pz', 'nz'].forEach(function (k) {
    var g = tw.mull[k].build();
    if (!g) return;
    bakeAO(g, 0.30, 0.55, 0.20);
    var m = new T.Mesh(g, MAT.trim);
    m.castShadow = true; m.receiveShadow = true;
    m.userData.face = k;
    mullMeshes.push(m);
    twGroup.add(m);
  });

  // ---- the glass: four faces, and the +x/+z corner is built open, so those
  // two faces stop one bay short of it. Nothing is hidden at run time: the cut
  // is part of the model and it stays put through the whole orbit.
  var glassMeshes = [], glassSheen = [];
  var CB = (tower.cut && tower.cut.bay) || 0;
  ['pz', 'nz', 'px', 'nx'].forEach(function (k) {
    var shortX = (k === 'pz'), shortZ = (k === 'px');
    var g = new T.PlaneGeometry(
      (k === 'pz' || k === 'nz') ? tower.w - (shortX ? CB : 0) : tower.d - (shortZ ? CB : 0),
      tower.top - 2 * STOREY
    );
    var m = new T.Mesh(g, MAT.glass);
    var y = 2 * STOREY + (tower.top - 2 * STOREY) / 2;
    if (k === 'pz') { m.position.set(tower.cx - CB / 2, y, tower.cz + tower.d / 2); }
    if (k === 'nz') { m.position.set(tower.cx, y, tower.cz - tower.d / 2); m.rotation.y = Math.PI; }
    if (k === 'px') { m.position.set(tower.cx + tower.w / 2, y, tower.cz - CB / 2); m.rotation.y = Math.PI / 2; }
    if (k === 'nx') { m.position.set(tower.cx - tower.w / 2, y, tower.cz); m.rotation.y = -Math.PI / 2; }
    m.renderOrder = 3;
    m.userData.face = k;
    glassMeshes.push(m);
    twGroup.add(m);

    var sh = new T.Mesh(g.clone(), MAT.glassSheen);
    sh.position.copy(m.position);
    sh.rotation.copy(m.rotation);
    var out = 0.012;
    if (k === 'pz') sh.position.z += out;
    if (k === 'nz') sh.position.z -= out;
    if (k === 'px') sh.position.x += out;
    if (k === 'nx') sh.position.x -= out;
    sh.renderOrder = 4;
    sh.userData.face = k;
    glassSheen.push(sh);
    twGroup.add(sh);
  });

  twGroup.scale.z = -1;
  twGroup.position.z = 2 * tower.cz;
  group.add(twGroup);

  group.add(world);

  var lights = null;
  if (opts.lights !== false) {
    lights = buildLightRig(opts);
    group.add(lights);
  }
  if (scene) scene.add(group);

  // THE CUT IS IN THE MODEL, at the +x/+z corner, and nothing comes away as the
  // camera moves. Re-cutting on orbit was the old behaviour: it closed at 90
  // degrees and it read as a wall going missing rather than a building being
  // sectioned. Kept as a function because the page calls it every frame.
  function cut(cam) {
    if (!cam) return;
  }
  cut(camera);

  // ---- a real reflection. The painted band was a lie at every angle; instead
  // take one small cube capture of the surroundings from the tower, after the
  // hour is set, with the tower's own envelope hidden so it cannot reflect
  // itself. Six renders once at build, no per-frame cost.
  var towerSkin = [meshes.skin, meshes.inside, meshes.detail, meshes.wall,
                   meshes.light, meshes.glow].filter(Boolean)
                  .concat(mullMeshes, glassMeshes, glassSheen);
  var reflDone = false;
  function captureReflection() {
    if (reflDone || !renderer || !scene) return;
    if (!T.CubeCamera || !T.WebGLCubeRenderTarget) return;
    reflDone = true;
    var size = opts.reflSize || 128;
    var rt = new T.WebGLCubeRenderTarget(size, {
      generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter
    });
    var cc = new T.CubeCamera(1, 400, rt);
    cc.position.set(tower.cx, tower.top * 0.62, tower.cz);
    var was = towerSkin.map(function (o) { return o.visible; });
    towerSkin.forEach(function (o) { o.visible = false; });
    var prevTarget = renderer.getRenderTarget ? renderer.getRenderTarget() : null;
    cc.update(renderer, scene);
    if (renderer.setRenderTarget) renderer.setRenderTarget(prevTarget);
    towerSkin.forEach(function (o, i) { o.visible = was[i]; });
    if (MAT.glass) { MAT.glass.envMap = rt.texture; MAT.glass.needsUpdate = true; }
    reflRT = rt;
  }
  var reflRT = null;

  var tris = 0, draws = 0;
  group.traverse(function (o) {
    if (!o.isMesh || !o.visible) return;
    var g = o.geometry;
    tris += g.userData.tris || (g.index ? g.index.count / 3 : 0);
    draws++;
  });

  // ------------------------------------------------------------ the hour
  // One function the page can call to put the city at a time of day. It moves
  // the sun, changes its colour and strength, repaints the sky the glass
  // reflects, sets the fog to match the horizon, and turns the interior lights
  // up as the light goes down - all together, so nothing is left at the wrong
  // hour. The page keeps ownership of its own fog; this only sets its colour.
  var _sunC = new T.Color(), _hemiS = new T.Color(), _hemiG = new T.Color(),
      _ambC = new T.Color(), _top = new T.Color(), _mid = new T.Color(),
      _hor = new T.Color(), _gnd = new T.Color();
  var C = {
    sunLow: new T.Color('#ff7a33'), sunGold: new T.Color('#ffb271'), sunNoon: new T.Color('#fff4e0'),
    skyTopDay: new T.Color('#3d76ab'), skyTopNight: new T.Color('#141d33'),
    skyMidDay: new T.Color('#a4becd'), skyMidNight: new T.Color('#2a3446'),
    skyHorDay: new T.Color('#f0dcbc'), skyHorNight: new T.Color('#40404c'),
    gndDay: new T.Color('#6d6a58'), gndNight: new T.Color('#15161a'),
    hemiDay: new T.Color('#9cc0e8'), hemiNight: new T.Color('#3b5075'),
    hemiGDay: new T.Color('#4a4636'), hemiGNight: new T.Color('#463d2e'),
    ambDay: new T.Color('#6a8cb4'), ambNight: new T.Color('#33456a'),
    insideDay: new T.Color('#dfe6ea'), insideNight: new T.Color('#ffd39a'),
    litDay: new T.Color('#f2e2c4'), litNight: new T.Color('#fff0c8')
  };
  var hourNow = 15.5;

  function setHour(hour) {
    var h = ((hour % 24) + 24) % 24;
    hourNow = h;
    // daylight: zero before 05:12 and after 18:24, one at midday
    var day = Math.max(0, Math.sin(Math.PI * (h - 5.2) / 13.2));
    var elev = Math.min(1, day);
    var sunEl = 2 + elev * 58;                       // degrees
    var azim = ((h - 12) / 12) * Math.PI * 0.5 + Math.PI * 0.55;

    if (lights && lights.userData.refs) {
      var rf = lights.userData.refs;
      var r = 90;
      var el = sunEl * Math.PI / 180;
      rf.sun.position.set(Math.cos(azim) * Math.cos(el) * r, Math.sin(el) * r,
                          Math.sin(azim) * Math.cos(el) * r);
      if (elev < 0.12) _sunC.copy(C.sunLow).lerp(C.sunGold, elev / 0.12);
      else _sunC.copy(C.sunGold).lerp(C.sunNoon, Math.min(1, (elev - 0.12) / 0.5));
      rf.sun.color.copy(_sunC);
      rf.sun.intensity = 0.05 + 4.2 * Math.sqrt(elev);
      rf.sun.castShadow = elev > 0.02;
      rf.hemi.color.copy(C.hemiNight).lerp(C.hemiDay, elev);
      rf.hemi.groundColor.copy(C.hemiGNight).lerp(C.hemiGDay, elev);
      // night keeps a floor under the light: the lamps and the lit windows are
      // the brightest things in the frame, not the only ones
      rf.hemi.intensity = 0.75 - 0.13 * elev;
      rf.amb.color.copy(C.ambNight).lerp(C.ambDay, elev);
      rf.amb.intensity = 0.52 - 0.18 * elev;
      rf.fill.intensity = 0.34 - 0.26 * elev;
      rf.sun.shadow.needsUpdate = true;
    }

    _top.copy(C.skyTopNight).lerp(C.skyTopDay, elev);
    _mid.copy(C.skyMidNight).lerp(C.skyMidDay, elev);
    _hor.copy(C.skyHorNight).lerp(C.skyHorDay, elev);
    _gnd.copy(C.gndNight).lerp(C.gndDay, elev);
    if (SKY) {
      var faces = paintSky(SKY.size, '#' + _top.getHexString(), '#' + _mid.getHexString(),
                           '#' + _hor.getHexString(), '#' + _gnd.getHexString());
      SKY.tex.needsUpdate = true;
      if (env) env.needsUpdate = true;
    }
    // the page owns the fog; the module only tells it what colour the horizon is
    if (scene && scene.fog && scene.fog.color) scene.fog.color.copy(_hor);

    // interiors come up as the light goes down
    // night props come up as the light goes down, from the same curve
    if (NIGHT) {
      var nf = Math.max(0, Math.min(1, (0.46 - elev) / 0.30));
      if (NIGHT.lampMat) NIGHT.lampMat.opacity = 0.95 * nf;
      if (NIGHT.poolMat) NIGHT.poolMat.opacity = 0.44 * nf;
      if (NIGHT.poolPts) NIGHT.poolPts.visible = nf > 0.02;
      if (NIGHT.beaconMat) NIGHT.beaconMat.opacity = 0.90 * nf;
      if (NIGHT.winMat) NIGHT.winMat.opacity = 0.88 * nf;
      if (NIGHT.lampPts) NIGHT.lampPts.visible = nf > 0.02;
      if (NIGHT.beaconPts) NIGHT.beaconPts.visible = nf > 0.02;
      if (NIGHT.winMesh) NIGHT.winMesh.visible = nf > 0.02;
    }
    if (MAT.glow) MAT.glow.opacity = 0.04 + 0.26 * (1 - elev);
    if (MAT.lit) MAT.lit.color.copy(C.litNight).lerp(C.litDay, elev);
    if (MAT.inside) {
      MAT.inside.emissiveIntensity = 0.07 + 0.20 * (1 - elev);
      // after dark the floors glow warm, not white, so the tower reads as
      // occupied rooms rather than a stack of light boxes
      MAT.inside.emissive.copy(C.insideNight).lerp(C.insideDay, elev);
    }
    // the painted band now only warms the real reflection; the reflection is
    // the cube capture, dimmed after dark because it was taken in daylight
    if (MAT.glassSheen) MAT.glassSheen.opacity = 0.10 + 0.10 * elev;
    if (MAT.glass) MAT.glass.envMapIntensity = 1.05 + 2.05 * elev;
    captureReflection();
    return h;
  }

  // one render path for the page: city3d calls frame(now) then render(), so
  // the light owner and the render call have the same owner
  var updateCity = function (dt, cam) {
      cut(cam);
      // the water keeps moving, so its repeat never sits still on the eye
      if (MAT.water && MAT.water.normalMap && dt) {
        MAT.water.normalMap.offset.x = (MAT.water.normalMap.offset.x + dt * 0.0045) % 1;
        MAT.water.normalMap.offset.y = (MAT.water.normalMap.offset.y + dt * 0.0021) % 1;
      }
      };


  // ---- identity: the four-call contract is the renderer, but the dashboard
  // also needs one addressable building per company with a screen-space anchor
  // for its name, and the tile grid the props desk places cars and houses on.
  // Shapes here are city3d's, read off its source, not invented.
  var LABEL_SIZE = {};
  var DEFAULT_LABEL = { w: 84, h: 15 };
  var _pv = new T.Vector3();
  var _v2 = new T.Vector2();

  function stageSize() {
    if (renderer && renderer.getSize) {
      renderer.getSize(_v2);
      if (_v2.x > 0 && _v2.y > 0) return { w: _v2.x, h: _v2.y };
    }
    return { w: (typeof window !== 'undefined' && window.innerWidth) || 1,
             h: (typeof window !== 'undefined' && window.innerHeight) || 1 };
  }

  // the anchor is the top of the building, projected. The group sits at the
  // origin with a uniform scale, so a local point becomes a world point by
  // multiplying by K - no matrix walk on a per-frame call.
  function anchorOf(b) {
    if (!camera || !b) return null;
    _pv.set(b.cx * PLAN.K, (b.h + 0.35) * PLAN.K, b.cz * PLAN.K);
    camera.updateMatrixWorld();
    _pv.project(camera);
    if (!(_pv.z > -1 && _pv.z < 1)) return null;
    var s = stageSize();
    return { x: (_pv.x * 0.5 + 0.5) * s.w, y: (-_pv.y * 0.5 + 0.5) * s.h, w: s.w, h: s.h };
  }

  function buildingPoint(id) {
    if (!id) return null;
    var b = null;
    for (var i = 0; i < BUILT.length; i++) { if (BUILT[i].id === id) { b = BUILT[i]; break; } }
    if (!b) return null;
    var a = anchorOf(b);
    if (!a) return null;
    var sky = null, i2, a2;
    for (i2 = 0; i2 < BUILT.length; i2++) {
      a2 = anchorOf(BUILT[i2]);
      if (!a2) continue;
      if (sky === null || a2.y < sky) sky = a2.y;
    }
    return { x: a.x, y: a.y, skyline: sky === null ? a.y : sky, w: a.w, h: a.h };
  }

  // one box per visible name. Names are the page's, so the page tells us their
  // size after layout; before it does, a nominal box the size of the live label.
  function labelBoxes() {
    var out = [], s = stageSize();
    for (var i = 0; i < BUILT.length; i++) {
      var b = BUILT[i];
      var a = anchorOf(b);
      if (!a) continue;
      if (a.x < -60 || a.x > s.w + 60 || a.y < -40 || a.y > s.h + 40) continue;
      var sz = LABEL_SIZE[b.id] || DEFAULT_LABEL;
      out.push({ x: a.x - sz.w / 2, y: a.y - sz.h, w: sz.w, h: sz.h });
    }
    return out;
  }

  function setLabelSize(id, w, h) {
    if (!id) return;
    LABEL_SIZE[id] = { w: +w || DEFAULT_LABEL.w, h: +h || DEFAULT_LABEL.h };
  }

  // CITY_PLACE, city3d's own grid and its own calls, in city3d's units. The
  // plots above are laid out on it, so a vehicle at tile (col,row) lands on the
  // tile the props desk means, not near it.
  var PLOT_U = 3.9, ROAD_U = 1.05, PITCH_U = PLOT_U + ROAD_U;
  var placed = null;
  var CITY_PLACE = {
    point: function (col, row) {
      return { x: col * PITCH_U + PLOT_U / 2, z: row * PITCH_U + PLOT_U / 2 };
    },
    put: function (obj, col, row, o) {
      o = o || {};
      var p = this.point(col, row);
      obj.position.set(p.x, 0.03, p.z);
      if (o.rotY) obj.rotation.y = o.rotY;
      if (scene) scene.add(obj);
      this._placed(obj);
      return obj;
    },
    bay: function (col, row, index) {
      var p = this.point(col, row), n = index || 0;
      return { x: p.x - PLOT_U / 2 + 0.45 + n * 0.42, z: p.z + PLOT_U / 2 - 0.35 };
    },
    clear: function () {
      if (!scene || !placed) return;
      while (placed.length) scene.remove(placed.pop());
    },
    _placed: function (obj) { (placed || (placed = [])).push(obj); }
  };

  // the props desk reads this global, so the swap keeps it alive
  if (typeof window !== 'undefined' && opts.place !== false) window.CITY_PLACE = CITY_PLACE;


  // ---- one draw call per material
  // Every mesh here is a direct child of the city group and its geometry is
  // already in world space (Part.build applies each primitive's transform), so a
  // merge is a concatenation, not a matrix job. The tap target is screen-space -
  // the page walks into a room by projecting buildingPoint(id), never by
  // raycasting a mesh - so merging cannot break it.
  // What must not merge: anything the hour switches by reference (the night
  // props), the tower envelope the reflection capture hides, and glass, which
  // keeps its own transparent pass.
  (function mergeByMaterial() {
    var keep = {};
    if (NIGHT) ['lampPts', 'poolPts', 'beaconPts', 'winMesh'].forEach(function (k) {
      if (NIGHT[k]) keep[NIGHT[k].id] = 1;
    });
    towerSkin.forEach(function (o) { if (o) keep[o.id] = 1; });
    var groups = {}, order = [];
    world.children.forEach(function (m) {
      if (!m.isMesh || m.isInstancedMesh || keep[m.id]) return;
      var mat = Array.isArray(m.material) ? m.material[0] : m.material;
      var g = m.geometry;
      if (!mat || !g || mat.transparent) return;
      if (!g.attributes.position || !g.attributes.normal || !g.attributes.color) return;
      var key = mat.uuid + '|' + (m.castShadow ? 1 : 0);
      if (!groups[key]) { groups[key] = { mat: mat, items: [], cast: m.castShadow, recv: m.receiveShadow }; order.push(key); }
      groups[key].items.push(m);
    });
    var saved = 0;
    order.forEach(function (k) {
      var grp = groups[k];
      if (grp.items.length < 2) return;
      var merged = mergeGeos(grp.items.map(function (m) { return m.geometry.clone(); }));
      merged.userData.tris = grp.items.reduce(function (a, m) { return a + (m.geometry.userData.tris || 0); }, 0);
      var mesh = new T.Mesh(merged, grp.mat);
      mesh.castShadow = grp.cast;
      mesh.receiveShadow = grp.recv;
      mesh.frustumCulled = true;
      grp.items.forEach(function (m) { world.remove(m); });
      world.add(mesh);
      saved += grp.items.length - 1;
    });
    world.userData.mergedCalls = saved;
  })();

  var api;
  var shadowsOn = true;
  return {
    version: '1.1',
    hour: function () { return hourNow; },
    setHour: setHour,
    group: group,
    tower: { id: tower.id, cx: tower.cx, cz: tower.cz, w: tower.w, d: tower.d, top: tower.top, floors: towerSpec.floors },
    // identity: one addressable building per company, city3d's shapes
    // the dashboard's shape, exactly: { id, cx, cz, top } in world units, so
    // the page's fit box measures the tops instead of assuming h/60
    buildings: function () {
      return BUILT.map(function (b) {
        return { id: b.id, cx: b.cx * PLAN.K, cz: b.cz * PLAN.K, top: b.h * PLAN.K };
      });
    },
    // suggested portrait framing: the water is east, so the tall frame looks
    // from the north-west with the river behind the towers
    portrait: { target: { x: 13.2, y: 6.6, z: 13.2 }, distance: 30 },
    buildingPoint: buildingPoint,
    labelBoxes: labelBoxes,
    setLabelSize: setLabelSize,
    place: CITY_PLACE,
    materials: MAT,
    env: env,
    lights: lights,
    cut: cut,
    update: updateCity,
    frame: function (now) { updateCity(0.016, camera); return hourNow; },
    // the renderer knows what actually reached the GPU (after frustum culling,
    // and after the night meshes switch themselves off by hour); keep that
    // beside the scene total so the page can quote the drawn number honestly
    render: function () {
      if (!renderer || !scene || !camera) return;
      renderer.render(scene, camera);
      var inf = renderer.info && renderer.info.render;
      if (inf) { drawn.triangles = inf.triangles; drawn.calls = inf.calls; }
    },
    // the auto-quality ladder turns shadows off first on a slow phone
    shadows: true,
    setShadows: function (on) {
      shadowsOn = !!on;
      if (renderer && renderer.shadowMap) renderer.shadowMap.enabled = shadowsOn;
      var rf = lights && lights.userData && lights.userData.refs;
      if (rf && rf.sun) { rf.sun.castShadow = shadowsOn; rf.sun.visible = true; }
    },
    fog: { near: 70, far: 210 },
    night: NIGHT_ENABLED,
    // triangles / drawCalls are what the scene holds with the night meshes at
    // their current visibility; drawnTriangles / drawnDrawCalls are what the
    // last render actually submitted. They differ by frustum culling and by
    // the hour, so quote whichever you mean - the page shows both.
    stats: function () {
      var t2 = 0, d2 = 0;
      group.traverse(function (o) {
        // point clouds and sprites are draw calls too; counting only meshes
        // made the city total look smaller than the frame the GPU drew
        if (!o.visible) return;
        if (o.isMesh) {
          var g = o.geometry;
          t2 += g.userData.tris || (g.index ? g.index.count / 3 : 0);
          d2++;
        } else if (o.isPoints || o.isSprite) {
          d2++;
        }
      });
      var ts = Math.round(t2);
      return {
        triangles: ts, drawCalls: d2,
        drawnTriangles: drawn.triangles || ts,
        drawnDrawCalls: drawn.calls || d2
      };
    },
    dispose: function () {
      if (scene) scene.remove(group);
      group.traverse(function (o) {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { m.dispose(); });
      });
    }
  };
}

// deployed as city-real.js?v20261228-2110 on 2026-12-27: tier floor plates inset flush.
