// Sections behind the rail on the 3D page. The same three panels the 2D page
// has, so swapping the city over does not lose Analytics, Work or Money.
// Charts (26 Dec), Settings and Vote are here too. Every colour and size the
// new pieces use lives in panels.css: no hex in this file.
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
        if (SECTION === 'settings') renderSettings();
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

  // ---------------------------------------------------------------- charts
  // Studio-shaped Analysis: one big number, one quiet line, then the films.
  // Bars and the line are sized from views_n, a plain number the feed carries for
  // exactly this. The label always shows the displayed string ("1.2K"), which is
  // what YouTube says; views_n is never printed as if it were a measurement.
  // Bars use a square-root scale, because one film has 1 view and another 1.2K and
  // a linear scale would make the small ones invisible. The scale is not explained
  // on the page: it is there for legibility, not as a claim.
  var CH_COL = ['var(--ch-1)', 'var(--ch-2)', 'var(--ch-3)'];
  var SVGNS = 'http://www.w3.org/2000/svg';

  // "26 Dec, 7:56 pm" - the page says when the numbers were updated, not which
  // file they came from
  function fmtShort(s) {
    var m = String(s || '').match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    if (!m) return String(s || '');
    var d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    if (isNaN(d.getTime())) return String(s);
    var mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
    var h = d.getHours(), ap = h < 12 ? 'am' : 'pm';
    h = h % 12; if (h === 0) h = 12;
    return d.getDate() + ' ' + mon + ', ' + h + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes() + ' ' + ap;
  }

  function anNum(v) {
    var n = Number(v);
    return (v === null || v === undefined || v === '' || !isFinite(n)) ? null : n;
  }

  // YouTube rounds a displayed count ("1K", "1.2K") and shows exact digits
  // otherwise ("926"). A total built from rounded labels is approximate, so it is
  // printed with a "≈" instead of as a figure nobody measured.
  function anExact(v) { return /^\d[\d,]*$/.test(String(v === null || v === undefined ? '' : v).trim()); }

  // A count the feed did not carry is neither a zero nor a word in a column of
  // figures. A row mentions a field only when it has a figure to mention, and a
  // views cell the feed could not read is a dash - not the feed's own phrasing
  // ("missing"), which reads on the page as if the page were broken.
  function anHasCount(v) {
    var s = (v === null || v === undefined) ? '' : String(v).trim();
    return /^\d[\d.,]*\s*[kmb]?$/i.test(s);
  }
  function anViewsLabel(v) {
    var s = (v === null || v === undefined) ? '' : String(v).trim();
    return anHasCount(s) ? s : '\u2013';
  }
  function anShort(n) {
    if (n >= 1000000) return (n / 1000000).toFixed(n < 10000000 ? 1 : 0).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '') + 'K';
    return String(Math.round(n));
  }
  function anThousands(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function anValue(n, exact) { return exact ? anThousands(n) : '≈' + anShort(n); }

  // His titles carry emoji as decoration; the words carry the meaning. A box where a
  // glyph should be looks like a bug on any machine without an emoji face, so the
  // displayed title drops emoji and anything else outside normal text, collapses the
  // gaps that leaves, and trims a separator left dangling at either end. The feed is
  // never changed: this is display only.
  var AN_EMOJI = /[\u{1F000}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{2460}-\u{24FF}\u{25A0}-\u{27BF}\u{2900}-\u{297F}\u{2B00}-\u{2BFF}\u{3030}\u{303D}\u{3297}\u{3299}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}]/gu;

  function anTitle(s) {
    var t = String(s === null || s === undefined ? '' : s).replace(AN_EMOJI, ' ');
    t = t.replace(/\s+/g, ' ');
    t = t.replace(/\s+([,.;:!?])/g, '$1');
    t = t.replace(/\s*\|\s*/g, ' | ');
    t = t.replace(/^[\s|·,:;\-–—]+/, '').replace(/[\s|·,:;\-–—]+$/, '');
    return t || 'Untitled';
  }

  // Likes and comments per hundred views, so a film with 10 views and one with
  // 1.2K can be compared honestly. No views means no rate at all - never Infinity,
  // never NaN, never a zero that pretends the film was measured.
  function anEngagement(v) {
    var n = anNum(v.views_n), likes = anNum(v.likes), comments = anNum(v.comments);
    if (n == null || n <= 0) return 'no views to rate';
    // BOTH halves or no rate. A missing likes count used to be coerced to zero,
    // so a film whose likes could not be read printed "0.0 per 100 views" - a
    // measured-looking figure that said nobody engaged with it, when the truth
    // was that we could not read one of the two numbers today. A rate from half
    // its inputs is worse than no rate, because it still looks like a rate.
    if (likes == null || comments == null) {
      var miss = (likes == null && comments == null) ? 'likes and comments'
        : (likes == null ? 'likes' : 'comments');
      return 'engagement unavailable - ' + miss + ' not read';
    }
    var hits = likes + comments;
    return (Math.round((hits / n) * 1000) / 10).toFixed(1) + ' per 100 views';
  }

  // Both channels side by side, whichever chip is selected: which one carries the
  // views. Shares are whole percentages that add up to 100, so two rows can never
  // read 4% and 95%.
  function anChannelSplit() {
    var chs = (AN.data && AN.data.channels) || [];
    if (!chs.length) return '';
    var rows = chs.map(function (ch, i) {
      var vids = ch.videos || [], n = 0, any = false, exact = true;
      vids.forEach(function (v) {
        var x = anNum(v.views_n);
        if (x == null) { exact = false; return; }
        n += x; any = true;
        if (!anExact(v.views)) exact = false;
      });
      return { name: ch.name || ('Channel ' + (i + 1)), n: any ? n : null, exact: exact,
        films: vids.length, colour: CH_COL[i % CH_COL.length] };
    });
    var total = 0;
    rows.forEach(function (r) { if (r.n) total += r.n; });
    var shares = rows.map(function (r) { return (total > 0 && r.n != null) ? (r.n / total) * 100 : null; });
    var pct = shares.map(function (x) { return x == null ? null : Math.round(x); });
    var sum = 0;
    pct.forEach(function (x) { if (x != null) sum += x; });
    if (pct.length && sum !== 100) {
      var bi = -1, big = -1;
      pct.forEach(function (x, i) { if (x != null && x > big) { big = x; bi = i; } });
      if (bi >= 0) pct[bi] += 100 - sum;
    }
    var html = '';
    rows.forEach(function (r, i) {
      var sh = shares[i];
      var w = (sh == null) ? 0 : Math.max(1.5, sh);
      html += '<div class="an-film">' +
        '<div class="an-bar">' +
          '<span class="an-bar-t">' + esc(r.name) + '</span>' +
          '<span class="an-track">' +
            (sh == null ? '' : '<span class="an-fill" style="width:' + w.toFixed(1) + '%;background:' + r.colour + '"></span>') +
          '</span>' +
          '<span class="an-v">' + (r.n == null ? 'unavailable' : anValue(r.n, r.exact)) +
            (pct[i] == null ? '' : ' · ' + pct[i] + '%') + '</span>' +
        '</div>' +
        '<div class="an-film-m">' + r.films + (r.films === 1 ? ' film' : ' films') + '</div></div>';
    });
    return '<div class="card"><h3>Channels</h3><p class="an-h">Views, and share of the whole</p>' + html +
      '<p class="why">Both channels, whichever chip is selected above.</p></div>';
  }

  function anDayLabel(d) {
    var m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(d);
    var mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][+m[2] - 1];
    return (+m[3]) + ' ' + mon;
  }

  // A range that crosses a year boundary carries both years: "27 Sep to 29 Dec"
  // is two different spans depending on which years it means, and the feed now
  // runs past a year.
  function anRangeLabel(a, b) {
    var ya = String(a).slice(0, 4), yb = String(b).slice(0, 4);
    return (ya !== yb ? anDayLabel(a) + ' ' + ya : anDayLabel(a)) + ' to ' + anDayLabel(b) + ' ' + yb;
  }

  function anByViews(a, b) {
    var an = anNum(a.views_n), bn = anNum(b.views_n);
    return (bn == null ? -1 : bn) - (an == null ? -1 : an);
  }

  // one list, not two: the bar and the numbers under it belong to the same film,
  // so the title is printed once instead of once per chart and once per row.
  // colourOf is a colour string, or a function of the video so a mixed list can
  // keep one colour per channel.
  // The line under a film names what was measured and stays quiet about the rest.
  // A field the feed did not carry is not a zero and does not need a sentence: the
  // panel that explains its own gaps on all 137 rows teaches its reader to distrust
  // the rows that are complete. The tilde on the total carries the one caveat that
  // matters - the sum is a floor, not a total.
  function filmMeta(v) {
    var bits = [];
    if (v.published) bits.push(esc(anDayLabel(v.published)));
    if (anHasCount(v.likes)) bits.push('likes ' + esc(String(v.likes).trim()));
    if (anHasCount(v.comments)) bits.push('comments ' + esc(String(v.comments).trim()));
    var eng = anEngagement(v);
    if (/^\d/.test(eng)) bits.push(esc(eng));
    return bits.join(' · ');
  }

  function anFilms(vids, colourOf) {
    var col = (typeof colourOf === 'function') ? colourOf : function () { return colourOf; };
    var max = 0;
    vids.forEach(function (v) { var n = anNum(v.views_n); if (n != null && n > max) max = n; });
    var out = '';
    vids.forEach(function (v) {
      var n = anNum(v.views_n);
      var pct = (n != null && max > 0) ? Math.max(1.5, Math.sqrt(n / max) * 100) : 0;
      out += '<div class="an-film">' +
        '<div class="an-bar">' +
          '<span class="an-bar-t">' + esc(anTitle(v.title)) + '</span>' +
          '<span class="an-track">' +
            (pct ? '<span class="an-fill" style="width:' + pct.toFixed(1) + '%;background:' + col(v) + '"></span>' : '') +
          '</span>' +
          '<span class="an-v">' + esc(anViewsLabel(v.views)) + '</span>' +
        '</div>' +
        '<div class="an-film-m">' + filmMeta(v) + '</div></div>';
    });
    return out;
  }

  // one point per date that actually appears in the feed. A day he did not publish
  // on is not a zero, so it is not on the line at all.
  function anSeries(vids) {
    var map = {}, order = [];
    vids.forEach(function (v) {
      var d = v.published ? String(v.published) : '';
      if (!d) return;
      if (!map[d]) { map[d] = { d: d, n: 0, exact: true, films: 0 }; order.push(d); }
      var o = map[d];
      o.films++;
      var n = anNum(v.views_n);
      if (n == null) { o.exact = false; return; }
      o.n += n;
      if (!anExact(v.views)) o.exact = false;
    });
    order.sort();
    if (!order.length) return { points: [], per: 1 };
    // Cumulative views to date, one point per day in the period: each day carries
    // every view of every film published on or before it. Views over time, which
    // is what Studio shows - not a picture of the publishing schedule, where a day
    // with no upload reads as a collapse to zero.
    function utc(d) { var p = String(d).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
    function iso(t) { return new Date(t).toISOString().slice(0, 10); }
    var start = order[0], end = order[order.length - 1];
    var span = Math.round((utc(end) - utc(start)) / 86400000) + 1;   // days, inclusive
    // The walk is bounded by the dates in the feed, never by a fixed count of days.
    // A hard cap of 400 days used to stop the line early and leave the header naming
    // the day the walk gave up, so the chart under-reported its own range and left out
    // every film published after the cap. Only a span too long to draw one point per
    // day is bucketed, and then the width is reported, so the axis cannot be misread.
    var per = Math.max(1, Math.ceil(span / 900));
    var out = [], cum = 0, exact = true, films = 0, added = 0;
    var t0 = utc(start);
    for (var i = 0; i < span; i += per) {
      var lastDay = Math.min(i + per - 1, span - 1);
      added = 0;
      for (var k = i; k <= lastDay; k++) {
        var o = map[iso(t0 + k * 86400000)];
        if (o) { cum += o.n; films += o.films; added += o.films; if (!o.exact) exact = false; }
      }
      out.push({ d: iso(t0 + lastDay * 86400000), n: cum, exact: exact, films: films, added: added });
    }
    return { points: out, per: per };
  }

  var AN = { data: null, sel: 'all' };

  function anVideos(sel) {
    var d = AN.data;
    if (!d) return { name: '', vids: [] };
    if (sel === 'all') {
      var all = [];
      d.channels.forEach(function (ch, ci) {
        (ch.videos || []).forEach(function (v) { v.__ci = ci; all.push(v); });
      });
      return { name: 'Both channels', vids: all };
    }
    var ch = d.channels[Number(sel)];
    return { name: ch ? (ch.name || 'Channel') : '', vids: (ch && ch.videos) ? ch.videos : [] };
  }

  function anChip(sel, label) {
    return '<button type="button" class="an-chip' + (String(AN.sel) === String(sel) ? ' is-on' : '') +
      '" data-sel="' + esc(sel) + '">' + esc(label) + '</button>';
  }

  // Plain SVG, no library. No frame, no axis titles, no legend: three thin
  // gridlines, a soft fill under the line, a dot on the latest point, and a
  // crosshair with a small tooltip that follows the pointer or the finger.
  function drawPlot(host, series, colour) {
    if (!host) return;
    if (!series.length) { host.innerHTML = '<p class="why">The feed carries no publish dates.</p>'; return; }
    var W = Math.max(220, Math.round(host.clientWidth || 300));
    var H = Math.max(140, Math.round(host.clientHeight || 190)), TOP = 14, BOT = 22, L = 8, R = 8;
    var n = series.length;
    var max = 0;
    series.forEach(function (s) { if (s.n > max) max = s.n; });
    var anyValue = max > 0;
    if (!anyValue) max = 1;
    var x = function (i) { return n === 1 ? W / 2 : L + (i / (n - 1)) * (W - L - R); };
    var y = function (v) { return TOP + (1 - v / max) * (H - TOP - BOT); };

    host.innerHTML = '';
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', 'an-svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Views to date');
    function el(name, attrs) {
      var e = document.createElementNS(SVGNS, name);
      Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
      return e;
    }

    [0, 0.5, 1].forEach(function (t) {
      var gy = TOP + t * (H - TOP - BOT);
      svg.appendChild(el('line', { x1: 0, x2: W, y1: gy, y2: gy, class: 'an-grid' }));
    });

    var pts = [];
    if (!anyValue) {
      var t2 = el('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', class: 'an-empty' });
      t2.textContent = 'no views_n in the feed';
      svg.appendChild(t2);
    } else {
      var defs = el('defs', {});
      var grad = el('linearGradient', { id: 'anFill', x1: '0', y1: '0', x2: '0', y2: '1' });
      var s1 = el('stop', { offset: '0%' }); s1.setAttribute('style', 'stop-color:' + colour + ';stop-opacity:.26');
      var s2 = el('stop', { offset: '100%' }); s2.setAttribute('style', 'stop-color:' + colour + ';stop-opacity:0');
      grad.appendChild(s1); grad.appendChild(s2); defs.appendChild(grad); svg.appendChild(defs);

      pts = series.map(function (s, i) { return [x(i), y(s.n)]; });
      var line = pts.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' ');
      var base = (H - BOT).toFixed(1);
      var area = line + ' L ' + pts[pts.length - 1][0].toFixed(1) + ' ' + base + ' L ' + pts[0][0].toFixed(1) + ' ' + base + ' Z';
      svg.appendChild(el('path', { d: area, fill: 'url(#anFill)', stroke: 'none' }));
      var lp = el('path', { d: line, fill: 'none', 'stroke-width': '2', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
      lp.setAttribute('style', 'stroke:' + colour);
      svg.appendChild(lp);
      var last = pts[pts.length - 1];
      var dot = el('circle', { cx: last[0], cy: last[1], r: 3.6, class: 'an-last' });
      dot.setAttribute('style', 'fill:' + colour);
      svg.appendChild(dot);
    }

    // date labels, spaced so no two collide
    var step = n === 1 ? W : (W - L - R) / (n - 1);
    var every = Math.max(1, Math.ceil(46 / Math.max(step, 1)));
    var show = [];
    series.forEach(function (s, i) { if (i % every === 0) show.push(i); });
    // The newest date always shows. If it sits too close to the one before it, the
    // neighbour goes rather than both staying: half a step of clearance is not
    // enough for two labels, and "26 Dec27 Dec" printed on top of itself is worse
    // than a missing tick.
    if (show.length && show[show.length - 1] !== n - 1) {
      if ((n - 1) - show[show.length - 1] >= every) show.push(n - 1);
      else show[show.length - 1] = n - 1;
    }
    show.forEach(function (i) {
      var anchor = (n === 1) ? 'middle' : (i === 0 ? 'start' : (i === n - 1 ? 'end' : 'middle'));
      var tx = el('text', { x: x(i), y: H - 6, 'text-anchor': anchor, class: 'an-xlab' });
      tx.textContent = anDayLabel(series[i].d);
      svg.appendChild(tx);
    });

    if (anyValue) {
      var zero = el('text', { x: 1, y: H - BOT - 5, class: 'an-zero' });
      zero.textContent = '0';
      svg.appendChild(zero);
      // the top of the axis carries the same honesty as the headline: when the feed
      // has a rounded count in it, the last point is not an exact figure
      var topLab = el('text', { x: 1, y: TOP + 9, class: 'an-zero' });
      var lastPt = series[series.length - 1];
      topLab.textContent = anValue(max, lastPt ? lastPt.exact : true);
      svg.appendChild(topLab);
    }

    var vline = el('line', { y1: TOP, y2: H - BOT, class: 'an-cursor' });
    vline.style.display = 'none';
    svg.appendChild(vline);
    var hdot = el('circle', { r: 4, class: 'an-hdot' });
    hdot.style.display = 'none';
    svg.appendChild(hdot);

    host.appendChild(svg);
    var tip = document.createElement('div');
    tip.className = 'an-tip';
    tip.hidden = true;
    host.appendChild(tip);

    function show1(i) {
      var s = series[i], px = x(i), py = y(s.n);
      vline.setAttribute('x1', px); vline.setAttribute('x2', px);
      vline.style.display = '';
      hdot.setAttribute('cx', px); hdot.setAttribute('cy', py);
      hdot.style.display = '';
      hdot.style.fill = colour;
      tip.innerHTML = '<b>' + esc(anDayLabel(s.d)) + '</b> · ' + esc(anValue(s.n, s.exact)) + ' views' +
        ' <span>· ' + s.films + (s.films === 1 ? ' film' : ' films') + '</span>';
      tip.hidden = false;
      var tw = tip.offsetWidth || 96;
      tip.style.left = Math.min(Math.max(px, tw / 2 + 2), Math.max(tw / 2 + 2, W - tw / 2 - 2)) + 'px';
      tip.style.top = Math.max(py - 12, 16) + 'px';
    }
    function hide() { vline.style.display = 'none'; hdot.style.display = 'none'; tip.hidden = true; }
    function at(clientX) {
      var r = svg.getBoundingClientRect();
      if (!r.width) return;
      var px = (clientX - r.left) * (W / r.width);
      var best = 0, bd = Infinity;
      for (var i = 0; i < n; i++) { var d2 = Math.abs(x(i) - px); if (d2 < bd) { bd = d2; best = i; } }
      show1(best);
    }
    host.addEventListener('pointermove', function (e) { at(e.clientX); });
    host.addEventListener('pointerdown', function (e) { at(e.clientX); });
    host.addEventListener('pointerleave', hide);
    host.addEventListener('pointercancel', hide);
  }

  function paintAnalytics() {
    var body = document.getElementById('anBody');
    if (!body || !AN.data) return;
    var sel = anVideos(AN.sel);
    var perChannel = AN.sel !== 'all';
    var colour = perChannel ? CH_COL[Number(AN.sel) % CH_COL.length] : CH_COL[2];
    var colourOf = perChannel ? (function (c) { return function () { return c; }; })(colour)
      : function (v) { return CH_COL[(v.__ci || 0) % CH_COL.length]; };

    var vids = sel.vids.slice().sort(anByViews);
    var tot = 0, exact = true, any = false;
    vids.forEach(function (v) {
      var nn = anNum(v.views_n);
      if (nn == null) { exact = false; return; }
      tot += nn; any = true;
      if (!anExact(v.views)) exact = false;
    });
    var anS = anSeries(vids);
    var series = anS.points;
    // the header range comes from the points actually drawn, first and last, so it
    // can never name a span the line does not cover
    var dates = series.map(function (s) { return s.d; });

    var chips = anChip('all', 'Both') + AN.data.channels.map(function (ch, i) {
      return anChip(String(i), ch.name || ('Channel ' + (i + 1)));
    }).join('');

    var html = '<div class="an-plain"><div class="an-chips">' + chips + '</div>' +
      '<div class="an-big">' + (any ? anValue(tot, exact) : 'unavailable') + '</div>' +
      '<div class="an-delta">first period</div>' +
      '<div class="an-sub">' + esc(sel.name) + ' · ' + vids.length + (vids.length === 1 ? ' film' : ' films') +
      (dates.length ? ' · ' + esc(anRangeLabel(dates[0], dates[dates.length - 1])) +
        (anS.per > 1 ? ' (' + anS.per + '-day points)' : '') : '') +
      '</div><p class="why">No earlier period to compare with yet, so there is no change to show.</p></div>' +
      '<div class="an-plain"><p class="an-plabel">views to date</p><div class="an-plot" id="anPlot"></div>' +
        '<p class="why" id="anPlotNote" hidden></p></div>' +
      anChannelSplit() +
      '<div class="card"><h3>Videos</h3><p class="an-h">Views per film</p><div class="an-films">' +
      anFilms(vids.slice().sort(function (a, b) {
        var ad = a.published ? String(a.published) : '', bd = b.published ? String(b.published) : '';
        if (ad !== bd) return ad < bd ? 1 : -1;
        return (anNum(b.views_n) || 0) - (anNum(a.views_n) || 0);
      }), colourOf) + '</div></div>';

    body.innerHTML = html;
    drawPlot(document.getElementById('anPlot'), series, colour);
    // A cumulative line that is flat and then steps up reads as "nothing happened
    // until that day" to anyone glancing at it, when what actually happened is that
    // the films carrying the views were published then. Say so, but only when one
    // day really does carry most of the total - derived from the series, never a
    // hand-written claim, so it stays true as the numbers move.
    var noteEl = document.getElementById('anPlotNote');
    if (noteEl && series.length > 1) {
      var totalN = series[series.length - 1].n || 0, prevN = 0, bestI = -1, bestInc = 0;
      for (var si = 0; si < series.length; si++) {
        var inc = (series[si].n || 0) - prevN;
        prevN = series[si].n || 0;
        if (inc > bestInc) { bestInc = inc; bestI = si; }
      }
      if (bestI > 0 && totalN > 0 && bestInc / totalN >= 0.4) {
        var dayFilms = series[bestI].added || 0;
        noteEl.textContent = 'Views are counted by the day each film was published. ' +
          dayFilms + (dayFilms === 1 ? ' film' : ' films') + ' published on ' +
          anDayLabel(series[bestI].d) + ' carry ' + Math.round((bestInc / totalN) * 100) +
          ' per cent of them, so the line is flat before then.';
        noteEl.hidden = false;
      }
    }
    var chipBtns = body.querySelectorAll('.an-chip');
    for (var i = 0; i < chipBtns.length; i++) {
      chipBtns[i].addEventListener('click', function () {
        AN.sel = this.getAttribute('data-sel');
        paintAnalytics();
      });
    }
  }

  function renderAnalytics() {
    var note = document.getElementById('anNote'), body = document.getElementById('anBody');
    if (!body) return;
    note.textContent = 'Views, likes and comments as anyone can see them on the channels.';
    fetch('analytics.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('none'); return r.json(); })
      .then(function (j) {
        if (!j || !j.channels || !j.channels.length) throw new Error('empty');
        AN.data = j;
        paintAnalytics();
        // the age of the numbers sits beside the numbers, in the header's own words:
        // a figure gaining tens of views an hour is wrong within the hour, and a
        // reader has to be able to see that without opening anything
        AN.at = new Date(String(j.generated_at || '').replace(' ', 'T'));
        paintAnNote();
        if (!AN.timer) AN.timer = setInterval(paintAnNote, 15000);
      })
      .catch(function () {
        AN.data = null;
        note.textContent = 'No analytics feed has been published yet, so nothing here is measured.';
        body.innerHTML = '<div class="card"><h3>Both channels</h3>' +
          metricRow('Views per video', null, 'The desk that owns the numbers has not published a feed to city/analytics.json yet.') +
          metricRow('Likes', null, 'Same feed.') +
          metricRow('Comments', null, 'Same feed.') +
          '</div><div class="card"><p class="why" style="margin:0">This section shows unavailable rather than a zero, ' +
          'because a zero would be a claim we have not measured.</p></div>';
      });
  }

  var anResize = null;
  window.addEventListener('resize', function () {
    clearTimeout(anResize);
    anResize = setTimeout(function () {
      if (SECTION === 'analytics' && AN.data) paintAnalytics();
    }, 180);
  });

  function paintAnNote() {
    var note = document.getElementById('anNote');
    if (!note || !AN.at) return;
    var mins = Math.max(0, Math.floor((Date.now() - AN.at.getTime()) / 60000));
    note.textContent = 'Updated ' + fmtClock(AN.at) + ', ' + agoText(mins) + '.';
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

  // A count the state file did not carry prints as absent. Zero is a measurement;
  // a missing key is not, and the two must not look the same on the page.
  function anCount(v) {
    if (v === null || v === undefined || v === '') return '–';
    var n = Number(v);
    return isFinite(n) ? String(n) : '–';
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
      metricRow('Desks working', anCount(t.working) + ' of ' + anCount(t.workers)) +
      metricRow('Waiting on someone else', anCount(t.waiting)) +
      metricRow('Nothing assigned', anCount(t.idle)) +
      metricRow('Blocked', anCount(t.blocked)) + '</div>';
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
          '<span class="n">' + anCount(c.workers) + '</span>' +
          cols.slice(1).map(function (k) {
            var key = k.toLowerCase() === 'wait' ? 'waiting' : k.toLowerCase() === 'work' ? 'working' :
                      k.toLowerCase() === 'idle' ? 'idle' : 'blocked';
            return '<span class="n">' + anCount(c[key]) + '</span>';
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

  // ---------------------------------------------------------------- vote
  // There is no backend, so the tally is a file the page reads the same way it
  // reads state.json. votes.json shape:
  //   { "generated_at": "2026-12-26T20:30:00+05:45",
  //     "question": "What the city builds next",
  //     "status": "open" | "closed",
  //     "winner": "Charts in Analysis",              (optional; counted if absent)
  //     "votes": [ { "agent": "City dashboard", "option": "Charts in Analysis", "note": "why" } ] }
  // The page counts the votes itself and marks the winner. It never invents one.
  var VOTE_REQUEST = 'Instinct: run a vote on what the city needs next. Every agent gets one vote, ' +
    'list the votes in the Vote panel, the winner goes to the build building, and nothing builds until I say.';

  function voteTally(votes) {
    var map = {}, order = [];
    votes.forEach(function (v) {
      if (!v) return;
      var k = String(v.option || '').trim();
      if (!k) return;
      if (!map[k]) { map[k] = { option: k, n: 0, agents: [] }; order.push(k); }
      map[k].n++;
      map[k].agents.push(String(v.agent || 'an agent'));
    });
    return order.map(function (k) { return map[k]; })
      .sort(function (a, b) { return b.n - a.n || a.option.localeCompare(b.option); });
  }

  function copyButton(id, text, label) {
    return '<button type="button" class="btn-copy" id="' + id + '" data-copy="' + esc(text) + '">' +
      esc(label) + '</button>';
  }

  function wireCopy(root) {
    var btns = root.querySelectorAll('.btn-copy');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function () {
        var text = this.getAttribute('data-copy') || '';
        var b = this;
        function done() { b.textContent = 'Copied'; setTimeout(function () { b.textContent = b.getAttribute('data-label') || 'Copy'; }, 1600); }
        b.setAttribute('data-label', b.textContent);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done).catch(function () { selectNode(b); });
        } else {
          selectNode(b);
        }
      });
    }
  }
  // no clipboard API (or it was refused): put the text in front of him selected,
  // rather than telling him it copied when it did not
  function selectNode(btn) {
    var scope = btn.closest ? (btn.closest('.card') || btn.parentNode) : btn.parentNode;
    var box = scope.querySelector('.copy-target');
    if (box) {
      var r = document.createRange(); r.selectNodeContents(box);
      var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      btn.textContent = 'Selected - copy it';
    }
  }

  function renderVote() {
    var note = document.getElementById('voteNote'), body = document.getElementById('voteBody');
    if (!body) return;
    fetch('votes.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('none'); return r.json(); })
      .then(function (j) {
        var votes = (j && j.votes && j.votes.length) ? j.votes : null;
        var question = (j && j.question) || 'What the city builds next';
        var html = '';
        if (!votes) {
          html += '<div class="card"><h3>' + esc(question) + '</h3>' +
            '<p class="why">votes.json is on the page and it has no votes in it yet, so the vote is open and nobody has voted.</p>' +
            '<div class="copy-target" style="display:none">' + esc(VOTE_REQUEST) + '</div>' +
            copyButton('voteCopy', VOTE_REQUEST, 'Copy the vote request') +
            '<p class="why">The line copies the request. Nothing is sent from this page, and nothing builds until you say.</p></div>';
          note.textContent = 'The agents vote, the winner is marked here, and nothing builds until you say.';
          body.innerHTML = html;
          wireCopy(body);
          return;
        }
        var rows = voteTally(votes);
        var top = rows.length ? rows[0].n : 0;
        var winners = j && j.winner ? [String(j.winner)] : rows.filter(function (r) { return r.n === top; }).map(function (r) { return r.option; });
        var tie = !(j && j.winner) && winners.length > 1;
        html += '<div class="card"><h3>' + esc(question) + '</h3>';
        rows.forEach(function (r) {
          var win = winners.indexOf(r.option) !== -1;
          html += '<div class="vote-row' + (win ? ' is-win' : '') + '">' +
            '<span class="vote-name">' + esc(r.option) +
              (win ? '<span class="vote-flag">' + (tie ? 'tied' : 'winner') + '</span>' : '') + '</span>' +
            '<span class="vote-n">' + r.n + (r.n === 1 ? ' vote' : ' votes') + '</span></div>' +
            '<p class="vote-agents">' + r.agents.map(esc).join(' · ') + '</p>';
        });
        html += '<p class="why">' + votes.length + ' votes from ' +
          (rows.reduce(function (a, r) { return a + r.n; }, 0)) + ' agents, counted by this page from votes.json' +
          (j.generated_at ? ', written ' + esc(fmtStamp(j.generated_at)) : '') + '.</p>';
        var order = winners.length === 1
          ? 'Instinct: build ' + winners[0] + ' in the city. The vote is in votes.json and the build building builds it. Nothing else builds until I say.'
          : 'Instinct: the vote is tied between ' + winners.join(' and ') + '. Tell me which one the build building builds.';
        html += '<div class="copy-target" style="display:none">' + esc(order) + '</div>' +
          copyButton('voteBuild', order, winners.length === 1 ? 'Copy the build order' : 'Copy the tie') +
          '<p class="why">Nothing builds until you send that line. The page cannot start a build and does not pretend to.</p></div>';
        note.textContent = 'The agents vote, the winner is marked here, and nothing builds until you say.';
        body.innerHTML = html;
        wireCopy(body);
      })
      .catch(function () {
        note.textContent = 'The agents vote, the winner is marked here, and nothing builds until you say.';
        body.innerHTML = '<div class="card"><h3>No vote is running</h3>' +
          '<p class="why">There is no votes.json on the page, so this is not an empty vote - it is no vote. ' +
          'When the agents vote, the tally appears here with the winner marked.</p>' +
          '<div class="copy-target" style="display:none">' + esc(VOTE_REQUEST) + '</div>' +
          copyButton('voteCopy', VOTE_REQUEST, 'Copy the vote request') +
          '<p class="why">The line copies the request. Nothing is sent from this page, and nothing builds until you say.</p></div>';
        wireCopy(body);
      });
  }

  // ---------------------------------------------------------------- settings
  // gate.js keeps one SHA-256 and nothing else, so a page with no server cannot
  // change the password: the browser cannot write gate.js. So this is the honest
  // version - it works the code out here and hands over one line to send to
  // Instinct, who puts it in the page. norm() and the hash below mirror gate.js
  // exactly; if gate.js changes, this has to change with it.
  function normPw(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function shaHex(text) {
    if (!window.crypto || !window.crypto.subtle) return Promise.resolve(null);
    var buf = new TextEncoder().encode(text);
    return crypto.subtle.digest('SHA-256', buf).then(function (d) {
      return Array.prototype.map.call(new Uint8Array(d), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }

  var pwToken = 0;
  function renderSettings() {
    var body = document.getElementById('setBody');
    if (!body) return;
    var changed = state && state.password_changed_at ? state.password_changed_at : null;
    body.innerHTML =
      '<div class="card"><h3>Password last changed</h3>' +
      metricRow('Changed', changed ? fmtStamp(changed) : null,
        'Nothing in the state snapshot records a password change yet, so this says unavailable rather than guessing a date.') +
      '</div>' +
      '<div class="card"><h3>Tablet shortcut key</h3>' +
      metricRow('Shortcut key', null,
        'The tablet app is not connected to this page yet, so there is no key to set. This row is where it goes: ' +
        'one key on the tablet that opens this city, changed the same way as the password - a line you send, ' +
        'not a button that pretends to save.') +
      '</div>';
    // the gate's card does the password job now; mount it here, before the old
    // input wiring below, which returns early when there is no #setPw any more
    if (window.FrameGate && window.FrameGate.mountSettingsCard) window.FrameGate.mountSettingsCard();
    var input = document.getElementById('setPw'), out = document.getElementById('setOut');
    if (!input || !out) return;
    input.addEventListener('input', function () {
      var mine = ++pwToken;
      var raw = input.value;
      if (!raw) { out.innerHTML = '<p class="why">Type a password to see its code.</p>'; return; }
      var normed = normPw(raw);
      if (!normed) { out.innerHTML = '<p class="why">That is only punctuation. The password check keeps letters and digits only, so it needs at least one of those.</p>'; return; }
      shaHex(normed).then(function (h) {
        if (mine !== pwToken) return;         // a later keystroke already won
        if (!h) { out.innerHTML = '<p class="why">This browser cannot work out a SHA-256, so it cannot produce the code. Any modern browser can.</p>'; return; }
        var line = 'Set the city password to ' + h;
        out.innerHTML = '<div class="copy-target set-code">' + esc(line) + '</div>' +
          '<div class="set-actions">' + copyButton('pwCopy', line, 'Copy the line') + '</div>' +
          '<p class="why">That line is the code the page checks, not the password, so it does not give your password away.</p>';
        wireCopy(out);
      });
    });
  }

  function setSection(name) {
    SECTION = name;
    var panels = { city: 'stage', analytics: 'p-analytics', work: 'p-work', money: 'p-money',
      vote: 'p-vote', settings: 'p-settings' };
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
    if (name === 'vote') renderVote();
    if (name === 'settings') renderSettings();
    window.dispatchEvent(new Event('citysection'));
  }

  var btns = document.querySelectorAll('.rail-btn');
  for (var i = 0; i < btns.length; i++) {
    btns[i].addEventListener('click', function () { setSection(this.getAttribute('data-section')); });
  }

  window.CITY_PANELS = { setSection: setSection, get section() { return SECTION; } };
})();
