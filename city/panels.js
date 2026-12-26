// Sections behind the rail on the 3D page. The same three panels the 2D page
// has, so swapping the city over does not lose Analytics, Work or Money.
(function () {
  var SECTION = 'city', state = null, stateWanted = false;

  function esc(t) {
    return String(t).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }

  function metricRow(k, v, why) {
    var na = (v === null || v === undefined || v === '' || Number.isNaN(v));
    return '<div class="metric"><span class="k">' + esc(k) + '</span><span class="v' + (na ? ' na' : '') + '">' +
      (na ? 'unavailable' : esc(v)) + '</span></div>' +
      (na && why ? '<p class="why">' + esc(why) + '</p>' : '');
  }

  function loadState() {
    if (state || stateWanted) return;
    stateWanted = true;
    fetch('state.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('none'); return r.json(); })
      .then(function (j) {
        state = j;
        if (j && j.generated_at) {
          var t0 = new Date(j.generated_at).getTime();
          if (!isNaN(t0)) stateAge = Math.max(0, Math.round((Date.now() - t0) / 60000));
        }
        if (SECTION === 'work') renderWork();
      })
      .catch(function () { stateWanted = false; });
  }

  // the feed's generated_at is a 24-hour stamp; every other time on the page is
  // 12-hour with am and pm, so convert it when it parses and show it as given when
  // it does not. Never guess a time we cannot read.
  function fmtStamp(s) {
    if (!s) return 'at an unknown time';
    var m = String(s).match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!m) return String(s);
    var d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    if (isNaN(d.getTime())) return String(s);
    var mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
    var h = d.getHours(), ap = h < 12 ? 'am' : 'pm';
    h = h % 12; if (h === 0) h = 12;
    return d.getDate() + ' ' + mon + ' ' + d.getFullYear() + ', ' + h + ':' +
      (d.getMinutes() < 10 ? '0' : '') + d.getMinutes() + ' ' + ap;
  }

  function renderAnalytics() {
    var note = document.getElementById('anNote'), body = document.getElementById('anBody');
    if (!body) return;
    note.textContent = 'What anyone can see on the channels: views, likes and comments per video. The deeper numbers need a private server, which this page does not have.';
    fetch('analytics.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('none'); return r.json(); })
      .then(function (j) {
        if (!j || !j.channels || !j.channels.length) throw new Error('empty');
        var html = '';
        j.channels.forEach(function (ch) {
          html += '<div class="card"><h3>' + esc(ch.name || 'Channel') + '</h3>';
          var vids = ch.videos || [];
          if (!vids.length) html += '<p class="why">No video rows in the feed yet.</p>';
          vids.forEach(function (v) {
            html += '<div style="padding:8px 0;border-bottom:1px dashed rgba(120,92,58,.16)">' +
              '<div style="font-size:12.5px;font-weight:600;margin-bottom:2px">' + esc(v.title || 'Untitled') + '</div>' +
              '<div style="font-size:11px;color:#7c6448">' +
              (v.published ? esc(v.published) + ' · ' : '') +
              'views ' + (v.views == null ? 'unavailable' : esc(String(v.views))) +
              ' · likes ' + (v.likes == null ? 'unavailable' : esc(String(v.likes))) +
              ' · comments ' + (v.comments == null ? 'unavailable' : esc(String(v.comments))) + '</div></div>';
          });
          html += '</div>';
        });
        body.innerHTML = html;
        note.textContent = 'Read from analytics.json, generated ' + fmtStamp(j.generated_at) + '.';
      })
      .catch(function () {
        note.textContent = 'No analytics feed has been published yet, so nothing here is measured.';
        body.innerHTML = '<div class="card"><h3>Both channels</h3>' +
          metricRow('Views per video', null, 'The desk that owns the numbers has not published a feed to city/analytics.json yet.') +
          metricRow('Likes', null, 'Same feed.') +
          metricRow('Comments', null, 'Same feed.') +
          '</div><div class="card"><p class="why" style="margin:0">This section shows unavailable rather than a zero, ' +
          'because a zero would be a claim we have not measured.</p></div>';
      });
  }

  // the same 12-hour style and the same age wording as the header, so the table
  // does not invent its own way of saying when the numbers were read
  function fmtClock(d) {
    if (!d || isNaN(d.getTime())) return 'an unknown time';
    var h = d.getHours(), m = d.getMinutes(), ap = h < 12 ? 'am' : 'pm';
    h = h % 12; if (h === 0) h = 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }
  function agoText(min) {
    if (min == null || isNaN(min)) return 'at an unknown time';
    if (min < 1) return 'just now';
    if (min < 60) return min + ' min ago';
    var h = Math.floor(min / 60);
    return h + (h === 1 ? ' hr ago' : ' hrs ago');
  }
  var stateAge = null;

  var ACCENT = { head: '#c9762f', research: '#2f8a86', production: '#c05a44', publishing: '#3f6fae',
    community: '#b5557f', learning: '#7a58a8', testing: '#4f8a52', infra: '#4a5f86',
    sales: '#a87c1f', analysis: '#1f6f8b' };

  function renderWork() {
    var body = document.getElementById('workBody');
    if (!body) return;
    if (!state || !state.companies) {
      body.innerHTML = '<div class="card"><p class="why" style="margin:0">Waiting for live state.</p></div>';
      loadState();
      return;
    }
    var t = state.totals || {};
    var html = '<div class="card"><h3>Right now</h3>' +
      metricRow('Desks working', (t.working || 0) + ' of ' + (t.workers || 0)) +
      metricRow('Waiting on someone else', t.waiting || 0) +
      metricRow('Nothing assigned', t.idle || 0) +
      metricRow('Blocked', t.blocked || 0) + '</div>';
    // two different problems, so two groups. A company with desks waiting is short
    // of hands; a company with idle desks and nothing waiting has spare hands. A
    // company with neither is working flat out and is left out rather than padded
    // into the table as a row of zeros.
    var wait = state.companies.filter(function (c) { return (c.waiting || 0) + (c.blocked || 0) > 0; })
      .sort(function (a, b) {
        return ((b.waiting || 0) - (a.waiting || 0)) || ((b.blocked || 0) - (a.blocked || 0));
      });
    var spare = state.companies.filter(function (c) {
      return (c.idle || 0) > 0 && !(c.waiting || 0) && !(c.blocked || 0);
    }).sort(function (a, b) { return (b.idle || 0) - (a.idle || 0); });
    function group(title, rows, cols, gap) {
      var out = '<h3' + (gap ? ' class="grp-gap"' : '') + '>' + esc(title) + '</h3>';
      if (!rows.length) return out + '<p class="why">None right now.</p>';
      out += '<div class="drow dhead"><span class="nm">Company</span>' +
        cols.map(function (c) { return '<span class="n">' + esc(c) + '</span>'; }).join('') + '</div>';
      rows.forEach(function (c) {
        out += '<div class="drow"><i style="background:' + (ACCENT[c.id] || '#8a7357') + '"></i>' +
          '<span class="nm">' + esc(c.name) + '</span>' +
          '<span class="n">' + (c.workers || 0) + '</span>' +
          cols.slice(1).map(function (k) {
            var key = k.toLowerCase() === 'wait' ? 'waiting' : k.toLowerCase() === 'work' ? 'working' :
                      k.toLowerCase() === 'idle' ? 'idle' : 'blocked';
            return '<span class="n">' + (c[key] || 0) + '</span>';
          }).join('') + '</div>';
      });
      return out;
    }
    var quiet = state.companies.filter(function (c) {
      return c.workers > 0 && !c.working && !c.waiting && !c.blocked;
    });
    html += '<div class="card">' +
      group('Waiting on something', wait, ['Desks', 'Work', 'Wait', 'Idle', 'Blk']) +
      group('Spare hands', spare, ['Desks', 'Work', 'Wait', 'Idle', 'Blk'], true) +
      '<p class="why" style="margin:8px 0 0">' + (quiet.length
        ? 'Doing nothing at all right now: ' + quiet.map(function (c) { return esc(c.name); }).join(', ') + '.'
        : 'Every company has someone at work right now.') + '</p>';
    if (state.generated_at) {
      html += '<p class="why" style="margin:4px 0 0">Counts read ' + esc(agoText(stateAge)) +
        ', from a snapshot built at ' + esc(fmtClock(new Date(state.generated_at))) + '.</p>';
    }
    body.innerHTML = html + '</div>';
  }

  function renderMoney() {
    var body = document.getElementById('moneyBody');
    if (!body) return;
    body.innerHTML = '<div class="card"><p class="big">Nothing earned or spent has been recorded.</p>' +
      '<p class="why" style="margin:0">This section only shows money that has actually been recorded somewhere we can read. ' +
      'No sale has completed and no purchase has been made, so there is nothing to show. ' +
      'It will not display a zero as if it were a result.</p></div>';
  }

  function setSection(name) {
    SECTION = name;
    var panels = { city: 'stage', analytics: 'p-analytics', work: 'p-work', money: 'p-money' };
    Object.keys(panels).forEach(function (k) {
      var el = document.getElementById(panels[k]);
      if (el) el.classList.toggle('is-on', k === name);
    });
    var btns = document.querySelectorAll('.rail-btn');
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle('is-on', btns[i].getAttribute('data-section') === name);
    }
    if (name === 'analytics') renderAnalytics();
    if (name === 'work') renderWork();
    if (name === 'money') renderMoney();
    window.dispatchEvent(new Event('citysection'));
  }

  var btns = document.querySelectorAll('.rail-btn');
  for (var i = 0; i < btns.length; i++) {
    btns[i].addEventListener('click', function () { setSection(this.getAttribute('data-section')); });
  }

  window.CITY_PANELS = { setSection: setSection, get section() { return SECTION; } };
})();
