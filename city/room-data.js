// One interior, described once. Both views read this and nothing else, so the
// 2D isometric room and the first-person room cannot drift apart.
// Everything about people comes from state.json: role and state, nothing invented.
(function () {
  var COMPANY = null, STATE = null;

  var DESK_W = 1.7, DESK_D = 0.8, AISLE = 1.15, WALL_GAP = 1.1;

  function layout(n) {
    // desks in pairs facing each other across a desk-line, as in the reference
    var cols = n <= 2 ? 1 : (n <= 6 ? 2 : 3);
    var rows = Math.ceil(n / cols);
    var roomW = WALL_GAP * 1.6 + cols * (DESK_W * 2 + 0.7) + (cols - 1) * 0.9;
    var roomD = WALL_GAP * 1.6 + rows * (DESK_D * 2 + AISLE) + (rows - 1) * 0.8;
    return { cols: cols, rows: rows, w: Math.min(9.6, Math.max(7.2, roomW)), d: Math.min(7.4, Math.max(6.0, roomD)), h: 2.9 };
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
    var clusterW = DESK_W * 2 + 0.45;
    var startX = (room.w - (perRow * clusterW + (perRow - 1) * 0.85)) / 2;
    var rowsUsed = Math.ceil(clusters / perRow);
    var startZ = 1.35;

    people.forEach(function (w, i) {
      var cl = Math.floor(i / 2), side = i % 2;
      var cx = startX + (cl % perRow) * (clusterW + 0.85);
      var cz = startZ + Math.floor(cl / perRow) * (DESK_D * 2 + AISLE + 0.7);
      var x = cx + (side ? DESK_W + 0.45 : 0) + DESK_W / 2;
      var z = cz + (side ? DESK_D : 0) + DESK_D / 2;
      room.desks.push({ x: x, z: z, w: DESK_W, d: DESK_D, side: side });
      room.people.push({
        role: w.role || 'Desk', state: w.state || 'idle', company: companyId,
        desk: room.desks.length - 1, x: x, z: z + (side ? -0.55 : 0.55), facing: side ? 1 : -1
      });
    });

    // furniture that is the same in every office: shelves on the back wall, plants
    // in the corners, a board, windows along the left wall
    // shelves hug the ends of the back wall so nothing stands in front of the board
    var boardX = room.w / 2, boardHalf = Math.min(4.4, room.w * 0.45) / 2;
    [0.5, room.w - 0.5, 1.5, room.w - 1.5].forEach(function (sx) {
      if (Math.abs(sx - boardX) > boardHalf + 0.35) room.shelves.push({ x: sx, z: 0.42, h: 2.1 });
    });
    room.props.push({ kind: 'board', x: room.w / 2, z: 0.16, w: Math.min(4.4, room.w * 0.45) });
    room.props.push({ kind: 'plant', x: 0.55, z: 4.35 });
    room.props.push({ kind: 'cooler', x: room.w - 0.55, z: 1.15 });
    room.props.push({ kind: 'bin', x: 1.05, z: room.d - 1.55 });
    room.props.push({ kind: 'cabinet', x: 0.42, z: room.d * 0.42, w: 0.5, d: 2.0 });
    room.props.push({ kind: 'cabinet', x: room.w - 0.42, z: 0.95, w: 0.5, d: 1.6 });
    room.props.push({ kind: 'plant', x: 1.55, z: room.d - 0.28 });
    room.props.push({ kind: 'rug', x: room.w * 0.40, z: room.d * 0.53, w: Math.min(2.6, room.w * 0.26), d: Math.min(1.8, room.d * 0.23) });
    room.props.push({ kind: 'plant', x: room.w - 0.7, z: 2.4 });
    room.props.push({ kind: 'plant', x: room.w - 0.8, z: 0.9 });

    // the lift and the stairs are one block against the right wall, clear of the
    // desks, and the meeting table takes the open floor in front of them. The
    // walk from the lift doors to the chair is the path the room is built around.
    // keep the near field of the first person camera clear: it stands in the
    // back-left corner, so nothing is placed within about a metre of it
    room.props = room.props.filter(function (pr) {
      return Math.hypot(pr.x - 0.85, pr.z - (room.d - 0.7)) > 1.15 || pr.kind === 'rug';
    });
    var liftZ = Math.min(4.0, room.d * 0.56);
    var lift = { kind: 'lift', x: room.w - 0.45, z: liftZ, w: 0.90, d: 1.25 };
    room.props.push(lift);
    room.props.push({ kind: 'stairs', x: room.w - 0.46, z: room.d - 1.75, w: 0.92, d: 1.9 });
    // The meeting table stands inside a glass pod, not loose on the open floor:
    // the reference offices put their meeting room behind glass in the middle of
    // the plan, and a table standing loose on the carpet read as one more desk.
    // The pod takes the clear floor between the desk rows and the lift, so the
    // walk out of the lift ends at a door instead of at a chair in the open.
    var podW = Math.min(3.0, room.w * 0.32), podD = Math.min(2.6, room.d * 0.36);
    var podX = Math.min(room.w - 1.7 - podW / 2, 6.5);
    var podZ = Math.min(room.d - 1.6 - podD / 2, 4.5);
    // the door is a one metre opening in the wall that faces the board, so the
    // walk out of the lift ends at it and the guest chair sits just inside
    var pod = { kind: 'pod', x: podX, z: podZ, w: podW, d: podD, h: 2.15,
                door: { wall: 'south', x0: podX - 0.5, x1: podX + 0.5 } };
    room.props.push(pod);
    // the table sits inside the pod, clear of its glass by a chair's width, and
    // shrinks with the pod so a two-desk room still gets a room and not a squeeze
    var mtX = podX, mtZ = podZ + 0.06;
    var mtW = Math.min(1.6, podW - 1.3), mtD = Math.min(0.9, podD - 1.3);
    room.props.push({ kind: 'meeting', x: mtX, z: mtZ, w: mtW, d: mtD });
    // where the figure sits: the near side of the table, back to the door
    room.props.push({ kind: 'meetingseat', x: mtX, z: mtZ + 0.55, facing: -1 });
    // the way a called person walks: out of the doors, along the pod, in through
    // its door, round the table, to the chair
    room.liftPath = [
      { x: lift.x - lift.w / 2 - 0.15, z: lift.z },
      { x: lift.x - 0.95, z: lift.z + 0.60 },
      { x: podX + 1.55, z: podZ + podD / 2 + 0.55 },
      { x: podX + 0.55, z: podZ + podD / 2 + 0.30 },
      { x: mtX, z: podZ + podD / 2 + 0.02 },
      { x: mtX, z: mtZ + 0.55 }
    ];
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
      ],
      // the same numbers as rows, so a board drawn small can put each label on
      // its own line with the number right-aligned instead of running them together
      rows: [
        { label: 'at work', value: n(comp.working) + '/' + n(comp.workers), tone: '#4f8a52' },
        { label: 'waiting', value: n(comp.waiting), tone: '#d99a1f' },
        { label: 'idle', value: n(comp.idle), tone: '#9a8264' },
        { label: 'blocked', value: n(comp.blocked), tone: '#c0392b' }
      ]
    };

    return room;
  }

  window.ROOM_DATA = { build: build };
})();
