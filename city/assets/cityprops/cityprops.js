/* Operations City — vehicle and house prop kit.
   One ES module, zero imports: you pass your own three namespace in.

     import { createPropKit } from './assets/cityprops/cityprops.js';
     const props = createPropKit(THREE);

     const car   = props.vehicle({ rank: 3 });        // THREE.Mesh, one draw call
     const house = props.house({ rank: 2 });
     props.place(car, x, y, z, rotationY);            // sets transform only
     const bmw   = props.urgentCar();                 // the urgent pickup car

   For crowds use the geometry directly with InstancedMesh:
     const g = props.vehicleGeometry(3);
     new THREE.InstancedMesh(g, props.material, n);

   Units: 1 unit = 1 metre. y = 0 is the ground. Origin is the footprint centre.
   A car's nose points +X. Colours are baked as vertex colours, so every prop is
   one mesh with one shared material. */

export const RANKS = [
  { rank: 1, name: 'worker',    car: 'hatch',   carColor: '#e8e4da', house: 'cottage',    houseW: 8,  houseD: 7,  storeys: 1 },
  { rank: 2, name: 'desk',      car: 'sedan',   carColor: '#4a6f8f', house: 'townhouse',  houseW: 9,  houseD: 8,  storeys: 2 },
  { rank: 3, name: 'manager',   car: 'suv',     carColor: '#3f6b52', house: 'gabled',     houseW: 11, houseD: 9,  storeys: 2 },
  { rank: 4, name: 'executive', car: 'sports',  carColor: '#8c3a34', house: 'villa',      houseW: 13, houseD: 10, storeys: 3 },
  { rank: 5, name: 'founder',   car: 'saloon',  carColor: '#a8894f', house: 'founder',    houseW: 15, houseD: 11, storeys: 3 }
];

export const URGENT = { car: 'bmw', carColor: '#0b0c0e' };

const C = {
  glass: '#1c2329',
  tyre: '#16181a',
  rim: '#b9bec4',
  chrome: '#cfd4d8',
  lampFront: '#f3e6c4',
  lampRear: '#b2332c',
  wall: '#e3d8c4',
  wallAlt: '#cfc2a9',
  roof: '#8d5f4b',
  roofAlt: '#5f6b72',
  door: '#5a4433',
  slab: '#c9c4a2',
  drive: '#a8a49a',
  trim: '#f2ece0',
  dark: '#2a2c2f'
};

/* ------------------------------------------------------------------ geometry */

