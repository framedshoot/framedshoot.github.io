/* city-app.js — the shell around the city.
   Adds the mark and the group labels to the rail, the Chat section, the hire
   flow, and two small DOM refinements the stylesheet needs (a narrow column for
   metric cards, and marking the section notes).

   It never edits city3d.js or panels.js: it reads window.CITY_PANELS and
   window.CITY_ACCENT, and it adds its own section through panels.js's own
   setSection, which already marks the rail button that matches data-section.
   If this file is missing the city still works; it is only the additions. */
(function () {
  'use strict';

  var ACCENT = window.CITY_ACCENT || {};
  var state = null, chatData = null;
  var HIRE_KEY = 'city-hire-v1';

  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function colour(id) { return ACCENT[id] || '#9a8264'; }
  function initials(name) {
    var p = String(name || '?').replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).filter(Boolean);
    return ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase();
  }

  /* ---- the one place that knows which section is showing ----------------- */
  var SECTION = 'city';
  function go(name) {
    SECTION = name;
    if (window.CITY_PANELS && window.CITY_PANELS.setSection) {
      window.CITY_PANELS.setSection(name);      // hides the built-in panels, marks the rail
    } else {
      var btns = document.querySelectorAll('.rail-btn');
      for (var i = 0; i < btns.length; i++) {
        btns[i].classList.toggle('is-on', btns[i].getAttribute('data-section') === name);
      }
      var ps = document.querySelectorAll('.panel');
      for (var j = 0; j < ps.length; j++) ps[j].classList.remove('is-on');
    }
    paintSection();
  }
  function paintSection() {
    var app = document.getElementById('app');
    if (app) app.classList.toggle('on-city', SECTION === 'city');
    var chat = document.getElementById('p-chat');
    if (chat) chat.classList.toggle('is-on', SECTION === 'chat');
    var hire = document.getElementById('hireBtn');
    if (hire) hire.hidden = SECTION !== 'city';
    var bub = document.getElementById('bubbleLayer');
    if (bub) bub.style.display = SECTION === 'city' ? '' : 'none';
    var tip = document.getElementById('floorTip');
    if (tip && SECTION !== 'city') tip.classList.remove('is-on');
    if (SECTION === 'chat') renderChat();
  }
  // panels.js fires 'citysection' after every switch it makes itself
  window.addEventListener('citysection', function () {
    if (window.CITY_PANELS && window.CITY_PANELS.section) SECTION = window.CITY_PANELS.section;
    paintSection();
    refinePanels();
  });

  /* ---- rail: a mark, and one word to group the four working sections ------ */
  function refineRail() {
    var rail = document.getElementById('rail');
    if (!rail || rail.querySelector('.rail-mark')) return;
    var mark = el('div', 'rail-mark',
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l7.4 4.3v8.9L12 20.8 4.6 16.4V7.5z"/>' +
      '<path d="M4.6 7.5L12 11.9l7.4-4.4M12 11.9V20.8"/></svg>');
    rail.insertBefore(mark, rail.firstChild);
    var work = rail.querySelector('[data-section="work"]');
    if (work && !rail.querySelector('.rail-group')) {
      var g = el('div', 'rail-group', 'Operation');
      rail.insertBefore(g, work);
    }
  }

  /* ---- two classes the stylesheet cannot work out on its own ------------- */
  function refinePanels() {
    var cards = document.querySelectorAll('.card');
    for (var i = 0; i < cards.length; i++) {
      if (cards[i].querySelector('.metric') && !cards[i].classList.contains('card--narrow')) {
        cards[i].classList.add('card--narrow');
      }
    }
  }

  /* ---- live state, shared by the hire flow and the chat footer ----------- */
  function loadState(done) {
    if (state) { done(state); return; }
    fetch('state.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('none'); return r.json(); })
      .then(function (j) { state = j; done(j); })
      .catch(function () { done(null); });
  }

  /* ======================================================================
     Chat — what each desk reported, newest last.
     The page carries short lines, not full transcripts: the full conversation
     stays in the app. chat.json is written by whoever refreshes state.json.
     ====================================================================== */
  var chatFilter = 'all';

  function buildChatSection() {
    var content = document.getElementById('content');
    if (!content || document.getElementById('p-chat')) return;
    var sec = el('section', 'panel');
    sec.id = 'p-chat';
    sec.innerHTML =
      '<div class="page-head">' +
        '<h2 class="p-title">Chat</h2>' +
        '<p class="p-note" id="chatNote">Short lines from each desk, in the order they came. ' +
        'The full conversation stays in the app.</p>' +
      '</div>' +
      '<div class="chat-tools" id="chatTools"></div>' +
      '<div class="chat-list" id="chatList"></div>' +
      '<p class="chat-foot" id="chatFoot"></p>';
    content.appendChild(sec);

    var rail = document.getElementById('rail');
    var settings = rail && rail.querySelector('[data-section="settings"]');
    if (rail) {
      var b = el('button', 'rail-btn');
      b.type = 'button';
      b.setAttribute('data-section', 'chat');
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        '<path d="M4 5.5h16v10.2H9.6L5.4 19v-3.3H4z"/></svg><span>Chat</span>';
      b.addEventListener('click', function () { go('chat'); });
      rail.insertBefore(b, settings || null);
    }
    loadChat();
  }

  function loadChat() {
    fetch('chat.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('none'); return r.json(); })
      .then(function (j) { chatData = j; renderChat(); })
      .catch(function () { chatData = null; renderChat(); });
  }

  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var h = d.getHours(), ap = h < 12 ? 'am' : 'pm';
    h = h % 12; if (h === 0) h = 12;
    var m = d.getMinutes();
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }
  function fmtDay(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return 'Undated';
    var mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
    var now = new Date();
    var same = d.toDateString() === now.toDateString();
    return same ? 'Today' : d.getDate() + ' ' + mon + ' ' + d.getFullYear();
  }

  function renderChat() {
    if (!state) loadState(function () { if (chatData) renderChat(); });
    var list = document.getElementById('chatList');
    var tools = document.getElementById('chatTools');
    var foot = document.getElementById('chatFoot');
    if (!list) return;

    var msgs = (chatData && chatData.messages) ? chatData.messages.slice() : [];
    msgs.sort(function (a, b) { return new Date(a.at) - new Date(b.at); });

    // one chip per company that actually spoke, so the row is never decoration
    var seen = {}, order = [];
    msgs.forEach(function (m) {
      if (!m.company || seen[m.company]) return;
      seen[m.company] = 1; order.push(m.company);
    });
    if (tools) {
      if (order.length > 1) {
        var names = {};
        ((state && state.companies) || []).forEach(function (c) { names[c.id] = c.name; });
        tools.innerHTML = '';
        var mk = function (id, label) {
          var b = el('button', 'an-chip' + (chatFilter === id ? ' is-on' : ''));
          b.type = 'button'; b.textContent = label;
          b.addEventListener('click', function () { chatFilter = id; renderChat(); });
          return b;
        };
        tools.appendChild(mk('all', 'Everyone'));
        order.forEach(function (id) { tools.appendChild(mk(id, names[id] || id)); });
      } else { tools.innerHTML = ''; }
    }

    if (!msgs.length) {
      list.innerHTML =
        '<div class="empty">' +
          '<div class="empty-ic"><svg viewBox="0 0 24 24" aria-hidden="true">' +
          '<path d="M4 5.5h16v10.2H9.6L5.4 19v-3.3H4z"/></svg></div>' +
          '<h3>Nothing said yet</h3>' +
          '<p>The desks write here as they report. The feed is read from <b>chat.json</b> ' +
          'next to the city, and nothing has been published to it yet.</p>' +
        '</div>';
      if (foot) foot.textContent = '';
      return;
    }

    var shown = chatFilter === 'all' ? msgs : msgs.filter(function (m) { return m.company === chatFilter; });
    var names = {};
    ((state && state.companies) || []).forEach(function (c) { names[c.id] = c.name; });

    var html = '', day = '';
    shown.forEach(function (m, i) {
      var d = fmtDay(m.at);
      if (d !== day) { day = d; html += '<div class="chat-day">' + esc(d) + '</div>'; }
      html += '<div class="msg' + (m.kind === 'state' ? ' is-state' : '') + '" style="animation-delay:' +
        Math.min(i * 24, 240) + 'ms">' +
        '<div class="msg-av" style="background:' + colour(m.company) + '">' + esc(initials(m.who)) + '</div>' +
        '<div class="msg-b">' +
          '<div class="msg-h"><span class="msg-who">' + esc(m.who) + '</span>' +
          '<span class="msg-org">' + esc(names[m.company] || '') + '</span>' +
          '<span class="msg-t">' + esc(fmtTime(m.at)) + '</span></div>' +
          '<div class="msg-x">' + esc(m.text) + '</div>' +
        '</div></div>';
    });
    list.innerHTML = html;

    if (foot) {
      foot.innerHTML = chatData.generated_at
        ? 'Read at ' + esc(fmtTime(chatData.generated_at)) + ' on ' + esc(fmtDay(chatData.generated_at)) +
          '. Full transcripts stay in the app.'
        : '';
    }
  }

  /* ======================================================================
     Hire — three suggestions, taken from what the city actually needs.
     Picking one reserves a desk on this device and hands over a sentence to
     send in the app. Nothing here creates a worker: a worker exists when
     Instinct makes one, and then it appears in state.json with its own desk.
     ====================================================================== */
  var ROLE_FOR = {
    head: 'Operations hand', research: 'Topic researcher', production: 'Second editor',
    publishing: 'Scheduler', community: 'Replies hand', learning: 'Script writer',
    testing: 'Test runner', infra: 'Build keeper', sales: 'Outreach hand', analysis: 'City watcher'
  };

  function reservations() {
    try { return JSON.parse(localStorage.getItem(HIRE_KEY) || '[]'); } catch (e) { return []; }
  }
  function reserve(item) {
    var all = reservations();
    all.push({ role: item.role, company: item.company, at: new Date().toISOString() });
    try { localStorage.setItem(HIRE_KEY, JSON.stringify(all)); } catch (e) {}
    paintHireBadge();
  }
  function paintHireBadge() {
    var b = document.getElementById('hireBtn');
    if (!b) return;
    var n = reservations().length;
    if (n) b.setAttribute('data-count', String(n)); else b.removeAttribute('data-count');
  }

  // The three suggestions are ranked from real counts: a desk that is waiting on
  // someone, then a floor with no spare hands, then the floor carrying the most
  // work with the fewest people. Each reason prints the numbers it came from.
  function suggestions(st) {
    var out = [];
    if (!st || !st.companies) return out;
    var cs = st.companies.slice();
    cs.forEach(function (c) {
      if (c.waiting > 0) out.push({
        company: c.id, name: c.name, role: ROLE_FOR[c.id] || 'Extra hand', weight: 100 + c.waiting,
        why: c.waiting + (c.waiting === 1 ? ' desk is' : ' desks are') + ' waiting on someone in ' + c.name.toLowerCase() + '.'
      });
    });
    cs.forEach(function (c) {
      if (c.workers > 0 && c.working === c.workers && !out.some(function (o) { return o.company === c.id; })) {
        out.push({
          company: c.id, name: c.name, role: ROLE_FOR[c.id] || 'Extra hand', weight: 60 + c.workers,
          why: 'All ' + c.workers + ' desks in ' + c.name.toLowerCase() + ' are busy, so nothing new can start there.'
        });
      }
    });
    cs.forEach(function (c) {
      if (c.workers === 1 && !out.some(function (o) { return o.company === c.id; })) {
        out.push({
          company: c.id, name: c.name, role: ROLE_FOR[c.id] || 'Extra hand', weight: 40,
          why: 'One desk is carrying the whole of ' + c.name.toLowerCase() + '.'
        });
      }
    });
    out.sort(function (a, b) { return b.weight - a.weight; });
    var seen = {}, pick = [];
    for (var i = 0; i < out.length && pick.length < 3; i++) {
      if (seen[out[i].company]) continue;
      seen[out[i].company] = 1; pick.push(out[i]);
    }
    return pick;
  }

  function orderFor(s) {
    return 'Instinct: hire a ' + s.role + ' for ' + s.name + '. ' + s.why +
      ' Give them their own desk and tell me which floor it is on.';
  }

  function buildHire() {
    var stage = document.getElementById('stage');
    if (!stage || document.getElementById('hireBtn')) return;
    var b = el('button', 'hire-btn');
    b.id = 'hireBtn';
    b.type = 'button';
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Hire someone</span>';
    stage.appendChild(b);

    var wrap = el('div');
    wrap.id = 'hireWrap';
    wrap.innerHTML =
      '<div class="hire-scrim" data-close></div>' +
      '<div class="hire-sheet" role="dialog" aria-modal="true" aria-labelledby="hireTitle">' +
        '<div class="hire-grab"></div>' +
        '<div class="hire-hd"><div>' +
          '<h2 id="hireTitle">Who to hire next</h2>' +
          '<p>Three desks that would take work off the floor right now, read from the live counts.</p>' +
        '</div><button class="close" type="button" aria-label="Close" data-close>&times;</button></div>' +
        '<div class="hire-list" id="hireList"></div>' +
        '<div class="hire-order" id="hireOrder" hidden>' +
          '<span class="hire-order-lab">Send this in the app</span>' +
          '<p class="hire-text" id="hireText"></p>' +
          '<div class="hire-actions">' +
            '<button class="btn-copy" type="button" id="hireCopy">Copy the order</button>' +
            '<button class="btn-ghost" type="button" id="hireReserve">Reserve the desk</button>' +
          '</div>' +
          '<p class="hire-done" id="hireDone" hidden></p>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);

    b.addEventListener('click', openHire);
    wrap.addEventListener('click', function (e) {
      if (e.target.hasAttribute('data-close')) closeHire();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeHire();
    });
    paintHireBadge();
  }

  function closeHire() {
    var w = document.getElementById('hireWrap');
    if (w) w.classList.remove('is-on');
  }

  function openHire() {
    var w = document.getElementById('hireWrap');
    var list = document.getElementById('hireList');
    var order = document.getElementById('hireOrder');
    if (!w || !list) return;
    w.classList.add('is-on');
    if (order) order.hidden = true;
    list.innerHTML = '<p class="hire-why">Reading the floor…</p>';
    loadState(function (st) {
      var picks = suggestions(st);
      if (!picks.length) {
        list.innerHTML = '<div class="empty"><h3>No gap to fill</h3>' +
          '<p>Every desk has someone at it and nobody is waiting. Nothing to hire for right now.</p></div>';
        return;
      }
      list.innerHTML = '';
      picks.forEach(function (s) {
        var card = el('button', 'hire-card');
        card.type = 'button';
        card.innerHTML =
          '<div class="hire-k"><span class="hire-dot" style="background:' + colour(s.company) + '"></span>' +
          '<span class="hire-role">' + esc(s.role) + '</span>' +
          '<span class="hire-org">' + esc(s.name) + '</span></div>' +
          '<p class="hire-why">' + esc(s.why) + '</p>';
        card.addEventListener('click', function () {
          var cards = list.querySelectorAll('.hire-card');
          for (var i = 0; i < cards.length; i++) cards[i].classList.remove('is-on');
          card.classList.add('is-on');
          var txt = document.getElementById('hireText');
          var done = document.getElementById('hireDone');
          if (txt) txt.textContent = orderFor(s);
          if (done) done.hidden = true;
          if (order) order.hidden = false;
          var reserve = document.getElementById('hireReserve');
          if (reserve) reserve.onclick = function () {
            reserve.disabled = true;
            reserve.textContent = 'Desk reserved';
            reserve.hidden = true;
            if (done) { done.hidden = false; done.textContent = 'Desk reserved on this device. Send the order above so a worker takes it.'; }
            reserveDesk(s);
          };
          var copy = document.getElementById('hireCopy');
          if (copy) copy.onclick = function () {
            var text = orderFor(s);
            var ok = function () { if (done) { done.hidden = false; done.textContent = 'Order copied. Send it to Instinct in the app.'; } };
            var fallback = function () {
              var ta = document.createElement('textarea');
              ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
              document.body.appendChild(ta); ta.select();
              try { document.execCommand('copy'); ok(); } catch (e) {}
              document.body.removeChild(ta);
            };
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(text).then(ok).catch(fallback);
            } else fallback();
          };
        });
        list.appendChild(card);
      });
    });
  }
  function reserveDesk(s) { reserve({ role: s.role, company: s.company }); }

  /* ---- the hour, published for the stylesheet ---------------------------
     The lighting module owns the hour and hands itself over as
     window.CITY_LIGHT (setMode / getMode). The chrome follows it from CSS, so
     the only thing needed here is to mirror the mode onto <html> as
     data-city-hour. If the module is not there, no attribute is set and the
     chrome stays ink on paper, which is the day treatment. */
  function followHour() {
    var el = document.documentElement, last = null;
    setInterval(function () {
      var m = (window.CITY_LIGHT && window.CITY_LIGHT.getMode) ? window.CITY_LIGHT.getMode() : null;
      if (!m || m === last) return;
      last = m;
      el.setAttribute('data-city-hour', m);
    }, 1500);
  }

  /* ---- boot ------------------------------------------------------------- */
  function boot() {
    refineRail();
    refinePanels();
    buildChatSection();
    buildHire();
    paintSection();
    followHour();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.CITY_APP = { go: go, section: function () { return SECTION; } };
})();
