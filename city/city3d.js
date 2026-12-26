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
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  var scene = new THREE.Scene();
  scene.fog = new THREE.Fog(new THREE.Color(PAL.cream), 26, 60);

  var camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400);

  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8c8a8, 0.95));
  var sun = new THREE.DirectionalLight(0xfff3dc, 1.22);
  sun.position.set(-14, 26, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  var sc = sun.shadow.camera;
  sc.left = -W * 0.9; sc.right = W * 0.9; sc.top = H * 0.9; sc.bottom = -H * 0.9;
  sc.near = 1; sc.far = 90; sc.updateProjectionMatrix();
  sun.shadow.bias = -0.0006;
  sun.shadow.radius = 5;                 // soft edge, not a slab of grey
  sun.target.position.set(W / 2, 0, H / 2);
  scene.add(sun, sun.target);

  function px(v) { return v * S; }   // world px -> units (heights only)

  // ---------------------------------------------------------------- ground
  var plate = new THREE.Group();
  scene.add(plate);

  // the ground runs on well past the block, so at 1x you never see where it ends
  var slab = new THREE.Mesh(
    new THREE.BoxGeometry(W + 50, 0.34, H + 50),
    new THREE.MeshLambertMaterial({ color: new THREE.Color(PAL.plate) })
  );
  slab.position.set(W / 2, -0.17, H / 2);
  slab.receiveShadow = true;
  plate.add(slab);

  // no paler apron round the block: the roads and the plots say where the city is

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
    var geoX = new THREE.BoxGeometry(ROAD, 0.02, H + 2 * OUT);
    var geoZ = new THREE.BoxGeometry(W + 2 * OUT, 0.02, ROAD);
    var imX = new THREE.InstancedMesh(geoX, roadMat, xs.length);
    var imZ = new THREE.InstancedMesh(geoZ, roadMat, zs.length);
    var m = new THREE.Matrix4();
    xs.forEach(function (x, i) { m.makeTranslation(x, 0.02, H / 2); imX.setMatrixAt(i, m); });
    zs.forEach(function (z, i) { m.makeTranslation(W / 2, 0.02, z); imZ.setMatrixAt(i, m); });
    imX.instanceMatrix.needsUpdate = true; imZ.instanceMatrix.needsUpdate = true;
    plate.add(imX, imZ);
  })();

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
    plate.add(im);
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
  var LABELS = { head:'HEAD OFFICE', research:'RESEARCH', production:'PRODUCTION', publishing:'PUBLISHING',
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
  var labels = [];
  function makeLabel(text) {
    var d = document.createElement('div');
    d.className = 'lab3d';
    d.textContent = text;
    labelLayer.appendChild(d);
    return d;
  }

  // Every frame: put each label over its building, then push overlapping labels
  // apart so none ever sits on another, and keep them all below the stat chips.
  var v = new THREE.Vector3();
  var lastKey = '', stageW = 1, stageH = 1;
  function layoutLabels() {
    // one pass per camera change, not per frame
    var key = az.toFixed(4) + '|' + pol.toFixed(4) + '|' + dist.toFixed(3) + '|' +
              pan.x.toFixed(3) + '|' + pan.z.toFixed(3) + '|' + stageW + 'x' + stageH;
    if (key === lastKey) return;
    lastKey = key;
    var r = { width: stageW, height: stageH };
    var placed = [], pad = 3, top = TOP_PAD + 4;
    labels.forEach(function (l) {
      v.copy(l.anchor).project(camera);
      if (v.z > 1) { l.el.style.visibility = 'hidden'; return; }
      var x = (v.x * 0.5 + 0.5) * r.width;
      var y = (-v.y * 0.5 + 0.5) * r.height;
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
    var taken = [];
    placed.forEach(function (l) {
      var b = l.box;
      // no sliding: a label sits on its own building or it is not shown. Sliding
      // is what turned a far view into a stack of tags over the middle of the block.

      if (b.y < top) b.y = top;             // clamp before testing, or the test lies
      // a label that still has nowhere to sit is dropped rather than stacked
      var stillHit = false;
      for (var j = 0; j < taken.length; j++) {
        var t2 = taken[j];
        if (b.x < t2.x + t2.w + pad && b.x + b.w + pad > t2.x &&
            b.y < t2.y + t2.h + pad && b.y + b.h + pad > t2.y) { stillHit = true; break; }
      }
      if (stillHit) { l.el.style.visibility = 'hidden'; return; }
      if (b.x < 2 || b.x + b.w > r.width - 2 || b.y + b.h > r.height - 2) {
        l.el.style.visibility = 'hidden';
        return;
      }
      taken.push(b);
      l.el.style.visibility = 'visible';
      l.el.style.transform = 'translate(' + Math.round(b.x) + 'px,' + Math.round(b.y) + 'px)';
    });
  }

  // trees out on the open ground around the block
  var treeSpots = [];
  (function () {
    var seed = 7, rnd = function () { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    for (var n = 0; n < 110; n++) {
      var x = -20 + rnd() * (W + 40), z = -20 + rnd() * (H + 40);
      var inside = x > -MARGIN - 1 && x < W + MARGIN + 1 && z > -MARGIN - 1 && z < H + MARGIN + 1;
      if (inside) continue;
      treeSpots.push({ x: x, z: z, sc: 0.5 + rnd() * 0.45 });
    }
  })();

  var pickable = [];
  buildings.forEach(function (b) {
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
    if (!treeSpots.length) return;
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

  var TOP_PAD = 132;                      // the header and the stat chips own this strip
  var OVERSCAN = 0.78;                    // push past the edges: no bare corner at the top
  var fitPts = [], fitW = 1, fitH = 1;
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
    (window.CITY_BUILDINGS || []).forEach(function (b) {
      var p0 = place(b);
      fitPts.push(new THREE.Vector3(p0.x + b.w / 2, px(b.h), p0.y + b.d / 2));
    });
  }
  // vertical extent of what is on screen, in stage pixels, from distance d
  var fp = new THREE.Vector3();
  function onScreen(d) {
    applyCamera(d);
    camera.updateMatrixWorld(); camera.updateProjectionMatrix();
    var minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
    var winy0 = 1e9, winy1 = -1e9;
    fitPts.forEach(function (c) {
      fp.copy(c).project(camera);
      var x = (fp.x * 0.5 + 0.5) * fitW, y = (-fp.y * 0.5 + 0.5) * fitH;
      if (x < minx) minx = x; if (x > maxx) maxx = x;
      if (y < miny) miny = y; if (y > maxy) maxy = y;
      if (x > 0 && x < fitW) { if (y < winy0) winy0 = y; if (y > winy1) winy1 = y; }
    });
    // only what is actually on screen counts: a tower off the right edge must not
    // make the frame look fuller than it is
    if (winy0 > winy1) { winy0 = miny; winy1 = maxy; }
    return { w: maxx - minx, h: winy1 - winy0, cy: (winy0 + winy1) / 2 };
  }
  var MIN_D = 2.5;                       // one desk and the person at it
  var maxD = 0;
  function maxDistance() {
    if (maxD) return maxD;
    // far enough out that the whole block is inside the frame
    var px = pan.x, pz = pan.z;
    pan.set(0, 0, 0);
    // the fit rule, not the cover rule: every corner of the block inside the frame
    var band = Math.max(80, fitH - TOP_PAD);
    var d = fitDistance(), k, f, r;
    for (k = 0; k < 4; k++) {
      f = onScreen(d);
      r = Math.max(f.w / fitW, f.h / band) * 1.04;
      if (Math.abs(r - 1) < 0.02) break;
      d = Math.min(400, d * r);
    }
    pan.set(px, 0, pz);
    maxD = d;
    return d;
  }

  function fitDistance() {
    pan.set(0, 0, 0);                    // measure from a clean frame every time
    var band = Math.max(80, fitH - TOP_PAD);
    var cover = fitW / fitH < 0.95;      // tall phone viewport: fill it, no bare corner
    // walk the distance until what is on screen is exactly the size we want
    // two fixed-point steps: size scales as 1/distance, so the correction is exact
    var d = 30, k, f, r;
    for (k = 0; k < 3; k++) {
      f = onScreen(d);
      r = cover ? Math.min(f.w / fitW, f.h / band) * OVERSCAN : Math.max(f.w / fitW, f.h / band) * 0.92;
      window.__trace = (window.__trace || []).concat([[Math.round(d * 100) / 100, Math.round(r * 1000) / 1000, Math.round(f.w), Math.round(f.h), band]]);
      if (Math.abs(r - 1) < 0.005) break;
      d = Math.max(3, Math.min(400, d * r));
    }
    pan.set(0, 0, 0);
    return d;
  }

  function resize() {
    document.body.style.overflow = 'hidden';
    var r = canvas.parentElement.getBoundingClientRect();
    var w = Math.max(1, r.width), h = Math.max(1, r.height);
    fitW = w; fitH = h; stageW = w; stageH = h; lastKey = '';
    if (!fitPts.length) buildFitBox();
    // a phone pays for every one of these pixels; 1.5 is invisible and much cheaper
    var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2));
    renderer.setSize(w, h, false);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    camera.aspect = w / h;
    camera.setViewOffset(w, h, 0, Math.round(-TOP_PAD / 2), w, h);
    camera.updateProjectionMatrix();
    maxD = 0;
    var px = pan.x, pz = pan.z;
    var fitD = fitDistance();
    if (!window.__moved) { dist = fitD; pan.set(0, 0, 0); }
    else {
      pan.set(px, 0, pz);                 // a resize keeps where he dragged to
      dist = Math.min(Math.max(dist, MIN_D), maxDistance());
    }
  }
  window.addEventListener('resize', resize);
  // the stage can change size without a window resize (fonts, the rail settling)
  if (window.ResizeObserver) new ResizeObserver(function () { resize(); }).observe(canvas.parentElement);

  function applyCamera(useDist) {
    var r = useDist || dist;
    var tx = target.x + pan.x, ty = target.y + pan.y, tz = target.z + pan.z;
    scene.fog.near = r * 0.95; scene.fog.far = r * 2.0;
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
        var d = new Date(st.generated_at);
        var clock = document.getElementById('hudClock');
        if (clock) clock.textContent = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
        var age = document.getElementById('hudAge');
        if (age) {
          var mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
          age.textContent = mins < 1 ? 'just now' : mins + ' min ago';
        }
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
  // a figure you can read as a person at city distance: legs, torso, arms, head
  var torsoGeo = new THREE.CylinderGeometry(0.095, 0.125, 0.27, 6);
  var headGeo = new THREE.SphereGeometry(0.088, 10, 8);
  var legGeo = new THREE.BoxGeometry(0.055, 0.24, 0.06);
  var armGeo = new THREE.BoxGeometry(0.045, 0.21, 0.05);
  var pipGeo = new THREE.SphereGeometry(0.052, 8, 6);
  var headMat = new THREE.MeshLambertMaterial({ color: 0xe9b78d });
  var legMat = new THREE.MeshLambertMaterial({ color: 0x3d342c });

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

  var workerHits = [];                  // where each figure stands, for a finger-sized target
  function buildPeople(st) {
    while (peopleGroup.children.length) peopleGroup.remove(peopleGroup.children[0]);
    workerHits.length = 0;
    var by = {};
    (st.workers || []).forEach(function (w) { (by[w.company] = by[w.company] || []).push(w); });
    var byId = {};
    buildings.forEach(function (b) { byId[b.id] = b; });

    // one instanced mesh per body part and colour: 25 figures for about 25 draw
    // calls instead of 175, and every figure stays exactly where it was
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
    if (!spots.length) return;

    var M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), SC = new THREE.Vector3(1, 1, 1);
    function inst(geo, mat, list, place, cast) {
      if (!list.length) return null;
      var im = new THREE.InstancedMesh(geo, mat, list.length);
      im.castShadow = cast !== false;
      list.forEach(function (it, i) {
        place(it, P);
        M.compose(P, Q, SC);
        im.setMatrixAt(i, M);
      });
      im.instanceMatrix.needsUpdate = true;
      peopleGroup.add(im);
      return im;
    }

    // head and legs are the same colour for everyone
    inst(headGeo, headMat, spots, function (s, v) { v.set(s.x, 0.60, s.z); });
    var legs = [];
    spots.forEach(function (s) { legs.push({ x: s.x - 0.052, z: s.z }); legs.push({ x: s.x + 0.052, z: s.z }); });
    inst(legGeo, legMat, legs, function (l, v) { v.set(l.x, 0.12, l.z); });

    // torso and arms take the company colour, so one pair of meshes per company
    var comps = {};
    spots.forEach(function (s) { (comps[s.company] = comps[s.company] || []).push(s); });
    Object.keys(comps).forEach(function (id) {
      var list = comps[id];
      var mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(accent[id] || '#8a7357') });
      inst(torsoGeo, mat, list, function (s, v) { v.set(s.x, 0.375, s.z); });
      var arms = [];
      list.forEach(function (s) { arms.push({ x: s.x - 0.132, z: s.z }); arms.push({ x: s.x + 0.132, z: s.z }); });
      inst(armGeo, mat, arms, function (a, v) { v.set(a.x, 0.365, a.z); });
    });

    // the state pip keeps its own colour per state
    var states = {};
    spots.forEach(function (s) { (states[s.state] = states[s.state] || []).push(s); });
    Object.keys(states).forEach(function (k) {
      var mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(PIP[k] || PIP.idle) });
      inst(pipGeo, mat, states[k], function (s, v) { v.set(s.x, 0.735, s.z); }, false);
    });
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
    if (!kit || propsBuilt) return;
    if (location.search.indexOf('noprops') >= 0) { propsBuilt = true; return; }
    propsBuilt = true;
    var S = 0.25, i, j, k;
    var carsByRank = {}, housesByRank = {};
    function addCar(rank, x, z, rot) {
      if (nearBuilding(x, z)) return;
      (carsByRank[rank] = carsByRank[rank] || []).push({ x: x, z: z, r: rot });
    }
    function addHouse(rank, x, z, rot) {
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

  function loop(now) {
    applyCamera();
    renderer.render(scene, camera);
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
