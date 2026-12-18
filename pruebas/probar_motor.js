/* Prueba del motor de cálculo con escaneos reales de SiteScape (Node 18+).

   Uso:
     node pruebas/probar_motor.js <carpeta_escaneo_1> [<carpeta_escaneo_2>]

   - Con una carpeta: calcula la capacidad a ras, el estado del volco y la tabla de aforo.
   - Con dos carpetas: además arma un "tráiler de doble volco" sintético (los dos volcos en
     línea, separados 0,5 m, en una sola nube) y comprueba que splitDual los separa y que cada
     mitad da el mismo volumen que su escaneo original.
*/
'use strict';
const fs = require('fs'), path = require('path');
global.window = global;
require('../app/cubicaje.js');
require('../app/estado.js');
require('../app/registro.js');

function load(dir) {
  const capture = JSON.parse(fs.readFileSync(path.join(dir, 'capture.json'), 'utf8'));
  const m = (capture.models || []).find(x => x.file_format === 'floatposition');
  const b = fs.readFileSync(path.join(dir, m ? m.file_path : 'Cloud.log'));
  const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  return { capture, cloud: Cubicaje.readCloudLog(buf) };
}
const f3 = v => v.toFixed(3);
let fail = 0;
const check = (name, ok, detail) => { console.log(`${ok ? '  OK  ' : ' FALLA'} ${name}${detail ? ' · ' + detail : ''}`); if (!ok) fail++; };

const dirs = process.argv.slice(2);
if (!dirs.length) { console.error('Indica al menos una carpeta de escaneo.'); process.exit(2); }