function makeBuilder(THREE) {
  const pos = [], nrm = [], col = [];
  const m4 = new THREE.Matrix4();
  const eul = new THREE.Euler();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const s = new THREE.Vector3(1, 1, 1);
  const nrmMat = new THREE.Matrix3();
  const c = new THREE.Color();

  // a primitive is {p:[x,y,z...], n:[x,y,z...]} in local space
  function quad(p, n, a, b, cq, d) {
    p.push(...a, ...b, ...cq, ...a, ...cq, ...d);
    for (let i = 0; i < 6; i++) n.push(...n);
  }

  function box(w, h, d) {
    const x = w / 2, y = h / 2, z = d / 2, p = [], n = [];
    quad(p, n, [x, -y, -z], [x, y, -z], [x, y, z], [x, -y, z]);      // +X
    quad(p, n, [-x, -y, z], [-x, y, z], [-x, y, -z], [-x, -y, -z]);  // -X
    quad(p, n, [-x, y, -z], [-x, y, z], [x, y, z], [x, y, -z]);      // +Y
    quad(p, n, [-x, -y, z], [-x, -y, -z], [x, -y, -z], [x, -y, z]);  // -Y
    quad(p, n, [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]);      // +Z
    quad(p, n, [x, -y, -z], [-x, -y, -z], [-x, y, -z], [x, y, -z]);  // -Z
    return { p, n };
  }

  // tapered box: bottom wb x db, top wt x dt, height h, centred on x/z, base at y=0
  function frustum(wb, db, wt, dt, h, offX = 0, offZ = 0) {
    const b = [[-wb / 2, 0, -db / 2], [wb / 2, 0, -db / 2], [wb / 2, 0, db / 2], [-wb / 2, 0, db / 2]];
    const t = [[-wt / 2 + offX, h, -dt / 2 + offZ], [wt / 2 + offX, h, -dt / 2 + offZ],
               [wt / 2 + offX, h, dt / 2 + offZ], [-wt / 2 + offX, h, dt / 2 + offZ]];
    const p = [], n = [];
    const addQuad = (a, b2, c2, d) => {
      // flat normal from the triangle
      const ux = b2[0] - a[0], uy = b2[1] - a[1], uz = b2[2] - a[2];
      const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
      quad(p, [nx, ny, nz], a, b2, c2, d);
    };
    addQuad(b[0], b[1], b[2], b[3]);
    addQuad(t[3], t[2], t[1], t[0]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      addQuad(b[i], t[i], t[j], b[j]);
    }
    return { p, n };
  }

  function cyl(rt, rb, h, seg = 10) {
    const p = [], n = [];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      // side
      const nx = (c0 + c1) / 2, nz = (s0 + s1) / 2, l = Math.hypot(nx, nz) || 1;
      quad(p, [nx / l, 0, nz / l],
        [c0 * rb, 0, s0 * rb], [c1 * rb, 0, s1 * rb], [c1 * rt, h, s1 * rt], [c0 * rt, h, s0 * rt]);
      // caps
      p.push(0, h, 0, c0 * rt, h, s0 * rt, c1 * rt, h, s1 * rt);
      n.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      p.push(0, 0, 0, c1 * rb, 0, s1 * rb, c0 * rb, 0, s0 * rb);
      n.push(0, -1, 0, 0, -1, 0, 0, -1, 0);
    }
    return { p, n };
  }

  // closed prism: an XY profile ([[x,y], ...], counter-clockwise) extruded along Z
  function prism(profile, width, taper = 0.96) {
    const p = [], n = [];
    const w = width / 2, wt = w * taper;
    const ys = profile.map(q => q[1]);
    const yMin = Math.min(...ys), yMax = Math.max(...ys), span = (yMax - yMin) || 1;
    const zw = (y) => w - (w - wt) * ((y - yMin) / span);
    const cx = profile.reduce((t, q) => t + q[0], 0) / profile.length;
    const cy = profile.reduce((t, q) => t + q[1], 0) / profile.length;

    // caps (fan from the centroid)
    for (let i = 0; i < profile.length; i++) {
      const a = profile[i], b = profile[(i + 1) % profile.length];
      p.push(cx, cy, zw(cy), a[0], a[1], zw(a[1]), b[0], b[1], zw(b[1]));
      n.push(0, 0, 1, 0, 0, 1, 0, 0, 1);
      p.push(cx, cy, -zw(cy), b[0], b[1], -zw(b[1]), a[0], a[1], -zw(a[1]));
      n.push(0, 0, -1, 0, 0, -1, 0, 0, -1);
    }
    // skin
    for (let i = 0; i < profile.length; i++) {
      const a = profile[i], b = profile[(i + 1) % profile.length];
      const az1 = zw(a[1]), az2 = zw(b[1]);
      const ux = b[0] - a[0], uy = b[1] - a[1];
      // outward normal in XY (CCW profile: normal is (uy, -ux))
      const l = Math.hypot(ux, uy) || 1;
      const nx = uy / l, ny = -ux / l;
      quad(p, [nx, ny, 0], [a[0], a[1], -az1], [b[0], b[1], -az2], [b[0], b[1], az2], [a[0], a[1], az1]);
    }
    return { p, n };
  }

  function add(prim, colour, t = {}) {
    eul.set(t.rx || 0, t.ry || 0, t.rz || 0);
    q.setFromEuler(eul);
    v.set(t.x || 0, t.y || 0, t.z || 0);
    s.set(t.sx || 1, t.sy || 1, t.sz || 1);
    m4.compose(v, q, s);
    nrmMat.getNormalMatrix(m4);
    c.set(colour);
    const P = prim.p, N = prim.n;
    for (let i = 0; i < P.length; i += 3) {
      const pv = new THREE.Vector3(P[i], P[i + 1], P[i + 2]).applyMatrix4(m4);
      pos.push(pv.x, pv.y, pv.z);
      const nv = new THREE.Vector3(N[i], N[i + 1], N[i + 2]).applyMatrix3(nrmMat).normalize();
      nrm.push(nv.x, nv.y, nv.z);
      col.push(c.r, c.g, c.b);
    }
    return prim;
  }

  function finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    return g;
  }

  return { box, frustum, cyl, prism, add, finish, quadAdd: (pts, colour) => {
    const p = [], n = [];
    quad(p, [0, 1, 0], pts[0], pts[1], pts[2], pts[3]);
    return { p, n };
  } };
}

