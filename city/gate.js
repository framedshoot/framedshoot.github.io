// A code screen in front of the city. Honest about what it is: this stops a
// person who finds the link from wandering in. It does not stop anyone who
// reads the page source, because everything here runs in their browser.
(function () {
  var HASH = '34eb76580413314401a021bddd9c74547d15a1a70cbb30394df749b86cbc119d';
  var KEY = 'city-gate-v1';

  function norm(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  function sha(text) {
    if (!window.crypto || !window.crypto.subtle) return Promise.resolve(null);
    var buf = new TextEncoder().encode(text);
    return crypto.subtle.digest('SHA-256', buf).then(function (d) {
      return Array.prototype.map.call(new Uint8Array(d), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }

  function unlocked() {
    try { return localStorage.getItem(KEY) === HASH; } catch (e) { return false; }
  }

  function paint() {
    var el = document.createElement('div');
    el.id = 'cityGate';
    el.innerHTML = [
      '<style>',
      '#cityGate{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;',
      'background:#14172a;color:#f4ecd8;font:14px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;padding:24px}',
      '#cityGate .card{width:100%;max-width:340px;background:#1c2036;border:1px solid rgba(244,236,216,.16);',
      'border-radius:14px;padding:22px 20px}',
      '#cityGate h1{margin:0 0 4px;font-size:15px;letter-spacing:.08em;text-transform:uppercase}',
      '#cityGate p{margin:0 0 14px;color:#a9a08a;font-size:12.5px}',
      '#cityGate input{width:100%;padding:11px 12px;border-radius:9px;border:1px solid rgba(244,236,216,.25);',
      'background:#0f1220;color:#f4ecd8;font:inherit;letter-spacing:.06em}',
      '#cityGate button{margin-top:10px;width:100%;padding:11px 12px;border-radius:9px;border:0;background:#f4ecd8;',
      'color:#1a1c2e;font:inherit;font-weight:600;cursor:pointer}',
      '#cityGate .err{margin-top:10px;color:#e0776a;font-size:12px;min-height:16px}',
      '#cityGate .fine{margin-top:14px;color:#6f6857;font-size:11px}',
      '</style>',
      '<form class="card" autocomplete="off">',
      '<h1>Operations City</h1>',
      '<p>This page is private. Enter the password.</p>',
      '<input id="gateCode" type="password" inputmode="text" autocapitalize="none" autocomplete="current-password" spellcheck="false" placeholder="password" aria-label="Password">',
      '<button type="submit">Open</button>',
      '<div class="err" id="gateErr"></div>',
      '<div class="fine">A password screen, not a vault: it keeps out anyone who finds the link, not someone who reads the page source.</div>',
      '</form>'
    ].join('');
    document.body.appendChild(el);
    var input = el.querySelector('#gateCode');
    var err = el.querySelector('#gateErr');
    setTimeout(function () { input.focus(); }, 40);
    el.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      err.textContent = '';
      sha(norm(input.value)).then(function (h) {
        if (h === HASH) {
          try { localStorage.setItem(KEY, HASH); } catch (e2) {}
          el.remove();
          document.documentElement.classList.remove('gated');
          window.dispatchEvent(new Event('cityunlocked'));
        } else {
          err.textContent = h ? 'That password is not right.' : 'This browser cannot check the password.';
        }
      });
    });
  }

  function boot() {
    if (unlocked()) { document.documentElement.classList.remove('gated'); return; }
    document.documentElement.classList.add('gated');
    paint();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
