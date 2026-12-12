/* Shop owner: customer orders. Header button sits between the sync circle and Settings (gear). */
(function () {
  const ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l1.5-5h15L21 9"/><path d="M3 9a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/><path d="M5 12v8h14v-8"/><path d="M10 20v-5h4v5"/></svg>';
  const X_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="M6 6l12 12"/></svg>';
  const el = (t, text, cls) => { const e = document.createElement(t); if (text != null && text !== '') e.textContent = text; if (cls) e.className = cls; return e; };
  const rs = n => 'Rs ' + Math.round(Number(n) || 0).toLocaleString('en-US');
  const when = v => { const t = Date.parse(v); return isFinite(t) ? new Date(t).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''; };

  // ---- header button (store icon) ----
  const fab = el('button', '', 'icon-btn');
  fab.type = 'button'; fab.id = 'orders-btn';
  fab.setAttribute('aria-label', 'Customer orders'); fab.setAttribute('data-tip', 'Customer orders');
  fab.style.position = 'relative'; fab.style.flex = 'none';
  fab.innerHTML = ICON;
  const badge = el('span');
  badge.style.cssText = 'position:absolute;top:2px;right:0;min-width:16px;height:16px;padding:0 4px;border-radius:99px;background:#dc2626;color:#fff;font:700 10px/16px Inter,sans-serif;text-align:center;display:none;box-sizing:border-box';
  fab.append(badge);

  // ---- dialog ----
  const box = el('dialog');
  box.style.cssText = 'width:min(94vw,440px);max-height:86vh;padding:0;border:0;border-radius:16px;background:var(--card,Canvas);color:var(--ink,inherit);overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.35)';
  const st = document.createElement('style');
  st.textContent = '#orders-dlg::backdrop{background:rgba(0,0,0,.5)}#orders-dlg[open]{display:flex;flex-direction:column}';
  box.id = 'orders-dlg';
  document.head.append(st); document.body.append(box);
  box.addEventListener('click', e => { if (e.target === box) box.close(); }); // tap outside = close

  const place = () => { const g = document.getElementById('settings-btn'); if (g && g.previousElementSibling !== fab) g.before(fab); };
  const root = document.getElementById('root');
  if (root) new MutationObserver(place).observe(root, { childList: true, subtree: true });
  place();

  const ks = () => window.__ks;
  const me = () => { const k = ks(); return k && k.userId && k.userId() && String(k.username || ''); };

  async function fetchOpen() {
    const k = ks(), name = me();
    if (!name) return { error: 'login' };
    if (k.adminCall) { const ar = await k.adminCall('orders', { store: name }); return ar.error ? { error: 'load' } : { data: ar.data || [] }; } // admin view
    const r = await k.from('kh_orders').select('*').ilike('store', name).neq('status', 'collected').order('created_at', { ascending: false });
    return r.error ? { error: 'load' } : { data: r.data || [] };
  }
  function setBadge(n) { badge.textContent = n > 99 ? '99+' : String(n); badge.style.display = n > 0 ? 'block' : 'none'; }
  async function refreshBadge() {
    try { const r = await fetchOpen(); if (r.data) setBadge(r.data.filter(o => o.status === 'pending').length); } catch (e) {}
  }

  function card(o, reload) {
    const c = el('div', '', 'stock-card');
    c.style.marginBottom = '10px';
    const top = el('div'); top.style.cssText = 'display:flex;justify-content:space-between;gap:10px;align-items:flex-start';
    const nm = el('div', o.product, 'stock-name'); nm.style.wordBreak = 'break-word';
    const tot = el('div', rs(o.qty * o.price)); tot.style.cssText = 'font-weight:800;white-space:nowrap';
    top.append(nm, tot);
    const line = el('div', o.qty + ' × ' + rs(o.price), 'stock-meta');
    const who = el('div', '👤 ' + (o.customer_name || 'Customer') + (when(o.created_at) ? ' · ' + when(o.created_at) : ''), 'stock-meta');
    const row = el('div'); row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:4px';
    const badgeEl = el('span', o.status === 'ready' ? 'Ready for pickup' : 'New order', 'stock-badge ' + (o.status === 'ready' ? 'ok' : 'restock'));
    row.append(badgeEl);
    if (o.status === 'pending') {
      const b = el('button', 'Mark ready', 'add-btn');
      b.type = 'button'; b.style.cssText = 'margin:0;width:auto;padding:8px 14px';
      b.onclick = async () => {
        b.disabled = true;
        const k = ks(), r = k.adminCall ? await k.adminCall('order_ready', { id: o.id }) : await k.from('kh_orders').update({ status: 'ready' }).eq('id', o.id);
        if (r.error) { b.disabled = false; b.textContent = 'Failed, retry'; return; }
        reload();
      };
      row.append(b);
    }
    c.append(top, line, who, row);
    return c;
  }

  async function show() {
    const head = el('div'); head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 14px 12px 18px;border-bottom:1px solid var(--line,#e5e5e5);flex:none';
    const title = el('h2', 'Customer orders'); title.style.cssText = 'margin:0;font-size:18px';
    const x = el('button'); x.type = 'button'; x.className = 'icon-btn'; x.setAttribute('aria-label', 'Close'); x.innerHTML = X_ICON;
    x.style.cssText = 'margin-left:auto;flex:none';
    x.onclick = () => box.close();
    head.append(title, x);
    const body = el('div'); body.style.cssText = 'padding:14px 16px 18px;overflow-y:auto;flex:1';
    body.append(el('p', 'Loading…', 'no-results'));
    box.replaceChildren(head, body);
    if (!box.open) box.showModal();

    let r;
    try { r = await fetchOpen(); } catch (e) { r = { error: 'load' }; }
    body.replaceChildren();
    if (r.error === 'login') return body.append(el('p', 'Please log in first.', 'no-results'));
    if (r.error) return body.append(el('p', 'Could not load orders. Check internet and run fix.sql in Supabase.', 'no-results'));
    const list = r.data, pend = list.filter(o => o.status === 'pending'), ready = list.filter(o => o.status === 'ready');
    setBadge(pend.length);
    title.textContent = 'Customer orders (' + list.length + ')';
    if (!list.length) return body.append(el('p', 'No open orders right now.', 'no-results'));
    const sec = (label, arr) => {
      if (!arr.length) return;
      body.append(el('div', label + ' · ' + arr.length, 'section-title'));
      arr.forEach(o => body.append(card(o, show)));
    };
    sec('New', pend); sec('Ready for pickup', ready);
  }

  fab.onclick = show;
  // order count on the icon + store listing for customers
  let tries = 0;
  const wait = setInterval(() => { if (me() || ++tries > 20) { clearInterval(wait); if (me()) refreshBadge(); } }, 1500);
  setInterval(() => { if (!document.hidden && me()) refreshBadge(); }, 60000);
  setTimeout(() => window.__ks && window.__ks.publish && window.__ks.publish(), 6000);
})();
