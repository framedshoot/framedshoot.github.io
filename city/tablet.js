// Operations City - the tablet.
//
// One file, no dependencies, no build step. It is the bridge between the 3D room
// and the dashboards: in first person you are standing inside a building and
// cannot reach the sections, so the tablet comes out of your pocket and shows
// the same numbers the city page shows.
//
//   <script src="tablet.js"></script>
//   CITY_TABLET.init({ getState: function () { return state; } });
//
// Then: G (or whatever key the user set in Settings), or the on-screen button.
// Pressing it again puts it away. Nothing here stops the page's own keys, so a
// walk in progress keeps walking.
(function () {
  'use strict';

  var KEY_STORE = 'city.tabletKey';       // shared with Settings, one source
  var DEFAULT_KEY = 'G';

  var S = {
    key: DEFAULT_KEY,
    open: false,
    el: null, dev: null, screen: null, btn: null,
    getState: null,
    stateUrl: 'state.json',
    avoid: null,
    built: false,
    busy: false,
    showAll: false
  };

  // ---------------------------------------------------------------- styles
  function injectCss() {
    if (document.getElementById('city-tablet-css')) return;
    var css = [
      '#cityTablet{position:fixed;inset:0;z-index:9000;display:flex;align-items:flex-end;justify-content:flex-start;',
      'padding:10px 0 10px 14px;pointer-events:none;',
      'font:13px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}',
      '#cityTablet[hidden]{display:none}',
      /* the device comes up out of the bottom of the screen, tilted, and settles */
      '#cityTablet .dev{pointer-events:auto;width:min(352px,calc(100% - 20px));',
      'background:linear-gradient(180deg,#151a2b,#0a0c14);border:2px solid #2c3350;border-radius:18px;',
      'padding:9px 9px 7px;box-shadow:0 26px 60px rgba(0,0,0,.66),0 2px 0 rgba(255,255,255,.06) inset;',
      'transform:translateY(118%) rotate(7deg) scale(.9) perspective(900px) rotateX(0deg);opacity:0;transform-origin:50% 100%;',
      'transition:transform .44s cubic-bezier(.2,1.08,.28,1),opacity .26s ease}',
      '#cityTablet.is-out .dev{transform:translateY(0) rotate(0) scale(1) perspective(900px) rotateX(4deg);opacity:1}',
      '#cityTablet .cam{width:5px;height:5px;border-radius:50%;background:#2f3a52;margin:0 auto 6px}',
      '#cityTablet .scr{background:#10131f;border-radius:10px;padding:11px 12px 9px;color:#f4ecd8;',
      'max-height:calc(100vh - 96px);overflow:auto;-webkit-overflow-scrolling:touch;',
      'box-shadow:0 0 0 1px rgba(255,255,255,.05) inset}',
      '#cityTablet .tbar{display:flex;align-items:baseline;gap:8px;border-bottom:1px solid rgba(244,236,216,.15);padding-bottom:7px}',
      '#cityTablet .tbar b{font-size:13px;letter-spacing:.07em;text-transform:uppercase}',
      '#cityTablet .tbar span{margin-left:auto;font-size:10.5px;color:#a9a08a}',
      '#cityTablet .big{display:flex;gap:10px;margin:11px 0 2px}',
      '#cityTablet .big div{flex:1 1 0}',
      '#cityTablet .big em{display:block;font-style:normal;font-size:22px;font-weight:700;line-height:1.1;font-variant-numeric:tabular-nums}',
      '#cityTablet .big small{font-size:10.5px;color:#a9a08a}',
      '#cityTablet h3{margin:10px 0 3px;font-size:9.5px;letter-spacing:.12em;text-transform:uppercase;color:#a9a08a}',
      '#cityTablet .li{display:flex;align-items:baseline;gap:8px;padding:2px 0;font-size:12px}',
      '#cityTablet .li .nm{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '#cityTablet .li .nm i{font-style:normal;color:#8f8875}',
      '#cityTablet .li .v{font-variant-numeric:tabular-nums;color:#bdb4a0;font-size:11px;text-align:right}',
      '#cityTablet .li .v.hot{color:#d99a1f}',
      '#cityTablet .none{color:#a9a08a;font-size:11.5px;padding:2px 0}',
      '#cityTablet .more{display:block;width:100%;text-align:left;background:none;border:0;padding:3px 0 1px;',
      'color:#d9cfae;font:inherit;font-size:11px;cursor:pointer;text-decoration:underline;text-underline-offset:2px}',
      '#cityTablet .scr.is-scroll{-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 20px),rgba(0,0,0,.12));',
      'mask-image:linear-gradient(180deg,#000 calc(100% - 20px),rgba(0,0,0,.12))}',
      '#cityTablet .tfoot{margin-top:8px;border-top:1px solid rgba(244,236,216,.15);padding-top:6px;font-size:10px;color:#8f8875}',
      '#cityTablet .hint{text-align:center;font-size:10px;color:#8f8875;margin-top:5px}',
      /* the button, for a phone with no keyboard */
      '#cityTabletBtn{position:fixed;right:12px;bottom:12px;z-index:8999;display:inline-flex;align-items:center;gap:7px;',
      'padding:9px 13px;border-radius:999px;border:1px solid rgba(244,236,216,.3);background:rgba(14,17,30,.92);',
      'color:#f4ecd8;font:12px/1 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;',
      'box-shadow:0 8px 22px rgba(0,0,0,.45)}',
      '#cityTabletBtn[hidden]{display:none}',
      '#cityTabletBtn kbd{font:inherit;font-size:11px;background:rgba(244,236,216,.15);border-radius:4px;padding:1px 5px}',
      '#cityTabletBtn:active{transform:translateY(1px)}',
      '@media (max-width:780px){#cityTabletBtn{padding:8px 11px}',
      '#cityTablet{align-items:flex-end;justify-content:center;padding:0}',
      '#cityTablet .dev{width:calc(100% - 16px);margin-bottom:10px;padding:7px 7px 5px}',
      '#cityTablet .scr{max-height:calc(100vh - 190px);padding:10px 11px 8px}',
      '#cityTablet .big em{font-size:20px}',
      '#cityTablet .scr.is-scroll{-webkit-mask-image:linear-gradient(180deg,#000 calc(100% - 20px),rgba(0,0,0,.12));',
      'mask-image:linear-gradient(180deg,#000 calc(100% - 20px),rgba(0,0,0,.12))}',
      '#cityTablet .tfoot{display:none}',
      '#cityTablet h3{margin:8px 0 2px}',
      '#cityTablet .big{margin:9px 0 1px}}'
    ].join('');
    var st = document.createElement('style');
    st.id = 'city-tablet-css';
    st.textContent = css;
    document.head.appendChild(st);
  }

  // ---------------------------------------------------------------- helpers
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function nz(v) { return (typeof v === 'number') ? String(v) : '\u2014'; }

  function fmtWhen(iso) {
    if (!iso) return null;
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    try {
      return new Intl.DateTimeFormat('en-GB', {
        day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true
      }).format(d);
    } catch (e) { return String(iso).slice(0, 16).replace('T', ' '); }
  }

  function hoursUntil(iso) {
    if (!iso) return null;
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    return (d.getTime() - Date.now()) / 3600000;
  }

  // everything on the screen comes from state.json, the same file the city reads
  function summarise(state) {
    state = state || {};
    var totals = state.totals || {};
    var companies = (state.companies || []).map(function (c) {
      return {
        name: c.name || c.id,
        workers: c.workers, working: c.working, waiting: c.waiting, idle: c.idle, blocked: c.blocked,
        stuck: (typeof c.waiting === 'number' ? c.waiting : 0) + (typeof c.blocked === 'number' ? c.blocked : 0)
      };
    });
    function companyName(id) {
      var c = companies.filter(function (x) { return x.name === id; })[0];
      return c ? c.name : id;
    }
    var byId = {};
    (state.companies || []).forEach(function (c) { byId[c.id] = c.name || c.id; });
    var workers = state.workers || [];
    var stuck = workers.filter(function (w) { return w.state === 'waiting' || w.state === 'blocked'; })
      .map(function (w) { return { role: w.role || 'Desk', company: byId[w.company] || w.company, state: w.state }; });
    var due = workers.filter(function (w) { return !!w.expires; })
      .map(function (w) {
        var h = hoursUntil(w.expires);
        return { role: w.role || 'Desk', company: byId[w.company] || w.company, when: fmtWhen(w.expires), hours: (h === null ? null : Math.round(h)) };
      })
      .sort(function (a, b) { return (a.hours === null ? 1e9 : a.hours) - (b.hours === null ? 1e9 : b.hours); });

    return {
      asOf: fmtWhen(state.generated_at),
      totals: {
        workers: typeof totals.workers === 'number' ? totals.workers : null,
        working: typeof totals.working === 'number' ? totals.working : null,
        waiting: typeof totals.waiting === 'number' ? totals.waiting : null,
        idle: typeof totals.idle === 'number' ? totals.idle : null
      },
      buildings: companies.sort(function (a, b) { return b.stuck - a.stuck || b.workers - a.workers; }),
      stuck: stuck,
      due: due,
      money: (state.money && typeof state.money === 'object') ? state.money : null
    };
  }

  function paint(data) {
    var d = summarise(data);
    var phone = window.innerWidth <= 780;
    var h = '<div class="tbar"><b>Operations</b><span>' + (d.asOf ? 'as of ' + esc(d.asOf) : 'no stamp in the file') + '</span></div>';
    h += '<div class="big">' +
      '<div><em>' + nz(d.totals.workers) + '</em><small>people</small></div>' +
      '<div><em>' + nz(d.totals.working) + '</em><small>working</small></div>' +
      '<div><em>' + nz(d.totals.waiting) + '</em><small>waiting</small></div>' +
      '<div><em>' + nz(d.totals.idle) + '</em><small>idle</small></div>' +
      '</div>';

    // The tablet has to show itself whole, so the building list is the five that
    // matter (most stuck first) and the rest is one tap away - never a row sliced
    // off at the bottom edge.
    var bShow = S.showAll ? d.buildings : d.buildings.slice(0, 5);
    h += '<h3>Buildings and who is in them</h3>';
    if (!d.buildings.length) h += '<div class="none">No buildings recorded.</div>';
    bShow.forEach(function (b) {
      h += '<div class="li"><span class="nm">' + esc(b.name) + '</span>' +
        '<span class="v' + (b.stuck ? ' hot' : '') + '">' + nz(b.working) + '/' + nz(b.workers) + ' at work' +
        (b.stuck ? ' \u00b7 ' + b.stuck + ' stuck' : '') + '</span></div>';
    });
    if (d.buildings.length > 5) {
      h += '<button class="more" type="button" data-more="1">' +
        (S.showAll ? 'Show only the five that matter' : 'and ' + (d.buildings.length - 5) + ' more') + '</button>';
    }

    var stuckN = phone ? 2 : 3, dueN = phone ? 2 : 3;
    h += '<h3>Stuck</h3>';
    if (!d.stuck.length) h += '<div class="none">Nothing is waiting or blocked.</div>';
    d.stuck.slice(0, stuckN).forEach(function (s) {
      h += '<div class="li"><span class="nm">' + esc(s.role) + ' <i>' + esc(s.company) + '</i></span>' +
        '<span class="v hot">' + esc(s.state) + '</span></div>';
    });
    if (d.stuck.length > stuckN) h += '<div class="none">and ' + (d.stuck.length - stuckN) + ' more stuck</div>';

    h += '<h3>Due</h3>';
    if (!d.due.length) h += '<div class="none">Nothing has a deadline recorded.</div>';
    d.due.slice(0, dueN).forEach(function (s) {
      h += '<div class="li"><span class="nm">' + esc(s.role) + ' <i>' + esc(s.company) + '</i></span>' +
        '<span class="v">' + esc(s.when || '') +
        (s.hours != null ? ' \u00b7 ' + (s.hours < 1 ? 'under an hour' : s.hours + 'h') : '') + '</span></div>';
    });
    if (d.due.length > dueN) h += '<div class="none">and ' + (d.due.length - dueN) + ' more due</div>';

    if (phone) {
      h += '<div class="li" style="margin-top:6px"><span class="nm">Money</span><span class="v">' +
        (d.money ? esc(JSON.stringify(d.money)) : 'nothing recorded') + '</span></div>';
    } else {
      h += '<h3>Money</h3>';
      h += d.money
        ? '<div class="li"><span class="nm">recorded</span><span class="v">' + esc(JSON.stringify(d.money)) + '</span></div>'
        : '<div class="none">Nothing recorded. The city file carries no money figure.</div>';
    }
    h += '<div class="tfoot">From state.json, the same file the city page reads. Nothing here is estimated.</div>';
    S.screen.innerHTML = h;
    syncScroll();
    var more = S.screen.querySelector('[data-more]');
    if (more) more.addEventListener('click', function () { S.showAll = !S.showAll; paint(data); });
    S.hint.textContent = touchOnly() ? 'Tap outside to put it away' : (S.key + ' puts it away');
  }

  // when the list is long enough to scroll, fade the cut edge so it reads as
  // "there is more" instead of a row sliced off
  function syncScroll() {
    if (!S.screen) return;
    S.screen.classList.toggle('is-scroll', S.screen.scrollHeight > S.screen.clientHeight + 4);
  }

  function paintError() {
    S.screen.innerHTML = '<div class="tbar"><b>Operations</b><span>no reading</span></div>' +
      '<div class="none" style="padding:10px 0">The city file could not be read just now, so there are no numbers to show. Nothing here is estimated.</div>';
    S.hint.textContent = touchOnly() ? 'Tap outside to put it away' : (S.key + ' puts it away');
  }

  function touchOnly() {
    return window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  }

  // ---------------------------------------------------------------- build
  function build() {
    if (S.built) return;
    injectCss();

    var el = document.createElement('div');
    el.id = 'cityTablet';
    el.hidden = true;
    el.innerHTML =
      '<div class="dev" role="dialog" aria-label="Tablet">' +
        '<div class="cam"></div>' +
        '<div class="scr"></div>' +
        '<div class="hint"></div>' +
      '</div>';
    document.body.appendChild(el);
    S.el = el;
    S.dev = el.querySelector('.dev');
    S.screen = el.querySelector('.scr');
    S.hint = el.querySelector('.hint');

    // A tap outside puts it away. The overlay itself lets taps through, so the
    // page keeps working underneath; this listens on the way down and does not
    // cancel anything.
    document.addEventListener('pointerdown', function (e) {
      if (!S.open || !S.dev) return;
      if (S.dev.contains(e.target)) return;
      if (S.btn && S.btn.contains(e.target)) return;
      hide();
    }, true);

    var btn = document.createElement('button');
    btn.id = 'cityTabletBtn';
    btn.type = 'button';
    btn.innerHTML = 'Tablet <kbd>' + S.key + '</kbd>';
    btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); toggle(); });
    document.body.appendChild(btn);
    S.btn = btn;
    if (touchOnly()) btn.querySelector('kbd').style.display = 'none';

    S.built = true;
    paintKey();
    placeBtn();
    window.addEventListener('resize', placeBtn);
    // the page's bottom bar grows when its own content lands; follow it
    if (window.ResizeObserver && S.avoid) {
      var bar = document.querySelector(S.avoid);
      if (bar) new ResizeObserver(placeBtn).observe(bar);
    }
  }

  // A button that lands on top of the page's own controls is worse than no button.
  // If the page names a bar to keep clear (init({avoid:'#orders'})), the button
  // sits above it; otherwise it keeps out of the way in the corner.
  function placeBtn() {
    if (!S.btn) return;
    var bar = S.avoid ? document.querySelector(S.avoid) : null;
    var r = bar ? bar.getBoundingClientRect() : null;
    var clear = (r && r.height > 0 && r.bottom > window.innerHeight - 4) ? (window.innerHeight - r.top + 10) : 0;
    // the tablet itself keeps clear of that bar too, so the page's own controls
    // are never half-covered by a device floating over them
    if (S.el) S.el.style.paddingBottom = (clear ? Math.round(clear) + 10 : 10) + 'px';
    if (S.screen) {
      S.screen.style.maxHeight = Math.max(220, window.innerHeight - clear - 96) + 'px';
      syncScroll();
    }
    S.btn.style.right = '12px';
    if (clear) {
      S.btn.style.bottom = Math.round(clear) + 'px';
      S.btn.style.top = 'auto';
    } else if (window.innerWidth <= 780) {
      S.btn.style.bottom = 'auto';
      S.btn.style.top = '10px';
    } else {
      S.btn.style.bottom = '12px';
      S.btn.style.top = 'auto';
    }
  }

  function paintKey() {
    if (!S.btn) return;
    S.btn.innerHTML = 'Tablet <kbd>' + S.key + '</kbd>';
    if (touchOnly()) S.btn.querySelector('kbd').style.display = 'none';
  }

  // ---------------------------------------------------------------- data
  function load(done) {
    if (typeof S.getState === 'function') {
      var st = null;
      try { st = S.getState(); } catch (e) { st = null; }
      if (st) { done(st); return; }
    }
    fetch(S.stateUrl + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(done)
      .catch(function () { done(null); });
  }

  // ---------------------------------------------------------------- open / close
  function show() {
    build();
    if (S.open || S.busy) return;
    S.busy = true;
    S.open = true;
    S.el.hidden = false;
    // a hook for the page: anything it wants out of the way while the tablet is
    // out can key off this class
    document.documentElement.classList.add('city-tablet-open');
    if (S.btn) S.btn.hidden = true;
    placeBtn();
    load(function (st) { if (st) paint(st); else paintError(); });
    // read the layout once so the closed transform is the one it animates from
    void S.el.offsetHeight;
    S.el.classList.add('is-out');
    setTimeout(function () { S.busy = false; }, 460);
  }

  function hide() {
    build();
    if (!S.open) return;
    S.open = false;
    S.el.classList.remove('is-out');
    document.documentElement.classList.remove('city-tablet-open');
    if (S.btn) S.btn.hidden = false;
    setTimeout(function () { if (!S.open) S.el.hidden = true; }, 460);
  }

  function toggle() { if (S.open) hide(); else show(); }

  // ---------------------------------------------------------------- keys
  function readKey() {
    try {
      var k = localStorage.getItem(KEY_STORE);
      if (k && k.length === 1) return k.toUpperCase();
    } catch (e) {}
    return DEFAULT_KEY;
  }

  function setKey(k) {
    k = String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 1);
    if (!k) return S.key;
    S.key = k;
    try { localStorage.setItem(KEY_STORE, k); } catch (e) {}
    paintKey();
    placeBtn();
    if (S.open) paint_hint();
    return k;
  }

  function paint_hint() { if (S.hint) S.hint.textContent = touchOnly() ? 'Tap outside to put it away' : (S.key + ' puts it away'); }

  function bindKeys() {
    window.addEventListener('keydown', function (e) {
      var t = e.target || {};
      var tag = (t.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || t.isContentEditable) return;
      // never swallow the key: the room's own walk keys and the page's shortcuts
      // must keep working while the tablet is open
      if (e.repeat) return;
      if (e.key && e.key.toUpperCase() === S.key) { e.preventDefault(); toggle(); return; }
      if (e.key === 'Escape' && S.open) { e.preventDefault(); hide(); }
    }, false);
    // if Settings changes the key in another tab or another script, follow it
    window.addEventListener('storage', function (e) {
      if (e.key === KEY_STORE) { S.key = readKey(); paintKey(); paint_hint(); }
    });
  }

  // ---------------------------------------------------------------- api
  window.CITY_TABLET = {
    init: function (opts) {
      opts = opts || {};
      if (typeof opts.getState === 'function') S.getState = opts.getState;
      if (opts.stateUrl) S.stateUrl = opts.stateUrl;
      if (opts.avoid) S.avoid = opts.avoid;
      S.key = opts.key ? String(opts.key).toUpperCase() : readKey();
      build();
      bindKeys();
      return this;
    },
    show: show,
    hide: hide,
    toggle: toggle,
    isOpen: function () { return S.open; },
    setKey: setKey,
    getKey: function () { return S.key; },
    refresh: function () { if (S.open) load(function (st) { if (st) paint(st); else paintError(); }); },
    button: function () { build(); return S.btn; }
  };
})();
