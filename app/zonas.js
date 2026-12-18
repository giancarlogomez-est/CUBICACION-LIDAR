/* =========================================================================
   Zonas en planta: editor.
   Sobre la vista en planta del volco (coloreada por la altura del fondo) se
   dibujan zonas poligonales de dos tipos:
     · material pegado  → los puntos de la zona no cuentan; el fondo se
                          reconstruye con el piso de alrededor (no resta volumen)
     · límite de altura → dentro de la zona el llenado no pasa de h metros
   Cada zona: { t: 'mat' | 'top', h, p: [[d, w], …] } con d = distancia desde la
   compuerta (geom.lMin) y w = distancia al eje del volco (geom.wcc), en metros.
   ctx: { $, fmt, setupCanvas, unit(), canEdit(), apply(zones|null) }
   ========================================================================= */
(function (global) {
  'use strict';
  global.ZonasEditor = function (ctx) {
    const { $, fmt, setupCanvas } = ctx;
    const COL = { mat: '#c2185b', top: '#1565c0' }, NAME = { mat: 'Material pegado', top: 'Límite de altura' };
    const H_SCALE = 0.30;      // altura del fondo que corresponde al color más oscuro (m)
    let zones = [];            // zonas en edición
    let dirty = false, forUnit = null, sel = -1, tool = null, drag = null, plot = null, bg = null;

    const r2 = v => Math.round(v * 100) / 100;
    const copy = list => (list || []).map(z => ({ t: z.t, h: z.h, p: z.p.map(q => [q[0], q[1]]) }));
    const applied = u => (u.opts && Array.isArray(u.opts.zones) ? u.opts.zones : []);
    const area = z => { let a = 0; z.p.forEach((q, i) => { const n = z.p[(i + 1) % z.p.length]; a += q[0] * n[1] - n[0] * q[1]; }); return Math.abs(a) / 2; };
    const defTop = u => r2(Math.max(0.2, u.summary.depthCenter - 0.2));

    /** Texto de las zonas aplicadas a un volco (detalle, informe) */
    function text(u) {
      const zs = applied(u); if (!zs.length) return 'Ninguna';
      const m = zs.filter(z => z.t === 'mat').length, t = zs.length - m, out = [];
      if (m) out.push(`${m} de material pegado (${fmt(u.summary.excludedArea || 0)} m² · ${fmt(u.summary.excludedVolume || 0)} m³ que ya no restan)`);
      if (t) out.push(`${t} con límite de altura`);
      return out.join(' · ');
    }
    const describe = u => applied(u).map((z, i) => `Zona ${i + 1}: ${z.t === 'mat' ? 'material pegado' : 'llenado hasta ' + fmt(z.h) + ' m'} (${fmt(area(z))} m²)`).join(' · ');

    function sync(u) {
      const can = ctx.canEdit(), n = applied(u).length;
      $('zonaMode').textContent = (n ? `${n} zona${n === 1 ? '' : 's'} aplicada${n === 1 ? '' : 's'}` : 'Sin zonas') + (dirty ? ' — cambios sin aplicar' : '');
      $('zonaMode').classList.toggle('dirty', dirty);
      $('btnZonaMat').disabled = !can; $('btnZonaTop').disabled = !can;
      $('btnZonaMat').classList.toggle('active', tool === 'mat'); $('btnZonaTop').classList.toggle('active', tool === 'top');
      $('btnZonaClear').disabled = !can || !zones.length;
      $('btnZonaApply').disabled = !can || !dirty;
      $('btnZonaCancel').classList.toggle('hidden', !dirty); $('btnZonaApply').classList.toggle('hidden', !dirty);
      $('zonaHelp').innerHTML = !can ? 'Para cambiar las zonas carga el escaneo.'
        : tool ? `<b>Arrastra sobre la planta</b> para marcar la zona de ${tool === 'mat' ? 'material pegado' : 'límite de altura'}. Después puedes mover sus esquinas.`
        : zones.length ? '<b>Arrastra las esquinas</b> para ajustar la zona · clic sobre un borde: agrega una esquina · doble clic en una esquina: la quita · arrastra por dentro: mueve la zona. Luego pulsa <b>Aplicar y recalcular</b>.'
        : 'Planta del volco: el color indica la altura del fondo sobre el piso (más oscuro = más alto). El material pegado se ve como una mancha oscura lejos de las paredes o un bulto en una esquina. Pulsa <b>＋ Material pegado</b> y arrastra sobre él para que no reste volumen.';
    }

    function renderTable() {
      const tb = $('zonaTbl'), u = ctx.unit();
      if (!zones.length) { tb.innerHTML = ''; return; }
      const dis = ctx.canEdit() ? '' : ' disabled';
      tb.innerHTML = '<tr><th>Zona</th><th>Tipo</th><th>Llenar hasta (m sobre el piso)</th><th>Área (m²)</th><th></th></tr>' +
        zones.map((z, i) => `<tr class="${i === sel ? 'sel' : ''}"><td><b style="color:${COL[z.t]}">${i + 1}</b></td>
          <td><select data-i="${i}"${dis}><option value="mat"${z.t === 'mat' ? ' selected' : ''}>Material pegado (no resta)</option><option value="top"${z.t === 'top' ? ' selected' : ''}>Límite de altura de llenado</option></select></td>
          <td>${z.t === 'top' ? `<input type="number" step="0.01" min="0.1" data-i="${i}" value="${(+z.h).toFixed(2)}"${dis}>` : '—'}</td>
          <td>${fmt(area(z))}</td><td><button class="small" data-del="${i}" title="Quitar zona"${dis}>×</button></td></tr>`).join('');
      tb.querySelectorAll('select').forEach(s => s.addEventListener('change', () => {
        const z = zones[+s.dataset.i]; z.t = s.value; z.h = z.t === 'top' ? (z.h || defTop(u)) : null; touch();
      }));
      tb.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => {
        const v = parseFloat(inp.value); if (isFinite(v)) zones[+inp.dataset.i].h = r2(Math.max(0.1, Math.min(4, v))); touch();
      }));
      tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { zones.splice(+b.dataset.del, 1); sel = -1; touch(); }));
    }
    function touch() { dirty = true; draw(); renderTable(); }

    /** Fondo escaneado de una celda (con el material, si lo hay) */
    const rawAt = (g, c) => (g.raw && !isNaN(g.raw[c]) ? g.raw[c] : g.bottom[c]);
    /** Planta coloreada por la altura del fondo: se guarda en un lienzo aparte para no repintarla al arrastrar */
    function background(u, w, h, sc, ox, oy) {
      const dpr = window.devicePixelRatio || 1;
      if (bg && bg.u === u && bg.w === w && bg.h === h && bg.dpr === dpr) return bg.cv;
      const cv = document.createElement('canvas'); cv.width = w * dpr; cv.height = h * dpr;
      const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
      const g = u.grid, px = g.cs * sc + 0.6;
      for (let il = 0; il < g.NL; il++) for (let iw = 0; iw < g.NW; iw++) {
        const k = il * g.NW + iw; if (!g.mask[k]) continue;
        const x = ox + il * g.cs * sc, y = oy + iw * g.cs * sc;
        if (g.dead[k]) { c.fillStyle = '#8f989f'; c.fillRect(x, y, px, px); continue; }
        const t = Math.max(0, Math.min(1, rawAt(g, k) / H_SCALE));
        // crema (piso) → ocre → marrón oscuro (fondo alto)
        c.fillStyle = `rgb(${Math.round(247 - 160 * t)},${Math.round(243 - 185 * t)},${Math.round(228 - 200 * t)})`; c.fillRect(x, y, px, px);
      }
      bg = { u, w, h, dpr, cv }; return cv;
    }

    /** Dibuja la planta con las zonas. clean = true: solo las aplicadas (para el reporte) */
    function draw(clean) {
      const u = ctx.unit(); if (!u) return;
      if (forUnit !== u) { forUnit = u; zones = copy(applied(u)); dirty = false; sel = -1; tool = null; drag = null; renderTable(); }
      const cv = $('cvZona'); if (!cv.clientWidth) return;
      const { ctx: c, w, h } = setupCanvas(cv), g = u.grid, G = u.geom, pad = 26;
      const sc = Math.min((w - 2 * pad) / (g.NL * g.cs), (h - 2 * pad - 8) / (g.NW * g.cs)), ox = pad, oy = pad;
      const X = d => ox + (d + G.lMin - g.gl0) * sc, Y = wv => oy + (wv + G.wcc - g.gw0) * sc;
      plot = { X, Y, D: px => (px - ox) / sc + g.gl0 - G.lMin, W: py => (py - oy) / sc + g.gw0 - G.wcc,
        d0: g.gl0 - G.lMin, d1: g.gl0 + g.NL * g.cs - G.lMin, w0: g.gw0 - G.wcc, w1: g.gw0 + g.NW * g.cs - G.wcc, g, G };
      c.drawImage(background(u, w, h, sc, ox, oy), 0, 0, w, h);
      // contorno interior del volco
      c.strokeStyle = '#2f9a41'; c.lineWidth = 1.5; c.beginPath();
      const cx = l => ox + (l - g.gl0) * sc, cy = wv => oy + (wv - g.gw0) * sc;
      c.moveTo(cx(G.lTail), cy(u.wLeft(G.lTail))); c.lineTo(cx(G.lFront), cy(u.wLeft(G.lFront)));
      c.lineTo(cx(G.lFront), cy(u.wRight(G.lFront))); c.lineTo(cx(G.lTail), cy(u.wRight(G.lTail))); c.closePath(); c.stroke();
      c.fillStyle = '#1b2420'; c.font = '600 11px Segoe UI'; c.textAlign = 'left';
      c.fillText('COMPUERTA', cx(G.lTail), oy - 8); c.textAlign = 'right'; c.fillText('FRENTE (cabina)', cx(G.lFront), oy - 8);
      c.textAlign = 'left'; c.fillText('Izquierda', cx(G.lTail) + 4, cy(u.wLeft(G.lTail)) + 12); c.fillText('Derecha', cx(G.lTail) + 4, cy(u.wRight(G.lTail)) - 4);
      // zonas
      const list = clean ? applied(u) : zones;
      list.forEach((z, i) => {
        const col = COL[z.t], on = !clean && i === sel;
        c.beginPath(); z.p.forEach((q, k) => k ? c.lineTo(X(q[0]), Y(q[1])) : c.moveTo(X(q[0]), Y(q[1]))); c.closePath();
        c.globalAlpha = on ? 0.30 : 0.20; c.fillStyle = col; c.fill(); c.globalAlpha = 1;
        c.strokeStyle = col; c.lineWidth = on ? 2.8 : 2; c.setLineDash(z.t === 'top' ? [6, 4] : []); c.stroke(); c.setLineDash([]);
        if (!clean && ctx.canEdit()) z.p.forEach(q => { c.beginPath(); c.arc(X(q[0]), Y(q[1]), on ? 6 : 4.5, 0, 7); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 2; c.strokeStyle = col; c.stroke(); });
        const mx = z.p.reduce((a, q) => a + q[0], 0) / z.p.length, my = z.p.reduce((a, q) => a + q[1], 0) / z.p.length;
        const lbl = `${i + 1}${z.t === 'top' ? ' · ≤ ' + fmt(z.h) + ' m' : ''}`;
        c.font = '700 12px Segoe UI'; c.textAlign = 'center'; const tw = c.measureText(lbl).width + 10;
        c.fillStyle = 'rgba(255,255,255,.88)'; c.fillRect(X(mx) - tw / 2, Y(my) - 9, tw, 18); c.fillStyle = col; c.fillText(lbl, X(mx), Y(my) + 4);
      });
      // leyenda: escala de altura del fondo
      c.textAlign = 'left'; c.font = '11px Segoe UI'; const ly = h - 12; let lx = pad;
      for (let k = 0; k < 60; k++) { const t = k / 59; c.fillStyle = `rgb(${Math.round(247 - 160 * t)},${Math.round(243 - 185 * t)},${Math.round(228 - 200 * t)})`; c.fillRect(lx + k * 2, ly - 8, 2, 9); }
      c.strokeStyle = '#b9c0bb'; c.lineWidth = 1; c.strokeRect(lx, ly - 8, 120, 9); lx += 126;
      c.fillStyle = '#4a554f'; const lt = `fondo: 0 → ${fmt(H_SCALE)} m`; c.fillText(lt, lx, ly); lx += c.measureText(lt).width + 12;
      const leg = (col, txt) => { c.fillStyle = col; c.fillRect(lx, ly - 8, 12, 9); lx += 16; c.fillStyle = '#4a554f'; c.fillText(txt, lx, ly); lx += c.measureText(txt).width + 10; };
      leg('#8f989f', 'vol. muerto'); leg(COL.mat, 'material pegado'); leg(COL.top, 'límite de altura');
      if (!clean) sync(u);
    }

    // ------------------------------------------------------------ interacción
    const cv = $('cvZona');
    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const clampD = d => r2(Math.max(plot.d0, Math.min(plot.d1, d))), clampW = v => r2(Math.max(plot.w0, Math.min(plot.w1, v)));
    function hitVertex(mx, my) {
      let best = 12, out = null;
      const order = zones.map((_, i) => i).sort((a, b) => (b === sel) - (a === sel));
      for (const i of order) zones[i].p.forEach((q, k) => { const d = Math.hypot(plot.X(q[0]) - mx, plot.Y(q[1]) - my); if (d < best) { best = d; out = [i, k]; } });
      return out;
    }
    function hitEdge(mx, my) {
      let best = 7, out = null;
      zones.forEach((z, i) => z.p.forEach((q, k) => {
        const n = z.p[(k + 1) % z.p.length], ax = plot.X(q[0]), ay = plot.Y(q[1]), bx = plot.X(n[0]), by = plot.Y(n[1]);
        const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1, t = Math.max(0, Math.min(1, ((mx - ax) * (bx - ax) + (my - ay) * (by - ay)) / L2));
        const d = Math.hypot(ax + t * (bx - ax) - mx, ay + t * (by - ay) - my);
        if (d < best) { best = d; out = [i, k + 1]; }
      }));
      return out;
    }
    const hitInside = (d, w) => { for (let i = zones.length - 1; i >= 0; i--) if (Cubicaje.inPoly(zones[i].p, d, w)) return i; return -1; };

    cv.addEventListener('pointerdown', e => {
      if (!plot || !ctx.canEdit()) return;
      const [mx, my] = pos(e), d = plot.D(mx), w = plot.W(my), u = ctx.unit();
      if (tool) {
        const a = [clampD(d), clampW(w)];
        zones.push({ t: tool, h: tool === 'top' ? defTop(u) : null, p: [a.slice(), a.slice(), a.slice(), a.slice()] });
        sel = zones.length - 1; drag = { kind: 'new', a };
      } else {
        const v = hitVertex(mx, my), ed = v ? null : hitEdge(mx, my);
        if (v) { sel = v[0]; drag = { kind: 'vertex', k: v[1] }; }
        else if (ed) { sel = ed[0]; zones[sel].p.splice(ed[1], 0, [clampD(d), clampW(w)]); drag = { kind: 'vertex', k: ed[1] }; dirty = true; }
        else { const i = hitInside(d, w); sel = i; if (i >= 0) drag = { kind: 'move', d, w, p0: zones[i].p.map(q => q.slice()) }; }
      }
      if (drag) { try { cv.setPointerCapture(e.pointerId); } catch (err) { /* puntero ya liberado */ } e.preventDefault(); }
      draw(); renderTable();
    });
    cv.addEventListener('pointermove', e => {
      if (!plot) return; const [mx, my] = pos(e), d = plot.D(mx), w = plot.W(my), g = plot.g, G = plot.G;
      // lectura: altura del fondo bajo el cursor
      const il = Math.floor((d + G.lMin - g.gl0) / g.cs), iw = Math.floor((w + G.wcc - g.gw0) / g.cs), k = il * g.NW + iw;
      $('zonaInfo').textContent = il >= 0 && il < g.NL && iw >= 0 && iw < g.NW && g.mask[k]
        ? `Fondo bajo el cursor: ${fmt(rawAt(g, k))} m sobre el piso · a ${fmt(Math.max(0, d + G.lMin - G.lTail))} m de la compuerta` : '';
      if (!drag) { cv.style.cursor = !ctx.canEdit() ? '' : tool ? 'crosshair' : hitVertex(mx, my) ? 'grab' : hitInside(d, w) >= 0 ? 'move' : ''; return; }
      const z = zones[sel];
      if (drag.kind === 'new') { const a = drag.a, b = [clampD(d), clampW(w)]; z.p = [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]; }
      else if (drag.kind === 'vertex') z.p[drag.k] = [clampD(d), clampW(w)];
      else z.p = drag.p0.map(q => [clampD(q[0] + d - drag.d), clampW(q[1] + w - drag.w)]);
      dirty = true; draw();
    });
    const endDrag = () => {
      if (!drag) return;
      if (drag.kind === 'new') {
        const z = zones[sel], dx = Math.abs(z.p[2][0] - z.p[0][0]), dy = Math.abs(z.p[2][1] - z.p[0][1]);
        if (dx < 0.05 || dy < 0.05) { zones.splice(sel, 1); sel = -1; } else dirty = true;      // un clic sin arrastrar no crea zona
        tool = null;
      }
      drag = null; draw(); renderTable();
    };
    cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
    cv.addEventListener('pointerleave', () => { if (!drag) $('zonaInfo').textContent = ''; });
    cv.addEventListener('dblclick', e => {
      if (!plot || !ctx.canEdit()) return;
      const [mx, my] = pos(e), v = hitVertex(mx, my);
      if (v && zones[v[0]].p.length > 3) { zones[v[0]].p.splice(v[1], 1); touch(); }
    });
    const pick = t => { if (!ctx.unit()) return; tool = tool === t ? null : t; $('zonaBox').open = true; draw(); };
    $('btnZonaMat').addEventListener('click', () => pick('mat'));
    $('btnZonaTop').addEventListener('click', () => pick('top'));
    $('btnZonaClear').addEventListener('click', () => { zones = []; sel = -1; tool = null; touch(); });
    $('btnZonaCancel').addEventListener('click', () => { forUnit = null; draw(); });
    $('btnZonaApply').addEventListener('click', () => { if (dirty) ctx.apply(zones.length ? copy(zones) : null); });
    $('zonaBox').addEventListener('toggle', () => draw());
    window.addEventListener('resize', () => { if (forUnit && ctx.unit() === forUnit) draw(); });

    return { draw, text, describe, applied, pending: () => dirty };
  };
})(window);
