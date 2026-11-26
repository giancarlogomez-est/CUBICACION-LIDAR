/* =========================================================================
   Estado del volco: detecta golpes, hundimientos y abolladuras en piso,
   paredes laterales y compuerta, comparando cada superficie con su forma
   suavizada (ventana ~40 cm). Las curvas de diseño (esquinas, abombado
   general) quedan en la forma suavizada; lo que resalta son defectos locales.
   Convención: dev > 0 = hundimiento hacia afuera; dev < 0 = bulto hacia adentro.
   ========================================================================= */
(function (global) {
  'use strict';

  const CS = 0.02;          // celda de análisis (m)
  const RAD = 10;           // radio de suavizado en celdas (≈ 20 cm → ventana 42 cm)
  const T_AREA = 0.015;     // umbral de deformación para % de área (m)
  const T_DENT = 0.02;      // umbral para registrar un golpe (m)
  const MIN_DENT_AREA = 0.005; // m² (≈ 7 × 7 cm)

  // Grilla de superficie: u (horizontal), v (vertical en el mapa); valor = desplazamiento hacia adentro (m)
  function makeGrid(u0, u1, v0, v1) {
    const NU = Math.max(1, Math.ceil((u1 - u0) / CS)), NV = Math.max(1, Math.ceil((v1 - v0) / CS));
    return { u0, v0, NU, NV, cs: CS, sum: new Float64Array(NU * NV), cnt: new Uint32Array(NU * NV) };
  }
  function addPt(g, u, v, val) {
    const iu = Math.floor((u - g.u0) / CS), iv = Math.floor((v - g.v0) / CS);
    if (iu < 0 || iu >= g.NU || iv < 0 || iv >= g.NV) return;
    const k = iv * g.NU + iu; g.sum[k] += val; g.cnt[k]++;
  }

  // Superficie de referencia: plano local ajustado por mínimos cuadrados en una ventana
  // (sigue pendientes y curvas suaves sin marcar falsos golpes en los bordes).
  // Se usan tablas de áreas acumuladas para Σ1, Σu, Σv, Σuu, Σvv, Σuv, Σz, Σuz, Σvz.
  function smooth(val, ok, NU, NV, cs) {
    const RAD = Math.max(3, Math.round(0.20 / (cs || CS))); // ventana ≈ 40 cm sin importar el tamaño de celda
    const W = NU + 1, SZ = W * (NV + 1);
    const T = Array.from({ length: 9 }, () => new Float64Array(SZ));
    for (let v = 0; v < NV; v++) for (let u = 0; u < NU; u++) {
      const k = v * NU + u, a = (v + 1) * W + (u + 1);
      const o = ok[k] ? 1 : 0, z = o ? val[k] : 0, uu = (u - NU / 2) * o, vv = (v - NV / 2) * o;
      const terms = [o, uu, vv, uu * (u - NU / 2), vv * (v - NV / 2), uu * (v - NV / 2), z, z * (u - NU / 2), z * (v - NV / 2)];
      for (let t = 0; t < 9; t++) T[t][a] = terms[t] + T[t][a - 1] + T[t][a - W] - T[t][a - W - 1];
    }
    const out = new Float32Array(NU * NV).fill(NaN), s = new Float64Array(9);
    for (let v = 0; v < NV; v++) for (let u = 0; u < NU; u++) {
      const k = v * NU + u; if (!ok[k]) continue;
      const u0 = Math.max(0, u - RAD), u1 = Math.min(NU, u + RAD + 1), v0 = Math.max(0, v - RAD), v1 = Math.min(NV, v + RAD + 1);
      for (let t = 0; t < 9; t++) { const A = T[t]; s[t] = A[v1 * W + u1] - A[v0 * W + u1] - A[v1 * W + u0] + A[v0 * W + u0]; }
      if (s[0] < 0.25 * (2 * RAD + 1) * (2 * RAD + 1) * 0.25) continue;
      // [n Σu Σv; Σu Σuu Σuv; Σv Σuv Σvv] · [a b c] = [Σz Σuz Σvz]
      const m = [[s[0], s[1], s[2]], [s[1], s[3], s[5]], [s[2], s[5], s[4]]], r = [s[6], s[7], s[8]];
      const det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      const uc = u - NU / 2, vc = v - NV / 2;
      if (Math.abs(det) < 1e-6) { out[k] = s[6] / s[0]; continue; }
      const da = r[0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (r[1] * m[2][2] - m[1][2] * r[2]) + m[0][2] * (r[1] * m[2][1] - m[1][1] * r[2]);
      const db = m[0][0] * (r[1] * m[2][2] - m[1][2] * r[2]) - r[0] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * r[2] - r[1] * m[2][0]);
      const dc = m[0][0] * (m[1][1] * r[2] - r[1] * m[2][1]) - m[0][1] * (m[1][0] * r[2] - r[1] * m[2][0]) + r[0] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      out[k] = (da + db * uc + dc * vc) / det;
    }
    return out;
  }

  // val = desplazamiento hacia adentro; devuelve dev (>0 hundido hacia afuera)
  function deviation(val, ok, NU, NV, cs) {
    let sm = smooth(val, ok, NU, NV, cs);
    // segunda pasada sin los defectos para no "aplanarlos" en la referencia
    const ok2 = new Uint8Array(ok.length);
    for (let k = 0; k < ok.length; k++) ok2[k] = ok[k] && !isNaN(sm[k]) && Math.abs(val[k] - sm[k]) < T_AREA ? 1 : 0;
    const sm2 = smooth(val, ok2, NU, NV, cs);
    const dev = new Float32Array(ok.length).fill(NaN);
    for (let k = 0; k < ok.length; k++) {
      const ref = !isNaN(sm2[k]) ? sm2[k] : sm[k];
      if (ok[k] && !isNaN(ref)) dev[k] = ref - val[k];
    }
    return dev;
  }

  function finish(name, g, val, ok) {
    const CS = g.cs || 0.02;
    const dev = deviation(val, ok, g.NU, g.NV, CS);
    let n = 0, nOver = 0, maxPos = 0, maxNeg = 0;
    for (let k = 0; k < dev.length; k++) {
      const d = dev[k]; if (isNaN(d)) continue; n++;
      if (Math.abs(d) > T_AREA) nOver++;
      if (d > maxPos) maxPos = d; if (d < maxNeg) maxNeg = d;
    }
    // golpes: componentes conexas con |dev| > T_DENT
    const seen = new Uint8Array(dev.length), dents = [];
    for (let k0 = 0; k0 < dev.length; k0++) {
      if (seen[k0] || !(Math.abs(dev[k0]) > T_DENT)) continue;
      const sign = Math.sign(dev[k0]), st = [k0], comp = []; seen[k0] = 1;
      while (st.length) {
        const k = st.pop(); comp.push(k);
        const u = k % g.NU, v = Math.floor(k / g.NU);
        for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const uu = u + du, vv = v + dv; if (uu < 0 || uu >= g.NU || vv < 0 || vv >= g.NV) continue;
          const j = vv * g.NU + uu;
          if (!seen[j] && Math.abs(dev[j]) > T_DENT && Math.sign(dev[j]) === sign) { seen[j] = 1; st.push(j); }
        }
      }
      const area = comp.length * CS * CS; if (area < MIN_DENT_AREA) continue;
      let mx = 0, su = 0, sv = 0, sw = 0;
      for (const k of comp) { const a = Math.abs(dev[k]); if (a > mx) mx = a; su += (k % g.NU) * a; sv += Math.floor(k / g.NU) * a; sw += a; }
      dents.push({ surface: name, sign, depth: mx, area, u: g.u0 + (su / sw + 0.5) * CS, v: g.v0 + (sv / sw + 0.5) * CS });
    }
    // deformación máxima robusta (percentil 99,5 de |dev|, ignora celdas sueltas)
    const abs = []; for (let k = 0; k < dev.length; k++) if (!isNaN(dev[k])) abs.push(Math.abs(dev[k]));
    abs.sort((a, b) => a - b);
    const p995 = abs.length ? abs[Math.floor(0.995 * (abs.length - 1))] : 0;
    return { name, u0: g.u0, v0: g.v0, NU: g.NU, NV: g.NV, cs: CS, dev, n, area: n * CS * CS, pctOver: n ? 100 * nOver / n : 0, maxPos, maxNeg, p995, dents };
  }

  function surfaceFromPoints(name, g, ok0) {
    const val = new Float32Array(g.NU * g.NV), ok = new Uint8Array(g.NU * g.NV);
    for (let k = 0; k < val.length; k++) if (g.cnt[k] >= 2 && (!ok0 || ok0[k])) { val[k] = g.sum[k] / g.cnt[k]; ok[k] = 1; }
    return finish(name, g, val, ok);
  }

  function analyze(r) {
    const { W, L, H } = r.local, G = r.geom, n = W.length;
    const lT = G.lTail, lF = G.lFront, wc = G.wcc;
    const fillMax = Math.max(r.rimHeightTail, r.rimHeightFront) + 0.05;
    // --- Piso: a partir del campo de alturas del fondo
    const g = r.grid;
    const floorG = { u0: g.gl0, v0: g.gw0, NU: g.NL, NV: g.NW, cs: g.cs };
    const fval = new Float32Array(g.NL * g.NW), fok = new Uint8Array(g.NL * g.NW);
    // franja de 10 cm alrededor del cajón del gato (su base no es un golpe)
    const nearDead = new Uint8Array(g.NL * g.NW), dr = Math.max(1, Math.round(0.10 / g.cs));
    if (g.dead) for (let il = 0; il < g.NL; il++) for (let iw = 0; iw < g.NW; iw++) if (g.dead[il * g.NW + iw])
      for (let a = -dr; a <= dr; a++) for (let b = -dr; b <= dr; b++) {
        const jl = il + a, jw = iw + b; if (jl >= 0 && jl < g.NL && jw >= 0 && jw < g.NW) nearDead[jl * g.NW + jw] = 1;
      }
    for (let il = 0; il < g.NL; il++) for (let iw = 0; iw < g.NW; iw++) {
      const c = il * g.NW + iw; if (!g.mask[c] || g.filled[c] || nearDead[c]) continue;
      const l = g.gl0 + (il + 0.5) * g.cs, w = g.gw0 + (iw + 0.5) * g.cs;
      // fuera de las esquinas redondeadas: piso "plano" = celdas a < 4 cm del plano del piso y lejos de paredes
      if (Math.min(w - r.wLeft(l), r.wRight(l) - w) < 0.30 || l - lT < 0.30 || lF - l < 0.6 || g.bottom[c] > 0.06) continue;
      const k = iw * g.NL + il; // u = l, v = w
      fval[k] = g.bottom[c]; fok[k] = 1;
    }
    const floor = finish('Piso', floorG, fval, fok);

    // --- Paredes laterales (u = largo, v = altura) y compuerta (u = ancho, v = altura)
    const left = makeGrid(lT, lF, 0, fillMax), right = makeGrid(lT, lF, 0, fillMax);
    const tail = makeGrid(r.wLeft(lT), r.wRight(lT), 0, fillMax);
    for (let i = 0; i < n; i++) {
      const l = L[i], w = W[i], h = H[i];
      if (h < 0.35 || h > r.fillAt(l, w) - 0.04) continue;
      if (l > lT + 0.3 && l < lF - 0.45) { // sin las uniones con compuerta y frente (refuerzos de fábrica)
        const oL = w - r.wLeft(l), oR = r.wRight(l) - w;
        if (oL > -0.1 && oL < 0.3) addPt(left, l, h, oL);
        else if (oR > -0.1 && oR < 0.3) addPt(right, l, h, oR);
      }
      if (l < lT + 0.3 && w > r.wLeft(l) + 0.15 && w < r.wRight(l) - 0.15) addPt(tail, w, h, l - lT);
    }
    const sLeft = surfaceFromPoints('Pared izquierda', left), sRight = surfaceFromPoints('Pared derecha', right);
    const sTail = surfaceFromPoints('Compuerta', tail);
    const surfaces = [floor, sLeft, sRight, sTail];

    // --- Resumen y calificación (indicativa)
    let aTot = 0, aOver = 0, maxAbs = 0;
    for (const s of surfaces) { aTot += s.area; aOver += s.area * s.pctOver / 100; maxAbs = Math.max(maxAbs, s.p995); }
    const dents = surfaces.flatMap(s => s.dents).sort((a, b) => b.depth * Math.sqrt(b.area) - a.depth * Math.sqrt(a.area));
    for (const d of dents) maxAbs = Math.max(maxAbs, d.depth);
    const pct = aTot ? 100 * aOver / aTot : 0;
    const deep = dents.filter(d => d.depth > 0.04).length;
    // Calificación indicativa: Bueno = sin golpes relevantes; Regular = pocos golpes; Con daños = varios o profundos
    const rating = pct < 5 && deep === 0 && dents.length <= 2 ? 'Bueno' : pct < 12 && deep <= 2 && dents.length <= 8 ? 'Regular' : 'Con daños';
    return { surfaces, dents: dents.slice(0, 12), totalDents: dents.length, pctOver: pct, maxAbs, rating,
      thresholds: { area: T_AREA, dent: T_DENT } };
  }

  /** Desviación (m) para cada punto de la vista 3D; NaN si no pertenece a una superficie analizada */
  function pointDeviation(cond, r, L, H, W) {
    const out = new Float32Array(L.length).fill(NaN);
    const get = (s, u, v) => {
      const iu = Math.floor((u - s.u0) / s.cs), iv = Math.floor((v - s.v0) / s.cs);
      if (iu < 0 || iu >= s.NU || iv < 0 || iv >= s.NV) return NaN; return s.dev[iv * s.NU + iu];
    };
    const [floor, left, right, tail] = cond.surfaces, G = r.geom;
    for (let i = 0; i < L.length; i++) {
      const l = L[i], h = H[i], w = W[i];
      let d = NaN;
      if (h < 0.12) d = get(floor, l, w);
      else if (h >= 0.3) {
        if (l < G.lTail + 0.3 && w > r.wLeft(l) + 0.15 && w < r.wRight(l) - 0.15) d = get(tail, w, h);
        if (isNaN(d)) { const oL = w - r.wLeft(l); if (oL > -0.1 && oL < 0.3) d = get(left, l, h); }
        if (isNaN(d)) { const oR = r.wRight(l) - w; if (oR > -0.1 && oR < 0.3) d = get(right, l, h); }
      }
      out[i] = d;
    }
    return out;
  }

  global.EstadoVolco = { analyze, pointDeviation };
})(window);
