/* Operations City — renderer.
   Step 1: iso ground plane, camera fit, state readout.
   Everything is drawn in code; no images. */
(function () {
  'use strict';

  // ---------------------------------------------------------------- geometry
  var TW = 60, TH = 30;                 // iso tile size in world px
  var COLS = 3, ROWS = 4;
  var PLOT = 3.9, ROAD = 1.05, MARGIN = 1.15;
  var W = COLS * PLOT + (COLS - 1) * ROAD;   // plate size in tiles
  var H = ROWS * PLOT + (ROWS - 1) * ROAD;
  var MAX_H = 200;                      // tallest building, for camera fit

  var PAL = {
    void: '#f3e8d6',
    skyTop: '#f7efe1',
    skyBottom: '#ecdcc4',
    earth: '#c9b393',
    earthEdge: '#a8906f',
    plate: '#efe2cb',
    plateEdge: 'rgba(120,92,58,.28)',
    plot: '#f6ecd9',
    plotEdge: 'rgba(120,92,58,.20)',
    grid: 'rgba(140,110,72,.13)',
    road: '#ded0b6',
    roadEdge: 'rgba(120,92,58,.18)',
    dash: 'rgba(255,252,244,.85)',
    verge: '#e7dcc4'
  };

  function iso(x, y, z) { return [(x - y) * TW / 2, (x + y) * TH / 2 - (z || 0)]; }

  var canvas = document.getElementById('city');
  var ctx = canvas.getContext('2d', { alpha: false });
  var stage = document.getElementById('stage');
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var vw = 0, vh = 0;

  var cam = { scale: 1, ox: 0, oy: 0 };

  function cityTop() {
    var t = 60;
    for (var i = 0; i < BUILDINGS.length; i++) { var b = BUILDINGS[i]; t = Math.max(t, (b.base || 0) + b.h + (b.founder ? 64 : 34)); }
    return t;
  }

  function worldBBox() {
    // screen-space bounds of the plate plus height headroom
    var x0 = -H * TW / 2, x1 = W * TW / 2;
    var y0 = -(cityTop() + 30), y1 = (W + H) * TH / 2;
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }

  function fit() {
    var bb = worldBBox();
    var padX = 10, padY = 10;
    var sx = (vw - padX * 2) / (bb.x1 - bb.x0);
    var sy = (vh - padY * 2) / (bb.y1 - bb.y0);
    var s = Math.min(sx, sy) * 1.20;
    cam.scale = s;
    cam.ox = (vw - (bb.x1 - bb.x0) * s) / 2 - bb.x0 * s;
    cam.oy = (vh - (bb.y1 - bb.y0) * s) / 2 - bb.y0 * s;
    groundCache = null;
  }

  function sx(x, y, z) { var p = iso(x, y, z); return [p[0] * cam.scale + cam.ox, p[1] * cam.scale + cam.oy]; }

  // ------------------------------------------------------------------ ground
  var groundCache = null, groundKey = '';

  function poly(c, pts, fill, stroke, lw) {
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 1; c.stroke(); }
  }

  function rectTiles(x, y, w, h) {
    return [iso(x, y), iso(x + w, y), iso(x + w, y + h), iso(x, y + h)];
  }

  function plotOrigin(i, j) { return [i * (PLOT + ROAD), j * (PLOT + ROAD)]; }

  function drawGround(c) {
    var m = MARGIN;
    // drop shadow under the whole plate
    c.save();
    c.translate(0, 9 * cam.scale);
    poly(c, rectTiles(-m, -m, W + 2 * m, H + 2 * m), 'rgba(120,92,58,.28)');
    c.restore();

    // extruded earth edge under the slab (front two faces)
    var E = 0.34;
    poly(c, [iso(W + m, -m), iso(W + m, H + m), iso(W + m, H + m, -E * 30), iso(W + m, -m, -E * 30)], PAL.earth);
    poly(c, [iso(-m, H + m), iso(W + m, H + m), iso(W + m, H + m, -E * 30), iso(-m, H + m, -E * 30)], PAL.earthEdge);
    // plate
    poly(c, rectTiles(-m, -m, W + 2 * m, H + 2 * m), PAL.plate, PAL.plateEdge, 1);
    // verge inside the plate edge
    poly(c, rectTiles(-m + .16, -m + .16, W + 2 * m - .32, H + 2 * m - .32), PAL.verge);

    // plots
    for (var i = 0; i < COLS; i++) {
      for (var j = 0; j < ROWS; j++) {
        var o = plotOrigin(i, j);
        poly(c, rectTiles(o[0], o[1], PLOT, PLOT), PAL.plot, PAL.plotEdge, 1);
        // inner tile grid
        c.save();
        c.beginPath();
        var p0 = iso(o[0], o[1]), p1 = iso(o[0] + PLOT, o[1]), p2 = iso(o[0] + PLOT, o[1] + PLOT), p3 = iso(o[0], o[1] + PLOT);
        c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]); c.lineTo(p2[0], p2[1]); c.lineTo(p3[0], p3[1]); c.closePath();
        c.clip();
        c.strokeStyle = PAL.grid; c.lineWidth = 1;
        for (var g = 0.9; g < PLOT; g += 0.9) {
          var a = iso(o[0] + g, o[1]), b = iso(o[0] + g, o[1] + PLOT);
          c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke();
          var d = iso(o[0], o[1] + g), e = iso(o[0] + PLOT, o[1] + g);
          c.beginPath(); c.moveTo(d[0], d[1]); c.lineTo(e[0], e[1]); c.stroke();
        }
        c.restore();
      }
    }

    // building shadows and light pools sit on the ground layer
    for (var bi = 0; bi < BUILDINGS.length; bi++) buildingGround(c, BUILDINGS[bi]);

    // roads between plots
    for (var k = 1; k < COLS; k++) {
      var rx = k * PLOT + (k - 1) * ROAD;
      poly(c, rectTiles(rx, -MARGIN, ROAD, H + 2 * MARGIN), PAL.road);
      c.save(); c.setLineDash([6, 7]);
      var r0 = iso(rx + ROAD / 2, -MARGIN + .1), r1 = iso(rx + ROAD / 2, H + MARGIN - .1);
      c.strokeStyle = PAL.dash; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(r0[0], r0[1]); c.lineTo(r1[0], r1[1]); c.stroke();
      c.restore();
    }
    for (var l = 1; l < ROWS; l++) {
      var ry = l * PLOT + (l - 1) * ROAD;
      poly(c, rectTiles(-MARGIN, ry, W + 2 * MARGIN, ROAD), PAL.road);
      c.save(); c.setLineDash([6, 7]);
      var q0 = iso(-MARGIN + .1, ry + ROAD / 2), q1 = iso(W + MARGIN - .1, ry + ROAD / 2);
      c.strokeStyle = PAL.dash; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(q0[0], q0[1]); c.lineTo(q1[0], q1[1]); c.stroke();
      c.restore();
    }
  }

  function ensureGround() {
    var key = cam.scale.toFixed(4) + '|' + vw + 'x' + vh + '|' + dpr;
    if (groundKey === key && groundCache) return;
    groundKey = key;
    groundCache = document.createElement('canvas');
    groundCache.width = Math.max(1, Math.round(vw * dpr));
    groundCache.height = Math.max(1, Math.round(vh * dpr));
    var c = groundCache.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.translate(cam.ox, cam.oy);
    c.scale(cam.scale, cam.scale);
    drawGround(c);
  }

  // ---------------------------------------------------------------- buildings
  // Buildings are data. A new desk is one more entry: plot, footprint, height,
  // roof prop. Nothing is drawn by hand per building.
  var ACCENT = {
    head:'#c9762f', research:'#2f8a86', production:'#c05a44', publishing:'#3f6fae',
    community:'#b5557f', learning:'#7a58a8', testing:'#4f8a52', infra:'#4a5f86',
    sales:'#a87c1f', analysis:'#1f6f8b'
  };
  var BUILDINGS = [
    { id:'head', plot:[0,0], ox:0.12, oy:0.12, w:2.85, d:2.85, h:124, roof:'tank', body:'#d9a05b' },
    { id:'research', plot:[1,0], ox:0.20, oy:0.20, w:2.60, d:2.60, h:88, roof:'ac', body:'#93b3aa' },
    { id:'learning', plot:[2,0], ox:0.18, oy:0.18, w:2.70, d:2.70, h:106, roof:'garden', body:'#b996c2' },
    { id:'production', plot:[0,1], ox:0.10, oy:0.10, w:3.05, d:2.95, h:96, roof:'vents', body:'#cf8a6c' },
    { id:'analysis', plot:[2,2], ox:0.25, oy:0.25, w:2.90, d:2.90, h:176, base:18, roof:'antenna', body:'#e0cba6', founder:true },
    { id:'publishing', plot:[2,1], ox:0.28, oy:0.28, w:2.40, d:2.40, h:112, roof:'dish', body:'#96a9c6' },
    { id:'testing', plot:[1,1], ox:0.30, oy:0.30, w:2.35, d:2.35, h:84, roof:'ac', body:'#9dbb92' },
    { id:'community', plot:[0,2], ox:0.34, oy:0.34, w:2.25, d:2.25, h:76, roof:'garden', body:'#d59db2' },
    { id:'sales', plot:[1,2], ox:0.30, oy:0.30, w:2.45, d:2.45, h:94, roof:'tank', body:'#dcb96a' },
    { id:'infra', plot:[1,3], ox:0.26, oy:0.26, w:2.70, d:2.70, h:138, roof:'dish', body:'#a3aabc' }
  ];

  function h32(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rnd(seed) { var x = h32(seed); return function () { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
  function shade(hex, amt) {
    var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    function f(v) { return Math.max(0, Math.min(255, Math.round(amt > 0 ? v + (255 - v) * amt : v * (1 + amt)))); }
    return 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')';
  }
  function rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }

  function isoBox(c, x, y, w, d, z0, h, col) {
    poly(c, [iso(x, y + d, z0), iso(x + w, y + d, z0), iso(x + w, y + d, z0 + h), iso(x, y + d, z0 + h)], shade(col, -0.32), 'rgba(92,64,36,.30)', 1);
    poly(c, [iso(x + w, y, z0), iso(x + w, y + d, z0), iso(x + w, y + d, z0 + h), iso(x + w, y, z0 + h)], shade(col, -0.10), 'rgba(92,64,36,.30)', 1);
    poly(c, [iso(x, y, z0 + h), iso(x + w, y, z0 + h), iso(x + w, y + d, z0 + h), iso(x, y + d, z0 + h)], shade(col, 0.34), 'rgba(92,64,36,.22)', 1);
  }

  // window grid on one face; side 'x' = right face, 'y' = left face
  function windows(c, b, side, x0, y0, len, z0, zTop, key, zb) {
    var r = rnd(b.id + side + key);
    var cols = Math.max(1, Math.round(len / 0.58));
    var floors = Math.max(2, Math.floor((zTop - z0) / 24));
    var fh = (zTop - z0) / floors;
    var ww = 0.34, wh = Math.min(15, fh * 0.56);
    for (var f = 0; f < floors; f++) {
      var z = zb + z0 + f * fh + fh * 0.26;
      for (var i = 0; i < cols; i++) {
        var u = (i + 0.5) * (len / cols) - ww / 2;
        var lit = r() < 0.46;
        var q;
        if (side === 'x') q = [iso(x0, y0 + u, z), iso(x0, y0 + u + ww, z), iso(x0, y0 + u + ww, z + wh), iso(x0, y0 + u, z + wh)];
        else q = [iso(x0 + u, y0, z), iso(x0 + u + ww, y0, z), iso(x0 + u + ww, y0, z + wh), iso(x0 + u, y0, z + wh)];
        if (lit) {
          var mx = (q[0][0] + q[2][0]) / 2, my = (q[0][1] + q[2][1]) / 2;
          var glow = q.map(function (pt) { return [mx + (pt[0] - mx) * 1.9, my + (pt[1] - my) * 1.9]; });
          poly(c, glow, 'rgba(255,214,140,.16)');
          poly(c, q, f % 3 === 0 ? '#fff3d6' : '#f8e6c2');
        } else {
          poly(c, q, side === 'x' ? 'rgba(120,92,62,.30)' : 'rgba(104,78,52,.38)');
        }
      }
    }
  }

  function roofProp(c, b, accent, zb) {
    var cx = b.x + b.w / 2, cy = b.y + b.d / 2, z = zb + b.h;
    if (b.roof === 'tank') {
      var tx = b.x + b.w * 0.70, ty = b.y + b.d * 0.30;
      isoBox(c, tx - 0.24, ty - 0.24, 0.48, 0.48, z, 14, '#b5a184');
      var t0 = iso(tx, ty, z + 14);
      c.beginPath(); c.ellipse(t0[0], t0[1], 0.24 * TW / 2, 0.24 * TH / 2, 0, 0, 7); c.fillStyle = '#cdbb9c'; c.fill();
      isoBox(c, b.x + 0.45, b.y + b.d - 0.9, 0.5, 0.42, z, 7, '#a8967c');
    } else if (b.roof === 'ac') {
      isoBox(c, b.x + 0.42, b.y + 0.42, 0.6, 0.5, z, 9, '#ab9878');
      isoBox(c, b.x + b.w - 1.05, b.y + b.d - 0.8, 0.5, 0.42, z, 6, '#ab9878');
      isoBox(c, b.x + b.w - 1.15, b.y + 0.5, 0.36, 0.36, z, 5, '#bda98a');
    } else if (b.roof === 'antenna') {
      var m = iso(cx, cy, z);
      c.strokeStyle = '#8a7357'; c.lineWidth = 1.3;
      c.beginPath(); c.moveTo(m[0], m[1]); c.lineTo(m[0], m[1] - 34); c.stroke();
      c.beginPath(); c.arc(m[0], m[1] - 34, 2.2, 0, 7); c.fillStyle = '#ff8f7a'; c.fill();
      c.beginPath(); c.arc(m[0], m[1] - 34, 5.5, 0, 7); c.fillStyle = 'rgba(255,143,122,.22)'; c.fill();
      isoBox(c, b.x + 0.5, b.y + b.d - 1.0, 0.55, 0.45, z, 8, '#ab9878');
    } else if (b.roof === 'dish') {
      var d = iso(cx + 0.5, cy - 0.5, z + 8);
      c.beginPath(); c.ellipse(d[0], d[1], 0.46 * TW / 2, 0.36 * TH / 2, -0.55, 0, 7);
      c.fillStyle = '#b3a084'; c.fill(); c.strokeStyle = '#c6b294'; c.lineWidth = 1; c.stroke();
      isoBox(c, b.x + 0.45, b.y + b.d - 0.85, 0.45, 0.38, z, 6, '#ab9878');
    } else if (b.roof === 'garden') {
      poly(c, [iso(b.x + 0.28, b.y + 0.28, z + 1), iso(b.x + b.w - 0.28, b.y + 0.28, z + 1),
               iso(b.x + b.w - 0.28, b.y + b.d - 0.28, z + 1), iso(b.x + 0.28, b.y + b.d - 0.28, z + 1)], '#8aa06f');
      var r = rnd(b.id + 'g');
      for (var i = 0; i < 5; i++) {
        var px = b.x + 0.6 + r() * (b.w - 1.2), py = b.y + 0.6 + r() * (b.d - 1.2);
        var s0 = iso(px, py, z + 2);
        c.beginPath(); c.arc(s0[0], s0[1] - 4, 4.8, 0, 7); c.fillStyle = '#6f8f63'; c.fill();
      }
    } else if (b.roof === 'vents') {
      for (var v = 0; v < 3; v++) isoBox(c, b.x + 0.5 + v * 0.72, b.y + b.d * 0.55, 0.34, 0.34, z, 8, '#a89678');
    }
    // parapet lip
    poly(c, [iso(b.x, b.y, z + 2.5), iso(b.x + b.w, b.y, z + 2.5), iso(b.x + b.w, b.y + b.d, z + 2.5), iso(b.x, b.y + b.d, z + 2.5)],
      'rgba(0,0,0,0)', rgba(accent, 0.45), 1.4);
  }

  function drawBuilding(c, b) {
    var accent = ACCENT[b.id] || '#f5d12c';
    var body = b.body || '#3a374f';
    var zb = b.base || 0;
    if (zb) isoBox(c, b.x - 0.34, b.y - 0.34, b.w + 0.68, b.d + 0.68, 0, zb, '#cdb996');
    // stone base course, drawn before the body so its top face never shows through
    isoBox(c, b.x - 0.12, b.y - 0.12, b.w + 0.24, b.d + 0.24, zb - 3, 8, '#cbb693');
    isoBox(c, b.x - 0.06, b.y - 0.06, b.w + 0.12, b.d + 0.12, zb + 4, 12, '#c2ad8c');
    isoBox(c, b.x, b.y, b.w, b.d, zb + 5, b.h - 5, body);
    // entrance, on the right face
    var ey = b.y + b.d * 0.5;
    poly(c, [iso(b.x + b.w + 0.002, ey - 0.30, zb + 4), iso(b.x + b.w + 0.002, ey + 0.30, zb + 4),
             iso(b.x + b.w + 0.002, ey + 0.30, zb + 21), iso(b.x + b.w + 0.002, ey - 0.30, zb + 21)], '#fff8ea');
    poly(c, [iso(b.x + b.w + 0.002, ey - 0.34, zb + 21), iso(b.x + b.w + 0.002, ey + 0.34, zb + 21),
             iso(b.x + b.w + 0.002, ey + 0.34, zb + 24), iso(b.x + b.w + 0.002, ey - 0.34, zb + 24)], rgba(accent, 0.9));
    windows(c, b, 'x', b.x + b.w, b.y + 0.16, b.d - 0.32, 24, b.h - 16, 'w', zb);
    windows(c, b, 'y', b.x + 0.16, b.y + b.d, b.w - 0.32, 24, b.h - 16, 'v', zb);
    // sign band
    poly(c, [iso(b.x + b.w + 0.002, b.y + 0.26, zb + b.h - 13), iso(b.x + b.w + 0.002, b.y + b.d - 0.26, zb + b.h - 13),
             iso(b.x + b.w + 0.002, b.y + b.d - 0.26, zb + b.h - 5), iso(b.x + b.w + 0.002, b.y + 0.26, zb + b.h - 5)], rgba(accent, 0.92));
    if (b.founder) founderRoom(c, b, zb);
    roofProp(c, b, accent, zb);
  }

  // The founder's room: a lit glass floor on the top of the tallest building.
  function founderRoom(c, b, zb) {
    var z = zb + b.h;
    isoBox(c, b.x + 0.12, b.y + 0.12, b.w - 0.24, b.d - 0.24, z, 9, '#cdb894');
    var gx = b.x + 0.34, gy = b.y + 0.34, gw = b.w - 0.68, gd = b.d - 0.68, gh = 30;
    // warm halo behind the glass
    var mid = iso(gx + gw / 2, gy + gd / 2, z + 9 + gh / 2);
    var rad = gw * TW * 0.55;
    var gl = c.createRadialGradient(mid[0], mid[1], 2, mid[0], mid[1], rad);
    gl.addColorStop(0, 'rgba(255,226,150,.55)');
    gl.addColorStop(1, 'rgba(255,226,150,0)');
    c.fillStyle = gl;
    c.beginPath(); c.ellipse(mid[0], mid[1], rad, rad * 0.62, 0, 0, 7); c.fill();
    // glass box
    poly(c, [iso(gx, gy + gd, z + 9), iso(gx + gw, gy + gd, z + 9), iso(gx + gw, gy + gd, z + 9 + gh), iso(gx, gy + gd, z + 9 + gh)], 'rgba(255,232,178,.92)');
    poly(c, [iso(gx + gw, gy, z + 9), iso(gx + gw, gy + gd, z + 9), iso(gx + gw, gy + gd, z + 9 + gh), iso(gx + gw, gy, z + 9 + gh)], 'rgba(255,240,199,.96)');
    // mullions
    c.strokeStyle = 'rgba(150,112,64,.55)'; c.lineWidth = 1;
    var n = 4;
    for (var i = 1; i < n; i++) {
      var u = gy + (gd / n) * i, v = gx + (gw / n) * i;
      var a1 = iso(gx + gw, u, z + 9), a2 = iso(gx + gw, u, z + 9 + gh);
      c.beginPath(); c.moveTo(a1[0], a1[1]); c.lineTo(a2[0], a2[1]); c.stroke();
      var b1 = iso(v, gy + gd, z + 9), b2 = iso(v, gy + gd, z + 9 + gh);
      c.beginPath(); c.moveTo(b1[0], b1[1]); c.lineTo(b2[0], b2[1]); c.stroke();
    }
    // cap and beacon
    isoBox(c, gx - 0.04, gy - 0.04, gw + 0.08, gd + 0.08, z + 9 + gh, 5, '#c9b48f');
    var m = iso(b.x + b.w / 2, b.y + b.d / 2, z + 9 + gh + 5);
    c.strokeStyle = '#a08a68'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(m[0], m[1]); c.lineTo(m[0], m[1] - 16); c.stroke();
    c.beginPath(); c.arc(m[0], m[1] - 16, 2.4, 0, 7); c.fillStyle = '#ffc857'; c.fill();
    c.beginPath(); c.arc(m[0], m[1] - 16, 6.5, 0, 7); c.fillStyle = 'rgba(255,200,87,.28)'; c.fill();
  }

  function placeBuilding(b) {
    var o = plotOrigin(b.plot[0], b.plot[1]);
    b.x = o[0] + (b.ox || 0.3); b.y = o[1] + (b.oy || 0.3);
    return b;
  }
  BUILDINGS.forEach(placeBuilding);

  // Ground contact: soft shadow plus the light each building throws on its apron.
  function buildingGround(c, b) {
    var o = 0.5, zb = b.base || 0;
    for (var k = 4; k >= 1; k--) {
      var e = k * 0.14;
      poly(c, rectTiles(b.x - o - e, b.y - o - e, b.w + 2 * (o + e), b.d + 2 * (o + e)), 'rgba(96,70,40,.10)');
    }
    var accent = ACCENT[b.id] || '#f5d12c';
    var p = iso(b.x + b.w / 2, b.y + b.d / 2 + 0.55, 0);
    var rad = (b.w + b.d) * TW * 0.34;
    var g = c.createRadialGradient(p[0], p[1], 2, p[0], p[1], rad);
    g.addColorStop(0, rgba(accent, 0.10));
    g.addColorStop(0.55, rgba(accent, 0.03));
    g.addColorStop(1, rgba(accent, 0));
    c.fillStyle = g;
    c.beginPath(); c.ellipse(p[0], p[1], rad, rad * 0.5, 0, 0, 7); c.fill();
  }

  function buildingSprite(b) {
    var key = b.id + '|' + cam.scale.toFixed(4) + '|' + dpr;
    if (b._k === key) return b._s;
    var pts = [iso(b.x - 0.4, b.y - 0.4, (b.base || 0) + b.h + 70), iso(b.x + b.w + 0.4, b.y - 0.4, (b.base || 0) + b.h + 70),
               iso(b.x + b.w + 0.4, b.y + b.d + 0.4, (b.base || 0) + b.h + 70), iso(b.x - 0.4, b.y + b.d + 0.4, (b.base || 0) + b.h + 70),
               iso(b.x - 0.4, b.y - 0.4, -6), iso(b.x + b.w + 0.4, b.y + b.d + 0.4, -6)];
    var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    pts.forEach(function (p) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); });
    var s = cam.scale * dpr, pad = 2;
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.ceil((maxX - minX) * s) + pad * 2);
    cv.height = Math.max(1, Math.ceil((maxY - minY) * s) + pad * 2);
    var c2 = cv.getContext('2d');
    c2.setTransform(s, 0, 0, s, -minX * s + pad, -minY * s + pad);
    drawBuilding(c2, b);
    b._s = cv; b._k = key; b._bx = minX; b._by = minY; b._pad = pad;
    return cv;
  }

  // ------------------------------------------------------------------- frame
  var LABELS = {
    head:'HEAD OFFICE', research:'RESEARCH', production:'PRODUCTION', publishing:'PUBLISHING',
    community:'COMMUNITY', learning:'LEARNING', testing:'TESTING', infra:'INFRASTRUCTURE',
    sales:'SALES', analysis:'ANALYSIS'
  };

  function drawLabels() {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var size = Math.max(8.5, Math.min(11.5, 9.5 * Math.sqrt(cam.scale)));
    ctx.font = '600 ' + size.toFixed(1) + 'px Inter, -apple-system, "Segoe UI", Roboto, sans-serif';
    for (var i = 0; i < BUILDINGS.length; i++) {
      var b = BUILDINGS[i];
      var p = iso(b.x + b.w / 2 + 0.30, b.y + b.d + 0.86, 0);
      var X = p[0] * cam.scale + cam.ox, Y = p[1] * cam.scale + cam.oy;
      var txt = LABELS[b.id] || '';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255,250,240,.92)';
      ctx.strokeText(txt, X, Y);
      ctx.fillStyle = 'rgba(74,52,30,.92)';
      ctx.fillText(txt, X, Y);
    }
    ctx.restore();
  }

  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    var g = ctx.createLinearGradient(0, 0, 0, canvas.height);
    g.addColorStop(0, PAL.skyTop); g.addColorStop(1, PAL.skyBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ensureGround();
    ctx.drawImage(groundCache, 0, 0);

    // entities, painted back to front
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var ents = BUILDINGS.map(function (b) {
      return { d: (b.x + b.w) + (b.y + b.d), b: b };
    }).sort(function (p, q) { return p.d - q.d; });
    for (var i = 0; i < ents.length; i++) {
      var b = ents[i].b, sp = buildingSprite(b);
      ctx.drawImage(sp, (b._bx * cam.scale + cam.ox) - b._pad / dpr, (b._by * cam.scale + cam.oy) - b._pad / dpr, sp.width / dpr, sp.height / dpr);
    }
    drawLabels();
  }

  function loop() { render(); requestAnimationFrame(loop); }

  // ------------------------------------------------------------------ resize
  function resize() {
    var r = stage.getBoundingClientRect();
    vw = Math.max(1, r.width); vh = Math.max(1, r.height);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    canvas.style.width = vw + 'px';
    canvas.style.height = vh + 'px';
    fit();
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 250); });
  document.getElementById('zoomBtn').addEventListener('click', function () { resize(); });

  // ------------------------------------------------------------------- state
  var state = null, stateAge = 0;

  function fmtClock(d) {
    var h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  function agoText(min) {
    if (min < 1) return 'just now';
    if (min < 60) return min + ' min ago';
    var h = Math.floor(min / 60);
    return h + (h === 1 ? ' hr ago' : ' hrs ago');
  }

  function paintLegend() {
    var el = document.getElementById('legend');
    if (!state || !state.companies) { el.innerHTML = ''; return; }
    el.innerHTML = state.companies.map(function (c) {
      var hue = { head:'#c9762f', research:'#2f8a86', production:'#c05a44', publishing:'#3f6fae',
        community:'#b5557f', learning:'#7a58a8', testing:'#4f8a52', infra:'#4a5f86',
        sales:'#a87c1f', analysis:'#1f6f8b' }[c.id] || '#8a7357';
      return '<span class="lg"><i style="background:' + hue + '"></i>' + c.name +
             '<b>' + c.workers + '</b></span>';
    }).join('');
  }

  function paintHud() {
    var dot = document.getElementById('liveDot');
    if (!state) {
      document.getElementById('hudSub').textContent = 'live state unavailable';
      document.getElementById('hudAge').textContent = 'no data';
      dot.className = 'dot dead';
      return;
    }
    var t = state.totals || {};
    document.getElementById('hudSub').textContent =
      (t.workers || 0) + ' workers · ' + (state.companies || []).length + ' companies';
    document.getElementById('hudAge').textContent = agoText(stateAge);
    dot.className = 'dot' + (stateAge > 150 ? ' dead' : stateAge > 35 ? ' stale' : '');
    ['working', 'waiting', 'idle', 'blocked'].forEach(function (k) {
      var el = document.querySelector('.pill[data-k=' + k + '] b');
      if (el) el.textContent = (t[k] || 0);
    });
    paintLegend();
    var banner = document.getElementById('banner');
    if (stateAge > 180) {
      banner.hidden = false;
      banner.textContent = 'This view has not refreshed in ' + agoText(stateAge) + '. The city below may be out of date.';
    } else { banner.hidden = true; }
  }

  function load() {
    fetch('state.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) {
        state = j;
        stateAge = Math.max(0, Math.round((Date.now() - new Date(j.generated_at).getTime()) / 60000));
        paintHud();
        document.getElementById('hudClock').textContent = fmtClock(new Date(j.generated_at));
      })
      .catch(function () { state = null; paintHud(); });
  }

  setInterval(function () {
    if (!state) return;
    stateAge = Math.max(0, Math.round((Date.now() - new Date(state.generated_at).getTime()) / 60000));
    paintHud();
  }, 20000);

  document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });

  window.__city = { BUILDINGS: BUILDINGS, cam: cam, iso: iso };
  resize();
  load();
  loop();
})();
