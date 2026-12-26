// The first-person view of the same room description. You stand in it at eye
// height, your hands are in front of you, and the HUD names who is at which desk.
(function () {
  var renderer = null, scene = null, camera = null, raf = 0, running = false;
  var yaw = 0, pitch = 0, keys = {}, host = null, roomRef = null, hands = null;
  var eye = 1.62, walk = 3.1;

  function mat(col, rough) {
    return new THREE.MeshLambertMaterial({ color: new THREE.Color(col) });
  }

  function boardTexture(board) {
    var c = document.createElement('canvas');
    c.width = 512; c.height = 320;
    var g = c.getContext('2d');
    g.fillStyle = '#e9e2cf'; g.fillRect(0, 0, 512, 320);
    g.fillStyle = '#c9c1ab'; g.fillRect(0, 300, 512, 20);
    if (board) {
      g.fillStyle = '#2a2118';
      g.font = 'bold 34px ui-monospace, monospace';
      g.fillText(board.title, 30, 56);
      g.fillStyle = '#c05a44'; g.fillRect(30, 70, 190, 3);
      var rows = board.rows || [];
      for (var i = 0; i < rows.length; i++) {
        var y = 128 + i * 46;
        g.fillStyle = rows[i].tone || '#3a3122';
        g.fillRect(30, y - 16, 14, 14);
        g.fillStyle = '#3a3122';
        g.font = '30px ui-monospace, monospace';
        g.fillText(rows[i].label, 58, y);
        g.font = 'bold 34px ui-monospace, monospace';
        g.fillStyle = '#1f1810';
        g.textAlign = 'right';
        g.fillText(rows[i].value, 482, y);
        g.textAlign = 'left';
      }
    }
    var t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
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
    var top = solid(bx(d.w, 0.055, d.d, '#b0723f')); top.position.y = 0.745; g.add(top);
    var trim = solid(bx(d.w + 0.02, 0.02, d.d + 0.02, '#8a5326')); trim.position.y = 0.705; g.add(trim);
    [-1, 1].forEach(function (sx) {
      [-1, 1].forEach(function (sz) {
        var leg = solid(bx(0.055, 0.72, 0.055, '#6b3f1c'));
        leg.position.set(sx * (d.w / 2 - 0.07), 0.36, sz * (d.d / 2 - 0.07));
        g.add(leg);
      });
    });
    var panel = solid(bx(d.w - 0.2, 0.32, 0.025, '#7d4a22'));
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

  function handsGroup() {
    var hands = new THREE.Group();
    [-1, 1].forEach(function (sgn) {
      var sleeve = solid(bx(0.145, 0.145, 0.34, '#2c3040'));
      sleeve.position.set(sgn * 0.31, -0.34, -0.30);
      sleeve.rotation.x = -0.34; sleeve.rotation.z = sgn * 0.05;
      var wrist = bx(0.10, 0.095, 0.10, '#d9a479');
      wrist.position.set(sgn * 0.305, -0.285, -0.50);
      var hand = bx(0.135, 0.075, 0.21, '#e8b48c');
      hand.position.set(sgn * 0.30, -0.26, -0.60);
      hand.rotation.x = -0.16;
      var thumb = bx(0.048, 0.055, 0.10, '#e8b48c');
      thumb.position.set(sgn * 0.222, -0.252, -0.585);
      hands.add(sleeve, wrist, hand, thumb);
      for (var f = 0; f < 4; f++) {
        var fin = bx(0.027, 0.045, 0.085, '#e8b48c');
        fin.position.set(sgn * (0.30 - 0.048 + f * 0.032), -0.252, -0.735 + Math.abs(f - 1.5) * 0.006);
        fin.rotation.x = -0.26;
        hands.add(fin);
      }
    });
    hands.traverse(function (o) { o.castShadow = false; o.receiveShadow = false; });
    return hands;
  }

  function build(room) {
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b0e18');
    scene.fog = new THREE.Fog(new THREE.Color('#0b0e18'), 11, 30);

    // light: a dim base so nothing is black, then real sources
    scene.add(new THREE.HemisphereLight(0x9fb4dd, 0x3a2a1a, 0.34));
    scene.add(new THREE.AmbientLight(0xffe9cc, 0.07));
    var win = new THREE.DirectionalLight(0xffd8a0, 1.85);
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
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(room.w, room.d), mat('#8d5c2c'));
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
    var back = solid(bx(room.w, room.h, 0.12, '#2a2f4a')); back.position.set(room.w / 2, room.h / 2, 0); scene.add(back);
    var left = solid(bx(0.12, room.h, room.d, '#343a5e')); left.position.set(0, room.h / 2, room.d / 2); scene.add(left);
    var right = solid(bx(0.12, room.h, room.d, '#343a5e')); right.position.set(room.w, room.h / 2, room.d / 2); scene.add(right);
    // the underside of the ceiling faces down, so a lit material would go black
    // up there. It is a plain lit surface on purpose, with the fittings below it.
    var ceil = new THREE.Mesh(new THREE.PlaneGeometry(room.w, room.d),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#a9a08c') }));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(room.w / 2, room.h, room.d / 2);
    scene.add(ceil);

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
      var pane = glow(0.02, 1.5, '#ffe6b0');
      pane.position.set(0.08, 1.55, w.z + w.w / 2);
      pane.rotation.y = Math.PI / 2;
      pane.scale.x = 1;
      scene.add(pane);
      var frame = solid(bx(0.06, 1.62, w.w + 0.12, '#1b1e33'));
      frame.position.set(0.07, 1.55, w.z + w.w / 2);
      scene.add(frame);
    });

    room.props.filter(function (p) { return p.kind === 'rug'; }).forEach(function (pr) {
      var rug = new THREE.Mesh(new THREE.PlaneGeometry(pr.w, pr.d), mat('#6d3a2c'));
      rug.rotation.x = -Math.PI / 2; rug.position.set(pr.x, 0.006, pr.z);
      rug.receiveShadow = true; scene.add(rug);
      var inner = new THREE.Mesh(new THREE.PlaneGeometry(pr.w * 0.88, pr.d * 0.86), mat('#8a4a36'));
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
      var ch = chairGroup(d.side, i % 2 ? '#33384f' : '#2b2f42');
      ch.position.set(d.x, 0, d.z + (d.side ? -0.78 : 0.78));
      ch.rotation.y = d.side ? Math.PI : 0;
      scene.add(ch);
      var deskFill = new THREE.PointLight(0xffe3bb, 0.9, 3.4, 2);
      deskFill.position.set(d.x, 1.85, d.z);
      scene.add(deskFill);
      var glowLight = new THREE.PointLight(0x6fe0c0, 0.45, 2.4, 2);
      glowLight.position.set(d.x, 1.15, d.z + (d.side ? -0.35 : 0.35));
      scene.add(glowLight);

      var p = room.people[i];
      if (p) {
        var shirt = ['#c05a44', '#3f6fae', '#7a58a8', '#4f8a52', '#a87c1f', '#b5557f'][i % 6];
        var cz = d.z + (d.side ? -0.78 : 0.78);
        var torso = solid(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.23, 0.58, 10), mat(shirt)));
        torso.position.set(d.x, 1.02, cz);
        var head = solid(new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), mat('#e8b48c')));
        head.position.set(d.x, 1.42, cz);
        var hair = solid(new THREE.Mesh(new THREE.SphereGeometry(0.128, 14, 12), mat(i % 3 ? '#2b2118' : '#5a3a22')));
        hair.scale.set(1, 0.72, 1);
        hair.position.set(d.x, 1.47, cz - (d.side ? 0.02 : -0.02));
        scene.add(torso, head, hair);
        var tag = makeTag(p.role, p.state);
        tag.position.set(d.x, 0.99, cz + (d.side ? -0.16 : 0.16));
        scene.add(tag);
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
      var bd = solid(bx(pr.w, 1.62, 0.05, '#8a7f6a'));
      bd.position.set(pr.x, 1.95, pr.z); bd.rotation.y = Math.PI; scene.add(bd);
      var face = new THREE.Mesh(new THREE.PlaneGeometry(pr.w * 0.95, 1.52),
        new THREE.MeshBasicMaterial({ map: boardTexture(room.board) }));
      face.position.set(pr.x, 1.95, pr.z + 0.035);
      scene.add(face);
    });

    hands = handsGroup();
    hands.scale.set(1.4, 1.4, 1.4);
    hands.rotation.x = 0.12;
    scene.add(hands);
  }

  function makeTag(role, state) {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    var g = c.getContext('2d');
    g.fillStyle = 'rgba(12,14,24,.82)'; g.fillRect(0, 0, 256, 64);
    g.strokeStyle = 'rgba(244,236,216,.35)'; g.strokeRect(1, 1, 254, 62);
    g.fillStyle = '#f4ecd8'; g.font = '22px ui-sans-serif, system-ui, sans-serif';
    g.fillText(role.slice(0, 18), 12, 28);
    g.fillStyle = '#9fd6b4'; g.font = '18px ui-sans-serif, system-ui, sans-serif';
    g.fillText(state, 12, 52);
    var tex = new THREE.CanvasTexture(c);
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sp.scale.set(0.98, 0.25, 1);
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
      renderer.toneMappingExposure = 1.4;
    }
    if (!scene || scene.userData.room !== room) {
      build(room);
      scene.userData.room = room;
      // a tall phone screen would otherwise frame the board and the wall and cut
      // the desks off the bottom, so portrait gets a narrower lens and a small
      // downward tilt that puts a desk and the person at it in the middle
      var portrait = (host.clientHeight || 1) > (host.clientWidth || 1) * 1.15;
      yaw = 0; pitch = portrait ? -0.19 : -0.02;
      camera = new THREE.PerspectiveCamera(portrait ? 57 : 70, 1, 0.05, 60);
      camera.position.set(room.w / 2, eye, room.d - (portrait ? 0.85 : 1.15));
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

  function loop() {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    var sp = walk * 0.016;
    var fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    var right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    if (keys.w || keys.ArrowUp) camera.position.addScaledVector(fwd, sp);
    if (keys.s || keys.ArrowDown) camera.position.addScaledVector(fwd, -sp);
    if (keys.a || keys.ArrowLeft) camera.position.addScaledVector(right, -sp);
    if (keys.d || keys.ArrowRight) camera.position.addScaledVector(right, sp);
    if (roomRef) {
      camera.position.x = Math.min(roomRef.w - 0.35, Math.max(0.35, camera.position.x));
      camera.position.z = Math.min(roomRef.d - 0.35, Math.max(0.35, camera.position.z));
    }
    camera.rotation.set(0, 0, 0);
    camera.rotateY(yaw);
    camera.rotateX(pitch);
    if (hands) {
      hands.position.copy(camera.position);
      hands.rotation.copy(camera.rotation);
      var t = performance.now() / 1000;
      hands.position.y -= 0.30 + Math.sin(t * 1.6) * 0.004;
    }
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

  window.ROOM_3D = { start: start, stop: stop };
})();
