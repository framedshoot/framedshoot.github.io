/* Operations City — renderer.
   Step 1: iso ground plane, camera fit, state readout.
   Everything is drawn in code; no images. */
(function () {
  'use strict';

  // ---------------------------------------------------------------- geometry
  var TW = 60, TH = 30;                 // iso tile size in world px
  var COLS = 3, ROWS = 4;
  var PLOT = 3.6, ROAD = 1.0, MARGIN = 1.15;
  var W = COLS * PLOT + (COLS - 1) * ROAD;   // plate size in tiles
  var H = ROWS * PLOT + (ROWS - 1) * ROAD;
  var MAX_H = 200;                      // tallest building, for camera fit

  var PAL = {
    void: '#0b0b0e',
    skyTop: '#15121d',
    skyBottom: '#090a0d',
    earth: '#0f0d14',
    earthEdge: '#241f30',
    plate: '#1a1a24',
    plateEdge: 'rgba(255,255,255,.10)',
    plot: '#20202c',
    plotEdge: 'rgba(255,255,255,.07)',
    grid: 'rgba(255,255,255,.032)',
    road: '#0f0f16',
    roadEdge: 'rgba(255,255,255,.06)',
    dash: 'rgba(245,209,44,.22)',
    verge: '#1d2124'
  };

  function iso(x, y, z) { return [(x - y) * TW / 2, (x + y) * TH / 2 - (z || 0)]; }

  var canvas = document.getElementById('city');
  var ctx = canvas.getContext('2d', { alpha: false });
  var stage = document.getElementById('stage');
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var vw = 0, vh = 0;

  var cam = { scale: 1, ox: 0, oy: 0 };

  function worldBBox() {
    // screen-space bounds of the plate plus height headroom
    var x0 = -H * TW / 2, x1 = W * TW / 2;
    var y0 = -MAX_H, y1 = (W + H) * TH / 2;
    return { x0: x0, y0: y0, x1: x1, y1: y1 };
  }

  function fit() {
    var bb = worldBBox();
    var padX = 10, padY = 10;
    var sx = (vw - padX * 2) / (bb.x1 - bb.x0);
    var sy = (vh - padY * 2) / (bb.y1 - bb.y0);
    var s = Math.min(sx, sy);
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
    poly(c, rectTiles(-m, -m, W + 2 * m, H + 2 * m), 'rgba(0,0,0,.55)');
    c.restore();

    // extruded earth edge under the slab (front two faces)
    var E = 0.34;
    poly(c, [iso(W + m, -m), iso(W + m, H + m), iso(W + m, H + m, -E * 30), iso(W + m, -m, -E * 30)], PAL.earth);
    poly(c, [iso(-m, H + m), iso(W + m, H + m), iso(W + m, H + m, -E * 30), iso(-m, H + m, -E * 30)], '#0b0910');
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
    head:'#f5d12c', research:'#4fd1c5', production:'#f27d6b', publishing:'#6ba8f5',
    community:'#f49ac1', learning:'#a78bfa', testing:'#7bd88f', infra:'#9aa7ff',
    sales:'#e8c36b', analysis:'#67e8f9'
  };
  var BUILDINGS = [
    { id:'head', plot:[0,0], ox:0.45, oy:0.45, w:2.7, d:2.7, h:120, roof:'tank' }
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
    poly(c, [iso(x, y + d, z0), iso(x + w, y + d, z0), iso(x + w, y + d, z0 + h), iso(x, y + d, z0 + h)], shade(col, -0.30));
    poly(c, [iso(x + w, y, z0), iso(x + w, y + d, z0), iso(x + w, y + d, z0 + h), iso(x + w, y, z0 + h)], shade(col, -0.10));
    poly(c, [iso(x, y, z0 + h), iso(x + w, y, z0 + h), iso(x + w, y + d, z0 + h), iso(x, y + d, z0 + h)], shade(col, 0.20));
  }

  // window grid on one face; side = 'x' (right face) or 'y' (left face)
  function windows(c, b, side, x0, y0, len, z0, zTop, seedKey) {
    var r = rnd(b.id + side + seedKey);
    var cols = Math.max(1, Math.round(len / 0.62));
    var floors = Math.max(2, Math.floor((zTop - z0) / 26));
    var fh = (zTop - z0) / floors;
    var ww = 0.30, wh = Math.min(15, fh * 0.52);
    for (var f = 0; f < floors; f++) {
      var z = z0 + f * fh + fh * 0.30;
      for (var i = 0; i < cols; i++) {
        var u = (i + 0.5) * (len / cols) - ww / 2;
        if (r() < 0.22) continue;
        var lit = r() < 0.55;
        var q;
        if (side === 'x') q = [iso(x0, y0 + u, z), iso(x0, y0 + u + ww, z), iso(x0, y0 + u + ww, z + wh), iso(x0, y0 + u, z + wh)];
        else q = [iso(x0 + u, y0, z), iso(x0 + u + ww, y0, z), iso(x0 + u + ww, y0, z + wh), iso(x0 + u, y0, z + wh)];
        if (lit) {
          poly(c, q, 'rgba(255,203,122,.16)');
          var q2 = q.map(function (pt, k) { return [pt[0] + (pt[0] - (q[0][0] + q[2][0]) / 2) * 0.12, pt[1] + (pt[1] - (q[0][1] + q[2][1]) / 2) * 0.12]; });
          poly(c, q2, 'rgba(255,206,132,.22)');
          poly(c, q, '#ffcf8a');
        } else {
          poly(c, q, side === 'x' ? '#22212e' : '#1b1a26');
        }
      }
    }
  }

  function roofProp(c, b, accent) {
    var cx = b.x + b.w / 2, cy = b.y + b.d / 2, z = b.h;
    if (b.roof === 'tank') {
      var tx = b.x + b.w * 0.66, ty = b.y + b.d * 0.34;
      isoBox(c, tx - 0.22, ty - 0.22, 0.44, 0.44, z, 12, '#3a3747');
      c.beginPath(); c.ellipse(iso(tx, ty, z + 26)[0], iso(tx, ty, z + 26)[1], 0.30 * TW / 2, 0.30 * TH / 2, 0, 0, 7);
      c.fillStyle = '#4b4759'; c.fill();
    } else if (b.roof === 'ac') {
      isoBox(c, b.x + 0.5, b.y + 0.5, 0.55, 0.45, z, 8, '#33313f');
      isoBox(c, b.x + b.w - 1.1, b.y + b.d - 0.85, 0.45, 0.45, z, 6, '#33313f');
    } else if (b.roof === 'antenna') {
      var m = iso(cx, cy, z);
      c.strokeStyle = '#5b5670'; c.lineWidth = 1.4;
      c.beginPath(); c.moveTo(m[0], m[1]); c.lineTo(m[0], m[1] - 30 * cam.scale / cam.scale); c.stroke();
      c.beginPath(); c.arc(m[0], m[1] - 30, 1.8, 0, 7); c.fillStyle = '#ef6b6b'; c.fill();
    } else if (b.roof === 'dish') {
      var d = iso(cx + 0.4, cy - 0.4, z + 6);
      c.beginPath(); c.ellipse(d[0], d[1], 0.42 * TW / 2, 0.34 * TH / 2, -0.5, 0, 7);
      c.fillStyle = '#3c3949'; c.fill(); c.strokeStyle = '#565167'; c.lineWidth = 1; c.stroke();
    } else if (b.roof === 'garden') {
      poly(c, [iso(b.x + 0.3, b.y + 0.3, z + 1), iso(b.x + b.w - 0.3, b.y + 0.3, z + 1), iso(b.x + b.w - 0.3, b.y + b.d - 0.3, z + 1), iso(b.x + 0.3, b.y + b.d - 0.3, z + 1)], '#25382c');
      var r = rnd(b.id + 'g');
      for (var i = 0; i < 4; i++) {
        var px = b.x + 0.55 + r() * (b.w - 1.1), py = b.y + 0.55 + r() * (b.d - 1.1);
        var s0 = iso(px, py, z + 2);
        c.beginPath(); c.arc(s0[0], s0[1] - 4, 4.4, 0, 7); c.fillStyle = '#2f4a37'; c.fill();
      }
    } else if (b.roof === 'vents') {
      for (var v = 0; v < 3; v++) isoBox(c, b.x + 0.45 + v * 0.75, b.y + b.d * 0.5, 0.3, 0.3, z, 7, '#35323f');
    }
    // parapet
    poly(c, [iso(b.x, b.y, z + 2.5), iso(b.x + b.w, b.y, z + 2.5), iso(b.x + b.w, b.y + b.d, z + 2.5), iso(b.x, b.y + b.d, z + 2.5)],
      'rgba(0,0,0,0)', rgba(accent, 0.30), 1.2);
  }

  function drawBuilding(c, b) {
    var accent = ACCENT[b.id] || '#f5d12c';
    var body = b.body || '#2b2937';
    // plinth
    isoBox(c, b.x - 0.10, b.y - 0.10, b.w + 0.20, b.d + 0.20, -2, 6, '#232130');
    // body
    isoBox(c, b.x, b.y, b.w, b.d, 4, b.h - 4, body);
    // ground floor band (darker, with entrance)
    isoBox(c, b.x, b.y, b.w, b.d, 4, 16, '#201e2b');
    // entrance on the +x face
    var ey = b.y + b.d * 0.5;
    poly(c, [iso(b.x + b.w + 0.001, ey - 0.26, 4), iso(b.x + b.w + 0.001, ey + 0.26, 4), iso(b.x + b.w + 0.001, ey + 0.26, 20), iso(b.x + b.w + 0.001, ey - 0.26, 20)], '#f7d9a0');
    // windows
    windows(c, b, 'x', b.x + b.w, b.y + 0.14, b.d - 0.28, 22, b.h - 14, 'w');
    windows(c, b, 'y', b.x + 0.14, b.y + b.d, b.w - 0.28, 22, b.h - 14, 'v');
    // sign band near the top of the right face
    poly(c, [iso(b.x + b.w + 0.001, b.y + 0.3, b.h - 11), iso(b.x + b.w + 0.001, b.y + b.d - 0.3, b.h - 11),
             iso(b.x + b.w + 0.001, b.y + b.d - 0.3, b.h - 4), iso(b.x + b.w + 0.001, b.y + 0.3, b.h - 4)], rgba(accent, 0.85));
    roofProp(c, b, accent);
  }

  function placeBuilding(b) {
    var o = plotOrigin(b.plot[0], b.plot[1]);
    b.x = o[0] + (b.ox || 0.3); b.y = o[1] + (b.oy || 0.3);
    return b;
  }
  BUILDINGS.forEach(placeBuilding);

  function buildingSprite(b) {
    var key = b.id + '|' + cam.scale.toFixed(4) + '|' + dpr;
    if (b._k === key) return b._s;
    var pts = [iso(b.x - 0.2, b.y - 0.2, b.h + 34), iso(b.x + b.w + 0.2, b.y - 0.2, b.h + 34),
               iso(b.x + b.w + 0.2, b.y + b.d + 0.2, b.h + 34), iso(b.x - 0.2, b.y + b.d + 0.2, b.h + 34),
               iso(b.x - 0.2, b.y - 0.2, -4), iso(b.x + b.w + 0.2, b.y + b.d + 0.2, -4)];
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

  resize();
  load();
  loop();
})();
