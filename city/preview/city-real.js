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

var PAL = {
  sky: '#f3d9b4', skyTop: '#a8c2d8', sun: '#ffd9a0',
  glass: '#8fa9b4', glassDark: '#5d7681', mullion: '#4c5358', spandrel: '#b9b2a4',
  concrete: '#cfc7b8', concreteDark: '#a49b8b', stone: '#9a8d7a',
  floor: '#cda877', floorDark: '#a8845a', core: '#6b6456',
  desk: '#cfc9bd', deskTop: '#e2dccf', chair: '#33383d',
  steel: '#8e949a', rail: '#b6bcc0', road: '#4a4a4c', marking: '#e8e3d4',
  water: '#2c4a52', grass: '#7d9459', earth: '#8a7454',
  shirt: '#efe7d6', skin: '#d3a882'
};

var T, scene, camera, renderer;
var NIGHT = null;   // night props, driven from the same hour as the rig
var NIGHT_ENABLED = true;   // opts.night === false drops the props (phone profile)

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
  var k = 1 + (Math.random() - 0.5) * amt;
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
    g.fillStyle = '#3c4e2c'; g.fillRect(0, 0, s, s);
    for (var i = 0; i < 2200; i++) {
      var x = Math.random() * s, y = Math.random() * s, r = 0.8 + Math.random() * 2.6, t = Math.random();
      g.fillStyle = t < 0.42 ? 'rgba(72,90,52,0.60)'
        : t < 0.78 ? 'rgba(112,132,78,0.45)'
        : 'rgba(146,158,102,0.30)';
      g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
    }
  });
}

function pavingTex() {
  return canvasTex(256, function (g, s) {
    var n = 4, cell = s / n;
    g.fillStyle = '#8d8577'; g.fillRect(0, 0, s, s);
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        var v = 0.90 + Math.random() * 0.16;
        var r = Math.round(214 * v), gg = Math.round(204 * v), b = Math.round(186 * v);
        g.fillStyle = 'rgb(' + r + ',' + gg + ',' + b + ')';
        g.fillRect(x * cell + 1.5, y * cell + 1.5, cell - 3, cell - 3);
        // a little grain inside each slab
        for (var k = 0; k < 40; k++) {
          g.fillStyle = 'rgba(120,112,98,' + (0.03 + Math.random() * 0.06) + ')';
          g.fillRect(x * cell + Math.random() * cell, y * cell + Math.random() * cell, 2, 2);
        }
      }
    }
  });
}

