/* Operations City - performance layer.
   One entry point: installCityPerf({ THREE, scene, camera, renderer }).

   What it does, in the order it happens each frame:
     - holds the pixel ratio at or below a cap, whatever anyone else sets
     - swaps distance tiers of geometry (full cutaway near, shell further,
       impostor at the horizon) and enforces a triangle budget on them
     - pins camera.far to the fog's own cutoff, so nothing past the haze is
       ever drawn and the depth buffer spends its bits on the city
     - records what the frame actually cost: calls, triangles, frame times

   What it gives the other modules:
     - mergeStatic()  : many static meshes with the same material -> one draw
                        call, with per-vertex colour baked in, and invisible
                        proxies so a tap still opens the right building
     - instance()     : repeated geometry -> one InstancedMesh
     - mergeGeometries(): the BufferGeometryUtils call, implemented here
                        because the vendor three build has no examples/jsm
     - lod.register() : distance tiers, built lazily, swapped with hysteresis
     - bakeGroundShadows(): one soft shadow plane instead of a shadow map
     - measure()      : frame rate, p95, worst frame, calls, triangles

   No globals. No DOM at import. Nothing is touched until installCityPerf runs.
   Nothing here fails hard: if three or the renderer is missing you get the
   same shape back and every method is a no-op, so the city never breaks. */

var VERSION = '1.0.0';

var DEFAULTS = {
  maxPixelRatio: 1.5,       // Math.min(devicePixelRatio, 1.5)
  farPlane: true,           // pin camera.far to the fog cutoff
  shadows: null,            // null = leave the renderer's shadow setting alone
  // whole-frame caps. The architecture module's own worst case is 25 calls and
  // 45k triangles, the kit 8 calls and 20k, so this leaves room for the city
  // desk's people, ground and props without ever reaching today's 84 calls.
  budget: { calls: 60, triangles: 90000 },
  hysteresis: 0.12,         // 12% of the tier's distance, so a tier cannot flicker
  autoDegrade: true         // over budget -> push the farthest tiers down
};

/* ---------------------------------------------------------------- helpers */

function now() {
  return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}

function median(a) {
  if (!a.length) return 0;
  var b = a.slice().sort(function (x, y) { return x - y; });
  var m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}

function percentile(a, p) {
  if (!a.length) return 0;
  var b = a.slice().sort(function (x, y) { return x - y; });
  var i = Math.min(b.length - 1, Math.max(0, Math.round((b.length - 1) * p)));
  return b[i];
}

function round(n, d) {
  var f = Math.pow(10, d === undefined ? 2 : d);
  return Math.round(n * f) / f;
}

function noopApi(reason) {
  var nothing = function () {};
  var api = {
    version: VERSION, installed: false, reason: reason,
    measure: function () { return Promise.resolve({ error: reason }); },
    stats: function () { return { installed: false, reason: reason }; },
    report: function () { return 'city-perf not installed: ' + reason; },
    audit: function () { return { installed: false }; },
    mergeGeometries: nothing, mergeStatic: function () { return null; },
    instance: function () { return null; },
    setPixelRatio: nothing, setShadows: nothing,
    bakeGroundShadows: function () { return null; },
    dispose: nothing
  };
  api.lod = { register: function () { return { setTier: nothing, dispose: nothing }; },
              update: nothing, stats: function () { return { count: 0, tiers: [] }; } };
  api.budget = { get: function () { return null; }, set: nothing, usage: function () { return null; },
                 canAfford: function () { return false; } };
  return api;
}

/* ------------------------------------------------------- geometry merging */

/* The BufferGeometryUtils call, for a vendor build that does not ship it.
   Every geometry that goes in must share the attribute set; the ones that do
   not are dropped from the merged result rather than guessed at. Indices are
   re-based, so indexed geometry stays indexed instead of being blown up to
   non-indexed, which on a 2017 phone is memory the GPU does not have. */