/* --------------------------------------------------------------------- cars */

function buildCar(THREE, cfg) {
  const b = makeBuilder(THREE);
  const { L, W, wheelR, wheelbase, colour, profile, glass } = cfg;

  // wheels: axis along Z, outer face flush with the body side
  const wz = W / 2 - 0.03;
  const thick = 0.26;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.add(b.cyl(wheelR, wheelR, thick, 12), C.tyre, {
        x: sx * wheelbase / 2, y: wheelR, z: sz * (wz - thick), rx: Math.PI / 2
      });
      b.add(b.cyl(wheelR * 0.52, wheelR * 0.52, 0.05, 10), C.rim, {
        x: sx * wheelbase / 2, y: wheelR, z: sz * (wz - 0.02), rx: Math.PI / 2
      });
    }
  }

  // body
  b.add(b.prism(profile, W), colour);

  // greenhouse: a glass band sitting just proud of the body sides
  const [gx1, gx2, belt, top] = glass;
  b.add(b.prism([[gx1, belt], [gx2, belt], [gx2 - 0.12, top], [gx1 + 0.14, top]], W * 0.995), C.glass);
  // roof cap
  b.add(b.box(gx2 - gx1 - 0.20, 0.07, W * 0.92), colour, { x: (gx1 + gx2) / 2, y: top - 0.015 });

  // lamps
  const nose = L / 2, tail = -L / 2;
  const ly = cfg.lampY ?? 0.60;
  for (const sz of [-1, 1]) {
    b.add(b.box(0.09, 0.15, W * 0.20), C.lampFront, { x: nose - 0.03, y: ly, z: sz * W * 0.30 });
    b.add(b.box(0.08, 0.13, W * 0.18), C.lampRear, { x: tail + 0.03, y: ly, z: sz * W * 0.30 });
  }

  if (cfg.spoiler) {
    b.add(b.box(0.14, 0.05, W * 0.86), C.dark, { x: tail + 0.30, y: cfg.spoilerY ?? 0.66 });
    for (const sz of [-1, 1]) b.add(b.box(0.06, 0.10, 0.06), C.dark, { x: tail + 0.30, y: (cfg.spoilerY ?? 0.66) - 0.06, z: sz * W * 0.30 });
  }

  if (cfg.grille) {
    // upright double-kidney: chrome surround, two dark panels, chrome divider
    const gy = cfg.lampY + 0.02;
    b.add(b.box(0.07, 0.36, 0.90), C.chrome, { x: nose - 0.02, y: gy });
    for (const sz of [-1, 1]) b.add(b.box(0.05, 0.28, 0.34), C.dark, { x: nose - 0.005, y: gy, z: sz * 0.20 });
    b.add(b.box(0.05, 0.30, 0.05), C.chrome, { x: nose - 0.004, y: gy, z: 0 });
    // chrome sill along the doors
    b.add(b.box(L * 0.60, 0.045, W * 1.005), C.chrome, { y: 0.33 });
    // chrome window surround
    b.add(b.box(L * 0.40, 0.035, W * 1.02), C.chrome, { x: -0.28, y: belt + 0.01 });
  }
  return b.finish();
}

