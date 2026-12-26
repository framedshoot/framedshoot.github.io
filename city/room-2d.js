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
    return c;
  }

  function iso(g, x, z, ox, oy) {
    return { x: ox + (x - z) * TILE, y: oy + (x + z) * TILE * 0.5 };
  }

  var C = {
    floorA: '#8d5c2c', floorB: '#9a6632', floorC: '#7d5026',
    wall: '#262a44', wallTop: '#31365a', skirting: '#1b1e33',
    wood: '#8a5326', woodDark: '#6b3f1c', woodTop: '#a8683a',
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
    var W = Math.ceil((room.w + room.d) * TILE) + 24;
    var H = Math.ceil((room.w + room.d) * TILE * 0.5) + 96;
    fitScale(W, H);
    var c = make(W, H), g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    ox = room.d * TILE + 12;
    oy = 70;

    // floor tiles
    for (var x = 0; x < Math.ceil(room.w); x++) {
      for (var z = 0; z < Math.ceil(room.d); z++) {
        var p = iso(g, x, z, ox, oy), q = iso(g, x + 1, z, ox, oy), r = iso(g, x + 1, z + 1, ox, oy), s = iso(g, x, z + 1, ox, oy);
        g.fillStyle = ((x + z) % 2) ? C.floorA : C.floorB;
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.lineTo(r.x, r.y); g.lineTo(s.x, s.y); g.closePath(); g.fill();
        if (z % 4 === 0) { g.fillStyle = C.floorC; g.fillRect(p.x, p.y, 1, 1); }
      }
    }

    // a rug in the middle of the floor, so the room is not a bare plane
    room.props.filter(function (p) { return p.kind === 'rug'; }).forEach(function (rg) {
      var r1 = iso(g, rg.x - rg.w / 2, rg.z - rg.d / 2, ox, oy), r2 = iso(g, rg.x + rg.w / 2, rg.z - rg.d / 2, ox, oy);
      var r3 = iso(g, rg.x + rg.w / 2, rg.z + rg.d / 2, ox, oy), r4 = iso(g, rg.x - rg.w / 2, rg.z + rg.d / 2, ox, oy);
      g.fillStyle = '#7a4433';
      g.beginPath(); g.moveTo(r1.x, r1.y); g.lineTo(r2.x, r2.y); g.lineTo(r3.x, r3.y); g.lineTo(r4.x, r4.y); g.closePath(); g.fill();
      g.fillStyle = '#8a4a36';
      g.beginPath(); g.moveTo(r1.x + 4, r1.y + 2); g.lineTo(r2.x - 2, r2.y + 4); g.lineTo(r3.x - 4, r3.y - 2); g.lineTo(r4.x + 2, r4.y - 4); g.closePath(); g.fill();
    });

    // back and left walls, drawn as the two planes of the cutaway
    var wallH = room.h * TILE * 0.62;
    var w0 = iso(g, 0, 0, ox, oy), w1 = iso(g, room.w, 0, ox, oy), w2 = iso(g, 0, room.d, ox, oy);
    g.fillStyle = C.wall;
    g.beginPath(); g.moveTo(w0.x, w0.y); g.lineTo(w1.x, w1.y); g.lineTo(w1.x, w1.y - wallH); g.lineTo(w0.x, w0.y - wallH); g.closePath(); g.fill();
    g.fillStyle = C.wallTop;
    g.beginPath(); g.moveTo(w0.x, w0.y); g.lineTo(w2.x, w2.y); g.lineTo(w2.x, w2.y - wallH); g.lineTo(w0.x, w0.y - wallH); g.closePath(); g.fill();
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
      g.fillStyle = 'rgba(255,214,140,0.16)';
      var f1 = iso(g, 0.2, win.z, ox, oy), f2 = iso(g, 0.2, win.z + win.w, ox, oy);
      var f3 = iso(g, 2.2, win.z + win.w, ox, oy), f4 = iso(g, 2.2, win.z, ox, oy);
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
      var a = iso(g, bd.x - bd.w / 2, 0.02, ox, oy), b = iso(g, bd.x + bd.w / 2, 0.02, ox, oy);
      var topY = wallH * 0.05, botY = wallH * 0.99;
      g.fillStyle = '#e9e2cf';
      g.beginPath(); g.moveTo(a.x, a.y - topY); g.lineTo(b.x, b.y - topY);
      g.lineTo(b.x, b.y - botY); g.lineTo(a.x, a.y - botY); g.closePath(); g.fill();
      g.strokeStyle = '#b9b09a'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(a.x, a.y - botY); g.lineTo(b.x, b.y - botY); g.stroke();
      if (room.board) {
        g.save();
        g.translate(a.x + 12, a.y - botY + 16);
        g.rotate(0.4636);
        g.fillStyle = '#2a2118';
        g.font = 'bold 6px ui-monospace, monospace';
        g.fillText(room.board.title, 0, 0);
        g.font = '5px ui-monospace, monospace';
        g.fillStyle = '#4a3d2a';
        for (var ln = 0; ln < room.board.lines.length; ln++) {
          g.fillText(room.board.lines[ln], 0, 7 + ln * 5);
        }
        g.restore();
      }
    });

    // everything else in depth order
    var items = [];
    room.desks.forEach(function (d, i) { items.push({ z: d.z + d.d, draw: function () { desk(g, d, ox, oy); } }); });
    room.people.forEach(function (p) { items.push({ z: p.z + 0.2, draw: function () { person(g, p, room, ox, oy, wallH); } }); });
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
    room.props.filter(function (p) { return p.kind === 'bin'; }).forEach(function (bn) {
      items.push({ z: bn.z + 0.2, draw: function () {
        box(g, bn.x - 0.18, bn.z - 0.18, 0.36, 0.36, 12, '#4a4f63', '#2b2f42', '#3a3f55', ox, oy);
      } });
    });
    items.sort(function (a, b) { return a.z - b.z; }).forEach(function (it) { it.draw(); });
    labels(g, W);

    return c;
  }

  function desk(g, d, ox, oy) {
    var h = 10;
    box(g, d.x - d.w / 2, d.z - d.d / 2, d.w, d.d, h, C.woodTop, C.woodDark, C.wood, ox, oy);
    // CRT on the desk
    var m = iso(g, d.x, d.z, ox, oy);
    rect(g, m.x - 4, m.y - h - 12, 9, 8, C.crt);
    rect(g, m.x - 3, m.y - h - 11, 6, 5, C.screen);
    rect(g, m.x - 2, m.y - h - 10, 4, 1, C.screenGlow);
    // lamp
    rect(g, m.x + 6, m.y - h - 9, 2, 8, C.metal);
    rect(g, m.x + 4, m.y - h - 12, 6, 3, C.lamp);
    // papers
    rect(g, m.x - 9, m.y - h - 1, 4, 2, '#e8e0c8');
  }

  function person(g, p, room, ox, oy, wallH) {
    var b = iso(g, p.x, p.z, ox, oy);
    var col = C.shirt[(p.role.length + p.role.charCodeAt(0)) % C.shirt.length];
    var skin = C.skin[p.role.charCodeAt(0) % C.skin.length];
    // chair: seat, back and legs, behind the person
    var fwd = p.facing || -1;
    rect(g, b.x - 5, b.y - 5, 11, 4, '#2b2f42');          // seat
    rect(g, b.x - 5, b.y - 1, 2, 2, '#1b1e33');           // legs
    rect(g, b.x + 4, b.y - 1, 2, 2, '#1b1e33');
    rect(g, b.x - 5, b.y - 15, 11, 3, '#3a3f55');         // back top
    rect(g, b.x - 5, b.y - 15, 2, 11, '#2b2f42');         // back posts
    rect(g, b.x + 4, b.y - 15, 2, 11, '#2b2f42');
    // body
    rect(g, b.x - 3, b.y - 16, 6, 8, col);
    rect(g, b.x - 2, b.y - 20, 4, 4, skin);
    pending.push({ x: b.x, y: b.y, role: p.role, state: p.state });
  }

  var pending = [];
  function labels(g, W) {
    g.font = 'bold 6px ui-monospace, monospace';
    var placed = [];
    pending.sort(function (a, b) { return a.y - b.y; });
    pending.forEach(function (it) {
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
    pending = [];
  }

  function plant(g, pl, ox, oy) {
    var b = iso(g, pl.x, pl.z, ox, oy);
    rect(g, b.x - 3, b.y - 6, 6, 5, C.pot);
    g.fillStyle = C.plant;
    g.beginPath(); g.moveTo(b.x - 5, b.y - 8); g.lineTo(b.x, b.y - 18); g.lineTo(b.x + 5, b.y - 8); g.closePath(); g.fill();
  }

  window.ROOM_2D = { draw: draw, PX: PX };
})();
