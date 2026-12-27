/* city-map.js — what sits on top of the map: the speech bubbles over the
   workers, and the floor number that pops when a building is hovered.

   Both read the city through the interfaces city3d.js already publishes
   (window.__workers, window.__city3d) and never modify it. If those are not
   there, or THREE has not loaded, this file does nothing at all. */
(function () {
  'use strict';

  var has3D = function () { return !!(window.THREE && window.__city3d && window.__city3d.cam); };

  /* ======================================================================
     Bubbles
     One at a time, over a worker of the company that spoke, so the map reads
     as a conversation instead of a wall of labels. A line comes from chat.json
     when it is there; otherwise a waiting or blocked desk says its own state,
     because that is the only thing it has actually said.
     ====================================================================== */
  var BUB_GAP = 5200;       // a bubble lives this long
  var BUB_EVERY = 2600;     // then this long before the next one
  var queue = [], qIndex = 0, live = null, liveUntil = 0, nextAt = 0, layer = null;

  function makeLayer() {
    var stage = document.getElementById('stage');
    if (!stage) return null;
    var l = document.getElementById('bubbleLayer');
    if (!l) {
      l = document.createElement('div');
      l.id = 'bubbleLayer';
      stage.appendChild(l);
    }
    return l;
  }

  function pickQueue() {
    var out = [];
    fetch('chat.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('none'); return r.json(); })
      .then(function (j) {
        var msgs = (j && j.messages) || [];
        msgs.slice(-14).forEach(function (m) {
          if (m.kind === 'state') return;
          if (!m.text || String(m.text).length > 90) return;
          out.push({ company: m.company, who: m.who, text: m.text });
        });
        queue = out;
      })
      .catch(function () { queue = []; })
      .then(function () {
        if (queue.length) return;
        // nothing published yet: the two states that are worth a word
        fetch('state.json?t=' + Date.now(), { cache: 'no-store' })
          .then(function (r) { return r.json(); })
          .then(function (st) {
            (st.workers || []).forEach(function (w) {
              if (w.state === 'waiting') out.push({ company: w.company, who: w.role, text: 'Waiting on someone else.', kind: 'state' });
              if (w.state === 'blocked') out.push({ company: w.company, who: w.role, text: 'Blocked. Needs a decision.', kind: 'state' });
            });
            queue = out;
          })
          .catch(function () {});
      });
  }

  function findWorker(company) {
    if (!window.__workers) return null;
    var list;
    try { list = window.__workers(); } catch (e) { return null; }
    var best = null;
    for (var i = 0; i < list.length; i++) {
      if (list[i].company !== company) continue;
      if (best === null) best = list[i];
    }
    return best;
  }

  // A phone has one job: the city, full screen. A bubble over the map is a
  // desktop nicety - at 360 it covers a quarter of the map, and every line it
  // shows is also in the Chat panel, which is where a feed belongs. Nothing is
  // lost by not drawing it there.
  function phoneView() {
    return !!(window.matchMedia && window.matchMedia('(max-width: 700px)').matches);
  }

  function showBubble(item) {
    if (!layer || phoneView()) return;
    var w = findWorker(item.company);
    if (!w) return;
    var b = document.createElement('div');
    b.className = 'bub';
    b.innerHTML = '<b>' + String(item.who || '').replace(/[&<>]/g, '') + '</b>' +
      String(item.text).replace(/[&<>]/g, '');
    b.dataset.company = item.company;
    layer.appendChild(b);
    live = b;
    liveUntil = Date.now() + BUB_GAP;
    placeBubble();
  }

  function placeBubble() {
    if (!live) return;
    // place once per camera position, not on every tick: the bubble has to step around
    // the names, the names have to step around the bubble, and re-deciding both twenty
    // times a second is how you get a jitter instead of a layout
    var cam = window.CITY3D && window.CITY3D.camera;
    var camKey = cam ? [cam.position.x, cam.position.y, cam.position.z].map(function (v) { return v.toFixed(2); }).join(',') : '';
    if (live.__camKey === camKey && live.__placed) return;
    var w = findWorker(live.dataset.company);
    if (!w) { live.style.visibility = 'hidden'; return; }
    var stage = document.getElementById('stage');
    var r = stage.getBoundingClientRect();
    var bw = live.offsetWidth || 120, bh = live.offsetHeight || 28;
    // in the 3D view the worker coordinates are the 2D map's, which put the bubble
    // over the middle of the towers. Ask the renderer where the building actually is
    // and hang the bubble just above its roof, where there is open ground behind it.
    var p3 = window.CITY3D && window.CITY3D.buildingPoint ? window.CITY3D.buildingPoint(live.dataset.company) : null;
    var x, y;
    if (p3) {
      x = p3.x;
      // the building's own roof, but never lower than just above the town skyline:
      // over the towers is exactly what this bubble must not do
      y = Math.min(p3.y - 14, p3.skyline - 12);
    } else {
      x = w.x - r.left;
      y = w.y - r.top - 42;
    }
    x = Math.max(bw / 2 + 4, Math.min(r.width - bw / 2 - 4, x));
    y = Math.max(bh + 6, y);
    // step around the names: a bubble sitting on a label takes that building off the
    // map for as long as it is up, which is the same fault as a name in empty grass
    var boxes = (window.CITY3D && window.CITY3D.labelBoxes) ? window.CITY3D.labelBoxes() : [];
    var clashes = function (cx) {
      var l2 = cx - bw / 2, t2 = y - bh, r2 = l2 + bw;
      for (var i = 0; i < boxes.length; i++) {
        var q = boxes[i];
        if (l2 < q.x + q.w + 5 && r2 + 5 > q.x && t2 < q.y + q.h + 5 && y + 5 > q.y) return true;
      }
      return false;
    };
    if (clashes(x)) {
      var steps = [-(bw * 0.62), (bw * 0.62), -(bw * 1.25), (bw * 1.25)];
      for (var k = 0; k < steps.length; k++) {
        var nx = x + steps[k];
        if (nx - bw / 2 < 4 || nx + bw / 2 > r.width - 4) continue;
        if (!clashes(nx)) { x = nx; break; }
      }
    }
    live.style.transform = 'translate(' + Math.round(x - bw / 2) + 'px,' + Math.round(y - bh) + 'px)';
    live.style.visibility = 'visible';
    live.__camKey = camKey;
    live.__placed = true;
    // the names dodge the bubble's new position, once, then stop
    if (window.CITY3D && window.CITY3D.relayout) window.CITY3D.relayout();
  }

  function killBubble() {
    if (!live) return;
    var b = live; live = null;
    b.classList.add('is-out');
    setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 240);
  }

  function tick() {
    if (!layer) return;
    var hidden = layer.style.display === 'none';
    var now = Date.now();
    if (hidden) { if (live) killBubble(); return; }
    if (live) {
      if (now > liveUntil) { killBubble(); nextAt = now + BUB_EVERY; }
      else placeBubble();
      return;
    }
    if (now < nextAt || !queue.length) return;
    showBubble(queue[qIndex % queue.length]);
    qIndex++;
  }

  /* ======================================================================
     Floor numbers on hover
     A mouse is the only thing that can hover, so this is desktop only: on a
     phone a tap opens the interior sheet, which already lists the floors.
     ====================================================================== */
  var fine = window.__CITY_FORCE_HOVER ||
    (window.matchMedia && window.matchMedia('(hover:hover) and (pointer:fine)').matches);
  var boxes = null, raycaster = null, tip = null, lastHover = 0, stateCache = null, floorsBy = null;

  function collectBoxes() {
    if (!has3D()) return false;
    var scene = window.__city3d.scene;
    if (!scene) return false;
    var map = {};
    scene.traverse(function (o) {
      var id = o.userData && o.userData.building;
      if (!id) return;
      var b = new window.THREE.Box3().setFromObject(o);
      if (!isFinite(b.min.y) || !isFinite(b.max.y)) return;
      var cur = map[id];
      if (!cur) map[id] = b;
      else { cur.union(b); }
    });
    boxes = map;
    raycaster = new window.THREE.Raycaster();
    return Object.keys(boxes).length > 0;
  }

  function floorsFor(st) {
    var out = {};
    if (!st || !st.workers) return out;
    var n = {};
    st.workers.forEach(function (w) { n[w.company] = (n[w.company] || 0) + 1; });
    Object.keys(n).forEach(function (k) { out[k] = Math.max(1, Math.ceil(n[k] / 3)); });
    return out;
  }

  function namesFor(st) {
    var out = {};
    ((st && st.companies) || []).forEach(function (c) { out[c.id] = c.name; });
    return out;
  }

  function makeTip() {
    var stage = document.getElementById('stage');
    if (!stage) return null;
    var t = document.getElementById('floorTip');
    if (!t) {
      t = document.createElement('div');
      t.id = 'floorTip';
      stage.appendChild(t);
    }
    return t;
  }

  function onMove(e) {
    if (!tip || !boxes || !raycaster) return;
    var now = Date.now();
    if (now - lastHover < 60) return;
    lastHover = now;
    var canvas = document.getElementById('city');
    if (!canvas) return;
    var r = canvas.getBoundingClientRect();
    var ndc = new window.THREE.Vector2(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, window.__city3d.cam);
    var objs = [];
    window.__city3d.scene.traverse(function (o) {
      if (o.userData && o.userData.building && o.geometry) objs.push(o);
    });
    var hits = raycaster.intersectObjects(objs, false);
    if (!hits.length) { tip.classList.remove('is-on'); return; }
    var id = hits[0].object.userData.building;
    var box = boxes[id];
    var floors = (floorsBy && floorsBy[id]) || 1;
    var y = hits[0].point.y;
    var span = box ? (box.max.y - box.min.y) : 1;
    var f = box ? Math.floor(((y - box.min.y) / span) * floors) + 1 : 1;
    f = Math.max(1, Math.min(floors, f));
    var nm = (namesFor(stateCache)[id] || id).toUpperCase();
    tip.innerHTML = nm + ' <b>floor ' + f + '</b> <em>of ' + floors + '</em>';
    var sx = e.clientX - r.left, sy = e.clientY - r.top - 16;
    tip.style.left = Math.round(sx) + 'px';
    tip.style.top = Math.round(sy) + 'px';
    tip.classList.add('is-on');
  }

  function initHover() {
    if (!fine) return;
    tip = makeTip();
    var canvas = document.getElementById('city');
    if (!canvas || !tip) return;
    fetch('state.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (st) { stateCache = st; floorsBy = floorsFor(st); })
      .catch(function () {});
    var tries = 0;
    var wait = setInterval(function () {
      if (collectBoxes() || ++tries > 40) clearInterval(wait);
    }, 250);
    canvas.addEventListener('pointermove', onMove, { passive: true });
    canvas.addEventListener('pointerleave', function () { if (tip) tip.classList.remove('is-on'); });
  }

  /* ---- boot ------------------------------------------------------------- */
  function boot() {
    layer = makeLayer();
    pickQueue();
    setInterval(tick, 400);
    window.addEventListener('citysection', function () { if (live) killBubble(); });
    initHover();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