function makeMergeGeometries(THREE) {
  return function mergeGeometries(list) {
    if (!list || !list.length) return null;
    if (list.length === 1) return list[0].clone ? list[0].clone() : list[0];

    var names = Object.keys(list[0].attributes).filter(function (n) {
      return list.every(function (g) { return !!g.attributes[n]; });
    });
    if (!names.length) return null;

    var indexed = list.every(function (g) { return !!g.index; });
    var totals = { vertices: 0, indices: 0 };
    list.forEach(function (g) {
      totals.vertices += g.attributes.position.count;
      if (indexed) totals.indices += g.index.count;
    });

    var out = new THREE.BufferGeometry();
    names.forEach(function (name) {
      var src = list[0].attributes[name];
      var itemSize = src.itemSize;
      var ArrayType = totals.vertices > 65535 ? Float32Array : src.array.constructor;
      // keep float for anything that could be normalised ints: the arrays are
      // concatenated by hand and a wrong type here is a silent colour shift
      if (!(ArrayType === Float32Array || ArrayType === Uint16Array || ArrayType === Uint8Array ||
            ArrayType === Uint32Array)) ArrayType = Float32Array;
      if (itemSize === 3 || itemSize === 4 || itemSize === 2 || itemSize === 1) {
        if (name === 'color') ArrayType = Float32Array;
      }
      var arr = new ArrayType(totals.vertices * itemSize);
      var at = 0;
      list.forEach(function (g) {
        var a = g.attributes[name].array;
        arr.set(a.subarray ? a.subarray(0, g.attributes[name].count * itemSize) : a, at);
        at += g.attributes[name].count * itemSize;
      });
      out.setAttribute(name, new THREE.BufferAttribute(arr, itemSize, src.normalized));
    });

    if (indexed) {
      var IdxType = totals.vertices > 65535 ? Uint32Array : Uint16Array;
      var idx = new IdxType(totals.indices);
      var off = 0, vbase = 0;
      list.forEach(function (g) {
        var a = g.index.array;
        for (var i = 0; i < g.index.count; i++) idx[off++] = a[i] + vbase;
        vbase += g.attributes.position.count;
      });
      out.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    out.computeBoundingSphere();
    out.computeBoundingBox();
    return out;
  };
}

/* ------------------------------------------------------------ the install */

export function installCityPerf(cfg) {
  cfg = cfg || {};
  var THREE = cfg.THREE || (typeof globalThis !== 'undefined' ? globalThis.THREE : null);
  var scene = cfg.scene, camera = cfg.camera, renderer = cfg.renderer;
  if (!THREE || !scene || !renderer) {
    return noopApi(!THREE ? 'no THREE' : (!scene ? 'no scene' : 'no renderer'));
  }

  var opt = {};
  Object.keys(DEFAULTS).forEach(function (k) { opt[k] = DEFAULTS[k]; });
  Object.keys(cfg.options || {}).forEach(function (k) { opt[k] = cfg.options[k]; });
  if (cfg.maxPixelRatio != null) opt.maxPixelRatio = cfg.maxPixelRatio;

  var mergeGeometries = makeMergeGeometries(THREE);
  var api = { version: VERSION, installed: true };
  var disposed = false;

  /* ---- pixel ratio ---------------------------------------------------- */
  // Whoever calls setPixelRatio last wins, and the city's own resize() runs on
  // every rotation and asks for 2 on a desktop pointer. So the clamp is both a
  // wrapped setter and a per-frame invariant: the wrap stops the obvious case,
  // the frame check catches setSize/other modules and anything added later.
  var ratioCap = opt.maxPixelRatio;
  var baseSetPixelRatio = renderer.setPixelRatio ? renderer.setPixelRatio.bind(renderer) : null;
  if (baseSetPixelRatio) {
    renderer.setPixelRatio = function (r) {
      var capped = Math.min(r, ratioCap);
      baseSetPixelRatio(capped);
      return renderer;
    };
  }
  function enforcePixelRatio() {
    if (!baseSetPixelRatio) return;
    var cur = renderer.getPixelRatio();
    if (cur > ratioCap + 1e-3) {
      baseSetPixelRatio(ratioCap);
      var size = renderer.getSize(new THREE.Vector2());
      renderer.setSize(size.x, size.y, false);
      api.stats_.ratioFixes++;
    }
  }

  /* ---- shadows -------------------------------------------------------- */
  function setShadows(on) {
    if (!renderer.shadowMap) return;
    if (renderer.shadowMap.enabled === !!on) return;
    renderer.shadowMap.enabled = !!on;
    scene.traverse(function (o) {
      if (!o.material) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) { m.needsUpdate = true; });
    });
  }
  if (opt.shadows !== null) setShadows(opt.shadows);

  /* ---- far plane ------------------------------------------------------ */
  // The fog already hides everything past its cutoff: geometry out there draws
  // pixels the colour of the background. Pinning far to just past that cutoff
  // drops it from the draw and gives the depth buffer back to the city, which
  // matters most on the phone where the buffer is 16 bits.
  var farState = { far: camera ? camera.far : 0, checks: 0 };
  function fogCutoff() {
    var f = scene.fog;
    if (!f) return Infinity;
    if (f.isFogExp2) {
      // 1 - exp(-(d*z)^2) = 0.99  ->  z = 2.15 / d
      var d = f.density || 0;
      return d > 0 ? 2.15 / d : Infinity;
    }
    if (f.isFog) return f.far;
    return Infinity;
  }
  function tightenFar() {
    if (!opt.farPlane || !camera) return;
    var cut = fogCutoff();
    if (!isFinite(cut) || cut <= 0) return;
    var want = Math.max(cut * 1.02, (camera.near || 0.1) * 4);
    var cur = camera.far;
    if (cur < want * 0.98) {
      // the fog moved further out than the plane: grow, or the horizon pops
      camera.far = want;
      camera.updateProjectionMatrix();
    } else if (cur > want * 1.06) {
      camera.far = want;
      camera.updateProjectionMatrix();
    }
  }

  /* ---- LOD ------------------------------------------------------------ */
  var lods = [];
  var lodSeq = 0;
  function registerLod(spec) {
    if (!spec || !spec.tiers || !spec.tiers.length) return { setTier: function () {}, dispose: function () {} };
    var parent = spec.parent || scene;
    var group = new THREE.Group();
    group.name = 'lod:' + (spec.id || ('lod' + (++lodSeq)));
    parent.add(group);
    var pixelMode = spec.tiers[0] && spec.tiers[0].minPixels != null;
    var tiers = spec.tiers.map(function (t, i) {
      return {
        maxDistance: t.maxDistance == null ? Infinity : t.maxDistance,
        minPixels: t.minPixels == null ? 0 : t.minPixels,
        build: t.build || null,
        object: t.object || null,
        built: !!t.object,
        triangles: t.triangles == null ? -1 : t.triangles,
        calls: t.calls == null ? -1 : t.calls
      };
    });
    // nearest first. Distance mode walks ascending; pixel mode walks descending,
    // because the biggest-on-screen tier is the one with the highest floor.
    if (pixelMode) tiers.sort(function (a, b) { return b.minPixels - a.minPixels; });
    else tiers.sort(function (a, b) { return a.maxDistance - b.maxDistance; });
    var anchor = spec.anchor || spec.object || null;
    var h = {
      id: group.name, tiers: tiers, group: group, current: -1, distance: 0,
      pixelMode: pixelMode, radius: spec.radius || null, ceiling: 0,
      hysteresis: spec.hysteresis == null ? opt.hysteresis : spec.hysteresis,
      anchor: anchor,
      anchorPoint: spec.position ? new THREE.Vector3(spec.position.x, spec.position.y, spec.position.z) : null,
      onSwitch: spec.onSwitch || null,
      switched: 0
    };
    function countTris(root) {
      var n = 0;
      root.traverse(function (o) {
        var g = o.geometry;
        if (!g || !g.attributes || !g.attributes.position) return;
        var per = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
        n += per * (o.isInstancedMesh ? o.count : 1);
      });
      return Math.round(n);
    }
    function materialise(i) {
      var t = tiers[i];
      if (t.built) return t.object;
      if (!t.build) return null;
      var o = t.build();
      if (!o) return null;
      t.object = o;
      t.built = true;
      // a tier reports its own cost when it knows it; otherwise it is measured
      // once here, so the budget never runs on a guess
      if (t.triangles < 0) t.triangles = countTris(o);
      group.add(o);
      return o;
    }
    function show(i) {
      if (i === h.current) return;
      if (h.current >= 0 && tiers[h.current].object) tiers[h.current].object.visible = false;
      var o = materialise(i);
      if (o) o.visible = true;
      h.current = i;
      h.switched++;
      if (h.onSwitch) h.onSwitch(i, o);
    }
    h.setTier = function (i) { if (i >= 0 && i < tiers.length) show(i); };
    h.dispose = function () {
      tiers.forEach(function (t) {
        if (t.object && t.object.parent) t.object.parent.remove(t.object);
      });
      if (group.parent) group.parent.remove(group);
      var k = lods.indexOf(h);
      if (k >= 0) lods.splice(k, 1);
    };
    lods.push(h);
    return h;
  }

  var _v = new THREE.Vector3();
  function anchorPoint(h) {
    if (h.anchorPoint) return h.anchorPoint;
    if (h.anchor) {
      if (h.anchor.getWorldPosition) return h.anchor.getWorldPosition(_v);
      if (h.anchor.x !== undefined) return _v.set(h.anchor.x, h.anchor.y || 0, h.anchor.z || 0);
    }
    return h.group.getWorldPosition(_v);
  }

  /* How big the object is on screen, as a diameter in CSS pixels. This is the
     metric the architecture module grades its detail by, and the right one for
     a camera that zooms: a fixed world distance means a phone at arm's length
     gets the cutaway it cannot afford, and a desktop at the overview gets a
     shell it did not need. */
  var _size = new THREE.Vector2();
  function screenDiameter(h, d, cam) {
    var r = h.radius;
    if (!r) {
      // no radius handed over: measure the nearest tier once and keep it
      if (!h.measuredRadius) {
        var probe = h.tiers[h.tiers.length - 1].object || (h.tiers[h.tiers.length - 1].build && materialise(h.tiers.length - 1));
        if (probe) {
          var box = new THREE.Box3().setFromObject(probe);
          if (!box.isEmpty()) {
            var sph = box.getBoundingSphere(new THREE.Sphere());
            h.measuredRadius = sph.radius || 1;
            h.anchorPoint = h.anchorPoint || sph.center.clone();
          }
        }
        h.measuredRadius = h.measuredRadius || 2;
      }
      r = h.measuredRadius;
    }
    renderer.getSize(_size);
    var vh = _size.y || 600;
    var f = vh / (2 * Math.tan((cam.fov || 50) * Math.PI / 360));
    return (2 * r / Math.max(0.001, d)) * f;
  }

  function pickTier(h, d, cam) {
    var t = h.tiers, cur = h.current;
    if (h.pixelMode) {
      var px = screenDiameter(h, d, cam);
      for (var i = 0; i < t.length; i++) {
        // hysteresis in pixel mode is the same idea: a tier already on gets a
        // little slack before it is taken away, so a parked camera cannot
        // rebuild geometry every frame
        var lim = t[i].minPixels * (i === cur ? 1 - h.hysteresis : 1);
        if (px >= lim) return i;
      }
      return t.length - 1;
    }
    for (var j = 0; j < t.length; j++) {
      var limD = t[j].maxDistance * (j === cur ? 1 + h.hysteresis : 1);
      if (d <= limD) return j;
    }
    return t.length - 1;
  }

  function updateLod(cam) {
    if (!lods.length || !cam) return;
    var cp = cam.position;
    for (var i = 0; i < lods.length; i++) {
      var h = lods[i];
      if (!h.group.visible) continue;
      var p = anchorPoint(h);
      var dx = p.x - cp.x, dy = p.y - cp.y, dz = p.z - cp.z;
      var d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      h.distance = d;
      // the budget's ceiling outranks the distance: without this the budget
      // pushes a tier down and the next frame's distance check pulls it straight
      // back, which is a switch every frame and no saving at all
      var want = Math.max(pickTier(h, d, cam), h.ceiling || 0);
      if (want !== h.current) h.setTier(want);
    }
  }

  /* ---- budget --------------------------------------------------------- */
  var budget = { calls: opt.budget.calls, triangles: opt.budget.triangles };
  var lastInfo = { calls: 0, triangles: 0 };
  var degraded = 0;

  function lodTriangles() {
    var n = 0;
    for (var i = 0; i < lods.length; i++) {
      var h = lods[i];
      if (!h.group.visible || h.current < 0) continue;
      var t = h.tiers[h.current];
      n += t.triangles || 0;
    }
    return n;
  }

  // Over budget: the farthest tiers give way first, because they are the ones
  // covering the most screen with the least detail. The push is recorded as a
  // ceiling on that group, so the next frame's distance check cannot undo it.
  function degradeOnce() {
    var best = null;
    for (var i = 0; i < lods.length; i++) {
      var h = lods[i];
      if (!h.group.visible || h.current < 0) continue;
      if (h.current >= h.tiers.length - 1) continue;
      if (!best || h.distance > best.distance) best = h;
    }
    if (!best) return false;
    best.ceiling = best.current + 1;
    best.setTier(best.ceiling);
    degraded++;
    return true;
  }

  // One step back up every 90 frames while there is room, so a temporary spike
  // does not leave the city permanently coarse.
  var relaxAt = 0;
  function relaxOnce() {
    var best = null;
    for (var i = 0; i < lods.length; i++) {
      var h = lods[i];
      if ((h.ceiling || 0) <= 0) continue;
      if (!best || h.ceiling < best.ceiling) best = h;
    }
    if (!best) return false;
    best.ceiling = Math.max(0, best.ceiling - 1);
    return true;
  }

  function enforceBudget() {
    if (!opt.autoDegrade) return;
    var over = lastInfo.calls > budget.calls || lastInfo.triangles > budget.triangles;
    if (over) {
      for (var k = 0; k < 2; k++) { if (!degradeOnce()) break; }
      relaxAt = frame.n + 90;
      return;
    }
    if (frame.n > relaxAt && (lastInfo.calls < budget.calls * 0.85 && lastInfo.triangles < budget.triangles * 0.85)) {
      if (relaxOnce()) relaxAt = frame.n + 90;
    }
  }

  /* ---- frame hook ----------------------------------------------------- */
  // The city's loop calls renderer.render(scene, camera) once a frame. Hooking
  // that call is the whole integration: no edits to the loop, no second
  // requestAnimationFrame competing with the page's own.
  var frame = { n: 0, last: 0, dts: [], window: [], measuring: [], cpu: 0 };
  var prevRender = renderer.render.bind(renderer);

  api.stats_ = { ratioFixes: 0, farFixes: 0, merged: 0, mergedSources: 0, instances: 0 };

  renderer.render = function (s, c) {
    if (disposed) return prevRender(s, c);
    var t0 = now();
    enforcePixelRatio();
    if (c && c.isCamera) updateLod(c);
    if (opt.farPlane) { tightenFar(); farState.checks++; }
    var r = prevRender(s, c);
    var t1 = now();
    var info = renderer.info && renderer.info.render ? renderer.info.render : null;
    if (info) { lastInfo.calls = info.calls; lastInfo.triangles = info.triangles; }
    frame.n++;
    frame.cpu = t1 - t0;
    if (frame.last) {
      var dt = t0 - frame.last;
      // a gap over 2 s is the tab being backgrounded, not a frame this page
      // drew; counting it would poison the worst-frame number
      if (dt > 0 && dt < 2000) {
        frame.dts.push(dt);
        if (frame.dts.length > 240) frame.dts.shift();
      }
    }
    frame.last = t0;
    if (frame.n > 6) enforceBudget();
    if (frame.measuring.length) {
      for (var i = 0; i < frame.measuring.length; i++) {
        var m = frame.measuring[i];
        m.samples.push({ dt: frame.last && frame.dts.length ? frame.dts[frame.dts.length - 1] : 0,
                         calls: lastInfo.calls, triangles: lastInfo.triangles, cpu: frame.cpu });
        if (m.samples.length >= m.need) {
          frame.measuring.splice(i--, 1);
          m.resolve(summarise(m.samples));
        }
      }
    }
    return r;
  };

  function summarise(samples) {
    var dts = samples.map(function (s) { return s.dt; }).filter(function (d) { return d > 0; });
    var calls = samples.map(function (s) { return s.calls; });
    var tris = samples.map(function (s) { return s.triangles; });
    var cpu = samples.map(function (s) { return s.cpu; });
    var total = dts.reduce(function (a, b) { return a + b; }, 0);
    var med = median(dts);
    return {
      frames: samples.length,
      fps: med ? round(1000 / med, 1) : 0,
      meanFps: total ? round(samples.length * 1000 / total, 1) : 0,
      medianMs: round(med, 1),
      p95Ms: round(percentile(dts, 0.95), 1),
      worstMs: round(dts.length ? Math.max.apply(null, dts) : 0, 1),
      calls: Math.round(median(calls)),
      maxCalls: Math.max.apply(null, calls),
      triangles: Math.round(median(tris)),
      maxTriangles: Math.max.apply(null, tris),
      cpuMs: round(median(cpu), 2),
      pixelRatio: round(renderer.getPixelRatio(), 2),
      width: renderer.domElement ? renderer.domElement.width : 0,
      height: renderer.domElement ? renderer.domElement.height : 0,
      lodTiers: lodTierCounts(),
      degraded: degraded,
      budget: { calls: budget.calls, triangles: budget.triangles }
    };
  }

  function lodTierCounts() {
    var out = {};
    for (var i = 0; i < lods.length; i++) {
      var h = lods[i];
      if (h.current < 0) continue;
      out[h.current] = (out[h.current] || 0) + 1;
    }
    return out;
  }

  /* ---- public: measure ------------------------------------------------ */
  api.measure = function (o) {
    o = o || {};
    var need = o.frames || 120;
    return new Promise(function (resolve) {
      var entry = { need: need, samples: [], resolve: resolve };
      frame.measuring.push(entry);
      // a frame loop that stopped (background tab, a thrown error upstream)
      // must not leave the caller waiting forever
      setTimeout(function () {
        var k = frame.measuring.indexOf(entry);
        if (k >= 0) {
          frame.measuring.splice(k, 1);
          var r = summarise(entry.samples);
          r.incomplete = true;
          r.wanted = need;
          resolve(r);
        }
      }, o.timeout || 20000);
    });
  };

  api.stats = function () {
    var dts = frame.dts.slice(-90);
    var med = median(dts);
    return {
      installed: true, version: VERSION, frames: frame.n,
      fps: med ? round(1000 / med, 1) : 0,
      calls: lastInfo.calls, triangles: lastInfo.triangles,
      cpuMs: round(frame.cpu, 2),
      pixelRatio: round(renderer.getPixelRatio(), 2),
      devicePixelRatio: (typeof globalThis !== 'undefined' && globalThis.devicePixelRatio) || 1,
      ratioCap: ratioCap, ratioFixes: api.stats_.ratioFixes,
      cameraFar: camera ? round(camera.far, 1) : null,
      fogCutoff: round(fogCutoff(), 1),
      shadows: !!(renderer.shadowMap && renderer.shadowMap.enabled),
      lod: { count: lods.length, tiers: lodTierCounts(), lodTriangles: lodTriangles() },
      budget: { calls: budget.calls, triangles: budget.triangles, over: lastInfo.calls > budget.calls || lastInfo.triangles > budget.triangles },
      degraded: degraded,
      merged: api.stats_.merged, mergedSources: api.stats_.mergedSources,
      instances: api.stats_.instances
    };
  };

  api.report = function () {
    var s = api.stats();
    return 'city-perf ' + s.version + '\n' +
      'frames            ' + s.frames + '\n' +
      'frames per second ' + s.fps + '\n' +
      'draw calls        ' + s.calls + '  (budget ' + s.budget.calls + ')\n' +
      'triangles         ' + s.triangles + '  (budget ' + s.budget.triangles + ')\n' +
      'cpu per frame     ' + s.cpuMs + ' ms\n' +
      'pixel ratio       ' + s.pixelRatio + '  (cap ' + s.ratioCap + ')\n' +
      'camera far        ' + s.cameraFar + '  (fog cutoff ' + s.fogCutoff + ')\n' +
      'shadows           ' + (s.shadows ? 'on' : 'off') + '\n' +
      'lod groups        ' + s.lod.count + '  ' + JSON.stringify(s.lod.tiers) + '\n';
  };

  /* ---- public: audit -------------------------------------------------- */
  // What the scene is made of right now: how many materials the renderer has to
  // switch between, and how much of the draw-call count is single meshes that
  // could be merged. The architecture agent can run this before asking for a
  // budget instead of after.
  api.audit = function (root, o) {
    o = o || {};
    var mats = {}, meshes = 0, instanced = 0, single = 0, tris = 0, sprites = 0;
    var transparentInView = 0, transparentNames = [], frustum = null;
    if (o.frustum && camera) {
      camera.updateMatrixWorld();
      frustum = new THREE.Frustum().setFromProjectionMatrix(
        new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }
    (root || scene).traverse(function (obj) {
      var o = obj;
      if (o.isSprite) { sprites++; return; }
      if (o.isInstancedMesh) {
        instanced++;
        var g = o.geometry;
        var count = g && g.index ? g.index.count / 3 : (g && g.attributes.position ? g.attributes.position.count / 3 : 0);
        tris += count * o.count;
        return;
      }
      if (o.isMesh) {
        meshes++;
        single++;
        var mmm = Array.isArray(o.material) ? o.material[0] : o.material;
        // the number that decides whether the phone holds: transparent draw
        // items actually inside the frustum at the current camera
        if (mmm && mmm.transparent && mmm.visible !== false && o.visible !== false) {
          var inView = true;
          if (frustum) {
            if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
            inView = frustum.intersectsObject(o);
          }
          if (inView) { transparentInView++; if (transparentNames.length < 40) transparentNames.push(o.name || o.type); }
        }
        var g2 = o.geometry;
        tris += g2 && g2.index ? g2.index.count / 3 : (g2 && g2.attributes.position ? g2.attributes.position.count / 3 : 0);
        var m = o.material;
        (Array.isArray(m) ? m : [m]).forEach(function (mm) {
          if (mm) mats[mm.uuid] = (mm.map ? 'textured' : 'plain');
        });
      }
    });
    return { meshes: meshes, singleMeshes: single, instancedMeshes: instanced, sprites: sprites,
             materials: Object.keys(mats).length,
             texturedMaterials: Object.keys(mats).filter(function (k) { return mats[k] === 'textured'; }).length,
             transparentInView: transparentInView, transparentNames: transparentNames,
             triangles: Math.round(tris), drawCallsNow: lastInfo.calls,
             budget: { calls: budget.calls, triangles: budget.triangles } };
  };

  /* ---- public: merge -------------------------------------------------- */
  // Bake a material's flat colour into a vertex-colour attribute. One material
  // for the whole merge means one draw call, and the palette survives: this is
  // what keeps ten plinths in ten shades from costing ten calls.
  function bakeColorInto(geo, color) {
    var count = geo.attributes.position.count;
    var arr = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      arr[i * 3] = color.r; arr[i * 3 + 1] = color.g; arr[i * 3 + 2] = color.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }

  function materialSignature(m, bakeColor) {
    if (!m) return 'none';
    return [
      m.map ? m.map.uuid : 'nomap',
      m.side || 0,
      m.transparent ? 1 : 0,
      m.alphaTest || 0,
      m.vertexColors ? 1 : 0,
      m.type || 'mat',
      bakeColor ? 'baked' : (m.color ? m.color.getHexString() : 'x')
    ].join('|');
  }

  function collectMeshes(root, out) {
    root.traverse(function (o) {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isSprite) return;
      if (!o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
      if (!o.visible) return;
      out.push(o);
    });
    return out;
  }

  /* mergeStatic(objects, opts)
       objects      : array of meshes, or one Object3D to walk
       keepPicking  : leave an invisible proxy per source so a tap still finds
                      the same object (userData is copied onto the proxy)
       bakeColor    : fold each material's colour into vertex colours so meshes
                      with different flat colours share one material
       parent       : where the merged mesh goes (default: the scene)
     Returns { meshes, proxies, sources, triangles } or null if nothing merged. */
  api.mergeStatic = function (objects, o) {
    o = o || {};
    var list = [];
    if (objects && objects.isObject3D) collectMeshes(objects, list);
    else (objects || []).forEach(function (x) { if (x && x.isMesh && x.visible) list.push(x); });
    if (list.length < 2) return null;

    var groups = {};
    var order = [];
    list.forEach(function (m) {
      var mat = Array.isArray(m.material) ? m.material[0] : m.material;
      var sig = materialSignature(mat, o.bakeColor !== false);
      if (!groups[sig]) { groups[sig] = { material: mat, items: [] }; order.push(sig); }
      groups[sig].items.push(m);
    });

    var parent = o.parent || scene;
    var meshes = [], proxies = [], sources = 0, triangles = 0;

    order.forEach(function (sig) {
      var g = groups[sig];
      if (g.items.length < 2) return;
      var geoms = [];
      g.items.forEach(function (m) {
        m.updateWorldMatrix(true, false);
        var geo = m.geometry.clone();
        if (m.matrixWorld) geo.applyMatrix4(m.matrixWorld);
        if (!geo.attributes.normal) geo.computeVertexNormals();
        if (o.bakeColor !== false) {
          var mat = Array.isArray(m.material) ? m.material[0] : m.material;
          var col = (mat && mat.color) ? mat.color : new THREE.Color(0xffffff);
          bakeColorInto(geo, col);
        }
        geoms.push(geo);
      });
      var merged = mergeGeometries(geoms);
      if (!merged) return;
      var srcMat = g.material;
      var mat = new THREE.MeshLambertMaterial({
        map: srcMat.map || null,
        vertexColors: o.bakeColor !== false,
        transparent: !!srcMat.transparent,
        alphaTest: srcMat.alphaTest || 0,
        side: srcMat.side,
        color: 0xffffff
      });
      var mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = o.castShadow !== false;
      mesh.receiveShadow = o.receiveShadow !== false;
      mesh.name = 'merged:' + sig.slice(0, 24);
      mesh.frustumCulled = true;
      mesh.userData.mergedFrom = g.items.length;
      parent.add(mesh);
      meshes.push(mesh);
      var tri = merged.index ? merged.index.count / 3 : merged.attributes.position.count / 3;
      triangles += tri;

      g.items.forEach(function (m) {
        if (o.keepPicking !== false && (m.userData && m.userData.building)) {
          // a proxy the renderer skips and the raycaster still hits: the tap
          // target survives the merge, which is the one thing that must not break
          var proxy = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ visible: false }));
          proxy.matrixAutoUpdate = false;
          proxy.matrix.copy(m.matrixWorld);
          proxy.matrixWorld.copy(m.matrixWorld);
          proxy.userData = m.userData;
          proxy.visible = true;
          parent.add(proxy);
          proxies.push(proxy);
        }
        m.visible = false;
        sources++;
      });
    });

    if (!meshes.length) return null;
    api.stats_.merged += meshes.length;
    api.stats_.mergedSources += sources;
    return { meshes: meshes, proxies: proxies, sources: sources, triangles: Math.round(triangles) };
  };

  /* ---- public: instance ----------------------------------------------- */
  /* instance(geometry, material, matrices, opts) -> InstancedMesh
       matrices : array of Matrix4
       colors   : optional array of THREE.Color or hex, per instance
       parent   : default scene */
  api.instance = function (geometry, material, matrices, o) {
    o = o || {};
    if (!geometry || !matrices || !matrices.length) return null;
    var im = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach(function (m, i) { im.setMatrixAt(i, m); });
    if (o.colors && o.colors.length) {
      var c = new THREE.Color();
      for (var i = 0; i < o.colors.length && i < matrices.length; i++) {
        im.setColorAt(i, typeof o.colors[i] === 'number' ? c.setHex(o.colors[i]) : o.colors[i]);
      }
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = o.castShadow !== false;
    im.receiveShadow = o.receiveShadow !== false;
    im.frustumCulled = true;
    im.computeBoundingSphere && im.computeBoundingSphere();
    (o.parent || scene).add(im);
    api.stats_.instances++;
    return im;
  };

  /* ---- public: baked ground shadows ----------------------------------- */
  /* One plane, one texture, one draw call, painted once: the shadow map is the
     most expensive thing a 2017 phone can be asked to do and it is thrown away
     every frame. Each caster's footprint is projected along the light onto the
     ground and stamped into a canvas. Returns the mesh without adding it. */
  api.bakeGroundShadows = function (o) {
    o = o || {};
    if (typeof document === 'undefined') return null;
    var res = o.resolution || 1024;
    var dir = (o.lightDir || new THREE.Vector3(-0.45, -1, -0.28)).clone().normalize();
    var casters = [];
    (o.root || scene).traverse(function (m) {
      if (!m.isMesh || m.isInstancedMesh) return;
      if (!m.castShadow && !m.userData.building) return;
      var box = new THREE.Box3().setFromObject(m);
      if (box.isEmpty()) return;
      casters.push(box);
    });
    if (!casters.length) return null;

    var world = new THREE.Box3();
    casters.forEach(function (b) { world.union(b); });
    var pad = o.pad == null ? 1.2 : o.pad;
    world.min.x -= pad; world.max.x += pad; world.min.z -= pad; world.max.z += pad;
    var spanX = Math.max(1, world.max.x - world.min.x);
    var spanZ = Math.max(1, world.max.z - world.min.z);

    var cv = document.createElement('canvas');
    cv.width = cv.height = res;
    var g = cv.getContext('2d');
    g.clearRect(0, 0, res, res);
    var sx = res / spanX, sz = res / spanZ;
    var ground = o.groundY == null ? 0.035 : o.groundY;

    casters.forEach(function (box) {
      var pts = [];
      var xs = [box.min.x, box.max.x], ys = [box.min.y, box.max.y], zs = [box.min.z, box.max.z];
      for (var i = 0; i < 2; i++) for (var j = 0; j < 2; j++) for (var k = 0; k < 2; k++) {
        var px = xs[i], py = ys[j], pz = zs[k];
        // slide along the light until the ground plane is reached
        var t = (py - ground) / -dir.y;
        pts.push([px + dir.x * t, pz + dir.z * t]);
      }
      var hull = convexHull(pts);
      if (hull.length < 3) return;
      g.beginPath();
      hull.forEach(function (p, n) {
        var X = (p[0] - world.min.x) * sx, Y = (p[1] - world.min.z) * sz;
        if (n === 0) g.moveTo(X, Y); else g.lineTo(X, Y);
      });
      g.closePath();
      g.fillStyle = 'rgba(58,42,24,' + (o.opacity == null ? 0.18 : o.opacity) + ')';
      g.fill();
    });
    // soften: the sun is not a point and a hard polygon edge reads as a decal
    var blur = document.createElement('canvas');
    blur.width = blur.height = res;
    var bg = blur.getContext('2d');
    bg.filter = 'blur(' + Math.round(o.blur || 3) + 'px)';
    bg.drawImage(cv, 0, 0);

    var tex = new THREE.CanvasTexture(blur);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    var plane = new THREE.Mesh(
      new THREE.PlaneGeometry(spanX, spanZ),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 1 })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(world.min.x + spanX / 2, ground, world.min.z + spanZ / 2);
    plane.renderOrder = 1;
    plane.name = 'baked-ground-shadow';
    return plane;
  };

  function convexHull(points) {
    var p = points.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    if (p.length < 3) return p;
    var cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
    var lower = [], i;
    for (i = 0; i < p.length; i++) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p[i]) <= 0) lower.pop();
      lower.push(p[i]);
    }
    var upper = [];
    for (i = p.length - 1; i >= 0; i--) {
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p[i]) <= 0) upper.pop();
      upper.push(p[i]);
    }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  }

  /* ---- public: knobs -------------------------------------------------- */
  api.setPixelRatio = function (r) { ratioCap = r; enforcePixelRatio(); };
  api.setShadows = setShadows;
  api.mergeGeometries = mergeGeometries;
  api.lod = { register: registerLod, update: updateLod, stats: function () {
    return { count: lods.length, tiers: lodTierCounts(), triangles: lodTriangles(), degraded: degraded,
             list: lods.map(function (h) { return { id: h.id, tier: h.current, distance: round(h.distance, 1),
               px: round(screenDiameter(h, h.distance || 1, camera || { fov: 36 }), 0),
               tris: h.current >= 0 ? h.tiers[h.current].triangles : 0, switched: h.switched }; }) };
  } };
  api.budget = {
    get: function () { return { calls: budget.calls, triangles: budget.triangles }; },
    set: function (b) { if (b) { if (b.calls) budget.calls = b.calls; if (b.triangles) budget.triangles = b.triangles; } },
    usage: function () { return { calls: lastInfo.calls, triangles: lastInfo.triangles,
                                   over: lastInfo.calls > budget.calls || lastInfo.triangles > budget.triangles }; },
    canAfford: function (tris, calls) {
      return lastInfo.triangles + (tris || 0) <= budget.triangles && lastInfo.calls + (calls || 0) <= budget.calls;
    }
  };
  api.setFarPlane = function (on) { opt.farPlane = !!on; };
  api.dispose = function () {
    disposed = true;
    renderer.render = prevRender;
    if (baseSetPixelRatio) renderer.setPixelRatio = baseSetPixelRatio;
    lods.slice().forEach(function (h) { h.dispose(); });
  };

  return api;
}

/* The flags that have to be set when the renderer is made, not after: the
   city desk spreads these into its own `new THREE.WebGLRenderer(...)`.
   antialias off is the big one - MSAA on a tile GPU costs a full extra pass -
   and mediump shader precision is enough for flat-shaded boxes. */
installCityPerf.rendererOptions = function (opts) {
  var o = { antialias: false, powerPreference: 'high-performance', precision: 'mediump',
            alpha: false, stencil: false, depth: true };
  Object.keys(opts || {}).forEach(function (k) { o[k] = opts[k]; });
  return o;
};

export default installCityPerf;
