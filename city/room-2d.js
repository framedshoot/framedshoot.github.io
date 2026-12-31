// The isometric view of the same room. Pixel-art register: everything is drawn
// at a low internal resolution and blown up without smoothing.
(function () {
  var TILE = 24;                  // art pixels per metre-ish tile unit

  var PX = 3;
  function fitScale(w, h) {
    var avail = Math.max(320, Math.min(window.innerWidth - 24, 1100));
    var availH = Math.max(240, window.innerHeight - 120);
    var s = Math.min(avail / w, availH / h, 4);
    PX = Math.max(1, Math.floor(s * 2) / 2);
  }
  function make(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.style.width = (w * PX) + 'px';
    c.style.height = (h * PX) + 'px';
    c.style.imageRendering = 'pixelated';
    c.style.display = 'block';
    // a 10 m room is wider than a phone: the pixel scale is clamped at 1, so
    // without this the canvas runs off the side and the room is cut in half
    c.style.width = '100%';
    c.style.maxWidth = '100%';
    c.style.height = 'auto';
    return c;
  }

  // The corner-diagonal camera gives a 1.64:1 picture: on a phone that is a
  // wide strip with cream above and below it. Under 560px the camera tilts
  // down instead - the same room, seen from higher up, so the floor plate
  // comes out tall enough to fill a phone. Depth order is untouched: the
  // view direction is still the corner diagonal, only the two screen scales
  // change, so the z sort and the wall faces stay correct.
  var PHONE = (window.innerWidth || 0) <= 560;
  var SX = PHONE ? 0.66 : 1;
  var SY = PHONE ? 0.74 : 0.5;

  function iso(g, x, z, ox, oy) {
    return { x: ox + (x - z) * TILE * SX, y: oy + (x + z) * TILE * SY };
  }

  var C = {
    floorA: '#a2907a', floorB: '#ad9c85', floorC: '#94826d',
    wall: '#7f8494', wallTop: '#8c919f', skirting: '#5f6470',
    wood: '#8a6c4c', woodDark: '#6f5a41', woodTop: '#ab8a63',
    metal: '#3a3f55', crt: '#c9c6b4', screen: '#2f7d6a', screenGlow: '#6fe0c0',
    lamp: '#ffcf6b', plant: '#3f6b3a', pot: '#8a4b2a',
    skin: ['#e8b48c', '#c98d63', '#a86b45', '#8a5a3a'],
    shirt: ['#c05a44', '#3f6fae', '#7a58a8', '#4f8a52', '#a87c1f', '#b5557f'],
    text: '#f4ecd8', bubble: '#f7f3e6', bubbleEdge: '#3a2a1a'
  };

  function rect(g, x, y, w, h, col) { g.fillStyle = col; g.fillRect(x, y, w, h); }

  // a box in iso: top face plus two sides
  function box(g, x, z, w, d, h, top, left, right, ox, oy) {
    var a = iso(g, x, z, ox, oy), b = iso(g, x + w, z, ox, oy);
    var c = iso(g, x + w, z + d, ox, oy), e = iso(g, x, z + d, ox, oy);
    // left face
    g.fillStyle = left;
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(e.x, e.y); g.lineTo(e.x, e.y - h); g.lineTo(a.x, a.y - h); g.closePath(); g.fill();
    // right face
    g.fillStyle = right;
    g.beginPath(); g.moveTo(e.x, e.y); g.lineTo(c.x, c.y); g.lineTo(c.x, c.y - h); g.lineTo(e.x, e.y - h); g.closePath(); g.fill();
    // top
    g.fillStyle = top;
    g.beginPath(); g.moveTo(a.x, a.y - h); g.lineTo(b.x, b.y - h); g.lineTo(c.x, c.y - h); g.lineTo(e.x, e.y - h); g.closePath(); g.fill();
    return { a: a, b: b, c: c, e: e };
  }

  function draw(room) {
    var ox = 0, oy = 0;
    // the floor plate is not the drawing: desks, chairs, people and the stair
    // all stick out past its corners, so the canvas is padded and the trim at
    // the end of draw() takes the true bounds. Trimming to the plate cut desks
    // in half at the left and right edges.
    var PAD = 64;
    var W = Math.ceil((room.w + room.d) * TILE * SX) + PAD * 2;
    var H = Math.ceil((room.w + room.d) * TILE * SY) + PAD * 2 + 40;
    fitScale(W, H);
    // draw into a full-size scratch canvas, then copy the trimmed region into
    // the one element the page holds, so a redraw never swaps the canvas out
    if (!baseCanvas || baseCanvas.width !== W || baseCanvas.height !== H) baseCanvas = make(W, H);
    var c = baseCanvas;
    lastRoom = room;
    var g = c.getContext('2d');
    pending = [];
    g.clearRect(0, 0, W, H);
    g.imageSmoothingEnabled = false;
    ox = room.d * TILE * SX + PAD;
    oy = PAD + 40;

    // a soft shadow under the plate, so the room sits on the board instead of
    // floating on it
    (function () {
      var a = iso(g, 0, 0, ox, oy), b = iso(g, room.w, 0, ox, oy);
      var c = iso(g, room.w, room.d, ox, oy), e = iso(g, 0, room.d, ox, oy);
      var dx3 = 10, dy3 = 7;
      g.save();
      try { g.filter = 'blur(9px)'; } catch (err) {}
      g.fillStyle = 'rgba(120,106,84,0.45)';
      g.beginPath();
      g.moveTo(a.x + dx3, a.y + dy3); g.lineTo(b.x + dx3, b.y + dy3);
      g.lineTo(c.x + dx3, c.y + dy3); g.lineTo(e.x + dx3, e.y + dy3);
      g.closePath(); g.fill();
      g.restore();
    })()

    // floor tiles
    for (var x = 0; x < Math.ceil(room.w); x++) {
      for (var z = 0; z < Math.ceil(room.d); z++) {
        var p = iso(g, x, z, ox, oy), q = iso(g, x + 1, z, ox, oy), r = iso(g, x + 1, z + 1, ox, oy), s = iso(g, x, z + 1, ox, oy);
        g.fillStyle = ((x + z) % 2) ? C.floorA : C.floorB;
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.lineTo(r.x, r.y); g.lineTo(s.x, s.y); g.closePath(); g.fill();
        if (z % 4 === 0) { g.fillStyle = C.floorC; g.fillRect(p.x, p.y, 1, 1); }
        g.strokeStyle = 'rgba(60,32,12,0.22)'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
      }
    }

    // the floor ramp: the corner furthest from the sun sits a value down, so the
    // plate has depth instead of reading as one flat tan field
    (function () {
      var fa = iso(g, room.w, 0, ox, oy), fb = iso(g, room.w, room.d, ox, oy);
      var fc = iso(g, 0, room.d, ox, oy), fd = iso(g, 0, 0, ox, oy);
      var lg = g.createLinearGradient(fd.x, fd.y, fb.x, fb.y);
      lg.addColorStop(0, 'rgba(24,18,12,0.02)');
      lg.addColorStop(0.55, 'rgba(24,18,12,0.10)');
      lg.addColorStop(1, 'rgba(24,18,12,0.26)');
      g.fillStyle = lg;
      g.beginPath(); g.moveTo(fa.x, fa.y); g.lineTo(fb.x, fb.y); g.lineTo(fc.x, fc.y); g.lineTo(fd.x, fd.y); g.closePath(); g.fill();
    })()

    // a rug in the middle of the floor, so the room is not a bare plane
    room.props.filter(function (p) { return p.kind === 'rug'; }).forEach(function (rg) {
      var r1 = iso(g, rg.x - rg.w / 2, rg.z - rg.d / 2, ox, oy), r2 = iso(g, rg.x + rg.w / 2, rg.z - rg.d / 2, ox, oy);
      var r3 = iso(g, rg.x + rg.w / 2, rg.z + rg.d / 2, ox, oy), r4 = iso(g, rg.x - rg.w / 2, rg.z + rg.d / 2, ox, oy);
      g.fillStyle = '#7e6252';
      g.beginPath(); g.moveTo(r1.x, r1.y); g.lineTo(r2.x, r2.y); g.lineTo(r3.x, r3.y); g.lineTo(r4.x, r4.y); g.closePath(); g.fill();
      g.fillStyle = '#8f7462';
      g.beginPath(); g.moveTo(r1.x + 4, r1.y + 2); g.lineTo(r2.x - 2, r2.y + 4); g.lineTo(r3.x - 4, r3.y - 2); g.lineTo(r4.x + 2, r4.y - 4); g.closePath(); g.fill();
    });

    // each desk lamp puts a pool of warm light on the floor, drawn as rings of
    // iso-projected circles so the falloff lands on the boards the way it would
    function pool(g, cx, cz, r, alpha) {
      var steps = [1, 0.72, 0.46];
      for (var si = 0; si < steps.length; si++) {
        var rr = r * steps[si];
        g.beginPath();
        for (var k = 0; k <= 14; k++) {
          var ang = (k / 14) * Math.PI * 2;
          var pt = iso(g, cx + Math.cos(ang) * rr, cz + Math.sin(ang) * rr, ox, oy);
          if (k === 0) g.moveTo(pt.x, pt.y); else g.lineTo(pt.x, pt.y);
        }
        g.closePath();
        g.fillStyle = 'rgba(255,186,92,' + (alpha * (0.30 + si * 0.30)).toFixed(3) + ')';
        g.fill();
      }
    }
    // a round rug under each desk, as in the isometric reference: it separates
    // the desk from the walkway and gives the floor something to be
    function rug(g, cx, cz, r, col, col2) {
      // a crisp edge, so it reads as a rug on the floor rather than a smudge
      g.beginPath();
      for (var k0 = 0; k0 <= 20; k0++) {
        var ang0 = (k0 / 20) * Math.PI * 2;
        var pt0 = iso(g, cx + Math.cos(ang0) * r, cz + Math.sin(ang0) * r, ox, oy);
        if (k0 === 0) g.moveTo(pt0.x, pt0.y); else g.lineTo(pt0.x, pt0.y);
      }
      g.closePath(); g.fillStyle = col; g.fill();
      g.strokeStyle = 'rgba(40,26,18,0.35)'; g.lineWidth = 1; g.stroke();
      [[1, col], [0.82, col2]].forEach(function (ring) {
        g.beginPath();
        for (var k = 0; k <= 18; k++) {
          var ang = (k / 18) * Math.PI * 2;
          var pt = iso(g, cx + Math.cos(ang) * r * ring[0], cz + Math.sin(ang) * r * ring[0], ox, oy);
          if (k === 0) g.moveTo(pt.x, pt.y); else g.lineTo(pt.x, pt.y);
        }
        g.closePath(); g.fillStyle = ring[1]; g.fill();
      });
    }
    // (per-desk rugs were here: at this scale they read as stains on the floor,
    // so the room keeps its one big rug and the warm pools instead)
    room.desks.forEach(function (d) {
      pool(g, d.x, d.z + (d.side ? -0.5 : 0.5), 1.2, 0.16);
    });

    // back and left walls, drawn as the two planes of the cutaway
    var wallH = room.h * TILE * 0.62;
    var w0 = iso(g, 0, 0, ox, oy), w1 = iso(g, room.w, 0, ox, oy), w2 = iso(g, 0, room.d, ox, oy);
    // The far wall is full-height glazing with the city beyond it: the same
    // move the first-person room makes, so both views show the same place.
    var wx0 = Math.min(w0.x, w1.x), wx1 = Math.max(w0.x, w1.x);
    var wyTop = Math.min(w0.y, w1.y) - wallH, wyBot = Math.max(w0.y, w1.y);
    g.save();
    g.beginPath(); g.moveTo(w0.x, w0.y); g.lineTo(w1.x, w1.y); g.lineTo(w1.x, w1.y - wallH); g.lineTo(w0.x, w0.y - wallH); g.closePath();
    g.clip();
    var sky = g.createLinearGradient(0, wyTop, 0, wyBot);
    sky.addColorStop(0, '#6f9ec6'); sky.addColorStop(0.42, '#a8c3d8');
    sky.addColorStop(0.74, '#d6dbd6'); sky.addColorStop(1, '#e8d6b8');
    g.fillStyle = sky; g.fillRect(wx0 - 10, wyTop - 10, (wx1 - wx0) + 20, (wyBot - wyTop) + 20);
    // towers on the horizon, hazed back, with lit windows
    var cols = 22, span = wx1 - wx0;
    for (var ti = 0; ti < cols; ti++) {
      var tx = wx0 + span * (ti / cols) + 3;
      var tw = span / cols - 5;
      var th = wallH * (0.30 + ((ti * 37) % 11) / 11 * 0.42);
      g.fillStyle = 'rgba(96,118,148,0.55)';
      g.fillRect(tx, wyBot - th, tw, th);
      for (var wy2 = wyBot - th + 5; wy2 < wyBot - 3; wy2 += 6) {
        for (var wx2 = tx + 3; wx2 < tx + tw - 3; wx2 += 5) {
          if (((wx2 * 7 + wy2 * 13) | 0) % 9 < 3) { g.fillStyle = 'rgba(250,242,214,0.55)'; g.fillRect(wx2, wy2, 2, 2); }
        }
      }
    }
    // mullions and a head rail
    g.strokeStyle = '#1b2133'; g.lineWidth = 3;
    for (var mi2 = 0; mi2 <= 6; mi2++) {
      var mf2 = iso(g, room.w * mi2 / 6, 0, ox, oy);
      g.beginPath(); g.moveTo(mf2.x, mf2.y); g.lineTo(mf2.x, mf2.y - wallH); g.stroke();
    }
    g.strokeStyle = '#1b2133'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(w0.x, w0.y - wallH + 2); g.lineTo(w1.x, w1.y - wallH + 2); g.stroke();
    g.restore();
    // skirting where the glass meets the floor
    g.strokeStyle = '#232a3e'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(w0.x, w0.y - 2); g.lineTo(w1.x, w1.y - 2); g.stroke();

    g.fillStyle = C.wallTop;
    g.beginPath(); g.moveTo(w0.x, w0.y); g.lineTo(w2.x, w2.y); g.lineTo(w2.x, w2.y - wallH); g.lineTo(w0.x, w0.y - wallH); g.closePath(); g.fill();
    // the wall ramp: the left wall faces the sun and stays light at the top and
    // falls away toward the floor and the far corner, so the two wall planes
    // separate instead of reading as one flat value
    (function () {
      var lg = g.createLinearGradient(w0.x, w0.y - wallH, w0.x, w0.y);
      lg.addColorStop(0, 'rgba(18,14,10,0.02)');
      lg.addColorStop(0.55, 'rgba(18,14,10,0.10)');
      lg.addColorStop(1, 'rgba(18,14,10,0.30)');
      g.save();
      g.beginPath(); g.moveTo(w0.x, w0.y); g.lineTo(w2.x, w2.y); g.lineTo(w2.x, w2.y - wallH); g.lineTo(w0.x, w0.y - wallH); g.closePath();
      g.fillStyle = lg; g.fill();
      g.restore();
    })()

    // skirting line so the walls meet the floor
    g.strokeStyle = C.skirting; g.lineWidth = 2;
    g.beginPath(); g.moveTo(w0.x, w0.y - 2); g.lineTo(w1.x, w1.y - 2); g.stroke();
    g.beginPath(); g.moveTo(w0.x, w0.y - 2); g.lineTo(w2.x, w2.y - 2); g.stroke();

    // windows set into the left wall, warm light falling on the floor
    room.props.filter(function (p) { return p.kind === 'window'; }).forEach(function (win) {
      var a = iso(g, 0, win.z, ox, oy), b = iso(g, 0, win.z + win.w, ox, oy);
      g.fillStyle = '#f2c46a';
      g.beginPath(); g.moveTo(a.x, a.y - wallH * 0.30); g.lineTo(b.x, b.y - wallH * 0.30);
      g.lineTo(b.x, b.y - wallH * 0.86); g.lineTo(a.x, a.y - wallH * 0.86); g.closePath(); g.fill();
      g.fillStyle = '#ffe6a8';
      g.beginPath(); g.moveTo(a.x, a.y - wallH * 0.36); g.lineTo(b.x, b.y - wallH * 0.36);
      g.lineTo(b.x, b.y - wallH * 0.60); g.lineTo(a.x, a.y - wallH * 0.60); g.closePath(); g.fill();
      // light patch on the floor
      var f1 = iso(g, 0.12, win.z - 0.15, ox, oy), f2 = iso(g, 0.12, win.z + win.w + 0.15, ox, oy);
      var f3 = iso(g, 3.1, win.z + win.w + 0.75, ox, oy), f4 = iso(g, 3.1, win.z - 0.75, ox, oy);
      g.fillStyle = 'rgba(255,214,140,0.20)';
      g.beginPath(); g.moveTo(f1.x, f1.y); g.lineTo(f2.x, f2.y); g.lineTo(f3.x, f3.y); g.lineTo(f4.x, f4.y); g.closePath(); g.fill();
    });

    // shelves along the back wall
    room.shelves.forEach(function (s) {
      box(g, s.x - 0.4, s.z - 0.35, 0.8, 0.35, s.h * TILE * 0.7, C.woodTop, C.woodDark, C.wood, ox, oy);
      for (var b = 0; b < 5; b++) {
        var p = iso(g, s.x - 0.34, s.z - 0.32, ox, oy);
        rect(g, p.x - 1, p.y - 8 - b * 5, 7, 2, ['#c05a44', '#3f6fae', '#a87c1f', '#4f8a52', '#b5557f'][b % 5]);
      }
    });

    // the wall board, carrying the company's real numbers
    room.props.filter(function (p) { return p.kind === 'board'; }).forEach(function (bd) {
      var a = iso(g, bd.x - bd.w / 2, bd.z, ox, oy), b = iso(g, bd.x + bd.w / 2, bd.z, ox, oy);
      var topY = wallH * 0.05, botY = wallH * 0.99;
      g.fillStyle = '#10151f';
      g.beginPath(); g.moveTo(a.x, a.y - topY); g.lineTo(b.x, b.y - topY);
      g.lineTo(b.x, b.y - botY); g.lineTo(a.x, a.y - botY); g.closePath(); g.fill();
      g.strokeStyle = '#3d4a60'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(a.x, a.y - botY); g.lineTo(b.x, b.y - botY); g.stroke();
      if (room.board) {
        // The isometric board is ~90px tall, so it carries the title and the one
        // headline number. The four-row detail lives in the first-person view.
        var bw = Math.hypot(b.x - a.x, b.y - a.y) - 22;
        var head = (room.board.rows && room.board.rows[0]) || { value: '', label: 'at work', tone: '#4f8a52' };
        g.save();
        g.transform((b.x - a.x) / (bw + 22), (b.y - a.y) / (bw + 22), 0, 1, a.x + 11, a.y - botY + 7);
        g.fillStyle = '#e8eef6';
        g.font = 'bold 6px ui-monospace, monospace';
        g.fillText(room.board.title, 0, 0);
        g.fillStyle = '#6fd0c0';
        g.fillRect(0, 3, Math.min(bw * 0.6, 60), 1);
        g.fillStyle = '#ffffff';
        g.font = 'bold 11px ui-monospace, monospace';
        g.fillText(head.value, 0, 17);
        g.fillStyle = head.tone || '#6fd0c0';
        g.fillRect(0, 21, 3, 3);
        g.font = '5px ui-monospace, monospace';
        g.fillStyle = '#c8d4e2';
        g.fillText(head.label, 6, 24);
        g.restore();
      }
    });

    // everything else in depth order
    var podRef = room.props.filter(function (p) { return p.kind === 'pod'; })[0];
    if (podRef) podFloor(g, podRef, ox, oy);

    var items = [];
    room.desks.forEach(function (d, i) { items.push({ z: d.z + d.d, draw: function () { desk(g, d, ox, oy); } }); });
    room.people.forEach(function (p, pi) { items.push({ z: p.z + 0.2, draw: function () { person(g, p, room, ox, oy, wallH, pi); } }); });
    room.props.filter(function (p) { return p.kind === 'plant'; }).forEach(function (pl) {
      items.push({ z: pl.z, draw: function () { plant(g, pl, ox, oy); } });
    });
    room.props.filter(function (p) { return p.kind === 'cooler'; }).forEach(function (cl) {
      items.push({ z: cl.z + 0.25, draw: function () {
        box(g, cl.x - 0.24, cl.z - 0.24, 0.48, 0.48, 17, '#c9d3d8', '#8e9aa2', '#a9b6bd', ox, oy);
        var t = iso(g, cl.x, cl.z, ox, oy);
        rect(g, t.x - 4, t.y - 24, 8, 6, '#5aa0c8');
      } });
    });
    room.props.filter(function (p) { return p.kind === 'cabinet'; }).forEach(function (cb) {
      items.push({ z: cb.z + cb.d / 2, draw: function () {
        shadow(g, cb.x - cb.w / 2, cb.z - cb.d / 2, cb.w, cb.d, ox, oy, 0.28, 1.0);
        box(g, cb.x - cb.w / 2, cb.z - cb.d / 2, cb.w, cb.d, 16, '#8a5326', '#5d3717', '#7d4a22', ox, oy);
        for (var dr = 0; dr < 3; dr++) {
          var t = iso(g, cb.x - cb.w / 2, cb.z - cb.d / 2 + 0.25 + dr * 0.5, ox, oy);
          rect(g, t.x + 2, t.y - 14, 4, 1, '#c9a227');
        }
      } });
    });
    room.props.filter(function (p) { return p.kind === 'bin'; }).forEach(function (bn) {
      items.push({ z: bn.z + 0.2, draw: function () {
        box(g, bn.x - 0.18, bn.z - 0.18, 0.36, 0.36, 12, '#4a4f63', '#2b2f42', '#3a3f55', ox, oy);
      } });
    });
    // the lift block, the stairs and the meeting table, in the same place the
    // first person view puts them
    room.props.filter(function (p) { return p.kind === 'lift'; }).forEach(function (lf) {
      items.push({ z: lf.z + lf.d / 2, draw: function () {
        shadow(g, lf.x - lf.w / 2, lf.z - lf.d / 2, lf.w, lf.d, ox, oy, 0.3, 2.4);
        box(g, lf.x - lf.w / 2, lf.z - lf.d / 2, lf.w, lf.d, 36, '#8e97a3', '#4d5666', '#6f7885', ox, oy);
        var d0 = iso(g, lf.x - lf.w / 2, lf.z, ox, oy);
        rect(g, d0.x, d0.y - 34, 3, 32, '#3c4453');
        rect(g, d0.x + 1, d0.y - 31, 2, 2, '#ffe7b0');
      } });
    });
    room.props.filter(function (p) { return p.kind === 'stairs'; }).forEach(function (st) {
      items.push({ z: st.z + st.d / 2, draw: function () {
        var n = 9, rise = 0.158 * 15, run = st.d / n;
        for (var i = 0; i < n; i++) {
          box(g, st.x - st.w / 2, st.z + st.d / 2 - run - i * run, st.w, run, rise * (i + 1),
            '#a8683a', '#6b3f1c', '#8a5326', ox, oy);
        }
        var top = iso(g, st.x - st.w / 2, st.z, ox, oy);
        g.strokeStyle = '#8a6a1e'; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(top.x, top.y - rise * n - 13); g.lineTo(top.x, top.y - 13); g.stroke();
      } });
    });
    room.props.filter(function (p) { return p.kind === 'meeting'; }).forEach(function (mt) {
      items.push({ z: mt.z + mt.d / 2, draw: function () {
        var st2 = room.props.filter(function (q) { return q.kind === 'meetingseat'; })[0];
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c2) {
          var cx = mt.x + c2[0] * (mt.w / 2 + 0.34), cz = mt.z + c2[1] * (mt.d / 2 + 0.34);
          // the guest's own chair is drawn with the guest, so leave that corner
          if (st2 && Math.abs(cx - st2.x) < 0.45 && Math.abs(cz - st2.z) < 0.45) return;
          meetingChair(g, cx, cz, ox, oy);
        });
        shadow(g, mt.x - mt.w / 2, mt.z - mt.d / 2, mt.w, mt.d, ox, oy, 0.30, 0.78);
        box(g, mt.x - mt.w / 2, mt.z - mt.d / 2, mt.w, mt.d, 11, '#a8683a', '#6b3f1c', '#8a5326', ox, oy);
      } });
    });
    if (podRef) {
      items.push({ z: podRef.z - podRef.d / 2 - 0.01, draw: function () { podFar(g, podRef, ox, oy); } });
      items.push({ z: podRef.z + podRef.d / 2 + 0.01, draw: function () { podNear(g, podRef, ox, oy); } });
    }
    items.sort(function (a, b) { return a.z - b.z; }).forEach(function (it) { it.draw(); });
    labels(g, W);

    // trim the empty margin around the room, so the floor sits in the frame
    // instead of floating in a field of background
    var trim = contentBox(g, W, H) || { x: 0, y: 0, w: W, h: H };
    var out = lastCanvas;
    if (!out) { out = make(trim.w, trim.h); lastCanvas = out; }
    out.width = trim.w; out.height = trim.h;
    var og = out.getContext('2d');
    og.imageSmoothingEnabled = false;
    og.drawImage(c, trim.x, trim.y, trim.w, trim.h, 0, 0, trim.w, trim.h);
    return out;
  }


  // --- the glass meeting pod -------------------------------------------------
  // A glass box only reads as glass if the panes facing the camera are drawn
  // after what stands inside them. So the two walls facing away from the camera
  // go down before the table and the people, and the two facing the camera go
  // down last, tinted, so the table shows through them.
  var POD_PX = TILE * 0.62;   // pixels per metre of height, the room's own scale
  function podPane(g, ax, az, bx, bz, y0, y1, fill, ox, oy) {
    var a = iso(g, ax, az, ox, oy), b = iso(g, bx, bz, ox, oy, ox, oy);
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(a.x, a.y - y0 * POD_PX); g.lineTo(b.x, b.y - y0 * POD_PX);
    g.lineTo(b.x, b.y - y1 * POD_PX); g.lineTo(a.x, a.y - y1 * POD_PX);
    g.closePath(); g.fill();
  }
  function podPost(g, x, z, y0, y1, col, ox, oy, wide) {
    var p = iso(g, x, z, ox, oy), w = wide || 3;
    rect(g, p.x - w / 2, p.y - y1 * POD_PX, w, (y1 - y0) * POD_PX, col);
  }
  // a wall of glass: the pane, one vertical reflection, and the top rail
  function podGlassWall(g, ax, az, bx, bz, ox, oy, tint, rail) {
    podPane(g, ax, az, bx, bz, 0.10, 2.15, tint, ox, oy);
    // reflection: a narrow band a third of the way along the wall
    var f0 = 0.30, f1 = 0.42;
    podPane(g, ax + (bx - ax) * f0, az + (bz - az) * f0, ax + (bx - ax) * f1, az + (bz - az) * f1,
            0.10, 2.15, 'rgba(255,255,255,0.13)', ox, oy);
    // bottom and top rails
    podPane(g, ax, az, bx, bz, 0.02, 0.12, rail, ox, oy);
    podPane(g, ax, az, bx, bz, 2.12, 2.22, rail, ox, oy);
  }
  function podFloor(g, pd, ox, oy) {
    var x0 = pd.x - pd.w / 2, x1 = pd.x + pd.w / 2;
    var z0 = pd.z - pd.d / 2, z1 = pd.z + pd.d / 2;
    // no cast shadow: it is a glass box, and a dark patch under it would read as
    // a solid one. The pale floor inside does the grounding instead.
    // the floor inside the pod, a shade paler than the carpet around it
    var f0 = iso(g, x0 + 0.06, z0 + 0.06, ox, oy), f1 = iso(g, x1 - 0.06, z0 + 0.06, ox, oy);
    var f2 = iso(g, x1 - 0.06, z1 - 0.06, ox, oy), f3 = iso(g, x0 + 0.06, z1 - 0.06, ox, oy);
    g.fillStyle = 'rgba(228,228,224,0.20)';
    g.beginPath(); g.moveTo(f0.x, f0.y); g.lineTo(f1.x, f1.y); g.lineTo(f2.x, f2.y); g.lineTo(f3.x, f3.y); g.closePath(); g.fill();
  }
  // the two walls facing away from the camera, drawn in the depth order with the
  // furniture so a desk behind the pod goes down before them, not over them
  // a wall running along x at a fixed z, with the door left out of it if the
  // door is on that wall
  function podWallX(g, x0, x1, z, pd, rail, ox, oy, tint) {
    var d = pd.door || {};
    var onThisWall = d.wall && Math.abs(z - (d.wall === 'north' ? pd.z - pd.d / 2 : pd.z + pd.d / 2)) < 0.001;
    if (!onThisWall) { podGlassWall(g, x0, z, x1, z, ox, oy, tint, rail); return; }
    podGlassWall(g, x0, z, d.x0, z, ox, oy, tint, rail);
    podGlassWall(g, d.x1, z, x1, z, ox, oy, tint, rail);
    // the door: a head rail over the opening, a stile either side, and the
    // threshold line on the floor so the way in is legible
    podPane(g, d.x0, z, d.x1, z, 1.98, 2.12, rail, ox, oy);
    podPost(g, d.x0, z, 0.10, 2.15, '#3f4756', ox, oy, 2);
    podPost(g, d.x1, z, 0.10, 2.15, '#3f4756', ox, oy, 2);
    var t0 = iso(g, d.x0, z, ox, oy), t1 = iso(g, d.x1, z, ox, oy);
    g.strokeStyle = 'rgba(60,68,82,0.55)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(t0.x, t0.y); g.lineTo(t1.x, t1.y); g.stroke();
  }
  // the two walls facing away from the camera, drawn in the depth order with the
  // furniture so a desk behind the pod goes down before them, not over them
  function podFar(g, pd, ox, oy) {
    var x0 = pd.x - pd.w / 2, x1 = pd.x + pd.w / 2;
    var z0 = pd.z - pd.d / 2, z1 = pd.z + pd.d / 2;
    var rail = '#525b69';
    podWallX(g, x0, x1, z0, pd, rail, ox, oy, 'rgba(196,222,236,0.17)');
    podGlassWall(g, x0, z0, x0, z1, ox, oy, 'rgba(196,222,236,0.17)', rail);
    podPost(g, x0, z0, 0.02, 2.24, '#3f4756', ox, oy);
    podPost(g, x1, z0, 0.02, 2.24, '#3f4756', ox, oy);
    podPost(g, x0, z1, 0.02, 2.24, '#3f4756', ox, oy);
  }
  function podNear(g, pd, ox, oy) {
    var x0 = pd.x - pd.w / 2, x1 = pd.x + pd.w / 2;
    var z0 = pd.z - pd.d / 2, z1 = pd.z + pd.d / 2;
    var rail = '#525b69';
    podGlassWall(g, x1, z0, x1, z1, ox, oy, 'rgba(186,216,232,0.11)', rail);
    podWallX(g, x0, x1, z1, pd, rail, ox, oy, 'rgba(186,216,232,0.11)');
    podPost(g, x1, z1, 0.02, 2.24, '#3f4756', ox, oy);
  }

  // Cast shadows along the same sun as the first-person room: it stands low on
  // the -x side, so a shadow runs out to +x and its far edge is sheared by the
  // height of the thing casting it. The footprint slid sideways reads as a
  // second piece of furniture; the footprint extended along the ray does not.
  var SUN = 0.42;   // room units of shadow per unit of height
  // Half the opacity and a feathered edge: the shadow is here to stop the
  // furniture floating, not to be a second drawing of it. At full strength it
  // arrived as a crisp block a third darker than the floor, which is a different
  // register from the soft, warm, flat-shaded room around it.
  var SHADOW_GAIN = 0.5;
  var SHADOW_BLUR = 1.3;   // art pixels
  function shadow(g, x, z, w, d, ox, oy, alpha, h) {
    if (window.__noShadow) return;
    var len = (h === undefined ? 0.8 : h) * SUN;
    var a = iso(g, x, z, ox, oy), b = iso(g, x + w + len, z, ox, oy);
    var c = iso(g, x + w + len, z + d, ox, oy), e = iso(g, x, z + d, ox, oy);
    g.save();
    try { g.filter = 'blur(' + SHADOW_BLUR + 'px)'; } catch (err) {}
    g.fillStyle = 'rgba(34,22,12,' + (alpha || 0.22) * SHADOW_GAIN + ')';
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(c.x, c.y); g.lineTo(e.x, e.y); g.closePath(); g.fill();
    g.restore();
  }

  // a person's shadow: their own narrow footprint, long, with the head end
  // rounded, so it reads as a person and not as a small box
  function personShadow(g, p, ox, oy) {
    if (window.__noShadow) return;
    var len = 1.62 * SUN;
    var a = iso(g, p.x - 0.17, p.z - 0.17, ox, oy), b = iso(g, p.x + 0.17 + len, p.z - 0.17, ox, oy);
    var c = iso(g, p.x + 0.17 + len, p.z + 0.17, ox, oy), e = iso(g, p.x - 0.17, p.z + 0.17, ox, oy);
    var hd = iso(g, p.x + len, p.z, ox, oy);
    g.save();
    try { g.filter = 'blur(' + SHADOW_BLUR + 'px)'; } catch (err) {}
    g.fillStyle = 'rgba(34,22,12,' + 0.30 * SHADOW_GAIN + ')';
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(c.x, c.y); g.lineTo(e.x, e.y); g.closePath(); g.fill();
    g.beginPath(); g.ellipse(hd.x, hd.y, 7, 4, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  // the same chair the desks get: base, seat, back, so the meeting table is not
  // ringed by navy cubes
  function meetingChair(g, x, z, ox, oy) {
    var b = iso(g, x, z, ox, oy);
    rect(g, b.x - 6, b.y - 2, 13, 2, '#20243a');
    rect(g, b.x - 1, b.y - 4, 2, 3, '#3a3f55');
    rect(g, b.x - 6, b.y - 8, 12, 5, '#2b2f42');
    rect(g, b.x - 6, b.y - 20, 12, 3, '#3a3f55');
    rect(g, b.x - 6, b.y - 20, 2, 13, '#252a40');
    rect(g, b.x + 5, b.y - 20, 2, 13, '#252a40');
  }

  function desk(g, d, ox, oy) {
    var h = 11;
    shadow(g, d.x - d.w / 2, d.z - d.d / 2, d.w, d.d, ox, oy, 0.30, 0.78);
    // legs
    var l1 = iso(g, d.x - d.w / 2 + 0.1, d.z + d.d / 2 - 0.1, ox, oy);
    var l2 = iso(g, d.x + d.w / 2 - 0.1, d.z + d.d / 2 - 0.1, ox, oy);
    rect(g, l1.x - 1, l1.y - h, 2, h, C.woodDark);
    rect(g, l2.x - 1, l2.y - h, 2, h, C.woodDark);
    // top and the panel under it
    box(g, d.x - d.w / 2, d.z - d.d / 2, d.w, d.d, h, C.woodTop, C.woodDark, C.wood, ox, oy);
    var m = iso(g, d.x, d.z, ox, oy);
    // warm pool from the desk lamp
    g.fillStyle = 'rgba(255,206,120,0.20)';
    g.beginPath(); g.ellipse(m.x + 7, m.y - h + 1, 9, 4, 0, 0, Math.PI * 2); g.fill();
    // CRT: stand, bezel, lit screen
    rect(g, m.x - 2, m.y - h - 3, 5, 3, '#b3ad9b');
    rect(g, m.x - 5, m.y - h - 14, 11, 11, '#cfc9b6');
    rect(g, m.x - 4, m.y - h - 13, 9, 8, '#ddd7c4');
    rect(g, m.x - 3, m.y - h - 12, 7, 6, C.screen);
    rect(g, m.x - 2, m.y - h - 11, 4, 1, C.screenGlow);
    rect(g, m.x - 3, m.y - h - 7, 7, 1, '#1f5a4c');
    // keyboard in front of the screen
    var kbY = m.y - h + (d.side ? -1 : 2);
    rect(g, m.x - 4, kbY, 9, 3, '#cfc8b4');
    rect(g, m.x - 3, kbY + 1, 7, 1, '#b7b0a0');
    // papers and a mug
    rect(g, m.x + 6, m.y - h, 4, 2, '#e8e0c8');
    rect(g, m.x - 9, m.y - h - 1, 3, 2, '#c05a44');
    // the second screen: a small open laptop to the side of the CRT
    rect(g, m.x - 11, m.y - h - 5, 6, 4, '#b8b2a0');
    rect(g, m.x - 11, m.y - h - 9, 6, 4, '#cfc9b6');
    rect(g, m.x - 10, m.y - h - 8, 4, 3, C.screen);
    // desk lamp: arm and shade
    rect(g, m.x + 8, m.y - h - 10, 1, 10, C.metal);
    rect(g, m.x + 6, m.y - h - 13, 6, 3, C.lamp);
    rect(g, m.x + 7, m.y - h - 10, 4, 1, '#ffe6a8');
  }

  function person(g, p, room, ox, oy, wallH, pi) {
    var b = iso(g, p.x, p.z, ox, oy);
    var col = C.shirt[(p.role.length + p.role.charCodeAt(0)) % C.shirt.length];
    var skin = C.skin[p.role.charCodeAt(0) % C.skin.length];
    var hair = ['#2b2118', '#5a3a22', '#8a6a3a', '#1b1e33'][p.role.charCodeAt(1) % 4];
    shadow(g, p.x - 0.22, p.z - 0.22, 0.44, 0.44, ox, oy, 0.34, 1.55);
    // chair: five-star base, seat, back
    rect(g, b.x - 6, b.y - 2, 13, 2, '#20243a');
    rect(g, b.x - 1, b.y - 3, 2, 3, '#3a3f55');
    rect(g, b.x - 6, b.y - 7, 12, 5, '#2b2f42');
    rect(g, b.x - 6, b.y - 21, 12, 3, '#3a3f55');
    rect(g, b.x - 6, b.y - 21, 2, 15, '#252a40');
    rect(g, b.x + 5, b.y - 21, 2, 15, '#252a40');
    // body, arms, head
    rect(g, b.x - 4, b.y - 18, 9, 12, col);
    rect(g, b.x - 6, b.y - 16, 3, 8, col);
    rect(g, b.x + 4, b.y - 16, 3, 8, col);
    rect(g, b.x - 3, b.y - 24, 7, 7, skin);
    rect(g, b.x - 3, b.y - 25, 7, 3, hair);
    rect(g, b.x - 4, b.y - 24, 2, 4, hair);
    pending.push({ i: pi, x: b.x, y: b.y, role: p.role, state: p.state });
  }

  var pending = [], hi = -1, lastRoom = null, lastCanvas = null, baseCanvas = null;

  function contentBox(g, W, H) {
    try {
      var d = g.getImageData(0, 0, W, H).data;
      var x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (var y = 0; y < H; y++) {
        for (var x = 0; x < W; x++) {
          if (d[(y * W + x) * 4 + 3] > 8) {
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
        }
      }
      if (x1 < 0) return null;
      var pad = 2;
      x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
      x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
      return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    } catch (e) { return null; }
  }
  // One name at a time, and only the desk you are pointing at or have picked.
  // Ten white bubbles over a floor is the label soup he complained about on the
  // city, and it buries the room the page exists to show.
  function labels(g, W) {
    var one = pending.filter(function (it) { return it.i === hi; });
    if (!one.length) return;
    g.font = 'bold 6px ui-monospace, monospace';
    var placed = [];
    one.forEach(function (it) {
      var w = Math.ceil(g.measureText(it.role).width) + 12;
      var lx = Math.round(it.x - w / 2), ly = Math.round(it.y - 34);
      lx = Math.max(2, Math.min(W - w - 2, lx));
      var guard = 0;
      while (guard++ < 40) {
        var hit = placed.some(function (r) { return lx < r.x + r.w + 2 && lx + w + 2 > r.x && ly < r.y + r.h + 2 && ly + 11 + 2 > r.y; });
        if (!hit) break;
        ly -= 14;
      }
      placed.push({ x: lx, y: ly, w: w, h: 11 });
      g.fillStyle = C.bubble; g.fillRect(lx, ly, w, 11);
      g.fillStyle = C.bubbleEdge; g.fillRect(lx, ly + 11, w, 1); g.fillRect(lx, ly, 1, 11); g.fillRect(lx + w - 1, ly, 1, 11);
      g.fillStyle = '#2a2118';
      g.fillText(it.role, lx + 8, ly + 8);
      var st = it.state === 'working' ? '#4f8a52' : (it.state === 'blocked' ? '#c0392b' : (it.state === 'waiting' ? '#d99a1f' : '#9a8264'));
      g.fillStyle = st; g.fillRect(lx + 3, ly + 4, 3, 3);
      g.fillStyle = C.bubbleEdge;
      var sx = Math.round(it.x);
      g.fillRect(sx, ly + 12, 1, Math.max(2, it.y - 22 - (ly + 12)));
    });
  }

  function plant(g, pl, ox, oy) {
    var b = iso(g, pl.x, pl.z, ox, oy);
    rect(g, b.x - 3, b.y - 6, 6, 5, C.pot);
    g.fillStyle = C.plant;
    g.beginPath(); g.moveTo(b.x - 5, b.y - 8); g.lineTo(b.x, b.y - 18); g.lineTo(b.x + 5, b.y - 8); g.closePath(); g.fill();
  }

  function hover(i) {
    if (i === hi) return;
    hi = (typeof i === 'number') ? i : -1;
    if (lastRoom) draw(lastRoom);
  }
  // which desk is under the pointer, in the canvas's own pixels
  function pick(cssX, cssY) {
    if (!lastCanvas || !pending.length) return -1;
    var r = lastCanvas.getBoundingClientRect();
    if (!r.width || !r.height) return -1;
    var ax = (cssX - r.left) * lastCanvas.width / r.width;
    var ay = (cssY - r.top) * lastCanvas.height / r.height;
    var best = -1, bestD = 1e9;
    pending.forEach(function (it) {
      var d = Math.hypot(it.x - ax, (it.y - 12) - ay);
      if (d < bestD) { bestD = d; best = it.i; }
    });
    return bestD < 26 ? best : -1;
  }
  window.ROOM_2D = { draw: draw, hover: hover, pick: pick, PX: PX };
})();
