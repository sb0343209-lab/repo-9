if (document.documentElement.dataset.page === 'admin') {
(function () {
  'use strict';
  const P = window.KHPortal;
  const $ = id => document.getElementById(id);
  const esc = P.esc;
  const up = s => String(s == null ? '' : s).toUpperCase();
  const money = n => 'Rs ' + Math.round(Number(n) || 0).toLocaleString('en-US');
  const PLAN = { monthly: 'Monthly', yearly: 'Yearly' };
  const METHOD = { jazzcash: 'JazzCash', easypaisa: 'EasyPaisa', bank: 'Bank transfer' };
  const dt = v => { const t = Date.parse(v); return isFinite(t) ? new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };
  const dOnly = v => { const t = Date.parse(v); return isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'; };

  const PRICE = { monthly: 99, yearly: 399 };
  let sb = null, all = [], users = [], filter = 'all', timer = null, pass = ''; // password stays in memory only

  async function call(fn, args) {
    const r = await sb.rpc('admin_call', { p_pass: pass, p_fn: fn, p_args: args || {} });
    if (r.error) return r;
    if (r.data.error) return { error: { message: r.data.error } };
    return { data: r.data.data };
  }

  function askPassword() {
    return new Promise(done => {
      const g = document.createElement('div');
      g.className = 'kh-gate';
      g.innerHTML = '<div class="kh-gate-card"><h1>Admin password</h1><div class="field"><label>18-digit password</label><input id="ap" type="password" inputmode="numeric" maxlength="18" autocomplete="off"></div><div class="kh-gate-msg" id="am"></div><button class="add-btn" id="ago" type="button">Unlock</button></div>';
      document.body.appendChild(g);
      const i = g.querySelector('#ap'), b = g.querySelector('#ago'), m = g.querySelector('#am');
      const go = async () => {
        if (!/^\d{18}$/.test(i.value)) { m.textContent = 'Enter all 18 digits.'; return; }
        b.disabled = true; pass = i.value;
        const r = await call('check');
        b.disabled = false; i.value = '';
        if (r.error) { pass = ''; m.textContent = errText(r.error); return; }
        window.__khAdminPass = pass; // memory only: lets the "Open store" tab skip the password prompt
        g.remove(); done();
      };
      b.onclick = go;
      i.onkeydown = e => { if (e.key === 'Enter') go(); };
      i.focus();
    });
  }

  function errText(e) {
    const m = String((e && (e.message || e.hint)) || '');
    if (/BAD_PASS/.test(m)) return 'Wrong password.';
    if (/LOCKED/.test(m)) return 'Too many wrong attempts. Try again in 15 minutes.';
    if (/NOT_ADMIN/.test(m)) return 'This account is not an admin.';
    if (/NOT_PENDING/.test(m)) return 'This payment has already been decided.';
    if (/PLAN_ACTIVE/.test(m)) return 'This account already has an active plan. A new plan can be given only after it ends.';
    if (/READ_ONLY/.test(m)) return 'Read-only: this admin view cannot change user data.';
    return m || 'Something went wrong. Please try again.';
  }

  function notAdmin() {
    document.body.innerHTML =
      '<div class="kh-gate"><div class="kh-gate-card">' +
      '<h1>Not an admin</h1>' +
      '<div class="kh-gate-sub">This account is not approved as admin. Set is_admin to true in its profile.</div>' +
      '<button class="add-btn" id="na-out" type="button">Logout</button></div></div>';
    document.getElementById('na-out').onclick = () => P.signOut();
  }

  async function loadAll() {
    const r = await call('payments');
    if (r.error) {
      if (/NOT_ADMIN/.test(r.error.message || '')) return notAdmin();
      P.toast(errText(r.error));
      return;
    }
    all = r.data || [];
    renderStats();
    renderPending();
    renderAll();
    await loadUsers();
  }

  function renderStats() {
    const pend = all.filter(p => p.status === 'pending');
    const ok = all.filter(p => p.status === 'approved');
    $('s-pend').textContent = pend.length;
    $('s-ok').textContent = ok.length;
    $('s-rev').textContent = money(ok.reduce((a, p) => a + (Number(p.amount) || 0), 0));
  }

  function card(p) {
    const st = { pending: ['restock', 'Pending'], approved: ['ok', 'Approved'], rejected: ['fail', 'Rejected'] }[p.status] || ['fail', p.status];
    const planNow = p.user_plan && p.user_expires && Date.parse(p.user_expires) > Date.now()
      ? PLAN[p.user_plan] + ' · till ' + dOnly(p.user_expires)
      : 'No active plan';
    return '<div class="stock-card ' + (p.status === 'pending' ? 'restock' : p.status === 'approved' ? '' : 'fail') + ' mb-8">' +
      '<div class="stock-name">' + esc(up(p.username)) + ' · ' + money(p.amount) + ' · ' + (PLAN[p.plan] || p.plan) + '</div>' +
      '<div class="stock-meta">' + esc(METHOD[p.method] || p.method) + ' · TXN <span class="txn-code">' + esc(p.txn_id) + '</span> · ' + dt(p.created_at) + '</div>' +
      '<div class="stock-meta">Current plan: ' + esc(planNow) + '</div>' +
      '<div class="adm-actions">' +
        '<span class="stock-badge ' + st[0] + '">' + st[1] + '</span>' +
        (p.status === 'pending'
          ? '<button class="add-btn secondary act-btn" type="button" data-act="approve" data-id="' + p.id + '">Approve</button>' +
            '<button class="add-btn act-btn act-danger" type="button" data-act="reject" data-id="' + p.id + '">Reject</button>'
          : '') +
        '<button class="back-btn" type="button" data-act="copy" data-txn="' + esc(p.txn_id) + '">Copy TXN</button>' +
      '</div></div>';
  }

  function renderPending() {
    const list = all.filter(p => p.status === 'pending');
    $('v-pending').innerHTML = list.length
      ? list.map(card).join('')
      : '<div class="no-results">No pending payments.</div>';
  }

  function renderAll() {
    const names = [['all', 'All'], ['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']];
    $('filters').innerHTML = names.map(([v, l]) => '<button type="button" class="chip-toggle' + (filter === v ? ' on' : '') + '" data-f="' + v + '">' + l + '</button>').join('');
    const list = all.filter(p => filter === 'all' || p.status === filter);
    $('all-list').innerHTML = list.length ? list.map(card).join('') : '<div class="no-results">Nothing in this filter.</div>';
  }

  async function decide(id, approve) {
    if (!window.confirm(approve
      ? 'Approve this payment? The plan will be activated for this user.'
      : 'Reject this payment?')) return;
    const r = await call(approve ? 'approve' : 'reject', { id: Number(id) });
    if (r.error) return P.toast(errText(r.error));
    P.toast(approve ? 'Approved. Plan activated.' : 'Rejected.');
    loadAll();
  }

  function onListClick(e) {
    const b = e.target.closest && e.target.closest('[data-act]'); if (!b) return;
    const a = b.getAttribute('data-act');
    if (a === 'approve') return decide(b.getAttribute('data-id'), true);
    if (a === 'reject') return decide(b.getAttribute('data-id'), false);
    if (a === 'copy') {
      const t = b.getAttribute('data-txn') || '';
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => P.toast('TXN copied'), () => P.toast(t));
      else P.toast(t);
    }
  }

  // ---------- Users: everyone (PK001, PK002, ...). Click one to open the account like its owner would ----------
  const natural = (a, b) => String(a.username).localeCompare(String(b.username), undefined, { numeric: true });
  const planOf = u => u.plan && u.plan_expires_at && Date.parse(u.plan_expires_at) > Date.now()
    ? { on: true, text: (PLAN[u.plan] || u.plan) + ' · till ' + dOnly(u.plan_expires_at) } : { on: false, text: 'Free' };

  async function loadUsers(redetail) {
    const r = await call('users');
    if (r.error) { $('u-list').innerHTML = '<div class="no-results">' + esc(errText(r.error)) + '<br>Run fix.sql in Supabase.</div>'; return; }
    users = (r.data || []).slice().sort(natural);
    renderUsers();
    const open = $('u-detail').getAttribute('data-uid');
    if (redetail && open && !$('u-detail').hidden) showUser(open);   // only after a change (the 60 s refresh must not wipe what you are typing)
  }

  function renderUsers() {
    const q = $('u-q').value.trim().toLowerCase();
    const list = users.filter(u => !q || [u.username, u.shop_name, u.city].some(v => String(v || '').toLowerCase().includes(q)));
    $('u-count').textContent = list.length + ' of ' + users.length + ' accounts · ' + users.filter(u => planOf(u).on).length + ' with an active plan';
    $('u-list').innerHTML = list.length ? list.map(u => {
      const p = planOf(u);
      return '<div class="stock-card mb-8" data-uid="' + esc(u.user_id) + '" role="button" tabindex="0" style="cursor:pointer">' +
        '<div class="stock-name">' + esc(up(u.username)) + (u.is_admin ? ' · Admin' : '') + (u.shop_name ? ' · ' + esc(u.shop_name) : '') + '</div>' +
        '<div class="stock-meta">' + esc(u.city || '—') + ' · ' + (u.customers == null ? 'no data yet' : u.customers + ' customers') + ' · joined ' + dOnly(u.created_at) + '</div>' +
        '<span class="stock-badge ' + (p.on ? 'ok' : 'restock') + '">' + esc(p.text) + '</span></div>';
    }).join('') : '<div class="no-results">No accounts found.</div>';
  }

  function openStore(u) {
    const p = 'a' + String(u.user_id).replace(/-/g, '').slice(0, 10);   // separate local data keys, the admin's own data is never touched
    window.open('../index.html?p=' + p + '&admin=' + encodeURIComponent(u.user_id), '_blank');
  }

  function showUser(uid) {
    const u = users.find(x => x.user_id === uid); if (!u) return;
    const p = planOf(u), d = $('u-detail');
    d.setAttribute('data-uid', uid);
    d.innerHTML =
      '<button class="back-btn" type="button" data-u="back">← All users</button>' +
      '<div class="stock-card">' +
        '<div class="adm-user">' + esc(up(u.username)) + (u.is_admin ? ' <span class="portal-admin-tag">Admin</span>' : '') + '</div>' +
        '<div class="stock-meta">' + esc(u.shop_name || 'No shop name') + ' · ' + esc(u.city || '—') + '</div>' +
        '<div class="stock-meta">' + (u.customers == null ? 'No cloud data yet' : u.customers + ' customers') + ' · joined ' + dOnly(u.created_at) + ' · last login ' + dOnly(u.last_sign_in_at) + '</div>' +
        '<span class="stock-badge ' + (p.on ? 'ok' : 'restock') + '">Plan: ' + esc(p.text) + '</span>' +
        '<button class="add-btn mt-10" type="button" data-u="open"' + (u.customers == null ? ' disabled' : '') + '>Open store (view only)</button>' +
        (p.on
          ? '<div class="section-title">Plan is active</div>' +
            '<div class="stock-meta">No change while this plan runs. A monthly or yearly plan can be given only after it ends on ' + dOnly(u.plan_expires_at) + '.</div>'
          : '<div class="section-title">Give a plan (no payment request needed)</div>' +
            '<div class="btn-row">' +
              '<button class="add-btn secondary mb-0" type="button" data-set="monthly">Monthly · Rs ' + PRICE.monthly + '<br><small>+30 days</small></button>' +
              '<button class="add-btn blue mb-0" type="button" data-set="yearly">Yearly · Rs ' + PRICE.yearly + '<br><small>+365 days</small></button>' +
            '</div>') +
        '<details class="mt-10"><summary class="stock-meta" style="cursor:pointer">Advanced: raw account data</summary>' +
          '<button class="add-btn mt-10" type="button" data-u="raw">Load data</button><textarea id="u-raw" rows="14" readonly hidden style="width:100%" aria-label="Account data"></textarea>' +
          '</details>' +
      '</div>';
    $('u-listview').hidden = true; d.hidden = false;
    d.onclick = async e => {
      const b = e.target.closest && e.target.closest('[data-u],[data-set]'); if (!b) return;
      if (b.dataset.u === 'back') { d.hidden = true; d.removeAttribute('data-uid'); $('u-listview').hidden = false; return; }
      if (b.dataset.u === 'open') return openStore(u);
      if (b.dataset.u === 'raw') return rawData(u);
      if (b.dataset.set) {
        const plan = b.dataset.set;
        const label = plan === 'none' ? 'remove the plan' : 'give the ' + PLAN[plan] + ' plan (Rs ' + PRICE[plan] + ', ' + (plan === 'monthly' ? '+30' : '+365') + ' days)';
        if (!window.confirm(up(u.username) + ': ' + label + '?')) return;
        const s = await call('plan', { uid: u.user_id, plan });
        if (s.error) return P.toast(errText(s.error));
        P.toast('Plan updated');
        await loadUsers(true);
      }
    };
  }

  async function rawData(u) {
    const r = await sb.rpc('admin_data', { p_pass: pass, p_uid: u.user_id, p_data: null });
    const err = r.error || (r.data && r.data.error && { message: r.data.error });
    if (err) return P.toast(errText(err));
    if (!r.data.data) return P.toast('No cloud data for this account.');
    $('u-raw').value = JSON.stringify(r.data.data, null, 2); $('u-raw').hidden = false;
  }

  function bind() {
    document.querySelectorAll('.tabs [data-tab]').forEach(b => b.onclick = () => {
      const v = b.getAttribute('data-tab');
      document.querySelectorAll('.tabs [data-tab]').forEach(x => x.classList.toggle('active', x === b));
      $('v-users').hidden = v !== 'users';
      $('v-pending').hidden = v !== 'pending';
      $('v-all').hidden = v !== 'all';
    });
    $('filters').onclick = e => {
      const b = e.target.closest && e.target.closest('[data-f]'); if (!b) return;
      filter = b.getAttribute('data-f'); renderAll();
    };
    $('v-pending').onclick = onListClick;
    $('all-list').onclick = onListClick;
    $('u-q').addEventListener('input', renderUsers);
    $('u-list').onclick = e => { const c = e.target.closest && e.target.closest('[data-uid]'); if (c) showUser(c.getAttribute('data-uid')); };
    $('u-list').onkeydown = e => { const c = e.target.closest && e.target.closest('[data-uid]'); if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); showUser(c.getAttribute('data-uid')); } };
    $('a-refresh').onclick = () => loadAll();
    $('a-out').onclick = () => P.signOut();
    timer = setInterval(() => { if (!document.hidden) loadAll(); }, 60000);
  }

  async function boot() {
    try { sb = P.client(); }
    catch (e) { document.body.innerHTML = '<p class="boot-error">' + esc(e.message) + '</p>'; return; }
    const session = await P.requireLogin();
    const name = P.usernameOf(session);
    $('a-sub').textContent = up(name) + ' · Users, payments & plans';
    await askPassword();
    $('app').hidden = false;
    bind();
    await loadAll();
  }

  boot();
})();
}
