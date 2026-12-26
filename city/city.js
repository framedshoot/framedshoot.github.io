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
    plate: '#15151d',
    plateEdge: '#22222d',
    plot: '#1b1b26',
    plotEdge: 'rgba(255,255,255,.055)',
    grid: 'rgba(255,255,255,.028)',
    road: '#101017',
    roadEdge: 'rgba(255,255,255,.05)',
    dash: 'rgba(245,209,44,.20)',
    verge: '#171a1d'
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

  // ------------------------------------------------------------------- frame
  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PAL.void;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ensureGround();
    ctx.drawImage(groundCache, 0, 0);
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
