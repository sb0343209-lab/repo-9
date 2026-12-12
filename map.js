/* My Khata map helper (Leaflet + OpenStreetMap). Used by the hover preview in customer.js and by map.html. */
(function () {
  const LJS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js';
  const LCSS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => (v === null || v === undefined || v === '') ? NaN : Number(v);
  const ok = s => isFinite(num(s && s.lat)) && isFinite(num(s && s.lng)) && Math.abs(num(s.lat)) <= 90 && Math.abs(num(s.lng)) <= 180;
  let lp = null;
  function leaflet() {
    if (window.L && window.L.map) return Promise.resolve(window.L);
    if (lp) return lp;
    lp = new Promise((res, rej) => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = LCSS; document.head.appendChild(l);
      const s = document.createElement('script'); s.src = LJS;
      s.onload = () => window.L ? res(window.L) : rej(new Error('no leaflet'));
      s.onerror = () => { lp = null; rej(new Error('offline')); };
      document.head.appendChild(s);
    });
    return lp;
  }
  // Stores of one city share the same IP coordinates: spread them in a small ring so every pin can be tapped.
  function spread(list) {
    const g = {}; list.forEach(s => { const k = num(s.lat).toFixed(3) + ',' + num(s.lng).toFixed(3); (g[k] = g[k] || []).push(s); });
    const out = [];
    Object.keys(g).forEach(k => g[k].forEach((s, i, a) => {
      const lat = num(s.lat), lng = num(s.lng);
      if (a.length === 1) return out.push({ s, lat, lng });
      const ang = 2 * Math.PI * i / a.length, r = 0.004 * (1 + Math.floor(i / 8));
      out.push({ s, lat: lat + r * Math.sin(ang), lng: lng + r * Math.cos(ang) / Math.max(0.2, Math.cos(lat * Math.PI / 180)) });
    }));
    return out;
  }
  function km(a, b) {
    const R = 6371, d = x => x * Math.PI / 180, dl = d(b.lat - a.lat), dg = d(b.lng - a.lng);
    const h = Math.sin(dl / 2) ** 2 + Math.cos(d(a.lat)) * Math.cos(d(b.lat)) * Math.sin(dg / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // draw(el, { shops, me:{lat,lng,label}, interactive, onOpen(username) }) -> Promise<{map, markers}>
  async function draw(el, o) {
    o = o || {};
    let L;
    try { L = await leaflet(); } catch (e) { el.innerHTML = '<div style="padding:24px;text-align:center;font-size:13px;opacity:.7">The map needs an internet connection.</div>'; return null; }
    el.innerHTML = '';
    const map = L.map(el, { zoomControl: o.interactive !== false, scrollWheelZoom: false, attributionControl: true });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
    const pts = [], markers = {};
    spread((o.shops || []).filter(ok)).forEach(p => {
      const ic = L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 17], popupAnchor: [0, -16],
        html: '<div style="width:34px;height:34px;border-radius:50%;background:#fff;border:2px solid #dc2626;display:flex;align-items:center;justify-content:center;font-size:17px;box-shadow:0 2px 6px rgba(0,0,0,.35)">🏪</div>' });
      const m = L.marker([p.lat, p.lng], { icon: ic }).addTo(map);
      const n = (p.s.products || []).length;
      m.bindPopup('<b>' + esc(p.s.shop_name || p.s.username) + '</b><br>' + esc(p.s.city || '') + (p.s.city ? ' · ' : '') + n + ' products' +
        (o.onOpen ? '<br><a href="#" data-open-store="' + esc(p.s.username) + '" style="font-weight:700">Open store →</a>' : ''));
      markers[String(p.s.username).toLowerCase()] = m;
      pts.push([p.lat, p.lng]);
    });
    if (o.me && ok(o.me)) {
      const ic = L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11],
        html: '<div style="width:22px;height:22px;border-radius:50%;background:#2563eb;border:3px solid #fff;box-shadow:0 0 0 6px rgba(37,99,235,.25),0 2px 6px rgba(0,0,0,.4)"></div>' });
      L.marker([num(o.me.lat), num(o.me.lng)], { icon: ic, zIndexOffset: 1000 }).addTo(map).bindPopup('<b>You are here</b>' + (o.me.label ? '<br>' + esc(o.me.label) : ''));
      pts.push([num(o.me.lat), num(o.me.lng)]);
    }
    if (pts.length > 1) map.fitBounds(pts, { padding: [28, 28], maxZoom: 15 });
    else if (pts.length === 1) map.setView(pts[0], 13);
    else map.setView([30.4, 69.3], 4);
    if (o.onOpen) el.addEventListener('click', e => { const a = e.target.closest && e.target.closest('[data-open-store]'); if (a) { e.preventDefault(); o.onOpen(a.getAttribute('data-open-store')); } });
    setTimeout(() => map.invalidateSize(), 60);
    return { map, markers };
  }
  // Where is this customer? exact position (if they allowed it before) else the IP position.
  function myPos() {
    const rd = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
    const ex = rd('kh_geo_exact'), ip = rd('kh_geo3');
    if (ex && ok(ex) && Date.now() - (ex.t || 0) < 864e5) return { lat: ex.lat, lng: ex.lng, label: 'Exact location' };
    if (ip && ok(ip)) return { lat: ip.lat, lng: ip.lng, label: (ip.city || '') + (ip.city ? ' (approximate)' : 'Approximate location') };
    return null;
  }
  async function ensureIpGeo() {
    if (myPos()) return myPos();
    try {
      const r = await fetch('https://get.geojs.io/v1/ip/geo.json'); const j = await r.json();
      const g = { city: j.city || '', country: j.country || '', cc: j.country_code || '', lat: parseFloat(j.latitude) || null, lng: parseFloat(j.longitude) || null, t: Date.now() };
      if (g.city || g.country) localStorage.setItem('kh_geo3', JSON.stringify(g));
    } catch (e) {}
    return myPos();
  }
  function exactNow() {
    return new Promise((res, rej) => {
      if (!navigator.geolocation) return rej(new Error('Location is not supported on this device.'));
      navigator.geolocation.getCurrentPosition(p => {
        const g = { lat: p.coords.latitude, lng: p.coords.longitude, t: Date.now() };
        try { localStorage.setItem('kh_geo_exact', JSON.stringify(g)); } catch (e) {}
        res(g);
      }, e => rej(new Error(e && e.code === 1 ? 'Location permission was denied.' : 'Could not get your location.')), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    });
  }
  window.KHMap = { draw, myPos, ensureIpGeo, exactNow, km, ok, esc };
})();