const CAR_CFG = {
  hatch: {
    L: 3.90, W: 1.76, wheelR: 0.33, wheelbase: 2.48, lampY: 0.66,
    profile: [[-1.92, 0.30], [1.92, 0.30], [1.90, 0.74], [1.60, 0.86], [0.85, 0.98], [0.35, 1.48], [-1.28, 1.50], [-1.86, 0.88]],
    glass: [-1.24, 0.32, 1.04, 1.44]
  },
  sedan: {
    L: 4.60, W: 1.82, wheelR: 0.34, wheelbase: 2.76, lampY: 0.64,
    profile: [[-2.28, 0.28], [2.28, 0.28], [2.26, 0.70], [1.95, 0.84], [1.05, 0.94], [0.50, 1.42], [-1.05, 1.44], [-1.78, 0.86], [-2.24, 0.72]],
    glass: [-1.00, 0.46, 1.00, 1.38]
  },
  suv: {
    L: 4.72, W: 1.92, wheelR: 0.40, wheelbase: 2.84, lampY: 0.80,
    profile: [[-2.34, 0.40], [2.34, 0.40], [2.32, 0.92], [1.90, 1.04], [1.45, 1.12], [1.10, 1.82], [-1.82, 1.84], [-2.28, 1.06]],
    glass: [-1.76, 1.04, 1.16, 1.78]
  },
  sports: {
    L: 4.80, W: 1.88, wheelR: 0.35, wheelbase: 2.80, lampY: 0.58,
    profile: [[-2.38, 0.26], [2.38, 0.26], [2.36, 0.62], [1.80, 0.70], [1.00, 0.84], [0.35, 1.20], [-1.05, 1.22], [-1.92, 0.74], [-2.34, 0.64]],
    glass: [-1.00, 0.34, 0.88, 1.16], spoiler: true, spoilerY: 0.70
  },
  saloon: {
    L: 5.20, W: 1.90, wheelR: 0.36, wheelbase: 3.08, lampY: 0.68,
    profile: [[-2.58, 0.30], [2.58, 0.30], [2.56, 0.74], [2.10, 0.86], [1.15, 0.94], [0.60, 1.44], [-1.15, 1.46], [-1.95, 0.88], [-2.54, 0.78]],
    glass: [-1.10, 0.56, 1.02, 1.40]
  },
  bmw: {
    L: 5.24, W: 1.94, wheelR: 0.37, wheelbase: 3.10, lampY: 0.70,
    profile: [[-2.62, 0.30], [2.62, 0.30], [2.60, 0.72], [2.35, 0.86], [1.60, 0.92], [1.05, 1.40], [-1.30, 1.42], [-2.10, 0.88], [-2.58, 0.80]],
    glass: [-1.26, 1.00, 0.96, 1.36], grille: true
  }
};

/* ------------------------------------------------------------------- houses */

