/* Frame Gate v2 - one password screen in front of every page we run.
 *
 * What it is: a lock on the front door of a static site. The page hashes what
 * you type and compares it with a SHA-256 kept in this file. Nothing is sent
 * anywhere and no server is involved.
 *
 * What it is not: real access control. Anyone who opens the page source can
 * read the hashes and this code, and a static host will serve the files to
 * anyone who asks for them by name. It stops a visitor who finds the link. It
 * does not stop someone determined. Real access control needs a server that
 * refuses to send the files - the private backend.
 *
 * Nothing here is a plaintext password: only SHA-256 hashes, of the password as
 * typed and of its normalised form (capitals and punctuation ignored, which is
 * what the Settings card in panels.js produces).
 */
(function () {
  'use strict';

  if (window.FrameGate && window.FrameGate.version === '2') return;

  var TOKEN_KEY = 'framegate.token.v2';    // the hash that unlocked this device
  var DEVICE_KEY = 'framegate.device.v2';  // a password changed on this device (hash only)
  var LOCK_CLASS = 'fsg-locked';
  var GATE_ID = 'fsGate';
  var SHEET_ID = 'fsGateSheet';

  // Two hashes, one password: the exact string and its normalised form.
  var SEED = [
    '3504e3e9c23ec6939f48a727e007122e0c734edb88f364980d28200ffc86694a',
    '34eb76580413314401a021bddd9c74547d15a1a70cbb30394df749b86cbc119d'
  ];

  var failures = 0;
  var busyUntil = 0;
  var remembered = true;

  function norm(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  function sha(text) {
    if (!window.crypto || !window.crypto.subtle) return Promise.resolve(null);
    var buf = new TextEncoder().encode(text);
    return crypto.subtle.digest('SHA-256', buf).then(function (d) {
      var out = '';
      var bytes = new Uint8Array(d);
      for (var i = 0; i < bytes.length; i++) out += ('0' + bytes[i].toString(16)).slice(-2);
      return out;
    }).catch(function () { return null; });
  }

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) {
    try { localStorage.setItem(k, v); return true; }
    catch (e) { remembered = false; return false; }
  }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  function accepted() {
    var dev = lsGet(DEVICE_KEY);
    return dev ? SEED.concat([dev]) : SEED.slice();
  }

  function unlocked() {
    var t = lsGet(TOKEN_KEY);
    return !!t && accepted().indexOf(t) >= 0;
  }

  // Both the typed string and its normalised form are tried, so capitals,
  // spaces and punctuation cannot lock him out of his own dashboard.
  function match(input) {
    var raw = String(input == null ? '' : input).trim();
    if (!raw) return Promise.resolve(null);
    var forms = [raw];
    var n = norm(raw);
    if (n && n !== raw) forms.push(n);
    return Promise.all(forms.map(sha)).then(function (list) {
      var ok = accepted();
      for (var i = 0; i < list.length; i++) {
        if (list[i] && ok.indexOf(list[i]) >= 0) return list[i];
      }
      return null;
    });
  }

  // ------------------------------------------------------------------ style
  var CSS_GATE = [
    'html.' + LOCK_CLASS + '{overflow:hidden}',
    '#' + GATE_ID + '{display:none}',
    'html.' + LOCK_CLASS + ' #' + GATE_ID + '{display:flex}',
    'html.' + LOCK_CLASS + ' body>*:not(#' + GATE_ID + '){visibility:hidden!important}',
    '#' + GATE_ID + '{position:fixed;inset:0;z-index:2147483000;align-items:center;',
    '  justify-content:center;padding:24px;background:#f7efe1;',
    '  background-image:radial-gradient(120% 80% at 50% 0%,#fffdf7 0%,#f7efe1 55%,#f0e5d2 100%);',
    '  color:#2f2418;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;',
    '  -webkit-text-size-adjust:100%}',
    '#' + GATE_ID + ' .fsg-card{width:100%;max-width:340px;background:#fffdf7;border:1px solid rgba(122,92,58,.22);',
    '  border-radius:16px;padding:22px 20px 18px;box-shadow:0 18px 44px -20px rgba(70,48,20,.45)}',
    '#' + GATE_ID + ' .fsg-mark{width:34px;height:34px;border-radius:9px;background:#0e0e11;display:flex;',
    '  align-items:center;justify-content:center;margin-bottom:12px}',
    '#' + GATE_ID + ' .fsg-mark svg{width:20px;height:20px;display:block}',
    '#' + GATE_ID + ' h1{margin:0 0 4px;font-size:16px;font-weight:650;letter-spacing:-.01em}',
    '#' + GATE_ID + ' p{margin:0 0 14px;font-size:12.5px;line-height:1.5;color:#7c6448}',
    '#' + GATE_ID + ' label{display:block;font-size:10px;letter-spacing:.08em;text-transform:uppercase;',
    '  color:#9a8264;font-weight:650;margin:0 0 6px}',
    '#' + GATE_ID + ' input{width:100%;box-sizing:border-box;padding:11px 12px;border-radius:10px;',
    '  border:1px solid rgba(122,92,58,.30);background:#fffef9;color:#2f2418;font:inherit;font-size:15px}',
    '#' + GATE_ID + ' input:focus{outline:none;border-color:#e8c36b;box-shadow:0 0 0 3px rgba(232,195,107,.28)}',
    '#' + GATE_ID + ' button{width:100%;box-sizing:border-box;margin-top:10px;padding:11px 12px;border-radius:10px;',
    '  border:0;background:#0e0e11;color:#f7efe1;font:inherit;font-weight:600;font-size:13.5px;cursor:pointer}',
    '#' + GATE_ID + ' button:disabled{opacity:.5;cursor:default}',
    '#' + GATE_ID + ' button.ghost{background:transparent;color:#2f2418;border:1px solid rgba(122,92,58,.28);margin-top:8px}',
    '#' + GATE_ID + ' .fsg-err{min-height:16px;margin-top:9px;font-size:12px;color:#c2503f}',
    '#' + GATE_ID + ' .fsg-fine{margin:14px 0 0;font-size:11px;line-height:1.45;color:#9a8264}',
    '#' + GATE_ID + ' .fsg-keep{margin:11px 0 0;font-size:11.5px;color:#7c6448}',
].join('\n');

  var CSS_SHEET = [
    '#' + SHEET_ID + '{position:fixed;inset:0;z-index:2147483001;display:flex;align-items:center;',
    '  justify-content:center;padding:20px;background:rgba(20,14,6,.42);',
    '  font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#2f2418}',
    '#' + SHEET_ID + ' .fsg-card{width:100%;max-width:380px;max-height:86vh;overflow:auto;background:#fffdf7;',
    '  border:1px solid rgba(122,92,58,.22);border-radius:16px;padding:20px;box-shadow:0 24px 60px -24px rgba(0,0,0,.5)}',
    '#' + SHEET_ID + ' h2{margin:0 0 3px;font-size:15px;font-weight:650}',
    '#' + SHEET_ID + ' p{margin:0 0 12px;font-size:12.5px;line-height:1.5;color:#7c6448}',
    '#' + SHEET_ID + ' label{display:block;font-size:10px;letter-spacing:.08em;text-transform:uppercase;',
    '  color:#9a8264;font-weight:650;margin:12px 0 6px}',
    '#' + SHEET_ID + ' input{width:100%;box-sizing:border-box;padding:10px 11px;border-radius:9px;',
    '  border:1px solid rgba(122,92,58,.30);background:#fffef9;color:#2f2418;font:inherit;font-size:15px}',
    '#' + SHEET_ID + ' input:focus{outline:none;border-color:#e8c36b;box-shadow:0 0 0 3px rgba(232,195,107,.28)}',
    '#' + SHEET_ID + ' button{width:100%;box-sizing:border-box;margin-top:10px;padding:10px 12px;border-radius:9px;',
    '  border:0;background:#0e0e11;color:#f7efe1;font:inherit;font-weight:600;font-size:13px;cursor:pointer}',
    '#' + SHEET_ID + ' button.ghost{background:transparent;color:#2f2418;border:1px solid rgba(122,92,58,.28)}',
    '#' + SHEET_ID + ' .fsg-line{margin-top:10px;padding:9px 10px;border-radius:9px;background:#f4ecdd;',
    '  border:1px dashed rgba(122,92,58,.34);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;',
    '  font-size:11px;line-height:1.5;word-break:break-all;color:#5d4a34;user-select:all;-webkit-user-select:all}',
    '#' + SHEET_ID + ' .fsg-msg{min-height:16px;margin-top:8px;font-size:12px;color:#4c7a4f}',
    '#' + SHEET_ID + ' .fsg-bad{color:#c2503f}',
    '#' + SHEET_ID + ' .fsg-hr{height:1px;background:rgba(122,92,58,.16);margin:16px 0 4px;border:0}',
    '#' + SHEET_ID + ' .fsg-fine{font-size:11px;color:#9a8264;margin:10px 0 0}',
    '@media (max-width:420px){#' + GATE_ID + '{padding:16px}#' + GATE_ID + ' .fsg-card{padding:20px 16px 16px}}'
  ].join('\n');

  var CSS = CSS_GATE + '\n' + CSS_SHEET;

  var HEX = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 7l8 4.6v9.2L16 25.4 8 20.8v-9.2z" fill="#f5d12c"/></svg>';

  // Two sheets, injected separately: a page that carries the lock's CSS inline
  // (the static lock) must still get the styles for the password sheet, which is
  // built by this file and cannot be in the page.
  function injectCSS() {
    var head = document.head || document.documentElement;
    if (!document.getElementById('fsgCss') && !document.getElementById('fsGateCSS')) {
      var a = document.createElement('style');
      a.id = 'fsGateCSS';
      a.textContent = CSS_GATE;
      head.appendChild(a);
    }
    if (!document.getElementById('fsGateSheetCSS')) {
      var b = document.createElement('style');
      b.id = 'fsGateSheetCSS';
      b.textContent = CSS_SHEET;
      head.appendChild(b);
    }
  }

  function pageName() {
    var el = document.querySelector('script[data-fsg-name]');
    var name = el && el.getAttribute('data-fsg-name');
    if (name) return name;
    var t = (document.title || '').split(/[—-]/)[0].trim();
    return t || 'This page';
  }

  // ------------------------------------------------------------------- gate
  function paintGate() {
    var existing = document.getElementById(GATE_ID);
    if (existing) { adoptGate(existing); return; }
    var wrap = document.createElement('div');
    wrap.id = GATE_ID;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'fsgTitle');
    wrap.innerHTML = [
      '<form class="fsg-card" autocomplete="on" novalidate>',
      '<div class="fsg-mark">' + HEX + '</div>',
      '<h1 id="fsgTitle"></h1>',
      '<p>Private. Enter the password to open it.</p>',
      '<input type="text" name="username" autocomplete="username" value="operations city" style="display:none" aria-hidden="true" tabindex="-1">',
      '<label for="fsgPw">Password</label>',
      '<input id="fsgPw" name="password" type="password" autocomplete="current-password"',
      ' autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="password" aria-describedby="fsgErr">',
      '<button type="submit" id="fsgGo">Open</button>',
      '<div class="fsg-err" id="fsgErr" role="alert" aria-live="polite"></div>',
      '<p class="fsg-keep">It remembers this device, so you type it once, not every visit.</p>',
      '<p class="fsg-fine">A password screen, not a vault: it keeps out anyone who finds the link, ' +
      'not someone who reads the page source.</p>',
      '</form>'
    ].join('');
    document.body.appendChild(wrap);
    adoptGate(wrap);
  }

  // The lock is written into the page as plain HTML so it paints with the first
  // byte; this only finds its parts and makes them work.
  function adoptGate(wrap) {
    if (wrap.getAttribute('data-wired') === '1') return;
    wrap.setAttribute('data-wired', '1');
    var title = wrap.querySelector('#fsgTitle');
    if (title && !title.textContent.trim()) title.textContent = pageName();
    var input = wrap.querySelector('#fsgPw');
    var err = wrap.querySelector('#fsgErr');
    var go = wrap.querySelector('#fsgGo');
    var form = wrap.querySelector('form');
    if (!input || !err || !go || !form) return;

    if (!window.crypto || !window.crypto.subtle) {
      err.textContent = 'This browser cannot check a password on a plain connection. Open the page over https.';
      go.disabled = true;
      return;
    }
    setTimeout(function () { try { input.focus(); } catch (e) {} }, 40);

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (Date.now() < busyUntil) return;
      err.textContent = '';
      var value = input.value;
      if (!value) { err.textContent = 'Type the password.'; return; }
      go.disabled = true;
      match(value).then(function (hit) {
        go.disabled = false;
        if (hit) {
          lsSet(TOKEN_KEY, hit);
          input.value = '';
          openUp();
        } else {
          failures++;
          input.value = '';
          try { input.focus(); } catch (e2) {}
          if (failures >= 4) {
            busyUntil = Date.now() + 2000;
            err.textContent = 'That password is not right. Wait a moment before trying again.';
          } else {
            err.textContent = 'That password is not right.';
          }
        }
      });
    });
  }

  function openUp() {
    var gate = document.getElementById(GATE_ID);
    if (gate) gate.remove();   // the static lock leaves the page once it is open
    document.documentElement.classList.remove(LOCK_CLASS);
    try { window.dispatchEvent(new Event('framegate:unlocked')); } catch (e) {}
  }

  function lockDown() {
    lsDel(TOKEN_KEY);
    closeSheet();
    injectCSS();
    document.documentElement.classList.add(LOCK_CLASS);
    paintGate();
  }

  // ------------------------------------------------------- settings entry
  // There is no floating button: the city's camera module owns the bottom-right
  // corner on the phone. The way in is the Settings section he already has, so
  // the gate puts one card at the top of that panel and keeps it there when the
  // panel is re-rendered.
  var CARD_ID = 'fsgSetCard';

  function settingsEntry() {
    var body = document.getElementById('setBody');
    if (!body || !document.body.contains(body)) return;
    if (document.getElementById(CARD_ID)) return;
    // A page can place its own entry: any element with data-framegate="open".
    if (body.querySelector('[data-framegate="open"]')) return;

    var card = document.createElement('div');
    card.id = CARD_ID;
    card.className = 'card';
    card.innerHTML = [
      '<h3>The password on this device</h3>',
      '<p style="margin:0 0 10px;font-size:12px;line-height:1.5;color:#7c6448">',
      'Change it here and it works on this device straight away. You also get the line to send for everywhere.</p>',
      '<button type="button" id="fsgSetOpen" style="width:100%;padding:10px 12px;border-radius:9px;border:0;',
      'background:#0e0e11;color:#f7efe1;font:inherit;font-weight:600;font-size:13px;cursor:pointer">Change the password</button>'
    ].join('');
    body.insertBefore(card, body.firstChild);
    card.querySelector('#fsgSetOpen').addEventListener('click', openSheet);
  }

  // ---------------------------------------------------------------- settings
  function closeSheet() {
    var s = document.getElementById(SHEET_ID);
    if (s) s.remove();
  }

  function openSheet() {
    if (document.getElementById(SHEET_ID)) return;
    injectCSS();
    var wrap = document.createElement('div');
    wrap.id = SHEET_ID;
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.innerHTML = [
      '<div class="fsg-card">',
      '<h2>The password</h2>',
      '<p>Change it here, or forget this device so it asks again.</p>',
      '<label for="fsgNew">New password</label>',
      '<input id="fsgNew" type="password" autocomplete="new-password" autocapitalize="none" spellcheck="false" placeholder="new password">',
      '<label for="fsgNew2">Again</label>',
      '<input id="fsgNew2" type="password" autocomplete="new-password" autocapitalize="none" spellcheck="false" placeholder="same password">',
      '<button type="button" id="fsgSet">Set it on this device</button>',
      '<div class="fsg-msg" id="fsgMsg" role="status" aria-live="polite"></div>',
      '<hr class="fsg-hr">',
      '<button type="button" class="ghost" id="fsgForget">Forget this device</button>',
      '<button type="button" class="ghost" id="fsgClose">Close</button>',
      '<p class="fsg-fine">On this device the new password works straight away. The old password still opens ' +
      'the site until Instinct publishes the change, so send Instinct the line.</p>',
      '</div>'
    ].join('');
    document.body.appendChild(wrap);

    var n1 = wrap.querySelector('#fsgNew');
    var n2 = wrap.querySelector('#fsgNew2');
    var msg = wrap.querySelector('#fsgMsg');
    setTimeout(function () { try { n1.focus(); } catch (e) {} }, 30);

    wrap.addEventListener('click', function (e) { if (e.target === wrap) closeSheet(); });
    wrap.querySelector('#fsgClose').addEventListener('click', closeSheet);
    wrap.querySelector('#fsgForget').addEventListener('click', function () {
      lsDel(TOKEN_KEY);
      lsDel(DEVICE_KEY);
      lockDown();
    });

    wrap.querySelector('#fsgSet').addEventListener('click', function () {
      msg.className = 'fsg-msg';
      msg.textContent = '';
      var a = n1.value;
      var b = n2.value;
      var n = norm(a);
      if (!a) { msg.className = 'fsg-msg fsg-bad'; msg.textContent = 'Type the new password.'; return; }
      if (n.length < 4) { msg.className = 'fsg-msg fsg-bad'; msg.textContent = 'At least four letters or numbers.'; return; }
      if (a !== b) { msg.className = 'fsg-msg fsg-bad'; msg.textContent = 'The two do not match.'; return; }
      sha(n).then(function (h) {
        if (!h) { msg.className = 'fsg-msg fsg-bad'; msg.textContent = 'This browser cannot work out a hash.'; return; }
        if (SEED.indexOf(h) >= 0) {
          msg.className = 'fsg-msg';
          msg.textContent = 'That is the password it already has.';
          return;
        }
        var saved = lsSet(DEVICE_KEY, h);
        lsSet(TOKEN_KEY, h);
        n1.value = ''; n2.value = '';
        msg.className = 'fsg-msg';
        msg.textContent = saved
          ? 'This password works on this device now. Send Instinct this line to make it the only one:'
          : 'This browser will not store it, so it lasts until you close the page. Send Instinct this line to make it the only one:';
        var line = document.createElement('div');
        line.className = 'fsg-line';
        line.id = 'fsgLine';
        line.textContent = 'Set the city password to ' + h;
        msg.parentNode.insertBefore(line, msg.nextSibling);
        var copy = document.createElement('button');
        copy.type = 'button';
        copy.className = 'ghost';
        copy.textContent = 'Copy the line';
        copy.addEventListener('click', function () {
          var text = 'Set the city password to ' + h;
          var done = function () { copy.textContent = 'Copied'; setTimeout(function () { copy.textContent = 'Copy the line'; }, 1600); };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, function () { selectLine(); });
          } else selectLine();
          function selectLine() {
            var el = document.getElementById('fsgLine');
            if (!el) return;
            var r = document.createRange();
            r.selectNodeContents(el);
            var sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(r);
            copy.textContent = 'Select it and copy';
          }
        });
        line.parentNode.insertBefore(copy, line.nextSibling);
      });
    });
  }

  // -------------------------------------------------------------------- boot
  // The class goes on before the body is parsed, so the page never flashes its
  // contents for a frame while the password is being checked.
  injectCSS();
  // The class may already be in the page's HTML so the lock paints with the first
  // byte; this sets it either way, so a remembered device is never left staring at
  // its own lock.
  if (unlocked()) document.documentElement.classList.remove(LOCK_CLASS);
  else document.documentElement.classList.add(LOCK_CLASS);

  // Paint as soon as <body> exists, not at DOMContentLoaded: this file sits in the
  // head, and a page that loads a big script before </body> would otherwise leave a
  // blank screen where the password box belongs.
  function boot() {
    if (unlocked()) return;
    if (document.body) { paintGate(); return; }
    requestAnimationFrame(boot);
  }
  boot();

  window.FrameGate = {
    version: '2',
    isUnlocked: function () { return unlocked(); },
    openSettings: openSheet,        // window.FrameGate.openSettings()
    mountSettingsCard: settingsEntry,  // idempotent: panels.js calls this after it writes #setBody
    lock: lockDown,
    // for the desk's own screenshots: set this before the page loads, or call it
    unlockWithToken: function (hash) { if (hash) { lsSet(TOKEN_KEY, hash); openUp(); } }
  };
})();
