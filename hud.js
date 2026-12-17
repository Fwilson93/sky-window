// HUD / viewfinder mode.
// Draws what a heads-up display inside a sighting tube would show: black everywhere (black is
// see-through on a reflective combiner) and labels only for objects inside a central focus circle.
// On the iPad it is a preview; on the real device the same page runs full-screen on the micro-display
// and takes its pointing from a plate solver over a WebSocket (see viewfinder/DESIGN.md).
//
// URL parameters (all optional):
//   hud=1          start in HUD mode           fov=12      display width in degrees
//   focus=3        focus-circle radius (deg)   flip=x|y    mirror for the combiner reflection
//   color=green|red|amber|white                preview=0   hide the simulated real sky
//   kiosk=1        no buttons, start at once   ws=ws://localhost:8899   pose feed
(function () {
  'use strict';
  const A = window.Astro, D2R = A.D2R;
  const $ = (id) => document.getElementById(id);
  const qp = new URLSearchParams(location.search);
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sw.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sw.' + k, JSON.stringify(v)); } catch (e) {} },
  };
  const num = (k, d) => (qp.has(k) && isFinite(+qp.get(k)) ? +qp.get(k) : d);
  const flag = (k, d) => (qp.has(k) ? qp.get(k) !== '0' : d);
  const H = {
    on: flag('hud', store.get('hud', false)),
    fov: num('fov', store.get('hudFov', 12)),
    focus: num('focus', store.get('hudFocus', 3)),
    flip: qp.get('flip') || store.get('hudFlip', 'none'),
    color: qp.get('color') || store.get('hudColor', 'green'),
    preview: flag('preview', store.get('hudPreview', true)),
    max: num('max', 6),
    kiosk: qp.get('kiosk') === '1',
    ws: qp.get('ws'),
    fade: new Map(), wsState: 'off', lastPose: 0,
  };
  const COLORS = { green: [110, 255, 140], red: [255, 70, 50], amber: [255, 180, 70], white: [235, 240, 255] };
  const rgba = (a) => { const c = COLORS[H.color] || COLORS.green; return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };

  // the display shows exactly H.fov degrees across its width
  function deffOverride(V) { return (V.w / V.ppm / 2) / Math.tan((H.fov / 2) * D2R); }

  function apply() {
    window.SkyWindow.deffOverride = H.on ? deffOverride : null;
    document.body.classList.toggle('hud', H.on);
    document.body.classList.toggle('kiosk', H.kiosk);
    const c = $('sky');
    c.style.transform = H.on && H.flip === 'x' ? 'scaleX(-1)' : H.on && H.flip === 'y' ? 'scaleY(-1)' : H.on && H.flip === 'xy' ? 'scale(-1,-1)' : '';
    $('bHud').classList.toggle('on', H.on);
    $('hOn').checked = H.on; $('hFov').value = H.fov; $('hFovV').textContent = H.fov + '°';
    $('hFocus').value = H.focus; $('hFocusV').textContent = H.focus + '°';
    $('hPreview').checked = H.preview; $('hColor').value = H.color; $('hFlip').value = H.flip;
  }
  function persist() {
    store.set('hud', H.on); store.set('hudFov', H.fov); store.set('hudFocus', H.focus);
    store.set('hudFlip', H.flip); store.set('hudColor', H.color); store.set('hudPreview', H.preview);
  }
  function setOn(on) {
    H.on = on; persist(); apply();
    const sw = window.SkyWindow;
    if (on) sw.stopFace && sw.stopFace(); else if (sw.S.face && sw.startFace && $('start').style.display === 'none') sw.startFace();
  }

  // ---------- which objects get a label ----------
  function keyOf(h) {
    if (h.custom) return 'c:' + h.custom.name;
    if (h.kind === 'star') return 's:' + h.i;
    if (h.kind === 'body') return 'b:' + h.b.name;
    if (h.kind === 'sat') return 'sat:' + h.sat.s.name;
    return null;
  }
  function priority(h) {
    if (h.kind === 'body') return h.b.kind === 'sun' ? 0 : 100 - (h.b.mag || 0);
    if (h.kind === 'sat') return h.sat.sunlit ? 90 : (h.sat.s.big ? 40 : -1);
    if (h.custom) return /^Comet|Meteor/.test(h.custom.kind) ? 85 : 30; // towns/landmarks rank low
    if (h.kind === 'star') {
      const named = window.STAR_NAMES[h.i];
      if (!named && h.mag > 3.5) return -1;
      if (h.mag > 5) return -1;
      return 60 - h.mag * 6 + (named && named[1] === 1 ? 10 : 0);
    }
    return -1;
  }

  // ---------- drawing ----------
  function draw(api) {
    if (!H.on) return;
    const { ctx, V, D } = api, w = api.w, h = api.h, cx = w / 2, cy = h / 2;
    const pxPerDeg = D * V.ppm * D2R;
    const focusR = H.focus * pxPerDeg;

    // 1. black = transparent on the combiner
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);

    // 2. preview only: a neutral sketch of the real sky you'd see through the glass
    if (H.preview) {
      const tubeR = Math.min(w, h) / 2 - 6;
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, tubeR, 0, 6.283); ctx.clip();
      ctx.fillStyle = '#05070d'; ctx.fillRect(0, 0, w, h);
      for (const t of V.hits) {
        let r = 0;
        if (t.kind === 'star') r = Math.max(0.6, (6.5 - t.mag) * 0.55);
        else if (t.kind === 'body') r = t.b.kind === 'moon' ? Math.max(6, 0.26 * pxPerDeg) : t.b.kind === 'sun' ? 10 : 2.5;
        else if (t.kind === 'sat' && t.sat.sunlit) r = 1.5;
        if (!r) continue;
        ctx.fillStyle = t.kind === 'body' && t.b.kind === 'moon' ? 'rgba(230,228,215,0.9)' : 'rgba(225,228,240,0.85)';
        ctx.beginPath(); ctx.arc(t.x, t.y, Math.min(r, 40), 0, 6.283); ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(120,120,130,0.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, tubeR, 0, 6.283); ctx.stroke();
    }

    // 3. focus circle and centre mark
    ctx.strokeStyle = rgba(0.35); ctx.lineWidth = 1; ctx.setLineDash([4, 6]);
    ctx.beginPath(); ctx.arc(cx, cy, focusR, 0, 6.283); ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = rgba(0.6); ctx.beginPath();
    ctx.moveTo(cx - 7, cy); ctx.lineTo(cx - 2, cy); ctx.moveTo(cx + 2, cy); ctx.lineTo(cx + 7, cy);
    ctx.moveTo(cx, cy - 7); ctx.lineTo(cx, cy - 2); ctx.moveTo(cx, cy + 2); ctx.lineTo(cx, cy + 7); ctx.stroke();

    // 4. choose the labelled set: best-ranked objects inside the focus circle
    const byKey = new Map(), cands = [];
    for (const t of V.hits) {
      const k = keyOf(t); if (!k) continue;
      const d = Math.hypot(t.x - cx, t.y - cy);
      const pr = priority(t);
      const prev = byKey.get(k);
      if (!prev || pr > prev.pr) byKey.set(k, { t, d, pr });
      if (d <= focusR && pr >= 0) cands.push({ k, t, d, pr });
    }
    cands.sort((a, b) => b.pr - a.pr || a.d - b.d);
    const chosen = new Set(); for (const c of cands) { if (chosen.size >= H.max) break; chosen.add(c.k); }

    // 5. fade labels in and out so they don't flicker at the circle edge
    for (const k of chosen) if (!H.fade.has(k)) H.fade.set(k, 0);
    const shown = [];
    for (const [k, a] of H.fade) {
      const target = chosen.has(k) ? 1 : 0, na = a + (target - a) * 0.18;
      const e = byKey.get(k);
      if ((na < 0.03 && !target) || !e) { H.fade.delete(k); continue; }
      H.fade.set(k, na);
      shown.push({ k, a: na, ...e });
    }

    // 6. draw ring + leader + two-line label, placed outward from the centre, avoiding overlaps
    const boxes = [];
    shown.sort((a, b) => b.pr - a.pr);
    for (const s of shown) {
      const d = api.describe(s.t), x = s.t.x, y = s.t.y;
      const name = d.name, sub = (d.kind || '').replace(/^Star in /, '') + (d.mag !== undefined ? ` · ${d.mag.toFixed(1)}` : '');
      ctx.strokeStyle = rgba(0.9 * s.a); ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(x, y, 9, 0, 6.283); ctx.stroke();
      let ang = Math.atan2(y - cy, x - cx); if (Math.hypot(x - cx, y - cy) < 8) ang = -0.6;
      const right = Math.cos(ang) >= 0;
      ctx.font = '600 15px -apple-system, system-ui, sans-serif';
      const tw = Math.max(ctx.measureText(name).width, (ctx.font = '12px -apple-system, system-ui, sans-serif', ctx.measureText(sub).width)) + 8;
      let lx = x + Math.cos(ang) * 26, ly = y + Math.sin(ang) * 26;
      for (let tries = 0; tries < 6; tries++) {
        const bx = right ? lx : lx - tw, box = { x: bx, y: ly - 15, w: tw, h: 32 };
        if (!boxes.some((o) => box.x < o.x + o.w && o.x < box.x + box.w && box.y < o.y + o.h && o.y < box.y + box.h)) { boxes.push(box); break; }
        ly += (Math.sin(ang) >= 0 ? 1 : -1) * 18;
      }
      ctx.beginPath(); ctx.moveTo(x + Math.cos(ang) * 10, y + Math.sin(ang) * 10); ctx.lineTo(lx, ly); ctx.stroke();
      ctx.textAlign = right ? 'left' : 'right';
      const tx = right ? lx + 4 : lx - 4;
      ctx.fillStyle = rgba(s.a); ctx.font = '600 15px -apple-system, system-ui, sans-serif'; ctx.fillText(name, tx, ly);
      ctx.fillStyle = rgba(0.7 * s.a); ctx.font = '12px -apple-system, system-ui, sans-serif'; ctx.fillText(sub, tx, ly + 15);
    }

    // 7. small status line at the bottom edge
    const ext = window.SkyWindow.extPose;
    let st = '';
    if (H.ws) st = ext && performance.now() - ext.t < 3000 ? '' : H.wsState === 'open' ? 'waiting for a plate solve…' : 'no pose feed (' + H.wsState + ')';
    if (st) { ctx.textAlign = 'center'; ctx.fillStyle = rgba(0.6); ctx.font = '12px -apple-system, system-ui, sans-serif'; ctx.fillText(st, cx, h - 14); }
  }

  // ---------- pose feed from the solver ----------
  function connect() {
    if (!H.ws) return;
    let ws;
    try { ws = new WebSocket(H.ws); } catch (e) { H.wsState = 'bad URL'; return; }
    H.wsState = 'connecting';
    ws.onopen = () => { H.wsState = 'open'; };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      const sw = window.SkyWindow;
      if (m.lat != null && m.lon != null) { sw.S.lat = m.lat; sw.S.lon = m.lon; }
      if (m.time) { const t = Date.parse(m.time); if (isFinite(t)) sw.S.timeOff = (t - Date.now()) / 3600e3; }
      if (m.q && m.q.length === 4) sw.extPose = { q: m.q, t: performance.now() };
      else if (m.ra != null && m.dec != null) sw.extPose = { ra: +m.ra, dec: +m.dec, roll: +(m.roll || 0), t: performance.now() };
    };
    ws.onclose = () => { H.wsState = 'closed, retrying'; setTimeout(connect, 2000); };
    ws.onerror = () => { H.wsState = 'error'; };
  }

  // ---------- wiring ----------
  window.SKY_LAYERS = window.SKY_LAYERS || [];
  window.SKY_LAYERS.push({ stage: 'post', draw });
  function init() {
    $('bHud').onclick = () => setOn(!H.on);
    $('hOn').onchange = (e) => setOn(e.target.checked);
    $('hFov').oninput = (e) => { H.fov = +e.target.value; persist(); apply(); };
    $('hFocus').oninput = (e) => { H.focus = +e.target.value; persist(); apply(); };
    $('hPreview').onchange = (e) => { H.preview = e.target.checked; persist(); };
    $('hColor').onchange = (e) => { H.color = e.target.value; persist(); };
    $('hFlip').onchange = (e) => { H.flip = e.target.value; persist(); apply(); };
    apply();
    connect();
    if (H.kiosk) setTimeout(() => $('go').click(), 300);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  window.HUD = H;
})();
