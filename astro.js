// Astronomy engine: time, coordinate frames, Sun/Moon/planets.
// Planet theory: Paul Schlyter's "How to compute planetary positions" (accuracy ~1-2 arcmin).
// World frame used everywhere: local ENU unit vectors  [East, North, Up].
(function () {
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const sind = (x) => Math.sin(x * D2R), cosd = (x) => Math.cos(x * D2R);
  const rev = (x) => x - Math.floor(x / 360) * 360;

  function julian(date) { return date.getTime() / 86400000 + 2440587.5; }

  // 3x3 matrices as flat arrays, row major
  function mul(a, b) {
    const r = new Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
      r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
    return r;
  }
  function rotZ(deg) { const c = cosd(deg), s = sind(deg); return [c, -s, 0, s, c, 0, 0, 0, 1]; }
  function apply(m, v) {
    return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];
  }

  // J2000 -> mean equator/equinox of date (Meeus 21.4)
  function precessionMatrix(jd) {
    const T = (jd - 2451545) / 36525;
    const zeta = (2306.2181 * T + 0.30188 * T * T) / 3600;
    const z = (2306.2181 * T + 1.09468 * T * T) / 3600;
    const th = (2004.3109 * T - 0.42665 * T * T) / 3600;
    const c = cosd(th), s = sind(th);
    const Ry = [c, 0, -s, 0, 1, 0, s, 0, c];
    return mul(rotZ(z), mul(Ry, rotZ(zeta)));
  }

  function lstDeg(jd, lonDeg) { return rev(280.46061837 + 360.98564736629 * (jd - 2451545) + lonDeg); }

  // equatorial-of-date vector -> ENU
  function eqToEnuMatrix(lst, latDeg) {
    const sp = sind(latDeg), cp = cosd(latDeg);
    // after Rz(-LST): x'=cosδ cosH, y'=-cosδ sinH, z=sinδ
    const A = [0, 1, 0, -sp, 0, cp, cp, 0, sp];
    return mul(A, rotZ(-lst));
  }

  function radecToVec(raDeg, decDeg) {
    const cd = cosd(decDeg);
    return [cd * cosd(raDeg), cd * sind(raDeg), sind(decDeg)];
  }

  // Refraction: lift apparent altitude (Bennett). Operates on an ENU unit vector in place.
  function refract(v) {
    const u = v[2];
    if (u < -0.035 || u > 0.5) return v;
    const h = Math.asin(Math.max(-1, Math.min(1, u))) * R2D;
    const R = 1.02 / Math.tan((h + 10.3 / (h + 5.11)) * D2R) / 60;
    const nh = (h + R) * D2R, horiz = Math.hypot(v[0], v[1]) || 1e-9, ch = Math.cos(nh) / horiz;
    v[0] *= ch; v[1] *= ch; v[2] = Math.sin(nh);
    return v;
  }

  function enuToAltAz(v) {
    return { alt: Math.asin(Math.max(-1, Math.min(1, v[2]))) * R2D, az: rev(Math.atan2(v[0], v[1]) * R2D) };
  }

  // ---- Planets ----
  const EL = {
    Mercury: (d) => [48.3313 + 3.24587e-5 * d, 7.0047 + 5.0e-8 * d, 29.1241 + 1.01444e-5 * d, 0.387098, 0.205635 + 5.59e-10 * d, 168.6562 + 4.0923344368 * d],
    Venus: (d) => [76.6799 + 2.4659e-5 * d, 3.3946 + 2.75e-8 * d, 54.891 + 1.38374e-5 * d, 0.72333, 0.006773 - 1.302e-9 * d, 48.0052 + 1.6021302244 * d],
    Mars: (d) => [49.5574 + 2.11081e-5 * d, 1.8497 - 1.78e-8 * d, 286.5016 + 2.92961e-5 * d, 1.523688, 0.093405 + 2.516e-9 * d, 18.6021 + 0.5240207766 * d],
    Jupiter: (d) => [100.4542 + 2.76854e-5 * d, 1.303 - 1.557e-7 * d, 273.8777 + 1.64505e-5 * d, 5.20256, 0.048498 + 4.469e-9 * d, 19.895 + 0.0830853001 * d],
    Saturn: (d) => [113.6634 + 2.3898e-5 * d, 2.4886 - 1.081e-7 * d, 339.3939 + 2.97661e-5 * d, 9.55475, 0.055546 - 9.499e-9 * d, 316.967 + 0.0334442282 * d],
    Uranus: (d) => [74.0005 + 1.3978e-5 * d, 0.7733 + 1.9e-8 * d, 96.6612 + 3.0565e-5 * d, 19.18171 - 1.55e-8 * d, 0.047318 + 7.45e-9 * d, 142.5905 + 0.011725806 * d],
    Neptune: (d) => [131.7806 + 3.0173e-5 * d, 1.77 - 2.55e-7 * d, 272.8461 - 6.027e-6 * d, 30.05826 + 3.313e-8 * d, 0.008606 + 2.15e-9 * d, 260.2471 + 0.005995147 * d],
  };
  const MAG = {
    Mercury: (r, R, FV) => -0.36 + 5 * Math.log10(r * R) + 0.027 * FV + 2.2e-13 * Math.pow(FV, 6),
    Venus: (r, R, FV) => -4.34 + 5 * Math.log10(r * R) + 0.013 * FV + 4.2e-7 * Math.pow(FV, 3),
    Mars: (r, R, FV) => -1.51 + 5 * Math.log10(r * R) + 0.016 * FV,
    Jupiter: (r, R, FV) => -9.25 + 5 * Math.log10(r * R) + 0.014 * FV,
    Saturn: (r, R, FV) => -9.0 + 5 * Math.log10(r * R) + 0.044 * FV,
    Uranus: (r, R, FV) => -7.15 + 5 * Math.log10(r * R) + 0.001 * FV,
    Neptune: (r, R, FV) => -6.9 + 5 * Math.log10(r * R) + 0.001 * FV,
  };
  const INFO = {
    Sun: 'Our star. Never look at it through the screen with optics.',
    Moon: "Earth's only natural satellite.",
    Mercury: 'Smallest planet, closest to the Sun. Only seen low in twilight.',
    Venus: 'Brightest planet; the "morning" or "evening star".',
    Mars: 'The red planet.',
    Jupiter: 'Largest planet. Binoculars show its four big moons.',
    Saturn: 'Ringed gas giant. A small telescope shows the rings.',
    Uranus: 'Ice giant, at the edge of naked-eye visibility.',
    Neptune: 'Outermost planet; needs binoculars or a telescope.',
  };

  function kepler(M, e) {
    let E = M + e * R2D * sind(M) * (1 + e * cosd(M));
    for (let k = 0; k < 8; k++) {
      const dE = (E - e * R2D * sind(E) - M) / (1 - e * cosd(E));
      E -= dE; if (Math.abs(dE) < 1e-6) break;
    }
    return E;
  }
  function orbit(N, i, w, a, e, M) {
    const E = kepler(rev(M), e);
    const xv = a * (cosd(E) - e), yv = a * Math.sqrt(1 - e * e) * sind(E);
    const v = Math.atan2(yv, xv) * R2D, r = Math.hypot(xv, yv);
    const vw = v + w;
    return {
      x: r * (cosd(N) * cosd(vw) - sind(N) * sind(vw) * cosd(i)),
      y: r * (sind(N) * cosd(vw) + cosd(N) * sind(vw) * cosd(i)),
      z: r * sind(vw) * sind(i), r, lonv: vw,
    };
  }
  function eclToEq(x, y, z, ecl) {
    return [x, y * cosd(ecl) - z * sind(ecl), y * sind(ecl) + z * cosd(ecl)];
  }
  function sphere(x, y, z) { const r = Math.hypot(x, y, z); return { lon: rev(Math.atan2(y, x) * R2D), lat: Math.asin(z / r) * R2D, r }; }

  // Returns bodies with equatorial-of-date unit vector (geocentric, Moon topocentric) and metadata.
  function solarSystem(jd, latDeg, lst) {
    const d = jd - 2451543.5;
    const ecl = 23.4393 - 3.563e-7 * d;
    // Sun
    const ws = 282.9404 + 4.70935e-5 * d, es = 0.016709 - 1.151e-9 * d, Ms = rev(356.047 + 0.9856002585 * d);
    const sun = orbit(0, 0, ws, 1, es, Ms);
    const xs = sun.x, ys = sun.y, rs = sun.r;
    const out = [];
    const sunEq = eclToEq(xs, ys, 0, ecl);
    out.push({ name: 'Sun', kind: 'sun', eq: norm(sunEq), mag: -26.7, distAU: rs, info: INFO.Sun });

    const Mj = rev(EL.Jupiter(d)[5]), Msat = rev(EL.Saturn(d)[5]), Mu = rev(EL.Uranus(d)[5]);
    for (const name of Object.keys(EL)) {
      const [N, i, w, a, e, M] = EL[name](d);
      const o = orbit(N, i, w, a, e, M);
      let h = sphere(o.x, o.y, o.z);
      let dlon = 0, dlat = 0;
      if (name === 'Jupiter') dlon = -0.332 * sind(2 * Mj - 5 * Msat - 67.6) - 0.056 * sind(2 * Mj - 2 * Msat + 21) + 0.042 * sind(3 * Mj - 5 * Msat + 21) - 0.036 * sind(Mj - 2 * Msat) + 0.022 * cosd(Mj - Msat) + 0.023 * sind(2 * Mj - 3 * Msat + 52) - 0.016 * sind(Mj - 5 * Msat - 69);
      if (name === 'Saturn') {
        dlon = 0.812 * sind(2 * Mj - 5 * Msat - 67.6) - 0.229 * cosd(2 * Mj - 4 * Msat - 2) + 0.119 * sind(Mj - 2 * Msat - 3) + 0.046 * sind(2 * Mj - 6 * Msat - 69) + 0.014 * sind(Mj - 3 * Msat + 32);
        dlat = -0.02 * cosd(2 * Mj - 4 * Msat - 2) + 0.018 * sind(2 * Mj - 6 * Msat - 49);
      }
      if (name === 'Uranus') dlon = 0.04 * sind(Msat - 2 * Mu + 6) + 0.035 * sind(Msat - 3 * Mu + 33) - 0.015 * sind(Mj - Mu + 20);
      const lon = h.lon + dlon, lat = h.lat + dlat, r = h.r;
      const xh = r * cosd(lon) * cosd(lat), yh = r * sind(lon) * cosd(lat), zh = r * sind(lat);
      const xg = xh + xs, yg = yh + ys, zg = zh;
      const R = Math.hypot(xg, yg, zg);
      const cosFV = (r * r + R * R - rs * rs) / (2 * r * R);
      const FV = Math.acos(Math.max(-1, Math.min(1, cosFV))) * R2D;
      out.push({ name, kind: 'planet', eq: norm(eclToEq(xg, yg, zg, ecl)), mag: MAG[name](r, R, FV), distAU: R, info: INFO[name] });
    }

    // Moon
    const Nm = 125.1228 - 0.0529538083 * d, im = 5.1454, wm = 318.0634 + 0.1643573223 * d, Mm = rev(115.3654 + 13.0649929509 * d);
    const mo = orbit(Nm, im, wm, 60.2666, 0.0549, Mm);
    const ms = sphere(mo.x, mo.y, mo.z);
    const Ls = rev(Ms + ws), Lm = rev(Mm + wm + Nm), D = Lm - Ls, F = Lm - Nm;
    const mlon = ms.lon - 1.274 * sind(Mm - 2 * D) + 0.658 * sind(2 * D) - 0.186 * sind(Ms) - 0.059 * sind(2 * Mm - 2 * D) - 0.057 * sind(Mm - 2 * D + Ms) + 0.053 * sind(Mm + 2 * D) + 0.046 * sind(2 * D - Ms) + 0.041 * sind(Mm - Ms) - 0.035 * sind(D) - 0.031 * sind(Mm + Ms) - 0.015 * sind(2 * F - 2 * D) + 0.011 * sind(Mm - 4 * D);
    const mlat = ms.lat - 0.173 * sind(F - 2 * D) - 0.055 * sind(Mm - F - 2 * D) - 0.046 * sind(Mm + F - 2 * D) + 0.033 * sind(F + 2 * D) + 0.017 * sind(2 * Mm + F);
    const mr = ms.r - 0.58 * cosd(Mm - 2 * D) - 0.46 * cosd(2 * D); // Earth radii
    let mEq = eclToEq(mr * cosd(mlon) * cosd(mlat), mr * sind(mlon) * cosd(mlat), mr * sind(mlat), ecl);
    // topocentric correction
    const obs = [cosd(latDeg) * cosd(lst), cosd(latDeg) * sind(lst), sind(latDeg)];
    mEq = [mEq[0] - obs[0], mEq[1] - obs[1], mEq[2] - obs[2]];
    const elong = Math.acos(Math.max(-1, Math.min(1, cosd(mlon - sun.lonv) * cosd(mlat))))
    const illum = (1 - Math.cos(elong)) / 2;
    const waxing = rev(mlon - sun.lonv) < 180;
    out.push({ name: 'Moon', kind: 'moon', eq: norm(mEq), mag: -12.73 + 0.026 * (180 - elong * R2D) + 4e-9 * Math.pow(180 - elong * R2D, 4), distKm: Math.hypot(...mEq) * 6371, illum, waxing, info: INFO.Moon, sunEq: norm(sunEq) });
    return out;
  }

  // Light-weight Sun: equatorial-of-date unit vector, ecliptic longitude (of date) and distance (AU)
  function sunPosition(jd) {
    const d = jd - 2451543.5, ecl = 23.4393 - 3.563e-7 * d;
    const ws = 282.9404 + 4.70935e-5 * d, es = 0.016709 - 1.151e-9 * d, Ms = rev(356.047 + 0.9856002585 * d);
    const o = orbit(0, 0, ws, 1, es, Ms);
    return { eq: norm(eclToEq(o.x, o.y, 0, ecl)), lon: rev(o.lonv), r: o.r };
  }

  // Comet from MPC elements (J2000 ecliptic). Returns J2000 equatorial unit vector, distances and magnitude.
  const K_GAUSS = 0.01720209895, EPS2000 = 23.4392911;
  function cometPosition(c, jd) {
    const dt = jd - c.T;
    let xv, yv, r;
    if (Math.abs(c.e - 1) < 1e-4) {
      const W = 3 * K_GAUSS * dt / Math.sqrt(2 * c.q * c.q * c.q);
      const Y = Math.cbrt(W / 2 + Math.sqrt(W * W / 4 + 1)), s = Y - 1 / Y;
      const v = 2 * Math.atan(s); r = c.q * (1 + s * s);
      xv = r * Math.cos(v); yv = r * Math.sin(v);
    } else if (c.e < 1) {
      const a = c.q / (1 - c.e), n = K_GAUSS / Math.pow(a, 1.5);
      let M = (n * dt) % (2 * Math.PI); if (M > Math.PI) M -= 2 * Math.PI; if (M < -Math.PI) M += 2 * Math.PI;
      let E = c.e > 0.8 ? (M >= 0 ? Math.PI : -Math.PI) * 0.5 + M * 0.5 : M;
      for (let k = 0; k < 60; k++) { const f = E - c.e * Math.sin(E) - M, dE = f / (1 - c.e * Math.cos(E)); E -= dE; if (Math.abs(dE) < 1e-10) break; }
      xv = a * (Math.cos(E) - c.e); yv = a * Math.sqrt(1 - c.e * c.e) * Math.sin(E); r = Math.hypot(xv, yv);
    } else {
      const a = c.q / (c.e - 1), n = K_GAUSS / Math.pow(a, 1.5), M = n * dt;
      let H = Math.asinh(M / c.e);
      for (let k = 0; k < 60; k++) { const f = c.e * Math.sinh(H) - H - M, dH = f / (c.e * Math.cosh(H) - 1); H -= dH; if (Math.abs(dH) < 1e-10) break; }
      xv = a * (c.e - Math.cosh(H)); yv = a * Math.sqrt(c.e * c.e - 1) * Math.sinh(H); r = Math.hypot(xv, yv);
    }
    const v = Math.atan2(yv, xv) * R2D, vw = v + c.w;
    const hx = r * (cosd(c.N) * cosd(vw) - sind(c.N) * sind(vw) * cosd(c.i));
    const hy = r * (sind(c.N) * cosd(vw) + cosd(c.N) * sind(vw) * cosd(c.i));
    const hz = r * sind(vw) * sind(c.i);
    // geocentric Sun in J2000 ecliptic (remove precession in longitude)
    const sun = sunPosition(jd), lon2000 = sun.lon - 1.396971 * (jd - 2451545) / 36525;
    const gx = hx + sun.r * cosd(lon2000), gy = hy + sun.r * sind(lon2000), gz = hz;
    const delta = Math.hypot(gx, gy, gz);
    const eq = eclToEq(gx, gy, gz, EPS2000), helioEq = eclToEq(hx, hy, hz, EPS2000);
    return { eq: norm(eq), helio: norm(helioEq), r, delta, mag: c.H + 5 * Math.log10(delta) + 2.5 * c.G * Math.log10(r) };
  }
  function parseMpcComets(txt) {
    const out = [];
    const re = /^\s*(\S+)\s+(\d{4})\s+(\d\d)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+\d{8}\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(.+?)(\s{2,}|$)/;
    for (const line of txt.split(/\r?\n/)) {
      const m = re.exec(line); if (!m) continue;
      const y = +m[2], mo = +m[3], day = +m[4];
      const T = Date.UTC(y, mo - 1, 1) / 86400000 + 2440587.5 + day - 1;
      out.push({ T, q: +m[5], e: +m[6], w: +m[7], N: +m[8], i: +m[9], H: +m[10], G: +m[11], name: m[12].trim() });
    }
    return out;
  }

  function norm(v) { const r = Math.hypot(v[0], v[1], v[2]); return [v[0] / r, v[1] / r, v[2] / r]; }

  function moonPhaseName(illum, waxing) {
    if (illum < 0.03) return 'New Moon';
    if (illum > 0.97) return 'Full Moon';
    if (Math.abs(illum - 0.5) < 0.06) return waxing ? 'First quarter' : 'Last quarter';
    return (waxing ? 'Waxing ' : 'Waning ') + (illum < 0.5 ? 'crescent' : 'gibbous');
  }

  const CON_NAMES = { And: 'Andromeda', Ant: 'Antlia', Aps: 'Apus', Aqr: 'Aquarius', Aql: 'Aquila', Ara: 'Ara', Ari: 'Aries', Aur: 'Auriga', Boo: 'Boötes', Cae: 'Caelum', Cam: 'Camelopardalis', Cnc: 'Cancer', CVn: 'Canes Venatici', CMa: 'Canis Major', CMi: 'Canis Minor', Cap: 'Capricornus', Car: 'Carina', Cas: 'Cassiopeia', Cen: 'Centaurus', Cep: 'Cepheus', Cet: 'Cetus', Cha: 'Chamaeleon', Cir: 'Circinus', Col: 'Columba', Com: 'Coma Berenices', CrA: 'Corona Australis', CrB: 'Corona Borealis', Crv: 'Corvus', Crt: 'Crater', Cru: 'Crux', Cyg: 'Cygnus', Del: 'Delphinus', Dor: 'Dorado', Dra: 'Draco', Equ: 'Equuleus', Eri: 'Eridanus', For: 'Fornax', Gem: 'Gemini', Gru: 'Grus', Her: 'Hercules', Hor: 'Horologium', Hya: 'Hydra', Hyi: 'Hydrus', Ind: 'Indus', Lac: 'Lacerta', Leo: 'Leo', LMi: 'Leo Minor', Lep: 'Lepus', Lib: 'Libra', Lup: 'Lupus', Lyn: 'Lynx', Lyr: 'Lyra', Men: 'Mensa', Mic: 'Microscopium', Mon: 'Monoceros', Mus: 'Musca', Nor: 'Norma', Oct: 'Octans', Oph: 'Ophiuchus', Ori: 'Orion', Pav: 'Pavo', Peg: 'Pegasus', Per: 'Perseus', Phe: 'Phoenix', Pic: 'Pictor', Psc: 'Pisces', PsA: 'Piscis Austrinus', Pup: 'Puppis', Pyx: 'Pyxis', Ret: 'Reticulum', Sge: 'Sagitta', Sgr: 'Sagittarius', Sco: 'Scorpius', Scl: 'Sculptor', Sct: 'Scutum', Ser: 'Serpens', Sex: 'Sextans', Tau: 'Taurus', Tel: 'Telescopium', Tri: 'Triangulum', TrA: 'Triangulum Australe', Tuc: 'Tucana', UMa: 'Ursa Major', UMi: 'Ursa Minor', Vel: 'Vela', Vir: 'Virgo', Vol: 'Volans', Vul: 'Vulpecula' };

  window.Astro = { D2R, R2D, julian, mul, apply, precessionMatrix, lstDeg, eqToEnuMatrix, radecToVec, refract, enuToAltAz, solarSystem, sunPosition, cometPosition, parseMpcComets, moonPhaseName, CON_NAMES, norm };
})();
