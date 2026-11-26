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
console.log(fail ? `\n${fail} comprobación(es) fallaron.` : '\nTodas las comprobaciones pasaron.');
process.exit(fail ? 1 : 0);
