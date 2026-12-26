// The isometric view of the same room. Pixel-art register: everything is drawn
// at a low internal resolution and blown up without smoothing.
(function () {
  var PX = 3;                     // screen pixels per art pixel
  var TILE = 16;                  // art pixels per metre-ish tile unit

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

    // back walls
    var wallH = room.h * TILE * 0.72;
    var w0 = iso(g, 0, 0, ox, oy), w1 = iso(g, room.w, 0, ox, oy), w2 = iso(g, 0, room.d, ox, oy);
    g.fillStyle = C.wall;
    g.beginPath(); g.moveTo(w0.x, w0.y); g.lineTo(w1.x, w1.y); g.lineTo(w1.x, w1.y - wallH); g.lineTo(w0.x, w0.y - wallH); g.closePath(); g.fill();
    g.fillStyle = C.wallTop;
    g.beginPath(); g.moveTo(w0.x, w0.y); g.lineTo(w2.x, w2.y); g.lineTo(w2.x, w2.y - wallH); g.lineTo(w0.x, w0.y - wallH); g.closePath(); g.fill();

    // windows on the left wall, warm light
    room.props.filter(function (p) { return p.kind === 'window'; }).forEach(function (win) {
      var a = iso(g, win.x, win.z, ox, oy), b = iso(g, win.x, win.z + win.w, ox, oy);
      g.fillStyle = '#f2c46a';
      g.beginPath(); g.moveTo(a.x, a.y - wallH * 0.15); g.lineTo(b.x, b.y - wallH * 0.15);
      g.lineTo(b.x, b.y - wallH * 0.72); g.lineTo(a.x, a.y - wallH * 0.72); g.closePath(); g.fill();
      g.fillStyle = '#ffe6a8';
      g.beginPath(); g.moveTo(a.x, a.y - wallH * 0.2); g.lineTo(b.x, b.y - wallH * 0.2);
      g.lineTo(b.x, b.y - wallH * 0.5); g.lineTo(a.x, a.y - wallH * 0.5); g.closePath(); g.fill();
    });

    // shelves along the back wall
    room.shelves.forEach(function (s) {
      box(g, s.x - 0.4, s.z - 0.35, 0.8, 0.35, s.h * TILE * 0.7, C.woodTop, C.woodDark, C.wood, ox, oy);
      for (var b = 0; b < 5; b++) {
        var p = iso(g, s.x - 0.34, s.z - 0.32, ox, oy);
        rect(g, p.x - 1, p.y - 8 - b * 5, 7, 2, ['#c05a44', '#3f6fae', '#a87c1f', '#4f8a52', '#b5557f'][b % 5]);
      }
    });

    // whiteboard on the far wall
    room.props.filter(function (p) { return p.kind === 'board'; }).forEach(function (bd) {
      var a = iso(g, bd.x - bd.w / 2, room.d - 0.2, ox, oy), b = iso(g, bd.x + bd.w / 2, room.d - 0.2, ox, oy);
      g.fillStyle = '#e9e2cf';
      g.beginPath(); g.moveTo(a.x, a.y - wallH * 0.35); g.lineTo(b.x, b.y - wallH * 0.35);
      g.lineTo(b.x, b.y - wallH * 0.85); g.lineTo(a.x, a.y - wallH * 0.85); g.closePath(); g.fill();
      g.strokeStyle = '#c05a44'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(a.x + 6, a.y - wallH * 0.6); g.lineTo(b.x - 14, b.y - wallH * 0.75); g.stroke();
    });

    // everything else in depth order
    var items = [];
    room.desks.forEach(function (d, i) { items.push({ z: d.z + d.d, draw: function () { desk(g, d, ox, oy); } }); });
    room.people.forEach(function (p) { items.push({ z: p.z + 0.2, draw: function () { person(g, p, room, ox, oy, wallH); } }); });
    room.props.filter(function (p) { return p.kind === 'plant'; }).forEach(function (pl) {
      items.push({ z: pl.z, draw: function () { plant(g, pl, ox, oy); } });
    });
    items.sort(function (a, b) { return a.z - b.z; }).forEach(function (it) { it.draw(); });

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
    // chair
    rect(g, b.x - 4, b.y - 4, 9, 3, '#2b2f42');
    rect(g, b.x - 4, b.y - 14, 3, 11, '#2b2f42');
    // body
    rect(g, b.x - 3, b.y - 16, 6, 8, col);
    rect(g, b.x - 2, b.y - 20, 4, 4, skin);
    // label
    var label = p.role + ' · ' + p.state;
    g.font = '6px monospace';
    var w = Math.ceil(g.measureText(label).width) + 8;
    var lx = Math.round(b.x - w / 2), ly = Math.round(b.y - 34);
    g.fillStyle = C.bubble; g.fillRect(lx, ly, w, 10);
    g.fillStyle = C.bubbleEdge; g.fillRect(lx, ly + 10, w, 1); g.fillRect(lx, ly, 1, 10); g.fillRect(lx + w - 1, ly, 1, 10);
    g.fillStyle = '#2a2118';
    g.fillText(label, lx + 4, ly + 7);
  }

  function plant(g, pl, ox, oy) {
    var b = iso(g, pl.x, pl.z, ox, oy);
    rect(g, b.x - 3, b.y - 6, 6, 5, C.pot);
    g.fillStyle = C.plant;
    g.beginPath(); g.moveTo(b.x - 5, b.y - 8); g.lineTo(b.x, b.y - 18); g.lineTo(b.x + 5, b.y - 8); g.closePath(); g.fill();
  }

  window.ROOM_2D = { draw: draw, PX: PX };
})();
