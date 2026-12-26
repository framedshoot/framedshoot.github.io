/* Operations City - city-light.js
   Every light in the scene, the tone mapping, the fog, the glow that stands in
   for bloom, the car lights and the baked ground. One entry point.

   WIRING (three lines in city3d.js):

     import { createCityLight } from './city-light.js';
     var light = createCityLight({ scene: scene, camera: camera, renderer: renderer });
     // in loop(), in place of renderer.render(scene, camera):
     light.frame(now); light.render();

   Then delete the HemisphereLight and DirectionalLight at the top of city3d.js:
   createCityLight takes out every light it finds in the scene it is handed and
   puts its own in their place. The two fog lines in applyCamera can stay -
   scene.fog is a FogExp2 now, which has no near or far to set - but the fog
   colour is the light's business from here on.

   handle: setMode('day' | 'late' | 'blue'), getMode(), frame(now), render(),
   setBloom(bool), registerEmissive(material), setCars(instancedMeshes),
   refreshCars(), stats(), dispose(), palette.

   Nothing here reads the page, listens for events or touches a team file. It
   uses window.THREE, window.CITY_BUILDINGS and matchMedia for the coarse
   pointer; pass opts.THREE, opts.buildings, opts.coarse and opts.wide to keep
   it from looking at the window at all.

   Why the shapes are what they are: the reference is an architect's
   presentation model - soft daylight from the upper left, cream ground, calm
   and readable. Daylight is the default. Late afternoon and blue hour are the
   two ends of that same restrained look, not a postcard sunset. Interiors and
   crew have to stay legible at every hour, so ambient never drops low enough
   to crush a face or a floor.

   No PointLights, no SpotLights: every lamp is an additive sprite on the same
   two draw calls, and every car light is an instance with a colour. */

const DEG = Math.PI / 180;

/* One preset per hour. Colours are the whole design; intensities are tuned
   against the cream palette so nothing clips and nothing goes muddy. */
const PRESETS = {
  day: {
    sky: 0xf1e9d9, fog: 0xf1e9d9, fogDensity: 0.0062,
    sunColor: 0xfff4e4, sunIntensity: 2.55, sunAz: 2.52, sunEl: 54, sunRadius: 46,
    hemiSky: 0xdfe9f6, hemiGround: 0xc3b393, hemiIntensity: 0.80,
    fillColor: 0xffffff, fillIntensity: 0.20,
    exposure: 0.92,
    lamp: 0.0, lampSize: 0.30, halo: 0.0, haloSize: 1.05,
    beacon: 0.18, pool: 0.0, windows: 0.0, ground: 1.0
  },
  late: {
    sky: 0xf3e6cd, fog: 0xf3e6cd, fogDensity: 0.0068,
    sunColor: 0xffd9a6, sunIntensity: 2.20, sunAz: 2.38, sunEl: 22, sunRadius: 52,
    hemiSky: 0xe6dccb, hemiGround: 0xb9a482, hemiIntensity: 0.78,
    fillColor: 0xffe9d0, fillIntensity: 0.16,
    exposure: 1.00,
    lamp: 0.22, lampSize: 0.30, halo: 0.18, haloSize: 1.05,
    beacon: 0.40, pool: 0.14, windows: 0.45, ground: 1.0
  },
  blue: {
    sky: 0x252d47, fog: 0x2c3550, fogDensity: 0.0090,
    sunColor: 0xa8bce6, sunIntensity: 0.55, sunAz: 2.90, sunEl: 14, sunRadius: 52,
    hemiSky: 0x54688f, hemiGround: 0x3f4454, hemiIntensity: 2.15,
    fillColor: 0x9aaed6, fillIntensity: 1.65,
    exposure: 1.20,
    lamp: 1.0, lampSize: 0.24, halo: 0.42, haloSize: 0.85,
    beacon: 1.0, pool: 0.90, windows: 1.0, ground: 0.55
  }
};