function houseShell(THREE, o) {
  const b = makeBuilder(THREE);
  const { W, D, storeys, wall, roof, roofType, garage, terrace, portico, chimney } = o;
  const fh = 2.9;                        // floor height in metres
  const H = fh * storeys;
  const pad = 0.4;

  // everything, garage and portico included, stays inside W x D
  const gw = garage ? (garage === 'double' ? 6.0 : 3.4) : 0;
  const bodyW = W - (gw ? gw + 0.4 : 0);
  const bodyX = gw ? gw / 2 + 0.2 : 0;
  const frontDepth = portico ? 2.6 : (terrace ? 2.2 : 0);
  const bodyD = D - frontDepth - 1.0;
  const bodyZ = -(frontDepth + 1.0) / 2;

  // plot slab and path
  b.add(b.box(W + pad * 2, 0.16, D + pad * 2), C.slab, { y: 0.08 });
  b.add(b.box(1.8, 0.18, pad + 0.9), C.drive, { x: bodyX - bodyW * 0.18, y: 0.09, z: D / 2 + pad * 0.5 });

  // walls
  b.add(b.frustum(bodyW, bodyD, bodyW * 0.99, bodyD * 0.99, H), wall, { x: bodyX, z: bodyZ, y: 0.16 });
  for (let i = 1; i < storeys; i++) {
    b.add(b.box(bodyW * 1.01, 0.14, bodyD * 1.01), C.trim, { x: bodyX, z: bodyZ, y: 0.16 + fh * i });
  }

  // windows
  const front = bodyZ + bodyD / 2;
  for (let i = 0; i < storeys; i++) {
    const y = 0.16 + fh * i + fh * 0.55;
    for (const sx of [-0.28, 0.28]) {
      b.add(b.box(bodyW * 0.17, 1.15, 0.06), C.glass, { x: bodyX + sx * bodyW, y, z: front + 0.02 });
      b.add(b.box(bodyW * 0.17, 1.15, 0.06), C.glass, { x: bodyX + sx * bodyW, y, z: bodyZ - bodyD / 2 - 0.02 });
    }
    for (const sz of [-1, 1]) {
      b.add(b.box(0.06, 1.05, bodyD * 0.22), C.glass, { x: bodyX + bodyW / 2 + 0.02, y, z: bodyZ + sz * bodyD * 0.20 });
      b.add(b.box(0.06, 1.05, bodyD * 0.22), C.glass, { x: bodyX - bodyW / 2 - 0.02, y, z: bodyZ + sz * bodyD * 0.20 });
    }
  }
  // door
  b.add(b.box(1.05, 2.10, 0.10), C.door, { x: bodyX - bodyW * 0.18, y: 0.16 + 1.05, z: front + 0.03 });

  // roof over the body
  const top = H + 0.16;
  if (roofType === 'flat') {
    b.add(b.box(bodyW * 1.02, 0.16, bodyD * 1.02), C.trim, { x: bodyX, z: bodyZ, y: top });
    const t = 0.18;
    b.add(b.box(bodyW * 1.02, 0.42, t), C.trim, { x: bodyX, z: bodyZ + bodyD / 2, y: top + 0.24 });
    b.add(b.box(bodyW * 1.02, 0.42, t), C.trim, { x: bodyX, z: bodyZ - bodyD / 2, y: top + 0.24 });
    b.add(b.box(t, 0.42, bodyD * 1.02), C.trim, { x: bodyX + bodyW / 2, z: bodyZ, y: top + 0.24 });
    b.add(b.box(t, 0.42, bodyD * 1.02), C.trim, { x: bodyX - bodyW / 2, z: bodyZ, y: top + 0.24 });
  } else if (roofType === 'gable') {
    b.add(b.frustum(bodyW * 1.06, bodyD * 1.04, 0.10, bodyD * 1.04, 1.55), roof, { x: bodyX, z: bodyZ, y: top });
  } else if (roofType === 'hip') {
    b.add(b.frustum(bodyW * 1.10, bodyD * 1.08, 0.20, 0.20, 1.70), roof, { x: bodyX, z: bodyZ, y: top });
  } else if (roofType === 'stepped') {
    b.add(b.frustum(bodyW * 1.02, bodyD * 1.02, bodyW * 0.72, bodyD * 0.70, 1.15), roof, { x: bodyX, z: bodyZ, y: top });
    b.add(b.frustum(bodyW * 0.72, bodyD * 0.70, bodyW * 0.40, bodyD * 0.34, 0.85), roof, { x: bodyX, z: bodyZ, y: top + 1.15 });
  }

  if (chimney) b.add(b.box(0.60, 1.60, 0.60), C.wallAlt, { x: bodyX + bodyW * 0.26, y: top + 1.0, z: bodyZ - bodyD * 0.22 });

  if (terrace) {
    const ty = 0.16 + fh * (storeys - 1);
    b.add(b.box(bodyW * 0.94, 0.16, frontDepth), C.trim, { x: bodyX, y: ty, z: front + frontDepth / 2 });
    for (let i = -2; i <= 2; i++) {
      b.add(b.box(0.07, 0.85, 0.07), C.dark, { x: bodyX + i * bodyW * 0.20, y: ty + 0.50, z: front + frontDepth - 0.12 });
    }
    b.add(b.box(bodyW * 0.94, 0.07, 0.07), C.dark, { x: bodyX, y: ty + 0.92, z: front + frontDepth - 0.12 });
  }

  if (garage) {
    const gx = -W / 2 + gw / 2;
    b.add(b.box(gw, 2.7, bodyD * 0.8), wall, { x: gx, y: 1.51, z: bodyZ });
    b.add(b.frustum(gw * 1.04, bodyD * 0.84, gw * 0.96, bodyD * 0.7, 0.5), roof, { x: gx, y: 2.86, z: bodyZ });
    b.add(b.box(gw * 0.80, 2.05, 0.10), C.wallAlt, { x: gx, y: 1.20, z: bodyZ + bodyD * 0.4 + 0.02 });
  }

  if (portico) {
    const px = bodyX, pz = front + frontDepth / 2;
    b.add(b.box(bodyW * 0.5, 0.26, frontDepth), C.trim, { x: px, y: 3.1, z: pz });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.add(b.cyl(0.19, 0.23, 2.95, 8), C.trim, { x: px + sx * bodyW * 0.21, y: 0.16, z: pz + sz * frontDepth * 0.34 });
    }
  }
  return b.finish();
}

