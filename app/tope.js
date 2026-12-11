/* =========================================================================
   Tope máximo de llenado: editor del perfil lateral.
   El tope es la superficie hasta donde se llena el volco. Por defecto es el
   plano del borde de las paredes; aquí se puede reemplazar por una línea
   quebrada (distancia desde la compuerta → altura sobre el piso), recta de
   lado a lado, para volcos con realces irregulares o con piezas que unen la
   compuerta con el realce lateral.
   ctx: { $, fmt, setupCanvas, unit(), canEdit(), limitTail(), apply(nodes|null), preview(nodes|null) }
   ========================================================================= */
(function (global) {
  'use strict';
  global.TopeEditor = function (ctx) {
    const { $, fmt, setupCanvas } = ctx;
    const C_LEFT = '#1565c0', C_RIGHT = '#ef6c00', C_NOW = '#1f6feb', C_EDIT = '#2f9a41', C_END = '#7b1fa2';
    let nodes = null;       // puntos en edición [[d, h], …] (null = no se está editando)
    let dirty = false;      // hay cambios sin aplicar
    let forUnit = null;     // volco al que pertenece la edición
    let drag = -1, plot = null;

    const isCustom = u => u.opts.planeMode === 'custom' && Array.isArray(u.opts.topNodes) && u.opts.topNodes.length > 0;
    const lenOf = u => u.geom.lMax - u.geom.lMin;
    const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;
    const copy = list => list.map(n => [n[0], n[1]]);

    /** Tope aplicado, muestreado a lo largo del centro del volco: [[d, h], …] */
    function appliedLine(u) {
      const g = u.grid, G = u.geom, iw = Math.max(0, Math.min(g.NW - 1, Math.floor((G.wcc - g.gw0) / g.cs))), out = [];
      for (let il = 0; il < g.NL; il++) { const c = il * g.NW + iw; if (g.mask[c]) out.push([g.gl0 + (il + 0.5) * g.cs - G.lMin, g.fillTop[c]]); }
      return out;
    }
    /** Dos puntos (compuerta y frente) sobre el tope aplicado: punto de partida para dibujar a mano */
    function fromCurrent(u) {
      if (isCustom(u)) return copy(u.opts.topNodes);
      const a = appliedLine(u); if (a.length < 2) return [[0, r3(u.summary.depthCenter)], [r2(lenOf(u)), r3(u.summary.depthCenter)]];
      const p = a[0], q = a[a.length - 1], m = (q[1] - p[1]) / (q[0] - p[0]), len = lenOf(u);
      return [[0, r3(p[1] - m * p[0])], [r2(len), r3(q[1] + m * (len - q[0]))]];
    }
    /** Línea quebrada que sigue el borde detectado de las paredes (el más bajo de los dos lados en cada tramo) */
    function fromRim(u) {
      const R = u.rim, G = u.geom, len = lenOf(u), bins = new Map();
      R.L.forEach((l, i) => {
        const k = Math.floor((l - G.lMin) / 0.1), s = R.W[i] < G.wcc ? 0 : 1;
        const b = bins.get(k) || bins.set(k, [NaN, NaN]).get(k); b[s] = R.H[i];
      });
      let pts = [...bins.keys()].sort((a, b) => a - b).map(k => {
        const [a, b] = bins.get(k); return [(k + 0.5) * 0.1, isNaN(a) ? b : isNaN(b) ? a : Math.min(a, b)];
      }).filter(p => isFinite(p[1]));
      // el último medio metro no cuenta: ahí las muestras de las paredes toman la pared del frente, que siempre es más alta
      const body = pts.filter(p => p[0] <= len - 0.5); if (body.length >= 3) pts = body;
      if (pts.length < 3) return fromCurrent(u);
      // filtro de mediana (5 tramos): quita picos de objetos sueltos sobre el borde, conserva rampas y escalones
      const hs = pts.map(p => p[1]);
      pts = pts.map((p, i) => { const w = hs.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b); return [p[0], w[w.length >> 1]]; });
      // simplificación (Douglas-Peucker): como máximo ~10 puntos
      const dp = (a, eps) => {
        if (a.length < 3) return a;
        const [x0, y0] = a[0], [x1, y1] = a[a.length - 1]; let best = 0, bi = -1;
        for (let i = 1; i < a.length - 1; i++) { const d = Math.abs(a[i][1] - (y0 + (y1 - y0) * (a[i][0] - x0) / (x1 - x0))); if (d > best) { best = d; bi = i; } }
        return best <= eps ? [a[0], a[a.length - 1]] : dp(a.slice(0, bi + 1), eps).slice(0, -1).concat(dp(a.slice(bi), eps));
      };
      let eps = 0.02, out = dp(pts, eps);
      while (out.length > 10 && eps < 0.2) { eps *= 1.5; out = dp(pts, eps); }
      out = out.map(p => [r2(p[0]), r3(p[1])]);
      out[0][0] = 0; out[out.length - 1][0] = r2(len);
      // compuerta más baja que el borde y criterio "limitar a la compuerta": el tope baja hasta ella
      if (ctx.limitTail() && isFinite(G.tailTop) && G.tailTop < out[0][1] - 0.01) {
        const h0 = out[0][1]; out[0][1] = r3(G.tailTop);
        if (out[1][0] > 0.4) out.splice(1, 0, [0.3, h0]);
      }
      return out;
    }
    /** Capacidad aproximada con el tope en edición (la definitiva sale al recalcular) */
    function estimate(u) {
      const g = u.grid, G = u.geom, A2 = g.cs * g.cs; let v = 0;
      for (let il = 0; il < g.NL; il++) {
        const nt = Cubicaje.topProfile(nodes, g.gl0 + (il + 0.5) * g.cs - G.lMin);
        for (let iw = 0; iw < g.NW; iw++) {
          const c = il * g.NW + iw; if (!g.mask[c]) continue;
          const t = g.top[c] < g.fillTop[c] - 1e-4 ? Math.min(g.top[c], nt) : nt, d = t - g.bottom[c];
          if (d > 0) v += d * A2;
        }
      }
      return v;
    }

    function modeText(u) {
      const o = u.opts;
      return isCustom(u) ? `Tope personalizado · ${o.topNodes.length} punto${o.topNodes.length === 1 ? '' : 's'}`
        : o.planeMode === 'level' ? 'Horizontal (nivel de agua)' + (o.limitTailgate ? ' · limitado a la compuerta' : '')
        : 'Automático: borde de las paredes' + (o.limitTailgate ? ' · limitado a la compuerta' : '');
    }

    function sync(u) {
      const can = ctx.canEdit(), editing = !!nodes && (dirty || !isCustom(u));
      $('topeMode').textContent = modeText(u) + (dirty ? ' — cambios sin aplicar' : '');
      $('topeMode').classList.toggle('dirty', dirty);
      $('btnTopeRim').disabled = !can; $('btnTopeEdit').disabled = !can;
      $('btnTopeAuto').disabled = !can || !isCustom(u);
      $('btnTopeApply').disabled = !can || !dirty || !nodes;
      $('btnTopeCancel').classList.toggle('hidden', !editing);
      $('btnTopeApply').classList.toggle('hidden', !editing);
      $('topeEst').textContent = dirty && nodes ? `Capacidad estimada ≈ ${fmt(estimate(u))} m³ (ahora ${fmt(u.summary.volume)} m³)` : '';
      $('topeHelp').innerHTML = !can
        ? 'Registro guardado: para cambiar el tope vuelve a cargar la carpeta del escaneo. Línea azul = tope con el que se cubicó.'
        : nodes
          ? '<b>Arrastra los puntos</b> hasta donde realmente se puede llenar. Clic sobre la línea: agrega un punto · doble clic en un punto: lo quita. Los puntos se pegan al borde detectado si pasan cerca. El modelo 3D muestra en verde el tope que estás dibujando. Luego pulsa <b>Aplicar y recalcular</b>.'
          : 'Vista lateral del volco. Línea azul = tope actual de llenado (también se ve en el modelo 3D). Si el volco tiene realces irregulares, usa <b>Seguir el borde detectado</b> o <b>Dibujar a mano</b> para crear el tope.';
    }

    function renderTable() {
      const tb = $('topeTbl');
      if (!nodes) { tb.innerHTML = ''; return; }
      const can = ctx.canEdit() ? '' : ' disabled';
      tb.innerHTML = '<tr><th>Punto</th><th>Distancia desde la compuerta (m)</th><th>Altura sobre el piso (m)</th><th></th></tr>' +
        nodes.map((n, i) => `<tr><td>${i + 1}</td><td><input type="number" step="0.05" min="0" data-i="${i}" data-k="0" value="${n[0].toFixed(2)}"${can}></td>
          <td><input type="number" step="0.01" min="0.1" data-i="${i}" data-k="1" value="${n[1].toFixed(3)}"${can}></td>
          <td><button class="small" data-del="${i}" title="Quitar punto"${can}${nodes.length < 2 ? ' disabled' : ''}>×</button></td></tr>`).join('') +
        `<tr><td colspan="4"><button class="small" id="btnTopeAdd"${can}>+ Agregar punto</button></td></tr>`;
      tb.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => {
        const v = parseFloat(inp.value), u = ctx.unit(); if (!isFinite(v)) { renderTable(); return; }
        const n = nodes[+inp.dataset.i];
        if (+inp.dataset.k === 0) n[0] = r2(Math.max(0, Math.min(lenOf(u), v))); else n[1] = r3(Math.max(0.1, Math.min(4, v)));
        nodes.sort((a, b) => a[0] - b[0]); touch();
      }));
      tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { nodes.splice(+b.dataset.del, 1); touch(); }));
      const add = $('btnTopeAdd');
      if (add) add.addEventListener('click', () => {      // en la mitad del tramo más largo
        const u = ctx.unit(), len = lenOf(u), xs = [0, ...nodes.map(n => n[0]), len]; let bi = 0;
        for (let i = 1; i < xs.length - 1; i++) if (xs[i + 1] - xs[i] > xs[bi + 1] - xs[bi]) bi = i;
        const d = r2((xs[bi] + xs[bi + 1]) / 2);
        nodes.push([d, r3(Cubicaje.topProfile(nodes, d))]); nodes.sort((a, b) => a[0] - b[0]); touch();
      });
    }
    function touch() { dirty = true; draw(); renderTable(); }

    /** Dibuja el perfil. clean = true: solo el tope aplicado (para el reporte) */
    function draw(clean) {
      const u = ctx.unit(); if (!u) return;
      if (forUnit !== u) { forUnit = u; nodes = isCustom(u) ? copy(u.opts.topNodes) : null; dirty = false; drag = -1; renderTable(); }
      const cv = $('cvTope');
      if (!cv.clientWidth) { if (!clean && ctx.preview) ctx.preview(nodes && (dirty || !isCustom(u)) ? nodes : null); return; }
      const { ctx: c, w, h } = setupCanvas(cv), G = u.geom, R = u.rim, len = lenOf(u);
      const shown = clean ? (isCustom(u) ? u.opts.topNodes : null) : nodes, app = appliedLine(u);
      const inMax = Math.max(...R.inliers.map(i => R.H[i]), 0.5);
      let yMax = Math.max(inMax, ...R.H.map(v => Math.min(v, inMax + 0.8)), ...app.map(p => p[1]), ...(shown || []).map(n => n[1]));
      if (isFinite(G.frontTop)) yMax = Math.max(yMax, Math.min(G.frontTop, inMax + 0.8));
      if (isFinite(G.tailTop)) yMax = Math.max(yMax, Math.min(G.tailTop, inMax + 0.8));
      yMax += 0.22;
      const pl = 38, pr = 10, pt = 22, pb = 24, x0 = -0.35, x1 = len + 0.45, y0 = -0.12;
      const X = d => pl + (d - x0) / (x1 - x0) * (w - pl - pr), Y = v => h - pb - (v - y0) / (yMax - y0) * (h - pt - pb);
      plot = { X, Y, D: px => x0 + (px - pl) / (w - pl - pr) * (x1 - x0), H: py => y0 + (h - pb - py) / (h - pt - pb) * (yMax - y0), len, yMax };
      // cuadrícula
      c.font = '11px Segoe UI'; c.lineWidth = 1;
      for (let y = 0; y <= yMax; y += 0.25) {
        c.strokeStyle = Math.abs(y) < 1e-6 ? '#9aa39e' : '#eef0ef'; c.beginPath(); c.moveTo(pl, Y(y)); c.lineTo(w - pr, Y(y)); c.stroke();
        if (Math.round(y * 4) % 2 === 0) { c.fillStyle = '#8a948e'; c.textAlign = 'right'; c.fillText(y.toFixed(1), pl - 5, Y(y) + 4); }
      }
      c.textAlign = 'center';
      for (let x = 0; x <= len + 0.3; x += 0.5) {
        c.strokeStyle = '#eef0ef'; c.beginPath(); c.moveTo(X(x), pt); c.lineTo(X(x), h - pb); c.stroke();
        if (Math.round(x * 2) % 2 === 0) { c.fillStyle = '#8a948e'; c.fillText(x.toFixed(0) + ' m', X(x), h - 8); }
      }
      // silueta lateral: nube de puntos
      const V = u.view, st = Math.max(1, Math.ceil(V.L.length / 45000));
      c.fillStyle = 'rgba(55,62,58,0.22)';
      for (let i = 0; i < V.L.length; i += st) { const hh = V.H[i]; if (hh < yMax) c.fillRect(X(V.L[i] - G.lMin) - 0.6, Y(hh) - 0.6, 1.3, 1.3); }
      // borde detectado de cada pared
      const samples = [];
      R.L.forEach((l, i) => {
        if (R.H[i] > yMax) return;
        const left = R.W[i] < G.wcc, px = X(l - G.lMin), py = Y(R.H[i]);
        c.fillStyle = left ? C_LEFT : C_RIGHT; c.fillRect(px - 2.5, py - 2.5, 5, 5); samples.push([px, py, l - G.lMin, R.H[i]]);
      });
      // compuerta y frente
      c.strokeStyle = C_END; c.fillStyle = C_END; c.lineWidth = 3; c.font = '600 11px Segoe UI';
      const end = (d0, d1, v, txt, align) => {
        if (!isFinite(v) || v > yMax) return;
        c.beginPath(); c.moveTo(X(d0), Y(v)); c.lineTo(X(d1), Y(v)); c.stroke();
        c.textAlign = align; c.fillText(txt, X(align === 'left' ? d0 : d1), Y(v) - 6); samples.push([X((d0 + d1) / 2), Y(v), align === 'left' ? 0 : len, v]);
      };
      end(-0.3, 0.06, G.tailTop, 'compuerta', 'left'); end(len - 0.06, len + 0.4, G.frontTop, 'frente', 'right');
      plot.samples = samples;
      // tope aplicado
      const editing = !clean && nodes && (dirty || !isCustom(u));
      if (app.length) {
        c.strokeStyle = C_NOW; c.lineWidth = 2; c.setLineDash(editing ? [6, 4] : []); c.globalAlpha = editing ? 0.7 : 1; c.beginPath();
        app.forEach((p, i) => i ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1]))); c.stroke(); c.setLineDash([]); c.globalAlpha = 1;
      }
      // tope en edición (o personalizado aplicado): línea quebrada con sus puntos
      if (shown && shown.length) {
        const col = editing ? C_EDIT : C_NOW;
        c.strokeStyle = col; c.lineWidth = 2.5; c.beginPath();
        c.moveTo(X(x0), Y(shown[0][1])); shown.forEach(n => c.lineTo(X(n[0]), Y(n[1]))); c.lineTo(X(x1), Y(shown[shown.length - 1][1])); c.stroke();
        c.font = '700 11px Segoe UI'; c.textAlign = 'center';
        let lastLbl = -1e9;
        shown.forEach((n, i) => {
          c.beginPath(); c.arc(X(n[0]), Y(n[1]), clean ? 4 : 6.5, 0, 7); c.fillStyle = i === drag ? col : '#fff'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = col; c.stroke();
          const tx = Math.max(pl + 22, Math.min(w - pr - 22, X(n[0])));
          if (tx - lastLbl < 44 && i !== drag) return;      // etiquetas que se montarían: se omiten (están en la tabla)
          c.fillStyle = '#1b2420'; c.fillText(fmt(n[1]) + ' m', tx, Y(n[1]) - 11); lastLbl = tx;
        });
      }
      // leyenda
      c.font = '11px Segoe UI'; c.textAlign = 'left'; let lx = pl + 4;
      const leg = (col, txt, line) => {
        c.fillStyle = col; line ? c.fillRect(lx, 9, 14, 3) : c.fillRect(lx + 4, 7, 6, 6); lx += 18;
        c.fillStyle = '#4a554f'; c.fillText(txt, lx, 14); lx += c.measureText(txt).width + 14;
      };
      leg(C_LEFT, 'borde pared izquierda'); leg(C_RIGHT, 'borde pared derecha'); leg(C_NOW, isCustom(u) ? 'tope personalizado aplicado' : 'tope actual', true);
      if (editing) leg(C_EDIT, 'tope nuevo (sin aplicar)', true);
      if (!clean) { sync(u); if (ctx.preview) ctx.preview(editing ? nodes : null); }      // el modelo 3D muestra el tope en edición
    }

    // ------------------------------------------------------------ interacción
    const cv = $('cvTope');
    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const hit = (mx, my) => { let k = -1, best = 13; (nodes || []).forEach((n, i) => { const d = Math.hypot(plot.X(n[0]) - mx, plot.Y(n[1]) - my); if (d < best) { best = d; k = i; } }); return k; };
    cv.addEventListener('pointerdown', e => {
      if (!nodes || !plot || !ctx.canEdit()) return;
      const [mx, my] = pos(e); let k = hit(mx, my);
      if (k < 0) {      // clic sobre la línea: nuevo punto
        const d = r2(plot.D(mx)); if (d <= 0 || d >= plot.len) return;
        const hl = Cubicaje.topProfile(nodes, d); if (Math.abs(plot.Y(hl) - my) > 12) return;
        nodes.push([d, r3(hl)]); nodes.sort((a, b) => a[0] - b[0]); k = nodes.findIndex(n => n[0] === d); dirty = true; renderTable();
      }
      drag = k; cv.setPointerCapture(e.pointerId); e.preventDefault(); draw();
    });
    cv.addEventListener('pointermove', e => {
      if (!plot) return; const [mx, my] = pos(e);
      if (drag < 0) { cv.style.cursor = nodes && ctx.canEdit() && hit(mx, my) >= 0 ? 'grab' : ''; return; }
      const lo = drag > 0 ? nodes[drag - 1][0] + 0.05 : 0, hi = drag < nodes.length - 1 ? nodes[drag + 1][0] - 0.05 : plot.len;
      let d = plot.D(mx), hh = plot.H(my);
      // imán: borde detectado, compuerta o frente
      let near = null, best = 8;
      for (const s of plot.samples) { const q = Math.hypot(s[0] - mx, s[1] - my); if (q < best) { best = q; near = s; } }
      if (near && !e.altKey) { d = near[2]; hh = near[3]; }
      nodes[drag] = [r2(Math.max(lo, Math.min(hi, d))), r3(Math.max(0.1, Math.min(plot.yMax - 0.02, hh)))];
      dirty = true; draw(); renderTable();
    });
    const endDrag = () => { if (drag >= 0) { drag = -1; draw(); } };
    cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
    cv.addEventListener('dblclick', e => {
      if (!nodes || !plot || !ctx.canEdit() || nodes.length < 2) return;
      const [mx, my] = pos(e), k = hit(mx, my); if (k >= 0) { nodes.splice(k, 1); touch(); }
    });
    $('btnTopeRim').addEventListener('click', () => { const u = ctx.unit(); if (u) { nodes = fromRim(u); touch(); } });
    $('btnTopeEdit').addEventListener('click', () => { const u = ctx.unit(); if (u) { nodes = fromCurrent(u); touch(); } });
    $('btnTopeCancel').addEventListener('click', () => { forUnit = null; draw(); });
    $('btnTopeApply').addEventListener('click', () => { if (nodes && dirty) ctx.apply(copy(nodes)); });
    $('btnTopeAuto').addEventListener('click', () => ctx.apply(null));
    $('topeBox').addEventListener('toggle', () => draw());
    window.addEventListener('resize', () => { if (forUnit && ctx.unit() === forUnit) draw(); });

    return { draw, modeText, isCustom, fromRim, fromCurrent, pending: () => dirty };
  };
})(window);