function asphaltTex() {
  return canvasTex(128, function (g, s2) {
    g.fillStyle = '#6a6459'; g.fillRect(0, 0, s2, s2);
    for (var i = 0; i < 3200; i++) {
      var v = Math.random();
      g.fillStyle = v < 0.5 ? 'rgba(88,83,76,0.55)' : v < 0.85 ? 'rgba(120,114,104,0.45)' : 'rgba(52,49,45,0.40)';
      g.fillRect(Math.random() * s2, Math.random() * s2, 1 + Math.random() * 2, 1 + Math.random() * 2);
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
        t = Math.random();
        g.fillStyle = t < 0.50 ? 'rgba(74,72,68,0.50)'
          : t < 0.86 ? 'rgba(196,194,188,0.42)' : 'rgba(44,42,40,0.42)';
        g.beginPath();
        g.arc(Math.random() * s, Math.random() * s, 0.6 + Math.random() * 1.7, 0, 6.2832);
        g.fill();
      }
    } else {
      for (i = 0; i < 5200; i++) {
        v = Math.round(255 * (0.82 + Math.random() * 0.18));
        g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.16 + Math.random() * 0.22) + ')';
        g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2);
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
        var x2 = Math.random() * s, w2 = 1 + Math.random() * 3;
        g.fillStyle = 'rgba(148,144,136,' + (0.05 + Math.random() * 0.07) + ')';
        g.fillRect(x2, 0, w2, s * (0.3 + Math.random() * 0.7));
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
      var v = Math.round(255 * (0.86 + Math.random() * 0.14));
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.14 + Math.random() * 0.18) + ')';
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2);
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
  mat.inside = new T.MeshStandardMaterial({
    vertexColors: true, roughness: 0.92, metalness: 0.0,
    map: detailTex('stone'),
    emissive: new T.Color('#dfe6ea'), emissiveIntensity: 0.07,
    envMap: env, envMapIntensity: 0.20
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
        var bw = 10 + Math.random() * 26, bh = 12 + Math.random() * 46;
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
    map: grassTex(), roughness: 0.98, metalness: 0.0,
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
  mat.concrete = new T.MeshStandardMaterial({
    vertexColors: true, color: new T.Color('#ffffff'),
    roughness: 0.92, metalness: 0.02,
    map: detailTex('stone'), envMap: env, envMapIntensity: 0.18
  });
  mat.lit = new T.MeshBasicMaterial({ color: new T.Color('#f2e2c4') });
  return mat;
}

// ---------------------------------------------------------------- the tower
// One tower, cut open on the near corner, with floors you can read: desks,
// chairs, people, ceiling light, a core with a stair and lift doors.
function buildTower(spec, MAT) {
  var w = spec.w, d = spec.d, floors = spec.floors;
  var H = floors * STOREY;
  var cx = spec.x + w / 2, cz = spec.z + d / 2;

  var skin = new Part(), inside = new Part(), detail = new Part(), lightPart = new Part();
  var wall = new Part(), glow = new Part();
  skin.vary = 0.05; detail.vary = 0.05; inside.vary = 0.05;
  // the curtain wall is per face, so the faces the cut removes take their
  // mullions with them - otherwise the section is seen through a black cage
  var mull = { px: new Part(), nx: new Part(), pz: new Part(), nz: new Part() };

  // Four floor finishes, so no two neighbouring plates read the same. Warm
  // timber, pale carpet, grey stone, darker timber.
  var FIN = [
    { a: '#b3ada0', b: '#918b7e', c: '#c2bcae' },   // pale carpet
    { a: '#a9a396', b: '#87816f', c: '#b8b2a4' },   // pale grey stone
    { a: '#bab4a7', b: '#96907f', c: '#c8c2b4' },   // pale warm concrete
    { a: '#9a7a52', b: '#72583a', c: '#ab8b60' }    // one warm timber floor
  ];

  // ---- podium: two storeys of glass on a stone base, wider than the shaft
  var podH = 2 * STOREY;
  var pw = w * 1.34, pd = d * 1.34;
  detail.slab(pw * 1.04, 0.12, pd * 1.04, cx, 0.06, cz, PAL.stone);        // base plinth
  wall.box(pw, podH, pd, cx, 0.12, cz, PAL.stone);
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
    inside.slab(shaftW * 0.985, 0.012, shaftD * 0.985, cx, top - 0.014, cz, '#ded9cd');
    // the ceiling shadows the floor at the window, so the plate has a dark
    // border and its bright edge stops reading as a shelf
    var bw2 = shaftW * 0.14, bd2 = shaftD * 0.14;
    inside.slab(shaftW, 0.010, bd2, cx, y + 0.020, cz + shaftD / 2 - bd2 / 2, '#9a9486');
    inside.slab(shaftW, 0.010, bd2, cx, y + 0.020, cz - shaftD / 2 + bd2 / 2, '#9a9486');
    inside.slab(bw2, 0.010, shaftD, cx + shaftW / 2 - bw2 / 2, y + 0.020, cz, '#9a9486');
    inside.slab(bw2, 0.010, shaftD, cx - shaftW / 2 + bw2 / 2, y + 0.020, cz, '#9a9486');
    // the section cut: a thin bright line along the slab edge, which is most
    // of what makes a cutaway read as a section rather than a shelf
    detail.slab(shaftW * 1.012, 0.026, 0.026, cx, y + SLAB * 0.30, cz + shaftD / 2, '#efe9db');
    detail.slab(shaftW * 1.012, 0.026, 0.026, cx, y + SLAB * 0.30, cz - shaftD / 2, '#efe9db');
    detail.slab(0.026, 0.026, shaftD * 1.012, cx + shaftW / 2, y + SLAB * 0.30, cz, '#efe9db');
    detail.slab(0.026, 0.026, shaftD * 1.012, cx - shaftW / 2, y + SLAB * 0.30, cz, '#efe9db');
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

    // ---- the core: dark, at the back of the plate, lift doors and a stair
    var cw = shaftW * 0.26, cd = shaftD * 0.30;
    var coreX = cx - shaftW * 0.32, coreZ = cz - shaftD * 0.31;
    inside.box(cw, STOREY, cd, coreX, y, coreZ, '#4a463c');
    inside.slab(cw * 0.30, 0.012, 0.02, coreX + cw * 0.22, y + 0.02, coreZ + cd / 2 + 0.005, '#9aa0a4');
    inside.box(cw * 0.32, STOREY * 0.92, 0.03, coreX - cw * 0.30, y, coreZ + cd / 2 + 0.006, '#6e6a5e');
    // the stair, climbing one storey and landing on the slab above
    var steps = 7;
    for (var st = 0; st < steps; st++) {
      var t2 = (st + 0.5) / steps;
      inside.box(cw * 0.40, 0.02, cd * 0.10,
        coreX + (f % 2 ? -1 : 1) * cw * (0.16 - 0.32 * t2), y + t2 * STOREY,
        coreZ + cd * 0.10, '#8f959a');
    }

    // ---- desks: dark walnut against a pale plate, a black screen, a grey
    // chair, and someone at about half of them
    // fewer desks, scattered: a floor of furniture bunched in the middle
    // reads as one dark clump, and at 360 that is all it is
    var cols = (f % 3 === 2) ? 1 : 2, rows = 2;
    var usableW = shaftW * 0.60, usableD = shaftD * 0.50;
    var jx = (((f * 37) % 11) / 11 - 0.5) * shaftW * 0.20;
    var jz = (((f * 53) % 7) / 7 - 0.5) * shaftD * 0.18;
    for (var r2 = 0; r2 < rows; r2++) {
      for (var c2 = 0; c2 < cols; c2++) {
        var dx = cx + shaftW * 0.14 + (c2 - (cols - 1) / 2) * (usableW / Math.max(cols, 2)) + jx;
        var dz = cz + (r2 ? 0.26 : -0.26) * usableD + jz;
        var dw = 1.4 * M, dd = 0.7 * M;
        inside.box(dw, 0.028, dd, dx, y + 0.73 * M, dz, '#8f897d');            // top
        inside.box(dw * 0.94, 0.70 * M, 0.035, dx, y, dz - dd / 2, '#7c766a'); // modesty panel
        inside.box(0.05, 0.73 * M, dd * 0.9, dx - dw / 2, y, dz, '#b3ada1');
        inside.box(0.05, 0.73 * M, dd * 0.9, dx + dw / 2, y, dz, '#b3ada1');
        inside.box(0.50 * M, 0.30 * M, 0.015, dx, y + 0.78 * M, dz - dd * 0.34, '#15181b');
        // chair: seat, back, post
        inside.box(0.46 * M, 0.05, 0.44 * M, dx, y + 0.44 * M, dz + 0.62 * M, '#2b2f33');
        inside.box(0.44 * M, 0.50 * M, 0.045, dx, y + 0.46 * M, dz + 0.86 * M, '#23272b');
        inside.box(0.04, 0.44 * M, 0.04, dx, y, dz + 0.62 * M, '#7c8288');
        if ((f + r2 + c2) % 2 === 0) {
          var px = dx, pz = dz + 0.62 * M;
          var shirt = (f + c2) % 3 === 0 ? '#e6dfd0' : (f + c2) % 3 === 1 ? '#5d7d9a' : '#8a6f5c';
          inside.box(0.40 * M, 0.50 * M, 0.25 * M, px, y + 0.50 * M, pz, shirt);
          inside.box(0.17 * M, 0.24 * M, 0.17 * M, px, y + 1.00 * M, pz, PAL.skin);
          inside.box(0.38 * M, 0.14 * M, 0.20 * M, px, y + 0.31 * M, pz - 0.02, '#4a4f54');
        }
      }
    }
    // a meeting table now and then, with chairs round it
    if (f % 3 === 1) {
      var mx = cx + shaftW * 0.04, mz = cz + shaftD * 0.24;
      inside.box(1.9 * M, 0.032, 0.9 * M, mx, y + 0.72 * M, mz, '#8f897d');
      inside.box(0.05, 0.72 * M, 0.05, mx - 0.85 * M, y, mz, '#b3ada1');
      inside.box(0.05, 0.72 * M, 0.05, mx + 0.85 * M, y, mz, '#33261a');
      for (var mc = 0; mc < 3; mc++) {
        inside.box(0.42 * M, 0.05, 0.42 * M, mx - 0.6 * M + mc * 0.6 * M, y + 0.44 * M, mz + 0.72 * M, '#585d62');
        inside.box(0.42 * M, 0.05, 0.42 * M, mx - 0.6 * M + mc * 0.6 * M, y + 0.44 * M, mz - 0.72 * M, '#585d62');
      }
    }
  }

  // ---- the curtain wall: a mullion every 1.5 m, a spandrel at every slab
  var bays = Math.max(5, Math.round(w / (1.5 * M)));
  for (var b = 0; b <= bays; b++) {
    var bx = cx - w / 2 + (b / bays) * w;
    mull.pz.box(0.024, H - podH, 0.024, bx, podH, cz + d / 2, PAL.mullion);
    mull.nz.box(0.024, H - podH, 0.024, bx, podH, cz - d / 2, PAL.mullion);
  }
  var baysD = Math.max(5, Math.round(d / (1.5 * M)));
  for (var b2 = 0; b2 <= baysD; b2++) {
    var bz = cz - d / 2 + (b2 / baysD) * d;
    mull.px.box(0.024, H - podH, 0.024, cx + w / 2, podH, bz, PAL.mullion);
    mull.nx.box(0.024, H - podH, 0.024, cx - w / 2, podH, bz, PAL.mullion);
  }
  for (var f2 = 0; f2 <= floors; f2++) {
    var sy = podH + f2 * STOREY;
    mull.pz.slab(w, SLAB * 0.85, 0.035, cx, sy - SLAB / 2, cz + d / 2, PAL.spandrel);
    mull.nz.slab(w, SLAB * 0.85, 0.035, cx, sy - SLAB / 2, cz - d / 2, PAL.spandrel);
    mull.px.slab(0.035, SLAB * 0.85, d, cx + w / 2, sy - SLAB / 2, cz, PAL.spandrel);
    mull.nx.slab(0.035, SLAB * 0.85, d, cx - w / 2, sy - SLAB / 2, cz, PAL.spandrel);
  }

  // ---- roof: plant room, lift overrun, railing, antenna
  var roofY = podH + floors * STOREY;
  detail.slab(w * 1.03, SLAB, d * 1.03, cx, roofY - SLAB / 2, cz, PAL.concreteDark);
  // plant equipment is never the brightest thing on a roof: weathered grey,
  // and each box sits in its own shadow so it does not float on the slab
  detail.slab(w * 0.44, 0.02, d * 0.32, cx - w * 0.20, roofY + 0.004, cz - d * 0.24, '#4a443a');
  detail.box(w * 0.40, 0.50, d * 0.28, cx - w * 0.20, roofY, cz - d * 0.24, '#8b8578');
  detail.slab(w * 0.21, 0.02, d * 0.19, cx + w * 0.26, roofY + 0.004, cz + d * 0.22, '#4a443a');
  detail.box(w * 0.18, 0.72, d * 0.16, cx + w * 0.26, roofY, cz + d * 0.22, '#7d776b');
  detail.slab(w * 0.20, 0.03, d * 0.18, cx + w * 0.26, roofY + 0.73, cz + d * 0.22, PAL.concreteDark);
  detail.box(w * 0.24, 0.10, d * 0.20, cx - w * 0.02, roofY + 0.50, cz + d * 0.02, PAL.steel);
  var railH = 0.15;
  [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (sd) {
    detail.slab(sd[0] ? 0.018 : w, railH, sd[1] ? 0.018 : d,
      cx + sd[0] * w / 2, roofY + railH / 2, cz + sd[1] * d / 2, PAL.rail);
  });
  detail.cyl(0.010, 2.2, cx + w * 0.16, roofY + 0.5, cz - d * 0.16, PAL.steel, 6);

  return {
    id: spec.id, cx: cx, cz: cz, w: w, d: d, top: roofY,
    parts: { skin: skin, inside: inside, detail: detail, light: lightPart, wall: wall, mull: mull, glow: glow }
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
function buildTown(MAT, towerSpec) {
  var world = new T.Group();
  var RIVER_X = towerSpec.x + 13.0, RIVER_W = 7.0;
  var riverX = RIVER_X;

  world.add(buildRiver({ x: RIVER_X, y: -0.05, z: 0, width: RIVER_W, length: 90, rot: 0 }, MAT));
  world.add(buildBridge({
    x: RIVER_X, y: 1.10, z: 0.8, waterY: -0.05,
    length: 15.0, width: 2.5, piers: [RIVER_X - 2.4, RIVER_X + 2.4]
  }, MAT));

  // ---- ground: grass, hazed into the sky with distance. The town is green
  // between its streets, the way the reference town is.
  var gGeo = new T.PlaneGeometry(440, 440, 80, 80);
  gGeo.rotateX(-Math.PI / 2);
  var guv = gGeo.attributes.uv;
  for (var gq = 0; gq < guv.count; gq++) guv.setXY(gq, guv.getX(gq) * 240, guv.getY(gq) * 240);
  var gp = gGeo.attributes.position;
  var gcol = new Float32Array(gp.count * 3);
  var nearC = new T.Color('#ffffff'), farC = new T.Color('#aeb8b6'), gcc = new T.Color();
  for (var gi = 0; gi < gp.count; gi++) {
    var gx = gp.getX(gi), gz = gp.getZ(gi);
    var gd = Math.sqrt(gx * gx + gz * gz);
    var gt = Math.min(1, Math.max(0, (gd - 22) / 62));
    gt = gt * gt * (3 - 2 * gt);
    gcc.copy(nearC).lerp(farC, gt * 0.96);
    // a slow mottle: sun-bleached patches and damp hollows, at about 20 m
    var mx = Math.sin(gx * 0.16) * Math.cos(gz * 0.13) + Math.sin(gx * 0.37 + gz * 0.21) * 0.5;
    var mv = 1 + mx * 0.13;
    gcol[gi * 3] = gcc.r * mv; gcol[gi * 3 + 1] = gcc.g * mv; gcol[gi * 3 + 2] = gcc.b * (mv * 0.97);
  }
  gGeo.setAttribute('color', new T.BufferAttribute(gcol, 3));
  MAT.grass.vertexColors = true;
  MAT.grass.needsUpdate = true;
  var ground = new T.Mesh(gGeo, MAT.grass);
  ground.position.set(0, -0.09, 0);
  ground.receiveShadow = true;
  world.add(ground);

  // the tower's plaza
  var plaza = new T.Mesh(uvPlane(11, 11, 4, 4), MAT.paving);
  plaza.position.set(towerSpec.x + 2.0, -0.045, towerSpec.z + 2.0);
  plaza.receiveShadow = true;
  world.add(plaza);

  // ---- street grid
  var STREETS_X = [-36, -22, -8.6, 3.4, 15.6, 29, 42];
  var STREETS_Z = [-30, -17, -4.6, 8, 21, 34];
  var roads = new Part();
  roads.vary = 0.05;
  STREETS_X.forEach(function (sx) {
    if (Math.abs(sx - RIVER_X) < 2) return;
    roads.slab(2.6, 0.06, 96, sx, -0.03, 0, PAL.road);
    for (var mq = 0; mq < 34; mq++) roads.slab(0.05, 0.012, 1.0, sx, 0.01, -46 + mq * 2.8, PAL.marking);
    roads.slab(0.28, 0.10, 96, sx - 1.44, -0.01, 0, '#b9b1a2');
    roads.slab(0.28, 0.10, 96, sx + 1.44, -0.01, 0, '#b9b1a2');
    // the footway: a different material, a step up, and a kerb line at the edge
    roads.slab(1.7, 0.12, 96, sx - 2.75, -0.03, 0, '#c6c0b2');
    roads.slab(1.7, 0.12, 96, sx + 2.75, -0.03, 0, '#c6c0b2');
    roads.slab(0.14, 0.145, 96, sx - 1.92, -0.03, 0, '#e2dccd');
    roads.slab(0.14, 0.145, 96, sx + 1.92, -0.03, 0, '#e2dccd');
  });
  STREETS_Z.forEach(function (sz) {
    [[-48, RIVER_X - 4.4], [RIVER_X + 4.4, 48]].forEach(function (seg) {
      var a0 = seg[0], a1 = seg[1], wid = a1 - a0, mid = (a0 + a1) / 2;
      roads.slab(wid, 0.06, 2.6, mid, -0.03, sz, PAL.road);
      roads.slab(wid, 0.10, 0.28, mid, -0.01, sz - 1.44, '#b9b1a2');
      roads.slab(wid, 0.10, 0.28, mid, -0.01, sz + 1.44, '#b9b1a2');
      roads.slab(wid, 0.12, 1.7, mid, -0.03, sz - 2.75, '#c6c0b2');
      roads.slab(wid, 0.12, 1.7, mid, -0.03, sz + 2.75, '#c6c0b2');
      roads.slab(wid, 0.145, 0.14, mid, -0.03, sz - 1.92, '#e2dccd');
      roads.slab(wid, 0.145, 0.14, mid, -0.03, sz + 1.92, '#e2dccd');
      for (var mx2 = 0; mx2 * 2.8 < wid - 2; mx2++) roads.slab(1.0, 0.012, 0.05, a0 + 1.4 + mx2 * 2.8, 0.01, sz, PAL.marking);
    });
  });
  // crossings at the junctions, where a street meets a street
  STREETS_X.forEach(function (sx) {
    if (Math.abs(sx - RIVER_X) < 2) return;
    STREETS_Z.forEach(function (sz) {
      for (var cb = 0; cb < 5; cb++) {
        var cz2 = sz + (cb - 2) * 0.34;
        roads.slab(2.2, 0.012, 0.22, sx, 0.012, cz2, '#efeade');
        roads.slab(0.22, 0.012, 2.2, sx + (cb - 2) * 0.34, 0.012, sz, '#efeade');
      }
    });
  });

  var roadMesh = new T.Mesh(roads.build(), MAT.trim);
  roadMesh.receiveShadow = true;
  world.add(roadMesh);

  // ---- blocks, one or two per cell of the grid
  var bodies = new Part(), lits = new Part(), roofs = new Part();
  bodies.vary = 0.06;
  var STYLES = [
    { body: '#c9bfa9', trim: '#e6dcc7', roof: '#a2967f' },
    { body: '#d5cdba', trim: '#efe7d5', roof: '#b0a68f' },
    { body: '#9c9a92', trim: '#c2bdb0', roof: '#807d76' },
    { body: '#6d8894', trim: '#a3b8c0', roof: '#5b737d' },
    { body: '#a8895f', trim: '#cdbb9d', roof: '#8a7150' },
    { body: '#84695a', trim: '#b09a8b', roof: '#6a5346' }
  ];
  var BLOCKS = [];
  function block(bx, bz, bw, bd, fl, styleI) {
    var st = STYLES[styleI % STYLES.length];
    var bh = fl * STOREY;
    BLOCKS.push({ x: bx, z: bz, w: bw, d: bd, h: bh, fl: fl });
    var dd = Math.sqrt((bx - towerSpec.x) * (bx - towerSpec.x) + (bz - towerSpec.z) * (bz - towerSpec.z));
    var body = haze(st.body, dd, 28, 120);
    var trim = haze(st.trim, dd, 28, 120);
    var roofC = haze(st.roof, dd, 28, 120);
    // a darker base storey, so the building meets the pavement instead of
    // floating on it, and the top steps back the way a real parapet does
    var set = fl >= 5 ? 0.78 : 1.0;
    var sh2 = fl >= 5 ? STOREY : 0;
    var bh2 = bh - sh2;
    bodies.box(bw, bh2, bd, bx, 0, bz, body);
    bodies.box(bw * 1.012, 0.30, bd * 1.012, bx, 0, bz, '#6f6a60');
    bodies.slab(bw * 1.045, 0.055, bd * 1.045, bx, bh2, bz, trim);
    if (sh2) {
      bodies.box(bw * set, sh2, bd * set, bx, bh2, bz, body);
      bodies.slab(bw * set * 1.06, 0.05, bd * set * 1.06, bx, bh, bz, trim);
    }
    // pilasters: four vertical fins a face, so a wall has edges and shadow
    var pf = [0.25, 0.5, 0.75];
    for (var pi = 0; pi < pf.length; pi++) {
      var off = (pf[pi] - 0.5);
      bodies.box(0.045, bh2, 0.045, bx + off * bw, 0, bz + bd / 2 + 0.012, trim);
      bodies.box(0.045, bh2, 0.045, bx + off * bw, 0, bz - bd / 2 - 0.012, trim);
      bodies.box(0.045, bh2, 0.045, bx + bw / 2 + 0.012, 0, bz + off * bd, trim);
      bodies.box(0.045, bh2, 0.045, bx - bw / 2 - 0.012, 0, bz + off * bd, trim);
    }
    var ph = 0.12;
    [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (sd) {
      bodies.slab(sd[0] ? 0.045 : bw, ph, sd[1] ? 0.045 : bd,
        bx + sd[0] * bw / 2, bh + ph / 2, bz + sd[1] * bd / 2, roofC);
    });
    roofs.box(bw * 0.26, 0.24, bd * 0.22, bx - bw * 0.18, bh, bz - bd * 0.18, roofC);
    roofs.box(0.10, 0.30, 0.10, bx + bw * 0.24, bh, bz + bd * 0.18, roofC);
    var winFloors = sh2 ? fl - 1 : fl;
    for (var f = 0; f < winFloors; f++) {
      var wy = f * STOREY + 0.30;
      var wh = STOREY * 0.44;
      bodies.slab(bw * 0.88, wh, 0.04, bx, wy + wh / 2, bz + bd / 2 + 0.01, '#5a636d');
      bodies.slab(bw * 0.88, wh, 0.04, bx, wy + wh / 2, bz - bd / 2 - 0.01, '#5a636d');
      bodies.slab(0.04, wh, bd * 0.84, bx + bw / 2 + 0.01, wy + wh / 2, bz, '#5a636d');
      bodies.slab(0.04, wh, bd * 0.84, bx - bw / 2 - 0.01, wy + wh / 2, bz, '#5a636d');
      if ((f + styleI) % 3 === 0) lits.slab(bw * 0.82, wh * 0.8, 0.02, bx, wy + wh / 2, bz + bd / 2 + 0.025, '#ffdcaa');
      if ((f + styleI) % 4 === 1) lits.slab(0.02, wh * 0.8, bd * 0.78, bx - bw / 2 - 0.025, wy + wh / 2, bz, '#ffdcaa');
    }
  }

  var parkTrees = [];
  var rnd = 11;
  function rnd01() { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; }
  for (var ci = 0; ci < STREETS_X.length - 1; ci++) {
    for (var cj = 0; cj < STREETS_Z.length - 1; cj++) {
      var cx0 = STREETS_X[ci] + 1.7, cx1 = STREETS_X[ci + 1] - 1.7;
      var cz0 = STREETS_Z[cj] + 1.7, cz1 = STREETS_Z[cj + 1] - 1.7;
      // never build in the water: skip any cell that overlaps the channel
      if (cx1 > RIVER_X - 4.8 && cx0 < RIVER_X + 4.8) continue;
      var cellW = cx1 - cx0, cellD = cz1 - cz0;
      if (cellW < 5 || cellD < 5) continue;
      // leave the tower's cell and a couple of cells as park
      var midx = (cx0 + cx1) / 2, midz = (cz0 + cz1) / 2;
      if (midx > towerSpec.x - 6 && midx < towerSpec.x + 8 && midz > towerSpec.z - 7 && midz < towerSpec.z + 8) continue;
      var parkish = rnd01();
      if (parkish < 0.26) {                                       // park: trees only
        for (var pk = 0; pk < 7; pk++) {
          parkTrees.push([cx0 + 0.6 + rnd01() * (cellW - 1.2),
                          cz0 + 0.6 + rnd01() * (cellD - 1.2),
                          1.5 + rnd01() * 1.1]);
        }
        continue;
      }
      var two = cellW > 12 && rnd01() < 0.5;
      var n = two ? 2 : 1;
      for (var k = 0; k < n; k++) {
        var bw2 = two ? cellW * 0.44 : cellW * (0.62 + rnd01() * 0.24);
        var bd2 = cellD * (0.60 + rnd01() * 0.26);
        var bx2 = two ? (k === 0 ? cx0 + bw2 / 2 : cx1 - bw2 / 2) : midx + (rnd01() - 0.5) * (cellW - bw2);
        var bz2 = midz + (rnd01() - 0.5) * (cellD - bd2);
        var fl2 = 2 + Math.floor(rnd01() * 7);
        block(bx2, bz2, bw2, bd2, fl2, Math.floor(rnd01() * 6));
      }
    }
  }


  if (NIGHT_ENABLED) {
  // ---- night props. Street lamps, lit windows and rooftop beacons are props,
  // not light: nothing here adds a light to the scene, so the rig keeps one
  // owner. They come up and go down with the same hour the rig uses.
  var lampPos = [];
  STREETS_X.forEach(function (sx) {
    if (Math.abs(sx - RIVER_X) < 2) return;
    for (var l1 = -44; l1 <= 44; l1 += 5) lampPos.push([sx - 1.9, l1]);
  });
  STREETS_Z.forEach(function (sz) {
    for (var l2 = -46; l2 <= 46; l2 += 5) {
      if (Math.abs(l2 - RIVER_X) < 4.6) continue;
      lampPos.push([l2, sz + 1.9]);
    }
  });

  var lampPosts = new Part();
  lampPos.forEach(function (q) {
    lampPosts.box(0.045, 0.92, 0.045, q[0], 0, q[1], '#3a3934');
  });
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

  var lampHeads = lampPos.map(function (q) { return [q[0], 1.02, q[1]]; });
  var lampPts = pointCloud(lampHeads, 2.2, '#ffd8a2');
  world.add(lampPts);
  var poolHeads = lampPos.map(function (q) { return [q[0], 0.06, q[1]]; });
  var poolPts = pointCloud(poolHeads, 5.0, '#c88a45');
  poolPts.material.opacity = 0;
  world.add(poolPts);

  // beacons: one red light on the roof of anything tall enough to need it
  var beaconHeads = [];
  BLOCKS.forEach(function (b) {
    if (b.fl >= 6) beaconHeads.push([b.x, b.h + 0.35, b.z]);
  });
  beaconHeads.push([towerSpec.x, towerSpec.top + 0.9, towerSpec.z]);
  var beaconPts = pointCloud(beaconHeads, 1.1, '#ff5a3c');
  world.add(beaconPts);

  // lit windows: small emissive quads on the street faces, in one merged buffer
  var winParts = new Part();
  BLOCKS.forEach(function (b, bi) {
    var cols = Math.max(2, Math.floor(b.w / 0.62));
    var rows = Math.max(1, Math.floor(b.fl));
    [[0, 1], [0, -1], [1, 0], [-1, 0]].forEach(function (nrm, fi) {
      if (((bi + fi) % 4) === 3) return;             // not every face is occupied
      for (var r3 = 0; r3 < rows; r3++) {
        for (var c3 = 0; c3 < cols; c3++) {
          if (rnd01() > 0.11) continue;
          var t3 = (c3 + 0.5) / cols - 0.5;
          var wy = 0.16 + r3 * STOREY + STOREY * 0.52;
          if (wy > b.h - 0.1) continue;
          var col3 = rnd01() < 0.3 ? '#ffe0b0' : '#ffd08c';
          if (nrm[1] !== 0) {
            winParts.add(prims().plane, b.x + t3 * b.w * 0.9, wy, b.z + nrm[1] * (b.d / 2 + 0.012),
              0.40, 0.34, 1, col3, 0, nrm[1] > 0 ? 0 : Math.PI, 0);
          } else {
            winParts.add(prims().plane, b.x + nrm[0] * (b.w / 2 + 0.012), wy, b.z + t3 * b.d * 0.9,
              0.40, 0.34, 1, col3, 0, nrm[0] > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
          }
        }
      }
    });
  });
  var winMat = new T.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0, depthWrite: false
  });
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
  var roofMesh = new T.Mesh(roofs.build(), MAT.trim);
  roofMesh.castShadow = true; roofMesh.receiveShadow = true;
  world.add(roofMesh);

  // ---- trees: dense along every street and through the parks
  var trees = new Part();
  trees.vary = 0.12;
  function tree(x, z, h, simple) {
    var r = h * 0.24;
    var kind = rnd01();
    var leafA = kind < 0.26 ? '#37472a' : (kind < 0.55 ? '#455a2e' : (kind < 0.8 ? '#516a35' : '#3f522c'));
    var leafB = kind < 0.26 ? '#41532f' : (kind < 0.55 ? '#506736' : (kind < 0.8 ? '#5c7740' : '#4b6033'));
    if (simple) {
      trees.add(prims().ico, x, -0.05 + h * 0.52, z, r * 4.2, r * 3.0, r * 4.2, leafA);
      return;
    }
    trees.cyl(0.028 * h, h * 0.40, x, -0.05, z, '#54432f', 6);
    // a second species: taller and narrower, so a row of trees is not a row of
    // the same rounded blob
    if (kind < 0.22) {
      trees.add(prims().ico, x, -0.05 + h * 0.62, z, r * 2.0, r * 4.6, r * 2.0, leafA);
      trees.add(prims().ico, x, -0.05 + h * 1.02, z, r * 1.5, r * 2.6, r * 1.5, leafB);
      return;
    }
    // a canopy with height, not a plate: a main mass, a crown above it, and
    // two lower lobes, so the silhouette has a top and a bottom
    trees.add(prims().ico, x, -0.05 + h * 0.60, z, r * 2.9, r * 3.1, r * 2.9, leafA);
    trees.add(prims().ico, x, -0.05 + h * 0.90, z, r * 2.0, r * 1.9, r * 2.0, leafB);
    trees.add(prims().ico, x + r * 0.72, -0.05 + h * 0.52, z - r * 0.40, r * 1.7, r * 1.5, r * 1.7, '#374926');
    trees.add(prims().ico, x - r * 0.70, -0.05 + h * 0.56, z + r * 0.46, r * 1.7, r * 1.4, r * 1.7, '#435729');
  }
  parkTrees.forEach(function (pt) { tree(pt[0], pt[1], pt[2]); });
  STREETS_X.forEach(function (sx) {
    if (Math.abs(sx - RIVER_X) < 2) return;
    for (var t1 = 0; t1 < 30; t1++) {
      if (rnd01() < 0.22) continue;
      tree(sx - 2.1, -44 + t1 * 3.0, 1.3 + rnd01() * 0.7);
      tree(sx + 2.1, -44 + t1 * 3.0, 1.3 + rnd01() * 0.7);
    }
  });
  STREETS_Z.forEach(function (sz) {
    for (var t2 = 0; t2 < 30; t2++) {
      if (rnd01() < 0.3) continue;
      tree(-44 + t2 * 3.0, sz - 2.1, 1.3 + rnd01() * 0.7);
      tree(-44 + t2 * 3.0, sz + 2.1, 1.3 + rnd01() * 0.7);
    }
  });
  // the far bank: a green park along the water, as in the reference
  for (var t3 = 0; t3 < 90; t3++) {
    var px3 = RIVER_X + 5.4 + rnd01() * 7.5;
    var pz3 = -44 + rnd01() * 88;
    tree(px3, pz3, 1.2 + rnd01() * 0.9);
  }
  for (var t4 = 0; t4 < 40; t4++) {
    tree(RIVER_X - 5.2 - rnd01() * 2.6, -44 + rnd01() * 88, 1.2 + rnd01() * 0.8);
  }
  // the far belt: trees and low sprawl hazed almost into the sky
  for (var fb = 0; fb < 600; fb++) {
    var ang2 = rnd01() * 6.2832, rad2 = 42 + rnd01() * 76;
    var fx2 = Math.cos(ang2) * rad2, fz2 = Math.sin(ang2) * rad2;
    tree(fx2, fz2, 1.6 + rnd01() * 2.4, true);
  }
  var far = new Part();
  far.vary = 0.07;
  for (var fi = 0; fi < 30; fi++) {
    var ang3 = rnd01() * 6.2832, rad3 = 62 + rnd01() * 66;
    var fx3 = Math.cos(ang3) * rad3, fz3 = Math.sin(ang3) * rad3;
    var fw3 = 5 + rnd01() * 8, fd3 = 5 + rnd01() * 8;
    var fh3 = (1 + Math.floor(rnd01() * 6)) * STOREY;
    var fdd = Math.sqrt(fx3 * fx3 + fz3 * fz3);
    far.box(fw3, fh3, fd3, fx3, 0, fz3, haze('#6e6a60', fdd, 40, 110, '#8d9694'));
    far.slab(fw3 * 1.05, 0.08, fd3 * 1.05, fx3, fh3, fz3, haze('#5f5c54', fdd, 40, 110, '#8d9694'));
  }
  var farMesh = new T.Mesh(far.build(), MAT.trim);
  world.add(farMesh);

  // ---- palms: a bare curved trunk and a crown of fronds. A palm is
  // unmistakable in silhouette, which is the point at this distance.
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
    // fronds: two short segments each, arching out and drooping, so the crown
    // reads as a palm and not as a flag on a pole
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
  // the quay and the plaza are where a city plants palms, not forest trees
  for (var pq = 0; pq < 11; pq++) {
    palm(RIVER_X - 4.3, -20 + pq * 4.0, 2.3 + rnd01() * 0.7);
    palm(RIVER_X + 4.3, -18 + pq * 4.0, 2.2 + rnd01() * 0.7);
  }
  [[-6.5, 6.5], [-6.5, -1.5], [6.0, 6.5], [6.0, -1.5], [-1.0, 7.5]].forEach(function (pp) {
    palm(towerSpec.x + pp[0], towerSpec.z + pp[1], 2.4 + rnd01() * 0.6);
  });
  var palmMesh = new T.Mesh(palms.build(), MAT.trim);
  palmMesh.castShadow = true; palmMesh.receiveShadow = true;
  world.add(palmMesh);

  // ---- people at street level. Height is the point: a person is 0.58 of a
  // unit, so they can be checked against a car and against a floor.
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
  for (var pp2 = 0; pp2 < 18; pp2++) {
    person(RIVER_X - 3.2 - rnd01() * 1.4, -22 + pp2 * 2.6 + rnd01(), rnd01() * Math.PI);
    person(RIVER_X + 3.2 + rnd01() * 1.4, -20 + pp2 * 2.6 + rnd01(), rnd01() * Math.PI);
  }
  for (var pp3 = 0; pp3 < 12; pp3++) {
    person(towerSpec.x + (rnd01() - 0.5) * 9, towerSpec.z + (rnd01() - 0.5) * 9, rnd01() * Math.PI);
  }
  var peopleMesh = new T.Mesh(people.build(), MAT.trim);
  peopleMesh.castShadow = true;
  world.add(peopleMesh);

  var treeMesh = new T.Mesh(trees.build(), MAT.trim);
  treeMesh.castShadow = true; treeMesh.receiveShadow = true;
  world.add(treeMesh);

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

  var towerSpec = opts.tower || { id: 'head', x: -3.4, z: -3.4, w: 4.4, d: 4.4, floors: 16 };
  var tower = buildTower(towerSpec, MAT);

  NIGHT_ENABLED = opts.night !== false;
  var world = buildTown(MAT, towerSpec);
  group.add(world);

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
  [skinGeo, inGeo, detGeo, wallGeo].forEach(function (g) { if (g) bakeAO(g, 0.30, 0.55, 0.20); });
  var meshes = {};
  if (skinGeo) { meshes.skin = new T.Mesh(skinGeo, MAT.trim); meshes.skin.castShadow = true; }
  if (inGeo) { meshes.inside = new T.Mesh(inGeo, MAT.inside); meshes.inside.castShadow = true; meshes.inside.receiveShadow = true; }
  if (detGeo) { meshes.detail = new T.Mesh(detGeo, MAT.trim); meshes.detail.castShadow = true; meshes.detail.receiveShadow = true; }
  if (wallGeo) { meshes.wall = new T.Mesh(wallGeo, MAT.concrete); meshes.wall.castShadow = true; meshes.wall.receiveShadow = true; }
  if (lightGeo) { meshes.light = new T.Mesh(lightGeo, MAT.lit); }
  var glowGeo = tw.glow.build();
  if (glowGeo) { meshes.glow = new T.Mesh(glowGeo, MAT.glow); meshes.glow.renderOrder = 2; }
  Object.keys(meshes).forEach(function (k) { group.add(meshes[k]); });

  var mullMeshes = [];
  ['px', 'nx', 'pz', 'nz'].forEach(function (k) {
    var g = tw.mull[k].build();
    if (!g) return;
    bakeAO(g, 0.30, 0.55, 0.20);
    var m = new T.Mesh(g, MAT.trim);
    m.castShadow = true; m.receiveShadow = true;
    m.userData.face = k;
    mullMeshes.push(m);
    group.add(m);
  });

  // ---- the glass: four faces, the two facing the camera come away
  var glassMeshes = [], glassSheen = [];
  ['pz', 'nz', 'px', 'nx'].forEach(function (k) {
    var g = new T.PlaneGeometry(
      (k === 'pz' || k === 'nz') ? tower.w : tower.d,
      tower.top - 2 * STOREY
    );
    var m = new T.Mesh(g, MAT.glass);
    var y = 2 * STOREY + (tower.top - 2 * STOREY) / 2;
    if (k === 'pz') { m.position.set(tower.cx, y, tower.cz + tower.d / 2); }
    if (k === 'nz') { m.position.set(tower.cx, y, tower.cz - tower.d / 2); m.rotation.y = Math.PI; }
    if (k === 'px') { m.position.set(tower.cx + tower.w / 2, y, tower.cz); m.rotation.y = Math.PI / 2; }
    if (k === 'nx') { m.position.set(tower.cx - tower.w / 2, y, tower.cz); m.rotation.y = -Math.PI / 2; }
    m.renderOrder = 3;
    m.userData.face = k;
    glassMeshes.push(m);
    group.add(m);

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
    group.add(sh);
  });

  group.add(world);

  var lights = null;
  if (opts.lights !== false) {
    lights = buildLightRig(opts);
    group.add(lights);
  }
  if (scene) scene.add(group);

  // the cut: drop the two glass faces nearest the camera, so the eye goes in
  function cut(cam) {
    var c = cam || camera;
    if (!c) return;
    var dx = c.position.x - tower.cx, dz = c.position.z - tower.cz;
    // ONE face comes away, the wall the camera is most squarely in front of.
    // Taking two leaves a corner open and the tower reads as a rack of trays;
    // one cut reads as a solid building that has been sliced.
    var cutFace = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'px' : 'nx')
                                              : (dz > 0 ? 'pz' : 'nz');
    var hide = function (f) { return f === cutFace; };
    glassMeshes.forEach(function (m) { m.visible = !hide(m.userData.face); });
    glassSheen.forEach(function (m) { m.visible = !hide(m.userData.face); });
    mullMeshes.forEach(function (m) { m.visible = !hide(m.userData.face); });
  }
  cut(camera);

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
    if (MAT.glassSheen) MAT.glassSheen.opacity = 0.40 + 0.16 * elev;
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

  var api;
  var shadowsOn = true;
  return {
    version: '1.1',
    hour: function () { return hourNow; },
    setHour: setHour,
    group: group,
    tower: { id: tower.id, cx: tower.cx, cz: tower.cz, w: tower.w, d: tower.d, top: tower.top, floors: towerSpec.floors },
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
    fog: { near: 30, far: 160 },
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
