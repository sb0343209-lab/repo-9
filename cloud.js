const KH_BASE = new URL('.', document.currentScript.src).href; // root folder, kisi bhi page se
// My Khata - login, sync, offline queue, WhatsApp share. script.js loads after this file.
(function () {
  const APP = (document.currentScript && document.currentScript.dataset.app) || 'shop.js';
  if (document.documentElement.dataset.page) return; // customer/admin use the portal helper below
  const C = window.KHATA_CFG, ls = localStorage;
  const p = (new URLSearchParams(location.search).get('p') || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 12);
  const sfx = p ? '-' + p : '', KEY = 'khata-data' + sfx, K = n => 'kh_' + n + sfx;
  let pendingPwh = null, sb = null, uid = null, email = '', timer = null, busy = false;
  // ADMIN VIEW: admin.html opens index.html?p=a1234abcd&admin=<user id>. The page then works on THAT user's cloud data
  // (through admin_data, which needs the admin password) and never touches the admin's own account or data.
  const ADM = (new URLSearchParams(location.search).get('admin') || '').toLowerCase();
  const ADMIN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(ADM) ? ADM : '';
  let adminPass = '';
  const T = (pr, ms) => Promise.race([pr, new Promise((_, j) => setTimeout(() => j(new Error('timeout')), ms || 8000))]);
  async function sha(s) { try { if (window.crypto && crypto.subtle) { const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return Array.from(new Uint8Array(h)).map(x => x.toString(16).padStart(2, '0')).join(''); } } catch (e) {} return 'plain:' + btoa(unescape(encodeURIComponent(s))); }
  const read = () => { try { return JSON.parse(ls.getItem(KEY)); } catch (e) { return null; } };
  const dropLock = () => ['my-khata-pin-v1' + sfx, 'my-khata-biometric-v1' + sfx].forEach(k => ls.removeItem(k)); // app lock (PIN / fingerprint) belongs to the account, not the phone
  const SYNC = () => true; // user can keep data on this phone only
  const emit = () => { try { window.dispatchEvent(new Event('khata-sync')); } catch (e) {} }; // tells the UI (status circle) that something changed

  // app scripts load one after another: script.js (the app) -> owner.js -> billing.js (payments)
  function boot() {
    const load = src => new Promise(res => { const el = document.createElement('script'); el.src = new URL(src, KH_BASE).href; el.onload = res; el.onerror = res; document.body.appendChild(el); });
    load(APP);
  }
  function uniq(a, b, k) { const m = new Map(); (b || []).concat(a || []).forEach(x => m.set(k(x), x)); return [...m.values()]; }
  const key = x => (x && x.id != null) ? 'i' + x.id : JSON.stringify(x);
  function merge(L, S) { // conflict: combine data from both sides (deleted items may reappear)
    const o = Object.assign({}, S, L);
    ['inventory', 'capitalEntries', 'expenses', 'stockPurchases'].forEach(f => o[f] = uniq(L[f], S[f], key));
    const cm = new Map((S.customers || []).map(c => [c.id, c]));
    (L.customers || []).forEach(c => { const s = cm.get(c.id); cm.set(c.id, s ? Object.assign({}, s, c, { entries: uniq(c.entries, s.entries, e => JSON.stringify(e)) }) : c); });
    o.customers = [...cm.values()];
    // AI chats / memory / edit log: union by id, the newest version of each item wins (a deleted item stays deleted).
    ['aiChats', 'aiMemory', 'aiLog'].forEach(f => {
      if (!((L[f] && L[f].length) || (S[f] && S[f].length))) return;
      const m = new Map(); (S[f] || []).concat(L[f] || []).forEach(x => { if (!x || x.id == null) return; const q = m.get(x.id); if (!q || (x.u || 0) >= (q.u || 0)) m.set(x.id, x); });
      o[f] = [...m.values()].sort((a, b) => (b.u || 0) - (a.u || 0));
    });
    return o;
  }

  // ---------- login screen ----------
  // Create account = password only. The username is made for the user from the country code of the IP + a number (pk001, pk002 ...).
  // Login = username + password, asked once per device (the session stays on this device, no PIN/fingerprint).
  const UDOM = '@mykhata.app'; // internal address the auth service needs. The user never sees it.
  const toEmail = u => { const v = String(u || '').trim().toLowerCase(); return v.includes('@') ? v : v + UDOM; }; // old accounts may still type their full email
  async function nextUsername() {
    let cc = '';
    try { cc = String((await geo()).cc || '').toLowerCase(); } catch (e) {}
    if (!/^[a-z]{2}$/.test(cc)) cc = 'kh';
    const r = await T(sb.rpc('next_username', { p_prefix: cc }), 8000);
    if (r.error || !r.data) throw new Error('Could not create a username. Check your internet connection and try again.');
    return String(r.data);
  }
  function gate(canSkip) {
    return new Promise(res => {
      let mode = 'up'; // default view: create a new account (password only)
      const inp = 'width:100%;padding:12px;border:1px solid #e4e4e7;border-radius:10px;font:inherit;font-size:15px;box-sizing:border-box';
      const btn = 'width:100%;border:0;border-radius:10px;padding:12px;font:inherit;font-weight:800;font-size:14px;cursor:pointer;margin-top:6px;';
      const d = document.createElement('div');
      d.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#f4f4f5;display:flex;align-items:center;justify-content:center;padding:16px;font-family:Inter,sans-serif;overflow:auto;color-scheme:light';
      d.innerHTML = `<div id="g-card" style="position:relative;max-width:380px;width:100%;background:#ffffff;border:1px solid #e4e4e7;border-radius:18px;padding:22px;box-shadow:0 2px 8px rgba(43,27,18,.15);color:#111111">
${canSkip ? `<button id="g-skip" style="position:absolute;top:18px;right:18px;background:#e4e4e7;color:#111;border:0;border-radius:99px;padding:7px 16px;font:inherit;font-size:13px;font-weight:700;cursor:pointer">Skip</button>` : ''}<h1 style="margin:0 0 4px;color:#111;font-size:22px">My Khata</h1>
<div id="g-sub" style="font-size:12px;color:#666666;margin-bottom:14px"></div>
<div id="g-uw" style="margin-bottom:10px"><input id="g-u" type="text" placeholder="Username" autocomplete="username" autocapitalize="none" style="${inp}"></div>
<input id="g-p" type="password" placeholder="Password" autocomplete="new-password" style="${inp};margin-bottom:10px">
<div id="g-m" style="color:#111111;font-size:12px;font-weight:700;margin:-2px 0 10px"></div>
<button id="g-go" style="${btn}background:#111111;color:#fff"></button>
<button id="g-sw" style="${btn}background:transparent;color:#666666;border:1px solid #e4e4e7"></button>
</div>`;
      document.body.appendChild(d);
      const $ = id => d.querySelector('#' + id);
      const msg = (t, ok) => { $('g-m').textContent = t || ''; if (t && !ok && $('g-m').animate) $('g-m').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)' }, { transform: 'translateX(7px)' }, { transform: 'translateX(0)' }], { duration: 280 }); };
      function paint() {
        const login = mode === 'in';
        $('g-sub').textContent = login ? 'Login with your username and password' : 'Create your account. Only a password is needed.';
        $('g-uw').style.display = login ? '' : 'none';
        $('g-p').autocomplete = login ? 'current-password' : 'new-password';
        $('g-go').textContent = login ? 'Login' : 'Create account';
        $('g-sw').textContent = login ? 'Create new account' : 'I already have an account';
        msg('');
      }
      paint(); $('g-u').value = ''; $('g-p').value = '';
      const km = ls.getItem('kh_msg'); if (km) { ls.removeItem('kh_msg'); msg(km, true); }
      // Keyboard: Enter = next field / go, Up/Down arrows move between the fields and buttons
      const order = () => ['g-skip', ...(mode === 'in' ? ['g-u'] : []), 'g-p', 'g-go', 'g-sw'].map(id => $(id)).filter(Boolean);
      d.addEventListener('keydown', ev => {
        const a = document.activeElement, list = order(), i = list.indexOf(a); if (i < 0) return;
        if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); list[Math.max(0, Math.min(list.length - 1, i + (ev.key === 'ArrowDown' ? 1 : -1)))].focus(); }
        else if (ev.key === 'Enter' && a === $('g-u')) { ev.preventDefault(); $('g-p').focus(); }
        else if (ev.key === 'Enter' && a === $('g-p')) { ev.preventDefault(); $('g-go').click(); }
      });
      $('g-sw').onclick = () => { mode = mode === 'in' ? 'up' : 'in'; paint(); };
      if (canSkip) $('g-skip').onclick = () => { if (ls.getItem(K('owner')) && !confirm('This device has saved data from an account. Continue as guest and use the data on this device?')) return; ls.setItem(K('guest'), '1'); d.remove(); res(null); }; // guest mode: no account, data on this device only
      // Login or account created: close the login screen and return the session
      async function done(session, newUser, pw) {
        try { pendingPwh = await sha('khata-pw:' + session.user.id + ':' + pw); } catch (x) {}
        ls.removeItem(K('guest'));
        if (newUser || ls.getItem(K('owner')) !== session.user.id) dropLock();   // new / different account: no old lock data
        if (!newUser) { d.remove(); return res(session); }
        // a new account: show the username once, so the user can write it down
        $('g-card').innerHTML = `<h1 style="margin:0 0 6px;color:#111;font-size:22px;text-align:center">Your account is ready</h1>
<div style="text-align:center;color:#666666;font-size:13px;margin-bottom:14px">Your username is</div>
<div style="text-align:center;font-size:30px;font-weight:800;letter-spacing:1px;color:#111;background:#f4f4f5;border:1px solid #e4e4e7;border-radius:12px;padding:14px;margin-bottom:12px">${newUser}</div>
<div style="font-size:12px;color:#666666;text-align:center;margin-bottom:16px">Write it down. You need this username and your password to login on a new device.</div>
<button id="g-ok" style="${btn}background:#111111;color:#fff">Continue</button>`;
        $('g-ok').onclick = () => { d.remove(); res(session); };
      }
      $('g-go').onclick = async () => {
        const pw = $('g-p').value;
        if (mode === 'in') {
          const u = $('g-u').value.trim();
          if (!u || !pw) return msg('Enter your username and password');
          $('g-go').disabled = true; msg('Please wait...', true);
          let lr; try { lr = await sb.auth.signInWithPassword({ email: toEmail(u), password: pw }); } catch (e) { lr = { error: { message: 'Could not reach the server. Check your internet connection.' } }; }
          $('g-go').disabled = false;
          if (lr.error) return msg(/invalid/i.test(lr.error.message || '') ? 'Wrong username or password' : lr.error.message);
          return done(lr.data.session, false, pw);
        }
        if (pw.length < 6) return msg('Password must be at least 6 characters');
        $('g-go').disabled = true; msg('Please wait...', true);
        let username = '', r = null;
        try {
          for (let i = 0; i < 3; i++) {                        // if a number is already taken, try the next one
            username = await nextUsername();
            r = await sb.auth.signUp({ email: toEmail(username), password: pw });
            if (!r.error || !/already|registered|exists/i.test(r.error.message || '')) break;
          }
        } catch (e) { r = { error: { message: (e && e.message) || 'Could not create the account' } }; }
        $('g-go').disabled = false;
        if (r.error) return msg(r.error.message);
        if (!r.data || !r.data.session) return msg('Account created, but login needs email confirmation. In Supabase turn OFF "Confirm email" (Authentication > Providers > Email), then try again.');
        return done(r.data.session, username, pw);
      };
    });
  }

  // ---------- pull: fetch data from the server ----------
  // ---------- owner plan (subscription) ----------
  // The plan is read through a server function, which reads the account's own row whatever the table rules are.
  // If that function is not installed yet, the profiles table is read instead.
  const subFrom = row => { const ex = row && row.plan_expires_at ? new Date(row.plan_expires_at).getTime() : 0; return ex > Date.now() && row.plan ? { plan: row.plan, activatedAt: ex, expiresAt: ex } : { plan: null, activatedAt: null, expiresAt: null }; };
  const subSaved = () => { try { return JSON.parse(ls.getItem(K('sub')) || 'null'); } catch (e) { return null; } };
  async function planRow() {
    try { const r = await T(sb.rpc('my_subscription'), 8000); if (!r.error && r.data) return { data: r.data }; } catch (e) {}
    try { return await T(sb.from('profiles').select('plan,plan_expires_at').eq('id', uid).maybeSingle(), 8000); } catch (e) { return { error: e }; }
  }
  // The admin can give or end a plan while the owner's app is open: look again now and then, and reopen the app if it changed.
  let planT = 0;
  async function checkPlan() {
    if (APP !== 'shop.js' || ADMIN || !sb || !uid || !navigator.onLine || Date.now() - planT < 20000) return;
    planT = Date.now();
    try {
      const pr = await planRow();
      if (pr.error || !pr.data) return;
      const next = subFrom(pr.data), cur = api.subscription || {};
      if ((cur.plan || null) === (next.plan || null) && (cur.expiresAt || null) === (next.expiresAt || null)) return;
      api.subscription = next; ls.setItem(K('sub'), JSON.stringify(next));
      location.reload();
    } catch (e) {}
  }

  async function pull() {
    const [dr, pr] = await T(Promise.all([
      sb.from('khata_data').select('data,version').eq('user_id', uid).maybeSingle(),
      planRow()
    ]));
    if (dr.error) throw dr.error;
    if (!SYNC()) { // cloud data OFF: only read the plan, never touch local data
      const lo = read();
      if (lo && !pr.error && pr.data) { const x0 = pr.data.plan_expires_at ? new Date(pr.data.plan_expires_at).getTime() : 0; lo.subscription = x0 > Date.now() ? { plan: pr.data.plan, activatedAt: x0, expiresAt: x0 } : { plan: null, activatedAt: null, expiresAt: null }; ls.setItem(KEY, JSON.stringify(lo)); }
      ls.setItem(K('owner'), uid); return;
    }
    const owner = ls.getItem(K('owner'));
    if (owner && owner !== uid) { [KEY, K('ver'), K('dirty'), K('pwh'), K('sub')].forEach(k => ls.removeItem(k)); api.subscription = null; dropLock(); }
    let local = read(), dirty = !!ls.getItem(K('dirty')), data = local;
    if (dr.data) {
      const S = dr.data.data;
      if (local && (dirty || !owner)) { data = merge(local, S); ls.setItem(K('dirty'), Date.now()); }
      else data = S;
      ls.setItem(K('ver'), dr.data.version);
    } else if (local) ls.setItem(K('dirty'), Date.now());
    if (!pr.error && pr.data) { api.subscription = subFrom(pr.data); ls.setItem(K('sub'), JSON.stringify(api.subscription)); }
    if (data) {
      if (!pr.error && pr.data) {
        const ex = pr.data.plan_expires_at ? new Date(pr.data.plan_expires_at).getTime() : 0;
        data.subscription = ex > Date.now() ? { plan: pr.data.plan, activatedAt: ex, expiresAt: ex } : { plan: null, activatedAt: null, expiresAt: null };
      }
      ls.setItem(KEY, JSON.stringify(data));
    }
    ls.setItem(K('owner'), uid);
  }

  // ---------- push: send data to the server (stays queued as dirty while offline) ----------
  async function flush() {
    if (busy || !sb || !uid || !navigator.onLine || !SYNC() || !ls.getItem(K('dirty'))) return;
    busy = true;
    try {
      const mark = ls.getItem(K('dirty')), d = read(); if (!d) return;
      const out = Object.assign({}, d); delete out.subscription;
      if (ADMIN) {
        const ar = await T(sb.rpc('admin_data', { p_pass: adminPass, p_uid: ADMIN, p_data: out }), 20000);
        if (ar.error) throw ar.error;
        if (ar.data && ar.data.error) { adminNote('Not saved: ' + ar.data.error); throw new Error(ar.data.error); }
        ls.setItem(K('ver'), ar.data.version);
        if (ls.getItem(K('dirty')) === mark) ls.removeItem(K('dirty'));
        api.publish(); return;
      }
      const r = await T(sb.rpc('push_data', { p_data: out, p_base: +ls.getItem(K('ver')) || 0, p_shop: (d.shop && d.shop.shopName) || '' }), 20000);
      if (r.error) throw r.error;
      if (!r.data.ok) { // another device changed the data too: merge and reload
        const m = merge(d, r.data.data); m.subscription = d.subscription;
        ls.setItem(KEY, JSON.stringify(m)); ls.setItem(K('ver'), r.data.version); ls.setItem(K('dirty'), Date.now());
        location.reload(); return;
      }
      ls.setItem(K('ver'), r.data.version);
      if (ls.getItem(K('dirty')) === mark) ls.removeItem(K('dirty'));
      api.publish();
    } catch (e) { /* offline or server error: data stays dirty and will be retried */ }
    finally { busy = false; emit(); }
  }
  async function resync() {
    pingDevice();
    if (!sb || !uid || !navigator.onLine || !SYNC()) return;
    checkPlan();                                  // owner plan: picks up what the admin changed
    if (ls.getItem(K('dirty'))) return flush();
    if (ADMIN) return;
    try {
      const r = await sb.from('khata_data').select('version').eq('user_id', uid).maybeSingle();
      if (r.data && r.data.version > (+ls.getItem(K('ver')) || 0)) location.reload();
    } catch (e) {}
  }

  // ---------- devices: which phones/PCs are logged in to this account ----------
  const DREG = K('devreg');
  const devKey = () => { let k = ls.getItem(K('dev')); if (!k) { k = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)); ls.setItem(K('dev'), k); } return k; };
  async function devName() {
    const ua = navigator.userAgent || ''; let model = '';
    try { const u = navigator.userAgentData; if (u && u.getHighEntropyValues) { const h = await u.getHighEntropyValues(['model']); if (h && h.model) model = h.model; } } catch (e) {}
    if (!model) { const m = ua.match(/Android[^;]*;\s*([^;)]+?)(?:\s+Build|[;)])/); if (m && m[1] && m[1].trim() !== 'K') model = m[1].trim(); }
    if (!model) model = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : '';
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device';
    const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
    return (model || os) + ' \u00b7 ' + br;
  }
  async function geo() { // city from IP (cached 6 h). Falls back to empty if the lookup is blocked.
    try { const c = JSON.parse(ls.getItem('kh_geo3') || 'null'); if (c && Date.now() - c.t < 6 * 36e5) return c; } catch (e) {}
    const get = async (u, f) => { try { const r = await T(fetch(u), 5000); return r.ok ? f(await r.json()) : null; } catch (e) { return null; } };
    let g = await get('https://get.geojs.io/v1/ip/geo.json', j => ({ city: j.city || '', country: j.country || '', cc: j.country_code || '', lat: parseFloat(j.latitude) || null, lng: parseFloat(j.longitude) || null }));
    if (!g || (!g.city && !g.country)) g = await get('https://ipwho.is/', j => j.success === false ? null : ({ city: j.city || '', country: j.country || '', cc: j.country_code || '', lat: parseFloat(j.latitude) || null, lng: parseFloat(j.longitude) || null }));
    if (g && (g.city || g.country)) { g.t = Date.now(); ls.setItem('kh_geo3', JSON.stringify(g)); return g; }
    return { city: '', country: '' };
  }
  let lastPing = 0;
  async function pingDevice() { // registers this device, keeps "last active" fresh, and detects "removed from another device"
    if (ADMIN || !sb || !uid || api.guest || !navigator.onLine || Date.now() - lastPing < 45000) return;
    lastPing = Date.now();
    try {
      const [n, g] = await Promise.all([devName(), geo()]);
      const r = await T(sb.rpc('device_ping', { p_key: devKey(), p_name: n, p_city: g.city || '', p_country: g.country || '', p_new: !ls.getItem(DREG) }), 8000);
      if (r.error) return;                                   // server part not installed yet: do nothing
      if (r.data === false) return kick();                   // this device was removed from the list
      ls.setItem(DREG, '1');
    } catch (e) {}
  }
  async function kick() { // another device removed this one
    try { await flush(); } catch (e) {}
    try { await T(sb.auth.signOut({ scope: 'local' }), 4000); } catch (e) {}
    ls.removeItem(DREG); ls.removeItem(K('pwh')); ls.removeItem('sb-khata' + sfx);
    if (SYNC()) { [KEY, K('ver'), K('dirty'), K('owner'), K('guest')].forEach(k => ls.removeItem(k)); dropLock(); } // cloud copy is safe; keep phone-only data untouched
    ls.setItem('kh_msg', 'This device was signed out from another device.');
    location.reload();
  }

  // ---------- public helpers ----------
  const api = {
    subscription: subSaved(),                     // owner plan as last known (kept on this phone too)
    rpc(fn, args) { return sb ? sb.rpc(fn, args) : Promise.resolve({ error: { message: 'Not connected' } }); },
    email: '',
    // Account (website) password check - used to open locked customers. true / false / null (cannot verify now)
    async verifyPw(pw) {
      if (!pw) return false;
      const h = await sha('khata-pw:' + uid + ':' + pw), st = ls.getItem(K('pwh'));
      if (st === h) return true;
      if (!sb || !email || !navigator.onLine) return st ? false : null;
      try {
        const r = await T(sb.auth.signInWithPassword({ email: email, password: pw }), 10000);
        if (r.error) return /invalid|credentials/i.test(r.error.message || '') ? false : null;
        ls.setItem(K('pwh'), h); return true;
      } catch (e) { return null; }
    },
    async changePw(pw) {
      if (!sb || !navigator.onLine) return { ok: false, msg: 'Internet is needed to change the password' };
      try {
        const r = await T(sb.auth.updateUser({ password: pw }), 10000);
        if (r.error) return { ok: false, msg: r.error.message };
        ls.setItem(K('pwh'), await sha('khata-pw:' + uid + ':' + pw));
        return { ok: true, msg: 'Password changed' };
      } catch (e) { return { ok: false, msg: 'Could not change the password' }; }
    },
    push() { if (!SYNC()) return; ls.setItem(K('dirty'), Date.now()); clearTimeout(timer); timer = setTimeout(flush, 1500); emit(); },
    wa(c, bal, shop) {
      let ph = (c.phone || '').replace(/\D/g, '');
      if (ph.startsWith('0')) ph = '92' + ph.slice(1);
      const R = n => 'Rs ' + Math.round(n).toLocaleString('en-US');
      const D = ms => new Date(ms).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      const E = (c.entries || []).slice().sort((a, b) => a.time - b.time);
      let paid = 0, credit = 0;
      const L = E.map(x => {
        if (x.type === 'item') { credit += x.total; return D(x.time) + ': ' + x.item + ' ' + x.qty + ' x ' + R(x.rate) + ' = ' + R(x.total); }
        paid += x.amount; return D(x.time) + ': Payment received ' + R(x.amount);
      });
      const head = 'Hello ' + c.name + ',\n' + shop + ' - full statement:\n-----------------\n';
      const foot = '-----------------\nTotal credit: ' + R(credit) + '\nPayment received: ' + R(paid) + '\n*Balance: ' + R(bal) + '*';
      let lines = L, note = '';
      const build = () => head + note + lines.join('\n') + (lines.length ? '\n' : '') + foot;
      while (lines.length > 1 && encodeURIComponent(build()).length > 6500) { // WhatsApp link ki lambai ki hadd
        lines = lines.slice(1); note = '(Older ' + (L.length - lines.length) + ' entries left out, the balance is still complete)\n';
      }
      window.open('https://wa.me/' + ph + '?text=' + encodeURIComponent(build()), '_blank');
    }
  };
  window.__ks = api;
  api.userId = () => uid;                 // used by billing.js
  api.from = t => sb.from(t);             // table access, own rows only (RLS)
  api.syncOn = SYNC;
  api.guest = false;
  // ---------- public store card + store list (customer page) ----------
  let pubT = null;
  async function publishShop() { // this shop's public card: name, city, value, products. Only when logged in and online.
    if (APP === 'customer.js') return; // customers are never listed as stores
    if (!sb || !uid || api.guest || !navigator.onLine || !window.__kd || !window.__kd.snapshot) return;
    if (!window.__kd.get().shop) return;   // no shop set up yet: nothing to publish
    if (ADMIN) { // admin view: update THEIR public card, never the admin's own
      try { const sn = window.__kd.snapshot(); await T(sb.rpc('admin_publish_shop', { p_pass: adminPass, p_uid: ADMIN, p_shop: sn.shop || 'My Shop', p_products: sn.products || [] }), 15000); } catch (e) {}
      return;
    }
    try {
      const snap = window.__kd.snapshot(), g = await geo();
      await T(sb.rpc('publish_shop', { p_shop: snap.shop || 'My Shop', p_city: g.city || '', p_country: g.country || '', p_lat: g.lat == null ? null : g.lat, p_lng: g.lng == null ? null : g.lng, p_value: snap.value || 0, p_products: snap.products || [], p_pay_method: snap.pay_method || null, p_pay_number: snap.pay_number || null }), 15000);
    } catch (e) { /* offline or server not ready: the next save tries again */ }
  }
  api.publish = () => { clearTimeout(pubT); pubT = setTimeout(publishShop, 4000); };
  api.publicShops = async () => { const r = await T(sb.rpc('public_shops'), 10000); if (r.error) throw r.error; return r.data || []; };
  // Where is the data right now? Used by the status circle next to Settings.
  // 'synced' (theme colour) = safe on cloud AND on this device. Every other state = green.
  api.status = () => {
    if (api.guest) return { state: 'guest', label: 'Guest mode - data only on this device' };
    if (!uid) return { state: 'offline', label: 'Not logged in - working from this device' };
    if (!SYNC()) return { state: 'local', label: 'Cloud sync OFF - data only on this device' };
    if (ls.getItem(K('dirty'))) return { state: 'pending', label: navigator.onLine ? 'Uploading to cloud...' : 'Offline - will upload when online' };
    return { state: 'synced', label: 'Safe on cloud and on this device' };
  };
  api.showLogin = () => { ls.removeItem(K('guest')); location.reload(); }; // guest -> login screen (guest data is merged into the account)
  api.setSync = async on => {
    if (!on) { ls.setItem(K('sync'), 'off'); ls.removeItem(K('dirty')); clearTimeout(timer); emit(); return { ok: true, msg: 'Cloud sync is OFF. Your data now stays only on this phone.' }; }
    ls.setItem(K('sync'), 'on'); ls.setItem(K('dirty'), Date.now()); emit();
    if (!navigator.onLine) return { ok: true, msg: 'Cloud sync is ON. Your data will upload when you are online.' };
    try { await pull(); await flush(); } catch (e) { return { ok: false, msg: (e && e.message) || 'Could not reach the server' }; }
    return { ok: true, reload: true, msg: 'Done — your data is now on the cloud.' };
  };
  api.syncNow = async () => {
    if (!SYNC()) return { ok: false, msg: 'Turn cloud sync on first.' };
    if (!navigator.onLine) return { ok: false, msg: 'You are offline.' };
    ls.setItem(K('dirty'), Date.now()); await flush();
    return ls.getItem(K('dirty')) ? { ok: false, msg: 'Upload failed. Try again.' } : { ok: true, msg: 'Everything is uploaded.' };
  };
  api.devices = async () => {
    const r = await sb.rpc('list_devices'); if (r.error) throw r.error;
    const me = devKey();
    return (r.data || []).map(x => ({ id: x.device_key, name: x.name, city: x.city, country: x.country, last_seen: x.last_seen, current: x.device_key === me }));
  };
  api.signOutDevice = async id => {
    if (id === devKey()) return { ok: false, msg: 'This is the device you are using.' };
    const r = await sb.rpc('remove_device', { p_key: id });
    return r.error ? { ok: false, msg: r.error.message } : { ok: true, msg: 'Device removed. It signs out within a minute.' };
  };
  api.signOutOthers = async () => {
    if (!navigator.onLine) return { ok: false, msg: 'You are offline.' };
    try { await T(sb.auth.signOut({ scope: 'others' }), 8000); } catch (e) {}
    const r = await sb.rpc('remove_other_devices', { p_key: devKey() });
    return r.error ? { ok: false, msg: r.error.message } : { ok: true, msg: 'All other devices are signed out.' };
  };
  api.removeCloud = async () => {
    if (SYNC()) return { ok: false, msg: 'Turn cloud sync off first.' };
    try {
      const r = await sb.from('khata_data').delete().eq('user_id', uid).select('user_id');
      if (r.error) return { ok: false, msg: r.error.message };
      if (!r.data || !r.data.length) return { ok: false, msg: 'Nothing was deleted (no cloud copy, or the server has no delete rule yet).' };
      ls.removeItem(K('ver')); return { ok: true, msg: 'Cloud copy removed.' };
    } catch (e) { return { ok: false, msg: 'Could not remove it.' }; }
  };

  async function signOut() {
    if (ADMIN) { try { await flush(); } catch (e) {} try { window.close(); } catch (e) {} location.href = KH_BASE + 'admin/index.html'; return; } // never log the admin out here
    try { await flush(); } catch (e) {}
    if (ls.getItem(K('dirty')) && !confirm('Some changes have not been saved online yet. Log out anyway? (Those changes may be lost.)')) return;
    if (!SYNC() && !confirm('Cloud sync is OFF, so your data exists only on this phone and will be deleted from it when you log out. Download a backup first (Settings > Data & Cloud). Log out anyway?')) return;
    try { if (navigator.onLine) await T(sb.rpc('remove_device', { p_key: devKey() }), 4000); } catch (e) {}
    try { await T(sb.auth.signOut({ scope: 'local' }), 5000); } catch (e) {}   // this device only
    [KEY, K('ver'), K('dirty'), K('owner'), K('pwh'), K('guest'), DREG, 'sb-khata' + sfx].forEach(k => ls.removeItem(k));
    dropLock();
    location.reload();
  }
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#cloud-out-btn')) signOut(); });
  window.addEventListener('online', () => { emit(); resync(); });
  window.addEventListener('offline', emit);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resync(); });
  setInterval(() => { if (!document.hidden) resync(); }, 60000);


  // ---------- PWA: service worker, update notice, install button ----------
  function pill(txt, fn) {
    document.getElementById('kh-pill') && document.getElementById('kh-pill').remove();
    const b = document.createElement('div'); b.id = 'kh-pill';
    b.style.cssText = 'position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:9997;background:#111111;color:#ffffff;border-radius:999px;padding:10px 14px;font:600 13px Inter,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.3);display:flex;gap:10px;align-items:center;max-width:90vw';
    b.innerHTML = '<span style="cursor:pointer">' + txt + '</span><span style="opacity:.6;cursor:pointer">✕</span>';
    b.firstChild.onclick = () => { fn && fn(); b.remove(); }; b.lastChild.onclick = () => b.remove();
    document.body.appendChild(b);
  }
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if ('serviceWorker' in navigator) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register(KH_BASE + 'service-worker.js').catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) pill('🔄 New version ready — Refresh', () => location.reload()); });
  }
  let dip = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); dip = e;
    if (!standalone && !ls.getItem('kh_noinst')) setTimeout(() => pill('📲 Install app', async () => { dip.prompt(); await dip.userChoice; dip = null; }), 4000);
  });
  window.addEventListener('appinstalled', () => { const p2 = document.getElementById('kh-pill'); p2 && p2.remove(); });
  if (!standalone && /iphone|ipad|ipod/i.test(navigator.userAgent) && !ls.getItem('kh_ios'))
    setTimeout(() => { pill('📲 Install: Share ⬆️ → Add to Home Screen', () => ls.setItem('kh_ios', 1)); }, 5000);


  // ---------- admin view ----------
  function adminNote(t) { const b = document.getElementById('kh-admin-bar'); if (b) b.querySelector('[data-t]').textContent = t; }
  function adminScreen(html) {
    document.body.innerHTML = '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;font-family:Inter,sans-serif;background:#f4f4f5;color:#111;box-sizing:border-box"><div style="max-width:380px;width:100%;background:#fff;border:1px solid #e4e4e7;border-radius:16px;padding:22px">' + html + '</div></div>';
  }
  function askAdminPass(msg) {
    return new Promise(res => {
      adminScreen('<h2 style="margin:0 0 6px">Admin password</h2><div style="font-size:12px;color:#666;margin-bottom:12px">Enter the 18-digit admin password to open this account.</div><input id="ap" type="password" inputmode="numeric" maxlength="18" autocomplete="off" style="width:100%;padding:12px;border:1px solid #e4e4e7;border-radius:10px;font:inherit;box-sizing:border-box"><div id="am" style="color:#b91c1c;font-size:12px;font-weight:700;margin:8px 0">' + (msg || '') + '</div><button id="ago" style="width:100%;border:0;border-radius:10px;padding:12px;background:#111;color:#fff;font:700 14px Inter,sans-serif;cursor:pointer">Open</button>');
      const i = document.getElementById('ap'), go = () => { if (/^\d{18}$/.test(i.value)) res(i.value); else document.getElementById('am').textContent = 'Enter all 18 digits.'; };
      document.getElementById('ago').onclick = go; i.onkeydown = e => { if (e.key === 'Enter') go(); }; i.focus();
    });
  }
  async function startAdmin() {
    if (!p) return adminScreen('<h2>Admin view</h2><p>Open this page from the Admin panel (Users list).</p>');
    if (!window.supabase || !C || C.URL.includes('YOUR-')) return adminScreen('<h2>Admin view</h2><p>Supabase settings (config.js) are missing.</p>');
    sb = window.supabase.createClient(C.URL, C.KEY, { auth: { storageKey: 'sb-khata', persistSession: true, autoRefreshToken: true } }); // the admin's own login
    let session = null; try { session = (await T(sb.auth.getSession(), 6000)).data.session; } catch (e) {}
    if (!session) return adminScreen('<h2>Admin view</h2><p>Please log in on <a href="' + KH_BASE + 'admin/index.html">Admin page</a> first.</p>');
    uid = session.user.id; email = session.user.email; api.email = email;
    try { adminPass = (window.opener && window.opener.__khAdminPass) || ''; } catch (e) { adminPass = ''; }
    let d = null, msg = '';
    for (let n = 0; n < 6 && !d; n++) {
      if (!adminPass) adminPass = await askAdminPass(msg);
      let r; try { r = await T(sb.rpc('admin_data', { p_pass: adminPass, p_uid: ADMIN, p_data: null }), 15000); } catch (e) { r = { error: { message: 'Could not reach the server.' } }; }
      if (r.error) return adminScreen('<h2>Admin view</h2><p>' + String(r.error.message || 'Error').replace(/</g, '&lt;') + '</p><p>Run fix.sql in Supabase, then try again.</p>');
      const er = r.data && r.data.error;
      if (er === 'BAD_PASS') { adminPass = ''; msg = 'Wrong password.'; continue; }
      if (er === 'LOCKED') return adminScreen('<h2>Locked</h2><p>Too many wrong attempts. Try again in 15 minutes.</p>');
      if (er === 'NOT_ADMIN') return adminScreen('<h2>Not an admin</h2><p>This login is not an admin account.</p>');
      if (er) return adminScreen('<h2>Admin view</h2><p>' + er + '</p>');
      d = r.data;
    }
    if (!d) return adminScreen('<h2>Admin view</h2><p>Could not open. Reload and try again.</p>');
    if (!d.data) return adminScreen('<h2>' + String(d.username || '').toUpperCase().replace(/</g, '&lt;') + '</h2><p>This account has no cloud data yet (the user never synced).</p>');
    const data = d.data, ex = d.plan_expires_at ? new Date(d.plan_expires_at).getTime() : 0;
    data.subscription = ex > Date.now() ? { plan: d.plan, activatedAt: ex, expiresAt: ex } : { plan: null, activatedAt: null, expiresAt: null }; api.subscription = data.subscription;
    ls.setItem(KEY, JSON.stringify(data)); ls.setItem(K('ver'), d.version); ls.setItem(K('owner'), ADMIN); ls.removeItem(K('dirty')); ls.removeItem(K('guest'));
    api.username = String(d.username || '').toUpperCase();
    // nothing in this view may touch the admin's own account
    const blocked = { submit_payment: 1, push_data: 1, device_ping: 1, remove_device: 1, remove_other_devices: 1, list_devices: 1 };
    const rpc0 = api.rpc; api.rpc = (fn, a) => blocked[fn] ? Promise.resolve({ error: { message: 'Not available in admin view' } }) : rpc0(fn, a);
    const no = async () => ({ ok: false, msg: 'Not available in admin view.' });
    api.verifyPw = async () => true;               // locked customers open without the user's password
    api.changePw = no; api.setSync = no; api.signOutDevice = no; api.signOutOthers = no; api.removeCloud = no;
    api.devices = async () => [];
    const from0 = api.from; api.from = t => t === 'payment_requests' ? { select: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [] }) }) }) } : from0(t);
    api.adminMode = true;
    api.push = () => {}; api.publish = () => {};   // read-only: nothing from this view is saved
    api.adminCall = async (fn, args) => { const r = await sb.rpc('admin_call', { p_pass: adminPass, p_fn: fn, p_args: args || {} }); if (r.error) return { error: r.error.message }; if (r.data && r.data.error) return { error: r.data.error }; return { data: r.data.data }; };
    const bar = document.createElement('div'); bar.id = 'kh-admin-bar';
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:10000;background:#b91c1c;color:#fff;display:flex;align-items:center;gap:10px;padding:calc(6px + env(safe-area-inset-top,0px)) 8px 6px 12px;font:600 12px Inter,sans-serif;box-sizing:border-box';
    bar.innerHTML = '<span style="flex:1;min-width:0">🛠 ADMIN VIEW · <b>' + api.username.replace(/</g, '&lt;') + '</b> · <span data-t>read-only: view only</span></span><button type="button" aria-label="Close admin view" style="flex:none;width:30px;height:30px;border:0;border-radius:8px;background:rgba(255,255,255,.2);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="M6 6l12 12"/></svg></button>';
    bar.querySelector('button').onclick = signOut;
    document.body.appendChild(bar); document.body.style.paddingTop = 'calc(44px + env(safe-area-inset-top,0px))';
    window.addEventListener('khata-sync', () => { const s = api.status(); adminNote('read-only: view only'); });
    boot(); emit();
  }

  // ---------- start ----------
  async function start() {
    if (ADMIN) return startAdmin();
    const offlineOK = !!ls.getItem(K('owner')), guestFlag = ls.getItem(K('guest')) === '1';
    if (!window.supabase || !C || C.URL.includes('YOUR-')) {
      if (guestFlag) api.guest = true;
      if (offlineOK || guestFlag) return boot();
      document.body.innerHTML = '<p style="padding:24px;font-family:sans-serif">An internet connection is required on first use. Please add your Supabase URL/KEY in config.js.</p>'; return;
    }
    sb = window.supabase.createClient(C.URL, C.KEY, { auth: { storageKey: 'sb-khata' + sfx, persistSession: true, autoRefreshToken: true } });
    let session = null;
    try { session = (await T(sb.auth.getSession(), 4000)).data.session; } catch (e) {}
    if (session) ls.removeItem(K('guest'));            // logged in -> not a guest any more
    else if (guestFlag) api.guest = true;              // user chose "Skip login" before
    else {
      if (!navigator.onLine) { // no internet: never block on login. Use the app now, sync / login when online.
        if (offlineOK) window.addEventListener('online', () => location.reload(), { once: true });
        else { api.guest = true; window.addEventListener('online', () => pill('🌐 Back online — Log in to sync', () => location.reload()), { once: true }); }
        boot(); emit(); return;
      }
      session = await gate(true);                      // Skip is always available; if account data is on this device we ask first
      if (!session) api.guest = true;
    }
    if (api.guest) { boot(); emit(); return; }
    uid = session.user.id; email = session.user.email; api.email = email; api.username = (email || '').split('@')[0].toUpperCase();
    try { await pull(); } catch (e) { /* offline: continue with local data */ }
    if (pendingPwh) ls.setItem(K('pwh'), pendingPwh);
    boot(); flush(); emit(); pingDevice();
  }
  start();
})();

