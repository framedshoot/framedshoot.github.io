/* Operations City - 3D renderer.
   Real geometry, real perspective camera. The data (buildings, companies,
   state.json) is shared with the 2D renderer; only the space is new. */
(function () {
  'use strict';

  var TW = 60;                                   // world px per tile, as in the 2D build
  var S = 1 / TW;                                // three.js units per world px
  var COLS = 3, ROWS = 4;
  var PLOT = 3.9, ROAD = 1.05, MARGIN = 1.15;
  var W = COLS * PLOT + (COLS - 1) * ROAD;
  var H = ROWS * PLOT + (ROWS - 1) * ROAD;

  var PAL = { cream: '#f4e9d7', plate: '#e7dbc0', verge: '#d9cfae', road: '#a2917a',
              kerb: '#efe6d0', earth: '#a58c68', plot: '#e9dfc6' };

  var canvas = document.getElementById('city');
  var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
  renderer.setClearColor(new THREE.Color(PAL.cream), 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  var scene = new THREE.Scene();
  scene.fog = new THREE.Fog(new THREE.Color(PAL.cream), 26, 60);

  var camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400);

  var COARSE = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  // The light is city-light.js's now. It takes out every light it finds in the
  // scene and puts its own sun, hemisphere and fill in their place, so nothing of
  // mine is added here; its frame() and render() are called from the loop below.
  var LIGHT = null;
  // the architecture module owns the town: ground, streets, river, bridge, houses,
  // trees, cars and the ten towers. city3d keeps the crew, the labels, the picking
  // and the camera.
  var ARCH_ON = !!window.CITY_ARCH_ON, ARCH = null;

  function px(v) { return v * S; }   // world px -> units (heights only)

  // ---------------------------------------------------------------- ground
  var plate = new THREE.Group();
  if (!ARCH_ON) scene.add(plate);

  // the ground runs on well past the block, so at 1x you never see where it ends
  var slab = new THREE.Mesh(
    new THREE.BoxGeometry(W + 8, 0.34, H + 8),
    new THREE.MeshLambertMaterial({ color: new THREE.Color(PAL.plate) })
  );
  slab.position.set(W / 2, -0.17, H / 2);
  slab.receiveShadow = true;
  plate.add(slab);

  // no paler apron round the block: the roads and the plots say where the city is

  // ---------------------------------------------------------------- land test
  // One rule for everything that gets placed: cars, trees, houses, scatter.
  // Nothing may be placed in the water. When the river bends, this is the only
  // function that has to learn the new shape - the placements keep calling it.
  var RIVER_X0 = W + 3.2, RIVER_X1 = W + 9.9, RIVER_MARGIN = 0.8;
  function inWater(x, z) {
    return x > RIVER_X0 - RIVER_MARGIN && x < RIVER_X1 + RIVER_MARGIN;
  }

  var roadMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(PAL.road) });
  var plotMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(PAL.plot) });

  (function plots() {
    var im = new THREE.InstancedMesh(new THREE.BoxGeometry(PLOT, 0.03, PLOT), plotMat, COLS * ROWS);
    im.receiveShadow = true;
    var m = new THREE.Matrix4(), n = 0;
    for (var i = 0; i < COLS; i++) {
      for (var j = 0; j < ROWS; j++) {
        m.makeTranslation(i * (PLOT + ROAD) + PLOT / 2, 0.026, j * (PLOT + ROAD) + PLOT / 2);
        im.setMatrixAt(n++, m);
      }
    }
    im.instanceMatrix.needsUpdate = true;
    plate.add(im);
  })();
  // road strips between the plots - they run on past the block, so the ground
  // beyond it reads as the rest of the city instead of empty sand.
  // One instanced mesh per direction: the whole street grid is two draw calls.
  var OUT = 25;                          // the slab reaches 25 units (100 m) past the block
  (function roads() {
    var xs = [], zs = [], gx, gz;
    for (var r = 1; r < COLS; r++) xs.push(r * (PLOT + ROAD) - ROAD / 2);
    for (gx = -OUT; gx < W + OUT; gx += (PLOT + ROAD)) {
      if (!(gx > -MARGIN && gx < W + MARGIN)) xs.push(gx);
    }
    for (var r2 = 1; r2 < ROWS; r2++) zs.push(r2 * (PLOT + ROAD) - ROAD / 2);
    for (gz = -OUT; gz < H + OUT; gz += (PLOT + ROAD)) {
      if (!(gz > -MARGIN && gz < H + MARGIN)) zs.push(gz);
    }
    // roads stop at the near bank. A river is one band, not a grid of tiles:
    // letting the street grid run over the water is what made it read as canals
    var bankX = W + 3.2;
    xs = xs.filter(function (x) { return x < bankX; });
    var geoX = new THREE.BoxGeometry(ROAD, 0.02, H + 2 * OUT);
    var geoZ = new THREE.BoxGeometry(bankX + OUT, 0.02, ROAD);
    var imX = new THREE.InstancedMesh(geoX, roadMat, xs.length);
    var imZ = new THREE.InstancedMesh(geoZ, roadMat, zs.length);
    var m = new THREE.Matrix4();
    xs.forEach(function (x, i) { m.makeTranslation(x, 0.02, H / 2); imX.setMatrixAt(i, m); });
    zs.forEach(function (z, i) { m.makeTranslation((bankX - OUT) / 2, 0.02, z); imZ.setMatrixAt(i, m); });
    imX.instanceMatrix.needsUpdate = true; imZ.instanceMatrix.needsUpdate = true;
    plate.add(imX, imZ);
  })();

  // Two banks: the work city on this side, houses across the water, one bridge.
  // The far ring of identical boxes is gone - it cost a draw call and made the
  // city look like a spreadsheet. Landscape instead: grass, river, houses, trees.
  (function landscape() {
    var gseed = 7, grnd = function () { gseed = (gseed * 1103515245 + 12345) % 2147483648; return gseed / 2147483648; };
    var bz = H * 0.5;                           // the bridge, and the middle of the river
    var RX0 = RIVER_X0, RX1 = RIVER_X1;           // the water: wide enough to read, not a sea
    var FARM = W + 12.4;                        // the far bank, close enough to stay in frame

    // the ground ends just past the map instead of running 180 units into flat
    // green: on a phone that sprawl was filling a third of the screen with nothing
    var grass = new THREE.Mesh(new THREE.PlaneGeometry(360, 360),
      new THREE.MeshLambertMaterial({ color: new THREE.Color('#6f7f57') }));
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(W / 2, -0.06, H / 2);
    grass.receiveShadow = true;
    scene.add(grass);

    // a treeline on the map's own far edge: without it the horizon is a soft
    // cream fade; with it the top of the frame ends on something
    (function treeline() {
      var n = 44, tl = new THREE.InstancedMesh(new THREE.ConeGeometry(0.55, 1.5, 5),
        new THREE.MeshLambertMaterial({ color: new THREE.Color('#4d5c42') }), n);
      var tm = new THREE.Matrix4(), tq = new THREE.Quaternion(), tp = new THREE.Vector3(), ts = new THREE.Vector3();
      for (var i2 = 0; i2 < n; i2++) {
        var tx = -3.4 - grnd() * 3.4, tz = -2 + (H + 4) * (i2 / (n - 1));
        var sc = 0.8 + grnd() * 0.7;
        tp.set(tx, 0.75 * sc, tz); ts.set(sc, sc, sc);
        tm.compose(tp, tq, ts); tl.setMatrixAt(i2, tm);
      }
      tl.instanceMatrix.needsUpdate = true;
      scene.add(tl);
    })();

    var water = new THREE.Mesh(new THREE.PlaneGeometry(RX1 - RX0, 360),
      new THREE.MeshLambertMaterial({ color: new THREE.Color('#48798a') }));
    water.rotation.x = -Math.PI / 2;
    water.position.set((RX0 + RX1) / 2, -0.05, H / 2);
    scene.add(water);
    [RX0, RX1].forEach(function (bx) {
      var bank = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 360),
        new THREE.MeshLambertMaterial({ color: new THREE.Color('#8b9770') }));
      bank.rotation.x = -Math.PI / 2;
      bank.position.set(bx, -0.042, H / 2);
      scene.add(bank);
    });

    // a hamlet of small repeated houses on the far bank, gathered by the bridge
    // rather than scattered over the whole bank: the far side has to read as a
    // place the workers come from, and a place needs a shape
    var houses = [];
    for (var i = 0; i < 64; i++) {
      var hrow = Math.floor(i / 8), hcol = i % 8;
      houses.push({
        x: FARM + 1.2 + hrow * 1.55,
        z: bz - 6.6 + hcol * 1.7 + (hrow % 2 ? 0.75 : 0),
        w: 0.55 + grnd() * 0.28,
        h: 0.34 + grnd() * 0.2
      });
    }
    var hm = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: new THREE.Color('#c9b9a2') }), houses.length);
    var rm = new THREE.InstancedMesh(new THREE.ConeGeometry(0.78, 0.42, 4),
      new THREE.MeshLambertMaterial({ color: new THREE.Color('#8d5a44') }), houses.length);
    var m3 = new THREE.Matrix4(), q3 = new THREE.Quaternion(), p3 = new THREE.Vector3(), s3 = new THREE.Vector3();
    houses.forEach(function (h, k) {
      p3.set(h.x, h.h / 2, h.z); s3.set(h.w, h.h, h.w);
      m3.compose(p3, q3, s3); hm.setMatrixAt(k, m3);
      p3.set(h.x, h.h + 0.19, h.z); s3.set(h.w, 1, h.w);
      m3.compose(p3, q3, s3); rm.setMatrixAt(k, m3);
    });
    hm.instanceMatrix.needsUpdate = true; rm.instanceMatrix.needsUpdate = true;
    var HWALL = ['#e6d8bd', '#dcc9a8', '#efe4cd', '#d3c0a0'];
    var hc = new THREE.Color();
    houses.forEach(function (h2, k2) { hm.setColorAt(k2, hc.set(HWALL[k2 % HWALL.length])); });
    if (hm.instanceColor) hm.instanceColor.needsUpdate = true;
    plate.add(hm); plate.add(rm);
    var lane = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.0),
      new THREE.MeshLambertMaterial({ color: new THREE.Color('#a89a80') }));
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(FARM + 3.6, 0.012, bz);
    lane.receiveShadow = true;
    plate.add(lane);

    // trees on the far bank and along the water
    var spots = [];
    for (var t = 0; t < 260; t++) {
      var x = -30 + grnd() * (FARM + 30), z = -30 + grnd() * (H + 60);
      var inCity = x > -2 && x < W + 2 && z > -2 && z < H + 2;
      if (inCity || inWater(x, z)) continue;
      if (grnd() < 0.5) continue;
      spots.push({ x: x, z: z, s: 0.6 + grnd() * 0.8 });
    }
    if (spots.length) {
      var trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.07, 0.45, 5),
        new THREE.MeshLambertMaterial({ color: new THREE.Color('#6b533a') }), spots.length);
      var crown = new THREE.InstancedMesh(new THREE.ConeGeometry(0.40, 1.05, 6),
        new THREE.MeshLambertMaterial({ color: new THREE.Color('#5d7346') }), spots.length);
      var m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p4 = new THREE.Vector3(), s4 = new THREE.Vector3();
      spots.forEach(function (tr, k2) {
        p4.set(tr.x, 0.22 * tr.s, tr.z); s4.set(tr.s, tr.s, tr.s);
        m4.compose(p4, q4, s4); trunk.setMatrixAt(k2, m4);
        p4.set(tr.x, 0.88 * tr.s, tr.z);
        m4.compose(p4, q4, s4); crown.setMatrixAt(k2, m4);
      });
      trunk.instanceMatrix.needsUpdate = true; crown.instanceMatrix.needsUpdate = true;
      plate.add(trunk); plate.add(crown);
    }

    // one bridge, and the people on it are the ones who finished

    var deck = new THREE.Mesh(new THREE.BoxGeometry(RX1 - RX0 + 6, 0.18, 1.5),
      new THREE.MeshLambertMaterial({ color: new THREE.Color('#b9a583') }));
    deck.position.set((RX0 + RX1) / 2, 0.42, bz);
    deck.castShadow = true; deck.receiveShadow = true;
    plate.add(deck);
    [0.62, -0.62].forEach(function (off) {
      var rail = new THREE.Mesh(new THREE.BoxGeometry(RX1 - RX0 + 6, 0.06, 0.08),
        new THREE.MeshLambertMaterial({ color: new THREE.Color('#8a7a5e') }));
      rail.position.set((RX0 + RX1) / 2, 0.74, bz + off);
      plate.add(rail);
    });
    // the camera has to frame the water and the far bank, or none of it reads
    // a house is a box, not a point: give the fit its own half-width, or the
    // outermost roofs sit on the frame edge and get clipped
    window.__landmarks = { RX0: RX0, RX1: RX1, FARM: FARM, bz: bz };
    window.__cityFarFit = [[RX0, 0, bz], [RX1, 0, bz], [FARM + 7.4, 0, bz],
      [RX1, 0, bz - 11.8], [RX1, 0, bz + 11.8], [FARM + 7.4, 0, bz - 11.8], [FARM + 7.4, 0, bz + 11.8]];
  })();
  // (the street grid is built once, above; a second copy here was drawing
  // every road twice and crossing the water with a lattice of them)


  // and low neighbour blocks on the far side of those streets: one unit box,
  // scaled per instance, so the whole outer ring is a single draw call
  (function blocks() {
    var nbMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(PAL.verge) });
    var nseed = 11, nrnd = function () { nseed = (nseed * 1103515245 + 12345) % 2147483648; return nseed / 2147483648; };
    var spots = [];
    for (var bi = -6; bi < COLS + 6; bi++) {
      for (var bj = -6; bj < ROWS + 6; bj++) {
        var cx = bi * (PLOT + ROAD) + PLOT / 2, cz = bj * (PLOT + ROAD) + PLOT / 2;
        if (cx > -MARGIN && cx < W + MARGIN && cz > -MARGIN && cz < H + MARGIN) continue;
        if (cx > W + 3.2) continue;        // the far bank is the hamlet's, not more city
        var nring = Math.max(Math.abs(bi < 0 ? bi : (bi >= COLS ? bi - COLS + 1 : 0)),
                             Math.abs(bj < 0 ? bj : (bj >= ROWS ? bj - ROWS + 1 : 0)));
        if (nring <= 2) continue;
        if (nrnd() < 0.18) continue;
        spots.push({ x: cx, z: cz, h: 0.7 + nrnd() * 1.5, w: PLOT * (0.6 + nrnd() * 0.3), d: nrnd() * 0.5 });
      }
    }
    if (!spots.length) return;
    var im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), nbMat, spots.length);
    im.castShadow = true; im.receiveShadow = true;
    var m = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3();
    spots.forEach(function (b, i) {
      pv.set(b.x, b.h / 2, b.z);
      sv.set(b.w, b.h, b.w * (0.7 + b.d));
      m.compose(pv, q, sv);
      im.setMatrixAt(i, m);
    });
    im.instanceMatrix.needsUpdate = true;
    // a wall palette, per instance: one material, one draw call, but the eye can
    // tell one house from the next instead of a wall of one cream
    var WALLS = ['#e9dcc0', '#d8bf96', '#c8b18b', '#e3caa6', '#d2c3a6', '#dfd0b0'];
    var ROOFS = ['#a9613f', '#8f6a4a', '#7d6a5a', '#b0714a'];
    var col = new THREE.Color();
    spots.forEach(function (b, i) { im.setColorAt(i, col.set(WALLS[i % WALLS.length])); });
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    plate.add(im);
    // roofs in their own family: a box is only a house once it has a roof that
    // is not the colour of its wall. One instanced mesh, so one more draw call.
    var rmat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    var rim = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), rmat, spots.length);
    rim.castShadow = true; rim.receiveShadow = true;
    spots.forEach(function (b, i) {
      pv.set(b.x, b.h + 0.09, b.z);
      sv.set(b.w * 1.02, 0.18, b.w * (0.7 + b.d) * 1.02);
      m.compose(pv, q, sv);
      rim.setMatrixAt(i, m);
      rim.setColorAt(i, col.set(ROOFS[i % ROOFS.length]));
    });
    rim.instanceMatrix.needsUpdate = true;
    if (rim.instanceColor) rim.instanceColor.needsUpdate = true;
    plate.add(rim);
  })();

  // ---------------------------------------------------------------- facades
  function windowTexture(base, accent) {
    var c = document.createElement('canvas');
    c.width = 192; c.height = 192;
    var g = c.getContext('2d');
    g.fillStyle = base; g.fillRect(0, 0, 192, 192);
    // three windows across, three down; a warm lit one now and then
    var k = 0;
    for (var row = 0; row < 3; row++) {
      for (var col = 0; col < 3; col++) {
        k++;
        var x = 10 + col * 62, y = 14 + row * 62;
        g.fillStyle = 'rgba(0,0,0,.10)';
        g.fillRect(x - 3, y - 3, 50, 46);
        g.fillStyle = (k % 4 === 0) ? '#fdf0cf' : 'rgba(38,28,18,.30)';
        g.fillRect(x, y, 44, 40);
        g.fillStyle = 'rgba(255,255,255,.16)';
        g.fillRect(x, y, 44, 5);
      }
    }
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  var buildings = window.CITY_BUILDINGS || [];
  var accent = window.CITY_ACCENT || {};
  var LABELS = { head:'HQ', research:'RESEARCH', production:'PRODUCTION', publishing:'PUBLISHING',
    community:'COMMUNITY', learning:'LEARNING', testing:'TESTING', infra:'INFRASTRUCTURE',
    sales:'SALES', analysis:'ANALYSIS' };

  function place(b) {
    var o = [b.plot[0] * (PLOT + ROAD), b.plot[1] * (PLOT + ROAD)];
    return { x: o[0] + (b.ox || 0.3), y: o[1] + (b.oy || 0.3) };
  }

  function labelSprite(text) {  // kept for the concept view; the city uses HTML labels
    var pad = 8, size = 34;
    var c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = '600 ' + size + 'px Inter, system-ui, sans-serif';
    var w = Math.ceil(g.measureText(text).width) + pad * 2;
    c.width = w; c.height = size + pad * 2;
    g = c.getContext('2d');
    g.font = '600 ' + size + 'px Inter, system-ui, sans-serif';
    g.fillStyle = 'rgba(255,252,245,.95)';
    g.strokeStyle = 'rgba(120,92,58,.45)'; g.lineWidth = 3;
    var rr = 12;
    g.beginPath();
    g.moveTo(rr, 1); g.lineTo(c.width - rr, 1); g.quadraticCurveTo(c.width - 1, 1, c.width - 1, rr);
    g.lineTo(c.width - 1, c.height - rr); g.quadraticCurveTo(c.width - 1, c.height - 1, c.width - rr, c.height - 1);
    g.lineTo(rr, c.height - 1); g.quadraticCurveTo(1, c.height - 1, 1, c.height - rr);
    g.lineTo(1, rr); g.quadraticCurveTo(1, 1, rr, 1);
    g.closePath(); g.fill(); g.stroke();
    g.fillStyle = 'rgba(70,48,28,.96)';
    g.textBaseline = 'middle';
    g.fillText(text, pad, c.height / 2 + 1);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false }));
    var k = 0.020 / c.height;             // constant screen size, whatever the zoom
    sp.scale.set(c.width * k, c.height * k, 1);
    sp.renderOrder = 20;
    return sp;
  }

  var stage = canvas.parentNode;
  var labelLayer = document.createElement('div');
  labelLayer.className = 'lab-layer';
  stage.appendChild(labelLayer);
  // a label the layout has to move off its building keeps a leader line back to the
  // point it names, so a name is never floating in open ground with nothing joining
  // it to what it labels. Drawn under the pills, in the same space they are placed in.
  var SVGNS = 'http://www.w3.org/2000/svg';
  var leaderSvg = document.createElementNS(SVGNS, 'svg');
  leaderSvg.setAttribute('class', 'lab-leaders');
  stage.appendChild(leaderSvg);
  (function () {
    var st = document.createElement('style');
    st.textContent =
      '.lab-leaders{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible;z-index:2}' +
      '.lab-leaders line{stroke:rgba(112,84,52,.55);stroke-width:1;stroke-linecap:round}' +
      '.lab-leaders circle{fill:rgba(112,84,52,.7)}' +
      'html[data-city-hour="late"] .lab-leaders line,html[data-city-hour="blue"] .lab-leaders line{stroke:rgba(255,234,196,.55)}' +
      'html[data-city-hour="late"] .lab-leaders circle,html[data-city-hour="blue"] .lab-leaders circle{fill:rgba(255,234,196,.7)}';
    document.head.appendChild(st);
  })();
  function makeLeader() {
    var g = document.createElementNS(SVGNS, 'g');
    var ln = document.createElementNS(SVGNS, 'line');
    var dot = document.createElementNS(SVGNS, 'circle');
    dot.setAttribute('r', '2.2');
    g.appendChild(ln); g.appendChild(dot);
    g.style.display = 'none';
    leaderSvg.appendChild(g);
    return { g: g, line: ln, dot: dot };
  }
  var labels = [];
  function makeLabel(text) {
    var d = document.createElement('div');
    d.className = 'lab3d';
    d.textContent = text;
    labelLayer.appendChild(d);
    d._lead = makeLeader();
    return d;
  }

  // Every frame: put each label over its building, then push overlapping labels
  // apart so none ever sits on another, and keep them all below the stat chips.
  var v = new THREE.Vector3();
  var lastKey = '', stageW = 1, stageH = 1;
  // The arch module's own tier test compares the camera against its building centres
  // and never fires: from the default framing the nearest block is 26.8 units away and
  // its threshold is nine, and zooming in does not move the number at all, so the
  // cut-open tier is unreachable and the whole town draws flat. This decides the near
  // set here instead, from the camera to each block in the same units the blocks are
  // built in, so the cut-open tier is what it should be: the reward for coming close
  // enough that a floor reads as a floor, never something the overview pays for.
  var TIER_NEAR = 9;
  function tierPass() {
    if (!ARCH || !ARCH.setNear) return;
    var p = camera.position, ids = [];
    for (var i = 0; i < buildings.length; i++) {
      var b = buildings[i], q = place(b);
      var dx = p.x - (q.x + b.w / 2), dz = p.z - (q.y + b.d / 2);
      if (Math.sqrt(dx * dx + dz * dz) <= TIER_NEAR) ids.push(b.id);
    }
    ARCH.setNear(ids);
  }

  function layoutLabels() {
    // project against the camera as it is now, not as it was on the previous frame.
    // three.js only refreshes matrixWorldInverse inside render(), so a pass that runs
    // in the same frame the camera was moved (the arch fit does exactly that) projects
    // through the old matrix, and the key then says nothing changed so it never
    // corrects itself. That is what left every label ~300px right of its building.
    camera.updateMatrixWorld();
    if (camera.matrixWorldInverse && camera.matrixWorldInverse.copy) {
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    }
    if (ARCH && ARCH.setNear) tierPass();
    // one pass per camera change, not per frame. The camera's own position is in the
    // key because the arch module and the camera presets move it without touching
    // az/pol/dist, and a label laid out for the previous frame is a label in the grass
    var key = az.toFixed(4) + '|' + pol.toFixed(4) + '|' + dist.toFixed(3) + '|' +
              pan.x.toFixed(3) + '|' + pan.z.toFixed(3) + '|' + stageW + 'x' + stageH + '|' +
              camera.position.x.toFixed(3) + ',' + camera.position.y.toFixed(3) + ',' + camera.position.z.toFixed(3);
    if (key === lastKey) return;
    lastKey = key;
    var r = { width: stageW, height: stageH };
    var placed = [], pad = 3, top = TOP_PAD + 4;
    labels.forEach(function (l) {
      v.copy(l.anchor).project(camera);
      if (v.z > 1) { l.el.style.visibility = 'hidden'; return; }
      var x = (v.x * 0.5 + 0.5) * r.width;
      var y = (-v.y * 0.5 + 0.5) * r.height;
      l.ax = x; l.ay = y;                // the point on the building this name belongs to
      if (l.w == null) { l.w = l.el.offsetWidth || 60; l.h = l.el.offsetHeight || 18; }
      var w = l.w, h = l.h;
      l.box = { x: x - w / 2, y: y - h / 2, w: w, h: h, cx: x, cy: y };
      l.box.depth = v.z;
      l.size = 1 - v.z;                    // nearer to the camera reads bigger
      placed.push(l);
    });
    // biggest on screen first, so a far view keeps the labels that carry and
    // drops the ones that would have to be dragged away from their building
    placed.sort(function (a, b) { return (b.size || 0) - (a.size || 0) || a.box.depth - b.box.depth; });
    // Below 420px of stage width ten labels cannot be read. The map names the four
    // floors carrying the most desks and leaves the rest to the tap. Which four is
    // decided by the work, never by which labels happen to collide: a label that
    // appears or disappears because the camera moved is a map that lies.
    if (stageW <= 420) {
      var per = {};
      ((lastState && lastState.workers) || []).forEach(function (w) {
        per[w.company] = (per[w.company] || 0) + 1;
      });
      placed.sort(function (a, b) {
        return (per[b.id] || 0) - (per[a.id] || 0) || (b.size || 0) - (a.size || 0);
      });
      placed.forEach(function (l, i) { l.capRank = i; if (i >= 4) l.el.style.visibility = 'hidden'; });
      placed = placed.slice(0, 4);
    }
    var taken = [], dropped = [];
    // a speech bubble is an obstacle like a placed label. Without this the bubble
    // lands on a name and clips it to half a word.
    var bub = document.querySelector('.bub');
    if (bub) {
      var br = bub.getBoundingClientRect(), sr = canvas.parentElement.getBoundingClientRect();
      if (br.width > 1) taken.push({ x: br.left - sr.left, y: br.top - sr.top, w: br.width, h: br.height });
    }
    // no sliding sideways: a label sits on its own building or it is not shown.
    // Sliding is what turned a far view into a stack of tags over the middle.
    // Stepping it above or below its own building is a stagger, not a slide, and
    // it is what lets all ten names be readable at rest on a phone.
    function tryPlace(l, dy) {
      var b = { x: l.box.x, y: l.box.y + dy, w: l.box.w, h: l.box.h };
      // nudge a pill back inside the frame instead of dropping it: on a phone the
      // outermost buildings sit right on the edge and their names were being lost
      if (b.x + b.w > r.width - 2) b.x = r.width - 2 - b.w;
      if (b.x < 2) b.x = 2;
      if (b.y < top) b.y = top;             // clamp before testing, or the test lies
      for (var j = 0; j < taken.length; j++) {
        var t2 = taken[j];
        if (b.x < t2.x + t2.w + pad && b.x + b.w + pad > t2.x &&
            b.y < t2.y + t2.h + pad && b.y + b.h + pad > t2.y) return null;
      }
      if (b.x < 2 || b.x + b.w > r.width - 2 || b.y + b.h > r.height - 2) return null;
      return b;
    }
    placed.forEach(function (l) {
      var b = tryPlace(l, 0);
      if (!b) { dropped.push(l); return; }
      taken.push(b); l.box = b;
      l.el.style.visibility = 'visible';
      l.el.style.transform = 'translate(' + Math.round(b.x) + 'px,' + Math.round(b.y) + 'px)';
    });
    dropped.forEach(function (l) {
      var offs = [1.5, -1.5, 2.6, -2.6], k, b2;
      for (k = 0; k < offs.length; k++) {
        b2 = tryPlace(l, offs[k] * l.box.h);
        if (b2) {
          taken.push(b2);
          l.el.style.visibility = 'visible';
          l.el.style.transform = 'translate(' + Math.round(b2.x) + 'px,' + Math.round(b2.y) + 'px)';
          return;
        }
      }
      l.el.style.visibility = 'hidden';
    });
    // a phone names four floors. If one of those four cannot be placed, the next
    // floor by desks takes the slot: the map keeps four names rather than three and
    // a hole where a name should be
    if (stageW <= 420) {
      var shown = labels.filter(function (l) { return l.el.style.visibility !== 'hidden'; }).length;
      if (shown < 4) {
        labels.filter(function (l) {
          return l.el.style.visibility === 'hidden' && l.capRank != null && l.capRank >= 4 && l.ax != null && l.box;
        }).sort(function (a, b) { return a.capRank - b.capRank; }).forEach(function (l) {
          if (shown >= 4) return;
          var b3 = tryPlace(l, 0) || tryPlace(l, 1.5 * l.box.h) || tryPlace(l, -1.5 * l.box.h);
          if (!b3) return;
          taken.push(b3); l.box = b3;
          l.el.style.visibility = 'visible';
          l.el.style.transform = 'translate(' + Math.round(b3.x) + 'px,' + Math.round(b3.y) + 'px)';
          shown++;
        });
      }
    }
    // leaders last, so they read off the final boxes rather than the intended ones
    labels.forEach(function (l) {
      var L = l.el._lead;
      if (!L) return;
      if (l.el.style.visibility === 'hidden' || !l.box || l.ax == null) { L.g.style.display = 'none'; return; }
      var b = l.box, t = 2;
      var inside = l.ax > b.x - t && l.ax < b.x + b.w + t && l.ay > b.y - t && l.ay < b.y + b.h + t;
      if (inside) { L.g.style.display = 'none'; return; }
      var sx = Math.max(b.x, Math.min(l.ax, b.x + b.w));
      var sy = Math.max(b.y, Math.min(l.ay, b.y + b.h));
      L.line.setAttribute('x1', Math.round(sx)); L.line.setAttribute('y1', Math.round(sy));
      L.line.setAttribute('x2', Math.round(l.ax)); L.line.setAttribute('y2', Math.round(l.ay));
      L.dot.setAttribute('cx', Math.round(l.ax)); L.dot.setAttribute('cy', Math.round(l.ay));
      L.g.style.display = '';
    });
    // the layout is settled: city-real owns the label boxes once it is installed,
    // so hand it the measured size of every name that is actually on screen
    if (window.CITY_REAL && window.CITY_REAL.setLabelSize) {
      labels.forEach(function (l) {
        if (!l.box || l.ax == null || l.el.style.visibility === 'hidden') return;
        window.CITY_REAL.setLabelSize(l.id, l.w, l.h);
      });
    }
  }

  // trees out on the open ground around the block
  var treeSpots = [];
  (function () {
    var seed = 7, rnd = function () { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (var n = 0; n < 110; n++) {
      var x = -20 + rnd() * (W + 40), z = -20 + rnd() * (H + 40);
      var inside = x > -MARGIN - 1 && x < W + MARGIN + 1 && z > -MARGIN - 1 && z < H + MARGIN + 1;
      if (inside || inWater(x, z)) continue;
      treeSpots.push({ x: x, z: z, sc: 0.5 + rnd() * 0.45 });
    }
  })();

  // the work district's own ground: paving under the ten buildings, paths
  // between them, planting at the edge. Everything around it had roads, verges
  // and trees while the middle of the city was a bare beige lot.
  (function district() {
    if (ARCH_ON || !buildings.length) return;
    var x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    buildings.forEach(function (b) {
      var p0 = place(b);
      x0 = Math.min(x0, p0.x); x1 = Math.max(x1, p0.x + b.w);
      z0 = Math.min(z0, p0.y); z1 = Math.max(z1, p0.y + b.d);
    });
    var pad = 1.7;
    x0 -= pad; x1 += pad; z0 -= pad; z1 += pad;
    var pave = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.06, z1 - z0),
      new THREE.MeshLambertMaterial({ color: new THREE.Color('#ddd0b4') }));
    pave.position.set((x0 + x1) / 2, 0.05, (z0 + z1) / 2);
    pave.receiveShadow = true;
    plate.add(pave);

    // two paths crossing the plaza, so there is somewhere to walk between desks
    var pathMat = new THREE.MeshLambertMaterial({ color: new THREE.Color('#efe6d0') });
    var mh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 - 0.4, 0.02, 1.15), pathMat);
    mh.position.set((x0 + x1) / 2, 0.09, (z0 + z1) / 2); mh.receiveShadow = true;
    plate.add(mh);
    var mv = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.02, z1 - z0 - 0.4), pathMat);
    mv.position.set((x0 + x1) / 2, 0.09, (z0 + z1) / 2); mv.receiveShadow = true;
    plate.add(mv);

    // planting round the edge, kept clear of the buildings: one instanced mesh
    var seeds = [], sd = 5, rnd2 = function () { sd = (sd * 1103515245 + 12345) % 2147483648; return sd / 2147483648; };
    for (var t = 0; t < 90 && seeds.length < 26; t++) {
      var ex = x0 + rnd2() * (x1 - x0), ez = z0 + rnd2() * (z1 - z0);
      var edge = Math.min(ex - x0, x1 - ex, ez - z0, z1 - ez);
      if (edge > 1.25) continue;                       // edge planting only
      var clash = false;
      buildings.forEach(function (b) {
        var p0 = place(b);
        if (ex > p0.x - 0.8 && ex < p0.x + b.w + 0.8 && ez > p0.y - 0.8 && ez < p0.y + b.d + 0.8) clash = true;
      });
      if (!clash) seeds.push({ x: ex, z: ez, s: 0.45 + rnd2() * 0.35 });
    }
    if (seeds.length) {
      var pm = new THREE.InstancedMesh(new THREE.ConeGeometry(0.42, 0.85, 6),
        new THREE.MeshLambertMaterial({ color: new THREE.Color('#6b7f52') }), seeds.length);
      pm.castShadow = true; pm.receiveShadow = true;
      var mm = new THREE.Matrix4(), qq = new THREE.Quaternion(), vv = new THREE.Vector3(), ss = new THREE.Vector3();
      seeds.forEach(function (sd2, i2) {
        vv.set(sd2.x, 0.42 * sd2.s, sd2.z); ss.set(sd2.s, sd2.s, sd2.s);
        mm.compose(vv, qq, ss); pm.setMatrixAt(i2, mm);
      });
      pm.instanceMatrix.needsUpdate = true;
      plate.add(pm);
    }
  })();

  var pickable = [];
  if (!ARCH_ON) buildings.forEach(function (b) {
    var p = place(b), h = px(b.h), w = b.w, d = b.d;
    var tex = windowTexture(b.body || '#cf8f45', accent[b.id]);
    tex.repeat.set(1, Math.max(1, Math.round(h / 2.2)));
    var mat = new THREE.MeshLambertMaterial({ map: tex, color: 0xffffff });
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(p.x + b.w / 2, h / 2, p.y + b.d / 2);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.building = b.id;
    pickable.push(mesh);
    scene.add(mesh);

    var tone = new THREE.Color(b.body || '#cf8f45');
    // a darker plinth so the block meets the ground properly
    var plinth = new THREE.Mesh(new THREE.BoxGeometry(w * 1.03, 0.42, d * 1.03),
      new THREE.MeshLambertMaterial({ color: tone.clone().multiplyScalar(0.82) }));
    plinth.position.set(mesh.position.x, 0.21, mesh.position.z);
    plinth.castShadow = true; plinth.receiveShadow = true;
    scene.add(plinth);

    // roof: a raised rim, and a plant room on the larger blocks
    var cap = new THREE.Mesh(new THREE.BoxGeometry(w * 1.06, 0.09, d * 1.06),
      new THREE.MeshLambertMaterial({ color: tone.clone().multiplyScalar(0.9) }));
    cap.position.set(mesh.position.x, h + 0.045, mesh.position.z);
    cap.castShadow = true; cap.receiveShadow = true;
    scene.add(cap);
    if (w > 2.6 && d > 2.6) {
      var box = new THREE.Mesh(new THREE.BoxGeometry(w * 0.34, 0.3, d * 0.30),
        new THREE.MeshLambertMaterial({ color: tone.clone().multiplyScalar(1.08) }));
      box.position.set(mesh.position.x - w * 0.16, h + 0.24, mesh.position.z - d * 0.14);
      box.castShadow = true;
      scene.add(box);
    }

    labels.push({ el: makeLabel(LABELS[b.id] || b.id.toUpperCase()),
                  id: b.id,
                  anchor: new THREE.Vector3(mesh.position.x, h + 0.35, mesh.position.z) });
  });

  // trees along the plate edge
  var trunkMat = new THREE.MeshLambertMaterial({ color: 0x8a6a45 });
  var leafMat = new THREE.MeshLambertMaterial({ color: 0x8fa26a });
  function tree(x, z) { treeSpots.push({ x: x, z: z, sc: 1 }); }
  for (var ti = 0; ti < 26; ti++) {
    var side = ti % 2;
    var tx = side ? W + MARGIN - 0.3 : MARGIN - 0.3;
    tree(tx, MARGIN + (ti * 0.7) % (H + 2 * MARGIN - 0.6));
  }

  // every tree is two instanced meshes: one draw call for all the trunks and one
  // for all the crowns, instead of two per tree
  (function buildTrees() {
    if (ARCH_ON || !treeSpots.length) return;
    var trunkGeo = new THREE.CylinderGeometry(0.035, 0.045, 0.30, 5);
    var leafGeo = new THREE.ConeGeometry(0.22, 0.62, 7);
    var trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeSpots.length);
    var leaves = new THREE.InstancedMesh(leafGeo, leafMat, treeSpots.length);
    leaves.castShadow = true;
    var m = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sv = new THREE.Vector3();
    treeSpots.forEach(function (t, i) {
      sv.setScalar(t.sc);
      pv.set(t.x, 0.15 * t.sc, t.z);
      m.compose(pv, q, sv);
      trunks.setMatrixAt(i, m);
      pv.set(t.x, 0.58 * t.sc, t.z);
      m.compose(pv, q, sv);
      leaves.setMatrixAt(i, m);
    });
    trunks.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    scene.add(trunks, leaves);
  })();

  // ---------------------------------------------------------------- camera
  var target = new THREE.Vector3(W / 2, 1.2, H / 2);
  var pan = new THREE.Vector3();        // framing offset from the fit
  var az = -0.78, pol = 0.78, dist = 14;   // three-quarter view, high enough to fill the frame

  var TOP_PAD = 132;
  var LEFT_PAD = 196;                     // the nav panel's strip, on a wide screen only
  function leftInset() { return fitW >= 900 ? LEFT_PAD : 0; }
  var viewX = 0, viewY = 0;               // view offset, portrait slides vertically
  function applyView() {
    camera.setViewOffset(fitW, fitH, Math.round(viewX - leftInset() / 2),
      Math.round(viewY - TOP_PAD / 2), fitW, fitH);
    camera.updateProjectionMatrix();
  }
  var projV = new THREE.Vector3();
  function screenX(x, z, d) {
    applyCamera(d);
    camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    projV.set(x, 0.4, z).project(camera);
    return (projV.x * 0.5 + 0.5) * fitW;
  }                      // the header and the stat chips own this strip
  var OVERSCAN = 1.02;                    // push past the edges: no bare corner at the top
  var fitPts = [], fitW = 1, fitH = 1, fitBoxBuilt = false;
  // a phone cannot hold the whole map and keep the names legible, so portrait
  // frames the river side: the bridge and the water always in view, and the
  // buildings near them at a size their labels can still be read at
  var fitPtsNear = [], activePts = null;
  (window.__cityFarFit || []).forEach(function (p2) { fitPts.push(new THREE.Vector3(p2[0], p2[1], p2[2])); });
  // city-real, when it is installed, is the one source of truth for heights and fog:
  // ask it rather than keeping a second copy of the numbers in this file
  function realModule() { return window.CITY_REAL || null; }
  function realBuildings() {
    var m = realModule();
    if (!m || !m.buildings) return null;
    try {
      var b = (typeof m.buildings === 'function') ? m.buildings() : m.buildings;
      return (b && b.length) ? b : null;
    } catch (e) { return null; }
  }

  function buildFitBox() {
    // sample the plate's edge and the top of every building: we measure what is
    // actually on screen, so the block fills the frame instead of floating in it
    var x0 = -MARGIN, x1 = W + MARGIN, z0 = -MARGIN, z1 = H + MARGIN, k, t;
    for (k = 0; k <= 20; k++) {
      t = k / 20;
      fitPts.push(new THREE.Vector3(x0 + (x1 - x0) * t, 0, z0));
      fitPts.push(new THREE.Vector3(x0 + (x1 - x0) * t, 0, z1));
      fitPts.push(new THREE.Vector3(x0, 0, z0 + (z1 - z0) * t));
      fitPts.push(new THREE.Vector3(x1, 0, z0 + (z1 - z0) * t));
    }
    var rb = realBuildings();
    if (rb) {
      // real tops from the module, in world units: a spec's h/60 is not what is on screen
      rb.forEach(function (b) {
        var cx = (b.cx != null ? b.cx : b.x) || 0;
        var cz = (b.cz != null ? b.cz : b.z) || 0;
        fitPts.push(new THREE.Vector3(cx, b.top != null ? b.top : 0, cz));
      });
    } else {
      (window.CITY_BUILDINGS || []).forEach(function (b) {
        var p0 = place(b);
        fitPts.push(new THREE.Vector3(p0.x + b.w / 2, px(b.h), p0.y + b.d / 2));
      });
    }
    // the river side only: the water, the bridge, the hamlet, and the two or three
    // rows of buildings that sit nearest the water. Any wider and the fill rule
    // crops the bridge straight back out again.
    fitPtsNear = fitPts.filter(function (c) {
      return c.x >= W * 0.72 && c.z > H * 0.5 - 17 && c.z < H * 0.5 + 17;
    });
  }
  // vertical extent of what is on screen, in stage pixels, from distance d
  var fp = new THREE.Vector3();
  function onScreen(d) {
    applyCamera(d);
    camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    var winy0 = 1e9, winy1 = -1e9;
    (activePts || fitPts).forEach(function (c) {
      fp.copy(c).project(camera);
      var x = (fp.x * 0.5 + 0.5) * fitW, y = (-fp.y * 0.5 + 0.5) * fitH;
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (y < miny) miny = y; if (y > maxy) maxy = y;
      if (x > 0 && x < fitW) { if (y < winy0) winy0 = y; if (y > winy1) winy1 = y; }
    });
    // only what is actually on screen counts: a tower off the right edge must not
    // make the frame look fuller than it is
    if (winy0 > winy1) { winy0 = miny; winy1 = maxy; }
    return { w: maxx - minx, h: winy1 - winy0, cy: (winy0 + winy1) / 2, top: winy0 };
  }
  var MIN_D = 2.5;                       // one desk and the person at it
  var maxD = 0;
  function maxDistance() {
    if (maxD) return maxD;
    // far enough out that the whole block is inside the frame
    var band = Math.max(80, fitH - TOP_PAD);
    var d = fitDistance(), k, f, r;
    for (k = 0; k < 4; k++) {
      f = onScreen(d);
      r = Math.max(f.w / fitW, f.h / band) * 1.04;
      if (Math.abs(r - 1) < 0.02) break;
      d = Math.min(400, d * r);
    }
    maxD = d;
    return d;
  }

  function fitDistance() {
    pan.set(0, 0, 0);                    // measure from a clean frame every time
    var band = Math.max(80, fitH - TOP_PAD);
    // the side panel owns a strip of the viewport: frame against what is left of it,
    // or the river and the far bank land underneath the panel and never get seen
    var leftPad = leftInset();
    var bandW = Math.max(140, fitW - leftPad);
    // portrait fills the frame instead of containing everything: on a phone the
    // whole map is a speck, so it frames the river side and the bridge stays in view
    var cover = fitW / fitH < 0.95;
    activePts = null;
    // walk the distance until what is on screen is exactly the size we want
    // two fixed-point steps: size scales as 1/distance, so the correction is exact
    var d = 30, k, f, r;
    for (k = 0; k < 4; k++) {
      f = onScreen(d);
      // portrait contains the whole two-bank map: filling a tall frame with a wide
      // map is only possible by cropping away one of the banks, so it contains and
      // the leftover band is dealt with separately, by the view offset
      r = cover ? Math.max(f.w / bandW, f.h / band) * 0.98 : Math.max(f.w / bandW, f.h / band) * 1.04;
      window.__trace = (window.__trace || []).concat([[Math.round(d * 100) / 100, Math.round(r * 1000) / 1000, Math.round(f.w), Math.round(f.h), band, bandW]]);
      if (Math.abs(r - 1) < 0.005) break;
      d = Math.max(3, Math.min(400, d * r));
    }
    activePts = null;
    pan.set(0, 0, 0);
    return d;
  }

  function resize() {
    document.body.style.overflow = 'hidden';
    var r = canvas.parentElement.getBoundingClientRect();
    var w = Math.max(1, r.width), h = Math.max(1, r.height);
    fitW = w; fitH = h; stageW = w; stageH = h; lastKey = '';
    // the far-bank points are already in fitPts, so length is not the test:
    // without this flag the box was never built and the frame fitted three
    // points on one line, which is why the map never fitted its own edges
    if (!fitBoxBuilt) { buildFitBox(); fitBoxBuilt = true; }
    // a phone pays for every one of these pixels; 1.5 is invisible and much cheaper
    var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
    renderer.setSize(w, h, false);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    camera.aspect = w / h;
    viewX = 0; viewY = 0;
    applyView();
    camera.updateProjectionMatrix();
    maxD = 0;
    // a phone turns the map a quarter turn: the river runs across the frame with
    // the city in front of it and the hamlet beyond, instead of a diagonal that
    // no portrait frame can hold. A wide screen keeps the three-quarter view.
    // a lower pitch flattens the ground and makes the frame emptier, not fuller:
    // portrait keeps the three-quarter height and fills vertically instead
    if (!window.__moved) { az = (w / h < 0.95) ? -0.12 : -0.78; pol = (w / h < 0.95) ? 0.92 : 0.78; }
    var px = pan.x, pz = pan.z;
    var fitD = fitDistance();
    if (!window.__moved) {
      // portrait: the map's footprint is nearly square and a phone band is 3:1, so
      // containing it leaves half the band empty. Fill it instead and let the top
      // of the frame be sky, anchored on the bridge so the water and the far bank
      // stay in view. Measured: projected height at the contained fit tells us how
      // far in to come (size goes as 1/distance, so one step is exact, two settle
      // the perspective change from re-aiming). The city takes 80% of the band;
      // the sky is capped at a fifth, with the treeline giving the horizon an edge.
      if (w / h < 0.95) {
        var band0 = Math.max(80, fitH - TOP_PAD), d0 = fitD, k2, m0;
        // fit the district, not the whole map. The ten work buildings and their
        // names have to be in frame; the residential blocks are scenery and may
        // crop. Fitting the map instead crops four of the ten, which is why their
        // pills never appeared - they were not colliding, they were off the edge.
        var dx0 = 1e9, dx1 = -1e9, dz0 = 1e9, dz1 = -1e9;
        (window.CITY_BUILDINGS || []).forEach(function (b) {
          var p0 = place(b);
          if (p0.x < dx0) dx0 = p0.x;
          if (p0.x + b.w > dx1) dx1 = p0.x + b.w;
          if (p0.y < dz0) dz0 = p0.y;
          if (p0.y + b.d > dz1) dz1 = p0.y + b.d;
        });
        if (dx0 > dx1) { dx0 = W * 0.25; dx1 = W * 0.95; dz0 = H * 0.2; dz1 = H * 0.8; }
        var dcx = (dx0 + dx1) / 2, dcz = (dz0 + dz1) / 2;
        var dcorners = [
          new THREE.Vector3(dx0, 3.2, dz0), new THREE.Vector3(dx1, 3.2, dz0),
          new THREE.Vector3(dx0, 3.2, dz1), new THREE.Vector3(dx1, 3.2, dz1)];
        target.x = dcx; target.z = dcz;
        // the district fills the width and 62% of the band; the rest of the band is
        // sky above and village below
        var d0 = fitD, k2, m0;
        for (k2 = 0; k2 < 4; k2++) {
          applyCamera(d0);
          camera.updateMatrixWorld(); camera.updateProjectionMatrix();
          var mx0 = 1e9, mx1 = -1e9, my0 = 1e9, my1 = -1e9;
          dcorners.forEach(function (c2) {
            projV.copy(c2).project(camera);
            var sx2 = (projV.x * 0.5 + 0.5) * fitW, sy2 = (-projV.y * 0.5 + 0.5) * fitH;
            if (sx2 < mx0) mx0 = sx2; if (sx2 > mx1) mx1 = sx2;
            if (sy2 < my0) my0 = sy2; if (sy2 > my1) my1 = sy2;
          });
          var rr = Math.max((mx1 - mx0) / (fitW - 8), (my1 - my0) / (band0 * 0.62));
          if (Math.abs(rr - 1) < 0.01) break;
          d0 = Math.max(MIN_D, d0 * rr);
        }
        dist = Math.max(MIN_D, d0);
        applyCamera(dist);
        camera.updateMatrixWorld(); camera.updateProjectionMatrix();
        projV.set((RIVER_X0 + RIVER_X1) / 2, 0.4, H * 0.5).project(camera);
        var sy = (-projV.y * 0.5 + 0.5) * fitH;
        viewY = sy - fitH * 0.66;
        applyView();
      } else {
        dist = fitD; target.x = W / 2; target.z = H / 2;
      }
      pan.set(0, 0, 0);
    }


    else {
      pan.set(px, 0, pz);                 // a resize keeps where he dragged to
      dist = Math.min(Math.max(dist, MIN_D), maxDistance());
    }
    if (window.CITY_CAM) window.CITY_CAM.resize();
  }
  window.addEventListener('resize', resize);
  // the stage can change size without a window resize (fonts, the rail settling)
  if (window.ResizeObserver) new ResizeObserver(function () { resize(); }).observe(canvas.parentElement);

  function applyCamera(useDist) {
    var r = useDist || dist;
    var tx = target.x + pan.x, ty = target.y + pan.y, tz = target.z + pan.z;
    // haze belongs at the far edge of the map, not in the middle of it: pin it to
    // the camera distance plus the map's own depth, so the streets stay clear
    // right up to the horizon instead of dissolving into cream
    var rf = realModule() && realModule().fog;
    if (rf && rf.near != null && rf.far != null) { scene.fog.near = rf.near; scene.fog.far = rf.far; }
    else { scene.fog.near = r + 30; scene.fog.far = r + 46; }
    camera.position.set(
      tx + r * Math.sin(pol) * Math.cos(az),
      ty + r * Math.cos(pol),
      tz + r * Math.sin(pol) * Math.sin(az)
    );
    camera.lookAt(tx, ty, tz);
  }

  // ---------------------------------------------------------------- controls
  var ptrs = {}, last = null, pinch0 = 0, dist0 = 0, moved = 0, twist0 = null;
  function count() { var n = 0, k; for (k in ptrs) if (ptrs[k]) n++; return n; }
  function spread() { var a = [], k; for (k in ptrs) if (ptrs[k]) a.push(ptrs[k]);
    return a.length < 2 ? 0 : Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); }
  function twistNow() {
    var a = [], k; for (k in ptrs) if (ptrs[k]) a.push(ptrs[k]);
    if (a.length < 2) return null;
    return Math.atan2(a[1].y - a[0].y, a[1].x - a[0].x);
  }

  canvas.addEventListener('pointerdown', function (e) {
    ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    last = { x: e.clientX, y: e.clientY }; moved = 0;
    if (count() === 2) { pinch0 = spread(); dist0 = dist; twist0 = twistNow(); }
    if (canvas.setPointerCapture) { try { canvas.setPointerCapture(e.pointerId); } catch (err) {} }
  });

  canvas.addEventListener('pointermove', function (e) {
    if (!ptrs[e.pointerId]) return;
    var dx = e.clientX - last.x, dy = e.clientY - last.y;
    ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
    last = { x: e.clientX, y: e.clientY };
    moved += Math.abs(dx) + Math.abs(dy);
    if (count() >= 2) {
      var s = spread();
      if (pinch0 > 10 && s > 10) {
        var f = pinch0 / s;
        dist = Math.min(Math.max(dist0 * f, MIN_D), maxDistance());
        window.__moved = true;
      }
      var tw = twistNow();
      if (twist0 !== null && tw !== null) { az -= (tw - twist0); window.__moved = true; }
      if (tw !== null) twist0 = tw;
      return;
    }
    // one finger moves the city, in every direction, with no edge
    var k = (2 * dist * Math.tan(camera.fov * Math.PI / 360)) / canvas.clientHeight;
    pan.x -= Math.sin(az) * dx * k - (-Math.cos(az)) * dy * k;
    pan.z -= -Math.cos(az) * dx * k - (-Math.sin(az)) * dy * k;
    window.__moved = true;
  });

  // a tap, not a drag, opens the building under the finger
  var ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  var tapOpen = null, lastState = null;

  // ?perf=1 puts a readout on the page that measures the frames this device
  // actually drew, so a phone can report its own numbers instead of us guessing.
  var PERF = /(^|[?&])perf=1/.test(location.search);
  var perfEl = null, perfT0 = 0, perfN = 0, perfWorst = 0, perfLast = 0, perfDone = false;
  function pick(clientX, clientY) {
    var r = canvas.getBoundingClientRect();
    ndc.x = ((clientX - r.left) / r.width) * 2 - 1;
    ndc.y = -((clientY - r.top) / r.height) * 2 + 1;
    if (ARCH && ARCH.pickClient) {
      var ah = ARCH.pickClient(clientX, clientY, camera, canvas);
      return ah ? ah.id : null;
    }
    ray.setFromCamera(ndc, camera);
    var hits = ray.intersectObjects(pickable, false);
    return hits.length ? hits[0].object.userData.building : null;
  }
  // a finger is about 44px wide; the figures are about ten. So the nearest figure
  // inside that radius wins over whatever building is under the same finger.
  var wv = new THREE.Vector3();
  function pickWorker(clientX, clientY) {
    var r = canvas.getBoundingClientRect(), best = null, bestD = 44;
    workerHits.forEach(function (h) {
      wv.set(h.x, h.y, h.z).project(camera);
      var sx = (wv.x * 0.5 + 0.5) * r.width + r.left;
      var sy = (-wv.y * 0.5 + 0.5) * r.height + r.top;
      if (wv.z > 1) return;
      var d = Math.hypot(sx - clientX, sy - clientY);
      if (d < bestD) { bestD = d; best = h; }
    });
    return best;
  }

  function openBuilding(id) {
    if (!window.CITY_INTERIOR || !lastState) return;
    if (window.CITY_INTERIOR.open(id, lastState)) tapOpen = id;
  }
  var sheetClose = document.getElementById('sheetClose');
  if (sheetClose) sheetClose.addEventListener('click', function () {
    if (window.CITY_INTERIOR) window.CITY_INTERIOR.close();
    tapOpen = null;
  });

  function up(e) {
    if (count() === 1 && moved < 7 && !(window.CITY_INTERIOR && window.CITY_INTERIOR.isOpen())) {
      var who = pickWorker(e.clientX, e.clientY);
      if (who && window.CITY_INTERIOR && lastState) {
        window.CITY_INTERIOR.openWorker(who.w, lastState);
        tapOpen = 'worker';
      } else {
        var id = pick(e.clientX, e.clientY);
        if (id) openBuilding(id);
      }
    }
    delete ptrs[e.pointerId]; if (count() === 0) { pinch0 = 0; twist0 = null; }
  }
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    dist = Math.min(Math.max(dist * (e.deltaY > 0 ? 1.07 : 0.93), MIN_D), maxDistance());
    window.__moved = true;
  }, { passive: false });

  window.__city3d = {
    cam: camera, scene: scene, target: target,
    set: function (o) { if (o.az != null) az = o.az; if (o.pol != null) pol = o.pol;
      if (o.dist != null) dist = o.dist;
      if (o.refit) { dist = fitDistance(); window.__moved = false; }
      applyCamera(); },
    get: function () { return { az: az, pol: pol, dist: dist, fit: fitDistance() }; }
  };

  // ---------------------------------------------------------------- hud
  // One red light on the building with the most waiting workers. If nothing is
  // waiting there is no light anywhere - that is a real state, not a missing one.
  var bottleneck = null;
  function markBottleneck(st) {
    var worst = null;
    (st.companies || []).forEach(function (c) {
      if (typeof c.waiting !== 'number' || c.waiting <= 0) return;
      if (!worst || c.waiting > worst.waiting) worst = c;
    });
    if (bottleneck) { scene.remove(bottleneck); bottleneck = null; }
    if (!worst) return;
    var b = (window.CITY_BUILDINGS || []).filter(function (x) { return x.id === worst.id; })[0];
    if (!b) return;
    var p = place(b), h = px(b.h);
    var g = new THREE.Group();
    var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.20, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xc0392b }));
    var halo = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xd8452f, transparent: true, opacity: 0.26, depthWrite: false }));
    // a short mast so the light clears the roofline and reads from the default
    // camera, where a bulb sitting on the roof would be hidden behind the block
    var mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.9, 8),
      new THREE.MeshBasicMaterial({ color: 0x8a2b1e }));
    mast.position.set(0, -0.55, 0);
    g.add(mast, bulb, halo);
    g.position.set(p.x + b.w / 2, h + 1.15, p.y + b.d / 2);
    g.userData.waiting = worst.waiting;
    scene.add(g);
    bottleneck = g;
  }

  // the header clock is the wall clock, and it ticks: a live board with a stopped
  // clock is the cheapest possible tell that it is not live. The age under it counts
  // from the state file's own timestamp, so a stale reading stays visibly stale even
  // while the clock keeps moving.
  var stateAt = null;
  function paintClock() {
    var clock = document.getElementById('hudClock');
    if (clock) {
      var n = new Date(), hh = n.getHours(), ap = hh < 12 ? 'am' : 'pm';
      hh = hh % 12; if (hh === 0) hh = 12;
      clock.textContent = hh + ':' + ('0' + n.getMinutes()).slice(-2) + ' ' + ap;
    }
    var age = document.getElementById('hudAge');
    if (!age) return;
    if (!stateAt || isNaN(stateAt.getTime())) { age.textContent = 'no reading'; return; }
    var mins = Math.max(0, Math.floor((Date.now() - stateAt.getTime()) / 60000));
    // a reading older than two refresh cycles is stale, and the page says so in plain
    // words instead of showing an old number as if it were the current state. The
    // refresh can be starved by a long run; this is what stays honest when it is.
    // The refresh writes state.json every 15 minutes, so two missed writes is 30.
    // At 12 the header read "stale" for the last three minutes of every cycle, on a
    // page whose state had just been rewritten.
    if (mins >= 30) {
      age.textContent = 'stale \u00b7 ' + (mins < 60 ? mins + ' min old' : Math.floor(mins / 60) + (mins < 120 ? ' hr old' : ' hrs old'));
      age.style.color = '#d89a4a';
    } else {
      age.textContent = mins < 1 ? 'just now' : mins + ' min ago';
      age.style.color = '';
    }
  }
  setInterval(paintClock, 15000);

  function hud() {
    fetch('state.json?cb=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (st) {
        var t = st.totals || {};
        ['working', 'waiting', 'idle', 'blocked'].forEach(function (k) {
          var el = document.querySelector('#counts .pill[data-k="' + k + '"] b');
          if (el) el.textContent = (t[k] == null ? '-' : t[k]);
        });
        var sub = document.getElementById('hudSub');
        if (sub) sub.textContent = (t.workers || 0) + ' workers \u00b7 ' + ((st.companies || []).length) + ' companies';
        lastState = st;
        buildPeople(st);
        markBottleneck(st);
        stateAt = new Date(st.generated_at);
        paintClock();
      })
      .catch(function () {
        // a later blip must not wipe a good reading: keep the last one on screen
        if (lastState) return;
        // no reading is not zero workers: say so rather than showing a row of zeros
        ['working', 'waiting', 'idle', 'blocked'].forEach(function (k) {
          var el = document.querySelector('#counts .pill[data-k="' + k + '"] b');
          if (el) el.textContent = '-';
        });
        var clock2 = document.getElementById('hudClock');
        if (clock2) clock2.textContent = '--:--';
        var age2 = document.getElementById('hudAge');
        if (age2) age2.textContent = 'no reading';
        var sub2 = document.getElementById('hudSub');
        if (sub2) sub2.textContent = 'waiting for the first reading';
        var dot = document.querySelector('#hudDot') || document.querySelector('.hud-dot');
        if (dot) dot.classList.add('is-stale');
      });
  }

  resize();
  applyCamera();
  hud();
  setInterval(hud, 60000);

  // ------------------------------------------------------------------- people
  // One figure per worker, in the company's colour, with a state pip above the
  // head. True scale would make them specks at city distance, so they stand a
  // little proud of life size and read as people when the camera comes down.
  var peopleGroup = new THREE.Group();
  scene.add(peopleGroup);
  var PIP = { working: '#4f8a52', waiting: '#d99a1f', blocked: '#c0392b', idle: '#9a8264' };
  // Roblox-shaped: a cube head, a box torso, two box arms, two box legs, no
  // modelled joints. Every part is the same unit box, scaled and hinged at the
  // shoulder and the hip, which is what makes a small figure read as a person
  // at whole-map range. No rigged asset, no animation files: the cycles are
  // code, blended over about 0.2 s so nothing snaps.
  // A person is 1.7 m. The city's own anchors put one world unit at about 3.2 m
  // (a 2.2-unit street is a 7 m street), so a worker is 0.53 units tall - not the
  // 1.79 units this used to draw, which made every figure five metres tall and
  // turned a tower into a shed. Measured against the road and the car, not by eye.
  var FS = 0.514;
  var unitBox = new THREE.BoxGeometry(1, 1, 1);
  var pipGeo = new THREE.SphereGeometry(0.028, 8, 6);
  var headMat = new THREE.MeshLambertMaterial({ color: 0xf0c8a0 });   // skin
  var armMat  = new THREE.MeshLambertMaterial({ color: 0xf0c8a0 });   // skin
  var legMat  = new THREE.MeshLambertMaterial({ color: 0x505a70 });   // dark trousers
  var rimMat  = new THREE.MeshBasicMaterial({ color: 0x2b2419, side: THREE.BackSide });
  var faceMat = new THREE.MeshBasicMaterial({ color: 0x2e241b, side: THREE.DoubleSide });
  var mouthGeo = new THREE.RingGeometry(0.55, 0.85, 10, 1, Math.PI, Math.PI);
  var shadeMat = new THREE.MeshBasicMaterial({ color: 0x241f16, transparent: true, opacity: 0.22, depthWrite: false });
  var shadeGeo = new THREE.CircleGeometry(0.30 * FS, 12);
  // Roblox proportions, not human ones: a near-cubic head about a quarter of the
  // body height, a wide torso, short thick limbs. Chunky is the whole look, and
  // chunky is what holds a silhouette at whole-map range.
  // Classic R6 ratios, as fractions of total height: head 0.24 (a cube, half the
  // torso's width), torso 0.38, legs 0.38 each, arms 0.38 long so they hang from
  // shoulder to hip. The arms hanging to the hip is what stops the figure reading
  // as a stack: short arms hinged at the shoulder look like handlebars.
  var R = {
    torsoW: 0.40 * FS, torsoH: 0.38 * FS, torsoD: 0.22 * FS,
    headW: 0.20 * FS, headH: 0.24 * FS, headD: 0.20 * FS,
    neckH: 0.04 * FS,
    armW: 0.08 * FS, armH: 0.38 * FS, armD: 0.10 * FS,
    legW: 0.10 * FS, legH: 0.38 * FS, legD: 0.12 * FS,
    hipY: 0.38 * FS, shoulderY: 0.76 * FS
  };
  var crew = [], rig = null, crewT = 0, lastFrame = 0;
  var _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(),
      _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(),
      _down = new THREE.Vector3();
  // put one part: hinge at (ox,oy,oz) in the figure's own frame, then hang the
  // part below it along its own rotated axis, so a swing turns the limb at the
  // joint, not about the middle of it. Rotation is about X only (forward/back):
  // a Z component is what splayed the arms out like planks.
  function put(im, i, bx, by, bz, bq, ox, oy, oz, ax, w, h, d, grow) {
    _e.set(ax, 0, 0); _q2.setFromEuler(_e);
    _q.copy(bq).multiply(_q2);
    _v.set(ox, oy, oz).applyQuaternion(bq);
    _down.set(0, -h / 2, 0).applyQuaternion(_q);
    _v.add(_down);
    _v.x += bx; _v.y += by; _v.z += bz;
    var g = grow || 0;
    _s.set(w * (1 + g), h * (1 + g * 0.3), d * (1 + g));
    _m.compose(_v, _q, _s);
    im.setMatrixAt(i, _m);
  }
  function perimeterSpot(b, i, n) {
    var p0 = place(b);
    var cx = p0.x + b.w / 2, cz = p0.y + b.d / 2;
    var hw = b.w / 2 + 0.34, hd = b.d / 2 + 0.34;
    var per = 2 * (hw + hd), t = (i / Math.max(1, n)) * per, x, z;
    if (t < hw) { x = cx - hw + t; z = cz + hd; }
    else if (t < hw + 2 * hd) { x = cx + hw; z = cz + hd - (t - hw); }
    else if (t < 2 * hw + 2 * hd) { x = cx + hw - (t - hw - 2 * hd); z = cz - hd; }
    else { x = cx - hw; z = cz - hd + (t - 2 * hw - 2 * hd); }
    return { x: x, z: z };
  }
  var workerHits = [];
  var WALKER_COLOUR = ['#b5543a', '#41688a', '#6f5b9b', '#3f7a52', '#c08a2e'];
  function buildPeople(st) {
    crew.length = 0;
    workerHits.length = 0;
    var by = {};
    ((st && st.workers) || []).forEach(function (w) { (by[w.company] = by[w.company] || []).push(w); });
    var byId = {};
    buildings.forEach(function (b) { byId[b.id] = b; });
    var spots = [];
    Object.keys(by).forEach(function (id) {
      var b = byId[id] || byId[id === 'infra' ? 'infrastructure' : id];
      if (!b) return;
      var list = by[id];
      list.forEach(function (w, i) {
        var spot = perimeterSpot(b, i, list.length);
        spots.push({ x: spot.x, z: spot.z, company: id, state: w.state, w: w });
        workerHits.push({ x: spot.x, y: 0.42, z: spot.z, w: w });
      });
    });
    // the bridge walkers are the same rig, on the same meshes, walking the deck
    var lm = window.__landmarks || {};
    if (lm.RX0 !== undefined) {
      for (var wi = 0; wi < 5; wi++) {
        crew.push({
          x: lm.RX0 + 1.2 + wi * 1.5, z: lm.bz + (wi % 2 ? 0.42 : -0.42), y: 0.51,
          colour: WALKER_COLOUR[wi % WALKER_COLOUR.length], state: 'working', walker: true,
          route: { ax: lm.RX0 + 0.8, az: lm.bz + (wi % 2 ? 0.42 : -0.42),
                   bx: lm.RX1 - 0.8, bz: lm.bz + (wi % 2 ? 0.42 : -0.42) },
          p: (wi / 5), dir: wi % 2 ? -1 : 1, speed: 0.055 + 0.012 * (wi % 3),
          yaw: wi % 2 ? Math.PI / 2 : -Math.PI / 2, t: wi * 1.7,
          pose: { legL: 0, legR: 0, armL: 0, armR: 0, lean: 0, headY: 0, headX: 0 }, bob: 0
        });
      }
    }
    // a few city workers pace their own building instead of standing still, so
    // there is walking to watch at the default zoom
    spots.forEach(function (s, i) {
      var walk = (i % 5 === 0);
      crew.push({
        x: s.x, z: s.z, y: 0.04, colour: accent[s.company] || '#8a7357', state: s.state,
        walker: false,
        route: walk ? { ax: s.x, az: s.z, bx: s.x + (i % 2 ? 0.9 : -0.9), bz: s.z } : null,
        p: (i * 0.37) % 1, dir: 1, speed: 0.06, yaw: 0, t: i * 0.9,
        pose: { legL: 0, legR: 0, armL: 0, armR: 0, lean: 0, headY: 0, headX: 0 }, bob: 0
      });
    });
    // one mesh per part for the whole crew, plus a dark rim copy of each part so
    // the silhouette holds against the deck and the grass, and a contact shadow
    // so a figure at default zoom is a mark you can count
    while (peopleGroup.children.length) peopleGroup.remove(peopleGroup.children[0]);
    var n = crew.length;
    if (!n) { rig = null; return; }
    var torso = new THREE.InstancedMesh(unitBox, new THREE.MeshLambertMaterial({ color: 0xffffff }), n);
    var head = new THREE.InstancedMesh(unitBox, headMat, n);
    var arms = new THREE.InstancedMesh(unitBox, armMat, n * 2);
    var legs = new THREE.InstancedMesh(unitBox, legMat, n * 2);
    torso.castShadow = head.castShadow = true;
    var rimT = new THREE.InstancedMesh(unitBox, rimMat, n);
    var rimH = new THREE.InstancedMesh(unitBox, rimMat, n);
    var rimA = new THREE.InstancedMesh(unitBox, rimMat, n * 2);
    var rimL = new THREE.InstancedMesh(unitBox, rimMat, n * 2);
    var shade = new THREE.InstancedMesh(shadeGeo, shadeMat, n);
    var eyes = new THREE.InstancedMesh(unitBox, faceMat, n * 2);
    var mouth = new THREE.InstancedMesh(mouthGeo, faceMat, n);
    var neck = new THREE.InstancedMesh(unitBox, headMat, n);
    var col = new THREE.Color();
    crew.forEach(function (c, i) { torso.setColorAt(i, col.set(c.colour)); });
    if (torso.instanceColor) torso.instanceColor.needsUpdate = true;
    var pips = {};
    var counts = {};
    crew.forEach(function (c) { counts[c.state] = (counts[c.state] || 0) + 1; });
    Object.keys(counts).forEach(function (k) {
      var im = new THREE.InstancedMesh(pipGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(PIP[k] || PIP.idle) }), counts[k]);
      pips[k] = { im: im, i: 0 };
      peopleGroup.add(im);
    });
    [rimT, rimH, rimA, rimL].forEach(function (m) { m.renderOrder = -1; peopleGroup.add(m); });
    peopleGroup.add(shade);
    peopleGroup.add(torso); peopleGroup.add(head); peopleGroup.add(arms); peopleGroup.add(legs);
    peopleGroup.add(eyes); peopleGroup.add(mouth); peopleGroup.add(neck);
    rig = { torso: torso, head: head, arms: arms, legs: legs, pips: pips,
            rimT: rimT, rimH: rimH, rimA: rimA, rimL: rimL, shade: shade, eyes: eyes, mouth: mouth, neck: neck };
    poseCrew(0);
  }

  // the cycles: idle, walk, type, wave, carry. Blend, never snap.
  function targetPose(c, dt) {
    var t = c.t, P = c.pose, want = { legL: 0, legR: 0, armL: 0, armR: 0, lean: 0, headY: 0, headX: 0 };
    if (c.walker || c.route) {
      var ph = t * 6.2;
      want.legL = Math.sin(ph) * 0.46;
      want.legR = -want.legL;
      want.armL = -Math.sin(ph) * 0.34;
      want.armR = -want.armL;
      want.lean = 0.04;
      c.bobWant = Math.abs(Math.sin(ph)) * 0.03;
    } else if (c.state === 'working') {
      // typing at a desk: arms forward with a small jitter, head down
      want.armL = want.armR = 1.02 + Math.sin(t * 11) * 0.05;
      want.headX = 0.16;
      c.bobWant = 0;
    } else if (c.state === 'waiting') {
      // waiting is idle with an occasional wave, which is what the eye catches
      want.armL = 0.05 * Math.sin(t * 0.9);
      want.armR = (Math.sin(t * 0.55) > 0.86) ? 2.25 + Math.sin(t * 6) * 0.18 : 0.05 * Math.sin(t * 0.9);
      want.lean = 0.02 * Math.sin(t * 0.7);
      want.headY = 0.22 * Math.sin(t * 0.4);
      c.bobWant = 0;
    } else {
      want.armL = 0.05 * Math.sin(t * 0.9);
      want.armR = 0.05 * Math.sin(t * 0.9 + 0.6);
      want.lean = 0.03 * Math.sin(t * 0.7);
      want.headY = 0.2 * Math.sin(t * 0.35);
      c.bobWant = 0;
    }
    var k = 1 - Math.exp(-dt / 0.2);
    for (var key in want) P[key] += (want[key] - P[key]) * k;
    c.bob += ((c.bobWant || 0) - c.bob) * k;
  }

  // the crew may only stand where the map says there is ground
  function snapWalk(x, z) {
    if (!ARCH || !ARCH.walk || !ARCH.walk.rects) return { x: x, z: z, y: 0 };
    var best = null, bd = 1e9;
    ARCH.walk.rects.forEach(function (r) {
      var cx = Math.min(Math.max(x, r.x0), r.x1), cz = Math.min(Math.max(z, r.z0), r.z1);
      var d = (cx - x) * (cx - x) + (cz - z) * (cz - z);
      if (d < bd) { bd = d; best = { x: cx, z: cz, y: r.y }; }
    });
    return best || { x: x, z: z, y: 0 };
  }

  function poseCrew(dt) {
    if (!rig) return;
    var q = new THREE.Quaternion(), e = new THREE.Euler();
    var qh = new THREE.Quaternion(), vv = new THREE.Vector3(), dn = new THREE.Vector3(), fw = new THREE.Vector3();
    var RIM = 0.16;
    crew.forEach(function (c, i) {
      if (c.route) {
        c.p += c.dir * c.speed * dt;
        if (c.p > 1) { c.p = 1; c.dir = -1; }
        if (c.p < 0) { c.p = 0; c.dir = 1; }
        var rx = c.route.ax + (c.route.bx - c.route.ax) * c.p;
        var rz = c.route.az + (c.route.bz - c.route.az) * c.p;
        c.yaw = Math.atan2((c.route.bx - c.route.ax) * c.dir, (c.route.bz - c.route.az) * c.dir);
        if (ARCH) { var wp = snapWalk(rx, rz); rx = wp.x; rz = wp.z; c.y = wp.y; }
        c.x = rx; c.z = rz;
      }
      c.t += dt;
      targetPose(c, dt);
      e.set(0, c.yaw, 0); q.setFromEuler(e);
      var by = (c.y || 0) + c.bob;
      var hy = R.hipY + R.torsoH;
      // torso
      // torso hangs from the top of the hips, so it sits between hips and shoulders
      put(rig.torso, i, c.x, by, c.z, q, 0, hy, 0, c.pose.lean, R.torsoW, R.torsoH, R.torsoD);
      put(rig.rimT, i, c.x, by, c.z, q, 0, hy, 0, c.pose.lean, R.torsoW, R.torsoH, R.torsoD, RIM);
      // a short neck, then the head on top of it: a join, not a stack
      var hh = hy + R.neckH;
      put(rig.neck, i, c.x, by, c.z, q, 0, hh, 0, 0, R.headW * 0.34, R.neckH, R.headD * 0.34);
      put(rig.head, i, c.x, by, c.z, q, 0, hh + R.headH, 0, c.pose.headX, R.headW, R.headH, R.headD);
      put(rig.rimH, i, c.x, by, c.z, q, 0, hh + R.headH, 0, c.pose.headX, R.headW, R.headH, R.headD, RIM);
      // two eyes and a smile on the front of the head, not a dark panel: a panel
      // across the face reads as a screen. Front face only.
      qh.setFromEuler(e.set(c.pose.headX, 0, 0)); qh.premultiply(q);
      vv.set(0, hh + R.headH, 0).applyQuaternion(q);
      dn.set(0, -R.headH / 2, 0).applyQuaternion(qh); vv.add(dn);
      vv.x += c.x; vv.y += by; vv.z += c.z;
      var hc = [vv.x, vv.y, vv.z];
      fw.set(0, 0, R.headD / 2 + 0.004).applyQuaternion(qh);
      var ex = new THREE.Vector3(1, 0, 0).applyQuaternion(qh), ey = new THREE.Vector3(0, 1, 0).applyQuaternion(qh);
      var eyeW = R.headW * 0.17, eyeH = R.headH * 0.13;
      _s.set(eyeW, eyeH, 0.02);
      for (var ei = 0; ei < 2; ei++) {
        var sgn = ei ? 1 : -1;
        vv.set(hc[0], hc[1], hc[2])
          .addScaledVector(ex, sgn * R.headW * 0.21)
          .addScaledVector(ey, R.headH * 0.10)
          .add(fw);
        _m.compose(vv, qh, _s);
        rig.eyes.setMatrixAt(i * 2 + ei, _m);
      }
      vv.set(hc[0], hc[1], hc[2]).addScaledVector(ey, -R.headH * 0.16).add(fw);
      _s.set(R.headW * 0.30, R.headH * 0.30, 0.02);
      _m.compose(vv, qh, _s);
      rig.mouth.setMatrixAt(i, _m);
      // arms, hinged at the shoulder edge so they hang and swing forward/back
      var shX = R.torsoW / 2 + R.armW / 2, shY = hy - 0.015 * FS;
      put(rig.arms, i * 2, c.x, by, c.z, q, -shX, shY, 0, c.pose.armL, R.armW, R.armH, R.armD);
      put(rig.arms, i * 2 + 1, c.x, by, c.z, q, shX, shY, 0, c.pose.armR, R.armW, R.armH, R.armD);
      put(rig.rimA, i * 2, c.x, by, c.z, q, -shX, shY, 0, c.pose.armL, R.armW, R.armH, R.armD, RIM);
      put(rig.rimA, i * 2 + 1, c.x, by, c.z, q, shX, shY, 0, c.pose.armR, R.armW, R.armH, R.armD, RIM);
      // legs, hinged at the hips
      var hpX = R.legW * 0.52;
      put(rig.legs, i * 2, c.x, by, c.z, q, -hpX, R.hipY, 0, c.pose.legL, R.legW, R.legH, R.legD);
      put(rig.legs, i * 2 + 1, c.x, by, c.z, q, hpX, R.hipY, 0, c.pose.legR, R.legW, R.legH, R.legD);
      put(rig.rimL, i * 2, c.x, by, c.z, q, -hpX, R.hipY, 0, c.pose.legL, R.legW, R.legH, R.legD, RIM);
      put(rig.rimL, i * 2 + 1, c.x, by, c.z, q, hpX, R.hipY, 0, c.pose.legR, R.legW, R.legH, R.legD, RIM);
      // contact shadow on whatever the figure stands on
      _v.set(c.x, (c.y || 0) + 0.012, c.z);
      _e.set(-Math.PI / 2, 0, 0); _q2.setFromEuler(_e);
      _s.set(1, 1, 1);
      _m.compose(_v, _q2, _s);
      rig.shade.setMatrixAt(i, _m);
      var p = rig.pips[c.state];
      if (p) {
        var py = hh + R.headH + 0.08;
        _v.set(c.x, by + py, c.z); _q.identity(); _s.set(1, 1, 1);
        _m.compose(_v, _q, _s);
        p.im.setMatrixAt(p.i++, _m);
      }
    });
    ['torso', 'head', 'arms', 'legs', 'rimT', 'rimH', 'rimA', 'rimL', 'shade', 'eyes', 'mouth', 'neck'].forEach(function (k) {
      if (rig[k]) rig[k].instanceMatrix.needsUpdate = true;
    });
    Object.keys(rig.pips).forEach(function (k) { rig.pips[k].im.instanceMatrix.needsUpdate = true; rig.pips[k].i = 0; });
  }
  window.__crewSample = window.__crewPose = function () {
    return crew.slice(0, 4).map(function (c) {
      return [Math.round(c.t * 100) / 100, Math.round(c.pose.legL * 1000) / 1000,
              Math.round(c.pose.armR * 1000) / 1000, Math.round((c.x + c.z) * 1000) / 1000];
    });
  };
  function animateCrew(now) {
    var dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0.016;
    lastFrame = now;
    poseCrew(dt);
  }

  // ------------------------------------------------------- placement interface
  // The city owns the ground, the streets, the office block and the camera. The
  // vehicle and house meshes are built by the vehicles desk; they hand us a mesh
  // and we place it. Until that note lands these calls do nothing, so nothing
  // has to be torn out later.
  var placed = new THREE.Group();
  scene.add(placed);

  // ---------------------------------------------------------------- props
  // Cars and houses come from the kit the vehicles desk handed over. We only
  // place them: 1 unit in the kit is a metre, so at 0.25 a 4.6 m car is 1.15
  // city units and sits inside a 1.05-unit road. Nothing here claims a car or a
  // house belongs to a named worker - state.json carries no rank per worker.
  var propsBuilt = false;
  function nearBuilding(x, z) {
    // a car must not clip a plinth or a wall
    var hit = false;
    buildings.forEach(function (b) {
      var p0 = place(b);
      if (x > p0.x - 1.05 && x < p0.x + b.w + 1.05 &&
          z > p0.y - 1.05 && z < p0.y + b.d + 1.05) hit = true;
    });
    return hit;
  }
  function buildProps() {
    var kit = window.CITY_PROPS;
    if (ARCH_ON || !kit || propsBuilt) return;
    if (location.search.indexOf('noprops') >= 0) { propsBuilt = true; return; }
    propsBuilt = true;
    var S = 0.25, i, j, k;
    var carsByRank = {}, housesByRank = {};
    function addCar(rank, x, z, rot) {
      if (nearBuilding(x, z) || inWater(x, z)) return;
      (carsByRank[rank] = carsByRank[rank] || []).push({ x: x, z: z, r: rot });
    }
    function addHouse(rank, x, z, rot) {
      if (inWater(x, z)) return;
      (housesByRank[rank] = housesByRank[rank] || []).push({ x: x, z: z, r: rot });
    }

    // a residential ring on the grid outside the block
    for (i = -6; i < COLS + 6; i++) {
      for (j = -6; j < ROWS + 6; j++) {
        var cx = i * (PLOT + ROAD) + PLOT / 2, cz = j * (PLOT + ROAD) + PLOT / 2;
        if (cx > -MARGIN && cx < W + MARGIN && cz > -MARGIN && cz < H + MARGIN) continue;
        var ring = Math.max(Math.abs(i < 0 ? i : (i >= COLS ? i - COLS + 1 : 0)),
                            Math.abs(j < 0 ? j : (j >= ROWS ? j - ROWS + 1 : 0)));
        if (ring > 3) continue;
        if (((i * 7 + j * 5) % 10) < 3) continue;          // gaps, not a solid wall
        addHouse(1 + (((i * 3 + j * 5) % 5) + 5) % 5, cx, cz, ((i * 3 + j) % 4) * Math.PI / 2);
      }
    }
    // cars along the kerb of every street in and around the block
    for (k = 1; k < COLS; k++) {
      var rx = k * (PLOT + ROAD) - ROAD / 2;
      for (var q = 0; q < ROWS; q++) {
        if ((k + q) % 2) continue;
        var side = ((k + q) % 2) ? 1 : -1;
        addCar(1 + ((k + q) % 5), rx + side * (ROAD / 2 - 0.26), q * (PLOT + ROAD) + PLOT / 2 + side * 0.4, Math.PI / 2 * side);
      }
    }
    for (k = 1; k < ROWS; k++) {
      var rz = k * (PLOT + ROAD) - ROAD / 2;
      for (var q2 = 0; q2 < COLS; q2++) {
        if ((k + q2) % 2) continue;
        var side2 = ((k + q2) % 2) ? 1 : -1;
        addCar(1 + ((k + q2 + 2) % 5), q2 * (PLOT + ROAD) + PLOT / 2 + side2 * 0.4, rz + side2 * (ROAD / 2 - 0.26), side2 > 0 ? 0 : Math.PI);
      }
    }
    // the outer streets get traffic too, so a pan away from the block is not a
    // quiet empty grid
    for (var gi = -2; gi <= COLS + 2; gi++) {
      var gx = gi * (PLOT + ROAD) - ROAD / 2;
      for (var gz = -9; gz < H + 9; gz += 4.4) {
        if (((gi * 3 + Math.round(gz)) % 3) === 0) continue;
        var sgn = ((gi + Math.round(gz)) % 2) ? 1 : -1;
        addCar(1 + (((gi * 3 + Math.round(gz)) % 5) + 5) % 5, gx + sgn * (ROAD / 2 - 0.26), gz, Math.PI / 2 * sgn);
      }
    }
    for (var gj = -2; gj <= ROWS + 2; gj++) {
      var gzr = gj * (PLOT + ROAD) - ROAD / 2;
      for (var gxr = -9; gxr < W + 9; gxr += 4.4) {
        if (((gj * 3 + Math.round(gxr)) % 3) === 1) continue;
        var sgn2 = ((gj + Math.round(gxr)) % 2) ? 1 : -1;
        addCar(1 + (((gj * 3 + Math.round(gxr)) % 5) + 5) % 5, gxr, gzr + sgn2 * (ROAD / 2 - 0.26), sgn2 > 0 ? 0 : Math.PI);
      }
    }

    // one instanced mesh per rank, so a whole rank of cars is a single draw call
    var grp = new THREE.Group();
    var mtx = new THREE.Matrix4(), qt = new THREE.Quaternion(), pv = new THREE.Vector3(),
        sv = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), counts = { cars: 0, houses: 0 };
    function build(list, geoFn, scale, kind) {
      Object.keys(list).forEach(function (rk) {
        var arr = list[rk], geo = geoFn(parseInt(rk, 10));
        var im = new THREE.InstancedMesh(geo, kit.material, arr.length);
        im.castShadow = true; im.receiveShadow = true;
        arr.forEach(function (pt, idx) {
          pv.set(pt.x, 0.03, pt.z);
          qt.setFromAxisAngle(UP, pt.r);
          sv.setScalar(scale);
          mtx.compose(pv, qt, sv);
          im.setMatrixAt(idx, mtx);
        });
        im.instanceMatrix.needsUpdate = true;
        im.userData.kind = kind;
        im.userData.full = arr.length;
        counts[kind] += arr.length;
        grp.add(im);
      });
    }
    build(housesByRank, function (r) { return kit.houseGeometry(r); }, S, 'houses');
    build(carsByRank, function (r) { return kit.vehicleGeometry(r); }, S * 0.82, 'cars');
    placed.add(grp);
    window.__props = { cars: counts.cars, houses: counts.houses, meshes: grp.children.length };
  }
  window.addEventListener('cityprops', buildProps);
  if (window.CITY_PROPS) buildProps();
  window.CITY_PLACE = {
    // where a vehicle or house should sit, in city tiles (same grid as the plots)
    point: function (col, row) {
      return { x: col * (PLOT + ROAD) + PLOT / 2, z: row * (PLOT + ROAD) + PLOT / 2 };
    },
    // place an object at a tile: obj is any THREE.Object3D the vehicles desk builds
    put: function (obj, col, row, opts) {
      opts = opts || {};
      var p = this.point(col, row);
      obj.position.set(p.x, 0.03, p.z);
      if (opts.rotY) obj.rotation.y = opts.rotY;
      placed.add(obj);
      return obj;
    },
    // a parking bay beside an office, or a driveway beside a house
    bay: function (col, row, index) {
      var p = this.point(col, row), n = index || 0;
      return { x: p.x - PLOT / 2 + 0.45 + n * 0.42, z: p.z + PLOT / 2 - 0.35 };
    },
    clear: function () { while (placed.children.length) placed.remove(placed.children[0]); }
  };

  window.__perf = function () {
    return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles,
      fps: Q.fps, level: Q.level, shadows: renderer.shadowMap.enabled,
      ratio: renderer.getPixelRatio(), props: (placed.children[0] || { children: [] }).children.length };
  };
  // a still has to be reproducible: aim the camera by name, not by dragging
  window.__shot = function (o) {
    o = o || {};
    if (o.az !== undefined) az = o.az;
    if (o.pol !== undefined) pol = o.pol;
    if (o.x !== undefined) target.x = o.x;
    if (o.z !== undefined) target.z = o.z;
    if (o.y !== undefined) target.y = o.y;
    if (o.dist !== undefined) { dist = o.dist; window.__moved = true; }
    window.__moved = true;
    applyCamera();
    return { x: target.x, z: target.z, dist: dist, az: az, pol: pol };
  };
  window.__limits = function () {
    return { min: MIN_D, max: maxDistance(), fit: fitDistance(), dist: dist, w: fitW, h: fitH };
  };
  window.__workers = function () {
    var r = canvas.getBoundingClientRect();
    return workerHits.map(function (h) {
      var v = new THREE.Vector3(h.x, h.y, h.z).project(camera);
      return { role: h.w.role, company: h.w.company, state: h.w.state,
        x: Math.round((v.x * 0.5 + 0.5) * r.width + r.left),
        y: Math.round((-v.y * 0.5 + 0.5) * r.height + r.top) };
    });
  };
  window.__on = function (d) { return { at: d, m: onScreen(d), pts: fitPts.length, w: fitW, h: fitH, top: TOP_PAD }; };
  window.__corners = function () {
    var out = [], v = new THREE.Vector3(), r = { w: fitW, h: fitH };
    [[-MARGIN,-MARGIN],[W+MARGIN,-MARGIN],[W+MARGIN,H+MARGIN],[-MARGIN,H+MARGIN]].forEach(function (c) {
      v.set(c[0], 0, c[1]).project(camera);
      out.push([Math.round((v.x * 0.5 + 0.5) * r.w), Math.round((-v.y * 0.5 + 0.5) * r.h)]);
    });
    return { corners: out, dist: dist, az: az, pol: pol, w: fitW, h: fitH, top: TOP_PAD };
  };
  window.__probe = function () { return { d: dist, fit: fitDistance(), f: footprint(dist), w: fitW, h: fitH, target: target.toArray() }; };

  // ------------------------------------------------------------ auto quality
  // Nobody gets a settings menu. If the phone cannot hold 30 a second the page
  // gives things up in this order and only this order: shadows, then half the
  // props, then pixel ratio. Buildings and labels are never touched.
  var Q = { level: 0, frames: 0, t0: 0, fps: 0, warm: 0, auto: location.search.indexOf('nofix') < 0 };
  function applyQuality(l) {
    if (l >= 1 && renderer.shadowMap.enabled) {
      renderer.shadowMap.enabled = false;
      scene.traverse(function (o) {
        if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { m.needsUpdate = true; }); }
      });
    }
    if (l >= 2 && placed.children[0]) {
      // instanced props: halve each mesh's instance count, which keeps the
      // streets populated instead of emptying whole ranks
      placed.children[0].children.forEach(function (m) {
        if (m.isInstancedMesh) m.count = Math.max(1, Math.floor(m.userData.full / 2));
      });
    }
    if (l >= 3) { renderer.setPixelRatio(1); renderer.setSize(stageW, stageH, false); }
  }
  function sampleQuality(now) {
    if (!Q.auto) return;
    if (!Q.t0) { Q.t0 = now; Q.frames = 0; return; }
    Q.frames++;
    var dt = now - Q.t0;
    if (dt < 2200) return;
    Q.fps = Math.round(Q.frames * 1000 / dt);
    Q.t0 = now; Q.frames = 0;
    // the first two windows include shader compile and the first paint; ignore them
    if (Q.warm < 2) { Q.warm++; return; }
    if (Q.fps < 30 && Q.level < 3) { Q.level++; applyQuality(Q.level); }
  }

  function perfTick(now) {
    if (!perfEl) {
      perfEl = document.createElement('div');
      perfEl.id = 'perfReadout';
      perfEl.style.cssText = 'position:fixed;left:10px;bottom:10px;z-index:99;padding:9px 11px;border-radius:9px;' +
        'background:rgba(12,14,24,.92);border:1px solid rgba(244,236,216,.28);color:#f4ecd8;' +
        'font:12px/1.5 ui-monospace,monospace;white-space:pre;max-width:86vw';
      document.body.appendChild(perfEl);
      perfT0 = now;
    }
    if (perfDone) return;
    if (perfLast) {
      var dt = now - perfLast;
      // a gap over 3 s is the tab being backgrounded or the phone sleeping,
      // not a frame this page drew, so it is not counted as the worst frame
      if (dt < 3000) { perfN++; if (dt > perfWorst) perfWorst = dt; }
    }
    perfLast = now;
    var el = now - perfT0;
    if (el > 10000) perfDone = true;
    if (perfN % 6 === 0 || perfDone) {
      var fps = perfN ? (perfN / (el / 1000)) : 0;
      var info = renderer.info && renderer.info.render ? renderer.info.render : {};
      perfEl.textContent =
        (perfDone ? 'RESULT after 10 s' : 'measuring 10 s...') + '\n' +
        'frames per second  ' + fps.toFixed(1) + '\n' +
        'worst frame        ' + Math.round(perfWorst) + ' ms\n' +
        'draw calls         ' + (info.calls == null ? '?' : info.calls) + '\n' +
        'triangles          ' + (info.triangles == null ? '?' : info.triangles) + '\n' +
        '\nMeasured on this device, in this browser,\nfrom the frames this page drew.\n' +
        'Nothing here is estimated.';
    }
  }

  // what the module scripts need: the three objects city3d owns, and the way the
  // lighting module is handed in so the loop renders through it
  // the module's own buildings list is empty until its staged build has run, so
  // the labels and the refit wait for ready() and happen once
  var archLabelled = false;
  function archLabels() {
    var a = ARCH;
    if (!a) return;
    // the module's handle returns its buildings list as a snapshot taken at init,
    // before its staged build has run, so it is empty here. Its pick meshes carry
    // the same ids and are real, so the anchors come from their bounding boxes.
    var list = [];
    // the block layout is the same grid the module builds on, so city3d's own
    // place() gives the anchor in x and z; only the height has to come from the
    // module, and the tallest point of its pick mesh is that height
    var tops = {};
    if (a.pickables) {
      a.pickables.forEach(function (m) {
        if (!m.userData || !m.userData.building || !m.geometry) return;
        m.updateMatrixWorld();
        m.geometry.computeBoundingBox();
        var bb = m.geometry.boundingBox;
        if (bb) tops[m.userData.building] = new THREE.Vector3().copy(bb.max).applyMatrix4(m.matrixWorld).y;
      });
    }
    buildings.forEach(function (b) {
      var p0 = place(b);
      // the module stretches its towers vertically, so its own top point projects
      // far up and to the right of the tower it belongs to. The old height keeps
      // the label on its building.
      var top = px(b.h);
      list.push({ id: b.id, cx: p0.x + b.w / 2, cz: p0.y + b.d / 2, top: top });
    });
    if (!list.length && a.pickables) {
      a.pickables.forEach(function (m) {
        if (!m.userData || !m.userData.building || !m.geometry) return;
        m.updateMatrixWorld();
        m.geometry.computeBoundingBox();
        var bb = m.geometry.boundingBox;
        if (!bb) return;
        var top = new THREE.Vector3().copy(bb.max).applyMatrix4(m.matrixWorld);
        var mid = new THREE.Vector3().addVectors(bb.min, bb.max).multiplyScalar(0.5).applyMatrix4(m.matrixWorld);
        list.push({ id: m.userData.building, cx: mid.x, cz: mid.z, top: top.y });
      });
    }
    if (!list.length) return;
    list.forEach(function (b) {
      labels.push({ el: makeLabel(LABELS[b.id] || String(b.id).toUpperCase()), id: b.id,
                    anchor: new THREE.Vector3(b.cx, b.top + 0.4, b.cz) });
    });
    var bd = a.townBounds ? a.townBounds() : a.bounds;
    if (!bd) return;
    fitPts.length = 0;
    for (var k = 0; k <= 20; k++) {
      var t = k / 20;
      fitPts.push(new THREE.Vector3(bd.minX + (bd.maxX - bd.minX) * t, 0, bd.minZ));
      fitPts.push(new THREE.Vector3(bd.minX + (bd.maxX - bd.minX) * t, 0, bd.maxZ));
      fitPts.push(new THREE.Vector3(bd.minX, 0, bd.minZ + (bd.maxZ - bd.minZ) * t));
      fitPts.push(new THREE.Vector3(bd.maxX, 0, bd.minZ + (bd.maxZ - bd.minZ) * t));
    }
    var mx = (bd.minX + bd.maxX) / 2, mz = (bd.minZ + bd.maxZ) / 2;
    var hw = (bd.maxX - bd.minX) * 0.5, hd = (bd.maxZ - bd.minZ) * 0.5;
    fitPtsNear = fitPts.filter(function (c) { return c.x >= mx - hw * 0.2 && c.z > mz - hd * 0.9 && c.z < mz + hd * 0.9; });
    if (!fitPtsNear.length) fitPtsNear = fitPts.slice();
    fitBoxBuilt = true;
    target.set(mx, 1.2, mz);
    dist = fitDistance();
    if (window.CITY_CAM && window.CITY_CAM.home) window.CITY_CAM.home();
    lastKey = '';                     // the fit just moved the camera: lay out again now
  }

  // where a building is on screen right now: the bubble is about a company, so it
  // hangs over that company's roof instead of over the middle of the town
  function buildingPoint(id) {
    if (!id) return null;
    var r = stage.getBoundingClientRect();
    var mine = null, topY = null;
    for (var i = 0; i < labels.length; i++) {
      var l = labels[i];
      if (l.ax == null) continue;
      if (l.id === id) mine = l;
      if (topY === null || l.ay < topY) topY = l.ay;
    }
    if (!mine) return null;
    // topY is the highest name in the town: the skyline. A bubble placed above it is
    // over open sky instead of over the towers behind the building it is about.
    return { x: mine.ax, y: mine.ay, skyline: topY, w: r.width, h: r.height };
  }

  // where every visible name sits right now, so the speech bubble can step around them
  // instead of landing on one: a bubble that covers a name takes a building off the map
  function labelBoxes() {
    var out = [];
    for (var i = 0; i < labels.length; i++) {
      var l = labels[i];
      if (!l.box || l.el.style.visibility === 'hidden') continue;
      out.push({ x: l.box.x, y: l.box.y, w: l.box.w, h: l.box.h });
    }
    return out;
  }

  window.CITY3D = {
    THREE: THREE, scene: scene, camera: camera, renderer: renderer,
    buildingPoint: buildingPoint, labelBoxes: labelBoxes,
    relayout: function () { lastKey = ''; },
    onLight: function (l) { LIGHT = l; },
    onArch: function (a) { ARCH = a; },
    _unusedOnArch: function (a) {
      (a.buildings || []).forEach(function (b) {
        labels.push({ el: makeLabel(LABELS[b.id] || String(b.id).toUpperCase()), id: b.id,
                      anchor: new THREE.Vector3(b.cx, b.top + 0.4, b.cz) });
      });
      var bd = a.townBounds ? a.townBounds() : a.bounds;
      if (bd) {
        fitPts.length = 0;
        for (var k = 0; k <= 20; k++) {
          var t = k / 20;
          fitPts.push(new THREE.Vector3(bd.minX + (bd.maxX - bd.minX) * t, 0, bd.minZ));
          fitPts.push(new THREE.Vector3(bd.minX + (bd.maxX - bd.minX) * t, 0, bd.maxZ));
          fitPts.push(new THREE.Vector3(bd.minX, 0, bd.minZ + (bd.maxZ - bd.minZ) * t));
          fitPts.push(new THREE.Vector3(bd.maxX, 0, bd.minZ + (bd.maxZ - bd.minZ) * t));
        }
        var mx = (bd.minX + bd.maxX) / 2, mz = (bd.minZ + bd.maxZ) / 2;
        var hw = (bd.maxX - bd.minX) * 0.5, hd = (bd.maxZ - bd.minZ) * 0.5;
        fitPtsNear = fitPts.filter(function (c) { return c.x >= mx - hw * 0.2 && c.z > mz - hd * 0.9 && c.z < mz + hd * 0.9; });
        if (!fitPtsNear.length) fitPtsNear = fitPts.slice();
        fitBoxBuilt = true;
        target.set(mx, 1.2, mz);
        dist = fitDistance();
        if (window.CITY_CAM && window.CITY_CAM.home) window.CITY_CAM.home();
      }
    }
  };

  function loop(now) {

    var n2 = now || performance.now();
    animateCrew(n2);
    if (ARCH) {
      if (ARCH.ready && !ARCH.ready()) ARCH.step(1);
      else {
        if (!archLabelled) { archLabelled = true; archLabels(); }
        if (ARCH.update) ARCH.update(lastFrame ? Math.min(0.1, (n2 - lastFrame) / 1000) : 0.016, camera);
      }
    }
    if (LIGHT) { LIGHT.frame(n2); LIGHT.render(); } else renderer.render(scene, camera);
    layoutLabels();
    sampleQuality(now || performance.now());
    if (PERF) perfTick(now || performance.now());
    if (bottleneck) {
      var pulse = 1 + 0.16 * Math.sin(now * 0.004);
      bottleneck.children[1].scale.setScalar(pulse);
    }
    requestAnimationFrame(loop);
  }
  loop();
})();
