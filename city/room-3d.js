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
      g.font = 'bold 30px ui-monospace, monospace';
      g.fillText(board.title, 26, 52);
      g.fillStyle = '#c05a44'; g.fillRect(26, 66, 150, 3);
      g.font = '26px ui-monospace, monospace';
      g.fillStyle = '#3a3122';
      for (var i = 0; i < board.lines.length; i++) {
        g.fillText(board.lines[i], 26, 110 + i * 42);
        g.fillStyle = ['#4f8a52', '#d99a1f', '#9a8264', '#c0392b'][i] || '#3a3122';
        g.fillRect(6, 92 + i * 42, 10, 10);
        g.fillStyle = '#3a3122';
      }
    }
    var t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
  }

  function build(room) {
    scene = new THREE.Scene();
    scene.background = new THREE.Color('#0e1120');
    scene.fog = new THREE.Fog(new THREE.Color('#0e1120'), 8, 26);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2f4a, 1.05));
    scene.add(new THREE.AmbientLight(0xfff0d6, 0.28));
    var warm = new THREE.PointLight(0xffe6b0, 0.5, 14);
    warm.position.set(room.w * 0.25, 2.2, room.d * 0.5);
    scene.add(warm);

    // floor: planks
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(room.w, room.d), mat('#8d5c2c'));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(room.w / 2, 0, room.d / 2);
    scene.add(floor);
    for (var px = 0; px < room.w; px += 0.6) {
      var line = new THREE.Mesh(new THREE.PlaneGeometry(0.04, room.d), mat('#7a4e24'));
      line.rotation.x = -Math.PI / 2;
      line.position.set(px, 0.002, room.d / 2);
      scene.add(line);
    }

    // walls
    var back = new THREE.Mesh(new THREE.BoxGeometry(room.w, room.h, 0.12), mat('#262a44'));
    back.position.set(room.w / 2, room.h / 2, 0);
    scene.add(back);
    var left = new THREE.Mesh(new THREE.BoxGeometry(0.12, room.h, room.d), mat('#31365a'));
    left.position.set(0, room.h / 2, room.d / 2);
    scene.add(left);
    var right = new THREE.Mesh(new THREE.BoxGeometry(0.12, room.h, room.d), mat('#31365a'));
    right.position.set(room.w, room.h / 2, room.d / 2);
    scene.add(right);
    var ceil = new THREE.Mesh(new THREE.PlaneGeometry(room.w, room.d), mat('#1b1e33'));
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(room.w / 2, room.h, room.d / 2);
    scene.add(ceil);

    // ceiling strips, the cold office light of the reference
    for (var lz = 1.6; lz < room.d; lz += 2.4) {
      var strip = new THREE.Mesh(new THREE.BoxGeometry(room.w * 0.55, 0.06, 0.16), new THREE.MeshBasicMaterial({ color: 0xfff6dc }));
      strip.position.set(room.w / 2, room.h - 0.06, lz);
      scene.add(strip);
      var lamp = new THREE.PointLight(0xfff2d0, 0.55, 9);
      lamp.position.set(room.w / 2, room.h - 0.4, lz);
      scene.add(lamp);
    }

    // desks, monitors, chairs
    room.desks.forEach(function (d, i) {
      var top = new THREE.Mesh(new THREE.BoxGeometry(d.w, 0.06, d.d), mat('#a8683a'));
      top.position.set(d.x, 0.74, d.z);
      scene.add(top);
      var legL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.74, d.d * 0.9), mat('#6b3f1c'));
      legL.position.set(d.x - d.w / 2 + 0.06, 0.37, d.z);
      scene.add(legL);
      var legR = legL.clone(); legR.position.x = d.x + d.w / 2 - 0.06; scene.add(legR);

      var crt = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.42, 0.44), mat('#c9c6b4'));
      crt.position.set(d.x, 0.98, d.z);
      scene.add(crt);
      var face = new THREE.Mesh(new THREE.PlaneGeometry(0.40, 0.30),
        new THREE.MeshBasicMaterial({ color: 0x6fe0c0 }));
      face.position.set(d.x, 0.99, d.z + (d.side ? -0.23 : 0.23));
      face.rotation.y = d.side ? Math.PI : 0;
      scene.add(face);
      var glow = new THREE.PointLight(0x4fd0b0, 0.22, 2.2);
      glow.position.set(d.x, 1.0, d.z);
      scene.add(glow);

      var seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.46), mat('#2b2f42'));
      var backrest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.5, 0.06), mat('#2b2f42'));
      var cz = d.z + (d.side ? -0.78 : 0.78);
      seat.position.set(d.x, 0.46, cz);
      backrest.position.set(d.x, 0.72, cz + (d.side ? -0.22 : 0.22));
      scene.add(seat, backrest);

      // the person at the desk, from state: role and state, nothing else
      var p = room.people[i];
      if (p) {
        var shirt = ['#c05a44', '#3f6fae', '#7a58a8', '#4f8a52', '#a87c1f', '#b5557f'][i % 6];
        var torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.22, 0.56, 8), mat(shirt));
        torso.position.set(d.x, 1.05, cz);
        var head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), mat('#e8b48c'));
        head.position.set(d.x, 1.44, cz);
        scene.add(torso, head);
        var tag = makeTag(p.role, p.state);
        tag.position.set(d.x, 1.72, cz);
        scene.add(tag);
      }
    });

    // shelves, plants, board
    room.shelves.forEach(function (s) {
      var sh = new THREE.Mesh(new THREE.BoxGeometry(0.8, s.h, 0.32), mat('#8a5326'));
      sh.position.set(s.x, s.h / 2, s.z);
      scene.add(sh);
    });
    room.props.forEach(function (pr) {
      if (pr.kind === 'plant') {
        var pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.4, 8), mat('#8a4b2a'));
        pot.position.set(pr.x, 0.2, pr.z);
        var bush = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 8), mat('#3f6b3a'));
        bush.position.set(pr.x, 0.95, pr.z);
        scene.add(pot, bush);
      } else if (pr.kind === 'board') {
        var bd = new THREE.Mesh(new THREE.BoxGeometry(pr.w, 1.5, 0.06), mat('#e9e2cf'));
        bd.position.set(pr.x, 1.75, pr.z);
        scene.add(bd);
        var face = new THREE.Mesh(new THREE.PlaneGeometry(pr.w * 0.94, 1.38),
          new THREE.MeshBasicMaterial({ map: boardTexture(room.board) }));
        face.position.set(pr.x, 1.75, pr.z - 0.035);
        face.rotation.y = Math.PI;
        scene.add(face);
      } else if (pr.kind === 'rug') {
        var rug = new THREE.Mesh(new THREE.PlaneGeometry(pr.w, pr.d), mat('#6d3a2c'));
        rug.rotation.x = -Math.PI / 2;
        rug.position.set(pr.x, 0.006, pr.z);
        scene.add(rug);
        var inner = new THREE.Mesh(new THREE.PlaneGeometry(pr.w * 0.86, pr.d * 0.84), mat('#8a4a36'));
        inner.rotation.x = -Math.PI / 2;
        inner.position.set(pr.x, 0.008, pr.z);
        scene.add(inner);
      } else if (pr.kind === 'cooler') {
        var body = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.0, 0.48), mat('#c9d3d8'));
        body.position.set(pr.x, 0.5, pr.z);
        var bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.42, 10), mat('#5aa0c8'));
        bottle.position.set(pr.x, 1.2, pr.z);
        scene.add(body, bottle);
      } else if (pr.kind === 'bin') {
        var bin = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.15, 0.42, 8), mat('#3a3f55'));
        bin.position.set(pr.x, 0.21, pr.z);
        scene.add(bin);
      }
    });

    // the hands, in the lower frame, the way the reference has them
    hands = new THREE.Group();
    [-1, 1].forEach(function (sgn) {
      var sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.145, 0.34), mat('#2c3040'));
      sleeve.position.set(sgn * 0.31, -0.34, -0.30);
      sleeve.rotation.x = -0.34; sleeve.rotation.z = sgn * 0.05;
      var wrist = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.095, 0.10), mat('#d9a479'));
      wrist.position.set(sgn * 0.305, -0.285, -0.50);
      var hand = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.075, 0.21), mat('#e8b48c'));
      hand.position.set(sgn * 0.30, -0.26, -0.60);
      hand.rotation.x = -0.16;
      var thumb = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.055, 0.10), mat('#e8b48c'));
      thumb.position.set(sgn * 0.222, -0.252, -0.585);
      hands.add(sleeve, wrist, hand, thumb);
      for (var f = 0; f < 4; f++) {
        var fin = new THREE.Mesh(new THREE.BoxGeometry(0.027, 0.045, 0.085), mat('#e8b48c'));
        fin.position.set(sgn * (0.30 - 0.048 + f * 0.032), -0.252, -0.735 + Math.abs(f - 1.5) * 0.006);
        fin.rotation.x = -0.26;
        hands.add(fin);
      }
    });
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
    sp.scale.set(1.5, 0.38, 1);
    return sp;
  }

  function hudFor(room) {
    var hud = document.createElement('div');
    hud.className = 'hud';
    var rows = room.people.map(function (p) {
      return '<div class="row"><i class="st-' + p.state + '"></i><span class="nm">' + p.role +
        '</span><span class="st">' + p.state + '</span></div>';
    }).join('');
    hud.innerHTML = '<h2>' + room.people.length + ' at work</h2>' + rows;
    return hud;
  }

  function start(room, hostEl) {
    host = hostEl;
    roomRef = room;
    if (!renderer) {
      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    }
    if (!scene || scene.userData.room !== room) {
      build(room);
      scene.userData.room = room;
      yaw = 0; pitch = -0.02;
      camera = new THREE.PerspectiveCamera(70, 1, 0.05, 60);
      camera.position.set(room.w / 2, eye, room.d - 2.0);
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
      hands.position.y -= Math.sin(t * 1.6) * 0.004;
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
