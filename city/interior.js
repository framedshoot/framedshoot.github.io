/* Operations City - the interior sheet.
   One implementation, shared by the 2D and the 3D renderer, so a tap opens the
   same thing whichever space you are looking at. */
(function () {
  'use strict';

  var ROOMS = {
    head: ['Direction', "Founder's room", 'Operations'],
    research: ['Research floor', 'Lab bench'],
    production: ['Studio floor', 'Edit bay', 'Render room'],
    publishing: ['Packaging floor', 'Upload desk'],
    community: ['Front desk', 'Replies'],
    learning: ['Classroom', 'Study'],
    testing: ['Test lab', 'Bench'],
    infra: ['Server room', 'Build line'],
    sales: ['Sales floor'],
    analysis: ['Analysis room', 'Review']
  };

  function esc(t) {
    return String(t).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function open(id, state) {
    var el = document.getElementById('sheet');
    if (!el || !state) return false;
    var comp = (state.companies || []).filter(function (c) { return c.id === id; })[0] ||
               { name: id, purpose: '' };
    var ws = (state.workers || []).filter(function (w) { return w.company === id; });
    document.getElementById('sheetKicker').textContent = 'Inside';
    document.getElementById('sheetName').textContent = comp.name;
    document.getElementById('sheetPurpose').textContent = comp.purpose || '';
    var t = { working: 0, waiting: 0, idle: 0, blocked: 0 };
    ws.forEach(function (w) { t[w.state] = (t[w.state] || 0) + 1; });
    document.getElementById('sheetStats').innerHTML = ['working', 'waiting', 'idle', 'blocked'].map(function (k) {
      return '<span class="chip st-' + k + '">' + t[k] + ' ' + k + '</span>';
    }).join('');
    var per = 3, rooms = ROOMS[id] || ['Floor'], html = '';
    var floors = Math.max(1, Math.ceil(ws.length / per));
    for (var f = 0; f < floors; f++) {
      var chunk = ws.slice(f * per, (f + 1) * per);
      html += '<div class="flr"><div class="flr-hd"><span>Floor ' + (f + 1) + '</span><em>' +
              esc(rooms[f % rooms.length]) + '</em></div>';
      if (!chunk.length) html += '<div class="desk empty"><span class="role">No desk here</span></div>';
      chunk.forEach(function (w) {
        html += '<div class="desk st-' + esc(w.state) + '"><i></i><span class="role">' + esc(w.role) +
                '</span><span class="chip">' + esc(w.state) + '</span></div>';
      });
      html += '</div>';
    }
    document.getElementById('sheetList').innerHTML = html;
    el.hidden = false;
    return true;
  }

  // one worker, opened by tapping the figure on the street
  function openWorker(w, state) {
    var el = document.getElementById('sheet');
    if (!el || !w) return false;
    state = state || {};
    var comp = (state.companies || []).filter(function (c) { return c.id === w.company; })[0] ||
               { name: w.company || 'Company' };
    document.getElementById('sheetKicker').textContent = 'Worker';
    document.getElementById('sheetName').textContent = w.role || 'Desk';
    document.getElementById('sheetPurpose').textContent = comp.name + ' · ' + (w.state || 'idle');
    document.getElementById('sheetStats').innerHTML =
      '<span class="chip st-' + esc(w.state || 'idle') + '">' + esc(w.state || 'idle') + '</span>' +
      '<span class="chip">' + (w.wakes || 0) + ' wake' + ((w.wakes === 1) ? '' : 's') + '</span>' +
      (w.expires ? '<span class="chip">runs to ' + esc(String(w.expires).slice(0, 10)) + '</span>' : '');
    document.getElementById('sheetList').innerHTML =
      '<div class="flr"><div class="flr-hd"><span>Desk</span><em>' + esc(comp.name) + '</em></div>' +
      '<div class="desk st-' + esc(w.state || 'idle') + '"><i></i><span class="role">' + esc(w.role || 'Desk') +
      '</span><span class="chip">' + esc(w.state || 'idle') + '</span></div></div>' +
      '<p class="why" style="margin:12px 2px 0">Changing a worker is done by telling Instinct in the app, not from this page.</p>';
    el.hidden = false;
    return true;
  }

  function close() {
    var el = document.getElementById('sheet');
    if (el) el.hidden = true;
  }

  function isOpen() {
    var el = document.getElementById('sheet');
    return !!el && !el.hidden;
  }

  window.CITY_INTERIOR = { open: open, openWorker: openWorker, close: close, isOpen: isOpen };
})();
