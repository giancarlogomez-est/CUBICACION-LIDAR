/* Gráficos 2D (planta, cortes, volumen muerto y mapa de estado del volco).
   ctx: { $, fmt, esc, unit(), fillFor(pct), Visor3D }. S.rec = volco que se está viendo. */
(function (global) {
  'use strict';
  global.Graficos = function (ctx) {
  const { $, fmt, esc, fillFor } = ctx;
  const S = { get rec() { return ctx.unit(); } };
  // ================================================================== dibujos 2D
  function setupCanvas(cv) {
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth;
    if (!cv._h) cv._h = cv.height;
    const h = cv._h; cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + 'px';
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    return { ctx, w, h };
  }
  // Escala de calor amarillo → naranja → rojo (t: 0..1)
  const HEAT = [[255, 236, 110], [255, 152, 32], [196, 24, 24]];
  function heatRGB(t) {
    t = Math.max(0, Math.min(1, t));
    const [a, b, k] = t < 0.5 ? [HEAT[0], HEAT[1], t * 2] : [HEAT[1], HEAT[2], (t - 0.5) * 2];
    return a.map((v, i) => Math.round(v + (b[i] - v) * k));
  }
  function ramp(t) { return `rgb(${heatRGB(t).join(',')})`; }
  function hatch(ctx, color) {
    const p = document.createElement('canvas'); p.width = p.height = 8; const c = p.getContext('2d');
    c.fillStyle = 'rgba(40,50,60,.35)'; c.fillRect(0, 0, 8, 8); c.strokeStyle = color; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, 8); c.lineTo(8, 0); c.stroke();
    return ctx.createPattern(p, 'repeat');
  }
  /** Medidas interiores que salen del escaneo: largo, ancho (entre las dos paredes) y alto (del piso al tope de llenado).
      sec = tres secciones (cerca de la compuerta, mitad, cerca del frente) donde se dibujan las cotas. */
  function dims(rec) {
    const g = rec.grid, G = rec.geom, len = G.lFront - G.lTail, rows = [];
    for (let il = 0; il < g.NL; il++) {
      const l = g.gl0 + (il + 0.5) * g.cs; if (l < G.lTail || l > G.lFront) continue;
      const v = []; for (let iw = 0; iw < g.NW; iw++) { const c = il * g.NW + iw; if (g.mask[c] && !g.dead[c] && !g.filled[c] && g.depth[c] > 0.05) v.push(g.depth[c]); }
      v.sort((a, b) => a - b);
      rows.push({ l, w: rec.wRight(l) - rec.wLeft(l), h: v.length >= 5 ? v[v.length >> 1] : NaN });
    }
    const st = a => { a = a.filter(isFinite); return a.length ? { avg: a.reduce((t, x) => t + x, 0) / a.length, min: Math.min(...a), max: Math.max(...a) } : { avg: NaN, min: NaN, max: NaN }; };
    const hs = rows.map(r => r.h).filter(isFinite).sort((a, b) => a - b), cut = Math.floor(hs.length * 0.05);
    const near = l => { let b = null; for (const r of rows) if (isFinite(r.h) && (!b || Math.abs(r.l - l) < Math.abs(b.l - l))) b = r; return b ? b.h : NaN; };
    const sec = [0.12, 0.5, 0.80].map(f => { const l = G.lTail + f * len; return { l, w: rec.wRight(l) - rec.wLeft(l), h: near(l) }; });
    return { len, w: st(rows.map(r => r.w)), h: st(hs.slice(cut, hs.length - cut)), sec, rim: ((rec.opts && rec.opts.planeMode) || 'rim') !== 'custom' };
  }
  function drawPlan() {
    const rec = S.rec, cv = $('cvPlan'), { ctx, w, h } = setupCanvas(cv);
    const g = rec.grid, pad = 26, G = rec.geom;
    const sc = Math.min((w - 2 * pad) / (g.NL * g.cs), (h - pad - 46) / (g.NW * g.cs));
    const ox = pad, oy = pad, px = g.cs * sc + 0.6;
    let maxD = 0; for (let c = 0; c < g.depth.length; c++) if (g.mask[c] && g.depth[c] > maxD) maxD = g.depth[c];
    const hp = hatch(ctx, '#263238');
    for (let il = 0; il < g.NL; il++) for (let iw = 0; iw < g.NW; iw++) {
      const c = il * g.NW + iw, x = ox + il * g.cs * sc, y = oy + iw * g.cs * sc;
      if (!g.mask[c] && !g.dead[c]) continue;
      if (g.mask[c]) { ctx.fillStyle = g.filled[c] ? '#b9bec5' : ramp(g.depth[c] / maxD); ctx.fillRect(x, y, px, px); }
      if (g.dead[c]) { ctx.fillStyle = hp; ctx.fillRect(x, y, px, px); }
    }
    const X = l => ox + (l - g.gl0) * sc, Y = wv => oy + (wv - g.gw0) * sc;
    ctx.strokeStyle = '#2f9a41'; ctx.lineWidth = 1.5; ctx.beginPath();
    ctx.moveTo(X(G.lTail), Y(rec.wLeft(G.lTail))); ctx.lineTo(X(G.lFront), Y(rec.wLeft(G.lFront)));
    ctx.lineTo(X(G.lFront), Y(rec.wRight(G.lFront))); ctx.lineTo(X(G.lTail), Y(rec.wRight(G.lTail))); ctx.closePath(); ctx.stroke();
    ctx.fillStyle = '#1b2420'; ctx.font = '600 11px Segoe UI';
    ctx.fillText('COMPUERTA', X(G.lTail), oy - 8); ctx.textAlign = 'right'; ctx.fillText('FRENTE (cabina)', X(G.lFront), oy - 8);
    ctx.textAlign = 'left'; ctx.fillText('Izquierda', X(G.lTail) + 4, Y(rec.wLeft(G.lTail)) + 12);
    ctx.fillText('Derecha', X(G.lTail) + 4, Y(rec.wRight(G.lTail)) - 4);
    ctx.textAlign = 'center'; ctx.fillText(`profundidad máx. ${fmt(maxD)} m`, (X(G.lTail) + X(G.lFront)) / 2, oy - 8); ctx.textAlign = 'left';
    // cotas medidas en el escaneo: ancho entre paredes en tres secciones y largo interior
    const D = dims(rec);
    for (const q of D.sec) arrowDim(ctx, X(q.l), Y(rec.wLeft(q.l)) + 1, X(q.l), Y(rec.wRight(q.l)) - 1, fmt(q.w) + ' m', 'v');
    const yb = Math.max(Y(rec.wRight(G.lTail)), Y(rec.wRight(G.lFront))) + 13;
    ctx.strokeStyle = '#1b2420'; ctx.lineWidth = 0.7; ctx.beginPath(); for (const l of [G.lTail, G.lFront]) { ctx.moveTo(X(l), Y(rec.wRight(l)) + 2); ctx.lineTo(X(l), yb + 4); } ctx.stroke();
    arrowDim(ctx, X(G.lTail), yb, X(G.lFront), yb, `Largo ${fmt(D.len)} m`);
  }
  function sectionPlot(cv, xs, ys, xr, yr, fillLine, extra) {
    const { ctx, w, h } = setupCanvas(cv), pad = 28;
    const sc = Math.min((w - 2 * pad) / (xr[1] - xr[0]), (h - 2 * pad) / (yr[1] - yr[0]));
    const X = x => pad + (x - xr[0]) * sc, Y = y => h - pad - (y - yr[0]) * sc;
    ctx.strokeStyle = '#eef0ef'; ctx.lineWidth = 1; ctx.fillStyle = '#8a948e'; ctx.font = '11px Segoe UI';
    for (let y = Math.ceil(yr[0] * 2) / 2; y <= yr[1]; y += 0.5) { ctx.beginPath(); ctx.moveTo(pad, Y(y)); ctx.lineTo(w - pad, Y(y)); ctx.stroke(); ctx.fillText(y.toFixed(1), 2, Y(y) + 4); }
    for (let x = Math.ceil(xr[0] * 2) / 2; x <= xr[1]; x += 0.5) { ctx.beginPath(); ctx.moveTo(X(x), pad); ctx.lineTo(X(x), h - pad); ctx.stroke(); }
    if (fillLine && fillLine.top.length) {
      ctx.fillStyle = 'rgba(31,111,235,0.16)'; ctx.beginPath();
      fillLine.top.forEach(([x, y], i) => i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y)));
      for (let i = fillLine.bottom.length - 1; i >= 0; i--) ctx.lineTo(X(fillLine.bottom[i][0]), Y(fillLine.bottom[i][1]));
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(55,62,58,0.6)';
    for (let i = 0; i < xs.length; i++) ctx.fillRect(X(xs[i]) - 0.6, Y(ys[i]) - 0.6, 1.3, 1.3);
    if (fillLine && fillLine.top.length) {
      ctx.strokeStyle = '#1f6feb'; ctx.lineWidth = 2; ctx.beginPath();
      fillLine.top.forEach(([x, y], i) => i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))); ctx.stroke();
    }
    if (extra) extra(ctx, X, Y);
  }
  function drawLong() {
    const rec = S.rec, { L, H, W } = rec.view, G = rec.geom, xs = [], ys = [];
    for (let i = 0; i < W.length; i++) if (Math.abs(W[i] - G.wcc) < 0.06) { xs.push(L[i]); ys.push(H[i]); }
    const g = rec.grid, iw = Math.floor((G.wcc - g.gw0) / g.cs), top = [], bottom = [];
    for (let il = 0; il < g.NL; il++) { const c = il * g.NW + iw; if (!g.mask[c]) continue; const l = g.gl0 + (il + 0.5) * g.cs; top.push([l, g.top[c]]); bottom.push([l, g.bottom[c]]); }
    let maxH = 0; for (const y of ys) maxH = Math.max(maxH, y);
    const DM = dims(rec), topAt = l => { let b = null; for (const q of top) if (!b || Math.abs(q[0] - l) < Math.abs(b[0] - l)) b = q; return b ? b[1] : 0; };
    sectionPlot($('cvLong'), xs, ys, [G.lTail - 0.3, G.lFront + 0.35], [-0.2, Math.min(maxH, 3) + 0.15], { top, bottom }, (ctx, X, Y) => {
      for (const q of DM.sec) if (isFinite(q.h)) { const t = topAt(q.l); arrowDim(ctx, X(q.l), Y(t - q.h) - 1, X(q.l), Y(t) + 1, fmt(q.h) + ' m', 'v'); }
      arrowDim(ctx, X(G.lTail), Y(-0.11), X(G.lFront), Y(-0.11), `Largo ${fmt(DM.len)} m`);
      ctx.fillStyle = '#c62828';
      rec.rim.L.forEach((l, i) => { ctx.globalAlpha = rec.rim.inliers.includes(i) ? 1 : 0.3; ctx.fillRect(X(l) - 2, Y(rec.rim.H[i]) - 2, 4, 4); });
      ctx.globalAlpha = 1;
      const D = Visor3D.deadShapeOf(rec);
      if (D) { // perfil de la cuña del cajón (aunque el corte central no lo atraviese, se muestra su forma)
        const lt = Math.min(D.lFront, D.a + D.b * D.hTop);
        ctx.fillStyle = hatch(ctx, '#263238'); ctx.strokeStyle = '#c62828'; ctx.lineWidth = 1.5; ctx.beginPath();
        ctx.moveTo(X(D.a), Y(0)); ctx.lineTo(X(D.lFront), Y(0)); ctx.lineTo(X(D.lFront), Y(D.hTop)); ctx.lineTo(X(lt), Y(D.hTop)); ctx.closePath();
        ctx.fill(); ctx.stroke();
      }
    });
  }
  function drawCross() {
    const rec = S.rec, { L, H, W } = rec.view, G = rec.geom, lMid = (G.lTail + G.lFront) / 2, xs = [], ys = [];
    for (let i = 0; i < W.length; i++) if (Math.abs(L[i] - lMid) < 0.06) { xs.push(W[i]); ys.push(H[i]); }
    const g = rec.grid, il = Math.floor((lMid - g.gl0) / g.cs), top = [], bottom = [];
    for (let iw = 0; iw < g.NW; iw++) { const c = il * g.NW + iw; if (!g.mask[c]) continue; const wv = g.gw0 + (iw + 0.5) * g.cs; top.push([wv, g.top[c]]); bottom.push([wv, g.bottom[c]]); }
    let maxH = 0; for (const y of ys) maxH = Math.max(maxH, y);
    const q = dims(rec).sec[1], tc = top.length ? top[top.length >> 1][1] : 0;
    sectionPlot($('cvCross'), xs, ys, [G.wMin - 0.35, G.wMax + 0.35], [-0.2, Math.min(maxH, 3) + 0.15], { top, bottom }, (ctx, X, Y) => {
      const a = rec.wLeft(lMid), b = rec.wRight(lMid), wx = a + 0.72 * (b - a);
      arrowDim(ctx, X(a) + 1, Y(tc * 0.45), X(b) - 1, Y(tc * 0.45), `Ancho ${fmt(q.w)} m`, 'up');
      if (isFinite(q.h)) arrowDim(ctx, X(wx), Y(tc - q.h) - 1, X(wx), Y(tc) + 1, fmt(q.h) + ' m', 'v');
    });
  }
  // ------------------------------------------------------------------ gráfico del volumen muerto
  let deadCurveCache = null;
  function deadCurve() {   // volumen muerto descontado para cada % de llenado (0..100, cada 5 %)
    if (deadCurveCache && deadCurveCache.rec === S.rec) return deadCurveCache.pts;
    const pts = []; for (let p = 0; p <= 100; p += 5) pts.push([p, fillFor(p).dead]);
    deadCurveCache = { rec: S.rec, pts }; return pts;
  }
  function arrowDim(ctx, x1, y1, x2, y2, text, side) {
    ctx.save(); ctx.strokeStyle = '#1b2420'; ctx.fillStyle = '#1b2420'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    const ah = (x, y, ang) => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 6 * Math.cos(ang - 0.4), y - 6 * Math.sin(ang - 0.4)); ctx.lineTo(x - 6 * Math.cos(ang + 0.4), y - 6 * Math.sin(ang + 0.4)); ctx.closePath(); ctx.fill(); };
    const ang = Math.atan2(y2 - y1, x2 - x1); ah(x2, y2, ang); ah(x1, y1, ang + Math.PI);
    ctx.font = '700 11.5px Segoe UI'; ctx.textAlign = 'center';
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3.5; ctx.lineJoin = 'round';      // halo blanco: la cota se lee sobre cualquier fondo
    const put = (x, y) => { ctx.strokeText(text, x, y); ctx.fillText(text, x, y); };
    if (side === 'v') { ctx.translate(mx + 12, my); ctx.rotate(-Math.PI / 2); put(0, 0); }
    else put(mx, my + (side === 'up' ? -5 : 14));
    ctx.restore();
  }
  function drawDead() {
    if (!S.rec) return;
    const rec = S.rec, cv = $('cvDead'), { ctx, w, h } = setupCanvas(cv), D = Visor3D.deadShapeOf(rec);
    ctx.font = '13px Segoe UI'; ctx.fillStyle = '#64706a';
    if (!D) { ctx.fillText('No se detectó cajón del gato hidráulico en este escaneo (sin volumen muerto).', 16, 30); return; }
    const F = rec.fill || fillFor(100), full = F.pct >= 99.95;
    const hRim = D.hRim != null ? D.hRim : D.hTop;
    const hL = Math.max(0, Math.min(D.hTop, hRim - (full ? 0 : F.toRim)));       // nivel del material en el cajón
    const faceAt = hh => Math.min(D.lFront, D.a + D.b * hh);
    const total = -(rec.summary.breakdown.dead || 0);
    const W1 = w * 0.40, W2 = w * 0.20, top = 30, bot = h - 34;
    ctx.font = '700 12px Segoe UI'; ctx.fillStyle = '#1b2420';
    ctx.fillText('Perfil lateral (corte por el cajón)', 12, 16); ctx.fillText('Vista frontal', W1 + 12, 16); ctx.fillText('Volumen muerto descontado vs. % de llenado', W1 + W2 + 16, 16);

    // --- 1. perfil lateral con puntos LiDAR reales
    const x0 = D.a - 0.45, x1 = D.lFront + 0.32, yMax = D.hTop + 0.22;
    const sc = Math.min((W1 - 30) / (x1 - x0), (bot - top - 10) / (yMax + 0.05));
    const ox = 12 + ((W1 - 24) - (x1 - x0) * sc) / 2;
    const X = l => ox + (l - x0) * sc, Y = hh => bot - hh * sc;
    const { L, H, W } = rec.view;
    ctx.fillStyle = 'rgba(70,78,74,0.35)';
    for (let i = 0; i < L.length; i += 2) if (W[i] > D.w0 + 0.03 && W[i] < D.w1 - 0.03 && L[i] > x0 && L[i] < x1 && H[i] < yMax) ctx.fillRect(X(L[i]) - 0.6, Y(H[i]) - 0.6, 1.2, 1.2);
    const poly = (t, fill, stroke) => {
      ctx.beginPath(); ctx.moveTo(X(Math.min(D.a, D.lFront)), Y(0)); ctx.lineTo(X(D.lFront), Y(0)); ctx.lineTo(X(D.lFront), Y(t)); ctx.lineTo(X(faceAt(t)), Y(t)); ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
    };
    poly(D.hTop, 'rgba(229,57,53,0.12)', '#e53935');
    poly(hL, 'rgba(198,24,24,0.55)', null);
    ctx.strokeStyle = '#263238'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(X(D.lFront), Y(0)); ctx.lineTo(X(D.lFront), Y(yMax - 0.05)); ctx.stroke();
    ctx.strokeStyle = '#263238'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(X(x0), Y(0)); ctx.lineTo(X(D.lFront), Y(0)); ctx.stroke();
    ctx.setLineDash([6, 4]); ctx.strokeStyle = '#b07a2e'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(X(x0), Y(hL)); ctx.lineTo(X(D.lFront), Y(hL)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#8a5a14'; ctx.font = '600 11px Segoe UI'; ctx.fillText(`nivel ${fmt(F.pct, 0)} %`, X(x0) + 2, Y(hL) - 4);
    ctx.fillStyle = '#263238'; ctx.font = '600 10.5px Segoe UI'; ctx.textAlign = 'center';
    ctx.fillText('pared del frente', X(D.lFront), Y(yMax) - 2); ctx.textAlign = 'left';
    arrowDim(ctx, X(D.a), Y(0) + 14, X(D.lFront), Y(0) + 14, `base ${fmt(D.lFront - D.a)} m`, 'down');
    arrowDim(ctx, X(faceAt(D.hTop)), Y(D.hTop) - 10, X(D.lFront), Y(D.hTop) - 10, `arriba ${fmt(D.lFront - faceAt(D.hTop))} m`, 'up');
    arrowDim(ctx, X(D.lFront) + 16, Y(0), X(D.lFront) + 16, Y(D.hTop), `alto ${fmt(D.hTop)} m`, 'v');
    const angDeg = Math.atan2(1, Math.max(1e-6, D.b)) * 180 / Math.PI;
    ctx.fillStyle = '#c62828'; ctx.font = '700 11px Segoe UI'; ctx.textAlign = 'right';
    ctx.fillText(`cara inclinada ${fmt(angDeg, 0)}°`, X(faceAt(D.hTop * 0.55)) - 8, Y(D.hTop * 0.55)); ctx.textAlign = 'left';

    // --- 2. vista frontal (ancho)
    const fw = D.w1 - D.w0, sc2 = Math.min((W2 - 40) / (fw + 0.3), (bot - top) / (yMax + 0.08));
    const fx0 = W1 + (W2 - fw * sc2) / 2, FX = ww => fx0 + (ww - D.w0) * sc2, FY = hh => bot - hh * sc2;
    ctx.fillStyle = 'rgba(229,57,53,0.12)'; ctx.fillRect(FX(D.w0), FY(D.hTop), fw * sc2, D.hTop * sc2);
    ctx.fillStyle = 'rgba(198,24,24,0.55)'; ctx.fillRect(FX(D.w0), FY(hL), fw * sc2, hL * sc2);
    ctx.strokeStyle = '#e53935'; ctx.lineWidth = 2; ctx.strokeRect(FX(D.w0), FY(D.hTop), fw * sc2, D.hTop * sc2);
    ctx.strokeStyle = '#263238'; ctx.beginPath(); ctx.moveTo(W1 + 8, FY(0)); ctx.lineTo(W1 + W2 - 8, FY(0)); ctx.stroke();
    arrowDim(ctx, FX(D.w0), FY(0) + 14, FX(D.w1), FY(0) + 14, `ancho ${fmt(fw)} m`, 'down');

    // --- 3. curva volumen muerto vs % de llenado
    const pts = deadCurve(), gx0 = W1 + W2 + 46, gx1 = w - 14, gy0 = top + 8, gy1 = bot;
    const vmax = Math.max(0.05, total, ...pts.map(p => p[1])) * 1.15;
    const GX = p => gx0 + p / 100 * (gx1 - gx0), GY = v => gy1 - v / vmax * (gy1 - gy0);
    ctx.strokeStyle = '#e8ece9'; ctx.lineWidth = 1; ctx.fillStyle = '#8a948e'; ctx.font = '11px Segoe UI'; ctx.textAlign = 'right';
    for (let k = 0; k <= 4; k++) { const v = vmax * k / 4; ctx.beginPath(); ctx.moveTo(gx0, GY(v)); ctx.lineTo(gx1, GY(v)); ctx.stroke(); ctx.fillText(fmt(v), gx0 - 4, GY(v) + 4); }
    ctx.textAlign = 'center';
    for (const p of [0, 25, 50, 75, 100]) ctx.fillText(p + ' %', GX(p), gy1 + 14);
    ctx.save(); ctx.translate(gx0 - 36, (gy0 + gy1) / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('m³', 0, 0); ctx.restore();
    ctx.fillStyle = 'rgba(198,24,24,0.12)'; ctx.beginPath(); ctx.moveTo(GX(0), GY(0)); pts.forEach(([p, v]) => ctx.lineTo(GX(p), GY(v))); ctx.lineTo(GX(100), GY(0)); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#c62828'; ctx.lineWidth = 2.2; ctx.beginPath(); pts.forEach(([p, v], i) => i ? ctx.lineTo(GX(p), GY(v)) : ctx.moveTo(GX(p), GY(v))); ctx.stroke();
    const cx = GX(F.pct), cy = GY(F.dead || 0);
    ctx.setLineDash([4, 3]); ctx.strokeStyle = '#b07a2e'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(cx, gy1); ctx.lineTo(cx, cy); ctx.lineTo(gx0, cy); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#b07a2e'; ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1b2420'; ctx.font = '700 12px Segoe UI'; ctx.textAlign = cx > (gx0 + gx1) / 2 ? 'right' : 'left';
    ctx.fillText(`− ${fmt(F.dead || 0)} m³ al ${fmt(F.pct, 0)} %`, cx + (ctx.textAlign === 'right' ? -8 : 8), cy - 8);
    ctx.textAlign = 'left'; ctx.font = '12px Segoe UI'; ctx.fillStyle = '#64706a';
    ctx.fillText(`Volumen muerto total del cajón: ${fmt(total)} m³`, gx0, h - 6);
    ctx.textAlign = 'left';
  }
  window.addEventListener('resize', () => { if (S.rec && S.rec.fill && S.rec.fill.volume != null) { drawPlan(); drawLong(); drawCross(); drawDead(); drawCondition(); } });

  // ================================================================== estado del volco
  // Deformación por magnitud: gris claro (< 0,5 cm) → amarillo (leve) → rojo (≥ 3 cm)
  function devColor(d) {
    if (isNaN(d)) return null;
    const a = Math.abs(d);
    if (a < 0.005) return 'rgb(228,230,228)';
    const t = Math.min(1, (a - 0.005) / 0.025), base = [228, 230, 228], to = heatRGB(t), k = Math.min(1, (a - 0.005) / 0.006);
    return `rgb(${base.map((v, i) => Math.round(v + (to[i] - v) * k)).join(',')})`;
  }
  function renderCondition() {
    const c = S.rec.condition;
    const cls = c.rating === 'Con daños' ? 'daños' : c.rating;
    $('condRating').className = 'rating ' + cls;
    $('condRating').innerHTML = `<div><small>Calificación</small>${esc(c.rating)}</div>`;
    const [floor, left, right, tail] = c.surfaces;
    $('condStats').innerHTML = [
      [`${fmt(c.pctOver, 1)} %`, 'área deformada > 1,5 cm'], [`${fmt(c.maxAbs * 100, 1)} cm`, 'deformación máxima'],
      [`${c.totalDents}`, 'golpes detectados (> 2 cm)'], [`${fmt(floor.pctOver, 1)} % / ${fmt(Math.max(left.pctOver, right.pctOver), 1)} %`, 'piso / paredes'],
    ].map(([b, s]) => `<div><b>${b}</b><span>${s}</span></div>`).join('');
    drawCondition();
    const G = S.rec.geom;
    const loc = d => d.surface === 'Piso' ? `a ${fmt(d.u - G.lTail)} m de la compuerta, ${fmt(d.v - S.rec.wLeft(d.u))} m de la pared izq.`
      : d.surface === 'Compuerta' ? `${fmt(d.u - S.rec.wLeft(G.lTail))} m desde la izquierda, a ${fmt(d.v)} m de altura`
        : `a ${fmt(d.u - G.lTail)} m de la compuerta, a ${fmt(d.v)} m de altura`;
    $('dentTable').innerHTML = c.dents.length
      ? `<thead><tr><th>#</th><th>Superficie</th><th>Tipo</th><th class="num">Profundidad</th><th class="num">Área</th><th>Ubicación</th></tr></thead><tbody>` +
      c.dents.map((d, i) => `<tr><td><b>${i + 1}</b></td><td>${d.surface}</td><td>${d.sign > 0 ? '<span style="color:#c62828">Hundimiento hacia afuera</span>' : '<span style="color:#1f5fd6">Abolladura / bulto hacia adentro</span>'}</td>
        <td class="num">${fmt(d.depth * 100, 1)} cm</td><td class="num">${fmt(d.area * 10000, 0)} cm²</td><td>${loc(d)}</td></tr>`).join('') + '</tbody>'
      : '<tbody><tr><td style="color:var(--muted)">No se detectaron golpes mayores a 2 cm.</td></tr></tbody>';
  }
  function drawCondition() {
    if (!S.rec) return;
    const cv = $('cvCond'), { ctx, w, h } = setupCanvas(cv), c = S.rec.condition, G = S.rec.geom;
    const [floor, left, right, tail] = c.surfaces;
    const wallH = Math.max(left.NV, right.NV) * left.cs, tailH = tail.NV * tail.cs;
    const floorW = floor.NV * floor.cs, len = G.lFront - G.lTail;
    const pad = 24, sc = Math.min((w - 2 * pad) / (tailH + len + 0.1), (h - 2 * pad) / (2 * wallH + floorW));
    const ox = pad + tailH * sc + ((w - 2 * pad) - (tailH + len) * sc) / 2, oy = pad + wallH * sc;
    const fy0 = oy, fy1 = oy + floorW * sc, px = floor.cs * sc + 0.5;
    const X = l => ox + (l - G.lTail) * sc;
    const cell = (x, y, d) => { const col = devColor(d); if (col) { ctx.fillStyle = col; ctx.fillRect(x, y, px, px); } };
    // contornos de fondo
    ctx.fillStyle = '#f0f2f1';
    ctx.fillRect(X(G.lTail), fy0 - wallH * sc, len * sc, wallH * sc); ctx.fillRect(X(G.lTail), fy0, len * sc, floorW * sc);
    ctx.fillRect(X(G.lTail), fy1, len * sc, wallH * sc); ctx.fillRect(X(G.lTail) - tailH * sc, fy0, tailH * sc, floorW * sc);
    // piso (u = l, v = w)
    for (let v = 0; v < floor.NV; v++) for (let u = 0; u < floor.NU; u++) cell(X(floor.u0 + u * floor.cs), fy0 + (floor.v0 + v * floor.cs - floor.v0) * sc, floor.dev[v * floor.NU + u]);
    // pared izquierda: arriba del piso, altura hacia arriba
    for (let v = 0; v < left.NV; v++) for (let u = 0; u < left.NU; u++) cell(X(left.u0 + u * left.cs), fy0 - (v + 1) * left.cs * sc, left.dev[v * left.NU + u]);
    // pared derecha: abajo del piso, altura hacia abajo
    for (let v = 0; v < right.NV; v++) for (let u = 0; u < right.NU; u++) cell(X(right.u0 + u * right.cs), fy1 + v * right.cs * sc, right.dev[v * right.NU + u]);
    // compuerta: a la izquierda del piso, altura hacia la izquierda, ancho = vertical
    for (let v = 0; v < tail.NV; v++) for (let u = 0; u < tail.NU; u++) cell(X(G.lTail) - (v + 1) * tail.cs * sc, fy0 + (tail.u0 + u * tail.cs - floor.v0) * sc, tail.dev[v * tail.NU + u]);
    // rótulos
    ctx.fillStyle = '#1b2420'; ctx.font = '600 12px Segoe UI';
    ctx.fillText('PARED IZQUIERDA', X(G.lTail) + 6, fy0 - wallH * sc + 14);
    ctx.fillText('PISO', X(G.lTail) + 6, fy0 + 14);
    ctx.fillText('PARED DERECHA', X(G.lTail) + 6, fy1 + wallH * sc - 6);
    ctx.save(); ctx.translate(X(G.lTail) - tailH * sc + 12, fy1 - 6); ctx.rotate(-Math.PI / 2); ctx.fillText('COMPUERTA', 0, 0); ctx.restore();
    ctx.textAlign = 'right'; ctx.fillText('FRENTE →', X(G.lFront) - 4, fy0 + 14); ctx.textAlign = 'left';
    // marcas de golpes
    const posOf = d => {
      if (d.surface === 'Piso') return [X(d.u), fy0 + (d.v - floor.v0) * sc];
      if (d.surface === 'Pared izquierda') return [X(d.u), fy0 - d.v * sc];
      if (d.surface === 'Pared derecha') return [X(d.u), fy1 + d.v * sc];
      return [X(G.lTail) - d.v * sc, fy0 + (d.u - floor.v0) * sc];
    };
    c.dents.forEach((d, i) => {
      const [x, y] = posOf(d), r = Math.max(9, Math.sqrt(d.area) * sc * 0.7);
      ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#111'; ctx.font = '700 11px Segoe UI'; ctx.textAlign = 'center'; ctx.fillText(String(i + 1), x, y - r - 3); ctx.textAlign = 'left';
    });
  }
  return { setupCanvas, heatRGB, dims, drawPlan, drawLong, drawCross, drawDead, renderCondition, drawCondition };
  };
})(window);