/* ---------------------------------------------------------------------- kit */

export function createPropKit(THREE) {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.68, metalness: 0.06, flatShading: true
  });

  const carGeoCache = new Map();
  const houseGeoCache = new Map();

  function carGeometry(key, colour) {
    const k = key + '|' + colour;
    if (!carGeoCache.has(k)) {
      const cfg = Object.assign({}, CAR_CFG[key], { colour });
      carGeoCache.set(k, buildCar(THREE, cfg));
    }
    return carGeoCache.get(k);
  }

  function vehicleGeometry(rank) {
    const r = RANKS[Math.max(0, Math.min(4, (rank | 0) - 1))];
    return carGeometry(r.car, r.carColor);
  }

  function urgentCarGeometry() { return carGeometry(URGENT.car, URGENT.carColor); }

  function houseGeometry(rank) {
    const i = Math.max(0, Math.min(4, (rank | 0) - 1));
    if (!houseGeoCache.has(i)) {
      const r = RANKS[i];
      houseGeoCache.set(i, houseShell(THREE, {
        W: r.houseW, D: r.houseD, storeys: r.storeys,
        wall: [C.wall, C.wallAlt, '#e6dcc6', '#d9cdb6', '#e9e2d2'][i],
        roof: [C.roofAlt, C.roofAlt, C.roof, C.roof, '#4c5157'][i],
        roofType: ['gable', 'flat', 'gable', 'hip', 'stepped'][i],
        garage: i >= 2 ? (i === 4 ? 'double' : 'single') : null,
        terrace: i >= 3,
        portico: i === 4,
        chimney: i >= 2
      }));
    }
    return houseGeoCache.get(i);
  }

  function mesh(geo, scale) {
    const m = new THREE.Mesh(geo, material);
    if (scale && scale !== 1) m.scale.setScalar(scale);
    m.castShadow = true;
    m.receiveShadow = true;
    m.matrixAutoUpdate = true;
    return m;
  }

  function place(obj, x, y, z, rotationY) {
    obj.position.set(x || 0, y || 0, z || 0);
    obj.rotation.set(0, rotationY || 0, 0);
    return obj;
  }

  return {
    RANKS,
    URGENT,
    material,
    vehicleGeometry,
    urgentCarGeometry,
    houseGeometry,
    vehicle: (o = {}) => mesh(vehicleGeometry(o.rank || 1), o.scale),
    urgentCar: (o = {}) => mesh(urgentCarGeometry(), o.scale),
    house: (o = {}) => mesh(houseGeometry(o.rank || 1), o.scale),
    place
  };
}
