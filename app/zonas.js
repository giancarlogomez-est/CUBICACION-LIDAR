/* =========================================================================
   Zonas en planta: editor.
   Sobre la vista en planta del volco (coloreada por la altura del fondo) se
   dibujan zonas poligonales de dos tipos:
     · material pegado  → los puntos de la zona no cuentan; el fondo se
                          reconstruye con el piso de alrededor (no resta volumen)
     · límite de altura → dentro de la zona el llenado no pasa de h metros
     · volumen muerto   → sólido que resta (cajón no detectado, curvas, refuerzos);
                          cada esquina lleva su altura: [d, w, h]
   Cada zona: { t: 'mat' | 'top', h, p: [[d, w], …] } con d = distancia desde la
   compuerta (geom.lMin) y w = distancia al eje del volco (geom.wcc), en metros.
   ctx: { $, fmt, setupCanvas, unit(), canEdit(), apply(zones|null) }
   ========================================================================= */
(function (global) {
  'use strict';
  global.ZonasEditor = function (ctx) {
    const { $, fmt, setupCanvas } = ctx;
    const COL = { mat: '#c2185b', top: '#1565c0', dead: '#d84315' }, TOOL = { mat: 'material pegado', top: 'límite de altura', dead: 'volumen muerto' };
    const DEAD_H = 0.5;        // altura inicial de una zona de volumen muerto (m)
    const H_SCALE = 0.30;      // altura del fondo que corresponde al color más oscuro (m)
    let zones = [];            // zonas en edición
    let dirty = false, forUnit = null, sel = -1, tool = null, drag = null, plot = null, bg = null;

    const r2 = v => Math.round(v * 100) / 100;
    const copy = list => (list || []).map(z => ({ t: z.t, h: z.h, p: z.p.map(q => q.slice()) }));
    const applied = u => (u.opts && Array.isArray(u.opts.zones) ? u.opts.zones : []);
    const area = z => { let a = 0; z.p.forEach((q, i) => { const n = z.p[(i + 1) % z.p.length]; a += q[0] * n[1] - n[0] * q[1]; }); return Math.abs(a) / 2; };
    const defTop = u => r2(Math.max(0.2, u.summary.depthCenter - 0.2));

    /** Texto de las zonas aplicadas a un volco (detalle, informe) */
    function text(u) {
      const zs = applied(u); if (!zs.length) return 'Ninguna';
      const m = zs.filter(z => z.t === 'mat').length, dn = zs.filter(z => z.t === 'dead').length, t = zs.length - m - dn, out = [];
      if (dn) out.push(`${dn} de volumen muerto a mano (− ${fmt(u.summary.deadManual || 0)} m³)`);
      if (m) out.push(`${m} de material pegado (${fmt(u.summary.excludedArea || 0)} m² · ${fmt(u.summary.excludedVolume || 0)} m³ que ya no restan)`);
      if (t) out.push(`${t} con límite de altura`);
      return out.join(' · ');
    }
    const sgn = v => (v >= 0 ? '+ ' : '− ') + fmt(Math.abs(v), 3) + ' m³';
    const detail = z => z.t === 'mat' ? 'sus puntos no cuentan; fondo reconstruido con el piso de alrededor'
      : z.t === 'dead' ? 'sólido que resta · alturas de las esquinas: ' + z.p.map(q => fmt(q[2])).join(' / ') + ' m' : 'el llenado no pasa de ' + fmt(z.h) + ' m sobre el piso';
    /** Ajustes hechos a mano en un volco y cuánto cambió la capacidad cada uno (para el informe) */
    function adjustTable(u, esc) {
      const adj = u.summary.adjust || []; if (!adj.length) return '';
      const zs = applied(u), K = { mat: 'material pegado', dead: 'volumen muerto a mano', top: 'límite de altura' };
      const rows = adj.map(a => {
        if (a.kind === 'ends') return ['Frente y compuerta elegidos a mano', 'invertidos respecto a la detección automática (que toma como frente el extremo más alto)', '—', a.dv];
        if (a.kind === 'tope') { const n = (u.opts.topNodes || []); return ['Tope de llenado dibujado a mano', `${n.length} punto${n.length === 1 ? '' : 's'} en la vista lateral, frente al borde automático de las paredes`, '—', a.dv]; }
        const z = zs[a.zone] || { t: a.kind, p: [] };
        return [`Zona ${a.zone + 1} · ${K[a.kind]}`, `${z.p.length} puntos en planta · ${detail(z)}`, fmt(a.area) + ' m²', a.dv];
      });
      const tot = adj.reduce((t, a) => t + a.dv, 0), td = 'style="text-align:right;white-space:nowrap"';
      return `<table class="rp-adj"><tr><th>Ajuste</th><th>Cómo se definió</th><th ${td}>Área</th><th ${td}>Cambio en la capacidad</th></tr>` +
        rows.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td ${td}>${r[2]}</td><td ${td}><b>${sgn(r[3])}</b></td></tr>`).join('') +
        `<tr><td colspan="3"><b>Efecto total de los ajustes</b></td><td ${td}><b>${sgn(tot)}</b></td></tr>
         <tr><td colspan="3">Capacidad a ras sin ajustes manuales</td><td ${td}>${fmt(u.summary.volume - tot)} m³</td></tr>
         <tr><td colspan="3"><b>Capacidad a ras con los ajustes</b></td><td ${td}><b>${fmt(u.summary.volume)} m³</b></td></tr></table>
         <div class="rp-note">Cada ajuste se mide por separado con el resto del cálculo como quedó; si dos zonas se montan, la parte común cuenta en ambas.</div>`;
    }
    const describe = u => applied(u).map((z, i) => `Zona ${i + 1}: ${z.t === 'mat' ? 'material pegado' : z.t === 'dead' ? 'volumen muerto, alturas ' + z.p.map(q => fmt(q[2])).join(' / ') + ' m' : 'llenado hasta ' + fmt(z.h) + ' m'} (${fmt(area(z))} m²)`).join(' · ');

    function sync(u) {
      const can = ctx.canEdit(), n = applied(u).length;
      $('zonaMode').textContent = (n ? `${n} zona${n === 1 ? '' : 's'} aplicada${n === 1 ? '' : 's'}` : 'Sin zonas') + (dirty ? ' — cambios sin aplicar' : '');
      $('zonaMode').classList.toggle('dirty', dirty);
      for (const [id, t] of [['btnZonaMat', 'mat'], ['btnZonaTop', 'top'], ['btnZonaDead', 'dead']]) { $(id).disabled = !can; $(id).classList.toggle('active', tool === t); }
      $('btnZonaClear').disabled = !can || !zones.length;
      $('btnZonaApply').disabled = !can || !dirty;
      $('btnZonaCancel').classList.toggle('hidden', !dirty); $('btnZonaApply').classList.toggle('hidden', !dirty);
      $('zonaHelp').innerHTML = !can ? 'Para cambiar las zonas carga el escaneo.'
        : tool ? `<b>Arrastra sobre la planta</b> para marcar la zona de ${TOOL[tool]}. Después puedes mover sus esquinas${tool === 'dead' ? ' y dar una altura a cada una' : ''}.`
        : zones.length ? '<b>Arrastra las esquinas</b> para ajustar la zona · clic sobre un borde: agrega una esquina · doble clic en una esquina: la quita · arrastra por dentro: mueve la zona. Luego pulsa <b>Aplicar y recalcular</b>.'
        : 'Planta del volco: el color indica la altura del fondo sobre el piso (más oscuro = más alto). El material pegado se ve como una mancha oscura lejos de las paredes o un bulto en una esquina. Pulsa <b>＋ Material pegado</b> y arrastra sobre él para que no reste volumen.';
    }

    function renderTable() {
      const tb = $('zonaTbl'), u = ctx.unit();
      renderPts();
      if (!zones.length) { tb.innerHTML = ''; return; }
      const dis = ctx.canEdit() ? '' : ' disabled';
      tb.innerHTML = '<tr><th>Zona</th><th>Tipo</th><th>Altura (m sobre el piso)</th><th>Área (m²)</th><th>Cambio en la capacidad</th><th></th></tr>' +
        zones.map((z, i) => `<tr class="${i === sel ? 'sel' : ''}"><td><b style="color:${COL[z.t]}">${i + 1}</b></td>
          <td><select data-i="${i}"${dis}><option value="mat"${z.t === 'mat' ? ' selected' : ''}>Material pegado (no resta)</option><option value="top"${z.t === 'top' ? ' selected' : ''}>Límite de altura de llenado</option><option value="dead"${z.t === 'dead' ? ' selected' : ''}>Volumen muerto u obstáculo (resta)</option></select></td>
          <td>${z.t === 'mat' ? '—' : `<input type="number" step="0.01" min="0" data-i="${i}" value="${(z.t === 'dead' ? Math.max(...z.p.map(q => q[2])) : +z.h).toFixed(2)}"${dis} title="${z.t === 'dead' ? 'Pone esta altura en todas las esquinas; abajo se ajusta cada una' : ''}">`}</td>
          <td>${fmt(area(z))}</td><td>${(a => a ? sgn(a.dv) : 'al aplicar')(!dirty && (u.summary.adjust || []).find(a => a.zone === i))}</td><td><button class="small" data-del="${i}" title="Quitar zona"${dis}>×</button></td></tr>`).join('');
      tb.querySelectorAll('select').forEach(s => s.addEventListener('change', () => {
        const z = zones[+s.dataset.i]; z.t = s.value; sel = +s.dataset.i;
        z.h = z.t === 'top' ? defTop(u) : z.t === 'dead' ? DEAD_H : null;
        z.p = z.p.map(q => z.t === 'dead' ? [q[0], q[1], DEAD_H] : [q[0], q[1]]); touch();
      }));
      tb.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => {
        const v = parseFloat(inp.value), z = zones[+inp.dataset.i];
        if (isFinite(v)) { z.h = r2(Math.max(z.t === 'dead' ? 0.02 : 0.1, Math.min(4, v))); if (z.t === 'dead') z.p.forEach(q => { q[2] = z.h; }); }
        sel = +inp.dataset.i; touch();
      }));
      tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { zones.splice(+b.dataset.del, 1); sel = -1; touch(); }));
    }
    /** Esquinas de la zona de volumen muerto seleccionada: una altura por punto (el sólido sigue el plano que pasa por ellas) */
    function renderPts() {
      const tb = $('zonaPts'), z = zones[sel];
      if (!z || z.t !== 'dead') { tb.innerHTML = ''; return; }
      const dis = ctx.canEdit() ? '' : ' disabled', G = ctx.unit().geom;
      tb.innerHTML = `<tr><th colspan="4">Zona ${sel + 1} · altura de cada esquina (0 = a ras del piso; con alturas distintas queda una rampa o cuña)</th></tr>
        <tr><th>Esquina</th><th>Desde la compuerta (m)</th><th>Desde el eje (m, + derecha)</th><th>Altura (m)</th></tr>` +
        z.p.map((q, k) => `<tr><td>${String.fromCharCode(65 + k % 26)}</td><td>${fmt(Math.max(0, q[0] + G.lMin - G.lTail))}</td><td>${fmt(q[1])}</td>
          <td><input type="number" step="0.01" min="0" data-k="${k}" value="${q[2].toFixed(2)}"${dis}></td></tr>`).join('');
      tb.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => {
        const v = parseFloat(inp.value); if (isFinite(v)) { z.p[+inp.dataset.k][2] = r2(Math.max(0, Math.min(4, v))); z.h = Math.max(...z.p.map(q => q[2])); } touch();
      }));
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
        if (z.t === 'dead' && (on || clean)) {      // letra y altura de cada esquina
          c.font = '700 11px Segoe UI'; c.textAlign = 'center';
          z.p.forEach((q, k) => { const t = `${String.fromCharCode(65 + k % 26)} ${fmt(q[2])}`, tw = c.measureText(t).width + 6, ty = Y(q[1]) + (q[1] < my ? -11 : 19);
            c.fillStyle = 'rgba(255,255,255,.9)'; c.fillRect(X(q[0]) - tw / 2, ty - 10, tw, 13); c.fillStyle = col; c.fillText(t, X(q[0]), ty); });
        }
        const lbl = `${i + 1}${z.t === 'top' ? ' · ≤ ' + fmt(z.h) + ' m' : z.t === 'dead' ? ' · muerto' : ''}`;
        c.font = '700 12px Segoe UI'; c.textAlign = 'center'; const tw = c.measureText(lbl).width + 10;
        c.fillStyle = 'rgba(255,255,255,.88)'; c.fillRect(X(mx) - tw / 2, Y(my) - 9, tw, 18); c.fillStyle = col; c.fillText(lbl, X(mx), Y(my) + 4);
      });
      // leyenda: escala de altura del fondo
      c.textAlign = 'left'; c.font = '11px Segoe UI'; const ly = h - 12; let lx = pad;
      for (let k = 0; k < 60; k++) { const t = k / 59; c.fillStyle = `rgb(${Math.round(247 - 160 * t)},${Math.round(243 - 185 * t)},${Math.round(228 - 200 * t)})`; c.fillRect(lx + k * 2, ly - 8, 2, 9); }
      c.strokeStyle = '#b9c0bb'; c.lineWidth = 1; c.strokeRect(lx, ly - 8, 120, 9); lx += 126;
      c.fillStyle = '#4a554f'; const lt = `fondo: 0 → ${fmt(H_SCALE)} m`; c.fillText(lt, lx, ly); lx += c.measureText(lt).width + 12;
      const leg = (col, txt) => { c.fillStyle = col; c.fillRect(lx, ly - 8, 12, 9); lx += 16; c.fillStyle = '#4a554f'; c.fillText(txt, lx, ly); lx += c.measureText(txt).width + 10; };
      leg('#8f989f', 'vol. muerto'); leg(COL.mat, 'material'); leg(COL.top, 'límite de altura'); leg(COL.dead, 'muerto a mano');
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
        if (tool === 'dead') a.push(DEAD_H);
        zones.push({ t: tool, h: tool === 'top' ? defTop(u) : tool === 'dead' ? DEAD_H : null, p: [a.slice(), a.slice(), a.slice(), a.slice()] });
        sel = zones.length - 1; drag = { kind: 'new', a };
      } else {
        const v = hitVertex(mx, my), ed = v ? null : hitEdge(mx, my);
        if (v) { sel = v[0]; drag = { kind: 'vertex', k: v[1] }; }
        else if (ed) { sel = ed[0]; const zz = zones[sel], nv = [clampD(d), clampW(w)]; if (zz.t === 'dead') nv.push(r2(Cubicaje.zonePlane(zz)(nv[0], nv[1]))); zz.p.splice(ed[1], 0, nv); drag = { kind: 'vertex', k: ed[1] }; dirty = true; }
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
      if (drag.kind === 'new') { const a = drag.a, b = [clampD(d), clampW(w)]; z.p = [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]; if (z.t === 'dead') z.p.forEach(q => q.push(DEAD_H)); }
      else if (drag.kind === 'vertex') { z.p[drag.k][0] = clampD(d); z.p[drag.k][1] = clampW(w); }
      else z.p = drag.p0.map(q => [clampD(q[0] + d - drag.d), clampW(q[1] + w - drag.w)].concat(q.slice(2)));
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
    $('btnZonaDead').addEventListener('click', () => pick('dead'));
    $('btnZonaClear').addEventListener('click', () => { zones = []; sel = -1; tool = null; touch(); });
    $('btnZonaCancel').addEventListener('click', () => { forUnit = null; draw(); });
    $('btnZonaApply').addEventListener('click', () => { if (dirty) ctx.apply(zones.length ? copy(zones) : null); });
    $('zonaBox').addEventListener('toggle', () => draw());
    window.addEventListener('resize', () => { if (forUnit && ctx.unit() === forUnit) draw(); });

    return { draw, text, describe, applied, adjustTable, pending: () => dirty };
  };
})(window);
