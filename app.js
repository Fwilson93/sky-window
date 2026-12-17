// Sky Window — point an iPad at the sky and see what's there.
// The screen is treated as a real window: a direction in the sky is drawn where the line
// from your eye through the glass meets it. Eye distance comes from the front camera.
(function () {
  'use strict';
  const A = window.Astro, D2R = A.D2R, R2D = A.R2D;
  window.SkyWindow = window.SkyWindow || {};
  const $ = (id) => document.getElementById(id);
  const canvas = $('sky'), ctx = canvas.getContext('2d');

  // ---------- persistent settings ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sw.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sw.' + k, JSON.stringify(v)); } catch (e) {} },
  };
  const S = {
    con: store.get('con', true), conNames: store.get('conNames', true), starNames: store.get('starNames', true),
    sats: store.get('sats', true), grid: store.get('grid', false), magLimit: store.get('magLimit', 5.5),
    eyeCm: store.get('eyeCm', 40), zoomLog: store.get('zoomLog', 0), ppcm: store.get('ppcm', 52.0),
    yaw: store.get('yaw', 0), red: store.get('red', false), face: store.get('face', true),
    faceK: store.get('faceK', null), geo: store.get('geo', true), comets: store.get('comets', true), meteors: store.get('meteors', true), lat: store.get('lat', null), lon: store.get('lon', null), timeOff: 0,
  };
  const save = (k) => store.set(k, S[k]);

  // ---------- star catalogue (J2000 unit vectors) ----------
  const NST = window.STARS.length / 5;
  const SV = new Float32Array(NST * 3), SMAG = new Float32Array(NST), SCI = new Float32Array(NST), SLY = new Int32Array(NST);
  for (let i = 0; i < NST; i++) {
    const ra = window.STARS[i * 5] * D2R, de = window.STARS[i * 5 + 1] * D2R, cd = Math.cos(de);
    SV[i * 3] = cd * Math.cos(ra); SV[i * 3 + 1] = cd * Math.sin(ra); SV[i * 3 + 2] = Math.sin(de);
    SMAG[i] = window.STARS[i * 5 + 2]; SCI[i] = window.STARS[i * 5 + 3]; SLY[i] = window.STARS[i * 5 + 4];
  }
  const starCon = (i) => window.STAR_CON.substr(i * 3, 3).trim();
  const GREEK = { Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ', Eta: 'η', The: 'θ', Iot: 'ι', Kap: 'κ', Lam: 'λ', Mu: 'μ', Nu: 'ν', Xi: 'ξ', Omi: 'ο', Pi: 'π', Rho: 'ρ', Sig: 'σ', Tau: 'τ', Ups: 'υ', Phi: 'φ', Chi: 'χ', Psi: 'ψ', Ome: 'ω' };
  function prettyBayer(s) {
    const m = /^(\d+)?\s*([A-Z][a-z]{1,2})?(\d)?\s+([A-Za-z]{3})$/.exec(s);
    if (!m) return s;
    const sup = m[3] ? '¹²³⁴⁵⁶⁷⁸⁹'[+m[3] - 1] || '' : '';
    return (m[2] && GREEK[m[2]] ? GREEK[m[2]] + sup : m[1] || '') + ' ' + m[4];
  }
  const starName = (i) => { const n = window.STAR_NAMES[i]; return n ? (n[1] === 1 ? n[0] : prettyBayer(n[0])) : null; };
  const starProper = (i) => { const n = window.STAR_NAMES[i]; return n && n[1] === 1; };
  function ciColor(ci) {
    // B-V colour index to an RGB-ish star tint
    const t = Math.max(-0.4, Math.min(2.0, ci));
    let r, g, b;
    if (t < 0) { r = 0.66 + t * 0.5; g = 0.76 + t * 0.3; b = 1; }
    else if (t < 0.4) { r = 0.66 + t * 0.85; g = 0.76 + t * 0.5; b = 1 - t * 0.3; }
    else if (t < 1.0) { r = 1; g = 0.96 - (t - 0.4) * 0.35; b = 0.88 - (t - 0.4) * 0.75; }
    else { r = 1; g = 0.75 - (t - 1) * 0.2; b = 0.43 - (t - 1) * 0.2; }
    return `${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)}`;
  }
  const SCOL = Array.from(SCI, ciColor);
  // constellation line vertices as J2000 vectors, plus a label anchor
  const CONS = Object.entries(window.CON_LINES).map(([id, segs]) => {
    const vs = segs.map((seg) => seg.map(([ra, de]) => A.radecToVec(ra, de)));
    let c = [0, 0, 0], n = 0;
    vs.forEach((s) => s.forEach((v) => { c[0] += v[0]; c[1] += v[1]; c[2] += v[2]; n++; }));
    return { id, name: A.CON_NAMES[id] || id, segs: vs, anchor: A.norm(c) };
  });

  // ---------- view state ----------
  const V = {
    w: 0, h: 0, dpr: 1, ppm: S.ppcm * 100,
    sensor: false, manualAz: 180, manualAlt: 30,
    q: null, qTarget: null, screenAngle: 0,
    compassOffset: null, compassAcc: null, absolute: false,
    eyeM: S.eyeCm / 100, faceEyeM: null, pinch: 1,
    W: null, E: null, Ep: null, hits: [], pointing: null, selected: null,
  };
  const deff = () => (window.SkyWindow.deffOverride ? window.SkyWindow.deffOverride(V) : (V.faceEyeM && S.face ? V.faceEyeM : V.eyeM) * Math.pow(2, S.zoomLog) * V.pinch);

  function resize() {
    V.dpr = Math.min(window.devicePixelRatio || 1, 2);
    V.w = window.innerWidth; V.h = window.innerHeight;
    canvas.width = Math.round(V.w * V.dpr); canvas.height = Math.round(V.h * V.dpr);
    V.screenAngle = typeof window.orientation === 'number' ? window.orientation : ((screen.orientation && screen.orientation.angle) || 0);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  resize();

  // ---------- quaternions ----------
  function matToQuat(m) { // m: row-major 3x3, columns = device axes in world
    const tr = m[0] + m[4] + m[8];
    let w, x, y, z;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; w = 0.25 * s; x = (m[7] - m[5]) / s; y = (m[2] - m[6]) / s; z = (m[3] - m[1]) / s; }
    else if (m[0] > m[4] && m[0] > m[8]) { const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2; w = (m[7] - m[5]) / s; x = 0.25 * s; y = (m[1] + m[3]) / s; z = (m[2] + m[6]) / s; }
    else if (m[4] > m[8]) { const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2; w = (m[2] - m[6]) / s; x = (m[1] + m[3]) / s; y = 0.25 * s; z = (m[5] + m[7]) / s; }
    else { const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2; w = (m[3] - m[1]) / s; x = (m[2] + m[6]) / s; y = (m[5] + m[7]) / s; z = 0.25 * s; }
    return [w, x, y, z];
  }
  function quatToMat([w, x, y, z]) {
    return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
      2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
      2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  }
  function slerp(a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    if (d < 0) { b = b.map((v) => -v); d = -d; }
    let r;
    if (d > 0.9995) r = a.map((v, i) => v + t * (b[i] - v));
    else { const th = Math.acos(d), s = Math.sin(th); const k1 = Math.sin((1 - t) * th) / s, k2 = Math.sin(t * th) / s; r = a.map((v, i) => k1 * v + k2 * b[i]); }
    const n = Math.hypot(...r); return r.map((v) => v / n);
  }

  // ---------- device orientation ----------
  // W3C: R = Rz(alpha) Rx(beta) Ry(gamma); device x right, y top, z out of the screen; world = East, North, Up.
  function eulerToMat(a, b, g) {
    const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
    return [cA * cG - sA * sB * sG, -sA * cB, cA * sG + sA * sB * cG,
      sA * cG + cA * sB * sG, cA * cB, sA * sG - cA * sB * cG,
      -cB * sG, sB, cB * cG];
  }
  const offSamples = { x: 0, y: 0, n: 0 };
  function onOrientation(e) {
    if (e.alpha === null || e.beta === null) return;
    let alpha = e.alpha;
    if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
      // iOS: alpha has an arbitrary zero. Estimate the fixed offset that turns it into a compass alpha.
      V.compassAcc = e.webkitCompassAccuracy;
      const flat = Math.abs(e.beta) < 50 && Math.abs(e.gamma) < 50;
      const off = (360 - e.webkitCompassHeading - e.alpha) * D2R;
      const wgt = flat ? 1 : 0.15;
      offSamples.x = offSamples.x * 0.97 + Math.cos(off) * wgt; offSamples.y = offSamples.y * 0.97 + Math.sin(off) * wgt; offSamples.n++;
      V.compassOffset = Math.atan2(offSamples.y, offSamples.x) * R2D;
      alpha = e.alpha + V.compassOffset;
    } else if (e.absolute || e.type === 'deviceorientationabsolute') {
      V.absolute = true;
    } else if (V.absolute) return; // prefer the absolute stream when both fire
    let m = eulerToMat(alpha * D2R, e.beta * D2R, e.gamma * D2R);
    // heading correction: rotate the world about Up so azimuths shift by S.yaw
    const c = Math.cos(-S.yaw * D2R), s = Math.sin(-S.yaw * D2R);
    m = A.mul([c, -s, 0, s, c, 0, 0, 0, 1], m);
    V.qTarget = matToQuat(m);
    if (!V.q) V.q = V.qTarget;
    if (!V.sensor) { V.sensor = true; }
  }

  // Manual (drag) view for desktops / no sensors: returns device->world matrix already in screen frame
  function manualMat() {
    const az = V.manualAz * D2R, alt = V.manualAlt * D2R;
    const f = [Math.cos(alt) * Math.sin(az), Math.cos(alt) * Math.cos(az), Math.sin(alt)];
    let r = [f[1], -f[0], 0]; const rn = Math.hypot(r[0], r[1]) || 1; r = [r[0] / rn, r[1] / rn, 0];
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    return [r[0], u[0], -f[0], r[1], u[1], -f[1], r[2], u[2], -f[2]];
  }

  // ---------- location & time ----------
  let gpsOK = false;
  function startGps() {
    if (!navigator.geolocation) return;
    navigator.geolocation.watchPosition((p) => {
      S.lat = +p.coords.latitude.toFixed(5); S.lon = +p.coords.longitude.toFixed(5); gpsOK = true;
      if (p.coords.altitude != null) window.SkyWindow.altM = p.coords.altitude;
      save('lat'); save('lon'); syncSettingsUI();
    }, () => {}, { enableHighAccuracy: true, maximumAge: 60000, timeout: 30000 });
  }
  const lat = () => (S.lat === null ? 51.4779 : S.lat), lon = () => (S.lon === null ? 0 : S.lon);
  const now = () => new Date(Date.now() + S.timeOff * 3600000);

  // ---------- satellites ----------
  const SAT = { list: [], err: null, last: 0, pos: [] };
  async function loadSats() {
    if (!window.satellite) { SAT.err = 'library failed to load'; return; }
    let txt = null; const cached = store.get('tle', null);
    if (cached && Date.now() - cached.t < 12 * 3600e3) txt = cached.txt;
    if (!txt) {
      try {
        const r = await fetch('https://celestrak.org/NORAD/elements/gp.php?GROUP=visual&FORMAT=tle');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        txt = await r.text(); store.set('tle', { t: Date.now(), txt });
      } catch (e) { if (cached) txt = cached.txt; else { SAT.err = 'offline'; return; } }
    }
    const L = txt.split(/\r?\n/).map((s) => s.trimEnd()).filter(Boolean);
    for (let i = 0; i + 2 < L.length + 1; i += 3) {
      if (!L[i + 2] || L[i + 1][0] !== '1' || L[i + 2][0] !== '2') continue;
      try {
        const rec = satellite.twoline2satrec(L[i + 1], L[i + 2]);
        let name = L[i].trim().replace(/\s+/g, ' ');
        if (/^ISS \(ZARYA\)/.test(name)) name = 'ISS';
        SAT.list.push({ name, rec, big: /^(ISS|HST|CSS|TIANHE)/.test(name) });
      } catch (e) {}
    }
  }
  function updateSats(date, sunEq) {
    if (!SAT.list.length) return;
    const gd = { latitude: lat() * D2R, longitude: lon() * D2R, height: 0.05 };
    const gmst = satellite.gstime(date);
    SAT.pos = [];
    for (const s of SAT.list) {
      const pv = satellite.propagate(s.rec, date);
      if (!pv || !pv.position || isNaN(pv.position.x)) continue;
      const ecf = satellite.eciToEcf(pv.position, gmst);
      const look = satellite.ecfToLookAngles(gd, ecf);
      if (look.elevation < -0.02) continue;
      const p = pv.position, dot = p.x * sunEq[0] + p.y * sunEq[1] + p.z * sunEq[2];
      const perp = Math.hypot(p.x - dot * sunEq[0], p.y - dot * sunEq[1], p.z - dot * sunEq[2]);
      const sunlit = !(dot < 0 && perp < 6371);
      const ce = Math.cos(look.elevation);
      const trail = [];
      for (const dtS of [-90, -60, -30, 0, 30, 60, 90]) {
        const d2 = new Date(date.getTime() + dtS * 1000), pv2 = satellite.propagate(s.rec, d2);
        if (!pv2 || !pv2.position) continue;
        const l2 = satellite.ecfToLookAngles(gd, satellite.eciToEcf(pv2.position, satellite.gstime(d2))), c2 = Math.cos(l2.elevation);
        trail.push([c2 * Math.sin(l2.azimuth), c2 * Math.cos(l2.azimuth), Math.sin(l2.elevation)]);
      }
      SAT.pos.push({ s, enu: [ce * Math.sin(look.azimuth), ce * Math.cos(look.azimuth), Math.sin(look.elevation)], range: look.rangeSat, sunlit, alt: Math.hypot(p.x, p.y, p.z) - 6371, trail });
    }
  }

  // Visible-pass prediction: 30 s steps, a pass counts if part of it is above 10° while the
  // satellite is sunlit and the observer's sky is dark (Sun below -6°).
  let passCache = null;
  async function predictPasses(hours, onlyBig) {
    if (!SAT.list.length) return null;
    if (passCache && Date.now() - passCache.t < 10 * 60e3 && passCache.timeOff === S.timeOff && passCache.lat === lat() && passCache.hours === hours && passCache.onlyBig === !!onlyBig) return passCache.passes;
    const step = 30, n = Math.round(hours * 3600 / step), t0 = now().getTime() - 5 * 60e3;
    const gd = { latitude: lat() * D2R, longitude: lon() * D2R, height: 0.05 };
    const times = [], gmst = [], sunEq = [], sunUp = [];
    for (let k = 0; k <= n; k++) {
      const d = new Date(t0 + k * step * 1000), jd = A.julian(d), sp = A.sunPosition(jd);
      times.push(d); gmst.push(satellite.gstime(d)); sunEq.push(sp.eq);
      const enu = A.apply(A.eqToEnuMatrix(A.lstDeg(jd, lon()), lat()), sp.eq); sunUp.push(enu[2] > Math.sin(-6 * D2R));
    }
    const passes = [];
    for (let si = 0; si < SAT.list.length; si++) {
      const s = SAT.list[si];
      if (onlyBig && !s.big) continue;
      let cur = null;
      for (let k = 0; k <= n; k++) {
        const pv = satellite.propagate(s.rec, times[k]);
        if (!pv || !pv.position || isNaN(pv.position.x)) { cur = null; continue; }
        const look = satellite.ecfToLookAngles(gd, satellite.eciToEcf(pv.position, gmst[k]));
        const el = look.elevation * R2D;
        if (el >= 10) {
          const p = pv.position, se = sunEq[k], dot = p.x * se[0] + p.y * se[1] + p.z * se[2];
          const lit = !(dot < 0 && Math.hypot(p.x - dot * se[0], p.y - dot * se[1], p.z - dot * se[2]) < 6371);
          const vis = lit && !sunUp[k];
          if (vis) {
            const az = look.azimuth * R2D;
            if (!cur) cur = { name: s.name, start: times[k], startAz: az, maxAlt: -1 };
            cur.end = times[k]; cur.endAz = az;
            if (el > cur.maxAlt) { cur.maxAlt = el; const c = Math.cos(look.elevation); cur.peakEnu = [c * Math.sin(look.azimuth), c * Math.cos(look.azimuth), Math.sin(look.elevation)]; }
            continue;
          }
        }
        if (cur) { if (cur.maxAlt >= 15 && cur.end - cur.start >= 60e3) passes.push(cur); cur = null; }
      }
      if (cur && cur.maxAlt >= 15) passes.push(cur);
      if (si % 8 === 7) await new Promise((r) => setTimeout(r, 0));
    }
    // ISS / Tiangong / Hubble first when simultaneous, otherwise chronological
    passes.sort((a, b) => a.start - b.start);
    passCache = { t: Date.now(), timeOff: S.timeOff, lat: lat(), hours, onlyBig: !!onlyBig, passes };
    return passes;
  }

  // ---------- face distance (front camera + MediaPipe face landmarks) ----------
  const FACE = { status: 'off', ipd: null, lastSeen: 0, lm: null, video: $('cam'), stream: null, hfov: 78 };
  async function startFace() {
    if (FACE.status === 'starting' || FACE.status === 'on') return;
    FACE.status = 'starting';
    try {
      FACE.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      FACE.video.srcObject = FACE.stream; await FACE.video.play();
      const base = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
      const vision = await import(base + '/vision_bundle.mjs');
      const fs = await vision.FilesetResolver.forVisionTasks(base + '/wasm');
      FACE.lm = await vision.FaceLandmarker.createFromOptions(fs, {
        baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task', delegate: 'GPU' },
        runningMode: 'VIDEO', numFaces: 1,
      });
      FACE.status = 'on'; faceLoop();
    } catch (e) {
      console.warn('face tracking', e); FACE.status = 'unavailable: ' + (e && e.name ? e.name : e); stopFace(true);
    }
  }
  function stopFace(keepStatus) {
    if (FACE.stream) FACE.stream.getTracks().forEach((t) => t.stop());
    FACE.stream = null; if (!keepStatus) FACE.status = 'off'; V.faceEyeM = null;
    if (FACE.lm) { try { FACE.lm.close(); } catch (e) {} FACE.lm = null; }
  }
  function faceLoop() {
    if (FACE.status !== 'on' || !FACE.lm) return;
    const v = FACE.video;
    if (v.readyState >= 2) {
      const res = FACE.lm.detectForVideo(v, performance.now());
      const lm = res && res.faceLandmarks && res.faceLandmarks[0];
      if (lm && lm[473]) {
        const vw = v.videoWidth, vh = v.videoHeight;
        const ipd = Math.hypot((lm[468].x - lm[473].x) * vw, (lm[468].y - lm[473].y) * vh);
        FACE.ipd = FACE.ipd ? FACE.ipd * 0.7 + ipd * 0.3 : ipd; FACE.lastSeen = performance.now();
        const K = S.faceK || ((vw / 2) / Math.tan((FACE.hfov / 2) * D2R)) * 0.063; // px*m
        const d = Math.max(0.08, Math.min(1.5, K / FACE.ipd));
        V.faceEyeM = V.faceEyeM ? V.faceEyeM * 0.6 + d * 0.4 : d;
      }
    }
    setTimeout(faceLoop, 90);
  }

  // ---------- frame matrices ----------
  function updateFrame(date) {
    const jd = A.julian(date), lst = A.lstDeg(jd, lon());
    V.Ep = A.eqToEnuMatrix(lst, lat());                // equatorial-of-date -> ENU
    V.E = A.mul(V.Ep, A.precessionMatrix(jd));          // J2000 -> ENU
    let R;
    const ext = window.SkyWindow.extPose;
    if (ext && performance.now() - ext.t < 3000) {
      // pointing from an external source (e.g. a plate solver): already in the display's frame
      R = ext.q ? quatToMat(ext.q) : poseFromRaDec(ext); V.W = transpose(R);
    } else if (V.sensor && V.qTarget) {
      V.q = slerp(V.q, V.qTarget, 0.35);
      R = quatToMat(V.q);
      // device -> screen: rotate about z by the UI rotation
      const th = V.screenAngle * D2R, c = Math.cos(th), s = Math.sin(th);
      const Sm = [c, -s, 0, s, c, 0, 0, 0, 1];
      V.W = A.mul(Sm, transpose(R));                    // world -> screen
    } else {
      R = manualMat(); V.W = transpose(R);
    }
    return { jd, lst };
  }
  // Display pose from the J2000 RA/Dec of the view centre and roll (position angle of display-up, N through E)
  function poseFromRaDec(p) {
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const f = A.radecToVec(p.ra, p.dec);
    let n = [-f[2] * f[0], -f[2] * f[1], 1 - f[2] * f[2]];
    const nl = Math.hypot(n[0], n[1], n[2]); n = nl < 1e-9 ? [1, 0, 0] : n.map((v) => v / nl);
    const e = cross(n, f), th = (p.roll || 0) * D2R;
    const u = [0, 1, 2].map((k) => n[k] * Math.cos(th) + e[k] * Math.sin(th));
    const fE = A.apply(V.E, f), uE = A.apply(V.E, u), r = cross(fE, uE);
    return [r[0], uE[0], -fE[0], r[1], uE[1], -fE[1], r[2], uE[2], -fE[2]];
  }
  function transpose(m) { return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]; }

  // project an ENU unit vector to CSS px; returns null if behind the viewer
  const P = { x: 0, y: 0 };
  function project(e0, e1, e2, D) {
    const W = V.W;
    const sx = W[0] * e0 + W[1] * e1 + W[2] * e2, sy = W[3] * e0 + W[4] * e1 + W[5] * e2, sz = W[6] * e0 + W[7] * e1 + W[8] * e2;
    if (sz > -1e-4) return false;
    const t = -D / sz;
    P.x = V.w / 2 + sx * t * V.ppm; P.y = V.h / 2 - sy * t * V.ppm;
    return true;
  }
  function screenToEnu(px, py, D) {
    const X = (px - V.w / 2) / V.ppm, Y = -(py - V.h / 2) / V.ppm;
    const W = V.W, s = A.norm([X, Y, -D]);
    return [W[0] * s[0] + W[3] * s[1] + W[6] * s[2], W[1] * s[0] + W[4] * s[1] + W[7] * s[2], W[2] * s[0] + W[5] * s[1] + W[8] * s[2]];
  }
  const onScreen = (m) => P.x > -m && P.x < V.w + m && P.y > -m && P.y < V.h + m;

  // ---------- drawing ----------
  function skyColor(sunAlt) {
    if (sunAlt > 2) return ['#1d4f8c', '#5d8fc8'];
    if (sunAlt > -6) return ['#14294f', '#3c4f7a'];
    if (sunAlt > -12) return ['#0a1430', '#1a2445'];
    if (sunAlt > -18) return ['#060b1c', '#0d1428'];
    return ['#03050c', '#070a14'];
  }

  function draw() {
    const date = now();
    const { jd, lst } = updateFrame(date);
    const D = deff();
    const bodies = A.solarSystem(jd, lat(), lst);
    const Ep = V.Ep;
    for (const b of bodies) { b.enu = A.refract(A.apply(Ep, b.eq)); }
    const sun = bodies.find((b) => b.name === 'Sun'), moon = bodies.find((b) => b.name === 'Moon');
    const sunAlt = Math.asin(sun.enu[2]) * R2D;
    if (S.sats && performance.now() - SAT.last > 250) { SAT.last = performance.now(); try { updateSats(date, sun.eq); } catch (e) { SAT.err = String(e); } }

    ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
    const [c1, c2] = skyColor(sunAlt);
    const grd = ctx.createLinearGradient(0, 0, 0, V.h); grd.addColorStop(0, c1); grd.addColorStop(1, c2);
    ctx.fillStyle = grd; ctx.fillRect(0, 0, V.w, V.h);
    V.hits = [];
    const zoom = Math.pow(2, S.zoomLog) * V.pinch;
    const fovH = 2 * Math.atan(V.w / V.ppm / 2 / D) * R2D;

    // grid
    if (S.grid) drawGrid(D);

    // constellation lines
    const E = V.E;
    if (S.con) {
      ctx.strokeStyle = 'rgba(120,160,230,0.38)'; ctx.lineWidth = 1; ctx.beginPath();
      for (const c of CONS) for (const seg of c.segs) {
        let prev = false, px = 0, py = 0;
        for (const v of seg) {
          const e = A.refract(A.apply(E, v));
          const ok = project(e[0], e[1], e[2], D);
          if (ok && prev && (onScreen(400) || (px > -400 && px < V.w + 400 && py > -400 && py < V.h + 400))) { ctx.moveTo(px, py); ctx.lineTo(P.x, P.y); }
          prev = ok; px = P.x; py = P.y;
        }
      }
      ctx.stroke();
    }
    if (S.conNames) {
      ctx.font = '600 11px -apple-system, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(140,175,235,0.6)';
      for (const c of CONS) {
        const e = A.apply(E, c.anchor);
        if (project(e[0], e[1], e[2], D) && onScreen(-20)) ctx.fillText(c.name.toUpperCase(), P.x, P.y);
      }
    }

    const api = { ctx, P, D, E, Ep, S, V, jd, date, w: V.w, h: V.h, zoom, sunAlt, now, lat, lon, located: S.lat !== null,
      project, onScreen, describe, label: (t, x, y, col, font, align) => label(t, x, y, col, font, align), addHit: (h) => V.hits.push(h) };
    window.SkyWindow.api = api;
    runLayers('sky', api);

    // stars
    const lim = S.magLimit + Math.min(1.5, Math.log2(zoom) * 0.8);
    const labelLim = 1.6 + Math.max(0, Math.log2(zoom)) * 1.3;
    const sizeK = 1 + Math.max(0, Math.log2(zoom)) * 0.25;
    const day = sunAlt > -4;
    ctx.textAlign = 'left'; ctx.font = '12px -apple-system, system-ui, sans-serif';
    const labels = [];
    for (let i = 0; i < NST; i++) {
      const m = SMAG[i];
      if (m > lim) break; // sorted by brightness
      if (day && m > 1.5) break;
      const x = SV[i * 3], y = SV[i * 3 + 1], z = SV[i * 3 + 2];
      let e0 = E[0] * x + E[1] * y + E[2] * z, e1 = E[3] * x + E[4] * y + E[5] * z, e2 = E[6] * x + E[7] * y + E[8] * z;
      if (e2 < 0.5 && e2 > -0.035) { const r = A.refract([e0, e1, e2]); e0 = r[0]; e1 = r[1]; e2 = r[2]; }
      if (!project(e0, e1, e2, D) || !onScreen(4)) continue;
      const r = Math.max(0.55, (lim + 1.2 - m) * 0.55) * sizeK;
      const a = Math.max(0.25, Math.min(1, (lim + 0.6 - m) / 2.2));
      ctx.fillStyle = `rgba(${SCOL[i]},${a})`;
      ctx.beginPath(); ctx.arc(P.x, P.y, Math.min(r, 6), 0, 6.283); ctx.fill();
      if (m < 1.0) { ctx.fillStyle = `rgba(${SCOL[i]},0.12)`; ctx.beginPath(); ctx.arc(P.x, P.y, r * 2.4, 0, 6.283); ctx.fill(); }
      const hitR = Math.max(8, r * 2);
      V.hits.push({ x: P.x, y: P.y, r: hitR, kind: 'star', i, mag: m, enu: [e0, e1, e2] });
      if (S.starNames && m < labelLim && starProper(i)) labels.push([starName(i), P.x + r + 4, P.y + 4]);
    }
    ctx.fillStyle = 'rgba(220,226,240,0.85)';
    for (const [t, x, y] of labels) ctx.fillText(t, x, y);

    // satellites
    if (S.sats) {
      for (const p of SAT.pos) {
        const vis = p.sunlit && sunAlt < -4;
        if (vis && p.trail && p.trail.length > 1) {
          ctx.strokeStyle = 'rgba(140,255,170,0.35)'; ctx.lineWidth = 1; ctx.setLineDash([3, 4]); ctx.beginPath();
          let prev = false;
          for (const t of p.trail) { const ok = project(t[0], t[1], t[2], D); if (ok && prev) ctx.lineTo(P.x, P.y); else if (ok) ctx.moveTo(P.x, P.y); prev = ok; }
          ctx.stroke(); ctx.setLineDash([]);
          // arrowhead at the leading end shows direction of travel
          const a = p.trail[p.trail.length - 2], b = p.trail[p.trail.length - 1];
          if (project(a[0], a[1], a[2], D)) { const ax = P.x, ay = P.y; if (project(b[0], b[1], b[2], D)) { const ang = Math.atan2(P.y - ay, P.x - ax); ctx.save(); ctx.translate(P.x, P.y); ctx.rotate(ang); ctx.fillStyle = 'rgba(140,255,170,0.6)'; ctx.beginPath(); ctx.moveTo(5, 0); ctx.lineTo(-4, -4); ctx.lineTo(-4, 4); ctx.fill(); ctx.restore(); } }
        }
        if (!project(p.enu[0], p.enu[1], p.enu[2], D) || !onScreen(10)) continue;
        ctx.fillStyle = vis ? 'rgba(140,255,170,0.95)' : 'rgba(140,255,170,0.35)';
        const r = p.s.big ? 3.5 : 2;
        ctx.fillRect(P.x - r, P.y - r, r * 2, r * 2);
        if (p.s.big || vis || zoom > 1.8) { ctx.fillStyle = vis ? 'rgba(160,255,190,0.95)' : 'rgba(160,255,190,0.45)'; ctx.font = (p.s.big ? '600 13px' : '11px') + ' -apple-system, system-ui, sans-serif'; ctx.fillText(p.s.name, P.x + 6, P.y - 5); }
        V.hits.push({ x: P.x, y: P.y, r: 14, kind: 'sat', sat: p, pri: p.s.big ? 2 : 0.5 });
      }
    }

    // planets, Sun, Moon
    for (const b of bodies) {
      if (!project(b.enu[0], b.enu[1], b.enu[2], D) || !onScreen(60)) continue;
      const pxPerDeg = D * V.ppm * D2R;
      if (b.kind === 'moon') {
        const r = Math.max(7, 0.26 * pxPerDeg);
        const mx = P.x, my = P.y;
        drawMoon(mx, my, r, b, sun, D);
        label(b.name, mx + r + 5, my + 4, '#f2f0e6', '600 14px');
        V.hits.push({ x: mx, y: my, r: r + 12, kind: 'body', b, pri: 3 });
      } else if (b.kind === 'sun') {
        const r = Math.max(9, 0.27 * pxPerDeg);
        const g = ctx.createRadialGradient(P.x, P.y, r * 0.6, P.x, P.y, r * 4);
        g.addColorStop(0, 'rgba(255,230,150,0.7)'); g.addColorStop(1, 'rgba(255,200,100,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(P.x, P.y, r * 4, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(P.x, P.y, r, 0, 6.283); ctx.fill();
        label('Sun', P.x + r + 6, P.y + 4, '#ffe9a8', '600 14px');
        V.hits.push({ x: P.x, y: P.y, r: r + 12, kind: 'body', b, pri: 3 });
      } else {
        const col = { Mercury: '#d9cbb5', Venus: '#fff6d8', Mars: '#ff9a6a', Jupiter: '#f4dcb2', Saturn: '#ecd59a', Uranus: '#b5e8ef', Neptune: '#8eb0ff' }[b.name];
        const r = Math.max(2.2, Math.min(6, (6.5 - b.mag) * 0.75)) * sizeK;
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(P.x, P.y, r, 0, 6.283); ctx.fill();
        ctx.strokeStyle = 'rgba(255,210,122,0.55)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(P.x, P.y, r + 4, 0, 6.283); ctx.stroke();
        label(b.name, P.x + r + 7, P.y + 4, '#ffd27a', '600 14px');
        V.hits.push({ x: P.x, y: P.y, r: r + 14, kind: 'body', b, pri: 2.5 });
      }
    }

    drawGround(D, sunAlt);
    runLayers('horizon', api);
    drawReticle();
    updatePointing(D);
    drawSelected(D);
    updateStatus(date, fovH, D);
    runLayers('post', api);
    requestAnimationFrame(draw);
  }

  function runLayers(stage, api) {
    for (const L of window.SKY_LAYERS || []) if (L.stage === stage) { try { L.draw(api); } catch (e) { console.warn('layer', e); } }
  }
  function label(t, x, y, col, font, align) {
    ctx.font = font + ' -apple-system, system-ui, sans-serif'; ctx.textAlign = align || 'left';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.strokeText(t, x, y);
    ctx.fillStyle = col; ctx.fillText(t, x, y);
  }

  function drawMoon(x, y, r, moon, sun, D) {
    // direction toward the Sun on screen
    let ang = 0;
    const st = [moon.enu[0] + sun.enu[0] * 0.02, moon.enu[1] + sun.enu[1] * 0.02, moon.enu[2] + sun.enu[2] * 0.02];
    if (project(st[0], st[1], st[2], D)) ang = Math.atan2(P.y - y, P.x - x);
    const k = moon.illum;
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = 'rgba(60,62,70,0.9)'; ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#f4f1e4'; ctx.beginPath();
    ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
    const rx = Math.abs(1 - 2 * k) * r;
    if (k < 0.5) ctx.ellipse(0, 0, rx, r, 0, Math.PI / 2, -Math.PI / 2, true);
    else ctx.ellipse(0, 0, rx, r, 0, Math.PI / 2, Math.PI * 1.5, false);
    ctx.fill(); ctx.restore();
  }

  function drawGround(D, sunAlt) {
    // The horizon is a great circle through the eye, so on a flat window it's a straight line.
    const W = V.W, n = [W[2], W[5], W[8]]; // Up in screen frame
    const f = (px, py) => n[0] * ((px - V.w / 2) / V.ppm) + n[1] * (-(py - V.h / 2) / V.ppm) - n[2] * D;
    const pts = [[0, 0], [V.w, 0], [V.w, V.h], [0, V.h]], poly = [];
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4], fa = f(a[0], a[1]), fb = f(b[0], b[1]);
      if (fa < 0) poly.push(a);
      if ((fa < 0) !== (fb < 0)) { const t = fa / (fa - fb); poly.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    if (poly.length > 2) {
      ctx.fillStyle = sunAlt > 0 ? 'rgba(28,34,26,0.82)' : 'rgba(10,13,10,0.8)';
      ctx.beginPath(); ctx.moveTo(poly[0][0], poly[0][1]); for (const p of poly.slice(1)) ctx.lineTo(p[0], p[1]); ctx.closePath(); ctx.fill();
    }
    // horizon line + compass points
    ctx.strokeStyle = 'rgba(160,190,140,0.55)'; ctx.lineWidth = 1.2; ctx.beginPath();
    let prev = false;
    for (let az = 0; az <= 360; az += 3) {
      const ok = project(Math.sin(az * D2R), Math.cos(az * D2R), 0, D);
      if (ok && prev) ctx.lineTo(P.x, P.y); else if (ok) ctx.moveTo(P.x, P.y);
      prev = ok;
    }
    ctx.stroke();
    const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    ctx.textAlign = 'center';
    for (let k = 0; k < 8; k++) {
      const az = k * 45 * D2R;
      if (project(Math.sin(az), Math.cos(az), 0, D) && onScreen(-10)) {
        ctx.font = (k % 2 ? '600 13px' : '700 18px') + ' -apple-system, system-ui, sans-serif';
        ctx.fillStyle = k === 0 ? '#ff8a7a' : 'rgba(200,220,180,0.9)';
        ctx.fillText(names[k], P.x, P.y + 22);
      }
    }
  }

  function drawGrid(D) {
    ctx.strokeStyle = 'rgba(120,200,160,0.18)'; ctx.lineWidth = 1;
    for (let alt = 15; alt < 90; alt += 15) {
      ctx.beginPath(); let prev = false; const ca = Math.cos(alt * D2R), sa = Math.sin(alt * D2R);
      for (let az = 0; az <= 360; az += 3) { const ok = project(ca * Math.sin(az * D2R), ca * Math.cos(az * D2R), sa, D); if (ok && prev) ctx.lineTo(P.x, P.y); else if (ok) ctx.moveTo(P.x, P.y); prev = ok; }
      ctx.stroke();
    }
    for (let az = 0; az < 360; az += 30) {
      ctx.beginPath(); let prev = false;
      for (let alt = 0; alt <= 88; alt += 2) { const ca = Math.cos(alt * D2R); const ok = project(ca * Math.sin(az * D2R), ca * Math.cos(az * D2R), Math.sin(alt * D2R), D); if (ok && prev) ctx.lineTo(P.x, P.y); else if (ok) ctx.moveTo(P.x, P.y); prev = ok; }
      ctx.stroke();
    }
  }

  function drawReticle() {
    const x = V.w / 2, y = V.h / 2;
    ctx.strokeStyle = ALIGN.target ? 'rgba(255,210,122,0.95)' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = ALIGN.target ? 2 : 1;
    ctx.beginPath(); ctx.arc(x, y, ALIGN.target ? 26 : 18, 0, 6.283); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 30, y); ctx.lineTo(x - 22, y); ctx.moveTo(x + 22, y); ctx.lineTo(x + 30, y); ctx.moveTo(x, y - 30); ctx.lineTo(x, y - 22); ctx.moveTo(x, y + 22); ctx.lineTo(x, y + 30); ctx.stroke();
  }

  function bestHit(x, y, maxR, namedOnly) {
    let best = null, bs = Infinity;
    for (const h of V.hits) {
      if (namedOnly && h.kind === 'star' && h.mag > 3 && !window.STAR_NAMES[h.i]) continue;
      const d = Math.hypot(h.x - x, h.y - y);
      if (d > Math.max(maxR, h.r)) continue;
      // prefer important / bright things a little
      const score = d - (h.pri || 0) * 8 - (h.kind === 'star' ? Math.max(0, 3 - h.mag) * 4 : 0);
      if (score < bs) { bs = score; best = h; }
    }
    return best;
  }

  function describe(h) {
    if (h.custom) return h.custom;
    if (h.kind === 'body') {
      const b = h.b;
      const kind = b.kind === 'planet' ? 'Planet' : b.kind === 'moon' ? 'Moon · ' + A.moonPhaseName(b.illum, b.waxing) : 'Star';
      return { name: b.name, kind, mag: b.mag, enu: b.enu };
    }
    if (h.kind === 'sat') {
      const p = h.sat;
      return { name: p.s.name, kind: 'Satellite · ' + (p.sunlit ? 'sunlit' : 'in Earth’s shadow'), enu: p.enu };
    }
    const i = h.i, con = A.CON_NAMES[starCon(i)] || '';
    return { name: starName(i) || (con ? 'Star in ' + con : 'Star'), kind: 'Star' + (con ? ' in ' + con : ''), mag: SMAG[i], enu: h.enu };
  }

  function updatePointing(D) {
    const h = bestHit(V.w / 2, V.h / 2, 40, true);
    const el = $('pointing');
    const dir = screenToEnu(V.w / 2, V.h / 2, D), aa = A.enuToAltAz(dir);
    const azTxt = `${aa.az.toFixed(0)}° ${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(aa.az / 45) % 8]} · alt ${aa.alt.toFixed(0)}°`;
    let html = '';
    if (h) {
      const d = describe(h);
      html = `<div class="n">${esc(d.name)}</div><div class="t">${esc(d.kind)}${d.mag !== undefined ? ' · mag ' + d.mag.toFixed(1) : ''}</div>`;
    } else {
      // name the constellation via the nearest catalogue star to the centre
      let best = -1, bd = -2;
      const E = V.E;
      for (let i = 0; i < NST; i++) {
        const x = SV[i * 3], y = SV[i * 3 + 1], z = SV[i * 3 + 2];
        const d = dir[0] * (E[0] * x + E[1] * y + E[2] * z) + dir[1] * (E[3] * x + E[4] * y + E[5] * z) + dir[2] * (E[6] * x + E[7] * y + E[8] * z);
        if (d > bd) { bd = d; best = i; }
      }
      const con = best >= 0 ? A.CON_NAMES[starCon(best)] : null;
      html = aa.alt < -1 ? '<div class="t">below the horizon</div>' : (con ? `<div class="t">looking toward</div><div class="n" style="font-size:18px">${esc(con)}</div>` : '');
    }
    html += `<div class="t">${azTxt}</div>`;
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
  }

  function drawSelected(D) {
    if (!V.selected) return;
    const e = V.selected.enu;
    if (project(e[0], e[1], e[2], D) && onScreen(0)) {
      ctx.strokeStyle = 'rgba(255,210,122,0.9)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(P.x, P.y, 16, 0, 6.283); ctx.stroke();
    } else {
      // arrow at screen edge pointing to the selected object
      const W = V.W, sx = W[0] * e[0] + W[1] * e[1] + W[2] * e[2], sy = W[3] * e[0] + W[4] * e[1] + W[5] * e[2];
      const ang = Math.atan2(-sy, sx), r = Math.min(V.w, V.h) / 2 - 40;
      const x = V.w / 2 + Math.cos(ang) * r, y = V.h / 2 + Math.sin(ang) * r;
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = 'rgba(255,210,122,0.9)';
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -9); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.restore();
    }
  }

  let statusTxt = '';
  function updateStatus(date, fovH, D) {
    const ll = `${Math.abs(lat()).toFixed(2)}°${lat() >= 0 ? 'N' : 'S'} ${Math.abs(lon()).toFixed(2)}°${lon() >= 0 ? 'E' : 'W'}${S.lat === null ? ' (no GPS — set in Settings)' : ''}`;
    const t = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + (S.timeOff ? ` (${S.timeOff > 0 ? '+' : ''}${S.timeOff}h)` : '');
    let mot = V.sensor ? (V.compassAcc != null ? `compass ±${Math.round(V.compassAcc)}°` : V.absolute ? 'compass ok' : 'no compass') : 'drag to look around';
    const eye = V.faceEyeM && S.face ? `eye ${Math.round(V.faceEyeM * 100)} cm (face)` : `eye ${Math.round(V.eyeM * 100)} cm (set)`;
    const s = `${ll}\n${t} · ${mot}\n${eye} · view ${fovH.toFixed(0)}° wide${V.pinch * Math.pow(2, S.zoomLog) > 1.01 ? ' · zoomed' : ''}${SAT.err ? '\nsatellites: ' + SAT.err : ''}${S.geo && window.SkyExtras && window.SkyExtras.GEO.status === 'loading' ? '\nloading nearby towns & landmarks…' : ''}${S.geo && window.SkyExtras && window.SkyExtras.GEO.inside ? `\nyou're inside ${window.SkyExtras.GEO.inside.name}'s light dome — only bright stars will show` : ''}`;
    if (s !== statusTxt) { $('status').textContent = s; statusTxt = s; }
    const fd = FACE.status === 'on' ? (performance.now() - FACE.lastSeen < 1500 ? '' : 'looking for your face…') : '';
    $('facedot').textContent = fd;
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  // ---------- info card ----------
  function showCard(h) {
    const d = describe(h);
    V.selected = { enu: d.enu, h };
    const aa = A.enuToAltAz(d.enu);
    const rows = [];
    if (d.mag !== undefined) rows.push(['Brightness', 'mag ' + d.mag.toFixed(1)]);
    rows.push(['Position', `${aa.az.toFixed(1)}° az, ${aa.alt.toFixed(1)}° up`]);
    let note = '';
    if (h.custom) {
      rows.push(...(h.custom.rows || [])); note = h.custom.note || '';
    } else if (h.kind === 'body') {
      const b = h.b;
      if (b.distAU) rows.push(['Distance', b.distAU < 2 ? `${(b.distAU * 149.6).toFixed(1)} million km` : `${b.distAU.toFixed(2)} AU (${(b.distAU * 8.317).toFixed(0)} light-min)`]);
      if (b.distKm) rows.push(['Distance', `${Math.round(b.distKm).toLocaleString()} km`]);
      if (b.illum !== undefined) rows.push(['Illuminated', `${Math.round(b.illum * 100)}%`]);
      note = b.info;
    } else if (h.kind === 'sat') {
      const p = h.sat;
      rows.push(['Range', `${Math.round(p.range).toLocaleString()} km`], ['Altitude', `${Math.round(p.alt)} km`]);
      note = p.sunlit ? 'Lit by the Sun — visible as a moving point if your sky is dark.' : 'In Earth’s shadow right now, so you can’t see it.';
    } else {
      const i = h.i;
      if (SLY[i]) rows.push(['Distance', `${SLY[i].toLocaleString()} light-years`]);
      rows.push(['Colour', SCI[i] < 0 ? 'blue-white' : SCI[i] < 0.3 ? 'white' : SCI[i] < 0.6 ? 'yellow-white' : SCI[i] < 1.0 ? 'yellow-orange' : SCI[i] < 1.4 ? 'orange' : 'red-orange']);
      if (SLY[i]) note = `The light you see left it ${SLY[i] > 1 ? 'about ' + SLY[i].toLocaleString() + ' years' : 'a year'} ago.`;
    }
    $('cardBody').innerHTML = `<h2>${esc(d.name)}</h2><div class="k">${esc(d.kind)}</div><table>${rows.map((r) => `<tr><td>${r[0]}</td><td>${esc(r[1])}</td></tr>`).join('')}</table>${note ? `<p>${esc(note)}</p>` : ''}`;
    $('card').style.display = 'block';
  }
  $('cardClose').onclick = () => { $('card').style.display = 'none'; V.selected = null; };

  // ---------- touch / mouse ----------
  const T = { pts: new Map(), startDist: 0, startPinch: 1, moved: false, t0: 0, x0: 0, y0: 0 };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    T.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (T.pts.size === 1) { T.moved = false; T.t0 = performance.now(); T.x0 = e.clientX; T.y0 = e.clientY; }
    if (T.pts.size === 2) { const [a, b] = [...T.pts.values()]; T.startDist = Math.hypot(a.x - b.x, a.y - b.y); T.startPinch = V.pinch; T.moved = true; }
  });
  canvas.addEventListener('pointermove', (e) => {
    const p = T.pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (Math.hypot(e.clientX - T.x0, e.clientY - T.y0) > 8) T.moved = true;
    if (T.pts.size === 2) {
      const [a, b] = [...T.pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
      V.pinch = Math.max(0.35, Math.min(16, T.startPinch * d / (T.startDist || 1)));
    } else if (T.pts.size === 1 && !V.sensor) {
      const k = R2D / (V.ppm * deff());
      V.manualAz = (V.manualAz - dx * k + 360) % 360;
      V.manualAlt = Math.max(-85, Math.min(89, V.manualAlt + dy * k));
    }
  });
  const up = (e) => {
    if (T.pts.size === 1 && !T.moved && performance.now() - T.t0 < 500) {
      const h = bestHit(e.clientX, e.clientY, 28);
      if (h) showCard(h); else { $('card').style.display = 'none'; V.selected = null; }
    }
    T.pts.delete(e.pointerId);
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', (e) => T.pts.delete(e.pointerId));
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); V.pinch = Math.max(0.35, Math.min(16, V.pinch * Math.exp(-e.deltaY * 0.0015))); }, { passive: false });
  canvas.addEventListener('dblclick', () => { V.pinch = 1; });

  // ---------- align (fix compass error against a real object) ----------
  const ALIGN = { target: null };
  $('bAlign').onclick = () => {
    const panel = $('align'); panel.style.display = 'block'; ALIGN.target = null; $('alignLock').style.display = 'none';
    const date = now(), jd = A.julian(date), lst = A.lstDeg(jd, lon());
    const Ep = A.eqToEnuMatrix(lst, lat()), E = A.mul(Ep, A.precessionMatrix(jd));
    const cands = [];
    for (const b of A.solarSystem(jd, lat(), lst)) { if (b.name === 'Sun') continue; const e = A.refract(A.apply(Ep, b.eq)); if (e[2] > 0.05 && b.mag < 2) cands.push({ name: b.name, mag: b.mag, enu: e, live: () => { const jd2 = A.julian(now()), l2 = A.lstDeg(jd2, lon()); const bb = A.solarSystem(jd2, lat(), l2).find((x) => x.name === b.name); return A.refract(A.apply(A.eqToEnuMatrix(l2, lat()), bb.eq)); } }); }
    for (let i = 0; i < 60 && cands.length < 12; i++) {
      if (!starProper(i)) continue;
      const v = [SV[i * 3], SV[i * 3 + 1], SV[i * 3 + 2]], e = A.refract(A.apply(E, v));
      if (e[2] > 0.1) cands.push({ name: starName(i), mag: SMAG[i], enu: e, live: () => { const jd2 = A.julian(now()); return A.refract(A.apply(A.mul(A.eqToEnuMatrix(A.lstDeg(jd2, lon()), lat()), A.precessionMatrix(jd2)), v)); } });
    }
    cands.sort((a, b) => a.mag - b.mag);
    $('alignMsg').innerHTML = V.sensor ? 'If labels are offset sideways from the real sky, pick something you can see right now:' : 'Alignment needs the motion sensors (open this on the iPad).';
    $('alignChoices').innerHTML = '';
    cands.slice(0, 10).forEach((c) => {
      const aa = A.enuToAltAz(c.enu), b = document.createElement('button');
      b.className = 'btn'; b.textContent = `${c.name} (${['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(aa.az / 45) % 8]}, ${aa.alt.toFixed(0)}° up)`;
      b.onclick = () => { ALIGN.target = c; $('alignMsg').innerHTML = `Point the centre circle at the <b>real</b> ${esc(c.name)} in the sky, then tap Lock.`; $('alignChoices').innerHTML = ''; $('alignLock').style.display = ''; };
      $('alignChoices').appendChild(b);
    });
  };
  $('alignLock').onclick = () => {
    const c = ALIGN.target; if (!c) return;
    const dir = screenToEnu(V.w / 2, V.h / 2, deff());
    const real = A.enuToAltAz(c.live()), seen = A.enuToAltAz(dir);
    let dAz = real.az - seen.az; dAz = ((dAz + 540) % 360) - 180;
    // the app thinks the centre is at `seen`, but it's actually at `real`: shift app azimuths by dAz
    S.yaw = Math.max(-30, Math.min(30, +(S.yaw + dAz).toFixed(1))); save('yaw'); syncSettingsUI();
    ALIGN.target = null; $('align').style.display = 'none';
  };
  $('alignCancel').onclick = () => { ALIGN.target = null; $('align').style.display = 'none'; };

  // ---------- toolbar & settings ----------
  function syncToolbar() {
    $('bLayers').classList.toggle('on', S.con); $('bRed').classList.toggle('on', S.red); $('bFace').classList.toggle('on', S.face);
    document.body.classList.toggle('red', S.red);
    canvas.style.filter = S.red ? 'grayscale(1) sepia(1) saturate(8) hue-rotate(-38deg) brightness(0.8)' : '';
  }
  $('bLayers').onclick = () => { S.con = !S.con; S.conNames = S.con; save('con'); save('conNames'); syncToolbar(); syncSettingsUI(); };
  $('bRed').onclick = () => { S.red = !S.red; save('red'); syncToolbar(); };
  $('bFace').onclick = () => { S.face = !S.face; save('face'); if (S.face) startFace(); else stopFace(); syncToolbar(); syncSettingsUI(); };
  $('bTonight').onclick = () => { const t = $('tonight'); if (t.style.display === 'block') t.style.display = 'none'; else window.SkyExtras.openTonight(); };
  $('tonightClose').onclick = () => { $('tonight').style.display = 'none'; };
  $('bSettings').onclick = () => { const s = $('settings'); s.style.display = s.style.display === 'block' ? 'none' : 'block'; syncSettingsUI(); };
  $('setClose').onclick = () => { $('settings').style.display = 'none'; };

  function syncSettingsUI() {
    $('sCon').checked = S.con; $('sConNames').checked = S.conNames; $('sStarNames').checked = S.starNames; $('sSats').checked = S.sats; $('sGrid').checked = S.grid; $('sGeo').checked = S.geo; $('sComets').checked = S.comets; $('sMeteors').checked = S.meteors; if (document.activeElement !== $('sTime')) $('sTime').value = Math.max(-12, Math.min(12, S.timeOff));
    $('sMag').value = S.magLimit; $('sEye').value = S.eyeCm; $('sEyeV').textContent = S.eyeCm + ' cm';
    $('sZoom').value = S.zoomLog; $('sZoomV').textContent = Math.pow(2, S.zoomLog).toFixed(1) + '×';
    $('sYaw').value = S.yaw; $('sYawV').textContent = (S.yaw > 0 ? '+' : '') + S.yaw + '°';
    $('sTimeV').textContent = (S.timeOff > 0 ? '+' : '') + S.timeOff + 'h';
    if (document.activeElement !== $('sPpcm')) $('sPpcm').value = S.ppcm;
    if (document.activeElement !== $('sLat')) $('sLat').value = S.lat ?? '';
    if (document.activeElement !== $('sLon')) $('sLon').value = S.lon ?? '';
    $('faceNote').textContent = !S.face ? 'Face tracking is off (toggle with the face button).' :
      FACE.status === 'on' ? (S.faceK ? 'Calibrated. ' : 'Using a typical face size. For accuracy, hold the iPad at a measured distance from your eyes and tap Calibrate. ') + (V.faceEyeM ? `Currently ${Math.round(V.faceEyeM * 100)} cm.` : 'No face seen yet.') :
      'Status: ' + FACE.status;
  }
  const bind = (id, ev, fn) => $(id).addEventListener(ev, fn);
  bind('sCon', 'change', (e) => { S.con = e.target.checked; save('con'); syncToolbar(); });
  bind('sConNames', 'change', (e) => { S.conNames = e.target.checked; save('conNames'); });
  bind('sStarNames', 'change', (e) => { S.starNames = e.target.checked; save('starNames'); });
  bind('sSats', 'change', (e) => { S.sats = e.target.checked; save('sats'); if (S.sats && !SAT.list.length) loadSats(); });
  bind('sGrid', 'change', (e) => { S.grid = e.target.checked; save('grid'); });
  bind('sGeo', 'change', (e) => { S.geo = e.target.checked; save('geo'); });
  bind('sComets', 'change', (e) => { S.comets = e.target.checked; save('comets'); if (S.comets) window.SkyExtras.loadComets(); });
  bind('sMeteors', 'change', (e) => { S.meteors = e.target.checked; save('meteors'); });
  bind('sTimeNow', 'click', () => { S.timeOff = 0; syncSettingsUI(); });
  bind('sMag', 'input', (e) => { S.magLimit = +e.target.value; save('magLimit'); });
  bind('sEye', 'input', (e) => { S.eyeCm = +e.target.value; V.eyeM = S.eyeCm / 100; save('eyeCm'); syncSettingsUI(); });
  bind('sZoom', 'input', (e) => { S.zoomLog = +e.target.value; save('zoomLog'); syncSettingsUI(); });
  bind('sYaw', 'input', (e) => { S.yaw = +e.target.value; save('yaw'); syncSettingsUI(); });
  bind('sTime', 'input', (e) => { S.timeOff = +e.target.value; syncSettingsUI(); });
  bind('sPpcm', 'change', (e) => { const v = +e.target.value; if (v > 10 && v < 200) { S.ppcm = v; V.ppm = v * 100; save('ppcm'); } });
  bind('sLat', 'change', (e) => { const v = parseFloat(e.target.value); if (Math.abs(v) <= 90) { S.lat = v; save('lat'); } });
  bind('sLon', 'change', (e) => { const v = parseFloat(e.target.value); if (Math.abs(v) <= 180) { S.lon = v; save('lon'); } });
  bind('sGps', 'click', startGps);
  bind('sCal', 'click', () => {
    const cm = +$('sCalCm').value;
    if (FACE.status !== 'on' || !FACE.ipd || performance.now() - FACE.lastSeen > 1000) { $('faceNote').textContent = 'Can’t see your face right now — face the iPad and try again.'; return; }
    S.faceK = FACE.ipd * (cm / 100); save('faceK'); V.faceEyeM = cm / 100; syncSettingsUI();
  });
  setInterval(() => { if ($('settings').style.display === 'block') syncSettingsUI(); }, 1000);

  // ---------- start ----------
  $('go').onclick = async () => {
    // iOS requires the motion permission request to be the first thing in the tap handler
    let motionOK = true;
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try { motionOK = (await DeviceOrientationEvent.requestPermission()) === 'granted'; } catch (e) { motionOK = false; }
    }
    if (motionOK) {
      window.addEventListener('deviceorientationabsolute', onOrientation);
      window.addEventListener('deviceorientation', onOrientation);
    }
    $('start').style.display = 'none';
    startGps();
    if (S.face && !window.SkyWindow.deffOverride && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) startFace();
    if (S.sats) loadSats();
    if (S.comets) window.SkyExtras.loadComets();
    try { if (navigator.wakeLock) await navigator.wakeLock.request('screen'); } catch (e) {}
    document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible') { try { await navigator.wakeLock?.request('screen'); } catch (e) {} } });
  };
  if (!window.isSecureContext) $('startNote').textContent = 'Note: this page isn’t on HTTPS, so iPad Safari will block the motion sensors, GPS and camera.';

  syncToolbar(); syncSettingsUI();
  requestAnimationFrame(draw);

  // expose for debugging
  Object.assign(window.SkyWindow, { S, V, SAT, FACE, predictPasses, save, syncSettingsUI, startFace, stopFace,
    setTimeOffset(hrs) { S.timeOff = Math.round(hrs * 100) / 100; syncSettingsUI(); },
    selectDirection(enu, name) { V.selected = { enu, h: null }; $('card').style.display = 'none'; V.pinch = Math.max(V.pinch, 1); if (!V.sensor) { const aa = A.enuToAltAz(enu); V.manualAz = aa.az; V.manualAlt = aa.alt; } },
  });
})();
