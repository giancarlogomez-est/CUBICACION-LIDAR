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
    const COL = { mat: '#c2185b', top: '#1565c0', dead: '#d84315', del: '#6a1b9a', keep: '#2e7d32', lim: '#00796b' }, TOOL = { mat: 'material pegado', top: 'límite de altura', dead: 'volumen muerto', del: 'limpieza de puntos', keep: 'devolver puntos' };
    const M = 0.5;             // margen alrededor del volco en la planta (m): ahí se ven y se marcan los puntos de afuera
    const DEAD_H = 0.5;        // altura inicial de una zona de volumen muerto (m)
    const H_SCALE = 0.30;      // altura del fondo que corresponde al color más oscuro (m)
    let zones = [];            // zonas en edición
    let dirty = false, forUnit = null, sel = -1, tool = null, drag = null, plot = null, bg = null, alt = null, adrag = -1, aside = 'L', altM = null, mdrag = null;

    const r2 = v => Math.round(v * 100) / 100;
    const hidden = i => !!zones[i].done && i !== sel;      // zona de puntos ya aplicada y no seleccionada
    const box = z => { const ds = z.p.map(q => q[0]), ws = z.p.map(q => q[1]); return { d0: Math.min(...ds), d1: Math.max(...ds), w0: Math.min(...ws), w1: Math.max(...ws) }; };
    /** Perfil en altura de una zona de volumen muerto; las zonas antiguas (una altura por esquina) se convierten */
    function profOf(z) {
      if (Array.isArray(z.prof) && z.prof.length >= 2) return z.prof.map(n => [n[0], n[1]]);
      const b = box(z), f = z.p[0].length > 2 ? Cubicaje.zonePlane({ p: z.p }) : () => z.h || DEAD_H, wm = (b.w0 + b.w1) / 2;
      return [[r2(b.d0), r2(f(b.d0, wm))], [r2(b.d1), r2(f(b.d1, wm))]];
    }
    /** Perfil transversal de una zona de volumen muerto; mientras sea plano acompaña a la altura máxima del longitudinal */
    function ensureW(z) {
      const b = box(z), hm = Math.max(...z.prof.map(n => n[1]));
      if (!Array.isArray(z.profW) || z.profW.length < 2) z.profW = [[r2(b.w0), hm], [r2(b.w1), hm]];
      else if (z.profW.every(n => Math.abs(n[1] - z.profW[0][1]) < 0.005)) z.profW.forEach(n => { n[1] = hm; });
      return z.profW;
    }
    const profTxt = (z, G) => profOf(z).map(n => `${fmt(Math.max(0, n[0] + G.lMin - G.lTail))} m → ${fmt(n[1])} m`).join(' · ');
    const copy = list => (list || []).map(z => Object.assign({ t: z.t, h: z.h, p: z.p.map(q => q.slice()), prof: z.t === 'dead' ? profOf(z) : undefined, profW: z.t === 'dead' && Array.isArray(z.profW) ? z.profW.map(n => n.slice()) : undefined }, z.t === 'del' ? { h0: z.h0, h1: z.h1 } : {}));
    /** Material pegado con alturas: cada esquina lleva [d, w, altura inferior, altura superior] (sólido de 8 puntos o más) */
    const hasH = z => !!z && z.t === 'mat' && z.p.some(q => q.length >= 4);
    function matFix(z) {      // una esquina nueva hereda las alturas de la anterior
      if (!hasH(z)) return; const ref = z.p.find(q => q.length >= 4);
      z.p.forEach((q, k) => { if (q.length < 4) { const a = z.p[(k + z.p.length - 1) % z.p.length]; q[2] = (a.length >= 4 ? a : ref)[2]; q[3] = (a.length >= 4 ? a : ref)[3]; } if (q[3] <= q[2]) q[3] = r2(q[2] + 0.05); });
    }
    const matRango = z => { const lo = Math.min(...z.p.map(q => q[2])), hi = Math.max(...z.p.map(q => q[3])); return `entre ${fmt(lo)} y ${fmt(hi)} m de altura`; };
    const rango = z => (z.h0 <= -0.5 && z.h1 >= 9 ? 'toda la altura' : `entre ${fmt(z.h0)} y ${fmt(z.h1)} m de altura`);
    const applied = u => (u.opts && Array.isArray(u.opts.zones) ? u.opts.zones : []);
    const area = z => { let a = 0; z.p.forEach((q, i) => { const n = z.p[(i + 1) % z.p.length]; a += q[0] * n[1] - n[0] * q[1]; }); return Math.abs(a) / 2; };
    const defTop = u => r2(Math.max(0.2, u.summary.depthCenter - 0.2));

    /** Texto de las zonas aplicadas a un volco (detalle, informe) */
    const tec = () => !!(ctx.tec && ctx.tec());      // informe técnico: lleva todo, también la limpieza de puntos
    /** pdf: en el reporte final no se menciona la limpieza de puntos (son errores de lectura del escaneo) */
    function text(u, pdf) {
      const zs = applied(u).filter(z => !pdf || tec() || z.t !== 'del'); if (!zs.length) return 'Ninguna';
      const m = zs.filter(z => z.t === 'mat').length, dn = zs.filter(z => z.t === 'dead').length, dl = zs.filter(z => z.t === 'del').length, kp = zs.filter(z => z.t === 'keep').length, lm = zs.filter(z => z.t === 'lim').length, t = zs.length - m - dn - dl - kp - lm, out = [];
      if (lm) out.push('contorno del volco ajustado a mano');
      if (kp) out.push(`${kp} que devuelve${kp === 1 ? '' : 'n'} puntos (${(u.summary.restoredPoints || 0).toLocaleString('es-CO')} puntos · ${fmt(u.summary.restoredArea || 0)} m²)`);
      if (dl) out.push(`${dl} de limpieza manual (${(u.summary.removedManual || 0).toLocaleString('es-CO')} puntos quitados)`);
      if (dn) out.push(`${dn} de volumen muerto a mano (− ${fmt(u.summary.deadManual || 0)} m³)`);
      if (m) out.push(`${m} de material pegado (${fmt(u.summary.excludedArea || 0)} m² · ${fmt(u.summary.excludedVolume || 0)} m³ que ya no restan)`);
      if (t) out.push(`${t} con límite de altura`);
      return out.join(' · ');
    }
    const sgn = v => (v >= 0 ? '+ ' : '− ') + fmt(Math.abs(v), 3) + ' m³';
    const detail = (z, u) => hasH(z) ? 'sólido de ' + 2 * z.p.length + ' puntos, ' + matRango(z) + ': los puntos escaneados dentro no cuentan'
      : z.t === 'mat' ? 'sus puntos no cuentan; fondo reconstruido con el piso de alrededor'
      : z.t === 'lim' ? 'contorno hasta donde se mide'
      : z.t === 'keep' ? 'lo escaneado en la zona que el contorno automático dejó por fuera vuelve a contar'
      : z.t === 'del' ? 'puntos quitados en ' + rango(z)
      : z.t === 'dead' ? 'sólido que resta · perfil en altura (distancia desde la compuerta → altura): ' + profTxt(z, u.geom) : 'el llenado no pasa de ' + fmt(z.h) + ' m sobre el piso';
    /** Ajustes hechos a mano en un volco y cuánto cambió la capacidad cada uno (para el informe) */
    function adjustTable(u, esc) {
      const adj = (u.summary.adjust || []).filter(a => tec() || a.kind !== 'del'); if (!adj.length) return '';      // la limpieza de puntos no va al informe
      const zs = applied(u), K = { mat: 'material pegado', dead: 'volumen muerto a mano', top: 'límite de altura', keep: 'puntos devueltos al cálculo' };
      const rows = adj.map(a => {
        if (a.kind === 'del') { const dz = zs.map((z, k) => [z, k]).filter(q => q[0].t === 'del');
          return [`Limpieza manual de puntos (zona${dz.length === 1 ? '' : 's'} ${dz.map(q => q[1] + 1).join(', ')})`, `${(a.n || 0).toLocaleString('es-CO')} puntos del escaneo quitados a mano · ${dz.map(q => 'zona ' + (q[1] + 1) + ': ' + rango(q[0])).join(' · ')}`, fmt(dz.reduce((t, q) => t + area(q[0]), 0)) + ' m²', a.dv]; }
        if (a.kind === 'lim') { const k = zs.findIndex(z => z.t === 'lim'), z = zs[k], A = u.geom.autoContour, G = u.geom, mv = [], cm = v => fmt(Math.abs(v) * 100, 0) + ' cm';
          if (z && A) {
            const dF = G.lFront - A.lFront, dT = A.lTail - G.lTail, lm = (G.lTail + G.lFront) / 2;
            const dL = (A.leftLine[0] + A.leftLine[1] * lm) - (G.leftLine[0] + G.leftLine[1] * lm), dR = (G.rightLine[0] + G.rightLine[1] * lm) - (A.rightLine[0] + A.rightLine[1] * lm);
            for (const [n, v] of [['frente', dF], ['compuerta', dT], ['costado izquierdo', dL], ['costado derecho', dR]]) if (Math.abs(v) >= 0.005) mv.push(`${n} ${cm(v)} hacia ${v > 0 ? 'afuera' : 'adentro'}`);
          }
          return [`Zona ${k + 1} · contorno del volco puesto a mano`, 'hasta dónde se mide, frente al contorno detectado: ' + (mv.join(' · ') || 'sin cambios'), sgn(a.area || 0).replace('m³', 'm²').replace(/,(\d\d)\d /, ',$1 '), a.dv]; }
        if (a.kind === 'ends') return ['Frente y compuerta elegidos a mano', 'invertidos respecto a la detección automática (que toma como frente el extremo más alto)', '—', a.dv];
        if (a.kind === 'tope') { const n = (u.opts.topNodes || []); return ['Tope de llenado dibujado a mano', `${n.length} punto${n.length === 1 ? '' : 's'} en la vista lateral, frente al borde automático de las paredes`, '—', a.dv]; }
        const z = zs[a.zone] || { t: a.kind, p: [] };
        return [`Zona ${a.zone + 1} · ${K[a.kind]}`, `${z.p.length} puntos en planta · ${detail(z, u)}`, fmt(a.area) + ' m²', a.dv];
      });
      const tot = adj.reduce((t, a) => t + a.dv, 0), td = 'style="text-align:right;white-space:nowrap"';
      return `<table class="rp-adj"><tr><th>Ajuste</th><th>Cómo se definió</th><th ${td}>Área</th><th ${td}>Cambio en la capacidad</th></tr>` +
        rows.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td ${td}>${r[2]}</td><td ${td}><b>${sgn(r[3])}</b></td></tr>`).join('') +
        `<tr><td colspan="3"><b>Efecto total de los ajustes</b></td><td ${td}><b>${sgn(tot)}</b></td></tr>
         <tr><td colspan="3">Capacidad a ras sin ajustes manuales</td><td ${td}>${fmt(u.summary.volume - tot)} m³</td></tr>
         <tr><td colspan="3"><b>Capacidad a ras con los ajustes</b></td><td ${td}><b>${fmt(u.summary.volume)} m³</b></td></tr></table>
         <div class="rp-note">Cada ajuste se mide por separado con el resto del cálculo como quedó; si dos zonas se montan, la parte común cuenta en ambas.</div>`;
    }
    const describe = u => applied(u).map((z, i) => z.t === 'del' && !tec() ? '' : `Zona ${i + 1}: ${z.t === 'mat' ? 'material pegado' : z.t === 'lim' ? 'contorno del volco ajustado a mano' : z.t === 'keep' ? 'puntos devueltos al cálculo' : z.t === 'del' ? 'limpieza manual de puntos, ' + rango(z) : z.t === 'dead' ? 'volumen muerto, perfil ' + profTxt(z, u.geom) : 'llenado hasta ' + fmt(z.h) + ' m'} (${fmt(area(z))} m²)`).filter(Boolean).join(' · ');

    function sync(u) {
      const can = ctx.canEdit(), n = applied(u).length;
      $('zonaMode').textContent = (n ? `${n} zona${n === 1 ? '' : 's'} aplicada${n === 1 ? '' : 's'}` : 'Sin zonas') + (dirty ? ' — cambios sin aplicar' : '');
      $('zonaMode').classList.toggle('dirty', dirty);
      for (const [id, t] of [['btnZonaMat', 'mat'], ['btnZonaTop', 'top'], ['btnZonaDead', 'dead'], ['btnZonaDel', 'del'], ['btnZonaKeep', 'keep']]) { $(id).disabled = !can; $(id).classList.toggle('active', tool === t); }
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
      // cambios de puntos ya aplicados: se pueden ver de nuevo o deshacer
      const hist = zones.map((z, i) => [z, i]).filter(q => q[0].done), hd = ctx.canEdit() ? '' : ' disabled', delAdj = (u.summary.adjust || []).find(a => a.kind === 'del');
      $('zonaHist').innerHTML = !hist.length ? '' : `<tr><th colspan="4">Cambios de puntos ya aplicados (si te equivocaste, deshaz el que sea)</th></tr>` +
        hist.map(([z, i]) => `<tr class="${i === sel ? 'sel' : ''}"><td><b style="color:${COL[z.t]}">${i + 1}</b></td>
          <td>${z.t === 'del' ? 'Puntos quitados · ' + rango(z) : 'Puntos devueltos'} · ${fmt(area(z))} m² en planta</td>
          <td>${dirty ? '' : z.t === 'del' ? (delAdj ? (hist.filter(q => q[0].t === 'del').length > 1 ? 'toda la limpieza: ' : '') + sgn(delAdj.dv) : '') : (a => a ? sgn(a.dv) : '')((u.summary.adjust || []).find(a => a.zone === i))}</td>
          <td style="white-space:nowrap"><button class="small" data-sel="${i}">${i === sel ? 'Ocultar' : 'Ver'}</button> <button class="small" data-undo="${i}"${hd}>Deshacer</button></td></tr>`).join('');
      $('zonaHist').querySelectorAll('[data-sel]').forEach(b => b.addEventListener('click', () => { sel = sel === +b.dataset.sel ? -1 : +b.dataset.sel; draw(); renderTable(); }));
      $('zonaHist').querySelectorAll('[data-undo]').forEach(b => b.addEventListener('click', () => {
        zones.splice(+b.dataset.undo, 1); sel = -1; dirty = true; ctx.apply(zones.length ? copy(zones) : null);      // deshace y recalcula de una vez
      }));
      if (!zones.some((z, i) => !hidden(i))) { tb.innerHTML = ''; return; }
      const dis = ctx.canEdit() ? '' : ' disabled';
      tb.innerHTML = '<tr><th>Zona</th><th>Tipo</th><th>Altura (m sobre el piso)</th><th>Área (m²)</th><th>Cambio en la capacidad</th><th></th></tr>' +
        zones.map((z, i) => hidden(i) ? '' : `<tr class="${i === sel ? 'sel' : ''}"><td><b style="color:${COL[z.t]};cursor:pointer" data-sel="${i}" title="${z.done ? 'Ya aplicada: no se dibuja en la planta. Clic para verla o cambiarla' : 'Clic para seleccionarla'}">${i + 1}${z.done && i !== sel ? ' ✓' : ''}</b></td>
          <td><select data-i="${i}"${z.t === 'lim' ? ' disabled' : dis}><option value="mat"${z.t === 'mat' ? ' selected' : ''}>Material pegado (no resta)</option><option value="top"${z.t === 'top' ? ' selected' : ''}>Límite de altura de llenado</option><option value="dead"${z.t === 'dead' ? ' selected' : ''}>Volumen muerto u obstáculo (resta)</option><option value="del"${z.t === 'del' ? ' selected' : ''}>Quitar puntos (limpieza a mano)</option><option value="keep"${z.t === 'keep' ? ' selected' : ''}>Devolver puntos (sí es volco)</option>${z.t === 'lim' ? '<option value="lim" selected>Contorno del volco (hasta dónde se mide)</option>' : ''}</select></td>
          <td>${z.t === 'mat' ? `de <input type="number" step="0.05" data-i="${i}" data-m="2" placeholder="toda" value="${hasH(z) ? Math.min(...z.p.map(q => q[2])).toFixed(2) : ''}"${dis} style="width:70px" title="Altura inferior del material. Vacío = toda la altura"> a <input type="number" step="0.05" data-i="${i}" data-m="3" placeholder="toda" value="${hasH(z) ? Math.max(...z.p.map(q => q[3])).toFixed(2) : ''}"${dis} style="width:70px" title="Altura superior del material. Vacío = toda la altura">` : z.t === 'keep' || z.t === 'lim' ? '—' : z.t === 'del' ? `de <input type="number" step="0.05" data-i="${i}" data-k="h0" value="${z.h0.toFixed(2)}"${dis} style="width:70px"> a <input type="number" step="0.05" data-i="${i}" data-k="h1" value="${z.h1.toFixed(2)}"${dis} style="width:70px">` : `<input type="number" step="0.01" min="0" data-i="${i}" value="${(z.t === 'dead' ? Math.max(...z.prof.map(n => n[1])) : +z.h).toFixed(2)}"${dis} title="${z.t === 'dead' ? 'Altura máxima. Al cambiarla el perfil queda plano a esa altura; el perfil se dibuja en la vista en altura' : ''}">`}</td>
          <td>${fmt(area(z))}</td><td>${(a => a ? (z.t === 'del' ? 'limpieza: ' : '') + sgn(a.dv) : 'al aplicar')(!dirty && (u.summary.adjust || []).find(a => z.t === 'del' || z.t === 'lim' ? a.kind === z.t : a.zone === i))}</td><td><button class="small" data-del="${i}" title="Quitar zona"${dis}>×</button></td></tr>`).join('');
      tb.querySelectorAll('select').forEach(s => s.addEventListener('change', () => {
        const z = zones[+s.dataset.i]; z.t = s.value; sel = +s.dataset.i;
        z.h = z.t === 'top' ? defTop(u) : z.t === 'dead' ? DEAD_H : null;
        z.p = z.p.map(q => [q[0], q[1]]); z.prof = undefined; z.profW = undefined; if (z.t === 'dead') z.prof = profOf(z);
        if (z.t === 'del') { z.h0 = -0.5; z.h1 = 9; } else { delete z.h0; delete z.h1; } touch();
      }));
      tb.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => {
        const v = parseFloat(inp.value), z = zones[+inp.dataset.i];
        if (inp.dataset.m) {      // material pegado: altura inferior / superior en todas las esquinas (vacío = toda la altura)
          const c = +inp.dataset.m;
          if (!isFinite(v)) z.p = z.p.map(q => [q[0], q[1]]);
          else { if (!hasH(z)) z.p.forEach(q => { q[2] = 0; q[3] = r2(defTop(u)); }); matFix(z); z.p.forEach(q => { q[c] = r2(v); if (q[3] <= q[2]) { if (c === 2) q[3] = r2(q[2] + 0.05); else q[2] = r2(q[3] - 0.05); } }); }
          sel = +inp.dataset.i; touch(); return;
        }
        if (inp.dataset.k) { if (isFinite(v)) { z[inp.dataset.k] = r2(v); if (z.h1 <= z.h0) z.h1 = r2(z.h0 + 0.05); } sel = +inp.dataset.i; touch(); return; }
        if (isFinite(v)) { z.h = r2(Math.max(z.t === 'dead' ? 0.02 : 0.1, Math.min(4, v))); if (z.t === 'dead') { z.prof.forEach(n => { n[1] = z.h; }); z.profW = undefined; } }
        sel = +inp.dataset.i; touch();
      }));
      tb.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => { zones.splice(+b.dataset.del, 1); sel = -1; touch(); }));
      tb.querySelectorAll('[data-sel]').forEach(b => b.addEventListener('click', () => { sel = sel === +b.dataset.sel ? -1 : +b.dataset.sel; draw(); renderTable(); }));
    }
    /** Coordenadas de la zona seleccionada: puntos en planta y, si es volumen muerto, sus dos perfiles en altura */
    function renderPts() {
      const z = zones[sel], u = ctx.unit(), tP = $('zonaPtsP'), tL = $('zonaPts'), tW = $('zonaPtsW');
      tP.innerHTML = tL.innerHTML = tW.innerHTML = ''; if (!z || !u) return;
      const dis = ctx.canEdit() ? '' : ' disabled', G = u.geom, offD = G.lMin - G.lTail, offW = G.wcc - u.wLeft((G.lTail + G.lFront) / 2);
      const DC = 'Distancia desde la compuerta (m)', WC = 'Distancia desde el costado izquierdo (m)', HC = 'Altura sobre el piso (m)';
      const fill = (tb, title, cols, pts, offs, minN, after) => {
        tb.innerHTML = `<tr><th colspan="${cols.length + 2}">${title}</th></tr><tr><th>Punto</th>${cols.map(t => `<th>${t}</th>`).join('')}<th></th></tr>` +
          pts.map((n, k) => `<tr><td>${k + 1}</td>${cols.map((t, c) => `<td><input type="number" step="${/Altura/.test(t) ? '0.01' : '0.05'}" data-k="${k}" data-c="${c}" value="${(n[c] + (offs[c] || 0)).toFixed(2)}"${dis}${cols.length > 2 ? ' style="width:84px"' : ''}></td>`).join('')}
            <td><button class="small" data-pdel="${k}" title="Quitar punto"${dis}${pts.length <= minN ? ' disabled' : ''}>×</button></td></tr>`).join('');
        tb.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => {
          const v = parseFloat(inp.value), c = +inp.dataset.c, k = +inp.dataset.k;
          if (isFinite(v)) { pts[k][c] = r2(v - (offs[c] || 0)); after(k); }
          touch();
        }));
        tb.querySelectorAll('[data-pdel]').forEach(b => b.addEventListener('click', () => { pts.splice(+b.dataset.pdel, 1); after(); touch(); }));
      };
      const hfix = pr => () => { pr.forEach(n => { n[1] = r2(Math.max(0, Math.min(4, n[1]))); }); pr.sort((a, b) => a[0] - b[0]); };
      matFix(z);
      fill(tP, hasH(z) ? `Zona ${sel + 1} · material pegado: ${2 * z.p.length} puntos (cada esquina con su altura inferior y superior)` : `Zona ${sel + 1} · puntos en planta`, hasH(z) ? [DC, WC, 'Altura inferior (m)', 'Altura superior (m)'] : [DC, WC], z.p, [offD, offW], z.t === 'lim' ? 4 : 3, k => { if (z.t === 'lim') { if (k != null) z.p[3 - k][0] = z.p[k][0]; fixLim(z); } matFix(z); });
      if (z.t !== 'dead') return;
      fill(tL, `Zona ${sel + 1} · perfil longitudinal del volumen muerto (0 = a ras del piso)`, [DC, HC], z.prof, [offD, 0], 2, hfix(z.prof));
      fill(tW, `Zona ${sel + 1} · perfil transversal del volumen muerto`, [WC, HC], ensureW(z), [offW, 0], 2, hfix(z.profW));
    }
    /** Fondo escaneado a lo largo de la zona: en cada tramo de 2 cm, lo más alto que hay dentro de la zona (percentil 90) */
    function scanLine(u, z) {
      const g = u.grid, G = u.geom, b = box(z), out = [];
      const il0 = Math.max(0, Math.floor((b.d0 + G.lMin - g.gl0) / g.cs)), il1 = Math.min(g.NL - 1, Math.floor((b.d1 + G.lMin - g.gl0) / g.cs));
      const iw0 = Math.max(0, Math.floor((b.w0 + G.wcc - g.gw0) / g.cs)), iw1 = Math.min(g.NW - 1, Math.floor((b.w1 + G.wcc - g.gw0) / g.cs));
      for (let il = il0; il <= il1; il++) {
        const d = g.gl0 + (il + 0.5) * g.cs - G.lMin, v = [];
        for (let iw = iw0; iw <= iw1; iw++) { const k = il * g.NW + iw; if (g.mask[k] && Cubicaje.inPoly(z.p, d, g.gw0 + (iw + 0.5) * g.cs - G.wcc)) v.push(Math.min(rawAt(g, k), g.fillTop[k])); }
        if (v.length) { v.sort((a, c) => a - c); out.push([d, v[Math.floor(0.9 * (v.length - 1))]]); }
      }
      return out;
    }
    /** Perfil que sigue el fondo escaneado de la zona, simplificado a pocos puntos; null si ahí el fondo es casi plano */
    function scanProf(u, z) {
      const pts = scanLine(u, z); if (pts.length < 4 || Math.max(...pts.map(p => p[1])) < 0.12) return null;
      const dp = (a, eps) => {
        if (a.length < 3) return a;
        const [x0, y0] = a[0], [x1, y1] = a[a.length - 1]; let best = 0, bi = -1;
        for (let i = 1; i < a.length - 1; i++) { const d = Math.abs(a[i][1] - (y0 + (y1 - y0) * (a[i][0] - x0) / (x1 - x0))); if (d > best) { best = d; bi = i; } }
        return best <= eps ? [a[0], a[a.length - 1]] : dp(a.slice(0, bi + 1), eps).slice(0, -1).concat(dp(a.slice(bi), eps));
      };
      let eps = 0.03, out = dp(pts, eps);
      while (out.length > 7 && eps < 0.3) { eps *= 1.5; out = dp(pts, eps); }
      return out.map(p => [r2(p[0]), r2(Math.max(0, p[1] < 0.03 ? 0 : p[1]))]);
    }

    /** Vista en altura de una zona de volumen muerto: corte longitudinal (editable) y corte transversal de la nube de puntos */
    function drawAlt(u, z, i, clean) {
      const isMat = hasH(z); if (isMat) matFix(z);
      const isDel = !!z && (z.t === 'del' || isMat), R = isMat ? { h0: Math.min(...z.p.map(q => q[2])), h1: Math.max(...z.p.map(q => q[3])) } : z;
      const pln = k => Cubicaje.zonePlane({ p: z.p.map(q => [q[0], q[1], q[k]]) }), loF = isMat ? pln(2) : () => R.h0, hiF = isMat ? pln(3) : () => R.h1;
      const fig = $('zonaAltFig'), show = !!z && (isDel || (z.t === 'dead' && Array.isArray(z.prof) && z.prof.length > 1)) && !(drag && drag.kind === 'new');
      fig.classList.toggle('hidden', !show); alt = null; altM = null; if (!show) return;
      const cv = $('cvZonaAlt'); if (!cv.clientWidth) return;
      $('zonaAltTxt').innerHTML = isMat ? '<b>Vista en altura del material pegado.</b> Gris = nube de puntos dentro de la zona · magenta = puntos que se toman como material y no cuentan (entre la cara inferior y la superior) · azul a trazos = nivel de llenado. <b>Arrastra los puntos</b> para subir o bajar cada extremo del sólido: en el corte longitudinal, el lado de la compuerta o el del frente; en el transversal, el costado izquierdo o el derecho. Cada esquina por separado, en la tabla de abajo.' : isDel ? '<b>Vista en altura de la limpieza.</b> Gris = nube de puntos dentro de la zona · morado = puntos que se quitan (franja entre las dos alturas de la tabla) · azul a trazos = nivel de llenado. Cambia <b>de / a</b> en la tabla para limpiar solo una franja de altura.'
        : '<b>Vista en altura del volumen muerto.</b> Gris = nube de puntos dentro de la zona · marrón = fondo escaneado · azul a trazos = nivel de llenado · naranja = volumen que se resta. <b>Arrastra los puntos</b> para marcar dónde sube y baja; clic en la línea agrega un punto y doble clic lo quita (así se hace un trapecio: pie a 0, cara inclinada y techo plano). El <b>corte transversal</b> se edita igual, para darle costados inclinados.';
      $('btnZonaScan').classList.toggle('hidden', isDel);
      const { ctx: c, w, h } = setupCanvas(cv), g = u.grid, G = u.geom, b = box(z), prof = isDel ? [[b.d0, 0], [b.d1, 0]] : z.prof, V = u.view, col = COL[z.t];
      const kc = Math.max(0, Math.min(g.NL - 1, Math.floor(((b.d0 + b.d1) / 2 + G.lMin - g.gl0) / g.cs))) * g.NW + Math.max(0, Math.min(g.NW - 1, Math.floor(((b.w0 + b.w1) / 2 + G.wcc - g.gw0) / g.cs)));
      const fillH = g.fillTop[kc], yMax = Math.max(fillH, ...prof.map(n => n[1]), 0.5) + (isDel ? 0.75 : 0.2);
      const h0 = isDel ? Math.max(0, R.h0) : 0, h1 = isDel ? Math.min(yMax, R.h1) : 0, inDel = (l, wv, hh) => isDel && Cubicaje.inPoly(z.p, l - G.lMin, wv - G.wcc) && hh >= loF(l - G.lMin, wv - G.wcc) && hh <= hiF(l - G.lMin, wv - G.wcc);
      const dm = (b.d0 + b.d1) / 2, wm = (b.w0 + b.w1) / 2, cy = v => Y(Math.max(0, Math.min(yMax, v))), HOT = isMat ? 'rgba(194,24,91,0.75)' : 'rgba(106,27,154,0.75)';
      const quad = (XF, a0, a1, f0, f1) => {      // sólido en corte: cara inferior y superior (pueden ir inclinadas)
        c.beginPath(); c.moveTo(XF(a0), cy(f0(a0))); c.lineTo(XF(a1), cy(f0(a1))); c.lineTo(XF(a1), cy(f1(a1))); c.lineTo(XF(a0), cy(f1(a0))); c.closePath();
        c.globalAlpha = 0.13; c.fillStyle = col; c.fill(); c.globalAlpha = 1; c.strokeStyle = col; c.lineWidth = 2; c.stroke();
      };
      const pl = 40, pt = 22, pb = 26, wL = Math.round(w * 0.64), x0 = b.d0 - 0.4, x1 = b.d1 + 0.4, off = G.lMin - G.lTail;
      const X = d => pl + (d - x0) / (x1 - x0) * (wL - pl - 10), Y = v => h - pb - v / yMax * (h - pt - pb);
      // cuadrícula y ejes del corte longitudinal
      c.font = '11px Segoe UI'; c.lineWidth = 1;
      for (let y = 0; y <= yMax; y += 0.25) {
        c.strokeStyle = y ? '#eef0ef' : '#9aa39e'; c.beginPath(); c.moveTo(pl, Y(y)); c.lineTo(wL - 10, Y(y)); c.stroke();
        c.fillStyle = '#8a948e'; c.textAlign = 'right'; c.fillText(y.toFixed(2), pl - 5, Y(y) + 4);
      }
      c.textAlign = 'center';
      for (let t = Math.ceil((x0 + off) * 4) / 4; t <= x1 + off; t += 0.25) { const xx = X(t - off); c.strokeStyle = '#eef0ef'; c.beginPath(); c.moveTo(xx, pt); c.lineTo(xx, h - pb); c.stroke(); if (Math.round(t * 4) % 2 === 0) { c.fillStyle = '#8a948e'; c.fillText(t.toFixed(1) + ' m', xx, h - 9); } }
      // nube de puntos dentro del ancho de la zona
      const st = Math.max(1, Math.ceil(V.L.length / 250000)), wa = b.w0 + G.wcc, wb = b.w1 + G.wcc, la = x0 + G.lMin, lb = x1 + G.lMin;
      c.fillStyle = 'rgba(55,62,58,0.30)';
      for (let k = 0; k < V.L.length; k += st) { const hh = V.H[k]; if (hh < 0 || hh > yMax || V.W[k] < wa || V.W[k] > wb || V.L[k] < la || V.L[k] > lb) continue; c.fillStyle = inDel(V.L[k], V.W[k], hh) ? HOT : 'rgba(55,62,58,0.30)'; c.fillRect(X(V.L[k] - G.lMin) - 0.6, Y(hh) - 0.6, 1.3, 1.3); }
      let sl = [];
      if (isDel) {      // franja de altura que se limpia; no hay perfil que dibujar
        quad(X, b.d0, b.d1, v => loF(v, wm), v => hiF(v, wm));
        c.strokeStyle = '#1f6feb'; c.lineWidth = 1; c.setLineDash([6, 4]); c.beginPath(); c.moveTo(pl, Y(fillH)); c.lineTo(wL - 10, Y(fillH)); c.stroke(); c.setLineDash([]);
      } else {
      // fondo escaneado y nivel de llenado
      sl = scanLine(u, z);
      c.strokeStyle = '#5d4037'; c.lineWidth = 1.6; c.beginPath(); sl.forEach((p, k) => k ? c.lineTo(X(p[0]), Y(p[1])) : c.moveTo(X(p[0]), Y(p[1]))); c.stroke();
      c.strokeStyle = '#1f6feb'; c.setLineDash([6, 4]); c.beginPath(); c.moveTo(pl, Y(fillH)); c.lineTo(wL - 10, Y(fillH)); c.stroke(); c.setLineDash([]);
      // sólido del volumen muerto: bajo el perfil, entre los extremos de la zona
      const pf = d => Cubicaje.topProfile(prof, d), ins = prof.filter(n => n[0] > b.d0 && n[0] < b.d1);
      const poly = [[b.d0, pf(b.d0)], ...ins, [b.d1, pf(b.d1)]];
      c.beginPath(); c.moveTo(X(b.d0), Y(0)); poly.forEach(n => c.lineTo(X(n[0]), Y(n[1]))); c.lineTo(X(b.d1), Y(0)); c.closePath();
      c.globalAlpha = 0.22; c.fillStyle = col; c.fill(); c.globalAlpha = 1;
      c.strokeStyle = col; c.lineWidth = 2.5; c.beginPath(); c.moveTo(X(x0), Y(prof[0][1])); prof.forEach(n => c.lineTo(X(n[0]), Y(n[1]))); c.lineTo(X(x1), Y(prof[prof.length - 1][1])); c.stroke();
      c.setLineDash([3, 3]); c.lineWidth = 1; for (const d of [b.d0, b.d1]) { c.beginPath(); c.moveTo(X(d), pt); c.lineTo(X(d), h - pb); c.stroke(); } c.setLineDash([]);
      c.font = '700 11px Segoe UI'; c.textAlign = 'center';
      prof.forEach((n, k) => {
        c.beginPath(); c.arc(X(n[0]), Y(n[1]), clean ? 4 : 6.5, 0, 7); c.fillStyle = k === adrag && aside === 'L' ? col : '#fff'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = col; c.stroke();
        c.fillStyle = '#1b2420'; c.fillText(fmt(n[1]) + ' m', Math.max(pl + 18, Math.min(wL - 28, X(n[0]))), Y(n[1]) - 11);
      });
      }
      c.fillStyle = '#1b2420'; c.font = '600 11px Segoe UI'; c.textAlign = 'left'; c.fillText(`Zona ${i + 1} · corte longitudinal: compuerta ← → frente`, pl, 13);
      // corte transversal (solo lectura): puntos dentro del largo de la zona
      const tx0 = wL + 34, u0 = b.w0 - 0.35, u1 = b.w1 + 0.35, XT = v => tx0 + (v - u0) / (u1 - u0) * (w - tx0 - 8), hMax = isDel ? h1 : Math.max(...prof.map(n => n[1])), hLow = isDel ? h0 : 0;
      c.strokeStyle = '#9aa39e'; c.lineWidth = 1; c.beginPath(); c.moveTo(tx0, Y(0)); c.lineTo(w - 8, Y(0)); c.stroke();
      c.fillStyle = 'rgba(55,62,58,0.30)'; const l0 = b.d0 + G.lMin, l1 = b.d1 + G.lMin, ua = u0 + G.wcc, ub = u1 + G.wcc;
      for (let k = 0; k < V.L.length; k += st) { const hh = V.H[k]; if (hh < 0 || hh > yMax || V.L[k] < l0 || V.L[k] > l1 || V.W[k] < ua || V.W[k] > ub) continue; c.fillStyle = inDel(V.L[k], V.W[k], hh) ? HOT : 'rgba(55,62,58,0.30)'; c.fillRect(XT(V.W[k] - G.wcc) - 0.6, Y(hh) - 0.6, 1.3, 1.3); }
      if (isDel) {
        quad(XT, b.w0, b.w1, v => loF(dm, v), v => hiF(dm, v));
      } else {      // perfil transversal editable; lo que resta es lo que queda bajo los dos perfiles
        const pw = ensureW(z), ph = v => Math.min(hMax, Cubicaje.topProfile(pw, v));
        const pol = [[b.w0, ph(b.w0)], ...pw.filter(n => n[0] > b.w0 && n[0] < b.w1).map(n => [n[0], Math.min(hMax, n[1])]), [b.w1, ph(b.w1)]];
        c.beginPath(); c.moveTo(XT(b.w0), Y(0)); pol.forEach(n => c.lineTo(XT(n[0]), Y(n[1]))); c.lineTo(XT(b.w1), Y(0)); c.closePath();
        c.globalAlpha = 0.22; c.fillStyle = col; c.fill(); c.globalAlpha = 1;
        c.strokeStyle = col; c.lineWidth = 2.5; c.beginPath(); c.moveTo(XT(u0), Y(pw[0][1])); pw.forEach(n => c.lineTo(XT(n[0]), Y(n[1]))); c.lineTo(XT(u1), Y(pw[pw.length - 1][1])); c.stroke();
        c.setLineDash([3, 3]); c.lineWidth = 1; for (const v of [b.w0, b.w1]) { c.beginPath(); c.moveTo(XT(v), pt); c.lineTo(XT(v), h - pb); c.stroke(); } c.setLineDash([]);
        c.font = '700 11px Segoe UI'; c.textAlign = 'center';
        pw.forEach((n, k) => {
          c.beginPath(); c.arc(XT(n[0]), Y(n[1]), clean ? 4 : 6.5, 0, 7); c.fillStyle = k === adrag && aside === 'T' ? col : '#fff'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = col; c.stroke();
          c.fillStyle = '#1b2420'; c.fillText(fmt(n[1]) + ' m', Math.max(tx0 + 18, Math.min(w - 26, XT(n[0]))), Y(n[1]) - 11);
        });
        c.textAlign = 'left'; c.font = '600 11px Segoe UI';
      }
      c.strokeStyle = '#1f6feb'; c.lineWidth = 1; c.setLineDash([6, 4]); c.beginPath(); c.moveTo(tx0, Y(fillH)); c.lineTo(w - 8, Y(fillH)); c.stroke(); c.setLineDash([]);
      c.fillStyle = '#1b2420'; c.fillText('Corte transversal (izq. ← → der.)', tx0, 13);
      c.font = '11px Segoe UI'; c.fillStyle = '#4a554f'; c.fillText(isDel ? `ancho ${fmt(b.w1 - b.w0)} m · ${isMat ? matRango(z) : rango(z)}` : `ancho ${fmt(b.w1 - b.w0)} m · alto máx. ${fmt(hMax)} m`, tx0, h - 9);
      if (isMat) {
        // manijas: en cada corte, las esquinas que caen en el mismo extremo se mueven juntas (cara inferior y cara superior)
        const hs = [], grp = (ax, XF, view) => {
          const idx = z.p.map((q, k) => k).sort((a, e) => z.p[a][ax] - z.p[e][ax]), gs = [];
          for (const k of idx) { const g = gs[gs.length - 1]; if (g && z.p[k][ax] - z.p[g[g.length - 1]][ax] < 0.08) g.push(k); else gs.push([k]); }
          for (const g of gs) for (const cc of [2, 3]) {
            const av = j => g.reduce((t, k) => t + z.p[k][j], 0) / g.length;
            hs.push({ x: XF(av(ax)), y: cy(av(cc)), c: cc, m: g, view, v: av(cc) });
          }
        };
        grp(0, X, 'L'); grp(1, XT, 'T');
        c.font = '700 11px Segoe UI'; c.textAlign = 'center';
        for (const q of hs) {
          const on = mdrag && mdrag.view === q.view && mdrag.c === q.c && mdrag.m.join() === q.m.join();
          c.beginPath(); c.arc(q.x, q.y, clean ? 4 : 6.5, 0, 7); c.fillStyle = on ? col : '#fff'; c.fill(); c.lineWidth = 2.5; c.strokeStyle = col; c.stroke();
          c.fillStyle = '#1b2420'; c.fillText(fmt(q.v) + ' m', q.x, q.y + (q.c === 3 ? -11 : 19));
        }
        c.textAlign = 'left';
        if (!clean) altM = { hs, z, H: py => (h - pb - py) / (h - pt - pb) * yMax, yMax };
      }
      if (!clean && !isDel) alt = { X, Y, D: px => x0 + (px - pl) / (wL - pl - 10) * (x1 - x0), H: py => (h - pb - py) / (h - pt - pb) * yMax, x0, x1, yMax, wL, z, XT, WT: px => u0 + (px - tx0) / (w - tx0 - 8) * (u1 - u0), u0, u1, sl: sl.map(p => [X(p[0]), Y(p[1]), p[0], p[1]]) };
    }
    /** Imágenes del perfil de cada zona de volumen muerto aplicada (para el informe) */
    function profiles(u) {
      const out = [];
      copy(applied(u)).forEach((z, i) => { if (z.t !== 'dead' && !(tec() && z.t === 'del')) return; drawAlt(u, z, i, true); if ($('cvZonaAlt').clientWidth) out.push({ i, title: z.t === 'del' ? 'limpieza manual de puntos (lo que quedó después de quitar), vista en altura' : 'volumen muerto delimitado', src: $('cvZonaAlt').toDataURL('image/png') }); });
      drawAlt(u, zones[sel], sel, false);
      return out;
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
      // puntos escaneados que quedan fuera del contorno interior (paredes, borde y lo que haya alrededor)
      const V = u.view, st = Math.max(1, Math.ceil(V.L.length / 200000)); c.fillStyle = 'rgba(70,78,74,0.35)';
      for (let k = 0; k < V.L.length; k += st) {
        const il = Math.floor((V.L[k] - g.gl0) / g.cs), iw = Math.floor((V.W[k] - g.gw0) / g.cs);
        if (il >= 0 && il < g.NL && iw >= 0 && iw < g.NW && g.mask[il * g.NW + iw]) continue;
        c.fillRect(ox + (V.L[k] - g.gl0) * sc - 0.5, oy + (V.W[k] - g.gw0) * sc - 0.5, 1.1, 1.1);
      }
      bg = { u, w, h, dpr, cv }; return cv;
    }

    /** Dibuja la planta con las zonas. clean = true: solo las aplicadas (para el reporte) */
    function draw(clean) {
      const u = ctx.unit(); if (!u) return;
      if (forUnit !== u) { forUnit = u; zones = copy(applied(u)); dirty = false; if (sel >= zones.length) sel = -1;
        // quitar / devolver puntos ya aplicados: la zona sigue vigente pero no se dibuja, para poder marcar otra encima
        zones.forEach(z => { if (z.t === 'del' || z.t === 'keep') z.done = true; }); if (sel >= 0 && zones[sel].done) sel = -1; tool = null; drag = null; adrag = -1; renderTable(); }
      const cv = $('cvZona'); if (!cv.clientWidth) return;
      const { ctx: c, w, h } = setupCanvas(cv), g = u.grid, G = u.geom, pad = 26;
      const sc = Math.min((w - 2 * pad) / (g.NL * g.cs + 2 * M), (h - 2 * pad - 8) / (g.NW * g.cs + 2 * M)), ox = pad + M * sc, oy = pad + M * sc;
      const X = d => ox + (d + G.lMin - g.gl0) * sc, Y = wv => oy + (wv + G.wcc - g.gw0) * sc;
      plot = { X, Y, D: px => (px - ox) / sc + g.gl0 - G.lMin, W: py => (py - oy) / sc + g.gw0 - G.wcc,
        d0: g.gl0 - G.lMin - M, d1: g.gl0 + g.NL * g.cs - G.lMin + M, w0: g.gw0 - G.wcc - M, w1: g.gw0 + g.NW * g.cs - G.wcc + M, g, G };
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
        if (clean ? z.t === 'del' && !tec() : hidden(i)) return;      // informe: sin la limpieza de puntos
        const col = COL[z.t], on = !clean && i === sel;
        c.beginPath(); z.p.forEach((q, k) => k ? c.lineTo(X(q[0]), Y(q[1])) : c.moveTo(X(q[0]), Y(q[1]))); c.closePath();
        c.globalAlpha = z.t === 'lim' ? 0 : on ? 0.30 : 0.20; c.fillStyle = col; c.fill(); c.globalAlpha = 1;
        c.strokeStyle = col; c.lineWidth = on || z.t === 'lim' ? 2.8 : 2; c.setLineDash(z.t === 'top' ? [6, 4] : z.t === 'lim' ? [9, 4] : []); c.stroke(); c.setLineDash([]);
        if (!clean && ctx.canEdit()) z.p.forEach(q => { c.beginPath(); c.arc(X(q[0]), Y(q[1]), on ? 6 : 4.5, 0, 7); c.fillStyle = '#fff'; c.fill(); c.lineWidth = 2; c.strokeStyle = col; c.stroke(); });
        if (clean && !tec()) return;      // reporte final: el esquema va sin etiquetas de zona
        const mx = z.p.reduce((a, q) => a + q[0], 0) / z.p.length, my = z.t === 'lim' ? z.p[0][1] + 0.18 : z.p.reduce((a, q) => a + q[1], 0) / z.p.length;
        const lbl = `${i + 1}${z.t === 'top' ? ' · ≤ ' + fmt(z.h) + ' m' : z.t === 'dead' ? ' · muerto' : z.t === 'del' ? ' · limpiar' : z.t === 'keep' ? ' · devolver' : z.t === 'lim' ? (clean ? ' · contorno' : ' · contorno (arrastra los lados)') : ''}`;
        c.font = '700 12px Segoe UI'; c.textAlign = 'center'; const tw = c.measureText(lbl).width + 10;
        c.fillStyle = 'rgba(255,255,255,.88)'; c.fillRect(X(mx) - tw / 2, Y(my) - 9, tw, 18); c.fillStyle = col; c.fillText(lbl, X(mx), Y(my) + 4);
      });
      // leyenda: escala de altura del fondo
      c.textAlign = 'left'; c.font = '11px Segoe UI'; const ly = h - 12; let lx = pad;
      for (let k = 0; k < 60; k++) { const t = k / 59; c.fillStyle = `rgb(${Math.round(247 - 160 * t)},${Math.round(243 - 185 * t)},${Math.round(228 - 200 * t)})`; c.fillRect(lx + k * 2, ly - 8, 2, 9); }
      c.strokeStyle = '#b9c0bb'; c.lineWidth = 1; c.strokeRect(lx, ly - 8, 120, 9); lx += 126;
      c.fillStyle = '#4a554f'; const lt = `fondo: 0 → ${fmt(H_SCALE)} m`; c.fillText(lt, lx, ly); lx += c.measureText(lt).width + 12;
      const leg = (col, txt) => { c.fillStyle = col; c.fillRect(lx, ly - 8, 12, 9); lx += 16; c.fillStyle = '#4a554f'; c.fillText(txt, lx, ly); lx += c.measureText(txt).width + 10; };
      leg('#8f989f', 'vol. muerto'); leg(COL.mat, 'material'); leg(COL.top, 'límite de altura'); leg(COL.dead, 'muerto delimitado'); leg(COL.del, 'limpiar'); leg(COL.keep, 'devolver'); leg(COL.lim, 'contorno');
      if (!clean) { sync(u); drawAlt(u, zones[sel], sel, false); }
    }

    // ------------------------------------------------------------ interacción
    const cv = $('cvZona');
    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const clampD = d => r2(Math.max(plot.d0, Math.min(plot.d1, d))), clampW = v => r2(Math.max(plot.w0, Math.min(plot.w1, v)));
    function hitVertex(mx, my) {
      let best = 12, out = null;
      const order = zones.map((_, i) => i).sort((a, b) => (b === sel) - (a === sel));
      for (const i of order) if (!hidden(i)) zones[i].p.forEach((q, k) => { const d = Math.hypot(plot.X(q[0]) - mx, plot.Y(q[1]) - my); if (d < best) { best = d; out = [i, k]; } });
      return out;
    }
    function hitEdge(mx, my) {
      let best = 7, out = null;
      zones.forEach((z, i) => !hidden(i) && z.p.forEach((q, k) => {
        const n = z.p[(k + 1) % z.p.length], ax = plot.X(q[0]), ay = plot.Y(q[1]), bx = plot.X(n[0]), by = plot.Y(n[1]);
        const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1, t = Math.max(0, Math.min(1, ((mx - ax) * (bx - ax) + (my - ay) * (by - ay)) / L2));
        const d = Math.hypot(ax + t * (bx - ax) - mx, ay + t * (by - ay) - my);
        if (d < best) { best = d; out = [i, k + 1]; }
      }));
      return out;
    }
    const hitInside = (d, w) => { for (let i = zones.length - 1; i >= 0; i--) if (zones[i].t !== 'lim' && !hidden(i) && Cubicaje.inPoly(zones[i].p, d, w)) return i; return -1; };
    /** Contorno a mano: los dos puntos de cada extremo comparten la distancia; no se cruzan los lados */
    function fixLim(z) {
      const p = z.p; p[3][0] = p[0][0]; p[2][0] = p[1][0];
      if (p[1][0] < p[0][0] + 1.2) p[1][0] = p[2][0] = r2(p[0][0] + 1.2);
      if (p[3][1] < p[0][1] + 0.6) p[3][1] = r2(p[0][1] + 0.6); if (p[2][1] < p[1][1] + 0.6) p[2][1] = r2(p[1][1] + 0.6);
    }

    cv.addEventListener('pointerdown', e => {
      if (!plot || !ctx.canEdit()) return;
      const [mx, my] = pos(e), d = plot.D(mx), w = plot.W(my), u = ctx.unit();
      if (tool) {
        const a = [clampD(d), clampW(w)];
        zones.push({ t: tool, h: tool === 'top' ? defTop(u) : tool === 'dead' ? DEAD_H : null, p: [a.slice(), a.slice(), a.slice(), a.slice()],
          prof: tool === 'dead' ? [[a[0], DEAD_H], [r2(a[0] + 0.1), DEAD_H]] : undefined });
        if (tool === 'del') { zones[zones.length - 1].h0 = -0.5; zones[zones.length - 1].h1 = 9; }
        sel = zones.length - 1; drag = { kind: 'new', a };
      } else {
        const v = hitVertex(mx, my), ed = v ? null : hitEdge(mx, my);
        if (v) { sel = v[0]; drag = { kind: 'vertex', k: v[1] }; }
        else if (ed && zones[ed[0]].t === 'lim') { sel = ed[0]; drag = { kind: 'side', e: ed[1] - 1, d, w, p0: zones[sel].p.map(q => q.slice()) }; }
        else if (ed) { sel = ed[0]; zones[sel].p.splice(ed[1], 0, [clampD(d), clampW(w)]); matFix(zones[sel]); drag = { kind: 'vertex', k: ed[1] }; dirty = true; }
        else { const i = hitInside(d, w); sel = i; if (i >= 0) drag = { kind: 'move', d, w, p0: zones[i].p.map(q => q.slice()), prof0: zones[i].prof ? zones[i].prof.map(n => n.slice()) : null, profW0: zones[i].profW ? zones[i].profW.map(n => n.slice()) : null }; }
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
      if (!drag) { cv.style.cursor = !ctx.canEdit() ? '' : tool ? 'crosshair' : hitVertex(mx, my) ? 'grab' : (ed => ed && zones[ed[0]].t === 'lim' ? (ed[1] % 2 ? 'ns-resize' : 'ew-resize') : hitInside(d, w) >= 0 ? 'move' : '')(hitEdge(mx, my)); return; }
      const z = zones[sel];
      if (drag.kind === 'new') { const a = drag.a, b = [clampD(d), clampW(w)]; z.p = [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]]; }
      else if (drag.kind === 'side') {      // lado del contorno: frente/compuerta se mueven a lo largo; los costados, a lo ancho
        const e = drag.e, p0 = drag.p0; z.p = p0.map(q => q.slice());
        if (e === 1) z.p[1][0] = z.p[2][0] = clampD(p0[1][0] + d - drag.d);
        else if (e === 3) z.p[0][0] = z.p[3][0] = clampD(p0[0][0] + d - drag.d);
        else for (const k of e === 0 ? [0, 1] : [2, 3]) z.p[k][1] = clampW(p0[k][1] + w - drag.w);
        fixLim(z);
      }
      else if (drag.kind === 'vertex' && z.t === 'lim') { const k = drag.k; z.p[k][0] = clampD(d); z.p[k][1] = clampW(w); z.p[3 - k][0] = z.p[k][0]; fixLim(z); }
      else if (drag.kind === 'vertex') { z.p[drag.k][0] = clampD(d); z.p[drag.k][1] = clampW(w); }
      else { z.p = drag.p0.map(q => [clampD(q[0] + d - drag.d), clampW(q[1] + w - drag.w)].concat(q.slice(2))); if (drag.prof0) { const sh = z.p[0][0] - drag.p0[0][0]; z.prof = drag.prof0.map(n => [r2(n[0] + sh), n[1]]); }
        if (drag.profW0) { const sw = z.p[0][1] - drag.p0[0][1]; z.profW = drag.profW0.map(n => [r2(n[0] + sw), n[1]]); } }
      dirty = true; draw();
    });
    const endDrag = () => {
      if (!drag) return;
      if (drag.kind === 'new') {
        const z = zones[sel], dx = Math.abs(z.p[2][0] - z.p[0][0]), dy = Math.abs(z.p[2][1] - z.p[0][1]);
        if (dx < 0.05 || dy < 0.05) { zones.splice(sel, 1); sel = -1; } else { dirty = true; if (z.t === 'dead') { z.prof = null; z.profW = undefined; z.prof = scanProf(ctx.unit(), z) || profOf(z); } }      // un clic sin arrastrar no crea zona
        tool = null;
      }
      drag = null; draw(); renderTable();
    };
    cv.addEventListener('pointerup', endDrag); cv.addEventListener('pointercancel', endDrag);
    cv.addEventListener('pointerleave', () => { if (!drag) $('zonaInfo').textContent = ''; });
    cv.addEventListener('dblclick', e => {
      if (!plot || !ctx.canEdit()) return;
      const [mx, my] = pos(e), v = hitVertex(mx, my);
      if (v && zones[v[0]].t !== 'lim' && zones[v[0]].p.length > 3) { zones[v[0]].p.splice(v[1], 1); touch(); }
    });
    // ---- vista en altura: arrastrar los puntos del perfil, clic en la línea agrega, doble clic quita
    const ca = $('cvZonaAlt');
    const apos = e => { const r = ca.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const aprof = s => (s === 'T' ? alt.z.profW : alt.z.prof), aX = s => (s === 'T' ? alt.XT : alt.X), aD = s => (s === 'T' ? alt.WT : alt.D);
    const sideOf = mx => (mx > alt.wL ? 'T' : 'L');      // L = corte longitudinal · T = corte transversal
    const ahit = (s, mx, my) => { let k = -1, best = 13; aprof(s).forEach((n, i) => { const d = Math.hypot(aX(s)(n[0]) - mx, alt.Y(n[1]) - my); if (d < best) { best = d; k = i; } }); return k; };
    ca.addEventListener('pointerdown', e => {
      if (!alt || !ctx.canEdit()) return;
      const [mx, my] = apos(e), s = sideOf(mx), pr = aprof(s);
      let k = ahit(s, mx, my);
      if (k < 0) {
        const d = r2(aD(s)(mx)), hl = Cubicaje.topProfile(pr, d); if (Math.abs(alt.Y(hl) - my) > 12) return;
        pr.push([d, r2(hl)]); pr.sort((a, b) => a[0] - b[0]); k = pr.findIndex(n => n[0] === d); dirty = true;
      }
      aside = s; adrag = k; try { ca.setPointerCapture(e.pointerId); } catch (err) { /* puntero ya liberado */ } e.preventDefault(); draw(); renderTable();
    });
    ca.addEventListener('pointermove', e => {
      if (!alt) return; const [mx, my] = apos(e);
      if (adrag < 0) { ca.style.cursor = ctx.canEdit() && ahit(sideOf(mx), mx, my) >= 0 ? 'grab' : ''; return; }
      const s = aside, pr = aprof(s), lo = adrag > 0 ? pr[adrag - 1][0] + 0.02 : (s === 'T' ? alt.u0 : alt.x0), hi = adrag < pr.length - 1 ? pr[adrag + 1][0] - 0.02 : (s === 'T' ? alt.u1 : alt.x1);
      let d = aD(s)(mx), hh = alt.H(my), near = null, best = 8;
      if (s === 'L') for (const q of alt.sl) { const g = Math.hypot(q[0] - mx, q[1] - my); if (g < best) { best = g; near = q; } }      // imán: fondo escaneado (Alt lo desactiva)
      if (near && !e.altKey) { d = near[2]; hh = near[3]; }
      if (hh < 0.03) hh = 0;
      pr[adrag] = [r2(Math.max(lo, Math.min(hi, d))), r2(Math.max(0, Math.min(alt.yMax - 0.02, hh)))];
      dirty = true; draw(); renderTable();
    });
    const aend = () => { if (adrag >= 0) { adrag = -1; draw(); } };
    ca.addEventListener('pointerup', aend); ca.addEventListener('pointercancel', aend);
    ca.addEventListener('dblclick', e => {
      if (!alt || !ctx.canEdit()) return;
      const [mx, my] = apos(e), s = sideOf(mx), k = ahit(s, mx, my); if (k >= 0 && aprof(s).length > 2) { aprof(s).splice(k, 1); touch(); }
    });
    // ---- material pegado con alturas: arrastrar las caras del sólido en los dos cortes
    const mhit = (mx, my) => { let out = null, best = 13; for (const q of altM.hs) { const d = Math.hypot(q.x - mx, q.y - my); if (d < best) { best = d; out = q; } } return out; };
    ca.addEventListener('pointerdown', e => {
      if (!altM || !ctx.canEdit()) return;
      const [mx, my] = apos(e), q = mhit(mx, my); if (!q) return;
      mdrag = { view: q.view, c: q.c, m: q.m.slice(), y0: my, base: q.m.map(k => altM.z.p[k][q.c]) };
      try { ca.setPointerCapture(e.pointerId); } catch (err) { /* puntero ya liberado */ } e.preventDefault(); draw();
    });
    ca.addEventListener('pointermove', e => {
      if (!altM) return; const [mx, my] = apos(e);
      if (!mdrag) { ca.style.cursor = ctx.canEdit() && mhit(mx, my) ? 'ns-resize' : ''; return; }
      const dh = altM.H(my) - altM.H(mdrag.y0), p = altM.z.p;
      mdrag.m.forEach((k, j) => {
        let v = r2(Math.max(mdrag.c === 2 ? -0.2 : 0.05, Math.min(altM.yMax - 0.02, mdrag.base[j] + dh)));
        if (mdrag.c === 2) v = Math.min(v, r2(p[k][3] - 0.05)); else v = Math.max(v, r2(p[k][2] + 0.05));
        p[k][mdrag.c] = v;
      });
      dirty = true; draw(); renderTable();
    });
    const mend = () => { if (mdrag) { mdrag = null; draw(); } };
    ca.addEventListener('pointerup', mend); ca.addEventListener('pointercancel', mend);
    $('btnZonaScan').addEventListener('click', () => {
      const z = zones[sel], u = ctx.unit(); if (!z || z.t !== 'dead' || !u) return;
      const p = scanProf(u, z); if (p) { z.prof = p; touch(); } else $('zonaInfo').textContent = 'En esa zona el fondo escaneado es casi plano: dibuja el perfil a mano.';
    });
    const pick = t => { if (!ctx.unit()) return; tool = tool === t ? null : t; $('zonaBox').open = true; draw(); };
    $('btnZonaMat').addEventListener('click', () => pick('mat'));
    $('btnZonaTop').addEventListener('click', () => pick('top'));
    $('btnZonaDead').addEventListener('click', () => pick('dead'));
    $('btnZonaDel').addEventListener('click', () => pick('del'));
    $('btnZonaKeep').addEventListener('click', () => pick('keep'));
    $('btnZonaLim').addEventListener('click', () => {
      const u = ctx.unit(); if (!u || !ctx.canEdit()) return;
      $('zonaBox').open = true; tool = null; sel = zones.findIndex(z => z.t === 'lim');
      if (sel < 0) {      // arranca en el contorno detectado
        const G = u.geom, wl = l => r2(u.wLeft(l) - G.wcc), wr = l => r2(u.wRight(l) - G.wcc), d0 = r2(G.lTail - G.lMin), d1 = r2(G.lFront - G.lMin);
        zones.push({ t: 'lim', h: null, p: [[d0, wl(G.lTail)], [d1, wl(G.lFront)], [d1, wr(G.lFront)], [d0, wr(G.lTail)]] }); sel = zones.length - 1; dirty = true;
      }
      $('zonaInfo').textContent = 'Arrastra los lados o las esquinas de la línea a trazos hasta donde se debe medir el volco y pulsa Aplicar y recalcular.';
      draw(); renderTable();
    });
    $('btnZonaClear').addEventListener('click', () => { zones = []; sel = -1; tool = null; touch(); });
    $('btnZonaCancel').addEventListener('click', () => { forUnit = null; draw(); });
    $('btnZonaApply').addEventListener('click', () => { if (dirty) ctx.apply(zones.length ? copy(zones) : null); });
    $('zonaBox').addEventListener('toggle', () => draw());
    window.addEventListener('resize', () => { if (forUnit && ctx.unit() === forUnit) draw(); });

    return { draw, text, describe, applied, adjustTable, profiles, pending: () => dirty };
  };
})(window);
