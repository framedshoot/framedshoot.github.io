// One interior, described once. Both views read this and nothing else, so the
// 2D isometric room and the first-person room cannot drift apart.
// Everything about people comes from state.json: role and state, nothing invented.
(function () {
  var COMPANY = null, STATE = null;

  var DESK_W = 1.9, DESK_D = 0.85, AISLE = 1.5, WALL_GAP = 1.2;

  function layout(n) {
    // desks in pairs facing each other across a desk-line, as in the reference
    var cols = n <= 2 ? 1 : (n <= 6 ? 2 : 3);
    var rows = Math.ceil(n / cols);
    var roomW = WALL_GAP * 1.6 + cols * (DESK_W * 2 + 0.7) + (cols - 1) * 0.9;
    var roomD = WALL_GAP * 1.6 + rows * (DESK_D * 2 + AISLE) + (rows - 1) * 0.8;
    return { cols: cols, rows: rows, w: Math.min(11, Math.max(8, roomW)), d: Math.min(9, Math.max(6.5, roomD)), h: 3.0 };
  }

  function build(state, companyId) {
    STATE = state;
    var comp = (state.companies || []).filter(function (c) { return c.id === companyId; })[0] || { id: companyId, name: companyId, purpose: '' };
    COMPANY = comp;
    var people = (state.workers || []).filter(function (w) { return w.company === companyId; });
    var dims = layout(Math.max(1, people.length));
    var room = {
      company: comp,
      w: dims.w, d: dims.d, h: dims.h,
      desks: [], props: [], people: [], shelves: []
    };

    // desk clusters: each cluster is two desks facing each other, one worker each side
    var clusters = Math.ceil(people.length / 2);
    var perRow = Math.min(clusters, dims.cols);
    var clusterW = DESK_W * 2 + 0.7;
    var startX = (room.w - (perRow * clusterW + (perRow - 1) * 1.1)) / 2;
    var rowsUsed = Math.ceil(clusters / perRow);
    var startZ = 1.6;

    people.forEach(function (w, i) {
      var cl = Math.floor(i / 2), side = i % 2;
      var cx = startX + (cl % perRow) * (clusterW + 1.1);
      var cz = startZ + Math.floor(cl / perRow) * (DESK_D * 2 + AISLE + 1.0);
      var x = cx + (side ? DESK_W + 0.7 : 0) + DESK_W / 2;
      var z = cz + (side ? DESK_D : 0) + DESK_D / 2;
      room.desks.push({ x: x, z: z, w: DESK_W, d: DESK_D, side: side });
      room.people.push({
        role: w.role || 'Desk', state: w.state || 'idle', company: companyId,
        desk: room.desks.length - 1, x: x, z: z + (side ? -0.55 : 0.55), facing: side ? 1 : -1
      });
    });

    // furniture that is the same in every office: shelves on the back wall, plants
    // in the corners, a board, windows along the left wall
    var shelfCount = Math.max(2, Math.round(room.w / 3));
    for (var s = 0; s < shelfCount; s++) {
      room.shelves.push({ x: 0.45 + s * (room.w - 0.9) / Math.max(1, shelfCount - 1), z: 0.42, h: 2.1 });
    }
    room.props.push({ kind: 'board', x: room.w / 2, z: room.d - 0.12, w: Math.min(4.4, room.w * 0.45) });
    room.props.push({ kind: 'plant', x: 0.7, z: room.d - 0.8 });
    room.props.push({ kind: 'cooler', x: room.w - 0.55, z: 1.15 });
    room.props.push({ kind: 'bin', x: 1.05, z: room.d - 1.55 });
    room.props.push({ kind: 'rug', x: room.w / 2, z: room.d / 2, w: Math.min(3.4, room.w * 0.34), d: Math.min(2.4, room.d * 0.30) });
    room.props.push({ kind: 'plant', x: room.w - 0.7, z: room.d - 0.8 });
    room.props.push({ kind: 'plant', x: room.w - 0.8, z: 0.9 });
    for (var wI = 0; wI < 3; wI++) {
      room.props.push({ kind: 'window', x: 0.06, z: 1.4 + wI * (room.d - 2.8) / 2, w: 1.5 });
    }
    // what is written on the wall board: the company's own numbers, straight
    // out of state.json, and a dash where a number was not supplied
    function n(v) { return (typeof v === 'number') ? String(v) : '\u2014'; }
    room.board = {
      title: String(comp.name || comp.id || '').toUpperCase(),
      lines: [
        n(comp.working) + ' of ' + n(comp.workers) + ' at work',
        n(comp.waiting) + ' waiting',
        n(comp.idle) + ' idle',
        n(comp.blocked) + ' blocked'
      ]
    };

    return room;
  }

  window.ROOM_DATA = { build: build };
})();
