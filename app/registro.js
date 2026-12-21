/* =========================================================================
   Registro de cubicaciones: arma un registro compacto (resultado + nube 3D
   recortada al volco + estado) y lo guarda en el navegador (IndexedDB) para
   consultarlo después desde el historial con su modelo 3D.
   ========================================================================= */
(function (global) {
  'use strict';

  const MAX_VIEW_POINTS = 900000;   // puntos guardados para el 3D (suficiente detalle, archivos ~5–7 MB)

  /** Construye un volco (resultado + nube recortada + estado) a partir del análisis */
  function buildUnit(result, cloud, capture) {
    const r = result, G = r.geom, { W, L, H } = r.local, n = W.length;
    // --- Recorte: solo puntos dentro del volco (paredes ±20 cm, hasta 70 cm sobre el borde)
    const hMax = Math.max(r.rimHeightTail, r.rimHeightFront, isFinite(G.frontTop) ? G.frontTop : 0) + 0.7;
    const keep = [];
    for (let i = 0; i < n; i++) {
      const l = L[i], w = W[i], h = H[i];
      if (l < G.lTail - 0.25 || l > G.lFront + 0.35 || h < -0.15 || h > hMax) continue;
      if (w < r.wLeft(l) - 0.2 || w > r.wRight(l) + 0.2) continue;
      keep.push(i);
    }
    const step = Math.max(1, keep.length / MAX_VIEW_POINTS);
    const m = Math.floor(keep.length / step);
    const pos = new Int16Array(m * 3), col = new Uint8Array(m * 3);
    const Lv = new Float32Array(m), Hv = new Float32Array(m), Wv = new Float32Array(m);
    for (let k = 0; k < m; k++) {
      const i = keep[Math.floor(k * step)];
      pos[3 * k] = Math.round(L[i] * 1000); pos[3 * k + 1] = Math.round(H[i] * 1000); pos[3 * k + 2] = Math.round(W[i] * 1000);
      Lv[k] = L[i]; Hv[k] = H[i]; Wv[k] = W[i];
      col[3 * k] = cloud.rgb[3 * i]; col[3 * k + 1] = cloud.rgb[3 * i + 1]; col[3 * k + 2] = cloud.rgb[3 * i + 2];
    }
    // --- Estado del volco
    const cond = EstadoVolco.analyze(r);
    const devF = EstadoVolco.pointDeviation(cond, r, Lv, Hv, Wv);
    const dev = new Int16Array(m);
    for (let k = 0; k < m; k++) dev[k] = isNaN(devF[k]) ? -32768 : Math.max(-32767, Math.min(32767, Math.round(devF[k] * 10000)));

    const wf = (capture.meta_data && capture.meta_data.world_frame) || {};
    const summary = {};
    ['volume', 'area', 'length', 'widthMid', 'widthAvg', 'meanDepth', 'depthCenter', 'tailDrop', 'tailTop', 'frontTop',
      'rimHeightTail', 'rimHeightFront', 'pitchDeg', 'rollDeg', 'holePct', 'excludedVolume', 'excludedArea', 'deadManual', 'adjust', 'matPoints', 'manualContour', 'removedManual', 'restoredPoints', 'restoredArea', 'overhangPct', 'rimInliers', 'rimSamples', 'rimRms', 'points']
      .forEach(k => summary[k] = r[k]);
    summary.breakdown = Object.assign({}, r.breakdown);
    summary.removedPoints = n - keep.length;

    const g = r.grid;
    return {
      scan: { id: capture.id, name: capture.name, date: capture.capture_date, location: wf.locationText || '',
        lat: wf.latitude ?? null, lon: wf.longitude ?? null, duration: capture.duration },
      opts: Object.assign({}, r.opts),
      summary,
      grid: { NW: g.NW, NL: g.NL, cs: g.cs, gw0: g.gw0, gl0: g.gl0, mask: g.mask, filled: g.filled, dead: g.dead,
        bottom: g.bottom, top: g.top, fillTop: g.fillTop, depth: g.depth, zone: g.zone || null, raw: g.raw || null },
      geom: Object.assign({}, G),
      rim: { L: r.rim.L, W: r.rim.W, H: r.rim.H, inliers: r.rim.inliers },
      // marco local → mundo: permite recalcular después con la nube guardada (punto = p0 + w·dirW + l·dirL + h·nUp)
      frame: { p0: r.frame.p0.slice(), dirW: r.frame.dirW.slice(), dirL: r.frame.dirL.slice(), nUp: r.frame.nUp.slice() },
      view: { n: m, pos, col, dev },
      condition: cond,
    };
  }
  /** "Escaneo" reconstruido con la nube guardada de un volco, para recalcular un registro del historial sin
   *  volver a cargar la carpeta. Con frame (registros desde v2.10) los puntos vuelven a su posición original;
   *  sin él quedan en el marco del volco (piso horizontal): sirve para el tope, no para el criterio Horizontal. */
  function slotFromUnit(u) {
    const v = u.view, n = v.n, f = u.frame || null, xyz = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const l = v.pos[3 * k] / 1000, h = v.pos[3 * k + 1] / 1000, w = v.pos[3 * k + 2] / 1000;
      if (f) for (let j = 0; j < 3; j++) xyz[3 * k + j] = f.p0[j] + w * f.dirW[j] + l * f.dirL[j] + h * f.nUp[j];
      else { xyz[3 * k] = l; xyz[3 * k + 1] = h; xyz[3 * k + 2] = w; }
    }
    const sc = u.scan, s = u.summary;
    return { cloud: { xyz, rgb: v.col, count: n }, label: sc.name,
      capture: { id: sc.id, name: sc.name, capture_date: sc.date, duration: sc.duration,
        meta_data: { world_frame: { locationText: sc.location, latitude: sc.lat, longitude: sc.lon } } },
      saved: { frame: !!f, points: s.points, removedPoints: s.removedPoints, pitchDeg: s.pitchDeg, rollDeg: s.rollDeg } };
  }
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : 'r' + Date.now() + Math.random().toString(16).slice(2));
  const head = (tipo, form) => ({ id: newId(), createdAt: new Date().toISOString(), tipo, form: Object.assign({}, form || {}), photo: null, photos: [], thumb: null });

  /** Registro de una volqueta sencilla: los datos del volco van en el propio registro
   *  (mismo formato de siempre: los registros anteriores siguen abriendo). */
  function build(result, cloud, capture, form) {
    return Object.assign(head('volqueta', form), buildUnit(result, cloud, capture));
  }
  /** Registro de una tractomula de doble volco: units = [volco delantero, volco trasero] */
  function buildDual(units, form) {
    const rec = head('tractomula', form);
    rec.units = units;
    return aggregate(rec);
  }
  /** Volcos de un registro: uno (el propio registro) en volqueta, dos en tractomula */
  const units = rec => rec.units || [rec];
  const RATE = ['Bueno', 'Regular', 'Con daños'];
  /** Tractomula: totales del conjunto (los usan el historial, el CSV y el reporte) */
  function aggregate(rec) {
    if (!rec.units) return rec;
    const us = rec.units, sum = f => us.reduce((a, u) => a + (f(u) || 0), 0);
    const vol = sum(u => u.summary.volume), area = sum(u => u.summary.area);
    rec.scan = us[0].scan; rec.opts = us[0].opts;
    rec.summary = {
      volume: vol, area, length: sum(u => u.summary.length), widthMid: sum(u => u.summary.widthMid) / us.length,
      meanDepth: area ? vol / area : 0, depthCenter: Math.max(...us.map(u => u.summary.depthCenter)),
      points: sum(u => u.summary.points), removedPoints: sum(u => u.summary.removedPoints),
      breakdown: { boxVolume: sum(u => u.summary.breakdown.boxVolume), dead: sum(u => u.summary.breakdown.dead) },
    };
    const cArea = sum(u => u.condition.surfaces.reduce((a, s) => a + s.area, 0));
    rec.condition = {
      rating: RATE[Math.max(...us.map(u => RATE.indexOf(u.condition.rating)))],
      totalDents: sum(u => u.condition.totalDents), maxAbs: Math.max(...us.map(u => u.condition.maxAbs)),
      pctOver: cArea ? sum(u => u.condition.pctOver * u.condition.surfaces.reduce((a, s) => a + s.area, 0)) / cArea : 0,
    };
    if (us.every(u => u.fill)) {
      const v = sum(u => u.fill.volume);
      rec.fill = { pct: vol ? 100 * v / vol : 0, volume: v, capacity: vol, height: Math.max(...us.map(u => u.fill.height)),
        toRim: Math.min(...us.map(u => u.fill.toRim)), dead: sum(u => u.fill.dead), gross: sum(u => u.fill.gross) };
    }
    return rec;
  }

  const hidden = (o, props) => { for (const k in props) Object.defineProperty(o, k, { value: props[k], enumerable: false, writable: true, configurable: true }); };
  /** Agrega funciones y arreglos derivados (no se guardan: propiedades no enumerables) */
  function hydrate(rec) {
    if (!rec.tipo) rec.tipo = rec.units ? 'tractomula' : 'volqueta';
    if (!rec.photos) rec.photos = rec.photo ? [rec.photo] : [];
    units(rec).forEach(hydrateUnit);
    return rec;
  }
  function hydrateUnit(rec) {
    const G = rec.geom;
    hidden(rec, { wLeft: l => G.leftLine[0] + G.leftLine[1] * l, wRight: l => G.rightLine[0] + G.rightLine[1] * l });
    if (!rec.view.L) {
      const { n, pos } = rec.view, Lv = new Float32Array(n), Hv = new Float32Array(n), Wv = new Float32Array(n);
      for (let k = 0; k < n; k++) { Lv[k] = pos[3 * k] / 1000; Hv[k] = pos[3 * k + 1] / 1000; Wv[k] = pos[3 * k + 2] / 1000; }
      Object.defineProperties(rec.view, { L: { value: Lv, enumerable: false, writable: true }, H: { value: Hv, enumerable: false, writable: true }, W: { value: Wv, enumerable: false, writable: true } });
    }
    // objeto compatible con las funciones de llenado
    hidden(rec, { calc: { grid: rec.grid, depthCenter: rec.summary.depthCenter, volume: rec.summary.volume } });
    return rec;
  }

  // ------------------------------------------------------------------ IndexedDB
  const DB = 'cubicaje_volquetas', VER = 2;
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const rq = indexedDB.open(DB, VER);
      rq.onupgradeneeded = () => {
        const d = rq.result;
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('data')) d.createObjectStore('data', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('settings')) d.createObjectStore('settings', { keyPath: 'k' });
      };
      rq.onsuccess = () => res(rq.result);
      rq.onerror = () => rej(rq.error);
    });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
    return dbp;
  }
  const tx = (d, stores, mode, fn) => new Promise((res, rej) => {
    const t = d.transaction(stores, mode); let out; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    out = fn(t);
  });
  const reqP = rq => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });

  function metaOf(rec) {
    const s = rec.summary;
    const us = units(rec).map(u => ({ scan: u.scan.name, volume: u.summary.volume, fillPct: u.fill ? u.fill.pct : 100,
      finalVolume: u.fill ? u.fill.volume : u.summary.volume, length: u.summary.length, width: u.summary.widthMid, rating: u.condition.rating, tope: (u.opts && u.opts.planeMode) || 'rim' }));
    return { id: rec.id, createdAt: rec.createdAt, updatedAt: rec.savedAt || new Date().toISOString(), scan: rec.scan, form: rec.form, opts: rec.opts,
      tipo: rec.tipo || 'volqueta', units: us, scanIds: units(rec).map(u => u.scan.id),
      volume: s.volume, fillPct: rec.fill ? rec.fill.pct : 100, finalVolume: rec.fill ? rec.fill.volume : s.volume,
      fillHeight: rec.fill ? rec.fill.height : s.depthCenter, box: s.breakdown.boxVolume, dead: s.breakdown.dead, length: s.length, width: s.widthMid, depth: s.meanDepth,
      rating: rec.condition.rating, dents: rec.condition.totalDents, condPct: rec.condition.pctOver, thumb: rec.thumb, consec: rec.consec || null,
      excluded: units(rec).reduce((t, u) => t + (u.summary.excludedVolume || 0), 0) };
  }

  async function save(rec) {
    const d = await db();
    const data = Object.assign({}, rec); delete data.wLeft; delete data.wRight; delete data.calc;
    await tx(d, ['meta', 'data'], 'readwrite', t => { t.objectStore('meta').put(metaOf(rec)); t.objectStore('data').put(data); });
  }
  async function list() {
    const d = await db();
    const all = await tx(d, ['meta'], 'readonly', t => reqP(t.objectStore('meta').getAll()));
    return (await all).sort((a, b) => String(b.form.fecha || b.createdAt).localeCompare(String(a.form.fecha || a.createdAt)) || b.createdAt.localeCompare(a.createdAt));
  }
  async function get(id) {
    const d = await db();
    const rec = await (await tx(d, ['data'], 'readonly', t => reqP(t.objectStore('data').get(id))));
    return rec ? hydrate(rec) : null;
  }
  async function remove(id) {
    const d = await db();
    await tx(d, ['meta', 'data'], 'readwrite', t => { t.objectStore('meta').delete(id); t.objectStore('data').delete(id); });
  }

  // ------------------------------------------------------------------ archivo .cubicaje
  // Formato: gzip( "CUBV1" + uint32 longitud encabezado + JSON + bloques binarios ).
  // Los arreglos tipados se guardan en binario; el resto como JSON.
  const MAGIC = 'CUBV1';
  const TA = { Float32Array, Float64Array, Int16Array, Uint8Array, Int32Array, Uint32Array };
  function serialize(rec) {
    const blobs = []; let off = 0;
    const data = Object.assign({}, rec); delete data.wLeft; delete data.wRight; delete data.calc;
    const json = JSON.stringify(data, (k, v) => {
      if (ArrayBuffer.isView(v)) {
        const type = v.constructor.name, bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice();
        const pad = (8 - (off % 8)) % 8; if (pad) { blobs.push(new Uint8Array(pad)); off += pad; }
        blobs.push(bytes); const ref = { __ta: type, off, len: v.length }; off += bytes.byteLength; return ref;
      }
      if (typeof v === 'number' && !isFinite(v)) return { __num: String(v) };
      return v;
    });
    const head = new TextEncoder().encode(json), hl = new Uint8Array(4); new DataView(hl.buffer).setUint32(0, head.length, true);
    return new Blob([MAGIC, hl, head, ...blobs]);
  }
  async function gzipBlob(blob) {
    if (!global.CompressionStream) return blob;
    return new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
  }
  async function toFileBlob(rec) { return gzipBlob(serialize(rec)); }
  async function fromFileBlob(blob) {
    let buf = await blob.arrayBuffer(), u8 = new Uint8Array(buf);
    if (u8[0] === 0x1f && u8[1] === 0x8b) { buf = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); u8 = new Uint8Array(buf); }
    if (new TextDecoder().decode(u8.subarray(0, 5)) !== MAGIC) throw new Error('El archivo no es un registro de cubicación válido.');
    const hlen = new DataView(buf, 5, 4).getUint32(0, true), base = 9 + hlen;
    const json = new TextDecoder().decode(u8.subarray(9, base));
    const rec = JSON.parse(json, (k, v) => {
      if (v && typeof v === 'object' && v.__ta) { const C = TA[v.__ta]; return new C(buf.slice(base + v.off, base + v.off + v.len * C.BYTES_PER_ELEMENT)); }
      if (v && typeof v === 'object' && v.__num) return Number(v.__num);
      return v;
    });
    return rec;
  }
  function fileName(rec) {
    const p = String(rec.form.placa || rec.scan.name || 'SIN_PLACA').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return `${p}_${rec.form.fecha || rec.createdAt.slice(0, 10)}_${rec.id.slice(0, 8)}.cubicaje`;
  }
  async function download(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  // ------------------------------------------------------------------ carpeta de respaldo (File System Access)
  async function setting(key, val) {
    const d = await db();
    if (val === undefined) return tx(d, ['settings'], 'readonly', t => reqP(t.objectStore('settings').get(key))).then(r => r && r.v);
    return tx(d, ['settings'], 'readwrite', t => { t.objectStore('settings').put({ k: key, v: val }); });
  }
  const folderSupported = () => typeof global.showDirectoryPicker === 'function';
  async function chooseFolder() {
    const h = await global.showDirectoryPicker({ id: 'cubicaje-respaldo', mode: 'readwrite' });
    await setting('folder', h); return h;
  }
  async function getFolder() { try { return await setting('folder'); } catch (e) { return null; } }
  /** Verifica (y si hace falta solicita) permiso de escritura. Debe llamarse tras un clic del usuario. */
  async function folderReady(h, ask) {
    if (!h) return false;
    let p = await h.queryPermission({ mode: 'readwrite' });
    if (p === 'prompt' && ask) p = await h.requestPermission({ mode: 'readwrite' });
    return p === 'granted';
  }
  async function writeFile(dir, name, blob) {
    const fh = await dir.getFileHandle(name, { create: true }), w = await fh.createWritable();
    await w.write(blob); await w.close();
  }
  // ------------------------------------------------------------------ ZIP sin compresión (respaldos)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8, c = 0xFFFFFFFF) { for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return c; }
  /** entries: [{ name: 'carpeta/archivo', blob }] → Blob ZIP (método 0: los escaneos y PNG ya vienen comprimidos) */
  async function makeZip(entries) {
    const enc = new TextEncoder(), parts = [], central = []; let off = 0;
    const now = new Date(), dt = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)),
      dd = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate());
    for (const e of entries) {
      const name = enc.encode(e.name), size = e.blob.size;
      let c = 0xFFFFFFFF; const CH = 8 << 20;
      for (let p = 0; p < size; p += CH) c = crc32(new Uint8Array(await e.blob.slice(p, p + CH).arrayBuffer()), c);
      c = (c ^ 0xFFFFFFFF) >>> 0;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, dt, true); lh.setUint16(12, dd, true); lh.setUint32(14, c, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, dt, true); ch.setUint16(14, dd, true); ch.setUint32(16, c, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
      parts.push(lh.buffer, name, e.blob); central.push(ch.buffer, name);
      off += 30 + name.length + size;
    }
    const cdSize = central.reduce((s, x) => s + (x.byteLength ?? x.length), 0), end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
  }

  // ------------------------------------------------------------------ carpeta por placa
  // <respaldo>/<PLACA>/PLACA_fecha_id.cubicaje · PLACA_fecha_id_informe.html · PLACA_fecha_id_escaneo_LIDAR[_volcoN].zip
  const placaDir = rec => String(rec.form.placa || rec.scan.name || 'SIN_PLACA').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'SIN_PLACA';
  const baseName = rec => fileName(rec).replace(/\.cubicaje$/, '');
  /** Archivos del respaldo de una cubicación: [{ name, blob }] (informe y escaneos opcionales) */
  async function backupEntries(rec, extras) {
    const b = baseName(rec), out = [{ name: b + '.cubicaje', blob: await toFileBlob(rec) }];
    if (extras && extras.informe) out.push({ name: b + '_informe.html', blob: extras.informe });
    for (const s of (extras && extras.escaneos) || []) out.push({ name: b + '_escaneo_LIDAR' + (s.suf || '') + '.zip', blob: s.blob });
    return out;
  }
  async function backupToFolder(h, rec, csvText, extras) {
    if (rec) {
      const id8 = rec.id.slice(0, 8), dir = await h.getDirectoryHandle(placaDir(rec), { create: true });
      const nuevos = await backupEntries(rec, extras), escribe = new Set(nuevos.map(e => e.name));
      const tipo = n => n.endsWith('.cubicaje') ? 'c' : n.includes('_informe') ? 'i' : n.replace(/^.*(_escaneo_LIDAR.*)$/, '$1');
      // archivos anteriores de esta cubicación (otra placa/fecha, o la carpeta "registros" de versiones viejas)
      for await (const [dn, d] of h.entries()) {
        if (d.kind !== 'directory') continue;
        for await (const [name, fh] of d.entries()) {
          if (fh.kind !== 'file' || !name.includes('_' + id8) || (dn === dir.name && escribe.has(name))) continue;
          const t = tipo(name), reemplazo = nuevos.find(e => tipo(e.name) === t);
          if (!reemplazo) {
            // p. ej. el escaneo, que no se vuelve a tener al reabrir un registro: se conserva y se mueve/renombra
            // si cambió la placa o la fecha (se copia a memoria antes de borrar el original)
            const nn = baseName(rec) + (t === 'c' ? '.cubicaje' : t === 'i' ? '_informe.html' : t);
            if (dn === dir.name && name === nn) continue;
            nuevos.push({ name: nn, blob: new Blob([await (await fh.getFile()).arrayBuffer()]) });
          }
          try { await d.removeEntry(name); } catch (e) { }
        }
      }
      for (const e of nuevos) await writeFile(dir, e.name, e.blob);
    }
    if (csvText != null) await writeFile(h, 'historial_cubicaciones.csv', new Blob(['﻿' + csvText], { type: 'text/csv' }));
  }
  /** Al borrar del historial solo se quita el .cubicaje: el informe y el escaneo quedan como soporte */
  async function removeFromFolder(h, id) {
    for await (const [, d] of h.entries()) {
      if (d.kind !== 'directory') continue;
      for await (const [name] of d.entries()) if (name.includes(id.slice(0, 8)) && name.endsWith('.cubicaje')) { try { await d.removeEntry(name); } catch (e) { } }
    }
  }
  async function readFolderFiles(h) {
    const out = [];
    for await (const [, d] of h.entries()) {
      if (d.kind !== 'directory') continue;
      for await (const [name, fh] of d.entries()) if (fh.kind === 'file' && name.endsWith('.cubicaje')) out.push(await fh.getFile());
    }
    return out;
  }
  /** Respaldo para tableta/celular (sin acceso a carpetas): un ZIP con la carpeta de la placa */
  async function backupZip(rec, extras) {
    const p = placaDir(rec), es = await backupEntries(rec, extras);
    return { name: baseName(rec) + '_respaldo.zip', blob: await makeZip(es.map(e => ({ name: p + '/' + e.name, blob: e.blob }))) };
  }
  /** Importa archivos .cubicaje; devuelve { nuevos, actualizados, errores } */
  async function importFiles(files) {
    const res = { nuevos: 0, actualizados: 0, errores: [] };
    const existing = new Map((await list()).map(m => [m.id, m]));
    for (const f of files) {
      try {
        const rec = await fromFileBlob(f);
        const prev = existing.get(rec.id);
        if (prev && String(prev.updatedAt || '') >= String(rec.savedAt || '')) continue; // ya está igual o más reciente
        await save(rec); prev ? res.actualizados++ : res.nuevos++;
      } catch (e) { res.errores.push(f.name + ': ' + e.message); }
    }
    return res;
  }

  global.Registro = { slotFromUnit, build, build0: form => head('volqueta', form), buildUnit, buildDual, units, aggregate, hydrate, save, list, get, remove, toFileBlob, fromFileBlob, fileName, download,
    folderSupported, chooseFolder, getFolder, folderReady, backupToFolder, removeFromFolder, readFolderFiles, importFiles, setting,
    makeZip, backupZip, backupEntries, placaDir, baseName };
})(window);
