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
      .then(function (j) { state = j; if (SECTION === 'work') renderWork(); })
      .catch(function () { stateWanted = false; });
  }

  function renderAnalytics() {
    var note = document.getElementById('anNote'), body = document.getElementById('anBody');
    if (!body) return;
    note.textContent = 'Per-video numbers for both channels, read from analytics.json beside this page.';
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
              '<div style="font-size:11px;color:#7c6448">views ' + (v.views == null ? 'unavailable' : v.views) +
              ' · impressions ' + (v.impressions == null ? 'unavailable' : v.impressions) +
              ' · CTR ' + (v.ctr == null ? 'unavailable' : v.ctr + '%') +
              ' · avg view ' + (v.avd_seconds == null ? 'unavailable' : v.avd_seconds + 's') + '</div></div>';
          });
          html += '</div>';
        });
        body.innerHTML = html;
        note.textContent = 'Read from analytics.json, generated ' + (j.generated_at || 'at an unknown time') + '.';
      })
      .catch(function () {
        note.textContent = 'No analytics feed has been published yet, so nothing here is measured.';
        body.innerHTML = '<div class="card"><h3>Both channels</h3>' +
          metricRow('Views per video', null, 'The desk that owns the numbers has not published a feed to city/analytics.json yet.') +
          metricRow('Views per day', null, 'Same feed.') +
          metricRow('Thumbnail impressions', null, 'Same feed.') +
          metricRow('Click-through rate', null, 'Same feed.') +
          metricRow('Average view duration', null, 'Same feed.') +
          '</div><div class="card"><p class="why" style="margin:0">This section shows unavailable rather than a zero, ' +
          'because a zero would be a claim we have not measured.</p></div>';
      });
  }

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
      metricRow('Blocked', t.blocked || 0) + '</div><div class="card"><h3>By company</h3>';
    state.companies.forEach(function (c) {
      var st = c.blocked ? 'blocked' : (c.working ? 'working' : (c.waiting ? 'waiting' : 'idle'));
      html += '<div class="drow"><i style="background:' + (ACCENT[c.id] || '#8a7357') + '"></i>' +
        '<span class="nm">' + esc(c.name) + '</span><span class="st">' + st + '</span>' +
        '<span class="n">' + c.workers + '</span></div>';
    });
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
