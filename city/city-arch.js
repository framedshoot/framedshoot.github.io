/* city-arch.js - the architecture and ground pass for Operations City.

   One entry point:

     import { initArch } from './city-arch.js';
     const arch = initArch({ scene, camera, renderer });

   It builds the town - ground, streets, plaza, river, bridge, the ten
   buildings with their cutaway interiors, houses, trees, cars and street
   furniture - and returns a handle. Nothing global, nothing read from the
   DOM except an offscreen canvas for procedural textures, no scene lights
   (lighting owns those), no renderer flags.

   The handle:

     group        the THREE.Group everything lives in (already added to scene)
     pickables    [Mesh] one per building, userData.building = id. Raycast THIS
                  array for taps; it works at every level of detail.
     buildings    [{id, x, z, w, d, top, cx, cz}] - use top for label anchors
     bounds       {minX,maxX,minZ,maxZ,top} - for the camera fit
     walk         {rects, heightAt(x,z)} - where the crew may stand
     update(dt, camera)  - distance LOD; call once a frame
     setQuality('low'|'high'), setNight(t), stats(), dispose()

   Layout language: everything is read off the reference sheets - a tower is
   a podium, a shaft of floor trays around a solid core, one or two setbacks,
   and a mechanical penthouse with masts. The two near faces are glass you can
   see through rather than deleted geometry, so the cutaway survives rotation.
*/
  var T = null, scene = null, camera = null, renderer = null;

  // ---------------------------------------------------------------- numbers
  var TW = 60;                      // world px per tile, same as city3d
  var S = 1 / TW;
  var PLOT = 3.9, ROAD = 1.05;
  var HS = 2.0;                     // verticality: how far a tower is stretched
  var PLOT_X = PLOT + ROAD;         // 4.95, the plot pitch in the block
  var FLOOR_TINT = '#d6c3a2';       // warm timber floor, so darker furniture reads against it
  var CORE_COL = '#6f6a5e';         // the core walls, darker than the floor
  var STAIR_COL = '#cbc5b6';        // treads, light enough to read against the core

  var PAL = {
    cream: '#f4e9d7', plate: '#e7dbc0', ground: '#cfc7ad',
    concrete: '#d7d2c6', concreteMid: '#bfb9ab', concreteDark: '#9d988c',
    timber: '#c39c6d', timberDark: '#8a6a48', white: '#f7f4ec',
    glass: '#9fb4c2', asphalt: '#4b4b50', kerb: '#e3ddcf', pave: '#ddd5c2',
    grass: '#8ba267', grassDark: '#71864f', water: '#3f6f7d', soil: '#8a7250',
    roof: '#b3aea2', metal: '#8d939a', dark: '#2b2d33', lit: '#ffd9a4',
    marking: '#e8e2d2'
  };

  function srgb(h) {                       // '#rrggbb' -> linear [r,g,b]
    var n = parseInt(h.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    function f(c) { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    return [f(r), f(g), f(b)];
  }
  function shade(h, k) {                    // lighten (k>1) or darken (k<1) a hex
    var n = parseInt(h.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    function c(v) { return Math.max(0, Math.min(255, Math.round(v * k))); }
    return '#' + ((1 << 24) + (c(r) << 16) + (c(g) << 8) + c(b)).toString(16).slice(1);
  }
  function rng(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  // ---------------------------------------------------------------- geometry
  // One unit primitive per shape, placed by matrix and merged into one buffer
  // per material. A whole tower is then one draw call, and the performance
  // agent can still read the part list off the handle if it wants to instance.
  var U = {};
  function prims() {
    if (U.box) return;
    U.box = new T.BoxGeometry(1, 1, 1);
    U.plane = new T.PlaneGeometry(1, 1);
    U.cyl = new T.CylinderGeometry(0.5, 0.5, 1, 10, 1);
    U.cyl6 = new T.CylinderGeometry(0.5, 0.5, 1, 6, 1);
    U.cone = new T.ConeGeometry(0.5, 1, 8, 1);
    U.ico = new T.IcosahedronGeometry(0.5, 0);   // 20 faces: at this scale detail 1 was 4x the triangles for nothing
    // a pitched roof: triangular prism, ridge along X, base 1 x 1, height 1
    var g = new T.BufferGeometry();
    var p = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5, -0.5, 1, 0, 0.5, 1, 0];
    var idx = [0, 1, 4, 1, 5, 4, 3, 4, 5, 3, 5, 2, 0, 4, 3, 1, 2, 5, 0, 3, 2, 0, 2, 1];
    var uv = [0, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 1];
    g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    U.prism = g;
  }

  var _m4, _q, _v, _s, _e, _n3, _p, _nv;
  function xforms() {
    if (_m4) return;
    _m4 = new T.Matrix4(); _q = new T.Quaternion(); _v = new T.Vector3();
    _s = new T.Vector3(); _e = new T.Euler(); _n3 = new T.Matrix3();
    _p = new T.Vector3(); _nv = new T.Vector3();
  }

  function Part() { this.parts = []; }
  Part.prototype.add = function (geo, x, y, z, sx, sy, sz, color, ry, rx, rz) {
    _v.set(x, y, z); _s.set(sx, sy, sz);
    _e.set(rx || 0, ry || 0, rz || 0); _q.setFromEuler(_e);
    _m4.compose(_v, _q, _s);
    this.parts.push({ g: geo, m: _m4.clone(), c: color });
    return this;
  };
  Part.prototype.box = function (w, h, d, x, y, z, color, ry) {
    return this.add(U.box, x, y + h / 2, z, w, h, d, color, ry);
  };
  Part.prototype.slab = function (w, h, d, x, y, z, color, ry) {   // centred in y
    return this.add(U.box, x, y, z, w, h, d, color, ry);
  };
  Part.prototype.cyl = function (r, h, x, y, z, color, seg) {
    return this.add(seg === 6 ? U.cyl6 : U.cyl, x, y + h / 2, z, r * 2, h, r * 2, color);
  };
  Part.prototype.geo = function (geo, x, y, z, sx, sy, sz, color, ry) {
    return this.add(geo, x, y, z, sx, sy, sz, color, ry);
  };
  Part.prototype.build = function () {
    var n = this.parts.length; if (!n) return null;
    var total = 0, i, k, pt;
    for (i = 0; i < n; i++) {
      pt = this.parts[i];
      total += pt.g.attributes.position.count;
    }
    var pos = new Float32Array(total * 3), nor = new Float32Array(total * 3),
        uv = new Float32Array(total * 2), col = new Float32Array(total * 3);
    var idx = [];
    var off = 0;
    for (i = 0; i < n; i++) {
      pt = this.parts[i];
      var pa = pt.g.attributes.position, na = pt.g.attributes.normal, ua = pt.g.attributes.uv;
      var ia = pt.g.index;
      var c = srgb(pt.c || '#ffffff');
      _n3.getNormalMatrix(pt.m);
      for (k = 0; k < pa.count; k++) {
        _p.fromBufferAttribute(pa, k).applyMatrix4(pt.m);
        pos[(off + k) * 3] = _p.x; pos[(off + k) * 3 + 1] = _p.y; pos[(off + k) * 3 + 2] = _p.z;
        _nv.fromBufferAttribute(na, k).applyMatrix3(_n3).normalize();
        nor[(off + k) * 3] = _nv.x; nor[(off + k) * 3 + 1] = _nv.y; nor[(off + k) * 3 + 2] = _nv.z;
        if (ua) { uv[(off + k) * 2] = ua.getX(k); uv[(off + k) * 2 + 1] = ua.getY(k); }
        var gc = pt.g.attributes.color;
        if (gc) {
          col[(off + k) * 3] = c[0] * gc.getX(k);
          col[(off + k) * 3 + 1] = c[1] * gc.getY(k);
          col[(off + k) * 3 + 2] = c[2] * gc.getZ(k);
        } else {
          col[(off + k) * 3] = c[0]; col[(off + k) * 3 + 1] = c[1]; col[(off + k) * 3 + 2] = c[2];
        }
      }
      if (ia) for (k = 0; k < ia.count; k++) idx.push(ia.getX(k) + off);
      else for (k = 0; k < pa.count; k++) idx.push(k + off);
      off += pa.count;
    }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.BufferAttribute(nor, 3));
    g.setAttribute('uv', new T.BufferAttribute(uv, 2));
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    g.userData.tris = idx.length / 3;
    return g;
  };

  // ---------------------------------------------------------------- textures
  function canvas2d(w, h) {
    var c = (typeof document !== 'undefined' && document.createElement)
      ? document.createElement('canvas') : new OffscreenCanvas(w, h);
    c.width = w; c.height = h;
    return { c: c, g: c.getContext('2d') };
  }
  function tex(c, repX, repY) {
    var t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping;
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 2;
    if (repX || repY) t.repeat.set(repX || 1, repY || 1);
    return t;
  }

  // A curtain wall, drawn once per building: mullions, spandrels, a sky
  // reflection baked into the glass, and a separate emissive sheet for the
  // windows that are lit. 128 x 512 is enough: a facade is never wider than a
  // few hundred pixels on this page.
  function facadeMaps(spec, tint, floors, bays) {
    var W = 128, H = 512, i, j;
    var a = canvas2d(W, H), g = a.g;
    var e = canvas2d(W, H), ge = e.g;
    var fh = H / floors, bw = W / bays;
    ge.fillStyle = '#000'; ge.fillRect(0, 0, W, H);

    // glass: sky above, ground bounce below, one warm edge on the sun side
    var grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#d7e6ef');
    grd.addColorStop(0.45, '#a8bcc9');
    grd.addColorStop(1, '#8fa4b2');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    var sun = g.createLinearGradient(0, 0, W, 0);
    sun.addColorStop(0, 'rgba(255,236,205,.55)');
    sun.addColorStop(0.35, 'rgba(255,236,205,0)');
    sun.addColorStop(1, 'rgba(120,140,158,.25)');
    g.fillStyle = sun; g.fillRect(0, 0, W, H);

    var r = rng(spec.id.length * 977 + floors * 31 + bays * 7);
    for (j = 0; j < floors; j++) {
      var y0 = H - (j + 1) * fh;
      // spandrel band
      g.fillStyle = tint; g.fillRect(0, y0 + fh - Math.max(2, fh * 0.30), W, Math.max(2, fh * 0.30));
      g.fillStyle = 'rgba(255,255,255,.10)'; g.fillRect(0, y0 + fh - Math.max(2, fh * 0.30), W, 1);
      g.fillStyle = 'rgba(20,26,32,.16)'; g.fillRect(0, y0 + fh - 1, W, 1);
      for (i = 0; i < bays; i++) {
        var x0 = i * bw;
        var v = r();
        if (v > 0.62) {                              // a pane catching more sky
          g.fillStyle = 'rgba(226,240,248,' + (0.10 + v * 0.22).toFixed(2) + ')';
          g.fillRect(x0 + 1, y0 + 1, bw - 2, fh * 0.68);
        } else if (v < 0.16) {
          g.fillStyle = 'rgba(58,74,88,.20)';
          g.fillRect(x0 + 1, y0 + 1, bw - 2, fh * 0.68);
        }
        if (r() < 0.16) {                            // a lit room, for the night map
          var lw = bw - 2, lh = fh * 0.6;
          ge.fillStyle = 'rgba(255,214,160,' + (0.45 + r() * 0.5).toFixed(2) + ')';
          ge.fillRect(x0 + 1, y0 + 2, lw, lh);
        }
      }
      // mullions
      g.fillStyle = 'rgba(74,86,96,.75)';
      for (i = 0; i <= bays; i++) g.fillRect(Math.round(i * bw) - 0.5, y0, 1, fh);
      g.fillRect(0, y0, W, 1);
    }
    // parapet
    g.fillStyle = PAL.concrete; g.fillRect(0, 0, W, Math.max(3, fh * 0.22));
    // ground floor: taller, brighter, a lobby behind glass
    var gh = fh * 1.6;
    g.fillStyle = 'rgba(236,232,220,.55)'; g.fillRect(0, H - gh, W, gh);
    g.fillStyle = 'rgba(255,246,226,.85)'; g.fillRect(6, H - gh + 4, W - 12, gh - 10);
    g.fillStyle = 'rgba(70,60,48,.45)'; g.fillRect(0, H - gh, W, 2);
    ge.fillStyle = 'rgba(255,226,180,.9)'; ge.fillRect(6, H - gh + 6, W - 12, gh - 14);

    return { map: tex(a.c), emissive: tex(e.c) };
  }

  function glassMap() {
    var W = 64, H = 128, a = canvas2d(W, H), g = a.g;
    g.fillStyle = '#c3d5e0'; g.fillRect(0, 0, W, H);
    var grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, 'rgba(232,244,252,.9)');
    grd.addColorStop(0.5, 'rgba(168,190,204,.55)');
    grd.addColorStop(1, 'rgba(120,142,158,.7)');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    // a floor of glass: 8 bays, one spandrel band, mullions
    g.fillStyle = 'rgba(58,70,80,.85)';
    for (var i = 0; i <= 8; i++) g.fillRect(i * 8 - 0.7, 0, 1.4, H);
    g.fillStyle = 'rgba(58,70,80,.80)'; g.fillRect(0, H - 15, W, 1.4);
    g.fillStyle = 'rgba(226,234,240,.55)'; g.fillRect(0, H - 14, W, 14);
    return tex(a.c);
  }

  function asphaltMap() {
    var W = 256, H = 256, a = canvas2d(W, H), g = a.g, r = rng(41), i;
    g.fillStyle = '#4b4b50'; g.fillRect(0, 0, W, H);
    for (i = 0; i < 5200; i++) {
      var v = 60 + Math.floor(r() * 40);
      g.fillStyle = 'rgba(' + v + ',' + v + ',' + (v + 4) + ',' + (0.10 + r() * 0.18).toFixed(2) + ')';
      g.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2);
    }
    // wet patches: broad soft sheen, not puddles with edges
    for (i = 0; i < 7; i++) {
      var cx = r() * W, cy = r() * H, rad = 22 + r() * 46;
      var gg = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
      gg.addColorStop(0, 'rgba(150,162,176,.16)');
      gg.addColorStop(1, 'rgba(150,162,176,0)');
      g.fillStyle = gg; g.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
    return tex(a.c, 1, 1);
  }

  function pavingMap() {
    var W = 256, H = 256, a = canvas2d(W, H), g = a.g, r = rng(17), i, j;
    g.fillStyle = PAL.pave; g.fillRect(0, 0, W, H);
    var cell = 32;
    for (j = 0; j < H / cell; j++) {
      for (i = 0; i < W / cell; i++) {
        var v = 0.94 + r() * 0.10;
        g.fillStyle = 'rgba(' + Math.round(221 * v) + ',' + Math.round(213 * v) + ',' + Math.round(194 * v) + ',1)';
        g.fillRect(i * cell + 1, j * cell + 1, cell - 2, cell - 2);
      }
    }
    g.strokeStyle = 'rgba(168,158,136,.55)'; g.lineWidth = 1.5;
    for (i = 0; i <= W / cell; i++) {
      g.beginPath(); g.moveTo(i * cell, 0); g.lineTo(i * cell, H); g.stroke();
      g.beginPath(); g.moveTo(0, i * cell); g.lineTo(W, i * cell); g.stroke();
    }
    return tex(a.c, 1, 1);
  }

  function grassMap() {
    var W = 128, H = 128, a = canvas2d(W, H), g = a.g, r = rng(9), i;
    g.fillStyle = PAL.grass; g.fillRect(0, 0, W, H);
    for (i = 0; i < 2400; i++) {
      var k = r();
      g.fillStyle = k > 0.6 ? 'rgba(108,128,74,.35)' : 'rgba(160,176,116,.30)';
      g.fillRect(r() * W, r() * H, 1, 1 + r() * 2);
    }
    return tex(a.c, 1, 1);
  }

  // A six-face sky, so glass has something to reflect without an HDRI.
  function skyCube() {
    var faces = [], i, f, g;
    var sky = ['#e9f2f8', '#d3e4ef', '#b9cfdf', '#a9c1d2', '#93aebf'];
    for (i = 0; i < 6; i++) {
      f = canvas2d(64, 64); g = f.g;
      if (i === 2) { g.fillStyle = '#cfe3f0'; g.fillRect(0, 0, 64, 64); }          // up
      else if (i === 3) { g.fillStyle = '#bfae8e'; g.fillRect(0, 0, 64, 64); }     // down
      else {
        var grd = g.createLinearGradient(0, 0, 0, 64);
        grd.addColorStop(0, '#dcebf5'); grd.addColorStop(0.55, '#e8eee8');
        grd.addColorStop(0.72, '#f3e6cf'); grd.addColorStop(1, '#b7a98c');
        g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
        // a soft sun blob on +X, upper left in the city's light
        if (i === 0) {
          var sg = g.createRadialGradient(20, 16, 0, 20, 16, 26);
          sg.addColorStop(0, 'rgba(255,246,224,.95)'); sg.addColorStop(1, 'rgba(255,246,224,0)');
          g.fillStyle = sg; g.fillRect(0, 0, 64, 64);
        }
      }
      faces.push(f.c);
    }
    var ct = new T.CubeTexture(faces);
    ct.needsUpdate = true;
    ct.colorSpace = T.SRGBColorSpace;
    return ct;
  }

  // ---------------------------------------------------------------- materials
  var MAT = {};
  function makeMaterials(accentOf) {
    var env = skyCube();
    MAT.trim = new T.MeshLambertMaterial({ vertexColors: true });
    // interiors sit in their own light: a touch of self-illumination so a floor
    // reads through the glass instead of going to shadow
    MAT.inside = new T.MeshLambertMaterial({ vertexColors: true, emissive: new T.Color('#241c14') });
    MAT.trimFlat = new T.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    MAT.glass = new T.MeshStandardMaterial({
      map: glassMap(), transparent: true, opacity: 0.20, depthWrite: false,
      roughness: 0.12, metalness: 0.86, envMap: env, envMapIntensity: 0.9,
      color: new T.Color('#dbe9f2'), side: T.FrontSide
    });
    MAT.asphalt = new T.MeshStandardMaterial({
      map: asphaltMap(), color: new T.Color('#b8b8bd'), roughness: 0.44, metalness: 0.10,
      envMap: env, envMapIntensity: 0.35
    });
    MAT.paving = new T.MeshLambertMaterial({ map: pavingMap(), color: new T.Color('#ffffff') });
    MAT.grass = new T.MeshLambertMaterial({ map: grassMap(), color: new T.Color('#ffffff') });
    MAT.marking = new T.MeshLambertMaterial({ color: new T.Color('#e8e2d2') });
    MAT.water = new T.MeshStandardMaterial({
      color: new T.Color(PAL.water), roughness: 0.08, metalness: 0.6,
      envMap: env, envMapIntensity: 0.85
    });
    MAT.car = new T.MeshStandardMaterial({
      vertexColors: true, roughness: 0.32, metalness: 0.42, envMap: env, envMapIntensity: 0.55
    });
    MAT.env = env;
    return MAT;
  }

  // ---------------------------------------------------------------- a tower
  // Podium, a shaft of floor trays round a solid core, one or two setbacks,
  // and a plant room on top. The near faces are glass, not missing walls, so
  // the cutaway reads from any angle he turns the city to.
  function buildTower(spec, ctx) {
    var w = spec.w, d = spec.d;
    var H = Math.max(1.1, spec.hpx * S * HS);
    var floors = clamp(Math.round(H / 0.62), 3, 20);
    var fh = H / floors;
    var body = spec.body || '#cf8f45';
    var accent = (ctx.accent && ctx.accent[spec.id]) || body;
    // the building's own colour, pulled toward the palette so ten towers read
    // as one city and not ten crayons
    var tint = mix(body, '#c3c8c9', 0.66);
    var tintWarm = mix(accent, '#d3c7b2', 0.58);

    var bays = clamp(Math.round(w * 3.2), 4, 12);
    var maps = facadeMaps(spec, tint, floors, bays);
    var mat = new T.MeshStandardMaterial({
      map: maps.map, emissiveMap: maps.emissive, emissive: new T.Color(PAL.lit),
      emissiveIntensity: 0.55, roughness: 0.60, metalness: 0.14,
      envMap: MAT.env, envMapIntensity: 0.22
    });
    if (ctx.materials) ctx.materials.push(mat);

    var skin = new Part(), detail = new Part(), inside = new Part();
    // The shell is built twice: one merged box for far tier, and four walls
    // for near tier. Near tier cuts the two walls facing the camera and keeps
    // the other two, so the building still has an outside where it is not cut.
    // A wall is only ever seen from the far side of the cut, so there is one
    // shell per camera quadrant, each holding that quadrant's two far walls.
    // Exactly one is visible at a time: one draw call, not four. The walls
    // face INTO the building, because that is the side you look at them from.
    var QUAD = ['1,1', '1,-1', '-1,1', '-1,-1'];
    var wallQ = { '1,1': new Part(), '1,-1': new Part(), '-1,1': new Part(), '-1,-1': new Part() };
    var coreQ = { '1,1': new Part(), '1,-1': new Part(), '-1,1': new Part(), '-1,-1': new Part() };
    function walls(w2, h2, d2, cx2, y2, cz2) {
      QUAD.forEach(function (k) {
        var q = k.split(','), p = wallQ[k];
        // the two walls on the far side of the cut
        p.add(U.plane, cx2 - q[0] * w2 / 2, y2, cz2, d2, h2, 1, '#ffffff', q[0] > 0 ? Math.PI / 2 : -Math.PI / 2);
        p.add(U.plane, cx2, y2, cz2 - q[1] * d2 / 2, w2, h2, 1, '#ffffff', q[1] > 0 ? 0 : Math.PI);
        // a column at each end of the cut edge, so the corner the cut passes
        // through still has something holding the floors
        p.box(0.075, h2, 0.075, cx2 - q[0] * (w2 / 2 - 0.04), y2 - h2 / 2, cz2 + q[1] * (d2 / 2 - 0.04), '#ffffff');
        p.box(0.075, h2, 0.075, cx2 + q[0] * (w2 / 2 - 0.04), y2 - h2 / 2, cz2 - q[1] * (d2 / 2 - 0.04), '#ffffff');
      });
    }
    function coreWalls(cw, ch, cd, cx2, y2, cz2) {
      QUAD.forEach(function (k) {
        var q = k.split(','), p = coreQ[k];
        p.box(cw, ch, 0.05, cx2, y2, cz2 - q[1] * cd / 2, CORE_COL);
        p.box(0.05, ch, cd, cx2 - q[0] * cw / 2, y2, cz2, CORE_COL);
      });
    }
    var glass = { px: new Part(), nx: new Part(), pz: new Part(), nz: new Part() };

    // The buildings module already gives each tower its own tier profile -
    // how far up each setback starts and how far in it steps - so the
    // silhouettes are its data, not a guess of mine. Without it every tower
    // gets the same three-step shape, which is what made them look alike.
    var steps = spec.steps;
    if (!steps && spec.tiers && spec.tiers.length) {
      var base = spec.tiers[0][1] || 1;
      steps = spec.tiers.map(function (t, i) {
        var next = spec.tiers[i + 1] ? spec.tiers[i + 1][0] : 1;
        return { h: Math.max(0.06, next - t[0]), k: (t[1] || 1) / base };
      });
    }
    steps = steps || defaultSteps(H);
    var x = spec.x, z = spec.z;
    var cx = x + w / 2, cz = z + d / 2;
    var segs = [], y0 = 0, sw = w, sd = d;
    steps.forEach(function (st) {
      var segH = H * st.h;
      segs.push({ y: y0, h: segH, w: sw, d: sd });
      y0 += segH; sw *= st.k; sd *= st.k;
    });

    var halfA = new Part(), halfB = new Part(), corePart = new Part();
    // Anything that would roof over the section is built per quadrant, so the
    // near half's roof comes away with the near half and you look down into
    // the top floors from overhead - the cut has to read from above too.
    function halfOf(ox, oz) { return (ox * oz > 0) ? halfA : halfB; }

    // ---- podium: two tall floors, glazed, wider than the shaft
    var podH = Math.min(H * 0.30, fh * 2.4);
    var pw = w * 1.10, pd = d * 1.10;
    skin.box(pw, podH, pd, cx, 0, cz, tintWarm);
    walls(pw, podH, pd, cx, podH / 2, cz);
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) {
      halfOf(q[0], q[1]).slab(pw * 0.51, 0.07, pd * 0.51,
        cx + q[0] * pw * 0.25, podH + 0.02, cz + q[1] * pd * 0.25, PAL.concreteDark);
    });
    skin.box(pw * 0.30, podH * 0.72, 0.06, cx - pw * 0.22, 0, cz + pd / 2 + 0.01, shade(tintWarm, 0.72));
    skin.box(0.06, podH * 0.72, pd * 0.30, cx + pw / 2 + 0.01, 0, cz - pd * 0.20, shade(tintWarm, 0.72));
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) {
      halfOf(q[0], q[1]).slab(pw * 0.50, 0.05, pd * 0.50,
        cx + q[0] * pw * 0.25, 0.02, cz + q[1] * pd * 0.25, FLOOR_TINT);
    });
    // the lobby's glass, and its ceiling
    glass.pz.add(U.plane, cx, podH / 2, cz + pd / 2, pw, podH, 1, '#ffffff', 0);
    glass.nz.add(U.plane, cx, podH / 2, cz - pd / 2, pw, podH, 1, '#ffffff', Math.PI);
    glass.px.add(U.plane, cx + pw / 2, podH / 2, cz, pd, podH, 1, '#ffffff', Math.PI / 2);
    glass.nx.add(U.plane, cx - pw / 2, podH / 2, cz, pd, podH, 1, '#ffffff', -Math.PI / 2);

    // ---- the shaft
    // Floors are built as four quadrants in two diagonal halves. The half
    // facing the camera is dropped and the other three quarters stay, so the
    // building is a section you look into - whole desks, whole floors, the
    // core standing in the middle - and it stays a section as he turns it.
    var coreW = 0.30, coreD = 0.36;
    segs.forEach(function (sg, si) {
      var top = sg.y + sg.h;
      skin.box(sg.w, sg.h, sg.d, cx, sg.y, cz, tint);
      walls(sg.w, sg.h - 0.01, sg.d, cx, sg.y + sg.h / 2, cz);
      var f0 = Math.round(sg.y / fh), f1 = Math.round(top / fh);
      for (var f = f0; f < f1; f++) {
        var yy = f * fh;
        if (yy < 0.02) continue;
        // the floor tray belongs to the quadrants below, not to the whole
        // footprint: a full tray here roofs over the section and hides it
      }
      // the core is a shaft, not a solid block: four walls round a stair. The
      // near two walls are cut with the building, so the stair shows.
      var cw = sg.w * coreW, cd = sg.d * coreD;
      coreWalls(cw, sg.h, cd, cx, sg.y, cz);
      // the stair climbs a whole storey and lands on the slab above it, then
      // turns and comes back on the other side: floor to floor, not a ribbon
      var STEPS = 8;
      for (var fi = 0; ; fi++) {
        var fy2 = sg.y + fi * fh;
        if (fy2 + fh > top + 0.02) break;
        var dir = (fi % 2) ? -1 : 1;
        for (var st2 = 0; st2 < STEPS; st2++) {
          var t3 = (st2 + 0.5) / STEPS;
          corePart.box(cw * 0.36, fh * 0.09, cd * 0.11,
            cx + dir * cw * (0.30 - 0.60 * t3),
            fy2 + t3 * fh,
            cz + dir * cd * 0.26,
            STAIR_COL);
        }
        // the landing, level with the floor it arrives on
        corePart.box(cw * 0.46, 0.035, cd * 0.34,
          cx - dir * cw * 0.24, fy2 + fh - 0.02, cz + dir * cd * 0.26, STAIR_COL);
      }
      for (var ff = f0; ff < f1; ff++) {
        var fy = ff * fh;
        if (fy < 0.05) continue;
        var r2 = rng(spec.id.length * 131 + ff * 17 + si * 7);
        for (var qx = 0; qx < 2; qx++) {
          for (var qz = 0; qz < 2; qz++) {
            var sx = qx ? 1 : -1, sz = qz ? 1 : -1;
            var part = (sx * sz > 0) ? halfA : halfB;
            var qw = sg.w * 0.48, qd = sg.d * 0.48;
            var qcx = cx + sx * sg.w * 0.25, qcz = cz + sz * sg.d * 0.25;
            // a floor is a structural slab, not a sheet: a darker edge band
            // with the finished floor laid on top of it
            part.slab(sg.w * 0.505, 0.030, sg.d * 0.505, qcx, fy - 0.014, qcz, '#b4ac99');
            part.slab(sg.w * 0.505, 0.024, sg.d * 0.505, qcx, fy + 0.006, qcz, FLOOR_TINT);
            // a floor of workstations, not a floor of slabs: a grid of desks
            // with a monitor, a chair, and someone at about one in three. The
            // furniture is exaggerated on purpose - at true scale it is two
            // pixels - but the grid is what makes a floor read as a floor.
            for (var ri = 0; ri < 2; ri++) {
              for (var ci = 0; ci < 3; ci++) {
                var dx2 = qcx + (ci - 1) * 0.27 * qw;
                var dz2 = qcz + (ri ? 0.24 : -0.24) * qd;
                part.box(0.205, 0.032, 0.115, dx2, fy + 0.042, dz2, '#5b452c');        // desk top
                part.box(0.055, 0.040, 0.095, dx2 + 0.070, fy + 0.002, dz2, '#43331f'); // pedestal
                part.box(0.075, 0.050, 0.010, dx2, fy + 0.074, dz2 - 0.035, '#2b3138'); // screen
                part.box(0.070, 0.105, 0.070, dx2, fy + 0.012, dz2 + 0.100, '#3a4046'); // chair back
                if (r2() < 0.62) {                                                      // someone working
                  // lightest thing on the floor on purpose: a dark figure at
                  // this size is a smudge, and the point is that he can see them
                  part.box(0.078, 0.135, 0.052, dx2, fy + 0.022, dz2 + 0.088, '#e9e3d2');
                  part.box(0.055, 0.055, 0.055, dx2, fy + 0.157, dz2 + 0.088, '#d8b08a');
                }
              }
            }
            if (ff % 3 === 1) {   // a meeting room in one quadrant now and then
              part.box(qw * 0.62, 0.07, qd * 0.32, qcx, fy + 0.045, qcz, '#4a3826');
              part.box(0.09, 0.14, 0.09, qcx - qw * 0.22, fy + 0.02, qcz - qd * 0.20, '#33383d');
              part.box(0.09, 0.14, 0.09, qcx + qw * 0.22, fy + 0.02, qcz - qd * 0.20, '#33383d');
              part.box(0.09, 0.14, 0.09, qcx - qw * 0.22, fy + 0.02, qcz + qd * 0.20, '#33383d');
              part.box(0.09, 0.14, 0.09, qcx + qw * 0.22, fy + 0.02, qcz + qd * 0.20, '#33383d');
            }
            if (ff % 4 === 2) {   // a plant by the corner
              part.box(0.075, 0.055, 0.075, qcx + sx * qw * 0.36, fy + 0.02, qcz + sz * qd * 0.36, '#8a7250');
              part.box(0.11, 0.10, 0.11, qcx + sx * qw * 0.36, fy + 0.085, qcz + sz * qd * 0.36, '#6f8a53');
            }
            // a partition wall along one edge of the quadrant
            // waist height, so the desks read over the top of it: a partition
            // that hides the room is worse than no partition at all
            part.box(0.045, fh * 0.26, qd * 0.70, qcx - sx * qw * 0.46, fy + 0.02, qcz, '#9c7a52');
          }
        }
      }
      // glass on the four sides of this segment
      var gh = sg.h - 0.02;
      var gy = sg.y + gh / 2;
      var nfl = Math.max(1, Math.round(sg.h / fh));
      var gwx = uvVPlane(sg.w, gh, sg.w / 2.4, nfl);
      var gwz = uvVPlane(sg.d, gh, sg.d / 2.4, nfl);
      glass.pz.add(gwx, cx, gy, cz + sg.d / 2, 1, 1, 1, '#ffffff', 0);
      glass.nz.add(gwx, cx, gy, cz - sg.d / 2, 1, 1, 1, '#ffffff', Math.PI);
      glass.px.add(gwz, cx + sg.w / 2, gy, cz, 1, 1, 1, '#ffffff', Math.PI / 2);
      glass.nx.add(gwz, cx - sg.w / 2, gy, cz, 1, 1, 1, '#ffffff', -Math.PI / 2);
    });

    // ---- the crown: plant room, railing, masts, a helipad on the wide ones
    var topY = y0;
    var topW = sw, topD = sd;
    var plantH = Math.min(0.55, H * 0.05 + 0.18);
    var variant = (spec.id.charCodeAt(0) + spec.id.length * 3) % 4;
    function plantBox(w2, h2, d2, x2, y2, z2, c2) {
      halfOf(x2 - cx, z2 - cz).box(w2, h2, d2, x2, y2, z2, c2);
    }
    function plantSlab(w2, h2, d2, x2, y2, z2, c2) {
      halfOf(x2 - cx, z2 - cz).slab(w2, h2, d2, x2, y2, z2, c2);
    }
    if (variant === 0) {              // one long plant room across the roof
      plantBox(topW * 0.74, plantH, topD * 0.34, cx, topY, cz - topD * 0.18, shade(tint, 1.05));
      plantSlab(topW * 0.78, 0.03, topD * 0.38, cx, topY + plantH + 0.015, cz - topD * 0.18, PAL.concrete);
      plantBox(topW * 0.16, plantH * 0.5, topD * 0.16, cx - topW * 0.26, topY, cz + topD * 0.22, PAL.metal);
    } else if (variant === 1) {       // a cluster of units
      plantBox(topW * 0.30, plantH * 1.15, topD * 0.26, cx - topW * 0.16, topY, cz - topD * 0.10, shade(tint, 1.04));
      plantBox(topW * 0.22, plantH * 0.75, topD * 0.20, cx + topW * 0.18, topY, cz - topD * 0.22, PAL.metal);
      plantBox(topW * 0.18, plantH * 0.55, topD * 0.18, cx + topW * 0.12, topY, cz + topD * 0.16, PAL.concreteMid);
      plantSlab(topW * 0.34, 0.03, topD * 0.30, cx - topW * 0.16, topY + plantH * 1.15 + 0.015, cz - topD * 0.10, PAL.concrete);
    } else if (variant === 2) {       // a glazed penthouse set back, railed
      plantBox(topW * 0.46, plantH * 1.5, topD * 0.40, cx, topY, cz, shade(tint, 1.10));
      plantSlab(topW * 0.50, 0.035, topD * 0.44, cx, topY + plantH * 1.5 + 0.02, cz, PAL.concreteDark);
      plantBox(topW * 0.14, plantH * 0.6, topD * 0.14, cx + topW * 0.30, topY, cz - topD * 0.28, PAL.metal);
    } else {                          // parapet and plant only
      plantBox(topW * 0.24, plantH * 0.8, topD * 0.22, cx - topW * 0.24, topY, cz + topD * 0.18, shade(tint, 1.06));
      plantBox(topW * 0.14, plantH * 0.45, topD * 0.14, cx + topW * 0.26, topY, cz - topD * 0.24, PAL.metal);
    }
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (q) {
      halfOf(q[0], q[1]).slab(topW * 0.51, 0.06, topD * 0.51,
        cx + q[0] * topW * 0.25, topY + 0.03, cz + q[1] * topD * 0.25, shade(tint, 0.9));
    });
    var railH = 0.10;
    [[-1, 0], [1, 0], [0, -1], [0, 1]].forEach(function (side) {
      var lx = side[0], lz = side[1];
      plantSlab(lx ? 0.02 : topW, railH, lz ? 0.02 : topD,
        cx + lx * topW / 2, topY + 0.06 + railH / 2, cz + lz * topD / 2, PAL.metal);
    });
    var mastH = 0.5 + Math.min(1.4, H * 0.14);
    detail.cyl(0.022, mastH, cx + topW * 0.28, topY + plantH * 0.4, cz + topD * 0.26, PAL.metal, 6);
    detail.cyl(0.018, mastH * 0.7, cx - topW * 0.30, topY + plantH * 0.3, cz + topD * 0.24, PAL.metal, 6);
    detail.cyl(0.010, mastH * 1.1, cx + topW * 0.28, topY + plantH * 0.4 + mastH, cz + topD * 0.26, PAL.metal, 6);
    if (spec.spire || spec.crown) {
      detail.cyl(0.014, mastH * 1.5, cx, topY + plantH * 0.5, cz, PAL.metal, 6);
    }
    if (H > 4.5) {
      detail.cyl(topW * 0.17, 0.02, cx + topW * 0.22, topY + 0.06, cz - topD * 0.24, PAL.concreteDark, 12);
      detail.box(topW * 0.05, 0.022, topD * 0.10, cx + topW * 0.22, topY + 0.06, cz - topD * 0.24, PAL.white);
    }

    // ---- lobby interior: reception desk, plants, a bench
    inside.box(pw * 0.16, 0.14, 0.07, cx - pw * 0.14, 0.02, cz + pd * 0.20, PAL.timber);
    inside.box(pw * 0.05, 0.05, 0.05, cx + pw * 0.20, 0.02, cz + pd * 0.16, PAL.grassDark);
    inside.box(pw * 0.05, 0.05, 0.05, cx - pw * 0.30, 0.02, cz - pd * 0.22, PAL.grassDark);
    inside.box(pw * 0.18, 0.03, 0.05, cx + pw * 0.10, 0.02, cz - pd * 0.26, PAL.timberDark);

    var skinGeo = skin.build(), detailGeo = detail.build();
    var halfAgeo = halfA.build(), halfBgeo = halfB.build(), coreGeo = corePart.build();
    var skinMesh = new T.Mesh(skinGeo, mat);
    skinMesh.castShadow = true; skinMesh.receiveShadow = true;
    skinMesh.userData.building = spec.id;
    var halfAmesh = new T.Mesh(halfAgeo, MAT.inside);
    var halfBmesh = new T.Mesh(halfBgeo, MAT.inside);
    var coreMesh = new T.Mesh(coreGeo, MAT.inside);
    halfAmesh.receiveShadow = true; halfBmesh.receiveShadow = true; coreMesh.receiveShadow = true;
    halfAmesh.castShadow = true; halfBmesh.castShadow = true;
    var coreSides = {}, coreTris = 0, wallsOut = {}, wallTris = 0;
    QUAD.forEach(function (k) {
      var gc = coreQ[k].build();
      if (gc) {
        coreTris += gc.userData.tris;
        var mc = new T.Mesh(gc, MAT.inside);
        mc.receiveShadow = true;
        coreSides[k] = mc;
      }
      var gw2 = wallQ[k].build();
      if (gw2) {
        wallTris += gw2.userData.tris;
        var mw = new T.Mesh(gw2, mat);
        mw.castShadow = true; mw.receiveShadow = true;
        mw.userData.building = spec.id;
        wallsOut[k] = mw;
      }
    });
    var sides = {};
    var glassTris = 0;
    ['px', 'nx', 'pz', 'nz'].forEach(function (k) {
      var g = glass[k].build();
      if (!g) { sides[k] = null; return; }
      glassTris += g.userData.tris;
      var m = new T.Mesh(g, MAT.glass);
      m.renderOrder = 2;
      sides[k] = m;
    });

    return {
      id: spec.id, skin: skinMesh, walls: wallsOut, cores: coreSides, detailGeo: detailGeo,
      halves: [halfAmesh, halfBmesh], core: coreMesh, sides: sides,
      cx: cx, cz: cz, w: w, d: d, top: topY + plantH + mastH * 0.6,
      tris: (skinGeo ? skinGeo.userData.tris : 0) + (detailGeo ? detailGeo.userData.tris : 0) +
            (halfAgeo ? halfAgeo.userData.tris : 0) + (halfBgeo ? halfBgeo.userData.tris : 0) +
            (coreGeo ? coreGeo.userData.tris : 0) + glassTris + wallTris + coreTris,
      floors: floors
    };
  }

  function defaultSteps(H) {
    if (H > 6.5) return [{ h: 0.55, k: 1 }, { h: 0.27, k: 0.86 }, { h: 0.18, k: 0.72 }];
    if (H > 3.2) return [{ h: 0.74, k: 1 }, { h: 0.26, k: 0.84 }];
    return [{ h: 1, k: 1 }];
  }

  function mix(a, b, t) {
    var A = parseInt(a.slice(1), 16), B = parseInt(b.slice(1), 16);
    var ar = (A >> 16) & 255, ag = (A >> 8) & 255, ab = A & 255;
    var br = (B >> 16) & 255, bg = (B >> 8) & 255, bb = B & 255;
    return '#' + ((1 << 24) +
      (Math.round(lerp(ar, br, t)) << 16) +
      (Math.round(lerp(ag, bg, t)) << 8) +
      Math.round(lerp(ab, bb, t))).toString(16).slice(1);
  }

  // ---------------------------------------------------------------- the kit
  // Every loose object in the town is one geometry with vertex colours, so the
  // performance agent can instance it and the whole town stays a handful of
  // draw calls.
  function flatPlane() {
    if (!U.planeFlat) { U.planeFlat = new T.PlaneGeometry(1, 1); U.planeFlat.rotateX(-Math.PI / 2); }
    return U.planeFlat;
  }

  function treeGeo(kind) {
    var p = new Part();
    var trunk = '#6d5338', leaf1 = '#6f8a4e', leaf2 = '#87a05c', leaf3 = '#5d7a45';
    if (kind === 'cypress') {
      p.cyl(0.035, 0.30, 0, 0, 0, trunk, 6);
      p.add(U.cone, 0, 0.62, 0, 0.34, 0.95, 0.34, leaf3);
    } else if (kind === 'palm') {
      p.cyl(0.032, 0.78, 0, 0, 0, '#8a7050', 6);
      for (var i = 0; i < 6; i++) {
        var a = i * Math.PI / 3;
        p.add(U.box, Math.cos(a) * 0.17, 0.80, Math.sin(a) * 0.17,
          0.40, 0.022, 0.09, leaf1, -a, 0, 0.30);
      }
      p.add(U.ico, 0, 0.79, 0, 0.14, 0.10, 0.14, leaf2);
    } else if (kind === 'shrub') {
      p.add(U.ico, 0, 0.12, 0, 0.30, 0.22, 0.30, leaf2);
      p.add(U.ico, 0.10, 0.09, 0.06, 0.20, 0.16, 0.20, leaf1);
      p.add(U.ico, -0.09, 0.08, -0.05, 0.18, 0.15, 0.18, leaf3);
    } else if (kind === 'blossom') {
      p.cyl(0.030, 0.34, 0, 0, 0, trunk, 6);
      p.add(U.ico, 0, 0.50, 0, 0.44, 0.34, 0.44, '#d9b7b2');
      p.add(U.ico, 0.10, 0.60, 0.06, 0.30, 0.24, 0.30, '#e6c9c2');
    } else {
      p.cyl(0.038, 0.42, 0, 0, 0, trunk, 6);
      p.add(U.ico, 0, 0.60, 0, 0.52, 0.40, 0.52, leaf1);
      p.add(U.ico, 0.13, 0.74, 0.05, 0.34, 0.28, 0.34, leaf2);
      p.add(U.ico, -0.12, 0.56, -0.08, 0.28, 0.22, 0.28, leaf3);
    }
    return p.build();
  }

  function carGeo(kind) {
    var p = new Part();
    var glass = '#2f3d47', tyre = '#26262a', rim = '#b9bcc0';
    // 1.62 x 0.64 units at 3.2 m a unit was a 5.2 m car in a 3.5 m lane, which is
    // why the cars looked like they were filling the road. 0.88 lands them at
    // 4.5 x 1.8 m, a real car with a clear margin either side of the lane.
    var K = 0.88;
    var L = (kind === 'suv' ? 1.72 : 1.62) * K, Wd = (kind === 'suv' ? 0.70 : 0.64) * K;
    var bodyH = (kind === 'suv' ? 0.30 : 0.24) * K, lift = (kind === 'suv' ? 0.14 : 0.10) * K;
    p.slab(L, 0.06, Wd * 0.96, 0, lift + 0.03, 0, '#d8d8dc');            // sill, catches light
    p.slab(L, bodyH, Wd, 0, lift + bodyH / 2 + 0.03, 0, '#ffffff');      // body (tinted per instance)
    p.slab(L * 0.52, bodyH * 0.86, Wd * 0.94, -0.03, lift + bodyH + bodyH * 0.42, 0, '#ffffff');
    p.slab(L * 0.44, bodyH * 0.62, Wd * 0.90, -0.03, lift + bodyH + bodyH * 0.40, 0, glass); // cabin glass
    p.slab(L * 0.34, 0.035, Wd * 0.86, -0.05, lift + bodyH * 1.72, 0, '#ffffff');             // roof
    var wx = L * 0.31, wz = Wd * 0.52;
    [[wx, wz], [wx, -wz], [-wx, wz], [-wx, -wz]].forEach(function (q) {
      p.add(U.cyl, q[0], lift + 0.03, q[1], 0.22 * K, 0.09 * K, 0.22 * K, tyre, 0, Math.PI / 2);
      p.add(U.cyl, q[0], lift + 0.03, q[1] + (q[1] > 0 ? 0.02 : -0.02), 0.13 * K, 0.10 * K, 0.13 * K, rim, 0, Math.PI / 2);
    });
    p.slab(0.05, 0.05, Wd * 0.70, L / 2 - 0.02, lift + bodyH * 0.72, 0, '#ffe9c4');  // headlights
    p.slab(0.04, 0.05, Wd * 0.68, -L / 2 + 0.01, lift + bodyH * 0.70, 0, '#c8544a'); // tail lights
    return p.build();
  }

  function lampGeo() {
    var p = new Part();
    p.cyl(0.022, 1.05, 0, 0, 0, '#4d5257', 6);
    p.slab(0.30, 0.035, 0.06, 0.14, 1.05, 0, '#4d5257');
    p.slab(0.10, 0.045, 0.10, 0.27, 1.02, 0, '#ffe7b8');
    return p.build();
  }
  function benchGeo() {
    var p = new Part();
    p.slab(0.52, 0.035, 0.17, 0, 0.15, 0, PAL.timber);
    p.slab(0.52, 0.13, 0.030, 0, 0.24, -0.075, PAL.timber);
    p.slab(0.05, 0.15, 0.15, -0.20, 0.075, 0, PAL.metal);
    p.slab(0.05, 0.15, 0.15, 0.20, 0.075, 0, PAL.metal);
    return p.build();
  }
  function planterGeo() {
    var p = new Part();
    p.slab(0.34, 0.15, 0.34, 0, 0.075, 0, PAL.concrete);
    p.slab(0.30, 0.03, 0.30, 0, 0.155, 0, PAL.grassDark);
    p.add(U.ico, 0, 0.22, 0, 0.26, 0.18, 0.26, '#7d9455');
    return p.build();
  }
  function bollardGeo() {
    var p = new Part();
    p.cyl(0.026, 0.16, 0, 0, 0, '#565a5e', 6);
    p.slab(0.07, 0.012, 0.07, 0, 0.165, 0, '#c9c2ae');
    return p.build();
  }

  // A house: walls, a pitched roof with eaves, a chimney, a door, windows and
  // a garden. Cheap - about 70 triangles - because there are a few dozen.
  // A person: a body and a head, nothing more. Their job is to give the eye a
  // known size, so everything else in the frame can be judged against it.
  function personGeo(coat) {
    var p = new Part();
    p.box(0.11, 0.20, 0.075, 0, 0, 0, coat || '#46505c');
    p.box(0.08, 0.08, 0.08, 0, 0.21, 0, '#c9a882');
    p.box(0.05, 0.09, 0.05, 0.035, 0.10, 0, '#46505c');
    p.box(0.05, 0.09, 0.05, -0.035, 0.10, 0, '#46505c');
    return p.build();
  }

  function houseGeo(w, h, d, wall, roof) {
    var p = new Part();
    p.box(w, h, d, 0, 0, 0, wall);
    p.add(U.prism, 0, h, 0, w * 1.10, h * 0.55, d * 1.12, roof);
    p.box(0.10, h * 0.55, 0.10, w * 0.26, h + h * 0.20, -d * 0.20, '#b9ab97');
    p.box(w * 0.16, h * 0.42, 0.03, -w * 0.14, 0, d / 2 + 0.01, '#6d5b45');
    p.box(w * 0.14, h * 0.20, 0.02, w * 0.22, h * 0.45, d / 2 + 0.01, '#4a5866');
    p.box(0.02, h * 0.20, d * 0.16, -w / 2 - 0.01, h * 0.45, 0, '#4a5866');
    p.box(0.02, h * 0.20, d * 0.16, w / 2 + 0.01, h * 0.45, 0, '#4a5866');
    p.slab(w * 1.04, 0.02, d * 1.04, 0, 0.01, 0, PAL.concrete);
    return p.build();
  }

  // A low or mid-rise block for the town around the cluster: punched windows,
  // a parapet, a plant room, sometimes a shopfront. Scenery, not a target.
  function midriseGeo(w, h, d, floors, wall, trim, shop) {
    var p = new Part();
    p.box(w, h, d, 0, 0, 0, wall);
    p.slab(w * 1.02, 0.05, d * 1.02, 0, h + 0.02, 0, trim);
    p.box(w * 0.34, h * 0.10, d * 0.30, w * 0.10, h, -d * 0.10, PAL.metal);
    var fh = h / floors;
    for (var f = 0; f < floors; f++) {
      var y = f * fh + fh * 0.34;
      var wh = fh * 0.40;
      if (shop && f === 0) {
        p.slab(w * 0.90, fh * 0.62, 0.02, 0, fh * 0.34, d / 2 + 0.012, '#3c4a54');
        p.slab(0.02, fh * 0.62, d * 0.90, w / 2 + 0.012, fh * 0.34, 0, '#3c4a54');
      } else {
        p.slab(w * 0.80, wh, 0.02, 0, y, d / 2 + 0.012, '#4c5a64');
        p.slab(w * 0.80, wh, 0.02, 0, y, -d / 2 - 0.012, '#4c5a64');
        p.slab(0.02, wh, d * 0.80, w / 2 + 0.012, y, 0, '#4c5a64');
        p.slab(0.02, wh, d * 0.80, -w / 2 - 0.012, y, 0, '#4c5a64');
      }
    }
    return p.build();
  }

  // The built area: roads, plots and the far bank - not the grass round them.
  // The desk fits the camera to this, so it has to be honest about the town
  // and silent about the field.
  function townBox(footprints) {
    var b = { minX: PLZ.x0, maxX: PLZ.x1, minZ: PLZ.z0, maxZ: PLZ.z1 };
    function note(x0, z0, x1, z1) {
      if (x0 < b.minX) b.minX = x0;
      if (z0 < b.minZ) b.minZ = z0;
      if (x1 > b.maxX) b.maxX = x1;
      if (z1 > b.maxZ) b.maxZ = z1;
    }
    footprints.forEach(function (f) { note(f.x, f.z, f.x + f.w, f.z + f.d); });
    STREETS.forEach(function (st) {
      note(Math.min(st.x0, st.x1) - st.w / 2, Math.min(st.z0, st.z1) - st.w / 2,
           Math.max(st.x0, st.x1) + st.w / 2, Math.max(st.z0, st.z1) + st.w / 2);
    });
    // the far bank: houses and gardens across the water, and the bridge to them
    note(riverX(-7) - RIV.halfW, -7.5, 34, 29.5);
    return b;
  }

  // ---------------------------------------------------------------- the town
  // The map, as the plan has it: the cluster on a paved plaza, a street grid
  // with real blocks round it, a river on the diagonal crossed by one bridge,
  // park and tree belts, houses at the far edge.
  var BLK = { x0: 0, z0: 0, x1: 13.95, z1: 18.75 };
  var PLZ = { x0: -1.9, z0: -1.9, x1: 15.85, z1: 20.65 };
  var BRIDGE_Z = 9.375;
  var RIV = { cx: 22.0, cz: 9.375, slope: 0.22, halfW: 2.3 };
  var ROADW = 2.2, KERB = 0.10, PAVE = 0.72, VERGE = 0.55;
  function riverX(z) { return RIV.cx + RIV.slope * (z - RIV.cz); }
  function inWater(x, z) { return Math.abs(x - riverX(z)) < RIV.halfW + 0.15; }
  function inPlaza(x, z) { return x > PLZ.x0 - 0.1 && x < PLZ.x1 + 0.1 && z > PLZ.z0 - 0.1 && z < PLZ.z1 + 0.1; }

  var STREETS = [
    { x0: -3.0, z0: -8.5, x1: -3.0, z1: 29.5, w: ROADW, marks: true, name: 'west' },
    { x0: -8.5, z0: -3.0, x1: 19.0, z1: -3.0, w: ROADW, marks: true, name: 'north' },
    { x0: -8.5, z0: 21.9, x1: 21.0, z1: 21.9, w: ROADW, marks: true, name: 'south' },
    { x0: -8.5, z0: 27.6, x1: 21.0, z1: 27.6, w: 2.0, marks: false, name: 'south2' },
    { x0: 5.5, z0: -8.5, x1: 5.5, z1: -3.0, w: 2.0, marks: false, name: 'northIn' },
    { x0: 5.5, z0: 21.9, x1: 5.5, z1: 29.5, w: 2.0, marks: false, name: 'southIn' }
  ];
  // the riverside road follows the water on both banks
  function bankRoad(side, off) {
    return {
      x0: riverX(-8) + side * off, z0: -8, x1: riverX(29) + side * off, z1: 29,
      w: ROADW, marks: false, name: 'bank' + side
    };
  }
  STREETS.push(bankRoad(-1, 4.4));
  STREETS.push(bankRoad(1, 4.6));
  // the far bank has its own grid, and the bridge is the crossing into it
  STREETS.push({ x0: 25.0, z0: 2.2, x1: 34.0, z1: 2.2, w: 2.0, marks: false, name: 'far1' });
  STREETS.push({ x0: 25.6, z0: 16.0, x1: 34.0, z1: 16.0, w: 2.0, marks: false, name: 'far2' });
  STREETS.push({ x0: 30.4, z0: -6.0, x1: 30.4, z1: 26.0, w: 2.0, marks: false, name: 'far3' });

  function streetParts(st, road, kerb, pave, mark, verge) {
    var dx = st.x1 - st.x0, dz = st.z1 - st.z0;
    var len = Math.sqrt(dx * dx + dz * dz);
    var ang = Math.atan2(dx, dz);          // rotation about Y for a Z-aligned strip
    var mx = (st.x0 + st.x1) / 2, mz = (st.z0 + st.z1) / 2;
    var nx = Math.cos(ang), nz = -Math.sin(ang);   // the strip's normal in the ground plane

    // asphalt
    var g = flatPlane();
    road.add(g, mx, 0.030, mz, st.w, 1, len, '#ffffff', ang);
    // kerbs, pavements and grass verges, both sides
    [-1, 1].forEach(function (s) {
      var off = st.w / 2 + KERB / 2;
      kerb.slab(KERB, 0.13, len, mx + nx * off * s, 0.065, mz + nz * off * s, PAL.kerb, ang);
      var po = st.w / 2 + KERB + PAVE / 2;
      pave.slab(PAVE, 0.10, len, mx + nx * po * s, 0.05, mz + nz * po * s, PAL.pave, ang);
      var vo = st.w / 2 + KERB + PAVE + VERGE / 2;
      verge.slab(VERGE, 0.07, len, mx + nx * vo * s, 0.035, mz + nz * vo * s, PAL.grass, ang);
    });
    if (st.marks) {
      // centre dashes and a solid edge line each side
      var n = Math.max(1, Math.floor(len / 1.4));
      for (var i = 0; i < n; i++) {
        var t = (i + 0.5) / n - 0.5;
        mark.slab(0.06, 0.012, 0.55, mx + dx * t, 0.038, mz + dz * t, PAL.marking, ang);
      }
      [-1, 1].forEach(function (s) {
        var eo = st.w / 2 - 0.12;
        mark.slab(0.05, 0.012, len * 0.98, mx + nx * eo * s, 0.038, mz + nz * eo * s, shade(PAL.marking, 0.94), ang);
      });
    }
  }

  // a zebra across a street at a given point along it
  function zebra(x, z, roadAng, roadW, mark, n) {
    n = n || 6;
    var dx = Math.sin(roadAng), dz = Math.cos(roadAng);
    for (var i = 0; i < n; i++) {
      var t = (i - (n - 1) / 2) * 0.40;
      mark.slab(roadW * 0.86, 0.013, 0.22, x + dx * t, 0.042, z + dz * t, PAL.marking, roadAng);
    }
  }

  function uvVPlane(w, h, ru, rv) {
    var g = new T.PlaneGeometry(w, h);
    var uv = g.attributes.uv;
    for (var i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
    uv.needsUpdate = true;
    return g;
  }

  function uvPlane(w, d, ru, rv) {
    var g = new T.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    var uv = g.attributes.uv;
    for (var i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ru, uv.getY(i) * rv);
    uv.needsUpdate = true;
    return g;
  }

  function instanced(geo, mat, list, cast, receive) {
    if (!list.length) return null;
    var im = new T.InstancedMesh(geo, mat, list.length);
    var m = new T.Matrix4(), q = new T.Quaternion(), p = new T.Vector3(), s = new T.Vector3(), e = new T.Euler();
    var col = new T.Color();
    list.forEach(function (it, i) {
      p.set(it.x, it.y || 0, it.z);
      var sc = it.s || 1;
      s.set(it.sx || sc, it.sy || sc, it.sz || sc);
      e.set(0, it.ry || 0, 0); q.setFromEuler(e);
      m.compose(p, q, s);
      im.setMatrixAt(i, m);
      if (it.c) im.setColorAt(i, col.set(it.c));
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.castShadow = !!cast; im.receiveShadow = !!receive;
    im.frustumCulled = true;
    im.userData.tris = (geo.userData.tris || geo.index.count / 3) * list.length;
    return im;
  }

  function buildWorld(gb) {
    var root = new T.Group();
    root.name = 'city-arch-world';
    var road = new Part(), kerb = new Part(), mark = new Part(), pave = new Part(), trim = new Part(), plazaPart = new Part();
    var meshes = [], i, s, t;

    // ---- the ground: one slab, so the town sits on something at every zoom.
    // Its size comes from the built area, not from a fixed field: the frame
    // should hold the town, and the ground should run off past the edge.
    var gx0 = gb.minX - 15, gx1 = gb.maxX + 15, gz0 = gb.minZ - 15, gz1 = gb.maxZ + 15;
    var gw = gx1 - gx0, gd = gz1 - gz0;
    var groundGeo = uvPlane(gw, gd, Math.max(8, Math.round(gw / 3.6)), Math.max(8, Math.round(gd / 3.6)));
    var ground = new T.Mesh(groundGeo, MAT.grass);
    ground.position.set((gx0 + gx1) / 2, -0.02, (gz0 + gz1) / 2);
    ground.receiveShadow = true;
    root.add(ground);

    // ---- the plaza the cluster stands on
    var plw = PLZ.x1 - PLZ.x0, pld = PLZ.z1 - PLZ.z0;
    plazaPart.add(uvPlane(plw, pld, plw / 1.2, pld / 1.2), (PLZ.x0 + PLZ.x1) / 2, 0.05, (PLZ.z0 + PLZ.z1) / 2, 1, 1, 1, '#ffffff');
    // a pale band round the plaza edge, and the two paths across it
    plazaPart.slab(plw, 0.012, 0.55, (PLZ.x0 + PLZ.x1) / 2, 0.062, (PLZ.z0 + PLZ.z1) / 2, PAL.pave);
    plazaPart.slab(0.55, 0.012, pld, (PLZ.x0 + PLZ.x1) / 2, 0.062, (PLZ.z0 + PLZ.z1) / 2, PAL.pave);

    // ---- the streets
    STREETS.forEach(function (st) { streetParts(st, road, kerb, pave, mark, trim); });
    // crossings where the grid meets the plaza corners
    [[-3.0, -3.0], [-3.0, 21.9], [5.5, -3.0], [5.5, 21.9], [5.5, 27.6], [-3.0, 27.6]].forEach(function (p) {
      zebra(p[0], p[1] + 2.0, 0, ROADW, mark);      // across the avenue that runs north-south
      zebra(p[0] + 2.0, p[1], Math.PI / 2, ROADW, mark);
    });

    // ---- the river, on the diagonal, with soft green banks
    var rivLen = 46, rivAng = Math.atan(RIV.slope);
    var water = new T.Mesh(uvPlane(RIV.halfW * 2, rivLen, 2, 22), MAT.water);
    water.position.set(riverX(RIV.cz), -0.015, RIV.cz);
    water.rotation.y = rivAng;
    root.add(water);
    [-1, 1].forEach(function (side) {
      trim.slab(1.5, 0.05, rivLen, riverX(RIV.cz) + side * (RIV.halfW + 0.75), 0.028, RIV.cz, PAL.grass, rivAng);
    });
    // a paved promenade on the town side of the water
    plazaPart.add(uvPlane(1.1, rivLen, 1, rivLen / 1.2), riverX(RIV.cz) - (RIV.halfW + 1.5), 0.045, RIV.cz, 1, 1, 1, '#ffffff', rivAng);

    // ---- the bridge: deck, railings, two piers, lamps
    var bx0 = PLZ.x1 - 0.4, bx1 = riverX(BRIDGE_Z) + RIV.halfW + 2.4;
    var blen = bx1 - bx0, bmx = (bx0 + bx1) / 2;
    trim.slab(blen, 0.16, 2.6, bmx, 0.20, BRIDGE_Z, PAL.concreteMid);
    trim.slab(blen, 0.05, 2.4, bmx, 0.30, BRIDGE_Z, PAL.asphalt);
    mark.slab(blen * 0.96, 0.012, 0.06, bmx, 0.33, BRIDGE_Z, PAL.marking);
    [-1, 1].forEach(function (side) {
      trim.slab(blen, 0.10, 0.07, bmx, 0.36, BRIDGE_Z + side * 1.26, PAL.metal);
      trim.slab(blen, 0.05, 0.05, bmx, 0.45, BRIDGE_Z + side * 1.26, PAL.metal);
      for (var k = 1; k < 6; k++) {
        trim.slab(0.06, 0.12, 0.06, bx0 + blen * k / 6, 0.36, BRIDGE_Z + side * 1.26, PAL.metal);
      }
    });
    [0.32, 0.66].forEach(function (f) {
      var px2 = bx0 + blen * f;
      trim.box(0.42, 1.0, 0.5, px2, -0.72, BRIDGE_Z, PAL.concreteMid);
    });
    [0.18, 0.82].forEach(function (f) {
      var lx = bx0 + blen * f;
      [-1, 1].forEach(function (side) {
        trim.cyl(0.022, 1.0, lx, 0.30, BRIDGE_Z + side * 1.2, PAL.metal, 6);
        trim.slab(0.10, 0.04, 0.10, lx, 1.28, BRIDGE_Z + side * 1.2, '#ffe7b8');
      });
    });

    function pushMesh(part, mat, cast, recv) {
      var g = part.build();
      if (!g) return null;
      var m = new T.Mesh(g, mat);
      m.castShadow = !!cast; m.receiveShadow = !!recv;
      root.add(m); meshes.push(m);
      return m;
    }
    pushMesh(road, MAT.asphalt, false, true);
    pushMesh(mark, MAT.marking, false, true);
    pushMesh(kerb, MAT.trim, false, true);
    pushMesh(pave, MAT.trim, false, true);
    pushMesh(trim, MAT.trim, true, true);
    pushMesh(plazaPart, MAT.paving, false, true);
    return { root: root, meshes: meshes };
  }

  // ---------------------------------------------------------------- placement
  function nearBuilding(x, z, pads, list) {
    for (var i = 0; i < list.length; i++) {
      var b = list[i], p = pads || 0.3;
      if (x > b.x - p && x < b.x + b.w + p && z > b.z - p && z < b.z + b.d + p) return true;
    }
    return false;
  }
  function onStreet(x, z, extra) {
    for (var i = 0; i < STREETS.length; i++) {
      var st = STREETS[i], dx = st.x1 - st.x0, dz = st.z1 - st.z0;
      var L2 = dx * dx + dz * dz;
      var t2 = clamp(((x - st.x0) * dx + (z - st.z0) * dz) / L2, 0, 1);
      var px2 = st.x0 + dx * t2, pz2 = st.z0 + dz * t2;
      var d2 = Math.hypot(x - px2, z - pz2);
      if (d2 < st.w / 2 + (extra == null ? 0 : extra)) return true;
    }
    return false;
  }

  function scatterTown(ctx, housesList) {
    var trees = [], cars = [], lamps = [], benches = [], planters = [], bollards = [];
    var r = rng(20261226);
    var footprints = ctx.footprints;

    function free(x, z, pad) {
      if (inWater(x, z)) return false;
      if (nearBuilding(x, z, pad == null ? 0.35 : pad, footprints)) return false;
      if (onStreet(x, z, 0.12)) return false;
      return true;
    }

    // trees in lines along every avenue, on both kerbs
    STREETS.forEach(function (st) {
      var dx = st.x1 - st.x0, dz = st.z1 - st.z0, len = Math.hypot(dx, dz);
      var ang = Math.atan2(dx, dz);
      var nx = Math.cos(ang), nz = -Math.sin(ang);
      var n = Math.floor(len / 2.7);
      for (var i = 1; i < n; i++) {
        var t2 = i / n;
        [-1, 1].forEach(function (side) {
          var off = st.w / 2 + KERB + PAVE + VERGE * 0.5 + 0.30;
          var x = st.x0 + dx * t2 + nx * off * side;
          var z = st.z0 + dz * t2 + nz * off * side;
          if (!free(x, z, 0.25)) return;
          if (inPlaza(x, z)) return;
          trees.push({ x: x, z: z, s: 0.85 + r() * 0.3, ry: r() * 6.28, kind: r() > 0.86 ? 'cypress' : 'broadleaf' });
        });
      }
    });

    // the plaza: a double row of trees down the gaps between the buildings
    [4.95, 9.90].forEach(function (gx) {
      for (var z = 0.6; z < BLK.z1; z += 1.55) {
        var x = gx;
        if (!free(x, z, 0.35)) continue;
        trees.push({ x: x, z: z, s: 0.95 + r() * 0.25, ry: r() * 6.28, kind: 'broadleaf' });
      }
    });
    [4.95, 9.90, 14.85].forEach(function (gz) {
      for (var x = 0.8; x < BLK.x1; x += 1.7) {
        if (!free(x, gz, 0.35)) continue;
        trees.push({ x: x, z: gz, s: 0.9 + r() * 0.25, ry: r() * 6.28, kind: r() > 0.75 ? 'blossom' : 'broadleaf' });
      }
    });

    // park blocks and the river belts
    function park(x0, z0, x1, z1, n, kinds) {
      for (var i = 0; i < n; i++) {
        var x = lerp(x0, x1, r()), z = lerp(z0, z1, r());
        if (!free(x, z, 0.3)) continue;
        trees.push({ x: x, z: z, s: 0.8 + r() * 0.55, ry: r() * 6.28,
          kind: kinds[Math.floor(r() * kinds.length)] });
      }
    }
    park(-10, -10, -4.6, 30, 90, ['broadleaf', 'cypress', 'blossom', 'shrub']);
    park(-1.5, 23.2, 15.0, 26.2, 34, ['broadleaf', 'blossom', 'shrub']);
    park(-1.5, -10, 15.0, -4.4, 26, ['broadleaf', 'cypress']);
    // along both banks
    for (var z2 = -10; z2 < 30; z2 += 1.15) {
      [-1, 1].forEach(function (side) {
        var x2 = riverX(z2) + side * (RIV.halfW + 1.9 + r() * 1.6);
        if (!free(x2, z2, 0.2)) return;
        trees.push({ x: x2, z: z2, s: 0.9 + r() * 0.6, ry: r() * 6.28,
          kind: side < 0 ? (r() > 0.5 ? 'broadleaf' : 'cypress') : (r() > 0.55 ? 'palm' : 'broadleaf') });
      });
    }

    // parked cars along the kerbs, and a few crossing the bridge
    STREETS.forEach(function (st) {
      var dx = st.x1 - st.x0, dz = st.z1 - st.z0, len = Math.hypot(dx, dz);
      var ang = Math.atan2(dx, dz);
      var nx = Math.cos(ang), nz = -Math.sin(ang);
      var n = Math.floor(len / 4.0);
      for (var i = 1; i < n; i++) {
        if (r() > 0.42) continue;
        var side = r() > 0.5 ? 1 : -1;
        var off = st.w / 2 - 0.46;
        var x = st.x0 + dx * (i / n) + nx * off * side;
        var z = st.z0 + dz * (i / n) + nz * off * side;
        if (inWater(x, z) || nearBuilding(x, z, 0.15, footprints)) continue;
        cars.push({ x: x, z: z, ry: ang + (r() > 0.5 ? 0 : Math.PI),
          c: CARCOL[Math.floor(r() * CARCOL.length)], kind: r() > 0.62 ? 'suv' : 'sedan' });
      }
    });
    [[0.30, 1], [0.55, -1], [0.72, 1]].forEach(function (q) {
      cars.push({ x: lerp(PLZ.x1, riverX(BRIDGE_Z) + RIV.halfW + 2, q[0]), z: BRIDGE_Z + q[1] * 0.55,
        y: 0.33, ry: Math.PI / 2, c: CARCOL[Math.floor(r() * CARCOL.length)], kind: 'sedan' });
    });

    // street furniture: lamps down the plaza edges and the avenues
    for (var lz = PLZ.z0 + 1.2; lz < PLZ.z1; lz += 3.4) {
      lamps.push({ x: PLZ.x0 + 0.55, z: lz, ry: -Math.PI / 2 });
      lamps.push({ x: PLZ.x1 - 0.55, z: lz, ry: Math.PI / 2 });
    }
    for (var lx2 = PLZ.x0 + 1.2; lx2 < PLZ.x1; lx2 += 3.4) {
      lamps.push({ x: lx2, z: PLZ.z0 + 0.55, ry: 0 });
      lamps.push({ x: lx2, z: PLZ.z1 - 0.55, ry: Math.PI });
    }
    // benches and planters on the plaza, bollards along its edge
    for (var bz = PLZ.z0 + 2.2; bz < PLZ.z1 - 1; bz += 4.6) {
      benches.push({ x: PLZ.x0 + 1.5, z: bz, ry: Math.PI / 2 });
      benches.push({ x: PLZ.x1 - 1.5, z: bz, ry: -Math.PI / 2 });
    }
    for (var px3 = PLZ.x0 + 2.4; px3 < PLZ.x1 - 1; px3 += 5.2) {
      planters.push({ x: px3, z: PLZ.z0 + 1.4, ry: 0 });
      planters.push({ x: px3, z: PLZ.z1 - 1.4, ry: 0 });
    }
    for (var ex = PLZ.x0 + 0.8; ex < PLZ.x1; ex += 1.1) {
      bollards.push({ x: ex, z: PLZ.z0 + 0.15, ry: 0 });
      bollards.push({ x: ex, z: PLZ.z1 - 0.15, ry: 0 });
    }
    return { trees: trees, cars: cars, lamps: lamps, benches: benches, planters: planters, bollards: bollards };
  }
  var CARCOL = ['#b87333', '#b9bcc0', '#2f5fa8', '#d8cbb0', '#23242a', '#8f9aa6', '#7a3b3b'];

  // ---------------------------------------------------------------- the town's own buildings
  // Houses on the far bank with gardens, and a ring of low blocks stepping the
  // cluster down to the streets. All merged: one draw call each.
  function buildTownBuildings(ctx, root) {
    var r = rng(7781);
    var houses = new Part(), blocks = new Part();
    var WALLS = ['#e9dcc4', '#dfd0b4', '#f1e7d3', '#d8c8ad', '#e4d6bd'];
    var ROOFS = ['#8d5a44', '#6d5f56', '#7d4f3e', '#5d5a52'];

    // far bank: two rows of houses facing the river, each on its own garden
    var made = 0;
    for (var row = 0; row < 3; row++) {
      for (var k = 0; k < 11; k++) {
        var z = -6 + k * 3.0 + row * 1.5;
        var x = riverX(z) + 4.6 + 2.2 + row * 2.9;
        if (x > 31.5 || z > 29) continue;
        var w = 0.9 + r() * 0.3, d = 0.8 + r() * 0.3, h = 0.42 + r() * 0.16;
        houses.add(houseGeo(w, h, d, WALLS[Math.floor(r() * WALLS.length)], ROOFS[Math.floor(r() * ROOFS.length)]),
          x, 0.02, z, 1, 1, 1, '#ffffff', (r() - 0.5) * 0.25);
        // garden: grass, a path, a hedge
        houses.slab(2.2, 0.04, 2.0, x, 0.005, z, PAL.grass);
        houses.slab(0.45, 0.045, 0.9, x, 0.012, z + 1.0, PAL.pave);
        houses.slab(2.0, 0.16, 0.10, x, 0.08, z - 0.95, PAL.grassDark);
        made++;
      }
    }
    // a second cluster behind, smaller, so the far bank reads as a place
    for (var k2 = 0; k2 < 8; k2++) {
      var z2 = 6 + k2 * 2.6, x2 = riverX(z2) + 12.2 + (k2 % 2) * 1.8;
      if (x2 > 33) continue;
      houses.add(houseGeo(0.85, 0.40, 0.78, WALLS[k2 % WALLS.length], ROOFS[k2 % ROOFS.length]),
        x2, 0.02, z2, 1, 1, 1, '#ffffff', r() * 0.4);
      houses.slab(1.9, 0.04, 1.9, x2, 0.005, z2, PAL.grass);
    }

    // low blocks: north of the plaza, south of it, and by the far end of the bridge
    var LOW = [
      { x: 0.6, z: -8.4, w: 3.2, d: 3.0, h: 0.95, f: 3, shop: false },
      { x: 10.4, z: -8.6, w: 3.6, d: 2.8, h: 1.15, f: 4, shop: false },
      { x: 0.8, z: 23.4, w: 3.0, d: 2.6, h: 0.72, f: 2, shop: true },
      { x: 6.6, z: 23.6, w: 3.4, d: 2.4, h: 0.86, f: 3, shop: true },
      { x: 12.0, z: 23.4, w: 2.8, d: 2.6, h: 0.66, f: 2, shop: true },
      { x: 26.4, z: 2.2, w: 2.6, d: 2.4, h: 0.62, f: 2, shop: false },
      { x: 27.6, z: 17.4, w: 2.4, d: 2.2, h: 0.58, f: 2, shop: false }
    ];
    LOW.forEach(function (b, i) {
      blocks.add(midriseGeo(b.w, b.h, b.d, b.f, i % 2 ? '#ded6c6' : '#e7e0d2', PAL.concrete, b.shop),
        b.x + b.w / 2, 0.02, b.z + b.d / 2, 1, 1, 1, '#ffffff', 0);
    });

    var hm = new T.Mesh(houses.build(), MAT.trim); hm.receiveShadow = true; hm.castShadow = true;
    var bm = new T.Mesh(blocks.build(), MAT.trim); bm.receiveShadow = true; bm.castShadow = true;
    root.add(hm); root.add(bm);
    return { houses: made, meshes: [hm, bm] };
  }

  // ---------------------------------------------------------------- entry
  export function initArch(opts) {
    var T2 = (opts && opts.THREE) || (typeof globalThis !== 'undefined' && globalThis.THREE);
    if (opts && opts.heightScale != null) HS = opts.heightScale;
    if (!T2) throw new Error('city-arch: THREE is required');
    T = T2; scene = opts.scene; camera = opts.camera; renderer = opts.renderer;
    xforms();
    prims();
    makeMaterials();

    var specs = opts.buildings || (typeof globalThis !== 'undefined' && globalThis.CITY_BUILDINGS) || [];
    var accent = opts.accent || (typeof globalThis !== 'undefined' && globalThis.CITY_ACCENT) || {};
    var group = new T.Group();
    group.name = 'city-arch';
    // footprints first: the scatter has to keep off the towers
    var footprints = specs.map(function (b) {
      return { id: b.id, x: b.plot[0] * PLOT_X + (b.ox || 0.3), z: b.plot[1] * PLOT_X + (b.oy || 0.3), w: b.w, d: b.d };
    });

    // ---- the build, in stages -------------------------------------------
    // The town is not one synchronous lump: a low-end phone cannot afford it,
    // and the load module needs to show something while the rest arrives. So
    // the whole build is a list of small jobs grouped into named stages.
    //   arch.stages   [{name, count, done, complete, step(n)}]
    //   arch.step(n)  advance n jobs across the stages in order (default 1)
    //   arch.ready()  true when every stage is complete
    // Called without opts.staged, everything runs now and ready() is true
    // from the first frame, so an existing caller keeps working unchanged.
    var stages = [];
    function stage(name, items) {
      var s = { name: name, count: items.length, done: 0, complete: items.length === 0,
        step: function (n) {
          n = Math.max(1, n || 1);
          var end = Math.min(items.length, this.done + n);
          for (var i = this.done; i < end; i++) items[i]();
          this.done = end;
          this.complete = this.done >= items.length;
          return this.complete;
        } };
      stages.push(s); return s;
    }
    var builtBox = townBox(footprints);
    var st = { world: null, town: null, scatter: null, builds: [], pickables: [],
               materials: [], detailPart: new Part(), inst: [], detailMesh: null };

    stage('ground', [function () {
      st.world = buildWorld(builtBox);
      group.add(st.world.root);
    }]);

    stage('blocks', [function () {
      st.town = buildTownBuildings(null, group);
    }]);

    stage('layout', [function () {
      st.scatter = scatterTown({ footprints: footprints, accent: accent }, null);
    }]);

    stage('towers', specs.map(function (b) {
      return function () {
        var f = footprints.filter(function (q) { return q.id === b.id; })[0];
        var spec = {
          id: b.id, x: f.x, z: f.z, w: b.w, d: b.d, hpx: b.h, body: b.body,
          tiers: b.tiers, roof: b.roof, spire: !!b.spire, crown: !!b.crown
        };
        var t = buildTower(spec, { accent: accent, materials: st.materials });
        group.add(t.skin, t.halves[0], t.halves[1], t.core);
        ['px', 'nx', 'pz', 'nz'].forEach(function (k) {
          if (t.sides[k]) group.add(t.sides[k]);
          ['1,1', '1,-1', '-1,1', '-1,-1'].forEach(function (q) {
            if (t.walls[q]) group.add(t.walls[q]);
            if (t.cores[q]) group.add(t.cores[q]);
          });
        });
        st.detailPart.add(t.detailGeo, 0, 0, 0, 1, 1, 1, '#ffffff');
        st.builds.push(t);
        // the pick target: a plain box with the building's identity on it, at
        // every level of detail, invisible to the renderer but not to the ray
        // the box covers the podium too, which is wider than the shaft, so a
        // tap on the lobby glass opens the building like a tap on the tower
        var pick = new T.Mesh(new T.BoxGeometry(b.w * 1.12, Math.max(t.top, 0.6), b.d * 1.12),
          new T.MeshBasicMaterial({ visible: false }));
        pick.position.set(f.x + b.w / 2, Math.max(t.top, 0.6) / 2, f.z + b.d / 2);
        pick.userData.building = b.id;
        pick.userData.pickable = true;
        pick.geometry.computeBoundingBox();
        pick.geometry.computeBoundingSphere();
        // bake the world matrix now: a raycast must land whether or not a
        // frame has been drawn yet, so nothing may depend on render order
        pick.updateMatrix();
        pick.updateMatrixWorld(true);
        group.add(pick);
        st.pickables.push(pick);
      };
    }));

    // trees, cars and street furniture: one instanced mesh per kind, each its
    // own job, so a slow phone can drop the scatter in over a few frames
    var scatterItems = [];
    ['broadleaf', 'cypress', 'palm', 'blossom', 'shrub'].forEach(function (k) {
      scatterItems.push(function () {
        var list = st.scatter.trees.filter(function (t) { return t.kind === k; });
        var im = instanced(treeGeo(k), MAT.trimFlat, list, true, false);
        if (im) { group.add(im); st.inst.push(im); }
      });
    });
    ['sedan', 'suv'].forEach(function (k) {
      scatterItems.push(function () {
        var list = st.scatter.cars.filter(function (c) { return c.kind === k; });
        var im = instanced(carGeo(k), MAT.car, list, true, false);
        if (im) { group.add(im); st.inst.push(im); }
      });
    });
    [[lampGeo, 'lamps', true], [benchGeo, 'benches', true],
     [planterGeo, 'planters', true], [bollardGeo, 'bollards', false]].forEach(function (f) {
      scatterItems.push(function () {
        var im = instanced(f[0](), MAT.trim, st.scatter[f[1]], f[2], false);
        if (im) { group.add(im); st.inst.push(im); }
      });
    });
    scatterItems.push(function () {
      var ppl = [];
      var rp = rng(991);
      footprints.forEach(function (f, i) {
        // one person at each entrance, and one or two on the way to it
        ppl.push({ x: f.x + f.w * (0.35 + 0.3 * rp()), z: f.z + f.d + 0.42, y: 0.07, ry: rp() * 6.28, s: 1 });
        if (i % 2 === 0) ppl.push({ x: f.x + f.w * 0.5, z: f.z + f.d + 1.15, y: 0.07, ry: rp() * 6.28, s: 1 });
      });
      for (var k = 0; k < 6; k++) {
        ppl.push({ x: PLZ.x0 + 1.2 + rp() * (PLZ.x1 - PLZ.x0 - 2.4), z: PLZ.z0 + 1.2 + rp() * (PLZ.z1 - PLZ.z0 - 2.4), y: 0.07, ry: rp() * 6.28, s: 1 });
      }
      var im = instanced(personGeo(), MAT.trim, ppl, true, false);
      if (im) { group.add(im); st.inst.push(im); }
    });
    stage('scatter', scatterItems);

    // every roof, ledge and mast across the ten, in one draw call
    stage('merge', [function () {
      st.detailMesh = new T.Mesh(st.detailPart.build(), MAT.trim);
      st.detailMesh.castShadow = true; st.detailMesh.receiveShadow = true;
      group.add(st.detailMesh);
    }]);

    if (scene) scene.add(group);

    var builds = st.builds, pickables = st.pickables, materials = st.materials;
    // Picking, owned here rather than in the city: one raycaster, one array,
    // and the same answer whether or not the scene has been drawn yet.
    var _ray = new T.Raycaster(), _ndc = new T.Vector2(), _hitPoint = new T.Vector3();
    function pickNdc(nx, ny, cam) {
      var c = cam || camera;
      if (!c) return null;
      _ray.setFromCamera(_ndc.set(nx, ny), c);
      var h = _ray.intersectObjects(pickables, false);
      if (!h.length) return null;
      return { id: h[0].object.userData.building, distance: h[0].distance,
               point: h[0].point.clone(), object: h[0].object };
    }
    function pickClient(clientX, clientY, cam, canvas) {
      var el = canvas || (renderer && renderer.domElement);
      if (!el) return null;
      var r = el.getBoundingClientRect();
      return pickNdc(((clientX - r.left) / r.width) * 2 - 1,
                     -((clientY - r.top) / r.height) * 2 + 1, cam);
    }
    // a self-test the desk can call on the live page: aim at every building
    // from the live camera and report what the ray actually hit
    function pickTest(cam) {
      var c = cam || camera, out = [];
      if (!c) return out;
      builds.forEach(function (t) {
        _hitPoint.set(t.cx, Math.min(t.top * 0.6, 3), t.cz).project(c);
        var hit = pickNdc(_hitPoint.x, _hitPoint.y, c);
        out.push({ aimed: t.id, hit: hit ? hit.id : null, distance: hit ? +hit.distance.toFixed(2) : null });
      });
      return out;
    }

    function ready() {
      for (var i = 0; i < stages.length; i++) if (!stages[i].complete) return false;
      return true;
    }
    function stepJobs(n) {
      n = Math.max(1, n || 1);
      for (var i = 0; i < stages.length && n > 0; i++) {
        var s = stages[i];
        if (s.complete) continue;
        var take = Math.min(n, s.count - s.done);
        s.step(take);
        n -= take;
      }
      return ready();
    }
    if (!(opts && opts.staged)) stepJobs(1e9);

    // ---- level of detail: interiors and glass only where they can be seen
    var NEAR = opts.nearDistance || 9, MID = opts.midDistance || 26;
    var quality = opts.quality || 'auto';
    function cut(t, cam) {
      var dx = cam.position.x - t.cx, dz = cam.position.z - t.cz;
      var vis = { px: dx < 0, nx: dx > 0, pz: dz < 0, nz: dz > 0 };
      ['px', 'nx', 'pz', 'nz'].forEach(function (k) {
        if (t.sides[k]) t.sides[k].visible = vis[k];
      });
      // one shell, the one whose two walls are on the far side of the cut
      var qk = (dx > 0 ? 1 : -1) + ',' + (dz > 0 ? 1 : -1);
      ['1,1', '1,-1', '-1,1', '-1,-1'].forEach(function (k) {
        if (t.walls[k]) t.walls[k].visible = (k === qk);
        if (t.cores[k]) t.cores[k].visible = (k === qk);
      });
      // the diagonal half nearest the camera comes away
      var nearA = (dx * dz) > 0;
      t.halves[0].visible = !nearA;
      t.halves[1].visible = nearA;
    }
    function setTier(t, tier) {
      if (t.tier === tier) return;
      t.tier = tier;
      var near = tier >= 2;
      t.skin.visible = !near;
      t.halves[0].visible = near; t.halves[1].visible = near;
      t.core.visible = near;
      ['px', 'nx', 'pz', 'nz'].forEach(function (k) {
        if (t.sides[k]) t.sides[k].visible = near;
      });
      ['1,1', '1,-1', '-1,1', '-1,-1'].forEach(function (q) {
        if (t.walls[q]) t.walls[q].visible = false;
        if (t.cores[q]) t.cores[q].visible = false;
      });
    }
    builds.forEach(function (t) { setTier(t, 0); });

    // The perf module tiers by on-screen pixel size, which is the right call:
    // a building can be close and small, or far and filling the frame. When it
    // takes the decision it calls setNear(ids) and this module stops guessing
    // from distance and just draws what it is told.
    var externalTiers = false;
    function setNear(ids) {
      externalTiers = true;
      var want = {};
      (ids || []).forEach(function (id) { want[id] = true; });
      builds.forEach(function (t) {
        setTier(t, want[t.id] ? 2 : 0);
        if (t.tier >= 2 && camera) cut(t, camera);
      });
    }
    function update(dt, cam) {
      var c = cam || camera;
      if (!c) return;
      var p = c.position;
      for (var i = 0; i < builds.length; i++) {
        var t = builds[i];
        if (!externalTiers) {
          var dx = p.x - t.cx, dz = p.z - t.cz;
          var d2 = dx * dx + dz * dz;
          var tier = d2 < NEAR * NEAR ? 2 : d2 < MID * MID ? 1 : 0;
          if (quality === 'low') tier = 0;
          if (quality === 'high') tier = 2;
          setTier(t, tier);
        }
        if (t.tier >= 2) cut(t, c);
      }
    }
    update(0, camera);

    var tri = 0, calls = 0;
    group.traverse(function (o) {
      if (!o.isMesh && !o.isInstancedMesh) return;
      if (!o.visible) return;
      var g = o.geometry;
      var n = g.userData.tris || (g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0));
      if (o.isInstancedMesh) n *= o.count;
      tri += n;
      if (o.material && o.material.visible !== false) calls++;
    });

    var bounds = { minX: -11, maxX: 33, minZ: -11, maxZ: 31, top: 0 };
    builds.forEach(function (t) { bounds.top = Math.max(bounds.top, t.top); });

    // where the crew may stand: the plaza, the pavements, the bridge deck
    var walk = {
      rects: [
        { x0: PLZ.x0, z0: PLZ.z0, x1: PLZ.x1, z1: PLZ.z1, y: 0.07 },
        { x0: PLZ.x1, z0: BRIDGE_Z - 1.1, x1: riverX(BRIDGE_Z) + RIV.halfW + 2.2, z1: BRIDGE_Z + 1.1, y: 0.33 }
      ],
      heightAt: function (x, z) {
        if (x > PLZ.x1 - 0.5 && Math.abs(z - BRIDGE_Z) < 1.15) return 0.33;
        return 0.07;
      }
    };

    var handle = {
      version: '1.1',
      group: group,
      stages: stages,
      step: stepJobs,
      ready: ready,
      progress: function () {
        var all = 0, did = 0;
        stages.forEach(function (s2) { all += s2.count; did += s2.done; });
        return all ? did / all : 1;
      },
      world: null,
      pickables: pickables,
      pick: pickNdc,
      pickClient: pickClient,
      pickTest: pickTest,
      townBounds: function () {
        return { minX: builtBox.minX, maxX: builtBox.maxX, minZ: builtBox.minZ,
                 maxZ: builtBox.maxZ, top: bounds.top,
                 width: builtBox.maxX - builtBox.minX, depth: builtBox.maxZ - builtBox.minZ };
      },
      buildings: builds.map(function (t) {
        return { id: t.id, cx: t.cx, cz: t.cz, w: t.w, d: t.d, top: t.top, floors: t.floors };
      }),
      bounds: bounds,
      walk: walk,
      update: update,
      setQuality: function (q) { quality = q; update(0, camera); },
      setNear: setNear,
      setNight: function (t) {
        materials.forEach(function (m) { m.emissiveIntensity = 0.25 + 1.9 * clamp(t, 0, 1); });
      },
      stats: function () {
        var tris = 0, draws = 0, near = 0;
        group.traverse(function (o) {
          if ((!o.isMesh && !o.isInstancedMesh) || !o.visible) return;
          if (o.material && o.material.visible === false) return;
          var g = o.geometry;
          var n = g.userData.tris || (g.index ? g.index.count / 3 : 0);
          if (o.isInstancedMesh) n *= o.count;
          tris += n; draws++;
        });
        builds.forEach(function (b) { if (b.tier >= 2) near++; });
        return { triangles: Math.round(tris), drawCalls: draws, nearBuildings: near,
          trees: st.scatter ? st.scatter.trees.length : 0,
          cars: st.scatter ? st.scatter.cars.length : 0,
          houses: st.town ? st.town.houses : 0,
          staged: stages.filter(function (s2) { return !s2.complete; }).length,
          buildings: builds.length };
      },
      dispose: function () {
        if (scene) scene.remove(group);
        group.traverse(function (o) {
          if (o.geometry) o.geometry.dispose();
          if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
            if (m.map) m.map.dispose();
            if (m.emissiveMap) m.emissiveMap.dispose();
            m.dispose();
          });
        });
      }
    };
    Object.defineProperty(handle, 'world', {
      get: function () { return st.world ? st.world.root : null; },
      enumerable: true
    });
    return handle;
  }
