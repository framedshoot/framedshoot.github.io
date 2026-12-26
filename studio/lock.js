(function () {
  'use strict';

  var PAYLOAD_URL = 'app.bin';
  var ITERATIONS = 310000;
  var PIN_KEY = 'framed_studio_v2_pin';

  var cipher = null;   // the encrypted bytes, fetched once per page load
  var warm = null;     // decrypted console, only while this page stays open
  var role = 'owner';

  function $(id) { return document.getElementById(id); }

  function toHex(bytes) {
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += ('0' + bytes[i].toString(16)).slice(-2);
    return out;
  }
  function fromHex(s) {
    var a = new Uint8Array(s.length / 2);
    for (var i = 0; i < a.length; i++) a[i] = parseInt(s.substr(i * 2, 2), 16);
    return a;
  }

  function setError(msg) {
    var el = $('err');
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.textContent = msg;
  }

  async function getCipher() {
    if (cipher) return cipher;
    var res = await fetch(PAYLOAD_URL, { cache: 'no-store', credentials: 'omit' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length < 64) throw new Error('payload too short');
    if (String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) !== 'FSA1') throw new Error('bad header');
    cipher = buf;
    return buf;
  }

  async function deriveKey(password, salt) {
    var base = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: ITERATIONS, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  }

  async function decryptConsole(password) {
    var buf = await getCipher();
    var salt = buf.subarray(4, 20);
    var iv = buf.subarray(20, 32);
    var ct = buf.subarray(32);
    var key = await deriveKey(password, salt);
    var plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, ct);
    return JSON.parse(new TextDecoder().decode(plain));
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('could not load ' + src)); };
      document.body.appendChild(s);
    });
  }

  async function mount() {
    if (!warm) return;
    var style = document.createElement('style');
    style.id = 'app-css';
    style.textContent = warm.css;
    document.head.appendChild(style);

    document.body.className = 'min-h-screen antialiased';
    var app = $('app');
    app.innerHTML = warm.html;
    app.hidden = false;
    $('lock').hidden = true;
    window.__framedRole = role;

    try {
      await loadScript('vendor/chart.js');
      await loadScript('vendor/lucide.js');
    } catch (e) {
      // charts and icons are cosmetic; the console still works without them
    }

    var url = URL.createObjectURL(new Blob([warm.js], { type: 'text/javascript' }));
    await new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = url;
      s.onload = function () { URL.revokeObjectURL(url); resolve(); };
      s.onerror = function () { reject(new Error('console script failed')); };
      document.body.appendChild(s);
    });
  }

  async function unlockWithPassword(e) {
    if (e) e.preventDefault();
    var pw = $('pwInput').value;
    if (!pw) { setError('Enter the dashboard password.'); return; }
    setError('');
    var btn = $('unlockBtn');
    btn.disabled = true;
    btn.textContent = 'Unlocking...';
    try {
      warm = await decryptConsole(pw);
      await mount();
      $('pwInput').value = '';
    } catch (err) {
      warm = null;
      var msg = String((err && err.message) || err);
      if (/HTTP|payload|header|load/.test(msg)) setError('Could not load the console. Check the connection and try again.');
      else setError('Wrong password.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Unlock Command Center';
    }
  }

  // --- quick-lock PIN: a convenience lock for a session that is already open ---

  function pinRecord() {
    try {
      var raw = localStorage.getItem(PIN_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  async function hashPin(pin, salt) {
    var base = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
    var bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: salt, iterations: 100000, hash: 'SHA-256' }, base, 256);
    return toHex(new Uint8Array(bits));
  }

  function showPasswordMode() {
    $('pinForm').hidden = true;
    $('pwForm').hidden = false;
    setError('');
    $('pwInput').focus();
  }

  function showPinMode() {
    var rec = pinRecord();
    if (warm && rec) {
      $('pwForm').hidden = true;
      $('pinForm').hidden = false;
      setError('');
      $('pinInput').focus();
      $('pinInput').value = '';
    } else {
      showPasswordMode();
    }
  }

  async function unlockWithPin(e) {
    if (e) e.preventDefault();
    var pin = $('pinInput').value.trim();
    var rec = pinRecord();
    if (!rec) { showPasswordMode(); return; }
    if (!pin) { setError('Enter the PIN.'); return; }
    try {
      var h = await hashPin(pin, fromHex(rec.s));
      if (h !== rec.h) { setError('Wrong PIN.'); return; }
      setError('');
      await mount();
      $('pinInput').value = '';
    } catch (err) {
      setError('Could not open. Use the password instead.');
    }
  }

  window.FramedShell = {
    lock: function () {
      if (!warm) return;
      var app = $('app');
      app.innerHTML = '';
      app.hidden = true;
      var st = $('app-css');
      if (st && st.parentNode) st.parentNode.removeChild(st);
      document.body.className = '';
      $('lock').hidden = false;
      showPinMode();
    },
    setPin: async function (pin) {
      try {
        var salt = crypto.getRandomValues(new Uint8Array(16));
        var h = await hashPin(pin, salt);
        localStorage.setItem(PIN_KEY, JSON.stringify({ s: toHex(salt), h: h }));
        return true;
      } catch (e) { return false; }
    },
    clearPin: function () {
      try { localStorage.removeItem(PIN_KEY); } catch (e) {}
    }
  };

  // --- wiring ---
  $('pwForm').addEventListener('submit', unlockWithPassword);
  $('pinForm').addEventListener('submit', unlockWithPin);
  $('usePasswordBtn').addEventListener('click', showPasswordMode);

  $('roleOwnerBtn').addEventListener('click', function () {
    role = 'owner';
    $('roleOwnerBtn').classList.add('on');
    $('roleAgentBtn').classList.remove('on');
  });
  $('roleAgentBtn').addEventListener('click', function () {
    role = 'agent';
    $('roleAgentBtn').classList.add('on');
    $('roleOwnerBtn').classList.remove('on');
  });

  showPasswordMode();
})();
