// Extra layers: local horizon geography (city light domes, tall landmarks), comets, meteor showers,
// and the "Tonight" panel. Hooks into app.js through window.SKY_LAYERS / window.SkyWindow.api.
(function () {
  'use strict';
  const A = window.Astro, D2R = A.D2R, R2D = A.R2D;
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sw.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sw.' + k, JSON.stringify(v)); } catch (e) {} },
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dir8 = (az) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((az % 360) + 360) % 360 / 45) % 8];
  const azAltToEnu = (az, alt) => { const ca = Math.cos(alt * D2R); return [ca * Math.sin(az * D2R), ca * Math.cos(az * D2R), Math.sin(alt * D2R)]; };
  const fmtTime = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const fmtDay = (d) => d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });

  // =====================================================================
  // Horizon geography from OpenStreetMap (Overpass API)
  // =====================================================================
  const GEO = { places: [], marks: [], status: 'idle', key: null };
  function haversine(lat1, lon1, lat2, lon2) {
    const p1 = lat1 * D2R, p2 = lat2 * D2R, dp = p2 - p1, dl = (lon2 - lon1) * D2R;
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    const dist = 2 * 6371 * Math.asin(Math.sqrt(a));
    const brg = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl)) * R2D;
    return { km: dist, az: (brg + 360) % 360 };
  }
  function parseHeight(h) { const m = /^\s*([\d.]+)\s*(m|ft|')?/.exec(h || ''); if (!m) return null; return m[2] === 'ft' || m[2] === "'" ? +m[1] * 0.3048 : +m[1]; }
  async function loadGeo(lat, lon) {
    const key = lat.toFixed(1) + ',' + lon.toFixed(1);
    if (GEO.key === key || GEO.status === 'loading') return;
    const cached = store.get('geoCache', null);
    if (cached && cached.key === key && Date.now() - cached.t < 30 * 86400e3) { GEO.raw = cached.els; GEO.key = key; GEO.status = 'ok'; relayoutGeo(lat, lon); return; }
    GEO.status = 'loading';
    const q = `[out:json][timeout:40];(
      node["place"~"^(city|town)$"](around:100000,${lat},${lon});
      nwr["man_made"~"^(mast|tower|chimney|communications_tower)$"]["height"~"^([6-9][0-9]|[1-9][0-9]{2,})"](around:50000,${lat},${lon});
      nwr["building"]["height"~"^[1-9][0-9]{2,}"](around:30000,${lat},${lon});
      node["natural"="peak"]["ele"]["name"](around:30000,${lat},${lon});
    );out center tags;`;
    // public Overpass servers; some block or rate-limit particular networks, so try each in turn
    const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
    try {
      let j = null, lastErr = 'no server';
      for (const url of SERVERS) {
        const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 60000);
        try {
          const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ac.signal });
          const txt = await r.text();
          if (!r.ok || txt.trim()[0] !== '{') throw new Error('HTTP ' + r.status);
          j = JSON.parse(txt); if (!Array.isArray(j.elements)) throw new Error('bad reply');
          break;
        } catch (err) { lastErr = err.name === 'AbortError' ? 'timeout' : err.message; } finally { clearTimeout(timer); }
      }
      if (!j) throw new Error(lastErr);
      GEO.raw = j.elements.map((e) => ({ lat: e.lat ?? e.center?.lat, lon: e.lon ?? e.center?.lon, t: e.tags || {} })).filter((e) => e.lat != null);
      store.set('geoCache', { key, t: Date.now(), els: GEO.raw });
      GEO.key = key; GEO.status = 'ok'; relayoutGeo(lat, lon);
    } catch (e) { GEO.status = 'error: ' + e.message; setTimeout(() => { if (GEO.status.startsWith('error')) GEO.status = 'idle'; }, 120000); }
  }
  function relayoutGeo(lat, lon) {
    const obsAlt = (window.SkyWindow && window.SkyWindow.altM) || 0;
    GEO.places = []; GEO.marks = []; GEO.inside = null;
    for (const e of GEO.raw || []) {
      const { km, az } = haversine(lat, lon, e.lat, e.lon);
      if (km < 0.3) continue;
      const t = e.t;
      if (t.place === 'city' || t.place === 'town') {
        const pop = parseInt(String(t.population || '').replace(/[^\d]/g, ''), 10) || (t.place === 'city' ? 150000 : 15000);
        // Walker's law: sky glow ~ population x distance^-2.5
        const glow = pop * Math.pow(Math.max(km, 2), -2.5);
        const radiusKm = 0.25 * Math.sqrt(pop / 1000);
        if (km < radiusKm * 1.1) { if (!GEO.inside || pop > GEO.inside.pop) GEO.inside = { name: t.name || 'a town', pop }; continue; }
        GEO.places.push({ name: t.name || t['name:en'] || 'Town', pop, km, az, glow, halfWidth: Math.min(40, Math.atan2(radiusKm, km) * R2D), city: t.place === 'city' });
      } else {
        const peak = t.natural === 'peak';
        const h = peak ? 0 : parseHeight(t.height);
        const ele = parseHeight(t.ele) || 0;
        const top = peak ? ele : h + (ele || 0);
        // apparent elevation incl. curvature + typical refraction (k=0.13)
        const dM = km * 1000, drop = dM * dM / (2 * 6371000 / (1 - 0.13));
        const relTop = peak ? top - obsAlt : (ele ? top - obsAlt : h);
        const elev = Math.atan2(relTop - drop, dM) * R2D;
        if (peak && (elev < 0.15 || km > 30)) continue;
        const kind = peak ? 'Hill / peak' : t.man_made === 'chimney' ? 'Chimney' : t.building ? 'Tall building' : t.man_made === 'tower' && /communication|transmitter/.test(t['tower:type'] || '') ? 'Transmitter tower' : t.man_made === 'mast' ? 'Mast' : 'Tower';
        GEO.marks.push({ name: t.name || kind, kind, km, az, heightM: peak ? ele : h, elev: Math.max(0.05, elev), peak });
      }
    }
    GEO.places.sort((a, b) => b.glow - a.glow);
    GEO.marks.sort((a, b) => (b.heightM / b.km) - (a.heightM / a.km));
    GEO.marks = GEO.marks.filter((m, i, arr) => !arr.slice(0, i).some((o) => o.name === m.name && Math.abs(o.az - m.az) < 4)).slice(0, 40);
    GEO.places = GEO.places.filter((p, i, arr) => !arr.slice(0, i).some((o) => o.name === p.name));
    const maxGlow = GEO.places.length ? GEO.places[0].glow : 1;
    GEO.places.forEach((p) => { p.rel = p.glow / maxGlow; });
    GEO.places = GEO.places.filter((p, i) => i < 25 && (p.rel > 0.02 || p.km < 15));
  }

  function drawGeo(api) {
    const { ctx, project, P, D } = api;
    if (!GEO.places.length && !GEO.marks.length) return;
    // light domes: nested half-ellipses in alt/az, each point projected, so perspective stays correct
    for (const p of GEO.places) {
      const H = 3 + 12 * Math.sqrt(p.rel), Wd = Math.min(28, Math.max(1.5, p.halfWidth) * 1.4);
      const a = Math.min(0.32, 0.06 + 0.26 * Math.sqrt(p.rel)) / 10;
      for (let layer = 1; layer <= 10; layer++) {
        const top = H * layer / 10, half = Wd * Math.sqrt(layer / 10);
        ctx.beginPath(); let ok = true, n = 0;
        for (let k = 0; k <= 16; k++) {
          const f = -1 + k / 8, alt = top * Math.sqrt(Math.max(0, 1 - f * f));
          if (!project(...azAltToEnu(p.az + f * half, alt), D)) { ok = false; break; }
          if (n++) ctx.lineTo(P.x, P.y); else ctx.moveTo(P.x, P.y);
        }
        if (!ok) break;
        ctx.closePath(); ctx.fillStyle = `rgba(255,160,85,${a})`; ctx.fill();
      }
    }
    // labels are queued and placed afterwards so they don't overlap
    const queue = [];
    for (const p of GEO.places) {
      if (!project(...azAltToEnu(p.az, 0), D) || !api.onScreen(-10)) continue;
      const x = P.x, y = P.y - 8;
      const big = p.rel > 0.25;
      queue.push({ t: `${p.name} ${p.km.toFixed(0)} km`, x, y, col: big ? 'rgba(255,190,130,0.95)' : 'rgba(255,190,130,0.7)', font: big ? '600 12px' : '11px', pri: 10 + p.rel * 10 });
      api.addHit({ x, y, r: 22, pri: 0.5, enu: azAltToEnu(p.az, 0), custom: { name: p.name, kind: (p.city ? 'City' : 'Town') + ' · light pollution', enu: azAltToEnu(p.az, 0),
        rows: [['Direction', `${p.az.toFixed(0)}° ${dir8(p.az)}`], ['Distance', `${p.km.toFixed(1)} km`], ['Population', p.pop.toLocaleString() + (p.pop === 150000 || p.pop === 15000 ? ' (estimated)' : '')], ['Sky glow', p.rel > 0.5 ? 'strongest on your horizon' : p.rel > 0.15 ? 'noticeable' : 'faint']],
        note: 'The orange dome shows roughly how far up this town’s light glow reaches. Faint stars are washed out in this direction.' } });
    }
    // landmarks
    for (const m of GEO.marks) {
      if (!project(...azAltToEnu(m.az, 0), D) || !api.onScreen(20)) continue;
      const x0 = P.x, y0 = P.y;
      project(...azAltToEnu(m.az, m.elev), D);
      let x1 = P.x, y1 = P.y;
      if (Math.hypot(x1 - x0, y1 - y0) < 6) { const k = 6 / Math.max(0.01, Math.hypot(x1 - x0, y1 - y0)); x1 = x0 + (x1 - x0) * k; y1 = y0 + (y1 - y0) * k; }
      ctx.strokeStyle = m.peak ? 'rgba(170,210,150,0.9)' : 'rgba(255,120,120,0.95)'; ctx.lineWidth = m.peak ? 1.5 : 2;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      if (!m.peak) { ctx.fillStyle = 'rgba(255,90,90,0.95)'; ctx.beginPath(); ctx.arc(x1, y1, 2.5, 0, 6.283); ctx.fill(); }
      else { ctx.fillStyle = 'rgba(170,210,150,0.9)'; ctx.beginPath(); ctx.moveTo(x1, y1 - 4); ctx.lineTo(x1 - 4, y1 + 2); ctx.lineTo(x1 + 4, y1 + 2); ctx.fill(); }
      queue.push({ t: m.peak ? m.name : `${m.name} ${Math.round(m.heightM)} m`, x: x1, y: y1 - 8, col: m.peak ? 'rgba(180,220,160,0.9)' : 'rgba(255,160,160,0.95)', font: '11px', pri: (m.peak ? 3 : 6) + m.elev });
      const enu = azAltToEnu(m.az, m.elev);
      api.addHit({ x: x1, y: y1, r: 16, pri: 1, enu, custom: { name: m.name, kind: m.kind, enu,
        rows: [['Direction', `${m.az.toFixed(0)}° ${dir8(m.az)}`], ['Distance', `${m.km.toFixed(1)} km`], [m.peak ? 'Summit' : 'Height', `${Math.round(m.heightM)} m`], ['Appears', `${m.elev.toFixed(2)}° above the horizon`]],
        note: m.peak ? 'Shown where the summit should appear, ignoring hills in between.' : 'A handy fixed marker for checking the compass: if the real one is off to the side, use Align.' } });
    }
    placeLabels(api, queue);
  }

  function placeLabels(api, queue) {
    const { ctx } = api, boxes = [];
    queue.sort((a, b) => b.pri - a.pri);
    for (const L of queue) {
      ctx.font = L.font + ' -apple-system, system-ui, sans-serif';
      const w = ctx.measureText(L.t).width + 6, h = 14;
      for (const dy of [0, -15, -30, -45]) {
        const b = { x: L.x - w / 2, y: L.y + dy - h + 3, w, h };
        if (boxes.some((o) => b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h)) continue;
        boxes.push(b);
        if (dy) { ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(L.x, L.y + 2); ctx.lineTo(L.x, L.y + dy + 3); ctx.stroke(); }
        api.label(L.t, L.x, L.y + dy, L.col, L.font, 'center');
        break;
      }
    }
  }

  // =====================================================================
  // Comets (Minor Planet Center orbital elements, fetched daily)
  // =====================================================================
  const COM = { all: [], bright: [], status: 'idle', lastCalc: -Infinity };
  async function loadComets() {
    if (COM.status === 'loading' || COM.status === 'ok') return;
    COM.status = 'loading';
    let txt = null; const cached = store.get('cometCache', null);
    if (cached && Date.now() - cached.t < 2 * 86400e3) txt = cached.txt;
    if (!txt) {
      try { const r = await fetch('https://minorplanetcenter.net/iau/MPCORB/CometEls.txt'); if (!r.ok) throw new Error('HTTP ' + r.status); txt = await r.text(); store.set('cometCache', { t: Date.now(), txt }); }
      catch (e) { if (cached) txt = cached.txt; else { COM.status = 'offline'; return; } }
    }
    COM.all = A.parseMpcComets(txt); COM.status = 'ok'; COM.lastCalc = -Infinity;
  }
  function calcComets(jd, limit) {
    COM.bright = [];
    for (const c of COM.all) {
      const p = A.cometPosition(c, jd);
      if (!isFinite(p.mag) || p.mag > limit) continue;
      COM.bright.push({ c, ...p });
    }
    COM.bright.sort((a, b) => a.mag - b.mag);
  }
  const howToSee = (m) => (m < 5 ? 'naked eye (dark sky)' : m < 8 ? 'binoculars' : m < 11 ? 'small telescope' : 'telescope');
  function drawComets(api) {
    const S = api.S;
    if (!S.comets || COM.status !== 'ok') return;
    if (performance.now() - COM.lastCalc > 60000) { COM.lastCalc = performance.now(); calcComets(api.jd, 12); }
    const { ctx, project, P, D, E } = api;
    for (const k of COM.bright) {
      const e = A.apply(E, k.eq);
      if (!project(e[0], e[1], e[2], D) || !api.onScreen(30)) continue;
      const x = P.x, y = P.y;
      // anti-sunward tail direction: step along the heliocentric direction
      const t = A.apply(E, k.helio), st = [e[0] + t[0] * 0.01, e[1] + t[1] * 0.01, e[2] + t[2] * 0.01];
      let ang = 0; if (project(st[0], st[1], st[2], D)) ang = Math.atan2(P.y - y, P.x - x);
      const size = Math.max(3, 9 - k.mag * 0.5);
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      const g = ctx.createLinearGradient(0, 0, size * 6, 0); g.addColorStop(0, 'rgba(170,255,230,0.55)'); g.addColorStop(1, 'rgba(170,255,230,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, -size * 0.6); ctx.lineTo(size * 6, -size * 1.4); ctx.lineTo(size * 6, size * 1.4); ctx.lineTo(0, size * 0.6); ctx.fill();
      const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, size); rg.addColorStop(0, 'rgba(220,255,245,0.95)'); rg.addColorStop(1, 'rgba(170,255,230,0)');
      ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(0, 0, size, 0, 6.283); ctx.fill(); ctx.restore();
      const short = k.c.name.replace(/\s*\(.*\)/, (m) => (k.c.name.startsWith('C/') ? m : '')).trim();
      api.label(short, x + size + 4, y - 4, 'rgba(170,255,230,0.95)', '600 12px', 'left');
      api.addHit({ x, y, r: 18, pri: 2, enu: e, custom: { name: k.c.name, kind: 'Comet · ' + howToSee(k.mag), mag: k.mag, enu: e,
        rows: [['From the Sun', `${k.r.toFixed(2)} AU`], ['From Earth', `${k.delta.toFixed(2)} AU (${(k.delta * 149.6).toFixed(0)} million km)`], ['Perihelion', fmtDay(new Date((k.c.T - 2440587.5) * 86400000))]],
        note: 'Comet brightness predictions are notoriously unreliable — it may be brighter or fainter than this.' } });
    }
  }

  // =====================================================================
  // Meteor showers (IMO working list, major showers)
  // =====================================================================
  // [name, start M-D, peak M-D, end M-D, radiant RA°, Dec°, ZHR, parent, speed km/s]
  const SHOWERS = [
    ['Quadrantids', '12-28', '01-04', '01-12', 230, 49, 110, '2003 EH1 (asteroid)', 41],
    ['Lyrids', '04-14', '04-22', '04-30', 271, 34, 18, 'Comet Thatcher', 49],
    ['Eta Aquariids', '04-19', '05-06', '05-28', 338, -1, 50, 'Comet Halley', 66],
    ['Southern Delta Aquariids', '07-12', '07-30', '08-23', 340, -16, 25, 'Comet 96P/Machholz', 41],
    ['Alpha Capricornids', '07-03', '07-30', '08-15', 307, -10, 5, 'Comet 169P/NEAT', 23],
    ['Perseids', '07-17', '08-12', '08-24', 48, 58, 100, 'Comet Swift–Tuttle', 59],
    ['Draconids', '10-06', '10-08', '10-10', 262, 54, 10, 'Comet Giacobini–Zinner', 20],
    ['Southern Taurids', '09-10', '10-10', '11-20', 32, 9, 5, 'Comet Encke', 27],
    ['Orionids', '10-02', '10-21', '11-07', 95, 16, 20, 'Comet Halley', 66],
    ['Northern Taurids', '10-20', '11-12', '12-10', 58, 22, 5, 'Comet Encke', 29],
    ['Leonids', '11-06', '11-17', '11-30', 152, 22, 15, 'Comet Tempel–Tuttle', 71],
    ['Geminids', '12-04', '12-14', '12-20', 112, 33, 150, '3200 Phaethon (asteroid)', 35],
    ['Ursids', '12-17', '12-22', '12-26', 217, 76, 10, 'Comet Tuttle', 33],
  ].map(([name, s, p, e, ra, dec, zhr, parent, speed]) => ({ name, s, p, e, ra, dec, zhr, parent, speed, vec: A.radecToVec(ra, dec) }));
  function mdToDate(md, year) { const [m, d] = md.split('-').map(Number); return new Date(year, m - 1, d, 12); }
  function showerStatus(sh, date) {
    // choose the occurrence of this shower nearest to date
    let best = null;
    for (const y of [date.getFullYear() - 1, date.getFullYear(), date.getFullYear() + 1]) {
      let s = mdToDate(sh.s, y), p = mdToDate(sh.p, y), e = mdToDate(sh.e, y);
      if (p < s) p = mdToDate(sh.p, y + 1); if (e < s) e = mdToDate(sh.e, y + 1);
      const dist = date < s ? s - date : date > e ? date - e : 0;
      if (!best || dist < best.dist) best = { s, p, e, dist };
    }
    const active = best.dist === 0;
    const dayMs = 86400e3, toPeak = (best.p - date) / dayMs;
    // activity falls off roughly linearly from peak to the ends
    let frac = 0;
    if (active) frac = date <= best.p ? Math.max(0.05, 1 - (best.p - date) / (best.p - best.s)) : Math.max(0.05, 1 - (date - best.p) / (best.e - best.p));
    frac = Math.pow(frac, 2.5); // most showers are sharply peaked
    return { ...best, active, toPeak, zhrNow: Math.round(sh.zhr * frac), soon: !active && best.s > date && (best.s - date) / dayMs < 14 };
  }
  function drawMeteors(api) {
    if (!api.S.meteors) return;
    const { ctx, project, P, D, E } = api;
    for (const sh of SHOWERS) {
      const st = showerStatus(sh, api.date);
      if (!st.active) continue;
      const e = A.apply(E, sh.vec);
      if (!project(e[0], e[1], e[2], D) || !api.onScreen(40)) continue;
      const x = P.x, y = P.y, strong = st.zhrNow >= 20;
      ctx.strokeStyle = strong ? 'rgba(255,140,220,0.9)' : 'rgba(255,140,220,0.55)'; ctx.lineWidth = 1.3;
      ctx.beginPath();
      for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 + 0.2, r0 = 7, r1 = 7 + (strong ? 16 : 10) * (k % 2 ? 0.6 : 1); ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); }
      ctx.stroke();
      api.label(`${sh.name} radiant`, x + 14, y + 22, 'rgba(255,160,225,0.95)', '600 12px', 'left');
      const aa = A.enuToAltAz(e), rate = Math.max(0, Math.round(st.zhrNow * Math.max(0, Math.sin(aa.alt * D2R)) * 0.5));
      api.addHit({ x, y, r: 26, pri: 2, enu: e, custom: { name: sh.name, kind: 'Meteor shower radiant', enu: e,
        rows: [['Peak', fmtDay(st.p) + (Math.abs(st.toPeak) < 0.6 ? ' (now!)' : st.toPeak > 0 ? ` (in ${Math.ceil(st.toPeak)} days)` : ` (${Math.floor(-st.toPeak)} days ago)`)], ['Active', `${fmtDay(st.s)} – ${fmtDay(st.e)}`], ['Peak rate', `up to ${sh.zhr} per hour (ideal sky)`], ['Expect now', aa.alt > 0 ? `~${rate} per hour from a dark site` : 'radiant is below the horizon'], ['Source', sh.parent], ['Speed', `${sh.speed} km/s`]],
        note: 'Meteors can appear anywhere in the sky; trace their trails back and they point to this spot. Best after midnight, away from lights, looking about 45° from the radiant.' } });
    }
  }

  // =====================================================================
  // Tonight panel
  // =====================================================================
  function riseSet(name, startDate, getEnu) {
    // coarse 10-minute search for the next horizon crossing over 24h
    const up0 = getEnu(startDate)[2] > 0;
    for (let m = 10; m <= 1440; m += 10) {
      const d = new Date(startDate.getTime() + m * 60000);
      if ((getEnu(d)[2] > 0) !== up0) return { up: up0, when: d };
    }
    return { up: up0, when: null };
  }
  function bodyEnu(name, d, lat, lon) {
    const jd = A.julian(d), lst = A.lstDeg(jd, lon);
    const b = A.solarSystem(jd, lat, lst).find((x) => x.name === name);
    return A.apply(A.eqToEnuMatrix(lst, lat), b.eq);
  }

  async function openTonight() {
    const api = window.SkyWindow.api, panel = document.getElementById('tonight'), body = document.getElementById('tonightBody');
    panel.style.display = 'block';
    const date = api.now(), lat = api.lat(), lon = api.lon(), jd = A.julian(date), lst = A.lstDeg(jd, lon);
    const Ep = A.eqToEnuMatrix(lst, lat), E = A.mul(Ep, A.precessionMatrix(jd));
    const bodies = A.solarSystem(jd, lat, lst);
    const sunAlt = Math.asin(A.apply(Ep, bodies[0].eq)[2]) * R2D;
    const moon = bodies.find((b) => b.name === 'Moon');
    const show = (enu, extraTime) => `data-enu="${enu.map((v) => v.toFixed(5)).join(',')}"${extraTime != null ? ` data-t="${extraTime}"` : ''}`;
    let h = '';
    // darkness
    const sunRS = riseSet('Sun', date, (d) => bodyEnu('Sun', d, lat, lon));
    h += `<p class="note">${sunAlt > 0 ? `Daytime — sunset ${sunRS.when ? fmtTime(sunRS.when) : '—'}` : sunAlt > -12 ? 'Twilight' : 'Dark'}${sunAlt <= 0 && sunRS.when ? ` · sunrise ${fmtTime(sunRS.when)}` : ''} · Moon ${Math.round(moon.illum * 100)}% lit (${A.moonPhaseName(moon.illum, moon.waxing)})</p>`;

    // planets
    h += '<h4>Planets & Moon</h4>';
    for (const b of bodies) {
      if (b.kind === 'sun' || b.name === 'Neptune') continue;
      const enu = A.refract(A.apply(Ep, b.eq)), aa = A.enuToAltAz(enu);
      const rs = riseSet(b.name, date, (d) => bodyEnu(b.name, d, lat, lon));
      const when = aa.alt > 0 ? `up now, ${dir8(aa.az)} ${aa.alt.toFixed(0)}° high${rs.when ? ` · sets ${fmtTime(rs.when)}` : ''}` : `below horizon${rs.when ? ` · rises ${fmtTime(rs.when)} (${dir8(A.enuToAltAz(bodyEnu(b.name, rs.when, lat, lon)).az)})` : ''}`;
      h += `<div class="row${aa.alt > 0 ? ' go' : ''}" ${aa.alt > 0 ? show(enu) : ''}><b>${b.name}</b> <span>${b.kind === 'planet' ? 'mag ' + b.mag.toFixed(1) + ' · ' : ''}${when}</span></div>`;
    }

    // meteor showers
    const shs = SHOWERS.map((sh) => ({ sh, st: showerStatus(sh, date) })).filter((x) => x.st.active || x.st.soon).sort((a, b) => b.st.zhrNow - a.st.zhrNow);
    h += '<h4>Meteor showers</h4>';
    if (!shs.length) h += '<p class="note">None of the major showers is active right now.</p>';
    for (const { sh, st } of shs) {
      const e = A.apply(E, sh.vec), aa = A.enuToAltAz(e);
      const peak = Math.abs(st.toPeak) < 0.6 ? 'peaking now' : st.toPeak > 0 ? `peaks ${fmtDay(st.p)}` : `peaked ${fmtDay(st.p)}`;
      const moonNote = moon.illum > 0.6 ? ' · bright Moon will hide fainter meteors' : '';
      h += `<div class="row${aa.alt > 0 ? ' go' : ''}" ${aa.alt > 0 ? show(e) : ''}><b>${sh.name}</b> <span>${st.active ? `active, ${peak} · up to ${sh.zhr}/hr at peak · radiant ${aa.alt > 0 ? aa.alt.toFixed(0) + '° high in the ' + dir8(aa.az) : 'below horizon now'}${moonNote}` : `starts ${fmtDay(st.s)}, peaks ${fmtDay(st.p)}`}</span></div>`;
    }

    // comets
    h += '<h4>Comets</h4>';
    if (COM.status !== 'ok') h += `<p class="note">Comet data: ${COM.status}.</p>`;
    else {
      calcComets(jd, 12);
      if (!COM.bright.length) h += '<p class="note">No comets brighter than magnitude 12 at the moment.</p>';
      for (const k of COM.bright.slice(0, 6)) {
        const e = A.apply(E, k.eq), aa = A.enuToAltAz(e);
        h += `<div class="row${aa.alt > 0 ? ' go' : ''}" ${aa.alt > 0 ? show(e) : ''}><b>${esc(k.c.name)}</b> <span>mag ${k.mag.toFixed(1)} · ${howToSee(k.mag)} · ${aa.alt > 0 ? `${dir8(aa.az)} ${aa.alt.toFixed(0)}° high` : 'below horizon now'}</span></div>`;
      }
    }

    // satellites
    h += '<h4>Space stations &amp; Hubble (next 3 days)</h4><div id="passBig"><p class="note">Calculating…</p></div>';
    h += '<h4>Other bright satellites (next 6 h)</h4><div id="passList"><p class="note">Calculating…</p></div>';
    body.innerHTML = h;
    wireRows(body);
    const passRow = (p) => {
      const mins = Math.round((p.start - date) / 60000);
      const soon = mins <= 0 ? 'happening now' : mins < 90 ? `in ${mins} min` : '';
      return `<div class="row go" data-t="${((p.start - Date.now()) / 3600000 - 0.02).toFixed(3)}" data-enu="${p.peakEnu.map((v) => v.toFixed(5)).join(',')}"><b>${esc(p.name)}</b> <span>${fmtDay(p.start) === fmtDay(date) ? '' : fmtDay(p.start) + ' '}${fmtTime(p.start)}–${fmtTime(p.end)}${soon ? ' (' + soon + ')' : ''} · ${dir8(p.startAz)} → ${dir8(p.endAz)} · max ${p.maxAlt.toFixed(0)}°</span></div>`;
    };
    const big = await window.SkyWindow.predictPasses(72, true);
    const pb = document.getElementById('passBig'); if (!pb) return;
    if (big === null) { pb.innerHTML = '<p class="note">Satellite data not loaded yet.</p>'; return; }
    pb.innerHTML = big.length ? big.slice(0, 8).map(passRow).join('') : '<p class="note">No visible passes in the next 3 days. The ISS goes through spells of a week or more when its passes all fall in daylight or Earth’s shadow.</p>';
    wireRows(pb);
    const others = (await window.SkyWindow.predictPasses(6, false)).filter((p) => !/^(ISS|HST|CSS|TIANHE)/.test(p.name) && p.maxAlt >= 30);
    const pl = document.getElementById('passList'); if (!pl) return;
    pl.innerHTML = (others.length ? others.slice(0, 10).map(passRow).join('') : '<p class="note">None above 30° in the next 6 hours.</p>') + '<p class="note">Tap a pass to jump the sky to that moment; use “Back to now” in Settings to return.</p>';
    wireRows(pl);
  }
  function wireRows(root) {
    root.querySelectorAll('.row.go').forEach((r) => r.addEventListener('click', () => {
      const sw = window.SkyWindow;
      if (r.dataset.t != null) sw.setTimeOffset(+r.dataset.t);
      if (r.dataset.enu) sw.selectDirection(r.dataset.enu.split(',').map(Number), r.querySelector('b').textContent);
      document.getElementById('tonight').style.display = 'none';
    }));
  }

  // =====================================================================
  window.SKY_LAYERS = window.SKY_LAYERS || [];
  window.SKY_LAYERS.push(
    { stage: 'sky', draw: (api) => { drawMeteors(api); drawComets(api); } },
    { stage: 'horizon', draw: (api) => { if (api.S.geo) { if (api.located) loadGeo(api.lat(), api.lon()); drawGeo(api); } } },
  );
  window.SkyExtras = { GEO, COM, SHOWERS, loadComets, openTonight, showerStatus, relayoutGeo };
})();
