// The first-person view of the same room description. You stand in it at eye
// height, your hands are in front of you, and the HUD names who is at which desk.
(function () {
  var renderer = null, scene = null, camera = null, raf = 0, running = false;
  var yaw = 0, pitch = 0, keys = {}, host = null, roomRef = null;
  var eye = 1.62, walk = 3.1;
  var hands = null, bob = 0, bobAmt = 0;
  var sitting = false, standFrom = null, standYaw = 0, standPitch = 0;

  function mat(col, rough) {
    return new THREE.MeshLambertMaterial({ color: new THREE.Color(col) });
  }

  // The wall screen. In the reference interiors the wall display is a dark,
  // glassy dashboard with a header bar and rows, not a whiteboard, and it hangs
  // in front of the glazing. Same live numbers, that look.
  function boardTexture(board) {
    var c = document.createElement('canvas');
    c.width = 512; c.height = 320;
    var g = c.getContext('2d');
    var grd = g.createLinearGradient(0, 0, 0, 320);
    grd.addColorStop(0, '#171d29'); grd.addColorStop(1, '#0d1118');
    g.fillStyle = grd; g.fillRect(0, 0, 512, 320);
    // faint scan grid so it reads as a screen, not a painted panel
    g.strokeStyle = 'rgba(120,160,200,0.07)'; g.lineWidth = 1;
    for (var gx = 0; gx < 512; gx += 32) { g.beginPath(); g.moveTo(gx, 0); g.lineTo(gx, 320); g.stroke(); }
    for (var gy = 0; gy < 320; gy += 32) { g.beginPath(); g.moveTo(0, gy); g.lineTo(512, gy); g.stroke(); }
    if (board) {
      // header bar
      g.fillStyle = '#1f2836'; g.fillRect(0, 0, 512, 56);
      g.fillStyle = '#6fd0c0'; g.fillRect(22, 22, 12, 12);
      g.fillStyle = '#e8eef6';
      g.font = 'bold 26px ui-monospace, monospace';
      g.fillText(board.title, 46, 40);
      g.fillStyle = 'rgba(120,160,200,0.5)';
      g.font = '17px ui-monospace, monospace';
      g.textAlign = 'right'; g.fillText('TODAY', 490, 38); g.textAlign = 'left';
      g.fillStyle = '#6fd0c0'; g.fillRect(0, 56, 512, 2);
      var rows = board.rows || [];
      for (var i = 0; i < rows.length; i++) {
        var y = 104 + i * 52;
        if (i) { g.fillStyle = 'rgba(120,160,200,0.12)'; g.fillRect(22, y - 40, 468, 1); }
        g.fillStyle = rows[i].tone || '#6fd0c0';
        g.fillRect(26, y - 17, 12, 12);
        g.fillStyle = '#c8d4e2';
        g.font = '26px ui-monospace, monospace';
        g.fillText(rows[i].label, 52, y);
        g.font = 'bold 32px ui-monospace, monospace';
        g.fillStyle = '#ffffff';
        g.textAlign = 'right';
        g.fillText(rows[i].value, 486, y);
        g.textAlign = 'left';
      }
    }
    var t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
  }

  // The view out. A dusk skyline behind the glass: gradient sky, water haze,
  // two bands of towers with lit windows. Nothing in it is data; it is there so
  // the room sits in the city instead of in a sealed box.
  function skylineTexture() {
    var c = document.createElement('canvas');
    c.width = 1024; c.height = 512;
    var g = c.getContext('2d');
    // daylight, to match the city outside: pale blue high, warm haze at the
    // horizon, no lit windows
    var sky = g.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0.00, '#7fb2da');
    sky.addColorStop(0.34, '#a9cbe4');
    sky.addColorStop(0.58, '#cfe0ea');
    sky.addColorStop(0.74, '#e8e2d2');
    sky.addColorStop(1.00, '#efe4cf');
    g.fillStyle = sky; g.fillRect(0, 0, 1024, 512);
    // far towers: pale haze
    var far = [[10,300],[70,268],[130,318],[196,286],[258,330],[318,300],[380,340],[446,306],[510,332],[572,296],[640,336],[706,310],[770,344],[840,302],[900,330],[960,296]];
    for (var i = 0; i < far.length; i++) {
      var x = far[i][0], top = far[i][1], w = 56 + (i % 3) * 10;
      g.fillStyle = 'rgba(178,196,214,0.75)';
      g.fillRect(x, top, w, 512 - top);
    }
    // near towers: daylight masses with glazing bands catching the sun
    var near = [[0,236,74],[92,206,62],[168,258,70],[252,190,58],[324,246,80],[418,214,64],[496,262,72],[582,200,60],[656,250,78],[748,222,66],[828,268,74],[916,208,64]];
    for (var j = 0; j < near.length; j++) {
      var nx = near[j][0], nt = near[j][1], nw = near[j][2];
      g.fillStyle = '#9aabbd';
      g.fillRect(nx, nt, nw, 512 - nt);
      g.fillStyle = 'rgba(120,140,162,0.85)';
      g.fillRect(nx, nt, 8, 512 - nt);
      for (var wy = nt + 12; wy < 470; wy += 18) {
        g.fillStyle = 'rgba(236,244,250,0.55)';
        g.fillRect(nx + 10, wy, nw - 16, 7);
      }
      // sunlit edge
      g.fillStyle = 'rgba(255,246,225,0.5)';
      g.fillRect(nx + nw - 4, nt, 4, 512 - nt);
    }
    // haze where the city meets the water
    var hz = g.createLinearGradient(0, 400, 0, 512);
    hz.addColorStop(0, 'rgba(238,232,214,0.0)'); hz.addColorStop(1, 'rgba(226,216,196,0.95)');
    g.fillStyle = hz; g.fillRect(0, 400, 1024, 112);
    var t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
  }

  // a soft contact shadow: a radial fade on a plane, so a person or a chair
  // touches the floor instead of hovering over it
  var contactTex = null;
  function contactShadow(x, z, r) {
    if (!contactTex) {
      var cc = document.createElement('canvas'); cc.width = cc.height = 64;
      var cg = cc.getContext('2d');
      var rg = cg.createRadialGradient(32, 32, 2, 32, 32, 31);
      rg.addColorStop(0, 'rgba(0,0,0,0.55)');
      rg.addColorStop(0.55, 'rgba(0,0,0,0.22)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      cg.fillStyle = rg; cg.fillRect(0, 0, 64, 64);
      contactTex = new THREE.CanvasTexture(cc);
    }
    var m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2),
      new THREE.MeshBasicMaterial({ map: contactTex, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.012, z);
    scene.add(m);
    return m;
  }

  function bx(w, h, d, col) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(col)); }
  function cy(rt, rb, h, seg, col) { return new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(col)); }
  function solid(m) { m.castShadow = true; m.receiveShadow = true; return m; }
  function glow(w, h, col) {
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col) }));
  }

  // one desk: top, trim, four legs, a modesty panel
  function deskGroup(d) {
    var g = new THREE.Group();
    var top = solid(bx(d.w, 0.055, d.d, '#ab8a63')); top.position.y = 0.745; g.add(top);
    var trim = solid(bx(d.w + 0.02, 0.02, d.d + 0.02, '#8a6c4c')); trim.position.y = 0.705; g.add(trim);
    [-1, 1].forEach(function (sx) {
      [-1, 1].forEach(function (sz) {
        var leg = solid(bx(0.055, 0.72, 0.055, '#6f5a41'));
        leg.position.set(sx * (d.w / 2 - 0.07), 0.36, sz * (d.d / 2 - 0.07));
        g.add(leg);
      });
    });
    var panel = solid(bx(d.w - 0.2, 0.32, 0.025, '#7d6449'));
    panel.position.set(0, 0.5, d.side ? -d.d / 2 + 0.12 : d.d / 2 - 0.12);
    g.add(panel);
    g.position.set(d.x, 0, d.z);
    return g;
  }

  // a CRT monitor on a swivel stand, screen lit, turned to face the person
  function monitorGroup(d, screenCol) {
    var g = new THREE.Group();
    var stand = solid(bx(0.26, 0.03, 0.20, '#c9c3b0')); stand.position.y = 0.78; g.add(stand);
    var neck = solid(bx(0.12, 0.10, 0.10, '#c9c3b0')); neck.position.y = 0.83; g.add(neck);
    var shell = solid(bx(0.50, 0.40, 0.38, '#cfc9b6')); shell.position.y = 1.04; g.add(shell);
    var bezel = solid(bx(0.46, 0.36, 0.02, '#ddd7c4')); bezel.position.set(0, 1.05, d.side ? -0.19 : 0.19); g.add(bezel);
    var face = glow(0.40, 0.30, screenCol);
    face.position.set(0, 1.05, d.side ? -0.205 : 0.205);
    face.rotation.y = d.side ? Math.PI : 0;
    g.add(face);
    var vent = solid(bx(0.30, 0.03, 0.02, '#b3ad9b')); vent.position.set(0, 0.90, d.side ? -0.19 : 0.19); g.add(vent);
    return g;
  }

  function keyboardGroup(d) {
    var g = new THREE.Group();
    var base = solid(bx(0.40, 0.022, 0.15, '#cfc8b4'));
    base.position.set(0, 0.785, d.side ? -0.33 : 0.33);
    g.add(base);
    for (var r = 0; r < 3; r++) {
      var row = bx(0.36, 0.008, 0.028, '#b7b0a0');
      row.position.set(0, 0.797, (d.side ? -0.33 : 0.33) + (r - 1) * 0.042);
      g.add(row);
    }
    return g;
  }

  // an office chair: seat, tilted back, gas lift, five-star base with wheels
  function chairGroup(side, fabric) {
    var g = new THREE.Group();
    var seat = solid(bx(0.46, 0.07, 0.44, fabric)); seat.position.y = 0.47; g.add(seat);
    var back = solid(bx(0.44, 0.50, 0.07, fabric));
    back.position.set(0, 0.72, side ? -0.20 : 0.20);
    back.rotation.x = side ? -0.12 : 0.12;
    g.add(back);
    var lift = solid(cy(0.035, 0.035, 0.38, 8, '#3a3f55')); lift.position.y = 0.28; g.add(lift);
    var hub = solid(cy(0.06, 0.07, 0.06, 8, '#2b2f42')); hub.position.y = 0.10; g.add(hub);
    for (var i = 0; i < 5; i++) {
      var a = (i / 5) * Math.PI * 2;
      var arm = solid(bx(0.26, 0.035, 0.05, '#2b2f42'));
      arm.position.set(Math.cos(a) * 0.13, 0.075, Math.sin(a) * 0.13);
      arm.rotation.y = -a;
      g.add(arm);
      var wheel = solid(cy(0.035, 0.035, 0.03, 8, '#1b1e33'));
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(Math.cos(a) * 0.25, 0.035, Math.sin(a) * 0.25);
      g.add(wheel);
    }
    return g;
  }

  // a bookshelf with actual books on the shelves
  function shelfGroup(s, bookInst) {
    var g = new THREE.Group();
    var carcass = solid(bx(0.8, s.h, 0.30, '#8a5326')); carcass.position.y = s.h / 2; g.add(carcass);
    var inner = solid(bx(0.70, s.h - 0.12, 0.24, '#5d3717')); inner.position.set(0, s.h / 2, 0.02); g.add(inner);
    var shelves = Math.max(3, Math.round(s.h / 0.5));
    for (var k = 1; k < shelves; k++) {
      var board = solid(bx(0.72, 0.03, 0.26, '#a8683a'));
      board.position.set(0, (k / shelves) * s.h, 0.02);
      g.add(board);
    }
    g.position.set(s.x, 0, s.z);
    return g;
  }

  // a plant with leaves rather than a cone
  function plantGroup(pr) {
    var g = new THREE.Group();
    var pot = solid(cy(0.20, 0.15, 0.34, 10, '#8a4b2a')); pot.position.y = 0.17; g.add(pot);
    var rim = solid(cy(0.21, 0.21, 0.04, 10, '#a05a33')); rim.position.y = 0.35; g.add(rim);
    for (var i = 0; i < 7; i++) {
      var a = (i / 7) * Math.PI * 2 + 0.3;
      var leaf = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), mat(i % 2 ? '#3f6b3a' : '#4f8043'));
      leaf.scale.set(0.55, 1.5, 0.55);
      leaf.position.set(Math.cos(a) * 0.12, 0.52 + (i % 3) * 0.12, Math.sin(a) * 0.12);
      leaf.rotation.set(Math.cos(a) * 0.4, a, Math.sin(a) * 0.4);
      solid(leaf);
      g.add(leaf);
    }
    g.position.set(pr.x, 0, pr.z);
    return g;
  }

  // a desk lamp that actually lights the desk under it
  function lampGroup(x, z, warm) {
    var g = new THREE.Group();
    var base = solid(cy(0.08, 0.09, 0.02, 10, '#2b2f42')); base.position.y = 0.775; g.add(base);
    var arm = solid(cy(0.012, 0.012, 0.34, 6, '#2b2f42')); arm.position.set(0, 0.94, 0); g.add(arm);
    var shade = solid(cy(0.05, 0.11, 0.12, 10, '#c9a227')); shade.position.set(0, 1.10, 0); g.add(shade);
    var bulb = glow(0.16, 0.16, '#ffe9b8');
    bulb.rotation.x = -Math.PI / 2; bulb.position.set(0, 1.03, 0);
    g.add(bulb);
    var light = new THREE.PointLight(0xffca70, warm, 3.4, 2);
    light.position.set(0, 1.02, 0);
    g.add(light);
    g.position.set(x, 0, z);
    return g;
  }

  // --- the lift, the stairs and the meeting table ----------------------------
  // The lift is set into the right wall with two sliding doors. The stairs climb
  // the same wall. The table sits on the open floor in front of them, and the
  // path from the doors to the chair is what the called figure walks.
  var liftRef = null, doors = [], lampMat = null, pathPts = null, seatPt = null;
  var seatChair = null, seatChairHome = null, seatChairTuck = null, chairSlide = 0;
  // the player's own hands, and the lift doors they push
  var reach = 0, userDoor = 0, atLift = false;
  var act = { on: false, phase: 'off', t: 0, i: 0, door: 0, idle: 0, next: 0, who: -1,
              fig: null, seated: null, tag: null, pos: null, target: null };

  function liftGroup(lf) {
    var g = new THREE.Group();
    var H = 2.44, dw = lf.d / 2 - 0.035, frameCol = '#6f5a41';
    var shaft = solid(bx(0.10, H, lf.d + 0.04, '#171a2a'));
    shaft.position.set(lf.x + lf.w / 2 + 0.02, H / 2, lf.z); g.add(shaft);
    var inner = new THREE.Mesh(new THREE.PlaneGeometry(lf.d - 0.1, H - 0.2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#3c4256') }));
    inner.position.set(lf.x - 0.02, H / 2, lf.z); inner.rotation.y = -Math.PI / 2; g.add(inner);
    [-1, 1].forEach(function (s) {
      var jamb = solid(bx(lf.w, H, 0.10, frameCol));
      jamb.position.set(lf.x, H / 2, lf.z + s * (lf.d / 2 + 0.03)); g.add(jamb);
    });
    var lintel = solid(bx(lf.w + 0.02, 0.16, lf.d + 0.16, frameCol));
    lintel.position.set(lf.x, H - 0.03, lf.z); g.add(lintel);
    // a lit strip over the doors: the thing that says lift rather than cupboard
    var strip = new THREE.Mesh(new THREE.PlaneGeometry(lf.d * 0.62, 0.07),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe7b0') }));
    strip.position.set(lf.x - lf.w / 2 - 0.005, H - 0.24, lf.z);
    strip.rotation.y = -Math.PI / 2; g.add(strip);
    var floorStrip = solid(bx(lf.w + 0.04, 0.02, lf.d + 0.06, '#b9c2cc'));
    floorStrip.position.set(lf.x, 0.012, lf.z); g.add(floorStrip);
    [-1, 1].forEach(function (s) {
      var door = solid(bx(0.07, H - 0.24, dw, '#98a1ad'));
      door.position.set(lf.x - lf.w / 2 + 0.07, (H - 0.24) / 2 + 0.01, lf.z + s * dw / 2);
      var seam = new THREE.Mesh(new THREE.PlaneGeometry(dw * 0.9, H - 0.36),
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#b3bbc4') }));
      seam.position.set(0.045, 0, 0); seam.rotation.y = Math.PI / 2; door.add(seam);
      g.add(door); doors.push({ mesh: door, side: s, base: lf.z + s * dw / 2, dw: dw });
    });
    // the call panel: a small plate with a lamp that lights while a call is running
    var plate = solid(bx(0.05, 0.20, 0.14, '#2b2f42'));
    plate.position.set(lf.x - lf.w / 2 + 0.02, 1.18, lf.z + lf.d / 2 + 0.14); g.add(plate);
    lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#6a5330') });
    var lamp = new THREE.Mesh(new THREE.CircleGeometry(0.045, 12), lampMat);
    lamp.position.set(lf.x - lf.w / 2 - 0.01, 1.18, lf.z + lf.d / 2 + 0.14);
    lamp.rotation.y = -Math.PI / 2; g.add(lamp);
    g.userData.lamp = lamp;
    return g;
  }

  function stairsGroup(st) {
    var g = new THREE.Group();
    var n = 9, rise = 0.158, run = st.d / n;
    for (var i = 0; i < n; i++) {
      var h = (i + 1) * rise;
      var step = solid(bx(st.w, h, run, i % 2 ? '#8a6c4c' : '#94765a'));
      step.position.set(st.x, h / 2, st.z + st.d / 2 - run / 2 - i * run);
      g.add(step);
      var nose = solid(bx(st.w + 0.02, 0.03, 0.04, '#a58a6a'));
      nose.position.set(st.x, h - 0.015, st.z + st.d / 2 - run - i * run + 0.02);
      g.add(nose);
    }
    // a handrail on the room side, rising with the flight
    var railTop = n * rise;
    var rail = solid(bx(0.045, 0.045, Math.hypot(st.d, railTop), '#8a6a1e'));
    rail.position.set(st.x - st.w / 2 + 0.04, railTop / 2 + 0.86, st.z);
    rail.rotation.x = -Math.atan2(railTop, st.d);
    g.add(rail);
    for (var b = 0; b <= 3; b++) {
      var bz = st.z + st.d / 2 - 0.12 - b * (st.d / 3.2);
      var bh = railTop * (1 - b / 3.4);
      var post = solid(bx(0.04, 0.9, 0.04, '#8a6a1e'));
      post.position.set(st.x - st.w / 2 + 0.04, bh + 0.42, bz);
      g.add(post);
    }
    return g;
  }

  function meetingGroup(mt, seat) {
    var g = new THREE.Group();
    var top = solid(bx(mt.w, 0.07, mt.d, '#a86b3c'));
    top.position.set(mt.x, 0.735, mt.z); g.add(top);
    var under = solid(bx(mt.w - 0.16, 0.05, mt.d - 0.14, '#8a5326'));
    under.position.set(mt.x, 0.70, mt.z); g.add(under);
    [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (c) {
      var leg = solid(bx(0.07, 0.70, 0.07, '#6b3f1c'));
      leg.position.set(mt.x + c[0] * (mt.w / 2 - 0.12), 0.35, mt.z + c[1] * (mt.d / 2 - 0.12));
      g.add(leg);
    });
    // four chairs; the near one is where the called figure sits
    var spots = [{ x: seat.x, z: seat.z, ry: Math.PI }];
    // the chair opposite the guest, unless the guest is sitting in it
    if (Math.abs((mt.z + mt.d / 2 + 0.34) - seat.z) > 0.5) spots.push({ x: mt.x, z: mt.z + mt.d / 2 + 0.34, ry: 0 });
    spots.push({ x: mt.x - mt.w / 2 - 0.36, z: mt.z, ry: -Math.PI / 2 });
    spots.push({ x: mt.x + mt.w / 2 + 0.36, z: mt.z, ry: Math.PI / 2 });
    spots.forEach(function (s2, i) {
      var ch = chairGroup(0, i === 0 ? '#3b4157' : '#2b2f42');
      ch.position.set(s2.x, 0, s2.z); ch.rotation.y = s2.ry; g.add(ch);
      if (i === 0) {
        // the guest's chair: tucked under the table when nobody is there, slid
        // out to meet him when he is called, and put back when he leaves
        seatChair = ch;
        seatChairHome = new THREE.Vector3(s2.x, 0, s2.z);
        seatChairTuck = new THREE.Vector3(mt.x - s2.x, 0, mt.z - s2.z).normalize().multiplyScalar(0.34);
        ch.position.copy(seatChairHome).add(seatChairTuck);
      }
    });
    var pad = new THREE.Mesh(new THREE.PlaneGeometry(mt.w + 1.5, mt.d + 1.5), mat('#7e6252'));
    pad.rotation.x = -Math.PI / 2; pad.position.set(mt.x, 0.005, mt.z); g.add(pad);
    return g;
  }


  // --- the glass meeting pod -------------------------------------------------
  // The same glass box the isometric draws: slim dark posts, a rail top and
  // bottom, and panes you can see the table through. The door is a gap in the
  // wall that faces the board, so the walk out of the lift ends at it.
  function podGroup(pd) {
    var g = new THREE.Group();
    var h = pd.h || 2.15;
    var x0 = pd.x - pd.w / 2, x1 = pd.x + pd.w / 2;
    var z0 = pd.z - pd.d / 2, z1 = pd.z + pd.d / 2;
    var frame = '#3f4756', rail = '#525b69';
    var glass = new THREE.MeshPhongMaterial({
      color: 0xc6dcea, transparent: true, opacity: 0.26, shininess: 100,
      specular: 0xffffff, side: THREE.DoubleSide, depthWrite: false
    });
    function pane(cx, cz, w, d, along) {
      var m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), glass);
      m.position.set(cx, 0.12 + d / 2, cz);
      if (along === 'z') m.rotation.y = Math.PI / 2;
      m.renderOrder = 3;
      g.add(m);
    }
    function post(px, pz, thin) {
      var m = solid(bx(thin ? 0.05 : 0.07, h, thin ? 0.07 : 0.07, frame));
      m.position.set(px, h / 2, pz); g.add(m);
    }
    function rail3(cx, cz, w, d, y) {
      var m = solid(bx(w, 0.07, d, rail));
      m.position.set(cx, y, cz); g.add(m);
    }
    post(x0, z0); post(x1, z0); post(x0, z1); post(x1, z1);
    var d = pd.door || {};
    // a wall running along x at a fixed z, with the door left out of it
    function wallX(z, tag) {
      var onThisWall = d.wall === tag;
      if (!onThisWall) {
        pane(pd.x, z, pd.w - 0.10, h - 0.24);
        rail3(pd.x, z, pd.w, 0.09, 0.09); rail3(pd.x, z, pd.w, 0.09, h);
        return;
      }
      pane((x0 + d.x0) / 2, z, d.x0 - x0, h - 0.24);
      pane((d.x1 + x1) / 2, z, x1 - d.x1, h - 0.24);
      rail3((x0 + d.x0) / 2, z, d.x0 - x0, 0.09, 0.09);
      rail3((d.x1 + x1) / 2, z, x1 - d.x1, 0.09, 0.09);
      rail3((x0 + d.x0) / 2, z, d.x0 - x0, 0.09, h);
      rail3((d.x1 + x1) / 2, z, x1 - d.x1, 0.09, h);
      var head = solid(bx(d.x1 - d.x0, 0.14, 0.08, rail));
      head.position.set((d.x0 + d.x1) / 2, h - 0.07, z); g.add(head);
      [d.x0, d.x1].forEach(function (sx) {
        var st = solid(bx(0.05, h, 0.08, frame)); st.position.set(sx, h / 2, z); g.add(st);
      });
    }
    wallX(z0, 'north');
    wallX(z1, 'south');
    // the two walls running along z
    [x0, x1].forEach(function (wxp) {
      pane(wxp, pd.z, pd.d - 0.10, h - 0.24, 'z');
      rail3(wxp, pd.z, 0.09, pd.d, 0.09);
      rail3(wxp, pd.z, 0.09, pd.d, h);
    });
    return g;
  }

  // the standing figure: the same torso and head as the people at the desks, with
  // legs and arms so it can walk
  function figureGroup(shirt, skin, hairCol) {
    var g = new THREE.Group();
    var legL = new THREE.Group(), legR = new THREE.Group();
    [[legL, -0.10], [legR, 0.10]].forEach(function (pair) {
      var lg = pair[0]; lg.position.set(pair[1], 0.74, 0);
      var leg = solid(bx(0.135, 0.70, 0.155, '#2f3448')); leg.position.y = -0.35; lg.add(leg);
      var shoe = solid(bx(0.15, 0.09, 0.25, '#1c1e2a')); shoe.position.set(0, -0.72, 0.05); lg.add(shoe);
      g.add(lg);
    });
    var armL = new THREE.Group(), armR = new THREE.Group();
    [[armL, -0.245], [armR, 0.245]].forEach(function (pair) {
      var ar = pair[0]; ar.position.set(pair[1], 1.42, 0);
      var arm = solid(bx(0.105, 0.58, 0.125, shirt)); arm.position.y = -0.29; ar.add(arm);
      var hand = bx(0.095, 0.10, 0.105, skin); hand.position.y = -0.62; ar.add(hand);
      g.add(ar);
    });
    var torso = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.225, 0.66, 12), mat(shirt)));
    torso.position.y = 1.06; g.add(torso);
    var neck = solid(cy(0.062, 0.062, 0.09, 8, skin)); neck.position.y = 1.41; g.add(neck);
    var head = solid(new THREE.Mesh(new THREE.SphereGeometry(0.128, 14, 12), mat(skin)));
    head.position.y = 1.56; g.add(head);
    var hair = solid(new THREE.Mesh(new THREE.SphereGeometry(0.131, 14, 12), mat(hairCol)));
    hair.scale.set(1, 0.72, 1); hair.position.set(0, 1.61, -0.012); g.add(hair);
    g.userData.parts = { legL: legL, legR: legR, armL: armL, armR: armR };
    return g;
  }

  // the same person sitting in the meeting chair
  function seatedFigure(shirt, skin, hairCol) {
    var g = new THREE.Group();
    var torso = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.225, 0.60, 12), mat(shirt)));
    torso.position.y = 0.96; g.add(torso);
    var lap = solid(bx(0.34, 0.16, 0.34, '#2f3448')); lap.position.set(0, 0.62, 0.16); g.add(lap);
    var neck = solid(cy(0.062, 0.062, 0.09, 8, skin)); neck.position.y = 1.29; g.add(neck);
    var head = solid(new THREE.Mesh(new THREE.SphereGeometry(0.128, 14, 12), mat(skin)));
    head.position.y = 1.44; g.add(head);
    var hair = solid(new THREE.Mesh(new THREE.SphereGeometry(0.131, 14, 12), mat(hairCol)));
    hair.scale.set(1, 0.72, 1); hair.position.set(0, 1.49, -0.012); g.add(hair);
    return g;
  }

  function build(room) {
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#a8c8e2');
    scene.fog = new THREE.Fog(new THREE.Color('#0b0e18'), 11, 30);

    // light: a dim base so nothing is black, then real sources
    scene.add(new THREE.HemisphereLight(0xdcecf8, 0x8d8578, 0.85));
    scene.add(new THREE.AmbientLight(0xfff3e2, 0.44));
    var win = new THREE.DirectionalLight(0xfffdf6, 1.95);
    win.position.set(-2.5, 3.4, room.d * 0.55);
    win.target.position.set(room.w * 0.55, 0, room.d * 0.55);
    win.castShadow = true;
    win.shadow.mapSize.set(1024, 1024);
    win.shadow.camera.left = -room.w; win.shadow.camera.right = room.w;
    win.shadow.camera.top = room.d; win.shadow.camera.bottom = -room.d;
    win.shadow.camera.near = 0.5; win.shadow.camera.far = 18;
    win.shadow.bias = -0.0016;
    scene.add(win, win.target);

    var ceilLights = [];
    for (var lz = 1.7; lz < room.d - 1.1; lz += 2.6) {
      var spot = new THREE.SpotLight(0xfff0cf, 4.4, 9.5, 1.02, 0.72, 1.4);
      spot.position.set(room.w / 2, room.h - 0.12, lz);
      spot.target.position.set(room.w / 2, 0, lz);
      if (ceilLights.length === 0) {
        spot.castShadow = true;
        spot.shadow.mapSize.set(1024, 1024);
        spot.shadow.bias = -0.0012;
      }
      scene.add(spot, spot.target);
      ceilLights.push(spot);
    }

    // floor: planks, shadow receiving
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(room.w, room.d), mat('#9a8164'));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(room.w / 2, 0, room.d / 2);
    floor.receiveShadow = true;
    scene.add(floor);
    for (var px = 0; px < room.w; px += 0.62) {
      var line = new THREE.Mesh(new THREE.PlaneGeometry(0.03, room.d), mat('#774923'));
      line.rotation.x = -Math.PI / 2;
      line.position.set(px, 0.003, room.d / 2);
      scene.add(line);
    }

    // walls, ceiling
    // The far wall is full-height glazing, as in every reference interior: a
    // low sill, glass, mullions, and the city beyond it. The wall screen hangs
    // just inside the glass.
    var sill = solid(bx(room.w, 0.34, 0.14, '#232a3e')); sill.position.set(room.w / 2, 0.17, 0.06); scene.add(sill);
    var head = solid(bx(room.w, 0.16, 0.14, '#232a3e')); head.position.set(room.w / 2, room.h - 0.08, 0.06); scene.add(head);
    var glass = new THREE.Mesh(new THREE.PlaneGeometry(room.w, room.h - 0.42),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#9dc3e0'), transparent: true, opacity: 0.10, side: THREE.DoubleSide }));
    glass.position.set(room.w / 2, 0.34 + (room.h - 0.42) / 2, 0.10);
    scene.add(glass);
    var mull = Math.max(3, Math.round(room.w / 1.15));
    for (var mi = 0; mi <= mull; mi++) {
      var mf = solid(bx(0.07, room.h - 0.34, 0.09, '#1b2133'));
      mf.position.set(room.w * mi / mull, 0.34 + (room.h - 0.34) / 2, 0.07);
      scene.add(mf);
    }
    var sky = new THREE.Mesh(new THREE.PlaneGeometry(room.w * 1.9, room.h * 1.35),
      new THREE.MeshBasicMaterial({ map: skylineTexture() }));
    sky.position.set(room.w / 2, room.h * 0.62, -3.2);
    scene.add(sky);
    // a strip of outside light spilling in along the glass line
    var spill = new THREE.PointLight(0xfff0d4, 0.75, 6.0, 2);
    spill.position.set(room.w / 2, 1.9, 0.9);
    scene.add(spill);
    // the camera stands against this wall, so at a grazing angle it was the
    // darkest third of the frame: a lighter surface, two wall lights, and two
    // framed panels give it something to be
    var left = solid(bx(0.12, room.h, room.d, '#a3a8b6'));
    // a wall seen edge-on from a metre away gets almost no light and reads as a
    // black void; a small self-lit floor under its own colour keeps it a wall
    left.material.emissive = new THREE.Color('#4a4f5c'); left.material.emissiveIntensity = 1; left.position.set(0, room.h / 2, room.d / 2); scene.add(left);
    [0.14, 0.46, 0.78].forEach(function (fz) {
      var wl = new THREE.PointLight(0xfff4e4, 0.85, 5.0, 2);
      wl.position.set(0.55, 2.05, room.d * fz);
      scene.add(wl);
      var sconce = glow(0.20, 0.10, '#ffe6b8');
      sconce.rotation.y = Math.PI / 2;
      sconce.position.set(0.075, 2.05, room.d * fz);
      scene.add(sconce);
    });
    [0.42, 0.60].forEach(function (fz, fi) {
      var frame = solid(bx(0.05, 0.62, 0.46, '#6f7787'));
      frame.position.set(0.055, 1.62, room.d * fz);
      scene.add(frame);
      var art = glow(0.40, 0.54, fi ? '#7f8fae' : '#b08a63');
      art.rotation.y = Math.PI / 2;
      art.position.set(0.085, 1.62, room.d * fz);
      scene.add(art);
    });
    var right = solid(bx(0.12, room.h, room.d, '#8b909e'));
    right.material.emissive = new THREE.Color('#3b404c'); right.material.emissiveIntensity = 1; right.position.set(room.w, room.h / 2, room.d / 2); scene.add(right);
    // the underside of the ceiling faces down, so a lit material would go black
    // up there. It is a plain lit surface on purpose, with the fittings below it.
    var ceil = new THREE.Mesh(new THREE.PlaneGeometry(room.w, room.d),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#cdc6b8') }));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(room.w / 2, room.h, room.d / 2);
    scene.add(ceil);
    // slat / trellis ceiling over the whole room, warm timber, with the light
    // strips set between the slats (references 2 and 4 both do exactly this)
    for (var sz = 0.30; sz < room.d - 0.1; sz += 0.34) {
      var slat = solid(bx(room.w, 0.10, 0.15, '#7a7268'));
      slat.position.set(room.w / 2, room.h - 0.07, sz);
      scene.add(slat);
    }
    // the ceiling light strips run the length of the room between the slats
    for (var ls = 0; ls < 2; ls++) {
      var strip2 = glow(room.w * 0.86, 0.05, '#ffeccd');
      strip2.rotation.x = Math.PI / 2;
      strip2.position.set(room.w / 2, room.h - 0.13, room.d * (0.3 + ls * 0.4));
      scene.add(strip2);
    }

    [0.3, 0.7].forEach(function (f) {
      var up = new THREE.PointLight(0xbfd0ff, 0.45, 6, 2);
      up.position.set(room.w / 2, room.h - 0.55, room.d * f);
      scene.add(up);
    });

    // the ceiling fittings that go with those lights
    for (var s2 = 0; s2 < ceilLights.length; s2++) {
      var strip = glow(room.w * 0.5, 0.16, '#efe4c4');
      strip.rotation.x = Math.PI / 2;
      strip.position.set(room.w / 2, room.h - 0.04, ceilLights[s2].position.z);
      scene.add(strip);
    }

    // window openings on the left wall, with light behind them
    room.props.filter(function (p) { return p.kind === 'window'; }).forEach(function (w) {
      // the frame is a box 0.06 thick; the lit pane has to sit in front of it or
      // the box swallows the glass and the "window" reads as a black slab
      var pane = glow(0.02, 1.44, '#cbdcea');
      pane.position.set(0.125, 1.55, w.z + w.w / 2);
      pane.rotation.y = Math.PI / 2;
      pane.scale.x = 1;
      scene.add(pane);
      var frame = solid(bx(0.06, 1.62, w.w + 0.12, '#7c8492'));
      frame.position.set(0.07, 1.55, w.z + w.w / 2);
      scene.add(frame);
    });

    // carpet zone under the desk cluster (reference 1: the desks sit on a rug
    // field, the walkways are hard floor)
    if (room.desks && room.desks.length) {
      var cx0 = Infinity, cx1 = -Infinity, cz0 = Infinity, cz1 = -Infinity;
      room.desks.forEach(function (d) {
        cx0 = Math.min(cx0, d.x - d.w / 2); cx1 = Math.max(cx1, d.x + d.w / 2);
        cz0 = Math.min(cz0, d.z - d.d / 2); cz1 = Math.max(cz1, d.z + d.d / 2);
      });
      var cw = Math.min(room.w - 0.4, cx1 - cx0 + 1.1), cd = Math.min(room.d - 0.6, cz1 - cz0 + 1.1);
      var carp = new THREE.Mesh(new THREE.PlaneGeometry(cw, cd), mat('#7d6d6b'));
      carp.rotation.x = -Math.PI / 2;
      carp.position.set((cx0 + cx1) / 2, 0.0045, (cz0 + cz1) / 2);
      carp.receiveShadow = true; scene.add(carp);
      var carpIn = new THREE.Mesh(new THREE.PlaneGeometry(cw * 0.94, cd * 0.92), mat('#8d7d7a'));
      carpIn.rotation.x = -Math.PI / 2;
      carpIn.position.set((cx0 + cx1) / 2, 0.0055, (cz0 + cz1) / 2);
      carpIn.receiveShadow = true; scene.add(carpIn);
    }

    room.props.filter(function (p) { return p.kind === 'rug'; }).forEach(function (pr) {
      var rug = new THREE.Mesh(new THREE.PlaneGeometry(pr.w, pr.d), mat('#7e6252'));
      rug.rotation.x = -Math.PI / 2; rug.position.set(pr.x, 0.006, pr.z);
      rug.receiveShadow = true; scene.add(rug);
      var inner = new THREE.Mesh(new THREE.PlaneGeometry(pr.w * 0.88, pr.d * 0.86), mat('#8f7462'));
      inner.rotation.x = -Math.PI / 2; inner.position.set(pr.x, 0.008, pr.z);
      inner.receiveShadow = true; scene.add(inner);
    });

    room.shelves.forEach(function (s) { scene.add(shelfGroup(s)); });
    room.props.filter(function (p) { return p.kind === 'plant'; }).forEach(function (pr) { scene.add(plantGroup(pr)); });

    // desks, chairs, machines, people
    var screenCols = ['#7fe6c4', '#8fd0ff', '#ffd98a'];
    room.desks.forEach(function (d, i) {
      scene.add(deskGroup(d));
      var mon = monitorGroup(d, screenCols[i % screenCols.length]);
      mon.position.set(d.x, 0, d.z);
      scene.add(mon);
      var kb = keyboardGroup(d);
      kb.position.set(d.x, 0, d.z);
      scene.add(kb);
      // the second screen, the mug and the papers: a desk in use, not a show
      // desk. The references are all cluttered desks.
      var lid = solid(bx(0.34, 0.024, 0.24, '#c8c2af'));
      lid.position.set(d.x + d.w * 0.29, 0.79, d.z + (d.side ? -0.06 : 0.06));
      lid.rotation.y = d.side ? 0.42 : -0.42;
      scene.add(lid);
      var lapScreen = glow(0.30, 0.20, screenCols[(i + 1) % 3]);
      lapScreen.position.set(d.x + d.w * 0.29, 0.90, d.z + (d.side ? -0.14 : 0.14));
      lapScreen.rotation.set(-0.30, d.side ? 0.42 : -0.42, 0);
      scene.add(lapScreen);
      var mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.038, 0.09, 10), mat('#e6e1d2'));
      mug.position.set(d.x - d.w * 0.33, 0.83, d.z + (d.side ? -0.16 : 0.16));
      mug.castShadow = true;
      scene.add(mug);
      var papers = solid(bx(0.22, 0.012, 0.30, '#efe9d8'));
      papers.position.set(d.x - d.w * 0.16, 0.777, d.z + (d.side ? -0.18 : 0.18));
      papers.rotation.y = 0.18;
      scene.add(papers);
      var ch = chairGroup(d.side, i % 2 ? '#33384f' : '#2b2f42');
      ch.position.set(d.x, 0, d.z + (d.side ? -0.78 : 0.78));
      ch.rotation.y = d.side ? Math.PI : 0;
      scene.add(ch);
      var deskFill = new THREE.PointLight(0xfff9ef, 0.5, 3.4, 2);
      deskFill.position.set(d.x, 1.85, d.z);
      scene.add(deskFill);
      var glowLight = new THREE.PointLight(0x6fe0c0, 0.45, 2.4, 2);
      glowLight.position.set(d.x, 1.15, d.z + (d.side ? -0.35 : 0.35));
      scene.add(glowLight);

      var p = room.people[i];
      if (p) {
        var shirt = ['#c05a44', '#3f6fae', '#7a58a8', '#4f8a52', '#a87c1f', '#b5557f'][i % 6];
        var hairCol = i % 3 ? '#2b2118' : '#5a3a22';
        p.shirtCol = shirt; p.hairCol = hairCol;
        var cz = d.z + (d.side ? -0.78 : 0.78);
        var torso = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.23, 0.58, 10), mat(shirt)));
        torso.position.set(d.x, 1.02, cz);
        var head = solid(new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), mat('#e8b48c')));
        head.position.set(d.x, 1.42, cz);
        var hair = solid(new THREE.Mesh(new THREE.SphereGeometry(0.128, 14, 12), mat(hairCol)));
        hair.scale.set(1, 0.72, 1);
        hair.position.set(d.x, 1.47, cz - (d.side ? 0.02 : -0.02));
        scene.add(torso, head, hair);
        contactShadow(d.x, cz, 0.42);
        var tag = makeTag(p.role, p.state);
        tag.position.set(d.x, 0.99, cz + (d.side ? -0.16 : 0.16));
        scene.add(tag);
        p.deskBody = [torso, head, hair];
        p.tag = tag;
        p.tagHome = tag.position.clone();
        p.seatZ = cz;
      }
    });

    room.props.filter(function (p) { return p.kind === 'cooler'; }).forEach(function (pr) {
      var body = solid(bx(0.46, 0.98, 0.46, '#c9d3d8'));
      body.position.set(pr.x, 0.49, pr.z); scene.add(body);
      var bottle = solid(cy(0.16, 0.16, 0.40, 12, '#5aa0c8'));
      bottle.position.set(pr.x, 1.18, pr.z); scene.add(bottle);
    });
    room.props.filter(function (p) { return p.kind === 'cabinet'; }).forEach(function (pr) {
      var cab = solid(bx(pr.w, 1.05, pr.d, '#8a5326'));
      cab.position.set(pr.x, 0.525, pr.z); scene.add(cab);
      var top = solid(bx(pr.w + 0.04, 0.04, pr.d + 0.04, '#a8683a'));
      top.position.set(pr.x, 1.07, pr.z); scene.add(top);
      for (var dr = 0; dr < 3; dr++) {
        var pull = solid(bx(0.03, 0.03, 0.16, '#c9a227'));
        pull.position.set(pr.x + (pr.x > room.w / 2 ? -pr.w / 2 : pr.w / 2), 0.85 - dr * 0.3, pr.z - pr.d / 2 + 0.3 + dr * 0.45);
        scene.add(pull);
      }
    });
    room.props.filter(function (p) { return p.kind === 'bin'; }).forEach(function (pr) {
      var bin = solid(cy(0.18, 0.15, 0.42, 10, '#3a3f55'));
      bin.position.set(pr.x, 0.21, pr.z); scene.add(bin);
    });

    // two desk lamps where the room has space, each with its own warm pool
    if (room.desks.length) {
      var d0 = room.desks[0], d1 = room.desks[room.desks.length - 1];
      scene.add(lampGroup(d0.x + d0.w / 2 - 0.16, d0.z - (d0.side ? -0.28 : 0.28), 2.6));
      scene.add(lampGroup(d1.x - d1.w / 2 + 0.16, d1.z - (d1.side ? -0.28 : 0.28), 2.2));
    }

    room.props.filter(function (p) { return p.kind === 'board'; }).forEach(function (pr) {
      // dark glass screen in a slim bezel, hung off the glazing line
      var bd = solid(bx(pr.w + 0.08, 1.70, 0.06, '#10151f'));
      bd.position.set(pr.x, 1.95, pr.z + 0.06); bd.rotation.y = Math.PI; scene.add(bd);
      var face = new THREE.Mesh(new THREE.PlaneGeometry(pr.w * 0.96, 1.56),
        new THREE.MeshBasicMaterial({ map: boardTexture(room.board) }));
      face.position.set(pr.x, 1.95, pr.z + 0.095);
      scene.add(face);
      // the screen's own glow so it lights the desks under it
      var bglow = new THREE.PointLight(0x9fd8ff, 0.35, 3.4, 2);
      bglow.position.set(pr.x, 1.95, pr.z + 0.6);
      scene.add(bglow);
    });

    doors = []; liftRef = null; pathPts = room.liftPath || null; seatPt = null;
    act.on = false; act.phase = 'off'; act.idle = 0; act.next = 0; act.who = -1;
    act.fig = null; act.seated = null; act.tag = null; act.door = 0;
    seatChair = null; seatChairHome = null; seatChairTuck = null; chairSlide = 0;
    room.props.filter(function (p) { return p.kind === 'lift'; }).forEach(function (lf) {
      liftRef = lf; scene.add(liftGroup(lf));
    });
    room.props.filter(function (p) { return p.kind === 'stairs'; }).forEach(function (st) {
      scene.add(stairsGroup(st));
    });
    room.props.filter(function (p) { return p.kind === 'pod'; }).forEach(function (pd) {
      scene.add(podGroup(pd));
    });
    room.props.filter(function (p) { return p.kind === 'meeting'; }).forEach(function (mt) {
      var seat = room.props.filter(function (p) { return p.kind === 'meetingseat'; })[0];
      seatPt = seat; scene.add(meetingGroup(mt, seat));
    });

  }


  // --- the call: doors part, the figure steps out and walks the path, and the
  // nameplate only says "in the meeting room" once it is actually sitting.
  function insideLift() { return new THREE.Vector3(liftRef.x - liftRef.w / 2 + 0.10, 0, liftRef.z); }
  function pt(o) { return new THREE.Vector3(o.x, 0, o.z); }

  function startCall(who) {
    if (act.on || !liftRef || !pathPts || !seatPt || !roomRef) return;
    var p = roomRef.people[who]; if (!p) return;
    act.on = true; act.who = who; act.phase = 'open'; act.door = 0; act.i = 0; act.t = 0;
    act.walkPhase = 0;
    act.pos = insideLift();
    act.bwd = pathPts.slice(0, -1).reverse().concat([{ x: insideLift().x, z: insideLift().z }]);
    act.fig = figureGroup(p.shirtCol || '#c05a44', '#e8b48c', p.hairCol || '#2b2118');
    act.fig.position.copy(act.pos);
    act.fig.rotation.y = Math.PI / 2;  // facing out of the doors, toward -x
    scene.add(act.fig);
    (p.deskBody || []).forEach(function (m) { m.visible = false; });
    if (p.tag) { p.tag.visible = true; p.tag.userData.setState('walking'); }
    if (lampMat) lampMat.color.set('#ffd98a');
  }

  function finishCall() {
    var p = roomRef && roomRef.people[act.who];
    if (act.fig) { scene.remove(act.fig); act.fig = null; }
    if (act.seated) { scene.remove(act.seated); act.seated = null; }
    if (p) {
      (p.deskBody || []).forEach(function (m) { m.visible = true; });
      if (p.tag) { p.tag.position.copy(p.tagHome); p.tag.userData.setState(p.state); }
    }
    act.on = false; act.phase = 'off'; act.door = 0; act.who = -1;
    if (lampMat) lampMat.color.set('#6a5330');
  }

  // the chair moves on its own clock, so it still goes back after the call has
  // ended and act.on is false again
  function stepChair(dt) {
    if (!seatChair || !seatChairTuck) return;
    var want = (act.on && act.phase !== 'close') ? 1 : 0;
    chairSlide += Math.max(-dt / 0.7, Math.min(dt / 0.7, want - chairSlide));
    seatChair.position.copy(seatChairHome).addScaledVector(seatChairTuck, 1 - chairSlide);
  }

  // the doors open for whoever is in front of them: a call, or the player's own
  // hands. One function positions them so the two never fight each other.
  function applyDoors() {
    var o = Math.max(act.door, userDoor);
    for (var dI = 0; dI < doors.length; dI++) {
      var dd = doors[dI];
      dd.mesh.position.z = dd.base + dd.side * o * dd.dw * 0.96;
    }
  }

  // your hands are not decoration. Walk up to the lift, they come up and push
  // the doors apart; step away, they drop and the doors close behind you.
  function stepReach(dt) {
    if (!liftRef || !camera) return;
    var face = liftRef.x - liftRef.w / 2;
    var ldx = camera.position.x - face, ldz = camera.position.z - liftRef.z;
    // in front of the doors, not behind them, and actually facing them: hands
    // that reach while you look the other way are worse than no hands
    var facing = 0;
    var flen = Math.sqrt(ldx * ldx + ldz * ldz) || 1;
    facing = ((-Math.sin(yaw)) * (-ldx) + (-Math.cos(yaw)) * (-ldz)) / flen;
    atLift = (ldx > -1.60 && ldx < 0.35 && Math.abs(ldz) < liftRef.d / 2 + 0.45 && facing > 0.25);
    var wantReach = atLift ? 1 : 0;
    reach += Math.max(-dt / 0.28, Math.min(dt / 0.28, wantReach - reach));
    var wantDoor = (atLift && reach > 0.55) ? 1 : 0;
    userDoor += Math.max(-dt / 0.55, Math.min(dt / 0.55, wantDoor - userDoor));
    applyDoors();
  }

  function stepCall(dt) {
    stepChair(dt);
    if (!liftRef || !pathPts || !seatPt || !roomRef || !roomRef.people.length) return;
    // nobody is summoned by a timer: a call happens when the page asks for one
    if (!act.on) return;
    var p = roomRef.people[act.who], speed = 1.5;
    // the doors track the state of the call, not the clock
    var want = (act.phase === 'open' || act.phase === 'out') ? 1 : (act.phase === 'close' || act.phase === 'in') ? 0 : 1;
    act.door += Math.max(-dt / 0.9, Math.min(dt / 0.9, want - act.door));
    applyDoors();

    if (act.phase === 'open') {
      if (act.door >= 1) { act.phase = 'out'; act.i = 0; act.target = pt(pathPts[0]); }
      return;
    }
    if (act.phase === 'out' || act.phase === 'walk' || act.phase === 'back') {
      var stepLen = speed * dt;
      var dist = act.pos.distanceTo(act.target);
      if (dist <= stepLen) { act.pos.copy(act.target); act.i++; arrive(); }
      else { act.pos.addScaledVector(act.target.clone().sub(act.pos).normalize(), stepLen); }
      var dir = act.target.clone().sub(act.pos);
      if (dir.lengthSq() > 1e-5) act.fig.rotation.y = Math.atan2(dir.x, dir.z);
      act.fig.position.set(act.pos.x, 0, act.pos.z);
      act.walkPhase += dt * 9.0;
      var pa = act.fig.userData.parts, sw = Math.sin(act.walkPhase);
      pa.legL.rotation.x = sw * 0.62; pa.legR.rotation.x = -sw * 0.62;
      pa.armL.rotation.x = -sw * 0.5; pa.armR.rotation.x = sw * 0.5;
      act.fig.position.y = Math.abs(sw) * 0.02;
      if (p && p.tag) p.tag.position.set(act.pos.x, 1.95, act.pos.z);
      return;
    }
    if (act.phase === 'sit') {
      act.t += dt;
      if (act.t > 0.35) {
        scene.remove(act.fig); act.fig = null;
        act.seated = seatedFigure(p.shirtCol || '#c05a44', '#e8b48c', p.hairCol || '#2b2118');
        act.seated.position.set(seatPt.x, 0, seatPt.z);
        act.seated.rotation.y = 0;  // facing the table and the room
        scene.add(act.seated);
        if (p.tag) { p.tag.position.set(seatPt.x, 1.66, seatPt.z); p.tag.userData.setState('in the meeting room'); }
        act.phase = 'seated'; act.t = 0;
      }
      return;
    }
    if (act.phase === 'seated') {
      // a meeting ends when it is dismissed, not on a timer
      act.t += dt;
      if (act.leave) {
        act.leave = false;
        scene.remove(act.seated); act.seated = null;
        act.fig = figureGroup(p.shirtCol || '#c05a44', '#e8b48c', p.hairCol || '#2b2118');
        act.fig.position.set(seatPt.x, 0, seatPt.z);
        scene.add(act.fig);
        if (p.tag) p.tag.userData.setState('walking');
        act.phase = 'back'; act.i = 0; act.target = pt(act.bwd[0]);
      }
      return;
    }
    if (act.phase === 'in') { act.phase = 'close'; return; }
    if (act.phase === 'close') {
      if (act.door <= 0.01) finishCall();
      return;
    }
  }

  function arrive() {
    if (act.phase === 'out' || act.phase === 'walk') {
      if (act.i >= pathPts.length) { act.phase = 'sit'; act.t = 0; }
      else { act.target = pt(pathPts[act.i]); act.phase = 'walk'; }
    } else if (act.phase === 'back') {
      if (act.i >= act.bwd.length) { act.phase = 'in'; }
      else { act.target = pt(act.bwd[act.i]); }
    }
  }

  // Your hands: the backs of two hands and the top of the forearms, built in a
  // local frame where +z runs toward the fingertips, then placed low and tipped
  // into the room. They are only on screen while he is walking - a hand that is
  // wrong draws the eye every frame it is there, a hand that appears when you
  // move reads as intentional.
  function handsGroup() {
    var g = new THREE.Group();
    var SKIN = '#e8b48c', DARK = '#cf9c74', SLEEVE = '#22263a', CUFF = '#2b2f42';
    function skinMat(c) {
      var m = new THREE.MeshLambertMaterial({ color: new THREE.Color(c || SKIN) });
      m.emissive = new THREE.Color('#2e2118');
      return m;
    }
    function box(w, h, d, m) { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); }

    [-1, 1].forEach(function (sgn) {
      var hand = new THREE.Group();
      var forearm = box(0.094, 0.094, 0.26, mat(SLEEVE)); forearm.position.set(0, 0, -0.17);
      var cuff = box(0.086, 0.086, 0.045, mat(CUFF)); cuff.position.set(0, 0, -0.035);
      var wrist = box(0.068, 0.056, 0.062, skinMat()); wrist.position.set(0, 0.002, 0.020);
      var palm = box(0.080, 0.040, 0.100, skinMat()); palm.position.set(0, 0, 0.100);
      var knuck = box(0.078, 0.044, 0.020, skinMat()); knuck.position.set(0, 0.001, 0.158);
      hand.add(forearm, cuff, wrist, palm, knuck);
      var fx = [-0.0268, -0.0090, 0.0090, 0.0268];
      var fl = [0.040, 0.047, 0.044, 0.034];
      for (var i = 0; i < 4; i++) {
        var f = box(0.0176, 0.030, fl[i], skinMat(DARK));
        f.position.set(fx[i], 0.001, 0.170 + fl[i] / 2);
        f.rotation.x = -0.16;
        f.rotation.y = (i - 1.5) * -0.055;
        hand.add(f);
      }
      var thumb = box(0.027, 0.030, 0.070, skinMat());
      thumb.position.set(-sgn * 0.058, -0.004, 0.108);
      thumb.rotation.y = -sgn * 0.62;
      thumb.rotation.x = -0.16;
      hand.add(thumb);
      var shade = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.20),
        new THREE.MeshBasicMaterial({ color: new THREE.Color('#120c08'), transparent: true, opacity: 0.32 }));
      shade.rotation.x = -Math.PI / 2;
      shade.position.set(0, -0.028, 0.115);
      hand.add(shade);
      hand.position.set(sgn * 0.232, -0.318, -0.34);
      hand.rotation.y = Math.PI + sgn * 0.30;
      hand.rotation.x = -0.17;
      hand.rotation.z = sgn * -0.06;
      if (sgn > 0) hand.position.y = -0.326;
      hand.traverse(function (o) { o.castShadow = false; o.receiveShadow = false; });
      g.add(hand);
    });
    g.scale.set(0.88, 0.88, 0.88);
    return g;
  }

  function makeTag(role, state) {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    var tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 4;
    function paint(st) {
      var g = c.getContext('2d');
      g.clearRect(0, 0, 256, 64);
      g.fillStyle = 'rgba(12,14,24,.82)'; g.fillRect(0, 0, 256, 64);
      g.strokeStyle = 'rgba(244,236,216,.35)'; g.strokeRect(1, 1, 254, 62);
      g.fillStyle = '#f4ecd8'; g.font = '22px ui-sans-serif, system-ui, sans-serif';
      g.fillText(role.slice(0, 18), 12, 28);
      g.fillStyle = '#9fd6b4'; g.font = '18px ui-sans-serif, system-ui, sans-serif';
      g.fillText(st, 12, 52);
      tex.needsUpdate = true;
    }
    paint(state);
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sp.scale.set(0.98, 0.25, 1);
    sp.userData.setState = paint;
    return sp;
  }

  function hudFor(room) {
    var hud = document.createElement('div');
    hud.className = 'hud';
    var rows = room.people.map(function (p) {
      return '<div class="row"><i class="st-' + p.state + '"></i><span class="nm">' + p.role +
        '</span><span class="st">' + p.state + '</span></div>';
    }).join('');
    hud.innerHTML = '<button class="hudToggle" type="button"><h2>' + room.people.length +
      ' at work</h2><span>' + (document.documentElement.clientWidth < 520 ? '+' : '\u2013') + '</span></button>' +
      '<div class="hudRows">' + rows + '</div>';
    if (document.documentElement.clientWidth < 520) hud.classList.add('is-folded');
    var t = hud.querySelector('.hudToggle');
    t.addEventListener('click', function () {
      hud.classList.toggle('is-folded');
      t.querySelector('span').textContent = hud.classList.contains('is-folded') ? '+' : '\u2013';
    });
    return hud;
  }

  function start(room, hostEl) {
    host = hostEl;
    roomRef = room;
    if (!renderer) {
      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.25;
    }
    if (!scene || scene.userData.room !== room) {
      build(room);
      scene.userData.room = room;
      // a tall phone screen would otherwise frame the board and the wall and cut
      // the desks off the bottom, so portrait gets a narrower lens and a small
      // downward tilt that puts a desk and the person at it in the middle
      var portrait = (host.clientHeight || 1) > (host.clientWidth || 1) * 1.15;
      // stand in the back-left corner, pulled back, and look across the desks to
      // the board so the lift and the stairs along the right wall are in frame
      var cx = portrait ? 1.15 : 1.15, cz = room.d - 0.50;
      var ax = room.w * (portrait ? 0.62 : 0.56), az = 1.2;
      yaw = Math.atan2(-(ax - cx), -(az - cz));
      pitch = portrait ? -0.13 : -0.035;
      camera = new THREE.PerspectiveCamera(portrait ? 62 : 76, 1, 0.05, 60);
      // stand tall enough to see over the nearest monitor instead of into it:
      // at desk height the closest screen filled the bottom third of the frame
      camera.position.set(cx, portrait ? eye : 1.92, cz);
    }
    window.__act = act;
    window.__room3d = {
      call: function (i) { startCall(typeof i === 'number' ? i : 0); },
      step: function (n) { for (var k = 0; k < (n || 1); k++) stepCall(0.05); }
    };
    if (!hands) {
      hands = handsGroup();
      hands.frustumCulled = false;
      scene.add(hands);
    }
    host.innerHTML = '';
    host.appendChild(renderer.domElement);
    host.appendChild(hudFor(room));
    resize();
    if (!running) { running = true; loop(); }
  }

  function resize() {
    if (!renderer || !host) return;
    var w = host.clientWidth || 1, h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  function stop() { running = false; if (raf) cancelAnimationFrame(raf); }

  var lastT = 0;
  function loop() {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    var nowT = performance.now();
    // the cap is what keeps the room's clock honest: at 0.05 a 20 fps machine ran
    // the scene at quarter speed and the guest's walk took minutes to arrive
    var dt = lastT ? Math.min(0.12, (nowT - lastT) / 1000) : 0.016;
    lastT = nowT;
    stepCall(dt);
    var sp = walk * 0.016;
    var fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    var right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    var wantsMove = keys.w || keys.s || keys.a || keys.d ||
                    keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight;
    if (sitting && wantsMove) stand();
    if (!sitting) {
    if (keys.w || keys.ArrowUp) camera.position.addScaledVector(fwd, sp);
    if (keys.s || keys.ArrowDown) camera.position.addScaledVector(fwd, -sp);
    if (keys.a || keys.ArrowLeft) camera.position.addScaledVector(right, -sp);
    if (keys.d || keys.ArrowRight) camera.position.addScaledVector(right, sp);
    }
    if (!sitting && roomRef) {
      camera.position.x = Math.min(roomRef.w - 0.35, Math.max(0.35, camera.position.x));
      camera.position.z = Math.min(roomRef.d - 0.35, Math.max(0.35, camera.position.z));
    }
    camera.rotation.set(0, 0, 0);
    camera.rotateY(yaw);
    camera.rotateX(pitch);
    // a nameplate a metre from the eye filled half the frame and read as a
    // billboard on the floor. It fades out as it gets close and shrinks a little,
    // so a label never beats the object it names.
    // one name at a time, for the person you are actually looking at. Nine
    // floating plates at once is a spreadsheet, not a place; the tag you keep is
    // the one nearest the middle of the view, and the guest you called wins the
    // tie while they are walking.
    if (roomRef && roomRef.people) {
      var shown = null, bestScore = -1;
      roomRef.people.forEach(function (p, pi) {
        if (!p.tag) return;
        p.tag.visible = false;
        // judge "looked at" by the head, not by the plate: the plate sits at
        // desk height and is hidden behind the desk the moment you look down at
        // someone, so a plate-centred test never fires
        var head = new THREE.Vector3(p.tag.position.x, 1.42, p.tag.position.z);
        var d = camera.position.distanceTo(head);
        if (d < 1.2 || d > 8.5) return;
        var v = head.project(camera);
        if (v.z > 1 || v.z < -1) return;
        if (Math.abs(v.x) > 0.42 || v.y > 0.34 || v.y < -0.62) return;
        var off = Math.sqrt(v.x * v.x + v.y * v.y);
        var score = (1 - off / 0.7) + ((act.on && act.who === pi) ? 0.9 : 0);
        if (score > bestScore) { bestScore = score; shown = p; }
      });
      if (shown) {
        var sd = camera.position.distanceTo(shown.tag.position);
        var sc3 = Math.max(0.3, Math.min(1, sd / 2.6));
        shown.tag.visible = true;
        shown.tag.scale.set(0.98 * sc3, 0.25 * sc3, 1);
        if (shown.tag.material) shown.tag.material.opacity = Math.min(1, Math.max(0.45, (7.5 - sd) / 2.5));
      }
    }
    if (hands) {
      var moving = keys.w || keys.s || keys.a || keys.d ||
                   keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight;
      bob += dt * (moving ? 8.2 : 1.5);
      bobAmt += ((moving ? 1 : 0) - bobAmt) * Math.min(1, dt * 6);
      hands.visible = !sitting && (bobAmt > 0.06 || reach > 0.03);
      hands.position.copy(camera.position);
      hands.quaternion.copy(camera.quaternion);
      var stepY = Math.sin(bob) * (0.004 + 0.016 * bobAmt);
      var swayX = Math.sin(bob * 0.5) * (0.002 + 0.010 * bobAmt);
      hands.translateX(swayX);
      hands.translateY(stepY);
      hands.rotateZ(Math.sin(bob * 0.5) * (0.004 + 0.016 * bobAmt));
      hands.rotateX(Math.cos(bob) * 0.010 * bobAmt);
      if (reach > 0.001) {
        // the push: both hands come up to the doors and forward into them.
        // No rotation here - tipping the whole group about the camera swings the
        // hands down and back toward the lens, out of the bottom of the frame.
        hands.translateY(0.20 * reach);
        hands.translateZ(0.19 * reach);
      }
    }
    stepReach(dt);
    renderer.render(scene, camera);
  }

  window.addEventListener('keydown', function (e) { keys[e.key] = true; });
  window.addEventListener('keyup', function (e) { keys[e.key] = false; });

  var dragging = false, lx = 0, ly = 0;
  document.addEventListener('pointerdown', function (e) {
    if (!running || !host || !host.contains(e.target)) return;
    dragging = true; lx = e.clientX; ly = e.clientY;
  });
  document.addEventListener('pointermove', function (e) {
    if (!dragging) return;
    yaw -= (e.clientX - lx) * 0.004;
    pitch = Math.max(-0.9, Math.min(0.9, pitch - (e.clientY - ly) * 0.003));
    lx = e.clientX; ly = e.clientY;
  });
  document.addEventListener('pointerup', function () { dragging = false; });

  // --- sitting in the meeting: the camera goes to the far side of the table,
  // down to a seated eye height, looking back across it into the room
  function seatSpot() {
    var table = (roomRef && roomRef.props || []).filter(function (pr) { return pr.kind === 'meeting'; })[0];
    if (!table) return null;
    return { x: table.x, z: table.z + 0.74, tx: table.x, tz: table.z - 1.2 };
  }
  function sit() {
    if (sitting || !camera) return false;
    var st = seatSpot();
    if (!st) return false;
    standFrom = camera.position.clone();
    standYaw = yaw; standPitch = pitch;
    sitting = true;
    camera.position.set(st.x, 1.26, st.z);
    yaw = Math.atan2(-(st.tx - st.x), -(st.tz - st.z));
    pitch = -0.06;
    if (hands) hands.visible = false;
    return true;
  }
  function stand() {
    if (!sitting) return false;
    sitting = false;
    if (standFrom) camera.position.copy(standFrom);
    yaw = standYaw; pitch = standPitch;
    return true;
  }

  window.ROOM_3D = {
    start: start, stop: stop,
    call: function (i) { startCall(typeof i === 'number' ? i : 0); },
    sit: sit, stand: stand,
    isSitting: function () { return sitting; },
    dismiss: function () { if (act && act.phase === 'seated') { act.leave = true; return true; } return false; },
    chair: function () { return seatChair ? { x: seatChair.position.x, z: seatChair.position.z, slide: chairSlide } : null; },
    reach: function () { return { reach: reach, door: userDoor, atLift: atLift, x: camera ? camera.position.x : 0, z: camera ? camera.position.z : 0, yaw: yaw }; },
    inMeeting: function () { return !!(act && act.on); },
    guestSeated: function () { return !!(act && act.phase === 'seated'); }
  };
})();
