/* Visor 3D (WebGL puro, sin dependencias): nube de puntos + volumen lleno / material simulado.
   Sistema de visualización: x = largo (L, hacia el frente), y = altura (H), z = ancho (W). */
(function (global) {
  'use strict';

  const VS_PTS = `
    attribute vec3 p; attribute vec3 c; attribute float d;
    uniform mat4 m; uniform float s; uniform int mode; uniform float hmax; uniform float light;
    varying vec3 vc;
    // escala de calor amarillo → naranja → rojo
    vec3 ramp(float t){ t=clamp(t,0.0,1.0);
      vec3 y=vec3(1.0,0.925,0.43), o=vec3(1.0,0.596,0.125), r=vec3(0.77,0.094,0.094);
      return t<0.5 ? mix(y,o,t*2.0) : mix(o,r,(t-0.5)*2.0); }
    void main(){
      vec3 q = p * 0.001;
      gl_Position = m*vec4(q,1.0); gl_PointSize = s;
      if (mode==1) vc = ramp(q.y/hmax);
      else if (mode==2) {
        if (d < -32000.0) vc = mix(c, vec3(0.5), 0.75) * 0.7;
        else {
          float a = abs(d * 0.0001);                                // magnitud de la deformación (m)
          vec3 base = light > 0.5 ? vec3(0.70,0.72,0.71) : vec3(0.89,0.90,0.89);   // fondo claro: gris más oscuro para que contraste
          vc = a < 0.005 ? base : mix(base, ramp((a - 0.005) / 0.025), clamp((a - 0.005) / 0.006, 0.0, 1.0));
        }
      } else vc = c;
    }`;
  const FS_PTS = `precision mediump float; varying vec3 vc; void main(){ gl_FragColor = vec4(vc,1.0); }`;
  const VS_MESH = `
    attribute vec3 p; attribute vec4 c; uniform mat4 m; varying vec4 vc;
    void main(){ gl_Position = m*vec4(p,1.0); vc = c; }`;
  const FS_MESH = `precision mediump float; varying vec4 vc; uniform float a; void main(){ gl_FragColor = vec4(vc.rgb, min(1.0, vc.a*a)); }`;

  function compile(gl, vs, fs) {
    const pr = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([t, src]) => {
      const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      gl.attachShader(pr, sh);
    });
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
    return pr;
  }

  // ---- matrices (column-major)
  function perspective(fovy, asp, n, f) {
    const t = 1 / Math.tan(fovy / 2), nf = 1 / (n - f);
    return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0];
  }
  function ortho(w, h, n, f) { return [2 / w, 0, 0, 0, 0, 2 / h, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]; }
  function lookAt(e, t, u) {
    const z = nrm([e[0] - t[0], e[1] - t[1], e[2] - t[2]]), x = nrm(crs(u, z)), y = crs(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dt(x, e), -dt(y, e), -dt(z, e), 1];
  }
  function mul(a, b) {
    const o = new Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; }
    return o;
  }
  const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dt = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const nrm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  /** Forma del volumen muerto; compatible con registros anteriores (bloque rectangular) */
  function deadShapeOf(rec) {
    const D = rec.geom.deadRect; if (!D) return null;
    if (D.a != null) return D;
    let hTop = 0; const g = rec.grid; for (let c = 0; c < g.mask.length; c++) if (g.dead[c]) hTop = Math.max(hTop, g.fillTop[c]);
    return { w0: D.w0, w1: D.w1, a: D.l0, b: 0, lFront: Math.min(D.l1, rec.geom.lFront), hTop };
  }

  function Viewer(canvas) {
    this.cv = canvas;
    const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('Este navegador no soporta WebGL.');
    this.gl = gl;
    this.pPts = compile(gl, VS_PTS, FS_PTS);
    this.pMesh = compile(gl, VS_MESH, FS_MESH);
    this.state = { yaw: -0.9, pitch: 0.55, dist: 9, target: [0, 0.6, 0], ortho: false };
    this.opt = { points: true, fill: true, top: true, colorMode: 0, size: 2, fillAlpha: 1 };
    this.nPts = 0; this.nTri = 0; this.nLines = 0; this.drop = 0;
    this._bindInput();
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  /** rec: registro hidratado (view, grid, geom, summary) */
  Viewer.prototype.setData = function (rec) {
    this.rec = rec;
    this.hmax = Math.max(0.5, rec.summary.depthCenter * 1.15);
    this.bufPos = this._buf(this.bufPos, rec.view.pos);
    this.bufCol = this._buf(this.bufCol, rec.view.col);
    this.bufDev = this._buf(this.bufDev, rec.view.dev);
    this.nPts = rec.view.n;
    this._buildFill(0);
    this.topNodes = null; this._buildTop();
    const G = rec.geom;
    this.box = { l0: G.lTail, l1: G.lFront, w0: G.wMin, w1: G.wMax, h: rec.summary.depthCenter };
    this.home();
  };

  Viewer.prototype._buf = function (old, data) {
    const gl = this.gl; if (old) gl.deleteBuffer(old);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b;
  };

  // drop = cuánto se baja el nivel respecto al lleno a ras (m)
  Viewer.prototype.setLevel = function (drop) { if (this.rec) { this._buildFill(drop); this.draw(); } };

  // Malla del material: superficie superior + caras laterales; y bloque del volumen muerto
  Viewer.prototype._buildFill = function (drop) {
    this.drop = drop = drop || 0;
    const rec = this.rec, g = rec.grid, { NW, NL, cs, gw0, gl0, mask, bottom } = g;
    const surf = new Float32Array(mask.length);
    for (let c = 0; c < mask.length; c++) surf[c] = mask[c] ? Cubicaje.surfaceAt(g, c, drop) : -1e9;
    const P = [], C = [], LN = [], LC = [];
    const full = drop <= 1e-4;
    const cTop = full ? [0.16, 0.50, 1.0, 0.42] : [0.80, 0.56, 0.25, 0.92];   // azul = a ras, ocre = material
    const cSide = full ? [0.10, 0.36, 0.85, 0.50] : [0.62, 0.42, 0.18, 0.95];
    const lc = full ? [0.05, 0.25, 0.75, 1] : [0.45, 0.28, 0.08, 1];
    const quad = (a, b, c, d, col) => { for (const v of [a, b, c, a, c, d]) { P.push(v[0], v[1], v[2]); C.push(col[0], col[1], col[2], col[3]); } };
    const line = (a, b, col) => { LN.push(a[0], a[1], a[2], b[0], b[1], b[2]); LC.push(...col, ...col); };
    const isIn = (il, iw) => il >= 0 && il < NL && iw >= 0 && iw < NW && mask[il * NW + iw] && surf[il * NW + iw] > bottom[il * NW + iw];
    for (let il = 0; il < NL; il++) for (let iw = 0; iw < NW; iw++) {
      const c = il * NW + iw; if (!isIn(il, iw)) continue;
      const l0 = gl0 + il * cs, l1 = l0 + cs, w0 = gw0 + iw * cs, w1 = w0 + cs, t = surf[c], b = Math.min(bottom[c], t);
      quad([l0, t, w0], [l1, t, w0], [l1, t, w1], [l0, t, w1], cTop);
      // caras laterales: hacia celdas vacías, o escalón donde la vecina queda más baja
      const nb = [[il - 1, iw, [l0, w0], [l0, w1]], [il + 1, iw, [l1, w0], [l1, w1]], [il, iw - 1, [l0, w0], [l1, w0]], [il, iw + 1, [l0, w1], [l1, w1]]];
      for (const [jl, jw, a, e] of nb) {
        let lo;
        if (!isIn(jl, jw)) lo = b;
        else { const ts = surf[jl * NW + jw]; if (ts < t - 0.03) lo = Math.max(b, ts); else continue; }
        quad([a[0], lo, a[1]], [a[0], t, a[1]], [e[0], t, e[1]], [e[0], lo, e[1]], cSide);
        if (!isIn(jl, jw)) line([a[0], t, a[1]], [e[0], t, e[1]], lc);
      }
    }
    // Volumen muerto (cajón del gato hidráulico): cuña/trapecio rojo translúcido con su forma real
    // Volumen muerto: malla aparte que se dibuja SIEMPRE visible (a través del material).
    //  - contorno completo de la cuña (tenue)
    //  - parte bajo el nivel de llenado (rojo intenso): es lo que se descuenta a ese nivel
    const D = deadShapeOf(rec), DP = [], DC = [], DL = [], DLC = [];
    if (D && this.showDead !== false) {
      const dquad = (a, b, c, d, col) => { for (const v of [a, b, c, a, c, d]) { DP.push(v[0], v[1], v[2]); DC.push(...col); } };
      const dline = (a, b, col) => { DL.push(a[0], a[1], a[2], b[0], b[1], b[2]); DLC.push(...col, ...col); };
      const lF = D.lFront, w0 = D.w0, w1 = D.w1;
      const faceAt = h => Math.min(lF, D.a + D.b * h);   // posición de la cara inclinada a la altura h
      const prism = (t, cf, cl) => {
        if (t <= 0.005) return;
        const P4 = [[Math.min(D.a, lF), 0], [lF, 0], [lF, t], [faceAt(t), t]], v = (p, w) => [p[0], p[1], w];
        dquad(v(P4[0], w0), v(P4[3], w0), v(P4[3], w1), v(P4[0], w1), cf);       // cara inclinada
        dquad(v(P4[3], w0), v(P4[2], w0), v(P4[2], w1), v(P4[3], w1), cf);       // tapa (nivel)
        for (const w of [w0, w1]) dquad(v(P4[0], w), v(P4[1], w), v(P4[2], w), v(P4[3], w), cf);
        for (const w of [w0, w1]) for (let i = 0; i < 4; i++) dline(v(P4[i], w), v(P4[(i + 1) % 4], w), cl);
        for (let i = 0; i < 4; i++) dline(v(P4[i], w0), v(P4[i], w1), cl);
      };
      prism(D.hTop, [0.95, 0.30, 0.30, 0.10], [1.0, 0.45, 0.45, 0.55]);                       // cuña completa
      const hRim = D.hRim != null ? D.hRim : D.hTop, lvl = Math.max(0, Math.min(D.hTop, hRim - drop));   // material dentro del cajón
      if (drop > 1e-4) prism(lvl, [0.90, 0.08, 0.08, 0.62], [1.0, 0.15, 0.15, 1]); // bajo el nivel
      else prism(D.hTop, [0.90, 0.08, 0.08, 0.45], [1.0, 0.15, 0.15, 1]);
      const t = Math.max(0.05, lvl);
      this.deadMid = [(faceAt(t) + lF) / 2, t, (w0 + w1) / 2];
    } else this.deadMid = null;
    this.bufDeadP = this._buf(this.bufDeadP, new Float32Array(DP)); this.bufDeadC = this._buf(this.bufDeadC, new Float32Array(DC));
    this.nDead = DP.length / 3;
    this.bufDeadLP = this._buf(this.bufDeadLP, new Float32Array(DL)); this.bufDeadLC = this._buf(this.bufDeadLC, new Float32Array(DLC));
    this.nDeadL = DL.length / 3;
    this.bufMeshP = this._buf(this.bufMeshP, new Float32Array(P));
    this.bufMeshC = this._buf(this.bufMeshC, new Float32Array(C));
    this.nTri = P.length / 3;
    this.bufLineP = this._buf(this.bufLineP, new Float32Array(LN));
    this.bufLineC = this._buf(this.bufLineC, new Float32Array(LC));
    this.nLines = LN.length / 3;
  };

  /** Tope máximo de llenado en edición: nodes = [[d, h], …] (vista previa, verde) o null (tope aplicado, azul) */
  Viewer.prototype.setTop = function (nodes) {
    if (!this.rec) return;
    const key = nodes && nodes.length ? JSON.stringify(nodes) : '';
    if (key === this._topKey && this._topRec === this.rec) return;
    this.topNodes = key ? nodes.map(n => [n[0], n[1]]) : null; this._buildTop(); this.draw();
  };
  // Superficie del tope de llenado: lámina translúcida de pared a pared con su contorno, y una
  // línea transversal en cada quiebre del tope personalizado
  Viewer.prototype._buildTop = function () {
    const rec = this.rec, g = rec.grid, G = rec.geom, nodes = this.topNodes, P = [], C = [], LN = [], LC = [];
    this._topKey = nodes ? JSON.stringify(nodes) : ''; this._topRec = rec;
    const applied = !nodes && rec.opts && rec.opts.planeMode === 'custom' && rec.opts.topNodes ? rec.opts.topNodes : null;
    const cl = (v, n) => Math.max(0, Math.min(n - 1, v));
    const topAt = nodes ? l => Cubicaje.topProfile(nodes, l - G.lMin)
      : (l, w) => g.fillTop[cl(Math.floor((l - g.gl0) / g.cs), g.NL) * g.NW + cl(Math.floor((w - g.gw0) / g.cs), g.NW)];
    const wl = l => G.leftLine[0] + G.leftLine[1] * l, wr = l => G.rightLine[0] + G.rightLine[1] * l;
    const kinks = (nodes || applied || []).map(n => n[0] + G.lMin).filter(l => l > G.lTail + 0.02 && l < G.lFront - 0.02);
    const ls = []; for (let l = G.lTail; l < G.lFront - 0.05; l += 0.1) ls.push(l);
    ls.push(G.lFront, ...kinks); ls.sort((a, b) => a - b);
    const bold = !!this.topBold;      // capturas del informe: lámina más marcada y contorno grueso y oscuro (fondo blanco)
    const cs = nodes ? [0.30, 0.85, 0.40, 0.26] : bold ? [0.10, 0.42, 0.95, 0.34] : [0.25, 0.60, 1.0, 0.20], lc = nodes ? [0.35, 0.95, 0.45, 1] : bold ? [0.03, 0.25, 0.80, 1] : [0.35, 0.68, 1.0, 1];
    // las líneas WebGL miden 1 px: se repiten a ±8 mm de altura para que el contorno se vea grueso
    const line = (a, b) => { for (const dh of (bold ? [-0.024, -0.016, -0.008, 0, 0.008, 0.016, 0.024] : [-0.008, 0, 0.008])) { LN.push(a[0], a[1] + dh, a[2], b[0], b[1] + dh, b[2]); LC.push(...lc, ...lc); } };
    const st = ls.map(l => { const a = wl(l), b = wr(l); return [[l, topAt(l, a + g.cs), a], [l, topAt(l, b - g.cs), b]]; });
    st.forEach((s, i) => {
      if (i) { const q = st[i - 1]; for (const v of [q[0], s[0], s[1], q[0], s[1], q[1]]) { P.push(...v); C.push(...cs); } line(q[0], s[0]); line(q[1], s[1]); }
      if (!i || i === st.length - 1 || kinks.includes(ls[i])) line(s[0], s[1]);
    });
    this.bufTopP = this._buf(this.bufTopP, new Float32Array(P)); this.bufTopC = this._buf(this.bufTopC, new Float32Array(C)); this.nTop = P.length / 3;
    this.bufTopLP = this._buf(this.bufTopLP, new Float32Array(LN)); this.bufTopLC = this._buf(this.bufTopLC, new Float32Array(LC)); this.nTopL = LN.length / 3;
    // Zonas dibujadas en planta: contorno sobre el fondo reconstruido (material pegado, magenta) o a la altura del límite (azul oscuro)
    const ZN = [], ZC = [], zs = (rec.opts && rec.opts.zones) || [];
    for (const z of zs) {
      if (z.t === 'lim') continue;      // el contorno a mano ya es el contorno del volco
      const col = z.t === 'top' ? [0.05, 0.30, 0.80, 1] : z.t === 'dead' ? [0.92, 0.30, 0.08, 1] : [0.85, 0.10, 0.45, 1], plane = z.t === 'dead' ? Cubicaje.zonePlane(z) : null;
      if (z.t === 'del') { col[0] = 0.55; col[1] = 0.25; col[2] = 0.85; }
      if (z.t === 'keep') { col[0] = 0.2; col[1] = 0.65; col[2] = 0.25; }
      const hAt = (l, w) => { if (z.t === 'top') return z.h; if (z.t === 'del') return Math.max(0, z.h0) + 0.01; if (z.t === 'keep') return 0.01; if (plane) return plane(l - G.lMin, w - G.wcc) + 0.01; const v = g.bottom[cl(Math.floor((l - g.gl0) / g.cs), g.NL) * g.NW + cl(Math.floor((w - g.gw0) / g.cs), g.NW)]; return (isFinite(v) ? v : 0) + 0.015; };
      z.p.forEach((q, k) => {
        const n = z.p[(k + 1) % z.p.length], steps = Math.max(1, Math.ceil(Math.hypot(n[0] - q[0], n[1] - q[1]) / 0.05));
        for (let s = 0; s < steps; s++) {
          const a = [q[0] + (n[0] - q[0]) * s / steps, q[1] + (n[1] - q[1]) * s / steps], b = [q[0] + (n[0] - q[0]) * (s + 1) / steps, q[1] + (n[1] - q[1]) * (s + 1) / steps];
          const la = a[0] + G.lMin, wa = a[1] + G.wcc, lb = b[0] + G.lMin, wb = b[1] + G.wcc, ha = hAt(la, wa), hb = hAt(lb, wb);
          for (const dh of (bold ? [-0.016, -0.008, 0, 0.008, 0.016] : [-0.008, 0, 0.008])) { ZN.push(la, ha + dh, wa, lb, hb + dh, wb); ZC.push(...col, ...col); }
        }
      });
    }
    this.bufZoneP = this._buf(this.bufZoneP, new Float32Array(ZN)); this.bufZoneC = this._buf(this.bufZoneC, new Float32Array(ZC)); this.nZone = ZN.length / 3;
  };

  Viewer.prototype.home = function () {
    const b = this.box; if (!b) return;
    this.state.target = [(b.l0 + b.l1) / 2, b.h * 0.45, (b.w0 + b.w1) / 2];
    this.state.dist = Math.max(b.l1 - b.l0, 3) * 1.55;
    Object.assign(this.state, { yaw: -0.75, pitch: 0.55, ortho: false });
    this.draw();
  };
  Viewer.prototype.preset = function (name) {
    const s = this.state; this.home();
    if (name === 'top') Object.assign(s, { yaw: 0, pitch: Math.PI / 2 - 0.001, ortho: true });
    if (name === 'side') Object.assign(s, { yaw: 0, pitch: 0, ortho: true });
    if (name === 'back') Object.assign(s, { yaw: -Math.PI / 2, pitch: 0.12, ortho: false });
    if (name === 'front') Object.assign(s, { yaw: Math.PI / 2, pitch: 0.35, ortho: false });
    this.draw();
  };

  Viewer.prototype.draw = function () {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw(); });
  };
  Viewer.prototype._draw = function () {
    const gl = this.gl, cv = this.cv, dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(cv.clientWidth * dpr)), h = Math.max(1, Math.round(cv.clientHeight * dpr));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h);
    const bg = this.bg || [0.09, 0.11, 0.15];      // this.bg = [r,g,b] para capturas con fondo claro (reporte)
    gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!this.nPts) return;
    const s = this.state, t = s.target, cp = Math.cos(s.pitch);
    const eye = [t[0] + s.dist * cp * Math.sin(s.yaw), t[1] + s.dist * Math.sin(s.pitch), t[2] + s.dist * cp * Math.cos(s.yaw)];
    const asp = w / h;
    const proj = s.ortho ? ortho(s.dist * 0.75 * asp, s.dist * 0.75, -50, 50 + s.dist * 2) : perspective(0.75, asp, 0.05, 200);
    const mvp = mul(proj, lookAt(eye, t, Math.abs(s.pitch) > 1.5 ? [-Math.sin(s.yaw), 0, -Math.cos(s.yaw)] : [0, 1, 0]));
    gl.enable(gl.DEPTH_TEST);

    if (this.opt.points) {
      const p = this.pPts; gl.useProgram(p);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'm'), false, new Float32Array(mvp));
      gl.uniform1f(gl.getUniformLocation(p, 's'), this.opt.size * dpr);
      gl.uniform1i(gl.getUniformLocation(p, 'mode'), this.opt.colorMode);
      gl.uniform1f(gl.getUniformLocation(p, 'hmax'), this.hmax);
      gl.uniform1f(gl.getUniformLocation(p, 'light'), this.bg ? 1 : 0);
      this._attr(p, 'p', this.bufPos, 3, gl.SHORT, false);
      this._attr(p, 'c', this.bufCol, 3, gl.UNSIGNED_BYTE, true);
      this._attr(p, 'd', this.bufDev, 1, gl.SHORT, false);
      gl.drawArrays(gl.POINTS, 0, this.nPts);
    }
    if (this.opt.fill && this.nTri) {
      const p = this.pMesh; gl.useProgram(p);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'm'), false, new Float32Array(mvp));
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.uniform1f(gl.getUniformLocation(p, 'a'), this.opt.fillAlpha);
      this._attr(p, 'p', this.bufMeshP, 3, gl.FLOAT, false);
      this._attr(p, 'c', this.bufMeshC, 4, gl.FLOAT, false);
      gl.drawArrays(gl.TRIANGLES, 0, this.nTri);
      gl.uniform1f(gl.getUniformLocation(p, 'a'), 1);
      this._attr(p, 'p', this.bufLineP, 3, gl.FLOAT, false);
      this._attr(p, 'c', this.bufLineC, 4, gl.FLOAT, false);
      gl.drawArrays(gl.LINES, 0, this.nLines);
      // volumen muerto: encima de todo (sin prueba de profundidad) para que siempre se vea
      if (this.nDead) {
        gl.disable(gl.DEPTH_TEST);
        this._attr(p, 'p', this.bufDeadP, 3, gl.FLOAT, false); this._attr(p, 'c', this.bufDeadC, 4, gl.FLOAT, false);
        gl.drawArrays(gl.TRIANGLES, 0, this.nDead);
        this._attr(p, 'p', this.bufDeadLP, 3, gl.FLOAT, false); this._attr(p, 'c', this.bufDeadLC, 4, gl.FLOAT, false);
        gl.drawArrays(gl.LINES, 0, this.nDeadL);
        gl.enable(gl.DEPTH_TEST);
      }
      gl.depthMask(true); gl.disable(gl.BLEND);
    }
    // tope máximo de llenado: lámina translúcida y contorno siempre visible
    if (this.opt.top && this.nTop) {
      const p = this.pMesh; gl.useProgram(p);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'm'), false, new Float32Array(mvp));
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      gl.uniform1f(gl.getUniformLocation(p, 'a'), 1);
      this._attr(p, 'p', this.bufTopP, 3, gl.FLOAT, false); this._attr(p, 'c', this.bufTopC, 4, gl.FLOAT, false);
      gl.drawArrays(gl.TRIANGLES, 0, this.nTop);
      gl.disable(gl.DEPTH_TEST);
      this._attr(p, 'p', this.bufTopLP, 3, gl.FLOAT, false); this._attr(p, 'c', this.bufTopLC, 4, gl.FLOAT, false);
      gl.drawArrays(gl.LINES, 0, this.nTopL);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    }
    // zonas dibujadas en planta: contorno siempre visible
    if (this.nZone && this.opt.zones !== false) {
      const p = this.pMesh; gl.useProgram(p);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'm'), false, new Float32Array(mvp));
      gl.uniform1f(gl.getUniformLocation(p, 'a'), 1); gl.disable(gl.DEPTH_TEST);
      this._attr(p, 'p', this.bufZoneP, 3, gl.FLOAT, false); this._attr(p, 'c', this.bufZoneC, 4, gl.FLOAT, false);
      gl.drawArrays(gl.LINES, 0, this.nZone); gl.enable(gl.DEPTH_TEST);
    }
    // posición en pantalla de la etiqueta del volumen muerto
    if (this.onLabel) {
      let pos = null;
      if (this.deadMid && this.opt.fill) {
        const v = this.deadMid, x = mvp[0] * v[0] + mvp[4] * v[1] + mvp[8] * v[2] + mvp[12], y = mvp[1] * v[0] + mvp[5] * v[1] + mvp[9] * v[2] + mvp[13], ww = mvp[3] * v[0] + mvp[7] * v[1] + mvp[11] * v[2] + mvp[15];
        if (ww > 0) pos = [(x / ww * 0.5 + 0.5) * cv.clientWidth, (1 - (y / ww * 0.5 + 0.5)) * cv.clientHeight];
      }
      this.onLabel(pos);
    }
  };
  Viewer.prototype._attr = function (p, name, buf, size, type, normd) {
    const gl = this.gl, loc = gl.getAttribLocation(p, name); if (loc < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, normd, 0, 0);
  };

  /** Imagen JPEG del modelo (para historial y reporte) */
  Viewer.prototype.snapshot = function (maxW) {
    this._draw();
    const src = this.cv, k = Math.min(1, (maxW || 800) / src.width);
    const c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  };

  // ---- ratón: izq = girar, der o Shift = desplazar, rueda = zoom
  // ---- táctil: un dedo = girar, dos dedos = zoom (pellizco) y desplazar
  Viewer.prototype._bindInput = function () {
    const cv = this.cv, s = this.state, pts = new Map(); let drag = null, pinch = null;
    const pan = (dx, dy) => {
      const k = s.dist * 0.0016, cy = Math.cos(s.yaw), sy = Math.sin(s.yaw);
      s.target[0] -= (cy * dx) * k; s.target[2] -= (-sy * dx) * k; s.target[1] += dy * k;
    };
    const two = () => { const [a, b] = [...pts.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
    cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { drag = null; pinch = two(); }
      else { drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey }; cv.style.cursor = 'grabbing'; }
    });
    const up = e => { pts.delete(e.pointerId); pinch = null; drag = null; cv.style.cursor = ''; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointermove', e => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size === 2) {
        const t = two();
        s.dist = Math.max(0.5, Math.min(60, s.dist * pinch.d / t.d)); pan(t.x - pinch.x, t.y - pinch.y); pinch = t;
        this.draw(); return;
      }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (drag.pan) pan(dx, dy);
      else { s.yaw -= dx * 0.006; s.pitch = Math.max(-1.55, Math.min(1.5699, s.pitch + dy * 0.006)); s.ortho = false; }
      this.draw();
    });
    cv.addEventListener('wheel', e => { e.preventDefault(); s.dist = Math.max(0.5, Math.min(60, s.dist * Math.exp(e.deltaY * 0.001))); this.draw(); }, { passive: false });
  };

  Viewer.deadShapeOf = deadShapeOf;
  global.Visor3D = Viewer;
})(window);