const scans = dirs.map(d => {
  const t0 = Date.now(), { capture, cloud } = load(d), r = Cubicaje.analyze(cloud);
  const cond = EstadoVolco.analyze(r);
  console.log(`\n${capture.name}: ${cloud.count.toLocaleString()} puntos · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`  capacidad a ras ${f3(r.volume)} m³ · ${f3(r.length)} × ${f3(r.widthMid)} × ${f3(r.depthCenter)} m · muerto ${f3(-r.breakdown.dead)} m³ · estado ${cond.rating} (${cond.totalDents} golpes)`);
  const af = Cubicaje.aforo(r, 0.10);
  console.log('  aforo (distancia al borde → m³): ' + af.map(a => `${(a.toRim * 100).toFixed(0)}cm=${a.volume.toFixed(2)}`).join('  '));
  check('volumen en rango de volqueta', r.volume > 4 && r.volume < 40, f3(r.volume));
  check('aforo decreciente y empieza en la capacidad a ras', af[0].volume === r.volume && af.every((a, i) => !i || a.volume <= af[i - 1].volume + 1e-9));
  return { capture, cloud, r };
});

// Tope personalizado (realces irregulares): línea quebrada distancia → altura sobre el piso
{
  const { cloud, r } = scans[0], len = r.geom.lMax - r.geom.lMin, h = r.depthCenter;
  console.log('\nTope personalizado · ' + scans[0].capture.name);
  const flat = Cubicaje.analyze(cloud, { planeMode: 'custom', topNodes: [[0, h], [len, h]] });
  const low = Cubicaje.analyze(cloud, { planeMode: 'custom', topNodes: [[len, h - 0.10], [0, h - 0.10]] });
  const ramp = Cubicaje.analyze(cloud, { planeMode: 'custom', topNodes: [[0, h - 0.30], [1.0, h], [len, h]] });
  const none = Cubicaje.analyze(cloud, { planeMode: 'custom', topNodes: [] });
  console.log(`  borde ${f3(r.volume)} · tope plano a ${f3(h)} m: ${f3(flat.volume)} · 10 cm más bajo: ${f3(low.volume)} · rampa de 30 cm en el primer metro: ${f3(ramp.volume)}`);
  check('tope plano a la altura del centro ≈ borde automático (±3 %)', Math.abs(flat.volume - r.volume) / r.volume < 0.03, f3(flat.volume));
  const d = flat.volume - low.volume, exp = flat.area * 0.10;
  check('bajar el tope 10 cm resta ≈ área × 0,10', Math.abs(d - exp) / exp < 0.08, `${f3(d)} vs ${f3(exp)}`);
  const dr = flat.volume - ramp.volume, expR = 0.5 * 0.30 * 1.0 * flat.widthMid;
  check('rampa hacia la compuerta resta ≈ cuña de 30 cm × 1 m (±0,12 m³)', dr > 0 && Math.abs(dr - expR) < 0.12, `${f3(dr)} vs ${f3(expR)}`);
  check('el llenado parte de 0 y llega a la capacidad', Math.abs(Cubicaje.volumeAtDrop(ramp, 0) - ramp.volume) < 1e-6 && Cubicaje.volumeAtDrop(ramp, ramp.depthCenter) < 0.02 * ramp.volume, 'residuo ' + f3(Cubicaje.volumeAtDrop(ramp, ramp.depthCenter)));
  check('sin puntos válidos usa el borde de las paredes', none.opts.planeMode === 'rim' && Math.abs(none.volume - r.volume) < 1e-9);
}

if (scans.length >= 2) {
  console.log('\nTráiler de doble volco sintético (dos volcos en línea, 0,5 m de separación)');
  // cada volco se lleva a su marco local (x = largo, y = altura, z = ancho) y se recorta a su entorno
  const local = ({ cloud, r }, shiftL) => {
    const { W, L, H } = r.local, G = r.geom, keep = [];
    for (let i = 0; i < W.length; i++) {
      if (L[i] < G.lTail - 0.2 || L[i] > G.lFront + 0.2 || H[i] < -0.1 || H[i] > 2.6) continue;
      if (W[i] < r.wLeft(L[i]) - 0.2 || W[i] > r.wRight(L[i]) + 0.2) continue;
      keep.push(i);
    }
    const xyz = new Float32Array(keep.length * 3), rgb = new Uint8Array(keep.length * 3);
    keep.forEach((i, k) => {
      xyz[3 * k] = L[i] + shiftL; xyz[3 * k + 1] = H[i]; xyz[3 * k + 2] = W[i] - G.wcc;
      rgb.set(cloud.rgb.subarray(3 * i, 3 * i + 3), 3 * k);
    });
    return { xyz, rgb };
  };
  const [a, b] = scans;
  // B atrás (su frente termina en x = -0,45), A adelante (su compuerta empieza en x = +0,45): separación 0,5 m entre paredes
  const pb = local(b, -b.r.geom.lFront - 0.45), pa = local(a, -a.r.geom.lTail + 0.45);
  const n = (pa.xyz.length + pb.xyz.length) / 3, xyz = new Float32Array(n * 3), rgb = new Uint8Array(n * 3);
  xyz.set(pb.xyz); xyz.set(pa.xyz, pb.xyz.length); rgb.set(pb.rgb); rgb.set(pa.rgb, pb.rgb.length);
  const t0 = Date.now(), sp = Cubicaje.splitDual({ xyz, rgb, count: n, blocks: 0 });
  console.log(`  separación detectada: tramo sin piso de ${sp.gap.toFixed(2)} m · largo total ${sp.length.toFixed(2)} m · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  let rs = sp.parts.map(p => Cubicaje.analyze(p));
  if (!Cubicaje.frontFirst(rs[0], rs[1])) rs = [rs[1], rs[0]];
  const [front, rear] = rs;
  console.log(`  volco 1 (delantero) ${f3(front.volume)} m³ · volco 2 (trasero) ${f3(rear.volume)} m³ · total ${f3(front.volume + rear.volume)} m³`);
  const dA = Math.abs(front.volume - a.r.volume) / a.r.volume * 100, dB = Math.abs(rear.volume - b.r.volume) / b.r.volume * 100;
  check(`volco delantero = ${a.capture.name}`, dA < 1.5, `dif. ${dA.toFixed(2)} %`);
  check(`volco trasero = ${b.capture.name}`, dB < 1.5, `dif. ${dB.toFixed(2)} %`);
  let threw = false; try { Cubicaje.splitDual(a.cloud); } catch (e) { threw = true; console.log('  un solo volco → ' + e.message); }
  check('un escaneo con un solo volco no se separa', threw);
}
// Zonas en planta: material pegado (no resta) y límite de altura por zona
{
  const { cloud, capture, r } = scans[0], G = r.geom, len = G.lFront - G.lMin;
  console.log('\nZonas en planta · ' + capture.name);
  const sq = (d0, d1, w0, w1) => [[d0, w0], [d1, w0], [d1, w1], [d0, w1]];
  const a = Cubicaje.analyze(cloud, { zones: [{ t: 'mat', p: sq(2, 3, -0.5, 0.5) }] });
  check('zona de material sobre piso limpio casi no cambia la capacidad (±0,3 %)', Math.abs(a.volume / r.volume - 1) < 0.003, `${f3(a.volume)} vs ${f3(r.volume)}`);
  const hz = r.depthCenter - 0.3, b = Cubicaje.analyze(cloud, { zones: [{ t: 'top', h: hz, p: sq(2, 3, -0.5, 0.5) }] });
  check('límite de altura 30 cm bajo el borde en 1 m² resta ≈ 0,30 m³ (±0,05)', Math.abs(r.volume - b.volume - 0.30) < 0.05, f3(r.volume - b.volume));
  const c = Cubicaje.analyze(cloud, { zones: [{ t: 'mat', p: sq(len - 1.6, len + 0.5, -2, 2) }] });
  check('el cajón del pistón no se borra aunque quede dentro de una zona de material', Math.abs(c.breakdown.dead - r.breakdown.dead) < 0.05 && c.volume < r.volume + 0.6, `muerto ${f3(-c.breakdown.dead)} vs ${f3(-r.breakdown.dead)} · ${f3(c.volume)}`);
  const dz = Cubicaje.analyze(cloud, { zones: [{ t: 'dead', p: [[2, -0.5, 0], [3, -0.5, 0.6], [3, 0.5, 0.6], [2, 0.5, 0]] }] });
  check('volumen muerto a mano: cuña de 1 × 1 m que sube a 0,60 m resta ≈ 0,30 m³ (±0,03)', Math.abs(r.volume - dz.volume - 0.30) < 0.03 && Math.abs(dz.deadManual - 0.30) < 0.03, `${f3(r.volume - dz.volume)} · muerto total ${f3(-dz.breakdown.dead)}`);
  check('cada ajuste informa su cambio de volumen', Math.abs(a.adjust[0].dv - (a.volume - r.volume)) < 0.01 && Math.abs(b.adjust[0].dv - (b.volume - r.volume)) < 0.01 && Math.abs(dz.adjust[0].dv - (dz.volume - r.volume)) < 0.01,
    `material ${f3(a.adjust[0].dv)} · límite ${f3(b.adjust[0].dv)} · muerto ${f3(dz.adjust[0].dv)}`);
  const tp = Cubicaje.analyze(cloud, { planeMode: 'custom', topNodes: [[0, r.depthCenter - 0.1], [len, r.depthCenter - 0.1]] });
  check('el tope a mano informa su cambio frente al borde automático (±0,005 m³)', tp.adjust.length === 1 && tp.adjust[0].kind === 'tope' && Math.abs(tp.adjust[0].dv - (tp.volume - r.volume)) < 0.005, `${f3(tp.adjust[0].dv)} vs ${f3(tp.volume - r.volume)}`);
  // muerto trapezoidal: pie a 0, sube en 0,5 m hasta 0,8 m y sigue plano 0,5 m → área del perfil 0,6 m² × 1 m de ancho
  const tz = Cubicaje.analyze(cloud, { zones: [{ t: 'dead', p: [[2, -0.5], [3, -0.5], [3, 0.5], [2, 0.5]], prof: [[2, 0], [2.5, 0.8], [3, 0.8]] }] });
  check('volumen muerto con perfil trapezoidal resta ≈ 0,60 m³ (±0,04)', Math.abs(r.volume - tz.volume - 0.60) < 0.04 && Math.abs(tz.adjust[0].dv + 0.60) < 0.04, f3(r.volume - tz.volume));
  // limpieza manual: un objeto flotante (placa de 0,6 × 0,6 m a 1 m de altura) le quita volumen; al borrarlo a mano vuelve
  {
    const f = r.frame, wc = G.wcc, ex = [];
    for (let d = 2; d < 2.6; d += 0.008) for (let w = -0.3; w < 0.3; w += 0.008) ex.push(d + G.lMin, 1.0, w + wc);
    const xyz = new Float32Array(cloud.xyz.length + ex.length), rgb = new Uint8Array(cloud.rgb.length + ex.length); xyz.set(cloud.xyz); rgb.set(cloud.rgb);
    for (let k = 0; k < ex.length / 3; k++) for (let j = 0; j < 3; j++) xyz[cloud.xyz.length + 3 * k + j] = f.p0[j] + ex[3 * k + 2] * f.dirW[j] + ex[3 * k] * f.dirL[j] + ex[3 * k + 1] * f.nUp[j];
    const c2 = { xyz, rgb, count: cloud.count + ex.length / 3 };
    const sucio = Cubicaje.analyze(c2), dd = G.lMin - sucio.geom.lMin, dw = wc - sucio.geom.wcc;
    const limpio = Cubicaje.analyze(c2, { zones: [{ t: 'del', h0: 0.6, h1: 1.4, p: sq(1.9 + dd, 2.7 + dd, -0.4 + dw, 0.4 + dw) }] });
    check('limpieza manual: quitar un objeto flotante devuelve la capacidad (±0,02 m³)', Math.abs(limpio.volume - r.volume) < 0.02 && Math.abs(sucio.volume - r.volume) > 0.001 && limpio.removedManual < ex.length / 3 + 2000 && limpio.removedManual >= ex.length / 3
      && limpio.adjust.length === 1 && limpio.adjust[0].kind === 'del' && Math.abs(limpio.adjust[0].dv - (limpio.volume - sucio.volume)) < 0.005,
      `con el objeto ${f3(sucio.volume)} · limpio ${f3(limpio.volume)} · original ${f3(r.volume)} · ${limpio.removedManual} puntos quitados`);
  }
  // devolver puntos: una zona montada sobre la pared izquierda devuelve lo escaneado fuera del contorno automático
  {
    const lm = (G.lTail + G.lFront) / 2, wl = G.leftLine[0] + G.leftLine[1] * lm - G.wcc, d = lm - G.lMin;
    const kp = Cubicaje.analyze(cloud, { zones: [{ t: 'keep', p: sq(d - 0.5, d + 0.5, wl - 0.2, wl + 0.1) }] });
    const a = kp.adjust[0];
    check('devolver puntos: la zona sobre la pared agrega celdas y su efecto coincide con el cambio de capacidad', kp.restoredPoints > 0 && kp.restoredArea > 0.01 && a.kind === 'keep'
      && a.dv >= 0 && a.dv < 0.15 && Math.abs(kp.volume - r.volume - a.dv) < 0.002, `+${f3(a.dv)} m³ · ${kp.restoredPoints} puntos · ${f3(kp.restoredArea)} m²`);
    const kin = Cubicaje.analyze(cloud, { zones: [{ t: 'keep', p: sq(2, 3, -0.5, 0.5) }] });
    check('devolver puntos: una zona dentro del volco no cambia nada', Math.abs(kin.volume - r.volume) < 1e-6 && kin.restoredPoints === 0, f3(kin.volume));
  }
  // contorno a mano: igual al detectado no cambia nada; correr el frente 20 cm hacia afuera mide más volco
  {
    const wl = l => G.leftLine[0] + G.leftLine[1] * l - G.wcc, wr = l => G.rightLine[0] + G.rightLine[1] * l - G.wcc, d0 = G.lTail - G.lMin, d1 = G.lFront - G.lMin;
    const same = Cubicaje.analyze(cloud, { zones: [{ t: 'lim', p: [[d0, wl(G.lTail)], [d1, wl(G.lFront)], [d1, wr(G.lFront)], [d0, wr(G.lTail)]] }] });
    check('contorno a mano igual al detectado: misma capacidad', Math.abs(same.volume - r.volume) < 0.002 && same.manualContour && same.adjust[0].kind === 'lim', f3(same.volume));
    const lf = G.lFront - 0.3, corto = Cubicaje.analyze(cloud, { zones: [{ t: 'lim', p: [[d0, wl(G.lTail)], [d1 - 0.3, wl(lf)], [d1 - 0.3, wr(lf)], [d0, wr(G.lTail)]] }] });
    const a = corto.adjust[0];
    check('contorno a mano: frente 30 cm más corto mide menos y el ajuste coincide', corto.volume < r.volume - 0.3 && Math.abs(corto.length - (r.length - 0.3)) < 0.001 && Math.abs(a.dv - (corto.volume - r.volume)) < 1e-6 && a.area < -0.5,
      `${f3(corto.volume)} (${f3(a.dv)} m³ · ${f3(a.area)} m²)`);
  }
  // muerto con corte transversal trapezoidal: 1 m de largo a 0,8 m, costados inclinados → sección 0,6 m²
  const tw = Cubicaje.analyze(cloud, { zones: [{ t: 'dead', p: [[2, -0.5], [3, -0.5], [3, 0.5], [2, 0.5]], prof: [[2, 0.8], [3, 0.8]], profW: [[-0.5, 0], [-0.25, 0.8], [0.25, 0.8], [0.5, 0]] }] });
  check('volumen muerto con corte transversal trapezoidal resta ≈ 0,60 m³ (±0,04)', Math.abs(r.volume - tw.volume - 0.60) < 0.04 && Math.abs(tw.adjust[0].dv + 0.60) < 0.04, f3(r.volume - tw.volume));
  // material pegado con alturas (8 puntos): un bloque flotante de 0,6 × 0,6 m entre 0,9 y 1,1 m se quita solo en esa franja
  {
    const f = r.frame, wc = G.wcc, ex = [];
    for (let d = 2; d < 2.6; d += 0.008) for (let w = -0.3; w < 0.3; w += 0.008) ex.push(d + G.lMin, 1.0, w + wc);
    const xyz = new Float32Array(cloud.xyz.length + ex.length), rgb = new Uint8Array(cloud.rgb.length + ex.length); xyz.set(cloud.xyz); rgb.set(cloud.rgb);
    for (let k = 0; k < ex.length / 3; k++) for (let j = 0; j < 3; j++) xyz[cloud.xyz.length + 3 * k + j] = f.p0[j] + ex[3 * k + 2] * f.dirW[j] + ex[3 * k] * f.dirL[j] + ex[3 * k + 1] * f.nUp[j];
    const c2 = { xyz, rgb, count: cloud.count + ex.length / 3 };
    const sucio = Cubicaje.analyze(c2), dd = G.lMin - sucio.geom.lMin, dw = wc - sucio.geom.wcc;
    const m3 = Cubicaje.analyze(c2, { zones: [{ t: 'mat', p: sq(1.9 + dd, 2.7 + dd, -0.4 + dw, 0.4 + dw).map(q => [q[0], q[1], 0.9, 1.1]) }] });
    const a = m3.adjust[0];
    check('material pegado con alturas: quitar un bloque flotante no cambia el piso (±0,02 m³)', Math.abs(m3.volume - r.volume) < 0.02 && m3.matPoints > 0 && m3.removedManual === 0 && a.kind === 'mat' && a.dv >= 0, `${f3(m3.volume)} · ${m3.matPoints} puntos · ajuste ${f3(a.dv)}`);
    // quitar material nunca resta: sólidos pegados a la pared y en la esquina piso-pared, donde no hay material
    const lm = (G.lTail + G.lFront) / 2, wl = G.leftLine[0] + G.leftLine[1] * lm - G.wcc, dq = lm - G.lMin, bx = (p, lo, hi) => ({ t: 'mat', p: p.map(q => [q[0], q[1], lo, hi]) });
    for (const [nm, z] of [['pared', bx(sq(dq - 0.5, dq + 0.5, wl - 0.05, wl + 0.4), 0.3, 0.8)], ['esquina piso-pared', bx(sq(dq - 0.5, dq + 0.5, wl - 0.05, wl + 0.5), 0, 0.6)]]) {
      const x = Cubicaje.analyze(cloud, { zones: [z] });
      check(`material pegado con alturas junto a la ${nm}: nunca resta capacidad`, x.volume >= r.volume - 1e-6 && x.adjust[0].dv >= 0 && Math.abs(x.volume - r.volume - x.adjust[0].dv) < 0.01, `${f3(x.volume)} (${x.adjust[0].dv >= 0 ? '+' : ''}${f3(x.adjust[0].dv)})`);
    }
    // montón sobre el piso: 1 × 1 m del piso sube 0,25 m; al quitarlo con el sólido vuelve la capacidad
    const x2 = new Float32Array(cloud.xyz);
    for (let i = 0; i < cloud.count; i++) {
      const v = [0, 1, 2].map(j => x2[3 * i + j] - f.p0[j]), l = v[0] * f.dirL[0] + v[1] * f.dirL[1] + v[2] * f.dirL[2], w = v[0] * f.dirW[0] + v[1] * f.dirW[1] + v[2] * f.dirW[2], h = v[0] * f.nUp[0] + v[1] * f.nUp[1] + v[2] * f.nUp[2];
      if (l - G.lMin > 2 && l - G.lMin < 3 && w - wc > -0.5 && w - wc < 0.5 && h < 0.15) for (let j = 0; j < 3; j++) x2[3 * i + j] += 0.25 * f.nUp[j];
    }
    const c3 = { xyz: x2, rgb: cloud.rgb, count: cloud.count }, monton = Cubicaje.analyze(c3), sinM = Cubicaje.analyze(c3, { zones: [bx(sq(1.95, 3.05, -0.55, 0.55), 0.1, 0.5)] });
    check('material pegado con alturas: un montón de 0,25 m sobre 1 m² suma ≈ 0,25 m³ al quitarlo', monton.volume < r.volume - 0.2 && Math.abs(sinM.volume - r.volume) < 0.03 && Math.abs(sinM.adjust[0].dv - (sinM.volume - monton.volume)) < 0.01,
      `con montón ${f3(monton.volume)} · sin él ${f3(sinM.volume)} · ajuste +${f3(sinM.adjust[0].dv)}`);
  }
  const sw = Cubicaje.analyze(cloud, { swapEnds: true });
  check('frente y compuerta a mano: se invierten los extremos y se informa el cambio', sw.opts.swapEnds === true && Math.abs(sw.length - r.length) < 0.05 && Math.abs(sw.frontTop - r.tailTop) < 0.05
    && sw.adjust.length === 1 && sw.adjust[0].kind === 'ends' && Math.abs(sw.adjust[0].dv - (sw.volume - r.volume)) < 0.005, `${f3(sw.volume)} vs ${f3(r.volume)} · frente ${f3(sw.frontTop)} / compuerta ${f3(sw.tailTop)}`);
  check('zonas inválidas se ignoran', Cubicaje.cleanZones([{ t: 'mat', p: [[0, 0], [1, 1]] }, { t: 'top', p: sq(0, 1, 0, 1) }, null]).length === 0);
}
// Recalcular un registro guardado con su nube reducida (sin el escaneo): mismo resultado dentro de ±1,5 %
{
  const { cloud, capture, r } = scans[0];
  console.log('\nRecalcular con la nube guardada en el registro · ' + capture.name);
  const u = Registro.buildUnit(r, cloud, capture), s = Registro.slotFromUnit(u), r2 = Cubicaje.analyze(s.cloud);
  const u0 = Object.assign({}, u); delete u0.frame;
  const r3 = Cubicaje.analyze(Registro.slotFromUnit(u0).cloud);
  const d = v => (v / r.volume - 1) * 100;
  console.log(`  escaneo completo ${f3(r.volume)} (${cloud.count.toLocaleString()} puntos) · nube guardada ${f3(r2.volume)} (${s.cloud.count.toLocaleString()} puntos, ${d(r2.volume).toFixed(2)} %) · registro antiguo sin marco ${f3(r3.volume)} (${d(r3.volume).toFixed(2)} %)`);
  check('nube guardada ≈ escaneo completo (±1,5 %)', Math.abs(d(r2.volume)) < 1.5);
  check('registro sin marco ≈ escaneo completo (±1,5 %)', Math.abs(d(r3.volume)) < 1.5);
  check('conserva la inclinación del vehículo', Math.abs(r2.pitchDeg - r.pitchDeg) < 0.3 && Math.abs(r2.rollDeg - r.rollDeg) < 0.6, `${r2.pitchDeg.toFixed(2)}° / ${r2.rollDeg.toFixed(2)}° vs ${r.pitchDeg.toFixed(2)}° / ${r.rollDeg.toFixed(2)}°`);
}
console.log(fail ? `\n${fail} comprobación(es) fallaron.` : '\nTodas las comprobaciones pasaron.');
process.exit(fail ? 1 : 0);