export function createCityLight(opts) {
  opts = opts || {};
  const THREE = opts.THREE || (typeof window !== 'undefined' ? window.THREE : null);
  const scene = opts.scene;
  const camera = opts.camera;
  const renderer = opts.renderer;
  if (!THREE) throw new Error('city-light: three.js is not on the page');
  if (!scene || !renderer) throw new Error('city-light: needs { scene, renderer }');

  const G = Object.assign({ cols: 3, rows: 4, plot: 3.9, road: 1.05, margin: 1.15 }, opts.grid || {});
  const W = G.cols * G.plot + (G.cols - 1) * G.road;
  const H = G.rows * G.plot + (G.rows - 1) * G.road;
  const RX0 = (opts.river && opts.river.x0) || W + 3.2;
  const RX1 = (opts.river && opts.river.x1) || W + 9.9;
  const BUILDINGS = opts.buildings || (typeof window !== 'undefined' && window.CITY_BUILDINGS) || [];
  const COARSE = opts.coarse !== undefined ? !!opts.coarse
    : !!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const WIDE = opts.wide !== undefined ? !!opts.wide
    : (typeof window !== 'undefined' ? (window.innerWidth || 1280) >= 900 : true);

  const center = new THREE.Vector3(W / 2, 0, H / 2);
  const rnd = mulberry(opts.seed || 20261226);

  // ---------------------------------------------------------------- state to put back
  const was = {
    toneMapping: renderer.toneMapping,
    exposure: renderer.toneMappingExposure,
    clear: renderer.getClearColor(new THREE.Color()),
    clearAlpha: renderer.getClearAlpha(),
    fog: scene.fog,
    shadows: renderer.shadowMap.enabled,
    shadowType: renderer.shadowMap.type,
    lights: []
  };
  scene.traverse(function (o) { if (o.isLight) was.lights.push(o); });
  was.lights.forEach(function (l) { if (l.parent) l.parent.remove(l); });

  // ---------------------------------------------------------------- the rig
  const hemi = new THREE.HemisphereLight(0xffffff, 0xcccccc, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  const fill = new THREE.DirectionalLight(0xffffff, 0);
  sun.castShadow = !COARSE;
  sun.shadow.mapSize.set(COARSE ? 1024 : 2048, COARSE ? 1024 : 2048);
  const sc = sun.shadow.camera;
  sc.left = -W * 0.95; sc.right = W * 0.95; sc.top = H * 0.95; sc.bottom = -H * 0.95;
  sc.near = 1; sc.far = 130; sc.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 4;
  sun.target.position.copy(center);
  scene.add(hemi, sun, sun.target, fill);
  fill.position.set(center.x + 26, 16, center.z - 30);
  fill.target.position.copy(center);
  scene.add(fill.target);

  const fog = new THREE.FogExp2(0xf1e9d9, 0.0135);
  scene.fog = fog;

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.enabled = was.shadows;
  renderer.setClearColor(new THREE.Color(0xf1e9d9), 1);

  // ---------------------------------------------------------------- textures
  // One radial gradient, drawn once, is the whole glow system: a hot core with a
  // soft skirt. Additive blending turns it into light on whatever is behind it.
  function radialTexture(stops) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    stops.forEach(function (s) { grd.addColorStop(s[0], s[1]); });
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    return t;
  }
  const TEX_LAMP = radialTexture([[0, 'rgba(255,255,255,1)'], [0.22, 'rgba(255,244,220,0.92)'],
    [0.5, 'rgba(255,226,180,0.34)'], [1, 'rgba(255,220,170,0)']]);
  const TEX_HALO = radialTexture([[0, 'rgba(255,240,214,0.55)'], [0.35, 'rgba(255,226,186,0.20)'],
    [1, 'rgba(255,220,170,0)']]);
  const TEX_BEACON = radialTexture([[0, 'rgba(255,255,255,1)'], [0.18, 'rgba(255,120,90,0.85)'],
    [0.55, 'rgba(230,50,40,0.22)'], [1, 'rgba(220,40,30,0)']]);
  const TEX_POOL = radialTexture([[0, 'rgba(255,236,206,0.62)'], [0.45, 'rgba(255,226,180,0.22)'],
    [1, 'rgba(255,220,170,0)']]);

  // ---------------------------------------------------------------- where the lights go
  const PLOT_STRIDE = G.plot + G.road;
  const roadXs = [], roadZs = [];
  (function () {
    let k, v;
    for (k = 1; k < G.cols; k++) roadXs.push(k * PLOT_STRIDE - G.road / 2);
    for (k = -2; k <= G.cols + 2; k++) {
      v = k * PLOT_STRIDE - G.road / 2;
      if (!(v > -G.margin && v < W + G.margin)) roadXs.push(v);
    }
    for (k = 1; k < G.rows; k++) roadZs.push(k * PLOT_STRIDE - G.road / 2);
    for (k = -2; k <= G.rows + 2; k++) {
      v = k * PLOT_STRIDE - G.road / 2;
      if (!(v > -G.margin && v < H + G.margin)) roadZs.push(v);
    }
  })();

  function plotOf(b) {
    return { x: b.plot[0] * PLOT_STRIDE + (b.ox || 0.3), z: b.plot[1] * PLOT_STRIDE + (b.oy || 0.3) };
  }
  function inWater(x) { return x > RX0 - 0.8 && x < RX1 + 0.8; }
  function inBuilding(x, z, pad) {
    pad = pad || 0;
    for (let i = 0; i < BUILDINGS.length; i++) {
      const b = BUILDINGS[i], p = plotOf(b);
      if (x > p.x - pad && x < p.x + b.w + pad && z > p.z - pad && z < p.z + b.d + pad) return true;
    }
    return false;
  }

  // Streetlights stand on the kerb, alternate sides, and stop at the water.
  // The step is short enough that a lit street reads as a lit street from the
  // 1280 view without turning the grid into a string of beads.
  const lamps = [];
  (function () {
    const STEP = 3.15, OFF = G.road / 2 + 0.10;
    let i, t, n = 0;
    for (i = 0; i < roadXs.length; i++) {
      const x = roadXs[i];
      if (inWater(x)) continue;
      for (t = -7.5, n = 0; t < H + 7.5; t += STEP, n++) {
        const side = (n % 2) ? 1 : -1, lx = x + side * OFF;
        if (inWater(lx) || inBuilding(lx, t, 0.1)) continue;
        lamps.push({ x: lx, z: t, warm: rnd() > 0.26 });
      }
    }
    for (i = 0; i < roadZs.length; i++) {
      const z = roadZs[i];
      for (t = -7.5, n = 0; t < Math.min(W, RX0) + 7.5; t += STEP, n++) {
        const side = (n % 2) ? 1 : -1, lz = z + side * OFF;
        if (inWater(t) || inBuilding(t, lz, 0.1)) continue;
        lamps.push({ x: t, z: lz, warm: rnd() > 0.26 });
      }
    }
  })();

  // ---------------------------------------------------------------- posts
  const postMat = new THREE.MeshLambertMaterial({ color: 0x6d6555 });
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.034, 0.46, 4), postMat, lamps.length);
  posts.castShadow = false; posts.receiveShadow = false;
  (function () {
    const m = new THREE.Matrix4();
    lamps.forEach(function (l, i) { m.makeTranslation(l.x, 0.23, l.z); posts.setMatrixAt(i, m); });
    posts.instanceMatrix.needsUpdate = true;
  })();
  scene.add(posts);

  // ---------------------------------------------------------------- glow sprites
  function glowPoints(tex, size, opacity, tint) {
    const pos = new Float32Array(lamps.length * 3);
    const col = new Float32Array(lamps.length * 3);
    const c = new THREE.Color();
    lamps.forEach(function (l, i) {
      pos[i * 3] = l.x; pos[i * 3 + 1] = 0.48; pos[i * 3 + 2] = l.z;
      c.set(l.warm ? tint.warm : tint.cool);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({
      size: size, map: tex, transparent: true, opacity: opacity, vertexColors: true,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true,
      sizeAttenuation: true, toneMapped: false
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    return p;
  }
  const TINT = { warm: 0xffd79a, cool: 0xe8f0ff };
  const lampCore = glowPoints(TEX_LAMP, 0.30, 0, TINT);
  const lampHalo = glowPoints(TEX_HALO, 1.05, 0, TINT);
  lampCore.renderOrder = 4; lampHalo.renderOrder = 3;
  scene.add(lampHalo, lampCore);

  // ---------------------------------------------------------------- beacons
  // Aircraft warning lights: the one thing on a rooftop that should be a real
  // light source, and the only thing here that moves on its own.
  const beaconSpots = [];
  BUILDINGS.forEach(function (b) {
    const h = (b.h || 0) / 60;
    if (h < 2.2) return;
    const p = plotOf(b);
    beaconSpots.push({ x: p.x + b.w / 2, y: h + 0.10, z: p.z + b.d / 2, phase: rnd() * Math.PI * 2 });
  });
  const beaconGeo = new THREE.BufferGeometry();
  (function () {
    const pos = new Float32Array(beaconSpots.length * 3);
    beaconSpots.forEach(function (b, i) { pos[i * 3] = b.x; pos[i * 3 + 1] = b.y; pos[i * 3 + 2] = b.z; });
    beaconGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  })();
  const beaconMat = new THREE.PointsMaterial({
    size: 0.52, map: TEX_BEACON, transparent: true, opacity: 0.18, color: 0xff6a4a,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false
  });
  const beacons = new THREE.Points(beaconGeo, beaconMat);
  beacons.frustumCulled = false; beacons.renderOrder = 5;
  scene.add(beacons);

  // ---------------------------------------------------------------- ground pools
  // Where the lamps actually land on the pavement. Additive, one draw call, and
  // the thing that makes a street read as lit without a single PointLight.
  const poolGeo = new THREE.PlaneGeometry(1, 1);
  const poolMat = new THREE.MeshBasicMaterial({
    map: TEX_POOL, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false, color: 0xffffff
  });
  const pools = new THREE.InstancedMesh(poolGeo, poolMat, lamps.length);
  pools.frustumCulled = false; pools.renderOrder = 2;
  (function () {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    const p = new THREE.Vector3(), s = new THREE.Vector3();
    lamps.forEach(function (l, i) {
      p.set(l.x, 0.055, l.z); s.set(2.1, 2.1, 1);
      m.compose(p, q, s); pools.setMatrixAt(i, m);
    });
    pools.instanceMatrix.needsUpdate = true;
  })();
  scene.add(pools);

  // ---------------------------------------------------------------- baked ground
  // A procedural lightmap, drawn once to a canvas and laid over the ground as a
  // multiply decal: contact darkening under every building and a slow edge fall
  // that settles the block into the haze. White is neutral, so anything it does
  // not draw is untouched. One draw call, no per-pixel cost at runtime.
  function groundTexture() {
    const X0 = -7, X1 = Math.min(RX0 - 0.3, W + 9), Z0 = -7, Z1 = H + 8;
    const c = document.createElement('canvas');
    c.width = 512; c.height = Math.round(512 * (Z1 - Z0) / (X1 - X0));
    const g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    const sx = c.width / (X1 - X0), sz = c.height / (Z1 - Z0);
    BUILDINGS.forEach(function (b) {
      const p = plotOf(b);
      const cx = (p.x + b.w / 2 - X0) * sx, cz = (p.z + b.d / 2 - Z0) * sz;
      const rx = Math.max(18, (b.w * 0.95) * sx), rz = Math.max(18, (b.d * 0.95) * sz);
      const grd = g.createRadialGradient(cx, cz, 0, cx, cz, 1);
      g.save(); g.translate(cx, cz); g.scale(rx, rz);
      const rg = g.createRadialGradient(0, 0, 0.05, 0, 0, 1);
      rg.addColorStop(0, 'rgba(74,58,40,0.30)');
      rg.addColorStop(0.5, 'rgba(92,76,54,0.15)');
      rg.addColorStop(1, 'rgba(120,104,80,0)');
      g.fillStyle = rg; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill();
      g.restore();
    });
    // the ground darkens as it runs away from the block, so the eye stops at
    // the city instead of following a flat field to the horizon
    const vg = g.createRadialGradient(c.width * 0.5, c.height * 0.45, c.height * 0.25,
      c.width * 0.5, c.height * 0.45, c.height * 0.85);
    vg.addColorStop(0, 'rgba(70,58,44,0)');
    vg.addColorStop(1, 'rgba(70,58,44,0.30)');
    g.fillStyle = vg; g.fillRect(0, 0, c.width, c.height);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearFilter; t.generateMipmaps = false;
    return { tex: t, x0: X0, x1: X1, z0: Z0, z1: Z1 };
  }
  const ground = groundTexture();
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(ground.x1 - ground.x0, ground.z1 - ground.z0),
    new THREE.MeshBasicMaterial({
      map: ground.tex, transparent: true, opacity: 1, depthWrite: false, toneMapped: false
    })
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set((ground.x0 + ground.x1) / 2, 0.052, (ground.z0 + ground.z1) / 2);
  groundMesh.renderOrder = 1;
  scene.add(groundMesh);

  // ---------------------------------------------------------------- lit windows
  // A city at eight in the evening is mostly lit windows. These are geometry,
  // not lights and not a texture: every window on every building merged into
  // one buffer with one additive material, so the whole skyline costs a single
  // draw call. About two in five are lit, and which two is seeded per building
  // so the towers do not all switch on in step with each other.
  //
  // Windows follow the tiers, not the footprint: a setback tower would otherwise
  // have lit panes floating in the air above its own shoulders.
  const WIN_CW = 0.21, WIN_CH = 0.28, WIN_W = 0.16, WIN_H = 0.20;
  function windowGeometry() {
    const pos = [], col = [], index = [];
    const c = new THREE.Color();
    let n = 0;
    BUILDINGS.forEach(function (b, bi) {
      const p = plotOf(b);
      const top = (b.h || 0) / 60;
      const base = (b.base || 0) / 60;
      if (top - base < 0.5) return;
      const seed = mulberry(9973 + bi * 131);
      // a tall tower at two in five looks occupied; a low block at the same
      // density reads as three dots, so the small ones run busier
      const low = (top - base) < 2.0;
      const density = low ? (0.72 + seed() * 0.14) : (0.46 + seed() * 0.20);
      const tiers = (b.tiers && b.tiers.length) ? b.tiers : [[0, 1]];
      tiers.forEach(function (t, ti) {
        const y0 = base + (top - base) * t[0];
        const y1 = (ti + 1 < tiers.length) ? base + (top - base) * tiers[ti + 1][0] : top;
        const tw = b.w * t[1], td = b.d * t[1];
        const x0 = p.x + (b.w - tw) / 2, z0 = p.z + (b.d - td) / 2;
        const faces = [
          { nx: 0, nz: -1, along: tw, ax: x0, az: z0, dx: 1, dz: 0 },
          { nx: 0, nz: 1, along: tw, ax: x0, az: z0 + td, dx: 1, dz: 0 },
          { nx: -1, nz: 0, along: td, ax: x0, az: z0, dx: 0, dz: 1 },
          { nx: 1, nz: 0, along: td, ax: x0 + tw, az: z0, dx: 0, dz: 1 }
        ];
        faces.forEach(function (f) {
          const cols = Math.max(1, Math.floor((f.along - 0.08) / WIN_CW));
          const rows = Math.max(1, Math.floor((y1 - y0 - 0.14) / WIN_CH));
          const pad = (f.along - cols * WIN_CW) / 2 + WIN_CW / 2;
          const ox = f.nx * 0.008, oz = f.nz * 0.008;
          for (let r = 0; r < rows; r++) {
            for (let q = 0; q < cols; q++) {
              if (seed() > density) continue;
              const u = pad + q * WIN_CW;
              const cx = f.ax + f.dx * u + ox;
              const cz = f.az + f.dz * u + oz;
              const y = y0 + 0.18 + r * WIN_CH;
              const hw = WIN_W / 2, hh = WIN_H / 2;
              pos.push(
                cx - f.dx * hw, y - hh, cz - f.dz * hw,
                cx + f.dx * hw, y - hh, cz + f.dz * hw,
                cx + f.dx * hw, y + hh, cz + f.dz * hw,
                cx - f.dx * hw, y + hh, cz - f.dz * hw
              );
              // warm, with a few cool offices and a little variation per window
              const cool = seed() < 0.08;
              const k = 0.70 + seed() * 0.60;
              c.set(cool ? 0xdfe9ff : 0xffcf8e).multiplyScalar(k);
              for (let v = 0; v < 4; v++) col.push(c.r, c.g, c.b);
              index.push(n, n + 1, n + 2, n, n + 2, n + 3);
              n += 4;
            }
          }
        });
      });
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(index);
    g.computeBoundingSphere();
    return g;
  }
  const winMat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false
  });
  const winMesh = new THREE.Mesh(windowGeometry(), winMat);
  winMesh.frustumCulled = false;
  winMesh.renderOrder = 5;
  scene.add(winMesh);

  // ---------------------------------------------------------------- car lights
  // Headlights and taillights as one instanced mesh with per-instance colours.
  // The cars themselves arrive after this module does (the props kit builds on
  // an event), so the scan keeps trying for a while instead of giving up once.
  let carLights = null, carScanT = 0, carScanTries = 0, carSource = opts.cars || null;
  const carMat = new THREE.MeshBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, toneMapped: false
  });
  const carGeo = new THREE.PlaneGeometry(0.13, 0.09);
  const HEAD = new THREE.Color(0xfff0c8), TAIL = new THREE.Color(0xff3b28);

  function buildCarLights() {
    const meshes = [];
    if (carSource && carSource.length) {
      carSource.forEach(function (o) { if (o && o.isInstancedMesh) meshes.push(o); });
    } else {
      scene.traverse(function (o) {
        if (o.isInstancedMesh && o.userData && o.userData.kind === 'cars' && o.count > 0) meshes.push(o);
      });
    }
    if (!meshes.length) return false;
    const total = meshes.reduce(function (n, m) { return n + m.count; }, 0);
    if (!total) return false;
    carLights = new THREE.InstancedMesh(carGeo, carMat, total * 4);
    carLights.frustumCulled = false; carLights.renderOrder = 6;
    const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(),
      s = new THREE.Vector3(), off = new THREE.Vector3(), out = new THREE.Vector3();
    let n = 0;
    meshes.forEach(function (im) {
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m4);
        m4.decompose(p, q, s);
        const front = 0.40 * s.x, back = -0.40 * s.x, side = 0.135 * s.x;
        [[front, side, HEAD], [front, -side, HEAD], [back, side, TAIL], [back, -side, TAIL]].forEach(function (L) {
          off.set(L[0], 0.17, L[1]).applyQuaternion(q);
          out.copy(p).add(off);
          const mm = new THREE.Matrix4().makeTranslation(out.x, out.y, out.z)
            .multiply(new THREE.Matrix4().makeRotationY(Math.atan2(
              2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x))));
          carLights.setMatrixAt(n, mm);
          carLights.setColorAt(n, L[2]);
          n++;
        });
      }
    });
    carLights.count = n;
    carLights.instanceMatrix.needsUpdate = true;
    if (carLights.instanceColor) carLights.instanceColor.needsUpdate = true;
    scene.add(carLights);
    return true;
  }

  // ---------------------------------------------------------------- post
  // Bloom is off everywhere by default. The additive sprites above are the
  // bloom: they cost two draw calls, they never touch the frame buffer, and on
  // a phone that is the difference between 30 a second and 12. The chain below
  // exists for a desktop that asks for it (bloom: true) and is never built
  // unless it is asked for.
  let bloom = null;
  function buildBloom() {
    const w = Math.max(2, Math.floor(renderer.domElement.width / 2));
    const h = Math.max(2, Math.floor(renderer.domElement.height / 2));
    const rtOpts = { type: THREE.UnsignedByteType, depthBuffer: true, stencilBuffer: false };
    const sceneRT = new THREE.WebGLRenderTarget(w * 2, h * 2, rtOpts);
    const a = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    const b = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    const qScene = new THREE.Scene(); qScene.add(quad);
    const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const bright = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, threshold: { value: 0.82 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; uniform float threshold; varying vec2 vUv;' +
        'void main(){ vec3 c=texture2D(tDiffuse,vUv).rgb; float l=max(c.r,max(c.g,c.b));' +
        'float k=smoothstep(threshold,threshold+0.18,l); gl_FragColor=vec4(c*k,1.0); }',
      depthTest: false, depthWrite: false
    });
    const blur = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, dir: { value: new THREE.Vector2(1, 0) }, texel: { value: new THREE.Vector2(1 / w, 1 / h) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; uniform vec2 dir; uniform vec2 texel; varying vec2 vUv;' +
        'void main(){ vec3 s=vec3(0.0); float w=0.0;' +
        'for(int i=-4;i<=4;i++){ float f=float(i); float k=exp(-f*f/12.0);' +
        's+=texture2D(tDiffuse,vUv+dir*texel*f*1.6).rgb*k; w+=k; }' +
        'gl_FragColor=vec4(s/w,1.0); }',
      depthTest: false, depthWrite: false
    });
    const comp = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, tBloom: { value: null }, strength: { value: 0.55 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }',
      fragmentShader: 'uniform sampler2D tScene; uniform sampler2D tBloom; uniform float strength; varying vec2 vUv;' +
        'void main(){ vec3 c=texture2D(tScene,vUv).rgb; vec3 b=texture2D(tBloom,vUv).rgb;' +
        'c+=b*strength; vec3 x=max(c,0.0); vec3 lo=x*12.92; vec3 hi=1.055*pow(x,vec3(1.0/2.4))-0.055;' + 'gl_FragColor=vec4(mix(hi,lo,step(x,vec3(0.0031308))),1.0); }',
      depthTest: false, depthWrite: false
    });
    return {
      sceneRT: sceneRT, a: a, b: b, quad: quad, qScene: qScene, qCam: qCam,
      bright: bright, blur: blur, comp: comp,
      resize: function () {
        const W2 = Math.max(2, Math.floor(renderer.domElement.width / 2));
        const H2 = Math.max(2, Math.floor(renderer.domElement.height / 2));
        sceneRT.setSize(W2 * 2, H2 * 2); a.setSize(W2, H2); b.setSize(W2, H2);
        blur.uniforms.texel.value.set(1 / W2, 1 / H2);
      }
    };
  }
  const rawRender = renderer.render.bind(renderer);
  function renderBloom() {
    if (!bloom) bloom = buildBloom();
    bloom.resize();
    renderer.setRenderTarget(bloom.sceneRT);
    renderer.clear();
    rawRender(scene, camera);
    bloom.quad.material = bloom.bright;
    bloom.bright.uniforms.tDiffuse.value = bloom.sceneRT.texture;
    renderer.setRenderTarget(bloom.a); renderer.clear(); renderer.render(bloom.qScene, bloom.qCam);
    bloom.quad.material = bloom.blur;
    bloom.blur.uniforms.tDiffuse.value = bloom.a.texture;
    bloom.blur.uniforms.dir.value.set(1, 0);
    renderer.setRenderTarget(bloom.b); renderer.clear(); renderer.render(bloom.qScene, bloom.qCam);
    bloom.blur.uniforms.tDiffuse.value = bloom.b.texture;
    bloom.blur.uniforms.dir.value.set(0, 1);
    renderer.setRenderTarget(bloom.a); renderer.clear(); renderer.render(bloom.qScene, bloom.qCam);
    bloom.quad.material = bloom.comp;
    bloom.comp.uniforms.tScene.value = bloom.sceneRT.texture;
    bloom.comp.uniforms.tBloom.value = bloom.a.texture;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(bloom.qScene, bloom.qCam);
  }

  // ---------------------------------------------------------------- presets, live
  function snapshot(p) {
    return {
      sky: new THREE.Color(p.sky), fog: new THREE.Color(p.fog), fogDensity: p.fogDensity,
      sunColor: new THREE.Color(p.sunColor), sunIntensity: p.sunIntensity,
      sunAz: p.sunAz, sunEl: p.sunEl, sunRadius: p.sunRadius,
      hemiSky: new THREE.Color(p.hemiSky), hemiGround: new THREE.Color(p.hemiGround),
      hemiIntensity: p.hemiIntensity,
      fillColor: new THREE.Color(p.fillColor), fillIntensity: p.fillIntensity,
      exposure: p.exposure,
      lamp: p.lamp, lampSize: p.lampSize, halo: p.halo, haloSize: p.haloSize,
      beacon: p.beacon, pool: p.pool, windows: p.windows
    };
  }
  const CUR = snapshot(PRESETS.day), TGT = snapshot(PRESETS.day);
  let mode = 'day', settling = false;

  const emissive = [];
  function registerEmissive(mat, cfg) {
    if (!mat) return;
    (Array.isArray(mat) ? mat : [mat]).forEach(function (m) {
      if (!m || emissive.indexOf(m) >= 0) return;
      emissive.push({ m: m, base: m.emissiveIntensity === undefined ? 1 : m.emissiveIntensity,
        gain: (cfg && cfg.gain) || 1 });
    });
  }
  // Architecture owns the window maps and may register them, but a material
  // that is drawn and never registered would leave blue hour with dark
  // buildings and both desks guessing whose bug it is. So anything carrying an
  // emissive map is picked up as well, at init and again for a few seconds
  // after start, when the buildings have landed.
  function scanEmissive() {
    scene.traverse(function (o) {
      if (!o.material || !o.visible) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
        if (m && m.emissiveMap) registerEmissive(m);
      });
    });
  }
  scanEmissive();

  function apply() {
    const dir = new THREE.Vector3(
      Math.cos(CUR.sunEl * DEG) * Math.cos(CUR.sunAz),
      Math.sin(CUR.sunEl * DEG),
      Math.cos(CUR.sunEl * DEG) * Math.sin(CUR.sunAz)
    );
    sun.position.copy(center).addScaledVector(dir, CUR.sunRadius);
    sun.target.position.copy(center);
    sun.color.copy(CUR.sunColor);
    sun.intensity = CUR.sunIntensity;
    hemi.color.copy(CUR.hemiSky);
    hemi.groundColor.copy(CUR.hemiGround);
    hemi.intensity = CUR.hemiIntensity;
    fill.color.copy(CUR.fillColor);
    fill.intensity = CUR.fillIntensity;
    fog.color.copy(CUR.fog);
    fog.density = CUR.fogDensity;
    renderer.setClearColor(CUR.sky, 1);
    renderer.toneMappingExposure = CUR.exposure;
    lampCore.material.opacity = CUR.lamp;
    lampCore.material.size = CUR.lampSize;
    lampHalo.material.opacity = CUR.halo;
    lampHalo.material.size = CUR.haloSize;
    beaconMat.opacity = CUR.beacon;
    poolMat.opacity = CUR.pool;
    groundMesh.material.opacity = CUR.ground;
    carMat.opacity = CUR.windows > 0.6 ? 1 : CUR.windows * 0.8;
    winMat.opacity = CUR.windows * 0.95;
    for (let i = 0; i < emissive.length; i++) {
      emissive[i].m.emissiveIntensity = emissive[i].base * (0.35 + CUR.windows * 1.9) * emissive[i].gain;
    }
  }

  function setMode(name, instant) {
    if (!PRESETS[name] || name === mode) return mode;
    mode = name;
    const s = snapshot(PRESETS[name]);
    Object.keys(TGT).forEach(function (k) {
      if (TGT[k] && TGT[k].isColor) TGT[k].copy(s[k]); else TGT[k] = s[k];
    });
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-city-hour', mode);
    }
    if (instant) {
      Object.keys(CUR).forEach(function (k) {
        if (CUR[k] && CUR[k].isColor) CUR[k].copy(TGT[k]); else CUR[k] = TGT[k];
      });
      settling = false;
      apply();
    } else {
      settling = true;
    }
    return mode;
  }
  apply();
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('data-city-hour', mode);
  }
  buildCarLights();

  // ---------------------------------------------------------------- frame
  let last = 0;
  function update(dt) {
    if (settling) {
      const k = 1 - Math.exp(-dt / 0.22);
      let moving = false;
      Object.keys(TGT).forEach(function (key) {
        const t = TGT[key], c = CUR[key];
        if (t && t.isColor) { c.lerp(t, k); if (Math.abs(c.r - t.r) + Math.abs(c.g - t.g) + Math.abs(c.b - t.b) > 0.004) moving = true; }
        else if (typeof t === 'number') {
          const d = t - c;
          if (Math.abs(d) > 0.0015) { CUR[key] = c + d * k; moving = true; }
          else CUR[key] = t;
        }
      });
      apply();
      if (!moving) settling = false;
    }
    carScanT += dt;
    if (carScanT > 0.6 && carScanTries < 16) {
      carScanT = 0; carScanTries++;
      if (!carLights) buildCarLights();
      scanEmissive();
    }
  }

  function frame(now) {
    const t = (now || 0) / 1000;
    if (!last) last = t;
    const dt = Math.min(0.1, Math.max(0.001, t - last));
    last = t;
    update(dt);
    // the beacon breathes; nothing else in the city does
    if (CUR.beacon > 0.01) {
      beaconMat.opacity = CUR.beacon * (0.55 + 0.45 * Math.sin(t * 2.1));
      beacons.visible = true;
    } else {
      beacons.visible = false;
    }
    lampCore.visible = CUR.lamp > 0.005;
    lampHalo.visible = CUR.halo > 0.005;
    pools.visible = CUR.pool > 0.005;
    winMesh.visible = CUR.windows > 0.02;
    if (carLights) carLights.visible = carMat.opacity > 0.01;
  }

  // Bloom is a dusk effect: the bright pass is for lamps and lit windows, not
  // for a cream ground in daylight. On by default only where it earns its four
  // passes - a wide screen, a mouse, and the sun down.
  let bloomOn = opts.bloom === true || (opts.bloom === undefined && !COARSE && WIDE);
  function render() {
    if (bloomOn && camera && CUR.windows > 0.3) renderBloom();
    else rawRender(scene, camera);
  }
  function setBloom(on) { bloomOn = !!on; }

  function dispose() {
    scene.remove(hemi, sun, sun.target, fill, fill.target, posts, lampHalo, lampCore, beacons, pools, groundMesh, winMesh);
    if (carLights) scene.remove(carLights);
    posts.geometry.dispose(); postMat.dispose();
    lampCore.geometry.dispose(); lampHalo.geometry.dispose();
    beaconGeo.dispose(); beaconMat.dispose();
    poolGeo.dispose(); poolMat.dispose();
    groundMesh.geometry.dispose(); groundMesh.material.dispose(); ground.tex.dispose();
    winMesh.geometry.dispose(); winMat.dispose();
    if (carLights) { carLights.geometry.dispose(); carMat.dispose(); }
    if (bloom) { bloom.sceneRT.dispose(); bloom.a.dispose(); bloom.b.dispose(); }
    scene.fog = was.fog;
    renderer.toneMapping = was.toneMapping;
    renderer.toneMappingExposure = was.exposure;
    renderer.setClearColor(was.clear, was.clearAlpha);
    renderer.shadowMap.enabled = was.shadows;
    renderer.shadowMap.type = was.shadowType;
    was.lights.forEach(function (l) { if (l.parent) l.parent.add(l); });
  }

  function stats() {
    return {
      mode: mode, lamps: lamps.length, beacons: beaconSpots.length,
      cars: carLights ? Math.round(carLights.count / 4) : 0,
      windows: winMesh.geometry.index ? winMesh.geometry.index.count / 6 : 0,
      drawCalls: 8 + (carLights ? 1 : 0) + (bloomOn ? 5 : 0),
      shadows: renderer.shadowMap.enabled, bloom: bloomOn,
      exposure: CUR.exposure, fogDensity: CUR.fogDensity
    };
  }

  return {
    setMode: setMode,
    getMode: function () { return mode; },
    get palette() { return { sky: CUR.sky.getHexString(), fog: CUR.fog.getHexString(), mode: mode }; },
    frame: frame,
    update: update,
    render: render,
    setBloom: setBloom,
    registerEmissive: registerEmissive,
    refreshEmissive: scanEmissive,
    setCars: function (meshes) { carSource = meshes; carLights = null; buildCarLights(); },
    refreshCars: function () { if (!carLights) buildCarLights(); },
    stats: stats,
    dispose: dispose
  };
}

export default createCityLight;

function mulberry(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
