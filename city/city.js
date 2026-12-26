/* Operations City — renderer.
   Step 1: iso ground plane, camera fit, state readout.
   Everything is drawn in code; no images. */
(function () {
  'use strict';

  // ---------------------------------------------------------------- geometry
  var TW = 60, TH = 39;                 // iso tile size in world px
  var CONCEPT = /[?&]concept=1/.test(location.search);   // concept render: a bigger plate, nothing else changes
  var COLS = 3, ROWS = CONCEPT ? 7 : 4;
  var PLOT = 3.9, ROAD = 1.05, MARGIN = 1.15;
  var W = COLS * PLOT + (COLS - 1) * ROAD;   // plate size in tiles
  var H = ROWS * PLOT + (ROWS - 1) * ROAD;
  var MAX_H = 200;                      // tallest building, for camera fit

  var PAL = {
    void: '#f3e8d6',
    skyTop: '#f7efe1',
    skyBottom: '#ecdcc4',
    earth: '#a58c68',
    earthEdge: '#836a4b',
    plate: '#c9c4a2',
    plateEdge: 'rgba(74,56,34,.34)',
    plot: '#e6d9bd',
    plotEdge: 'rgba(96,72,44,.26)',
    grid: 'rgba(120,94,60,.18)',
    road: '#96836a',
    roadEdge: 'rgba(62,46,28,.40)',
    dash: 'rgba(255,251,240,.80)',
    verge: '#d6c9a8',
    kerb: '#efe6d0'
  };

  // Tilt on X: drag down tips the plate toward the viewer (more map from above),
  // drag up brings you down to street level. Both axes come out of one pair of
  // factors so every drawing, sprite and hit test follows for free.
  var TILT_F = 1, TILT_Z = 1;
  function iso(x, y, z) { return [(x - y) * TW / 2, (x + y) * TH / 2 * TILT_F - (z || 0) * TILT_Z]; }
  function setTilt(t) {
    TILT_F = 1 + Math.sin(t) * 0.78;
    TILT_Z = 1 / TILT_F;
  }

  var canvas = document.getElementById('city');
  var ctx = canvas.getContext('2d', { alpha: false });
  var stage = document.getElementById('stage');
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var vw = 0, vh = 0;

  var cam = { scale: 1, ox: 0, oy: 0, px: 0, py: 0 };
  var ROT = 0, TILT = 0, ZOOM = 1;      // yaw, X tilt, pinch zoom multiplier

  function rotPt(X, Y) {
    if (!ROT) return [X, Y];
    var dx = X - cam.px, dy = Y - cam.py, c = Math.cos(ROT), sn = Math.sin(ROT);
    return [cam.px + dx * c - dy * sn, cam.py + dx * sn + dy * c];
  }
  function unrotPt(X, Y) {
    if (!ROT) return [X, Y];
    var dx = X - cam.px, dy = Y - cam.py, c = Math.cos(-ROT), sn = Math.sin(-ROT);
    return [cam.px + dx * c - dy * sn, cam.py + dx * sn + dy * c];
  }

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

  function sceneBBox() {
    var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    function add(x, y, z) {
      var p = iso(x, y, z);
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[1] > maxY) maxY = p[1];
    }
    var m = MARGIN;
    add(-m, -m, 0); add(W + m, -m, 0); add(-m, H + m, 0); add(W + m, H + m, 0);
    for (var i = 0; i < BUILDINGS.length; i++) {
      var b = BUILDINGS[i];
      var top = (b.base || 0) + b.h + (b.founder ? 66 : 30);
      var xs = [b.x, b.x + b.w], ys = [b.y, b.y + b.d];
      for (var k = 0; k < 4; k++) { add(xs[k & 1], ys[k >> 1], 0); add(xs[k & 1], ys[k >> 1], top); }
    }
    return { x0: minX, y0: minY, x1: maxX, y1: maxY };
  }

  function sheetInset() {
    if (vw >= 700) return 0;
    var el = document.getElementById('sheet');
    if (!el || el.hidden) return 0;
    var h = el.getBoundingClientRect().height;
    return h > 0 ? h + 10 : 0;
  }

  // scale is measured with the plate at rest, so tilting or turning never resizes
  // the city: it crops instead
  function restBBox() {
    var f = TILT_F, z = TILT_Z;
    TILT_F = 1; TILT_Z = 1;
    var bb = sceneBBox();
    TILT_F = f; TILT_Z = z;
    return bb;
  }

  function fit() {
    var bb = restBBox();
    var padX = vw < 700 ? 6 : 16, padT = vw < 700 ? 96 : 66, padB = (vw < 700 ? 16 : 24) + sheetInset();
    var availW = Math.max(80, vw - padX * 2), availH = Math.max(80, vh - padT - padB);
    var bw = bb.x1 - bb.x0, bh = bb.y1 - bb.y0;
    // scale is set by the unrotated fit: spinning the diorama must not shrink the
    // city, so the plate's far corners crop instead. On a phone the plate is wider
    // than it is tall and the screen is the opposite way round, so 1x fills the
    // frame and runs off the edges - you stand at the table, you don't hold a photo.
    var s = ((vw < 700 && !CONCEPT) ? Math.max(availW / bw, availH / bh) : Math.min(availW / bw, availH / bh)) * ZOOM;

    cam.scale = s;
    cam.ox = padX + (availW - bw * s) / 2 - bb.x0 * s;
    var vAlign = 0.5;
    cam.oy = padT + (availH - bh * s) * vAlign - bb.y0 * s;
    cam.px = cam.ox + (bb.x0 + bw / 2) * s;
    cam.py = cam.oy + (bb.y0 + bh / 2) * s;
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

  function rectTilesPts(x, y, w, d) { return [iso(x, y), iso(x + w, y), iso(x + w, y + d), iso(x, y + d)]; }

  function drawTree(c, tx, ty, seed) {
    var h = h32('tree' + seed);
    var scale = 0.72 + ((h % 40) / 100);
    var base = iso(tx, ty, 0);
    var trunkH = 12 * scale;
    c.fillStyle = '#8a6a45';
    c.fillRect(base[0] - 1.1 * scale, base[1] - trunkH, 2.2 * scale, trunkH);
    var cx = base[0], cy = base[1] - trunkH;
    var r = 8.4 * scale;
    c.beginPath(); c.ellipse(cx, cy + 1.5, r * 1.02, r * 0.5, 0, 0, 7);
    c.fillStyle = 'rgba(58,42,24,.16)'; c.fill();
    var tones = ['#7d8a52', '#6b7a46', '#8e9a5f'];
    for (var k = 0; k < 3; k++) {
      var a = (k / 3) * 6.283 + (h % 17) / 17;
      c.beginPath();
      c.arc(cx + Math.cos(a) * r * 0.42, cy - r * 0.42 + Math.sin(a) * r * 0.26, r * 0.72, 0, 7);
      c.fillStyle = tones[k % 3]; c.fill();
    }
    c.beginPath(); c.arc(cx - r * 0.16, cy - r * 0.72, r * 0.55, 0, 7);
    c.fillStyle = '#9aa769'; c.fill();
  }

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
    // soft edge so the slab fades into the page instead of stopping dead
    for (var fe = 5; fe >= 1; fe--) {
      var ex = fe * 0.55;
      poly(c, rectTiles(-m - ex, -m - ex, W + 2 * m + 2 * ex, H + 2 * m + 2 * ex), 'rgba(243,232,214,.16)');
    }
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

    // kerbs along both sides of every road
    for (var kx = 1; kx < COLS; kx++) {
      var rxk = kx * PLOT + (kx - 1) * ROAD;
      poly(c, rectTiles(rxk - 0.16, -MARGIN, 0.16, H + 2 * MARGIN), PAL.kerb);
      poly(c, rectTiles(rxk + ROAD, -MARGIN, 0.16, H + 2 * MARGIN), PAL.kerb);
    }
    for (var ky = 1; ky < ROWS; ky++) {
      var ryk = ky * PLOT + (ky - 1) * ROAD;
      poly(c, rectTiles(-MARGIN, ryk - 0.16, W + 2 * MARGIN, 0.16), PAL.kerb);
      poly(c, rectTiles(-MARGIN, ryk + ROAD, W + 2 * MARGIN, 0.16), PAL.kerb);
    }

    // building shadows and light pools sit on the ground layer
    for (var bi = 0; bi < BUILDINGS.length; bi++) buildingGround(c, BUILDINGS[bi]);

    // roads between plots
    for (var k = 1; k < COLS; k++) {
      var rx = k * PLOT + (k - 1) * ROAD;
      poly(c, rectTiles(rx, -MARGIN, ROAD, H + 2 * MARGIN), PAL.road);
      poly(c, rectTiles(rx, -MARGIN, 0.06, H + 2 * MARGIN), 'rgba(255,250,240,.55)');
      poly(c, rectTiles(rx + ROAD - 0.06, -MARGIN, 0.06, H + 2 * MARGIN), 'rgba(255,250,240,.55)');
      c.save(); c.setLineDash([6, 7]);
      var r0 = iso(rx + ROAD / 2, -MARGIN + .1), r1 = iso(rx + ROAD / 2, H + MARGIN - .1);
      c.strokeStyle = PAL.dash; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(r0[0], r0[1]); c.lineTo(r1[0], r1[1]); c.stroke();
      c.restore();
    }
    for (var l = 1; l < ROWS; l++) {
      var ry = l * PLOT + (l - 1) * ROAD;
      poly(c, rectTiles(-MARGIN, ry, W + 2 * MARGIN, ROAD), PAL.road);
      poly(c, rectTiles(-MARGIN, ry, W + 2 * MARGIN, 0.06), 'rgba(255,250,240,.55)');
      poly(c, rectTiles(-MARGIN, ry + ROAD - 0.06, W + 2 * MARGIN, 0.06), 'rgba(255,250,240,.55)');
      c.save(); c.setLineDash([6, 7]);
      var q0 = iso(-MARGIN + .1, ry + ROAD / 2), q1 = iso(W + MARGIN - .1, ry + ROAD / 2);
      c.strokeStyle = PAL.dash; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(q0[0], q0[1]); c.lineTo(q1[0], q1[1]); c.stroke();
      c.restore();
    }

    // trees: two park lots, plus a line along the outer verge
    var used = {};
    for (var ub = 0; ub < BUILDINGS.length; ub++) used[BUILDINGS[ub].plot.join(',')] = 1;
    for (var pi2 = 0; pi2 < COLS; pi2++) {
      for (var pj = 0; pj < ROWS; pj++) {
        if (used[pi2 + ',' + pj]) continue;
        var po = plotOrigin(pi2, pj);
        poly(c, rectTiles(po[0] + 0.35, po[1] + 0.35, PLOT - 0.7, PLOT - 0.7), '#b9bd8b', 'rgba(74,56,34,.18)', 1);
        var seeds = [[0.95, 1.0], [2.5, 0.85], [1.1, 2.4], [2.75, 2.5], [1.9, 1.7], [3.05, 1.6]];
        for (var si = 0; si < seeds.length; si++) {
          drawTree(c, po[0] + seeds[si][0], po[1] + seeds[si][1], pi2 * 31 + pj * 7 + si);
        }
      }
    }
    var edge = [];
    for (var t1 = 0.9; t1 < W + MARGIN; t1 += 1.5) edge.push([t1, -MARGIN + 0.55]);
    for (var t2 = 0.9; t2 < H + MARGIN; t2 += 1.6) edge.push([-MARGIN + 0.55, t2]);
    for (var t3 = 0.9; t3 < H + MARGIN; t3 += 1.7) edge.push([W + MARGIN - 0.55, t3]);
    for (var ei = 0; ei < edge.length; ei++) drawTree(c, edge[ei][0], edge[ei][1], ei + 101);
  }

  function ensureGround() {
    var key = cam.scale.toFixed(4) + '|' + vw + 'x' + vh + '|' + dpr + '|' + TILT_F.toFixed(4);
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
  var ACCENT = window.CITY_ACCENT;;
  var BUILDINGS = window.CITY_BUILDINGS;;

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
    // parapet lip, on the top tier only
    var ti = b.tiers ? b.tiers[b.tiers.length - 1][0] : 0;
    poly(c, [iso(b.x + ti, b.y + ti, z + 2.5), iso(b.x + b.w - ti, b.y + ti, z + 2.5),
             iso(b.x + b.w - ti, b.y + b.d - ti, z + 2.5), iso(b.x + ti, b.y + b.d - ti, z + 2.5)],
      'rgba(0,0,0,0)', rgba(accent, 0.40), 1.3);
  }

  function drawBuilding(c, b) {
    if (b.house) { drawHouse(c, b); return; }
    if (b.lot) { drawParking(c, b); return; }
    var accent = ACCENT[b.id] || '#f5d12c';
    var body = b.body || '#3a374f';
    var zb = b.base || 0;
    if (zb) isoBox(c, b.x - 0.34, b.y - 0.34, b.w + 0.68, b.d + 0.68, 0, zb, '#cdb996');
    isoBox(c, b.x - 0.12, b.y - 0.12, b.w + 0.24, b.d + 0.24, zb - 3, 8, '#cbb693');
    isoBox(c, b.x - 0.06, b.y - 0.06, b.w + 0.12, b.d + 0.12, zb + 4, 12, '#c2ad8c');
    // stacked tiers give each company its own silhouette
    var tiers = b.tiers || [[0, 1]];
    var z = zb + 5, total = b.h - 5;
    for (var i = 0; i < tiers.length; i++) {
      var inset = tiers[i][0], h = tiers[i][1] * total;
      var tx = b.x + inset, ty = b.y + inset, tw = b.w - 2 * inset, td = b.d - 2 * inset;
      isoBox(c, tx, ty, tw, td, z, h, body);
      if (i === 0) {
        // entrance, on the right face
        var ey = ty + td * 0.5;
        poly(c, [iso(tx + tw + 0.002, ey - 0.30, zb + 4), iso(tx + tw + 0.002, ey + 0.30, zb + 4),
                 iso(tx + tw + 0.002, ey + 0.30, zb + 21), iso(tx + tw + 0.002, ey - 0.30, zb + 21)], '#fff8ea');
        poly(c, [iso(tx + tw + 0.002, ey - 0.34, zb + 21), iso(tx + tw + 0.002, ey + 0.34, zb + 21),
                 iso(tx + tw + 0.002, ey + 0.34, zb + 24), iso(tx + tw + 0.002, ey - 0.34, zb + 24)], rgba(accent, 0.9));
      }
      var wz0 = Math.max(24, z - zb + 3), wz1 = z - zb + h - 6;
      if (wz1 - wz0 > 12) {
        windows(c, b, 'x', tx + tw, ty + 0.16, td - 0.32, wz0, wz1, 'w' + i, zb);
        windows(c, b, 'y', tx + 0.16, ty + td, tw - 0.32, wz0, wz1, 'v' + i, zb);
      }
      if (i === tiers.length - 1) {
        poly(c, [iso(tx + tw + 0.002, ty + 0.26, z + h - 12), iso(tx + tw + 0.002, ty + td - 0.26, z + h - 12),
                 iso(tx + tw + 0.002, ty + td - 0.26, z + h - 4), iso(tx + tw + 0.002, ty + 0.26, z + h - 4)], rgba(accent, 0.92));
      }
      z += h;
    }
    // per-company landmarks
    if (b.prop === 'chimney') {
      isoBox(c, b.x + 0.30, b.y + 0.30, 0.55, 0.55, z, 42, '#b7a284');
      isoBox(c, b.x + 0.26, b.y + 0.26, 0.63, 0.63, z + 42, 5, '#9d8a6f');
      // loading bay
      poly(c, [iso(b.x + b.w + 0.003, b.y + 0.30, zb + 5), iso(b.x + b.w + 0.003, b.y + 1.55, zb + 5),
               iso(b.x + b.w + 0.003, b.y + 1.55, zb + 22), iso(b.x + b.w + 0.003, b.y + 0.30, zb + 22)], '#5d4a35');
    } else if (b.prop === 'dome') {
      var dc = iso(b.x + b.w / 2, b.y + b.d / 2, z);
      c.beginPath(); c.ellipse(dc[0], dc[1], b.w * TW * 0.36, b.d * TH * 0.42, 0, Math.PI, 0);
      c.fillStyle = 'rgba(214,236,236,.95)'; c.fill();
      c.strokeStyle = 'rgba(120,150,150,.75)'; c.lineWidth = 1; c.stroke();
    } else if (b.prop === 'stack') {
      isoBox(c, b.x + 0.35, b.y + 0.35, 0.9, 0.9, z, 16, '#b9a17c');
      isoBox(c, b.x + 0.50, b.y + 0.50, 0.6, 0.6, z + 16, 12, '#c8b190');
    } else if (b.prop === 'wings') {
      isoBox(c, b.x, b.y + b.d - 0.7, b.w, 0.7, zb + 5, 26, body);
      isoBox(c, b.x + b.w - 0.7, b.y, 0.7, b.d - 0.7, zb + 5, 22, body);
    }
    if (b.crown) {
      var ctop = iso(b.x + b.w / 2, b.y + b.d / 2, z);
      c.strokeStyle = '#b9a17c'; c.lineWidth = 1.6;
      c.beginPath(); c.moveTo(ctop[0], ctop[1]); c.lineTo(ctop[0], ctop[1] - 22); c.stroke();
      c.beginPath(); c.arc(ctop[0], ctop[1] - 22, 1.9, 0, 7); c.fillStyle = rgba(accent, 0.95); c.fill();
    }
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
    if (b.spire) {
      c.strokeStyle = '#b7a184'; c.lineWidth = 2.2;
      c.beginPath(); c.moveTo(m[0], m[1] - 16); c.lineTo(m[0], m[1] - 58); c.stroke();
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(m[0] - 4, m[1] - 34); c.lineTo(m[0] + 4, m[1] - 34); c.stroke();
    }
  }

  function placeBuilding(b) {
    var o = plotOrigin(b.plot[0], b.plot[1]);
    b.x = o[0] + (b.ox || 0.3); b.y = o[1] + (b.oy || 0.3);
    return b;
  }
  BUILDINGS.forEach(placeBuilding);

  // ---- concept-only district: homes and parking, drawn for the finished-city picture
  var HOME_MODELS = {
    manor:   { wall: '#f2e6cb', roof: '#a4593f', trim: '#c8b48a', rh: 0.60 },
    house:   { wall: '#eee0c2', roof: '#8d5a45', trim: '#bfa87c', rh: 0.50 },
    villa:   { wall: '#f1e6d2', roof: '#7d6a4f', trim: '#c4ae86', rh: 0.44 },
    cottage: { wall: '#ece2cd', roof: '#96603f', trim: '#b9a47c', rh: 0.36 }
  };

  function drawHouse(c, b) {
    var M = HOME_MODELS[b.model] || HOME_MODELS.cottage;
    // garden plot
    poly(c, rectTiles(b.x - 0.45, b.y - 0.40, b.w + 0.90, b.d + 0.80), '#cfd2ab', 'rgba(96,72,44,.22)', 1);
    poly(c, rectTiles(b.x - 0.30, b.y - 0.26, b.w + 0.60, b.d + 0.52), '#c4cba0');
    // drive to the road
    poly(c, rectTiles(b.x + b.w * 0.10, b.y + b.d + 0.02, b.w * 0.42, 0.55), '#ded3bb', 'rgba(96,72,44,.18)', 1);
    // hedge along the back
    isoBox(c, b.x - 0.24, b.y - 0.20, b.w + 0.48, 0.16, 0, 7, '#8a9a6a');
    // walls
    isoBox(c, b.x, b.y, b.w, b.d, 0, b.h, M.wall);
    var top = b.h, rh = b.w * M.rh, half = b.d / 2;
    var A = iso(b.x, b.y, top), B = iso(b.x + b.w, b.y, top),
        C = iso(b.x + b.w, b.y + b.d, top), D = iso(b.x, b.y + b.d, top),
        R1 = iso(b.x, b.y + half, top + rh), R2 = iso(b.x + b.w, b.y + half, top + rh);
    poly(c, [A, B, R2, R1], shade(M.roof, -0.22), 'rgba(92,64,36,.28)', 1);
    poly(c, [D, C, R2, R1], M.roof, 'rgba(92,64,36,.34)', 1);
    poly(c, [A, D, R1], shade(M.wall, -0.06), 'rgba(92,64,36,.24)', 1);
    poly(c, [B, C, R2], shade(M.wall, 0.04), 'rgba(92,64,36,.24)', 1);
    if (b.model === 'manor') {
      isoBox(c, b.x + b.w * 0.16, b.y + 0.35, 0.34, 0.34, top + rh * 0.55, 16, '#b9a487');
      isoBox(c, b.x + b.w * 0.16, b.y + 0.35, 0.34, 0.34, top + rh * 0.55 + 16, 3, '#8b6f52');
    }
    // door and windows on the right face
    var fx = b.x + b.w + 0.002;
    function faceRect(u0, u1, z0, z1, col) {
      poly(c, [iso(fx, b.y + u0, z0), iso(fx, b.y + u1, z0), iso(fx, b.y + u1, z1), iso(fx, b.y + u0, z1)], col);
    }
    faceRect(b.d * 0.40, b.d * 0.58, 0, 16, '#6b543c');
    faceRect(b.d * 0.14, b.d * 0.30, 14, 26, '#fff2d4');
    faceRect(b.d * 0.68, b.d * 0.84, 14, 26, '#fff2d4');
    // garden trees
    drawTree(c, b.x + b.w + 0.28, b.y + b.d * 0.30, b.id + 'a');
    drawTree(c, b.x - 0.16, b.y + b.d * 0.78, b.id + 'b');
  }

  function drawParking(c, b) {
    poly(c, rectTiles(b.x, b.y, b.w, b.d), '#b9b2a0', 'rgba(92,64,36,.24)', 1);
    for (var i = 0; i < 3; i++) {
      var u = b.x + 0.22 + i * (b.w - 0.44) / 3;
      poly(c, [iso(u, b.y + 0.18, 0.4), iso(u + 0.05, b.y + 0.18, 0.4),
               iso(u + 0.05, b.y + b.d - 0.18, 0.4), iso(u, b.y + b.d - 0.18, 0.4)], 'rgba(255,251,240,.75)');
    }
    var cars = b.cars || [];
    cars.forEach(function (car, k) {
      var cx = b.x + 0.30 + k * (b.w - 0.6) / Math.max(1, cars.length), cy = b.y + b.d * 0.5;
      var g = iso(cx, cy, 0);
      c.beginPath(); c.ellipse(g[0], g[1], 10, 4.4, 0, 0, 7);
      c.fillStyle = 'rgba(56,40,22,.24)'; c.fill();
      isoBox(c, cx - 0.16, cy - 0.36, 0.32, 0.72, 0.6, car.tall ? 9.4 : 7.6, car.col);
      isoBox(c, cx - 0.13, cy - 0.22, 0.26, 0.40, car.tall ? 10 : 8.2, 5.4, car.glass || '#40372c');
      if (car.kidney) {
        poly(c, [iso(cx - 0.16, cy - 0.36, 3.4), iso(cx - 0.16, cy - 0.36, 7.0), iso(cx - 0.16, cy - 0.28, 7.0), iso(cx - 0.16, cy - 0.28, 3.4)], '#2b2a26');
      }
    });
  }

  if (CONCEPT) {
    [
      { id:'h-manor',  plot:[0,4], ox:0.35, oy:0.30, w:2.55, d:1.85, h:44, model:'manor' },
      { id:'h-house',  plot:[1,4], ox:0.45, oy:0.45, w:1.95, d:1.55, h:32, model:'house' },
      { id:'h-villa',  plot:[2,4], ox:0.40, oy:0.40, w:2.05, d:1.60, h:30, model:'villa' },
      { id:'h-cot-a',  plot:[0,5], ox:0.40, oy:0.40, w:1.75, d:1.40, h:24, model:'cottage' },
      { id:'h-cot-b',  plot:[1,5], ox:0.40, oy:0.40, w:1.75, d:1.40, h:24, model:'cottage' },
      { id:'h-cot-c',  plot:[2,5], ox:0.40, oy:0.40, w:1.75, d:1.40, h:24, model:'cottage' },
      { id:'h-cot-d',  plot:[0,6], ox:0.45, oy:0.45, w:1.70, d:1.35, h:23, model:'cottage' },
      { id:'h-villa2', plot:[1,6], ox:0.50, oy:0.50, w:1.90, d:1.50, h:28, model:'villa' },
      { id:'h-cot-e',  plot:[2,6], ox:0.45, oy:0.45, w:1.70, d:1.35, h:23, model:'cottage' }
    ].forEach(function (h) { h.house = true; BUILDINGS.push(placeBuilding(h)); });
    BUILDINGS.push(placeBuilding({ id:'lot-office', plot:[2,3], ox:0.55, oy:1.15, w:1.85, d:1.35, h:1, lot:true,
      cars: [{ col:'#1b1a17', tall:true, kidney:true }, { col:'#6b3f34' }] }));
    BUILDINGS.push(placeBuilding({ id:'lot-home', plot:[1,5], ox:2.30, oy:0.55, w:1.15, d:1.30, h:1, lot:true,
      cars: [{ col:'#c9bda3' }] }));
  }

  // Ground contact: soft shadow plus the light each building throws on its apron.
  function buildingGround(c, b) {
    var o = 0.12, zb = b.base || 0;
    for (var k = 3; k >= 1; k--) {
      var off = 0.45 + k * 0.55, e = k * 0.10;
      poly(c, rectTiles(b.x - o + off, b.y - o + off, b.w + 2 * o + e, b.d + 2 * o + e), 'rgba(74,54,30,.13)');
    }
    poly(c, rectTiles(b.x - o, b.y - o, b.w + 2 * o, b.d + 2 * o), 'rgba(58,42,24,.22)');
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
    var key = b.id + '|' + cam.scale.toFixed(4) + '|' + dpr + '|' + TILT_F.toFixed(4);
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
  // ------------------------------------------------------------------ people
  var PEOPLE = [], CARS = [];
  function roadList(n, isX) { var a = [], k; for (k = 1; k < n; k++) a.push(k * PLOT + (k - 1) * ROAD + ROAD / 2); return a; }
  var RX = roadList(COLS), RY = roadList(ROWS);
  // Vehicles removed at the user's request (2026-12-26): roads stay, traffic does not.
  CARS = [];
  function nearestLine(v, list) {
    var best = list[0], d = 1e9;
    for (var i = 0; i < list.length; i++) { var dd = Math.abs(list[i] - v); if (dd < d) { d = dd; best = list[i]; } }
    return best;
  }
  function nodesFor(b) {
    var o = plotOrigin(b.plot[0], b.plot[1]);
    var apron = { x: o[0] + PLOT - 0.55, y: o[1] + PLOT - 0.55 };
    return { apron: apron, anchor: { x: nearestLine(apron.x, RX), y: nearestLine(apron.y, RY) } };
  }
  function routeOnRoads(a, b) {
    var pts = [];
    if (Math.abs(a.y - b.y) > 0.02) pts.push({ x: a.x, y: b.y });
    pts.push({ x: b.x, y: b.y });
    return pts;
  }
  function deskSlots(b, n) {
    var o = plotOrigin(b.plot[0], b.plot[1]);
    var x0 = b.x + 0.30, x1 = o[0] + PLOT - 0.10;
    var y0 = b.y + b.d + 0.26, y1 = o[1] + PLOT - 0.10;
    var cols = Math.min(n, 4), rows = Math.max(1, Math.ceil(n / cols)), out = [];
    for (var r = 0; r < rows; r++) {
      for (var c = 0; c < cols; c++) {
        if (out.length >= n) break;
        var fx = cols === 1 ? 0.5 : c / (cols - 1);
        var fy = rows === 1 ? 0.55 : 0.25 + 0.6 * (r / (rows - 1));
        out.push({ x: x0 + fx * (x1 - x0), y: y0 + fy * (y1 - y0) });
      }
    }
    return out;
  }

  var COMPANY_ACCENT = {
    head:'#c9762f', research:'#2f8a86', production:'#c05a44', publishing:'#3f6fae',
    community:'#b5557f', learning:'#7a58a8', testing:'#4f8a52', infra:'#4a5f86',
    sales:'#a87c1f', analysis:'#1f6f8b'
  };

  function buildPeople() {
    if (!state || !state.workers) return;
    var byCompany = {};
    BUILDINGS.forEach(function (b) { byCompany[b.id] = b; });
    var counts = {}, slotsCache = {};
    PEOPLE = [];
    state.workers.forEach(function (w, idx) {
      var b = byCompany[w.company];
      if (!b) return;
      counts[w.company] = (counts[w.company] || 0) + 1;
      var slotIndex = counts[w.company] - 1;
      var total = 0;
      state.workers.forEach(function (o) { if (o.company === w.company) total++; });
      if (!slotsCache[w.company]) slotsCache[w.company] = deskSlots(b, total);
      var slot = slotsCache[w.company][slotIndex] || { x: b.x + 0.5, y: b.y + b.d + 0.5 };
      var nodes = nodesFor(b);
      var door = { x: b.x + b.w + 0.34, y: b.y + b.d * 0.5 };
      var plaza = { x: nodes.apron.x, y: nodes.apron.y };
      var target = w.state === 'working' ? slot : (w.state === 'idle' ? plaza : door);
      var start = { x: nodes.anchor.x, y: nodes.anchor.y };
      var path = [start].concat(routeOnRoads(nodes.anchor, nodes.anchor)).concat([nodes.apron, target]);
      PEOPLE.push({
        id: w.id, role: w.role, company: w.company, state: w.state, wakes: w.wakes || 0,
        color: COMPANY_ACCENT[w.company] || '#8a7357',
        x: start.x, y: start.y, path: path, leg: 0, moving: true,
        speed: 0.85 + (idx % 5) * 0.06, phase: idx * 1.7, seed: idx * 0.9,
        target: target, slot: slot, door: door, nodes: nodes, building: b
      });
    });
    if (CONCEPT) {
      // a few people on foot through the homes, for the still
      [[0.7, H - 1.1], [2.2, H - 2.3], [W - 1.3, H - 3.0], [1.3, H - 4.1], [W - 2.1, H - 0.8]].forEach(function (pt, i) {
        PEOPLE.push({ id: 'stroller' + i, role: '', company: '', state: 'idle',
                      color: ['#7f8f6a', '#9a6f52', '#6a7f92'][i % 3],
                      x: pt[0], y: pt[1], path: [], leg: 0, moving: false, speed: 0, phase: i * 1.3, seed: i * 0.7 });
      });
    }
  }

  function seedCars() {
    CARS = [];
    var tones = ['#a8412f', '#2f5d80', '#c07f1c', '#4f6b3c', '#6b4f86', '#8d8674'];
    var k, l, n = 0;
    for (k = 0; k < RX.length; k++) {
      for (var a = 0; a < 2; a++) {
        CARS.push({ x: RX[k] - 0.22, y: (a ? 0.35 : 0.62) * H + (n % 3) * 0.8, dir: a ? -1 : 1, ax: 'y',
                    sp: 0.55 + (n % 4) * 0.13, col: tones[n % tones.length] });
        n++;
      }
    }
    for (l = 0; l < RY.length; l++) {
      for (var b2 = 0; b2 < 2; b2++) {
        CARS.push({ x: (b2 ? 0.3 : 0.66) * W + (n % 3) * 0.7, y: RY[l] + 0.22, dir: b2 ? 1 : -1, ax: 'x',
                    sp: 0.5 + (n % 5) * 0.12, col: tones[n % tones.length] });
        n++;
      }
    }
  }

  function stepCars(dt) {
    for (var i = 0; i < CARS.length; i++) {
      var c = CARS[i];
      if (c.ax === 'y') {
        c.y += c.dir * c.sp * dt * 4;
        if (c.y > H + 0.4) c.y = -0.4;
        if (c.y < -0.4) c.y = H + 0.4;
      } else {
        c.x += c.dir * c.sp * dt * 4;
        if (c.x > W + 0.4) c.x = -0.4;
        if (c.x < -0.4) c.x = W + 0.4;
      }
    }
  }

  function drawCar(c) {
    var w = c.ax === 'y' ? 0.34 : 0.78, d = c.ax === 'y' ? 0.78 : 0.34;
    var px = c.x - w / 2, py = c.y - d / 2;
    var g = iso(c.x, c.y, 0);
    ctx.beginPath(); ctx.ellipse(g[0], g[1], 9, 4, 0, 0, 7);
    ctx.fillStyle = 'rgba(56,40,22,.22)'; ctx.fill();
    isoBox(ctx, px, py, w, d, 0.6, 8.2, c.col);
    isoBox(ctx, px + w * 0.15, py + d * 0.15, w * 0.7, d * 0.7, 8.8, 5.6, '#4b4034');
    isoBox(ctx, px + w * 0.22, py + d * 0.22, w * 0.56, d * 0.56, 14.4, 1.8, shade(c.col, -0.1));
  }

  function stepPeople(dt) {
    for (var i = 0; i < PEOPLE.length; i++) {
      var p = PEOPLE[i];
      if (!p.path || p.leg >= p.path.length) { p.moving = false; continue; }
      var to = p.path[p.leg];
      var dx = to.x - p.x, dy = to.y - p.y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var step = p.speed * dt;
      if (dist <= step || dist < 0.001) {
        p.x = to.x; p.y = to.y; p.leg++;
        p.moving = p.leg < p.path.length;
      } else {
        p.x += dx / dist * step; p.y += dy / dist * step;
        p.dir = (dx - dy) >= 0 ? 1 : -1;
        p.moving = true;
      }
      p.phase += dt * (p.moving ? 9 : 0);
    }
  }

  function drawDesk(p) {
    var x = p.slot.x + 0.16, y = p.slot.y + 0.20;
    isoBox(ctx, x, y, 0.46, 0.34, 0, 8, '#b9a17c');
    var q = [iso(x + 0.05, y + 0.03, 8.4), iso(x + 0.41, y + 0.03, 8.4), iso(x + 0.41, y + 0.31, 8.4), iso(x + 0.05, y + 0.31, 8.4)];
    poly(ctx, q, '#fff0cf');
  }

  function drawPerson(p, t) {
    var s = iso(p.x, p.y, 0), x = s[0], y = s[1];
    ctx.save();
    ctx.translate(x, y); ctx.scale(1.22, 1.22); ctx.translate(-x, -y);
    var moving = p.moving && p.leg < (p.path ? p.path.length : 0);
    var sw = moving ? Math.sin(p.phase) : 0;
    var bob = moving ? Math.abs(Math.sin(p.phase)) * 1.5 : Math.sin(t / 780 + p.seed) * 0.55;
    var baseY = y - bob;
    // ground contact
    ctx.beginPath(); ctx.ellipse(x, y, 6.2, 3.0, 0, 0, 7);
    ctx.fillStyle = 'rgba(96,70,40,.22)'; ctx.fill();
    var dark = shade(p.color, -0.30), mid = p.color;
    // legs
    ctx.strokeStyle = '#4a3a2c'; ctx.lineWidth = 2.1; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x - 1.3, baseY - 9); ctx.lineTo(x - 1.3 + sw * 2.4, baseY - 0.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 1.3, baseY - 9); ctx.lineTo(x + 1.3 - sw * 2.4, baseY - 0.4); ctx.stroke();
    // body
    ctx.fillStyle = mid;
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x - 3.5, baseY - 20, 7, 11.5, 2.2); } else { ctx.rect(x - 3.5, baseY - 20, 7, 11.5); }
    ctx.fill();
    ctx.fillStyle = dark;
    ctx.fillRect(x - 3.5, baseY - 20, 2.4, 11.5);
    // arms
    ctx.strokeStyle = mid; ctx.lineWidth = 1.9;
    ctx.beginPath(); ctx.moveTo(x - 3.2, baseY - 17.5); ctx.lineTo(x - 4.6, baseY - 10 - sw * 1.6); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 3.2, baseY - 17.5); ctx.lineTo(x + 4.6, baseY - 10 + sw * 1.6); ctx.stroke();
    // head
    ctx.beginPath(); ctx.arc(x, baseY - 23.4, 3.9, 0, 7);
    ctx.fillStyle = '#e9b78d'; ctx.fill();
    ctx.beginPath(); ctx.arc(x, baseY - 24.6, 3.9, Math.PI * 1.02, Math.PI * 2.02);
    ctx.fillStyle = '#40302a'; ctx.fill();
    // state pip
    var pip = p.state === 'working' ? '#4f8a52' : p.state === 'waiting' ? '#d99a1f' : p.state === 'blocked' ? '#c0392b' : '#9a8264';
    ctx.beginPath(); ctx.arc(x, baseY - 31.5, 1.6, 0, 7);
    ctx.fillStyle = pip; ctx.fill();
    ctx.strokeStyle = 'rgba(255,252,244,.9)'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  }

  var LABELS = {
    head:'HQ', research:'RESEARCH', production:'PRODUCTION', publishing:'PUBLISHING',
    community:'COMMUNITY', learning:'LEARNING', testing:'TESTING', infra:'INFRASTRUCTURE',
    sales:'SALES', analysis:'ANALYSIS'
  };

  function boxOccludes(b, X, Y) {
    var depth = (b.x + b.w) + (b.y + b.d);
    for (var k = 0; k < BUILDINGS.length; k++) {
      var o = BUILDINGS[k];
      if (o === b || !o._bx) continue;
      if ((o.x + o.w) + (o.y + o.d) <= depth) continue;
      var bx = o._bx * cam.scale + cam.ox + o._pad / dpr;
      var by = o._by * cam.scale + cam.oy + o._pad / dpr;
      var bw = o._s.width / dpr - 2 * o._pad / dpr;
      var bh = o._s.height / dpr - 2 * o._pad / dpr;
      if (X > bx && X < bx + bw && Y > by && Y < by + bh) return true;
    }
    return false;
  }

  var SHORT = {
    head: 'HEAD', research: 'RESEARCH', production: 'PRODUCE', publishing: 'PUBLISH',
    community: 'COMMUNITY', learning: 'LEARN', testing: 'TEST', infra: 'INFRA',
    sales: 'SALES', analysis: 'ANALYSIS'
  };

  var RESERVE = null;
  function reserveRect() {
    var el = document.getElementById('counts');
    if (!el) return null;
    var a = el.getBoundingClientRect(), b = canvas.getBoundingClientRect();
    if (!a.width || !a.height) return null;
    if (a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom) return null;
    return { left: a.left - b.left, top: a.top - b.top, right: a.right - b.left, bottom: a.bottom - b.top };
  }

  function drawLabels() {
    RESERVE = reserveRect();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var base = vw < 700 ? 8.1 : Math.max(8.5, Math.min(11.5, 9.5 * Math.sqrt(cam.scale)));
    var order = BUILDINGS.slice().sort(function (a, b) {
      return ((a.x + a.w) + (a.y + a.d)) - ((b.x + b.w) + (b.y + b.d));
    });
    // A phone cannot carry ten labels: rank them by the desks a building
    // actually holds, keep the top four, and let a tap open the rest. Above
    // 420 the map has room for all of them.
    if (vw <= 420) {
      var wc = {};
      ((state && state.companies) || []).forEach(function (c) { wc[c.id] = c.workers || 0; });
      order = order.slice().sort(function (a, b) {
        var d = (wc[b.id] || 0) - (wc[a.id] || 0);
        return d !== 0 ? d : 0;
      }).slice(0, 4);
    }
    for (var i = 0; i < order.length; i++) {
      var b = order[i];
      var txt = LABELS[b.id] || '';
      if (!txt || !b._s) continue;
      var padCss = b._pad / dpr;
      var bx = b._bx * cam.scale + cam.ox + padCss;
      var by = b._by * cam.scale + cam.oy + padCss;
      var bw = b._s.width / dpr - 2 * padCss;
      var bh = b._s.height / dpr - 2 * padCss;
      if (bw < 12 || bh < 12) continue;
      var size = base, lines = [txt], widest = 0, t;
      ctx.font = '600 ' + size.toFixed(1) + 'px Inter, -apple-system, "Segoe UI", Roboto, sans-serif';
      if (vw < 700 && ctx.measureText(txt).width > bw - 6) {
        var sh = SHORT[b.id];
        if (sh) { txt = sh; lines = [sh]; }
      }
      if (ctx.measureText(txt).width > bw - 6 && txt.indexOf(' ') > 0) {
        var parts = txt.split(' ');
        var cut = Math.ceil(parts.length / 2);
        lines = [parts.slice(0, cut).join(' '), parts.slice(cut).join(' ')];
      }
      for (t = 0; t < 6; t++) {
        widest = 0;
        for (var li = 0; li < lines.length; li++) widest = Math.max(widest, ctx.measureText(lines[li]).width);
        if (widest + 7 <= bw || size <= 6.2) break;
        size -= 0.5;
        ctx.font = '600 ' + size.toFixed(1) + 'px Inter, -apple-system, "Segoe UI", Roboto, sans-serif';
      }
      var pw = Math.min(widest + 7, bw);
      var ph = lines.length * (size + 1.3) + 4.5;
      var X = bx + bw / 2;
      if (X - pw / 2 < 3) X = 3 + pw / 2;
      if (X + pw / 2 > vw - 3) X = vw - 3 - pw / 2;
      var Y = by + bh * 0.55;
      if (Y + ph / 2 > by + bh) Y = by + bh - ph / 2;
      if (Y - ph / 2 < by) Y = by + ph / 2;
      // the stat chips float over the scene; a label must never sit under them
      if (RESERVE) {
        var l = X - pw / 2, r = X + pw / 2, tp = Y - ph / 2, bt = Y + ph / 2;
        if (r > RESERVE.left - 4 && l < RESERVE.right + 4 && bt > RESERVE.top - 4 && tp < RESERVE.bottom + 4) {
          var down = RESERVE.bottom + 4 + ph / 2;
          if (down + ph / 2 <= by + bh) Y = down;
          else {
            var left = RESERVE.left - 4 - pw / 2;
            if (left - pw / 2 >= 3) X = left;
            else Y = RESERVE.bottom + 4 + ph / 2;
          }
        }
      }
      var rp = rotPt(X, Y);
      ctx.save();
      ctx.translate(rp[0], rp[1]);
      if (ROT) ctx.rotate(-ROT);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-pw / 2, -ph / 2, pw, ph, Math.min(4, ph / 2));
      else ctx.rect(-pw / 2, -ph / 2, pw, ph);
      ctx.fillStyle = 'rgba(255,252,245,.93)'; ctx.fill();
      ctx.strokeStyle = 'rgba(120,92,58,.34)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = 'rgba(70,48,28,.96)';
      for (t = 0; t < lines.length; t++) {
        ctx.fillText(lines[t], 0, -ph / 2 + 2.2 + (size + 1.3) * (t + 0.5) + 0.4);
      }
      ctx.restore();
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
    // the ground cache is stored in device pixels, so it rotates in device pixels too
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (ROT) { ctx.translate(cam.px * dpr, cam.py * dpr); ctx.rotate(ROT); ctx.translate(-cam.px * dpr, -cam.py * dpr); }
    ctx.drawImage(groundCache, 0, 0);

    // entities, painted back to front
    var ents = [];
    for (var bi2 = 0; bi2 < BUILDINGS.length; bi2++) {
      var bb = BUILDINGS[bi2];
      ents.push({ d: (bb.x + bb.w) + (bb.y + bb.d), b: bb });
    }
    for (var pi = 0; pi < PEOPLE.length; pi++) {
      ents.push({ d: PEOPLE[pi].x + PEOPLE[pi].y + 0.30, p: PEOPLE[pi] });
    }
    for (var ci = 0; ci < CARS.length; ci++) {
      ents.push({ d: CARS[ci].x + CARS[ci].y + 0.12, c: CARS[ci] });
    }
    ents.sort(function (m, n) { return m.d - n.d; });
    var t = performance.now();
    for (var i = 0; i < ents.length; i++) {
      var e = ents[i];
      if (e.b) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (ROT) { ctx.translate(cam.px, cam.py); ctx.rotate(ROT); ctx.translate(-cam.px, -cam.py); }
        var sp = buildingSprite(e.b);
        ctx.drawImage(sp, (e.b._bx * cam.scale + cam.ox) - e.b._pad / dpr, (e.b._by * cam.scale + cam.oy) - e.b._pad / dpr, sp.width / dpr, sp.height / dpr);
      } else if (e.c) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (ROT) { ctx.translate(cam.px, cam.py); ctx.rotate(ROT); ctx.translate(-cam.px, -cam.py); }
        ctx.transform(cam.scale, 0, 0, cam.scale, cam.ox, cam.oy);
        drawCar(e.c);
      } else {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (ROT) { ctx.translate(cam.px, cam.py); ctx.rotate(ROT); ctx.translate(-cam.px, -cam.py); }
        ctx.transform(cam.scale, 0, 0, cam.scale, cam.ox, cam.oy);
        if (e.p.state === 'working') drawDesk(e.p);
        drawPerson(e.p, t);
      }
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawLabels();
  }

  var last = 0;
  function loop(now) {
    var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    if (SECTION === 'city') { stepPeople(dt); stepCars(dt); render(); }
    requestAnimationFrame(loop);
  }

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

  // ------------------------------------------------------------------- state
  var state = null, stateAge = 0;

  function fmtClock(d) {
    // 12-hour with am and pm, everywhere a time appears
    var h = d.getHours(), m = d.getMinutes(), ap = h < 12 ? 'am' : 'pm';
    h = h % 12; if (h === 0) h = 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }

  function agoText(min) {
    if (min < 1) return 'just now';
    if (min < 60) return min + ' min ago';
    var h = Math.floor(min / 60);
    return h + (h === 1 ? ' hr ago' : ' hrs ago');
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
        buildPeople();
        paintHud();
        if (SECTION === 'work') renderWork();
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

  // ---------------------------------------------------------------- sections
  var SECTION = 'city';

  function setSection(name) {
    SECTION = name;
    var panels = { city: 'stage', analytics: 'p-analytics', work: 'p-work', money: 'p-money' };
    Object.keys(panels).forEach(function (k) {
      var el = document.getElementById(panels[k]);
      if (el) el.classList.toggle('is-on', k === name);
    });
    var btns = document.querySelectorAll('.rail-btn');
    for (var i = 0; i < btns.length; i++) btns[i].classList.toggle('is-on', btns[i].getAttribute('data-section') === name);
    if (name === 'city') resize();
    if (name === 'analytics') renderAnalytics();
    if (name === 'work') renderWork();
    if (name === 'money') renderMoney();
  }

  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }

  function metricRow(k, v, why) {
    var na = (v === null || v === undefined || v === '' || Number.isNaN(v));
    return '<div class="metric"><span class="k">' + esc(k) + '</span><span class="v' + (na ? ' na' : '') + '">' +
      (na ? 'unavailable' : esc(v)) + '</span></div>' + (na && why ? '<p class="why">' + esc(why) + '</p>' : '');
  }

  // the feed's generated_at is a 24-hour stamp; every other time on the page is
  // 12-hour with am and pm, so convert it when it parses and show it as given when
  // it does not. Never guess a time we cannot read.
  function fmtStamp(s) {
    if (!s) return 'at an unknown time';
    var m = String(s).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!m) return String(s);
    var d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    if (isNaN(d.getTime())) return String(s);
    var mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
    var h = d.getHours(), ap = h < 12 ? 'am' : 'pm';
    h = h % 12; if (h === 0) h = 12;
    return d.getDate() + ' ' + mon + ' ' + d.getFullYear() + ', ' + h + ':' +
      (d.getMinutes() < 10 ? '0' : '') + d.getMinutes() + ' ' + ap;
  }

  function renderAnalytics() {
    var note = document.getElementById('anNote');
    var body = document.getElementById('anBody');
    note.textContent = 'What anyone can see on the channels: views, likes and comments per video. The deeper numbers need a private server, which this page does not have.';
    fetch('analytics.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('none'); return r.json(); })
      .then(function (j) {
        if (!j || !j.channels || !j.channels.length) throw new Error('empty');
        var html = '';
        j.channels.forEach(function (ch) {
          html += '<div class="card"><h3>' + esc(ch.name || 'Channel') + '</h3>';
          var vids = ch.videos || [];
          if (!vids.length) html += '<p class="why">No video rows in the feed yet.</p>';
          vids.forEach(function (v) {
            html += '<div style="padding:8px 0;border-bottom:1px dashed rgba(120,92,58,.16)">' +
              '<div style="font-size:12.5px;font-weight:600;margin-bottom:2px">' + esc(v.title || 'Untitled') + '</div>' +
              '<div style="font-size:11px;color:#7c6448">' +
              (v.published ? esc(v.published) + ' · ' : '') +
              'views ' + (v.views == null ? 'unavailable' : esc(String(v.views))) +
              ' · likes ' + (v.likes == null ? 'unavailable' : esc(String(v.likes))) +
              ' · comments ' + (v.comments == null ? 'unavailable' : esc(String(v.comments))) +
              '</div></div>';
          });
          html += '</div>';
        });
        body.innerHTML = html;
        note.textContent = 'Read from analytics.json, generated ' + fmtStamp(j.generated_at) + '.';
      })
      .catch(function () {
        note.textContent = 'No analytics feed has been published yet, so nothing here is measured.';
        body.innerHTML = '<div class="card"><h3>Both channels</h3>' +
          metricRow('Views per video', null, 'The desk that owns the numbers has not published a feed to city/analytics.json yet.') +
          metricRow('Likes', null, 'Same feed.') +
          metricRow('Comments', null, 'Same feed.') +
          '</div><div class="card"><p class="why" style="margin:0">This section shows unavailable rather than a zero, because a zero would be a claim we have not measured.</p></div>';
      });
  }

  function renderWork() {
    var body = document.getElementById('workBody');
    if (!state || !state.companies) { body.innerHTML = '<div class="card"><p class="why" style="margin:0">Waiting for live state.</p></div>'; return; }
    var t = state.totals || {};
    // The accents are used by the rows below, so they have to exist before the
    // first row is built. Declared after its first use, `var` was hoisted as
    // undefined and every render threw before the panel was written - which is
    // why Work opened onto a title and nothing else.
    var accent = { head:'#c9762f', research:'#2f8a86', production:'#c05a44', publishing:'#3f6fae',
      community:'#b5557f', learning:'#7a58a8', testing:'#4f8a52', infra:'#4a5f86',
      sales:'#a87c1f', analysis:'#1f6f8b' };
    var html = '<div class="card"><h3>Right now</h3>' +
      metricRow('Desks working', (t.working || 0) + ' of ' + (t.workers || 0)) +
      metricRow('Waiting on someone else', t.waiting || 0) +
      metricRow('Nothing assigned', t.idle || 0) +
      metricRow('Blocked', t.blocked || 0) + '</div>';
    // the operations table: sorted by hands short, because that is the question
    // this card answers. Ties fall to whoever has more desks sitting empty.
    var rows = state.companies.slice().sort(function (a, b) {
      var sa = (a.blocked || 0) + (a.waiting || 0), sb = (b.blocked || 0) + (b.waiting || 0);
      if (sb !== sa) return sb - sa;
      if ((b.idle || 0) !== (a.idle || 0)) return (b.idle || 0) - (a.idle || 0);
      return (b.workers || 0) - (a.workers || 0);
    });
    var quiet = rows.filter(function (c) {
      return c.workers > 0 && !c.working && !c.waiting && !c.blocked;
    });
    html += '<div class="card"><h3>Hands short</h3>' +
      '<div class="drow dhead"><span class="nm">Company</span><span class="n">Desks</span>' +
      '<span class="n">Work</span><span class="n">Wait</span><span class="n">Idle</span><span class="n">Blk</span></div>';
    rows.forEach(function (c) {
      html += '<div class="drow"><i style="background:' + (accent[c.id] || '#8a7357') + '"></i>' +
        '<span class="nm">' + esc(c.name) + '</span>' +
        '<span class="n">' + (c.workers || 0) + '</span>' +
        '<span class="n">' + (c.working || 0) + '</span>' +
        '<span class="n">' + (c.waiting || 0) + '</span>' +
        '<span class="n">' + (c.idle || 0) + '</span>' +
        '<span class="n">' + (c.blocked || 0) + '</span></div>';
    });
    html += '<p class="why" style="margin:8px 0 0">' + (quiet.length
      ? 'Doing nothing at all right now: ' + quiet.map(function (c) { return esc(c.name); }).join(', ') + '.'
      : 'Every company has someone at work right now.') + '</p>' +
      '<p class="why" style="margin:4px 0 0">Counts read ' + esc(agoText(stateAge)) +
      ', from a snapshot built at ' + esc(fmtClock(new Date(state.generated_at))) + '.</p></div>';

    state.companies.forEach(function (c) {
      var st = c.blocked ? 'blocked' : (c.working ? 'working' : (c.waiting ? 'waiting' : 'idle'));
      html += '<div class="drow"><i style="background:' + (accent[c.id] || '#8a7357') + '"></i>' +
        '<span class="nm">' + esc(c.name) + '</span><span class="st">' + st + '</span>' +
        '<span class="n">' + c.workers + '</span></div>';
    });
    html += '</div>';
    body.innerHTML = html;
  }

  function renderMoney() {
    document.getElementById('moneyBody').innerHTML =
      '<div class="card"><p class="big">Nothing earned or spent has been recorded.</p>' +
      '<p class="why" style="margin:0">This section only shows money that has actually been recorded somewhere we can read. ' +
      'No sale has completed and no purchase has been made, so there is nothing to show. It will not display a zero as if it were a result.</p></div>';
  }


  // ------------------------------------------------------------ tap to open
  var OPEN = null;
  var ROOMS = {
    head: ['Direction', "Founder's room", 'Operations'],
    research: ['Research floor', 'Lab bench'],
    production: ['Studio floor', 'Edit bay', 'Render room'],
    publishing: ['Packaging floor', 'Upload desk'],
    community: ['Front desk', 'Replies'],
    learning: ['Classroom', 'Study'],
    testing: ['Test lab', 'Bench'],
    infra: ['Server room', 'Build line'],
    sales: ['Sales floor'],
    analysis: ['Analysis room', 'Review']
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function hitBuilding(X0, Y0) {
    var u = unrotPt(X0, Y0), x = u[0], y = u[1];
    var best = null, bestA = 1e18;
    for (var i = 0; i < BUILDINGS.length; i++) {
      var b = BUILDINGS[i];
      if (!b._s) continue;
      var pad = b._pad / dpr;
      var bx = b._bx * cam.scale + cam.ox + pad, by = b._by * cam.scale + cam.oy + pad;
      var bw = b._s.width / dpr - 2 * pad, bh = b._s.height / dpr - 2 * pad;
      if (x >= bx && x <= bx + bw && y >= by && y <= by + bh) {
        var a = bw * bh;
        if (a < bestA) { bestA = a; best = b; }
      }
    }
    return best;
  }

  function openCompany(b) {
    if (!b || !state) return;
    OPEN = b.id;
    if (window.CITY_INTERIOR) window.CITY_INTERIOR.open(b.id, state);
    fit();
  }

  function closeSheet() {
    OPEN = null;
    document.getElementById('sheet').hidden = true;
    fit();
  }

  // ---- gestures: tap opens a building, drag spins the city, pinch zooms
  var cv = document.getElementById('city');
  var ptrs = {}, dragging = false, moved = 0, pinch0 = 0, zoom0 = 1, downT = 0;

  function ptrCount() { var n = 0; for (var k in ptrs) if (ptrs[k]) n++; return n; }
  function ptrDist() {
    var a = [], k;
    for (k in ptrs) if (ptrs[k]) a.push(ptrs[k]);
    if (a.length < 2) return 0;
    return Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
  }
  function local(e) { var r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  cv.addEventListener('pointerdown', function (e) {
    var p = local(e);
    ptrs[e.pointerId] = p;
    if (ptrCount() === 1) { dragging = true; moved = 0; downT = performance.now(); }
    if (ptrCount() === 2) { pinch0 = ptrDist(); zoom0 = ZOOM; dragging = false; }
    if (cv.setPointerCapture) { try { cv.setPointerCapture(e.pointerId); } catch (err) {} }
  });

  cv.addEventListener('pointermove', function (e) {
    if (!ptrs[e.pointerId]) return;
    var p = local(e), prev = ptrs[e.pointerId];
    ptrs[e.pointerId] = p;
    if (ptrCount() >= 2) {
      var d = ptrDist();
      if (pinch0 > 8 && d > 8) {
        ZOOM = Math.max(0.5, Math.min(2.6, zoom0 * (d / pinch0)));
        fit();
      }
      return;
    }
    if (!dragging) return;
    var dx = p.x - prev.x, dy = p.y - prev.y;
    moved += Math.abs(dx) + Math.abs(p.y - prev.y);
    if (moved > 6) {
      // drag down: far edge lifts, you look more from above
      TILT = Math.max(-0.21, Math.min(0.21, TILT + dy * 0.0042));
      setTilt(TILT);
      // a turntable nudge, not a spin: past ~25 deg a rotated isometric stops
      // reading as a city and starts reading as a tilted photograph
      var lim = 0.44;
      ROT = Math.max(-lim, Math.min(lim, ROT + dx * 0.0075));
    }
  });

  function endPtr(e) {
    if (!ptrs[e.pointerId]) return;
    var wasSingle = ptrCount() === 1;
    delete ptrs[e.pointerId];
    if (ptrCount() === 0) {
      if (wasSingle && dragging && moved <= 6 && performance.now() - downT < 600) {
        var b = hitBuilding(0, 0);
        var p0 = local(e);
        b = hitBuilding(p0.x, p0.y);
        if (b) openCompany(b); else closeSheet();
      } else if (dragging && moved > 6) {
        fit();
      }
      dragging = false; pinch0 = 0;
    }
  }
  cv.addEventListener('pointerup', endPtr);
  cv.addEventListener('pointercancel', endPtr);

  cv.addEventListener('wheel', function (e) {
    if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
      e.preventDefault();
      ZOOM = Math.max(0.5, Math.min(2.6, ZOOM * (e.deltaY < 0 ? 1.06 : 0.94)));
      fit();
    }
  }, { passive: false });

  window.__view = {
    rot: function (v) { ROT = v; fit(); },
    tilt: function (v) { TILT = v; setTilt(v); fit(); },
    zoom: function (v) { ZOOM = v; fit(); },
    get: function () { return { ROT: ROT, TILT: TILT, ZOOM: ZOOM, scale: cam.scale, px: cam.px, py: cam.py }; }
  };
  document.getElementById('sheetClose').addEventListener('click', closeSheet);
  window.__open = openCompany;

  document.getElementById('rail').addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.rail-btn') : null;
    if (b) setSection(b.getAttribute('data-section'));
  });

  window.__city = { BUILDINGS: BUILDINGS, cam: cam, iso: iso };
  resize();
  load();
  loop();
})();