;
/* My Khata · portal.js
 * Shared by customer.html and admin.html.
 * Same Supabase project and same login as index.html: the session is stored under the same key
 * ("sb-khata"), so a user who logs in on one page is already logged in on the others.
 */
(function () {
  'use strict';
  if (!document.documentElement.dataset.page) return;

  const CFG = window.KHATA_CFG || {};
  const UDOM = '@mykhata.app';           // internal address the auth service needs; users never see it
  let sb = null;

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toEmail = u => { const v = String(u || '').trim().toLowerCase(); return v.includes('@') ? v : v + UDOM; };
  const usernameOf = session => String((session && session.user && session.user.email || '').split('@')[0]).toLowerCase();
  const T = (p, ms) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error('timeout')), ms || 8000))]);

  function client() {
    if (sb) return sb;
    if (!window.supabase || !CFG.URL || /YOUR-/.test(CFG.URL)) throw new Error('Supabase config (config.js) is missing.');
    sb = window.supabase.createClient(CFG.URL, CFG.KEY, { auth: { storageKey: 'sb-khata', persistSession: true, autoRefreshToken: true } });
    return sb;
  }

  // city / country from the IP (cached 6 h, same cache key as cloud.js)
  async function geo() {
    try { const c = JSON.parse(localStorage.getItem('kh_geo3') || 'null'); if (c && Date.now() - c.t < 6 * 36e5) return c; } catch (e) {}
    const get = async (u, f) => { try { const r = await T(fetch(u), 5000); return r.ok ? f(await r.json()) : null; } catch (e) { return null; } };
    let g = await get('https://get.geojs.io/v1/ip/geo.json', j => ({ city: j.city || '', country: j.country || '', cc: j.country_code || '', lat: parseFloat(j.latitude) || null, lng: parseFloat(j.longitude) || null }));
    if (!g || (!g.city && !g.country)) g = await get('https://ipwho.is/', j => j.success === false ? null : ({ city: j.city || '', country: j.country || '', cc: j.country_code || '', lat: parseFloat(j.latitude) || null, lng: parseFloat(j.longitude) || null }));
    if (g && (g.city || g.country)) { g.t = Date.now(); localStorage.setItem('kh_geo3', JSON.stringify(g)); return g; }
    return { city: '', country: '', cc: '', lat: null, lng: null };
  }

  async function nextUsername() {
    let cc = '';
    try { cc = String((await geo()).cc || '').toLowerCase(); } catch (e) {}
    if (!/^[a-z]{2}$/.test(cc)) cc = 'kh';
    const r = await T(client().rpc('next_username', { p_prefix: cc }), 8000);
    if (r.error || !r.data) throw new Error('Could not create a username. Check your internet.');
    return String(r.data);
  }

  // Login screen. Resolves with a session. No skip: the portal needs an account.
  function gate(canSkip) {
    return new Promise(resolve => {
      const sbc = client();
      let mode = 'in';
      const g = document.createElement('div');
      g.className = 'kh-gate';
      g.innerHTML =
        '<div class="kh-gate-card">' +
        '<h1>My Khata</h1>' +
        '<div class="kh-gate-sub" id="g-sub"></div>' +
        '<div class="field" id="g-uw"><label>Username</label><input id="g-u" type="text" autocapitalize="none" autocomplete="username" placeholder="e.g. PK001"></div>' +
        '<div class="field"><label>Password</label><input id="g-p" type="password" autocomplete="current-password" placeholder="Password"></div>' +
        '<div class="kh-gate-msg" id="g-m"></div>' +
        '<button class="add-btn" id="g-go" type="button"></button>' +
        '<button class="add-btn secondary" id="g-sw" type="button" style="margin-bottom:0"></button>' +
        '</div>';
      document.body.appendChild(g);
      const $ = id => g.querySelector('#' + id);
      if (canSkip) {
        const sk = document.createElement('button');
        sk.type = 'button'; sk.id = 'g-skip'; sk.className = 'back-btn'; sk.textContent = 'Skip';
        g.querySelector('.kh-gate-card').prepend(sk);
        sk.onclick = () => { localStorage.setItem('kh_portal_guest', '1'); g.remove(); resolve(null); };
      }
      const msg = (t, ok) => { $('g-m').textContent = t || ''; $('g-m').className = 'kh-gate-msg' + (ok ? ' ok' : ''); };
      const paint = () => {
        const login = mode === 'in';
        $('g-sub').textContent = login ? 'Login with your username and password' : 'Create your account. Only a password is needed.';
        $('g-uw').style.display = login ? '' : 'none';
        $('g-p').autocomplete = login ? 'current-password' : 'new-password';
        $('g-go').textContent = login ? 'Login' : 'Create account';
        $('g-sw').textContent = login ? 'Create new account' : 'I already have an account';
        msg('');
      };
      paint();
      $('g-sw').onclick = () => { mode = mode === 'in' ? 'up' : 'in'; paint(); };
      $('g-p').addEventListener('keydown', e => { if (e.key === 'Enter') $('g-go').click(); });
      $('g-u').addEventListener('keydown', e => { if (e.key === 'Enter') $('g-p').focus(); });

      const done = (session, newUser) => {
        if (!newUser) { g.remove(); return resolve(session); }
        g.querySelector('.kh-gate-card').innerHTML =
          '<h1>Your account is ready</h1>' +
          '<div class="kh-gate-sub" style="text-align:center">Your username is</div>' +
          '<div class="kh-gate-user">' + esc(newUser) + '</div>' +
          '<div class="kh-gate-sub" style="text-align:center">Write it down. You need this username and your password to login on a new device.</div>' +
          '<button class="add-btn" id="g-ok" type="button">Continue</button>';
        g.querySelector('#g-ok').onclick = () => { g.remove(); resolve(session); };
      };

      $('g-go').onclick = async () => {
        const pw = $('g-p').value;
        if (mode === 'in') {
          const u = $('g-u').value.trim();
          if (!u || !pw) return msg('Enter your username and password.');
          $('g-go').disabled = true; msg('Please wait...', true);
          let lr;
          try { lr = await T(sbc.auth.signInWithPassword({ email: toEmail(u), password: pw }), 15000); }
          catch (e) { lr = { error: { message: 'Could not reach the server. Check your internet.' } }; }
          $('g-go').disabled = false;
          if (lr.error) return msg(/invalid/i.test(lr.error.message || '') ? 'Wrong username or password' : lr.error.message);
          return done(lr.data.session, '');
        }
        if (pw.length < 6) return msg('Password must be at least 6 characters.');
        $('g-go').disabled = true; msg('Please wait...', true);
        let username = '', r = null;
        try {
          for (let i = 0; i < 3; i++) {                  // if a number is taken, try the next one
            username = await nextUsername();
            r = await sbc.auth.signUp({ email: toEmail(username), password: pw });
            if (!r.error || !/already|registered|exists/i.test(r.error.message || '')) break;
          }
        } catch (e) { r = { error: { message: (e && e.message) || 'Could not create the account' } }; }
        $('g-go').disabled = false;
        if (r.error) return msg(r.error.message);
        if (!r.data || !r.data.session) return msg('Account created, but email confirmation is required. Turn off "Confirm email" in Supabase.');
        return done(r.data.session, username.toUpperCase());
      };
    });
  }

  // Current session if any, otherwise the login screen.
  async function requireLogin(canSkip) {
    const sbc = client();
    let session = null;
    try { session = (await T(sbc.auth.getSession(), 6000)).data.session; } catch (e) {}
    if (session) { localStorage.removeItem('kh_portal_guest'); return session; }
    if (canSkip && localStorage.getItem('kh_portal_guest') === '1') return null;
    if (!navigator.onLine) { // offline: use the login saved on this phone
      window.addEventListener('online', () => location.reload(), { once: true });
      try { const s = JSON.parse(localStorage.getItem('sb-khata') || 'null'); if (s && s.user) return s; } catch (e) {}
      return canSkip ? null : { user: { id: 'offline', email: '' } };
    }
    return gate(canSkip);
  }

  async function signOut() {
    try { await T(client().auth.signOut({ scope: 'local' }), 5000); } catch (e) {}
    location.reload();
  }

  // Toast (bottom of screen, like the app's notices)
  function toast(m) {
    // same toast as the owner app, so every page shows notices the same way
    const old = document.querySelector('.toast'); if (old) old.remove();
    const d = document.createElement('div');
    d.className = 'toast'; d.textContent = m;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 2600);
  }

  // Per-user preferences (accent colour, light / dark / auto). Cached on the phone for an instant first paint.
  const PREF_DEFAULT = { accent: '', mode: 'light' };
  function cachedPrefs(uid) { try { return Object.assign({}, PREF_DEFAULT, JSON.parse(localStorage.getItem('kh_portal_prefs_' + uid) || '{}')); } catch (e) { return Object.assign({}, PREF_DEFAULT); } }
  async function loadPrefs(uid) {
    const local = cachedPrefs(uid);
    if (uid === 'guest') return local;
    if (localStorage.getItem('kh_portal_prefs_dirty_' + uid)) { try { await savePrefs(uid, local); } catch (e) {} return local; }
    try {
      const r = await T(client().from('user_prefs').select('accent,mode').eq('user_id', uid).maybeSingle(), 6000);
      if (!r.error && r.data) {
        const p = { accent: r.data.accent || '', mode: r.data.mode || 'light' };
        localStorage.setItem('kh_portal_prefs_' + uid, JSON.stringify(p));
        return p;
      }
    } catch (e) {}
    return local;
  }
  async function savePrefs(uid, p) {
    const clean = { accent: /^#[0-9a-fA-F]{6}$/.test(p.accent || '') ? p.accent : '', mode: ['light', 'dark', 'auto'].includes(p.mode) ? p.mode : 'light' };
    localStorage.setItem('kh_portal_prefs_' + uid, JSON.stringify(clean));
    if (uid === 'guest') return clean;
    const dirty = 'kh_portal_prefs_dirty_' + uid;
    if (!navigator.onLine) { localStorage.setItem(dirty, '1'); return clean; }
    const r = await T(client().from('user_prefs').upsert({ user_id: uid, accent: clean.accent || null, mode: clean.mode, updated_at: new Date().toISOString() }), 8000);
    if (r.error) throw r.error;
    localStorage.removeItem(dirty);
    return clean;
  }
  // Apply prefs to the page: the accent becomes the brand colour (--ledger-red + --accent)
  function applyPrefs(p) {
    const root = document.documentElement;
    const mode = p.mode === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : p.mode;
    root.setAttribute('data-theme', mode === 'dark' ? 'dark' : 'light');
    root.style.colorScheme = mode === 'dark' ? 'dark' : 'light';
    if (p.accent) {
      root.style.setProperty('--ledger-red', p.accent);
      root.style.setProperty('--accent', p.accent);
      root.style.setProperty('--on-accent', '#ffffff');
    } else {
      ['--ledger-red', '--accent', '--on-accent'].forEach(v => root.style.removeProperty(v));
    }
  }

  window.KHPortal = { client, gate, requireLogin, signOut, usernameOf, toast, esc, geo, loadPrefs, savePrefs, applyPrefs, cachedPrefs };
})();
if (document.documentElement.dataset.page && 'serviceWorker' in navigator) navigator.serviceWorker.register(KH_BASE + 'service-worker.js').catch(() => {});
