/* =========================================================================
   Subida a OneDrive (Microsoft Graph) desde cualquier dispositivo.
   - Inicio de sesión con la cuenta de Microsoft de la empresa (OAuth 2.0 con
     PKCE, sin contraseñas en la app: la pantalla es la oficial de Microsoft).
   - Cada cubicación guardada entra a una cola (IndexedDB) y se sube a
     <carpeta>/<PLACA>/ con el informe, el ZIP del escaneo y el .cubicaje.
     Sin señal queda pendiente y se sube cuando vuelve internet.
   Requiere un "Registro de aplicación" (tipo SPA) en Microsoft Entra ID con
   el permiso delegado Files.ReadWrite.All y la dirección de la app como URI
   de redirección. Ver LEEME.md.
   ========================================================================= */
(function (global) {
  'use strict';
  const GRAPH = 'https://graph.microsoft.com/v1.0';
  const SCOPES = 'openid profile offline_access User.Read Files.ReadWrite.All';
  const CHUNK = 320 * 1024 * 10;   // 3,2 MB (múltiplo de 320 KiB, como pide OneDrive)
  let C = { clientId: '', tenant: 'organizations', link: '', ruta: '' };
  let destino = null;                // { drive, item } de la carpeta raíz (caché)
  let corriendo = null;
  const oyentes = [];

  const setting = (k, v) => Registro.setting(k, v);
  const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const azar = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
  const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
  const authBase = () => `https://login.microsoftonline.com/${encodeURIComponent(C.tenant || 'organizations')}/oauth2/v2.0`;

  function config(c) {
    const n = { clientId: (c.msClient || '').trim(), tenant: (c.msTenant || 'organizations').trim(), link: (c.msLink || '').trim(),
      ruta: String(c.rutaRespaldo || '').replace(/^OneDrive[^\\/]*[\\/]/i, '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') };
    if (n.clientId !== C.clientId || n.tenant !== C.tenant || n.link !== C.link || n.ruta !== C.ruta) destino = null;
    C = n;
  }
  const configurado = () => !!(C.clientId && (C.link || C.ruta));
  const soportado = () => !!(global.crypto && crypto.subtle && global.fetch);

  // ------------------------------------------------------------------ sesión
  async function login(hint) {
    const verifier = azar(48), state = azar(16);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    sessionStorage.setItem('nube-pkce', JSON.stringify({ verifier, state, uri: redirectUri() }));
    const q = new URLSearchParams({ client_id: C.clientId, response_type: 'code', redirect_uri: redirectUri(), response_mode: 'query',
      scope: SCOPES, state, code_challenge: challenge, code_challenge_method: 'S256' });
    if (hint) q.set('login_hint', hint);
    location.assign(authBase() + '/authorize?' + q);
  }
  /** Al volver de Microsoft (?code=…&state=…): canjea el código por el token. Devuelve null, true o un mensaje de error. */
  async function volverDeLogin() {
    const u = new URL(location.href), code = u.searchParams.get('code'), err = u.searchParams.get('error');
    if (!code && !err) return null;
    const p = JSON.parse(sessionStorage.getItem('nube-pkce') || 'null');
    sessionStorage.removeItem('nube-pkce');
    history.replaceState(null, '', u.pathname);
    if (err) return 'Microsoft no autorizó el inicio de sesión: ' + (u.searchParams.get('error_description') || err).split('\n')[0];
    if (!p || p.state !== u.searchParams.get('state')) return 'El inicio de sesión no coincide; inténtalo de nuevo.';
    try {
      await guardarToken(await pedirToken({ grant_type: 'authorization_code', code, redirect_uri: p.uri, code_verifier: p.verifier }));
      return true;
    } catch (e) { return e.message; }
  }
  async function pedirToken(params) {
    const r = await fetch(authBase() + '/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(Object.assign({ client_id: C.clientId, scope: SCOPES }, params)) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error_description ? j.error_description.split('\n')[0] : 'Error ' + r.status); e.codigo = j.error; throw e; }
    return j;
  }
  async function guardarToken(j) {
    let cuenta = null;
    try { const c = JSON.parse(atob(j.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); cuenta = c.preferred_username || c.email || c.name; } catch (e) { }
    const prev = await setting('nubeToken') || {};
    await setting('nubeToken', { access: j.access_token, exp: Date.now() + (j.expires_in - 120) * 1000,
      refresh: j.refresh_token || prev.refresh, cuenta: cuenta || prev.cuenta, cliente: C.clientId });
  }
  /** Token vigente (renueva con el refresh token); null si hay que iniciar sesión */
  async function token() {
    const t = await setting('nubeToken');
    if (!t || t.cliente !== C.clientId) return null;
    if (t.access && t.exp > Date.now()) return t.access;
    if (!t.refresh) return null;
    try { await guardarToken(await pedirToken({ grant_type: 'refresh_token', refresh_token: t.refresh })); return (await setting('nubeToken')).access; }
    catch (e) {
      if (e.codigo === 'invalid_grant' || e.codigo === 'interaction_required') { await setting('nubeToken', { cuenta: t.cuenta, cliente: t.cliente }); return null; }
      throw e;   // sin red u otro error: se reintenta después
    }
  }
  async function cuenta() { const t = await setting('nubeToken').catch(() => null); return t && t.cliente === C.clientId ? t.cuenta || null : null; }
  async function conectado() { const t = await setting('nubeToken').catch(() => null); return !!(t && t.cliente === C.clientId && (t.refresh || t.exp > Date.now())); }
  async function salir() { await setting('nubeToken', null); }

  // ------------------------------------------------------------------ Graph
  async function graph(tok, path, opt = {}) {
    const r = await fetch(path.startsWith('http') ? path : GRAPH + path, Object.assign({}, opt, {
      headers: Object.assign({ Authorization: 'Bearer ' + tok }, opt.body && !(opt.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}, opt.headers || {}) }));
    if (!r.ok) {
      const j = await r.json().catch(() => ({})), e = new Error((j.error && j.error.message) || 'Error ' + r.status);
      e.status = r.status; throw e;
    }
    return r.status === 204 ? null : r.json();
  }
  const ruta = s => s.split('/').map(encodeURIComponent).join('/');
  async function carpetaRaiz(tok) {
    if (destino) return destino;
    let it;
    if (C.link) it = await graph(tok, '/shares/u!' + b64url(new TextEncoder().encode(C.link)) + '/driveItem');
    else it = await graph(tok, '/me/drive/root:/' + ruta(C.ruta));
    if (!it.folder) throw new Error('La ruta de OneDrive no es una carpeta.');
    return destino = { drive: it.parentReference.driveId, item: it.id, nombre: it.name };
  }
  async function subcarpeta(tok, d, nombre) {
    try { return (await graph(tok, `/drives/${d.drive}/items/${d.item}:/${ruta(nombre)}`)).id; }
    catch (e) { if (e.status !== 404) throw e; }
    return (await graph(tok, `/drives/${d.drive}/items/${d.item}/children`, { method: 'POST',
      body: JSON.stringify({ name: nombre, folder: {}, '@microsoft.graph.conflictBehavior': 'replace' }) })).id;
  }
  async function subirArchivo(tok, drive, carpeta, nombre, blob) {
    const s = await graph(tok, `/drives/${drive}/items/${carpeta}:/${ruta(nombre)}:/createUploadSession`, { method: 'POST',
      body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': 'replace' } }) });
    const n = blob.size;
    if (!n) { await graph(tok, `/drives/${drive}/items/${carpeta}:/${ruta(nombre)}:/content`, { method: 'PUT', body: blob }); return; }
    for (let p = 0; p < n; p += CHUNK) {
      const fin = Math.min(n, p + CHUNK);
      const r = await fetch(s.uploadUrl, { method: 'PUT', headers: { 'Content-Range': `bytes ${p}-${fin - 1}/${n}` }, body: blob.slice(p, fin) });
      if (!r.ok) { const e = new Error('Error ' + r.status + ' subiendo ' + nombre); e.status = r.status; throw e; }
    }
  }

  // ------------------------------------------------------------------ cola
  async function cola() { return (await setting('nubeCola').catch(() => null)) || []; }
  /** Pone una cubicación en la cola: placa = nombre de la carpeta, entries = [{ name, blob }] */
  async function encolar(id, placa, entries) {
    await setting('nube:' + id, { id, placa, entries, at: new Date().toISOString() });
    const q = (await cola()).filter(x => x !== id); q.push(id); await setting('nubeCola', q);
    avisar();
  }
  async function pendientes() { return (await cola()).length; }
  /** Sube todo lo pendiente. Devuelve { subidos, pendientes, falta: 'login'|null, error } */
  function procesar() {
    if (corriendo) return corriendo;
    corriendo = (async () => {
      const res = { subidos: 0, pendientes: 0, falta: null, error: null };
      try {
        if (!configurado()) { res.pendientes = await pendientes(); return res; }
        if (navigator.onLine === false) { res.error = 'Sin conexión'; return res; }
        let q = await cola();
        for (const id of q.slice()) {
          const tok = await token();
          if (!tok) { res.falta = 'login'; break; }
          const it = await setting('nube:' + id);
          if (it) {
            avisar({ subiendo: it.placa });
            const d = await carpetaRaiz(tok), dir = await subcarpeta(tok, d, it.placa);
            for (const e of it.entries) await subirArchivo(await token() || tok, d.drive, dir, e.name, e.blob);
            await setting('nube:' + id, null); res.subidos++;
          }
          q = (await cola()).filter(x => x !== id); await setting('nubeCola', q);
        }
      } catch (e) {
        console.error(e);
        res.error = e.status === 403 ? 'Sin permiso para escribir en la carpeta de OneDrive (pide que la compartan contigo con permiso de edición).'
          : e.status === 404 ? 'No se encontró la carpeta de OneDrive. Revisa la ruta o el enlace en Configuración.'
          : e.message === 'Failed to fetch' ? 'Sin conexión' : e.message;
        if (e.status === 404 || e.status === 403) destino = null;
      } finally { corriendo = null; }
      res.pendientes = await pendientes();
      avisar(res);
      return res;
    })();
    return corriendo;
  }
  function avisar(info) { oyentes.forEach(f => { try { f(info || {}); } catch (e) { } }); }
  const alCambiar = f => oyentes.push(f);
  global.addEventListener('online', () => { if (configurado()) procesar(); });

  global.Nube = { config, configurado, soportado, login, volverDeLogin, token, cuenta, conectado, salir, encolar, pendientes, procesar, alCambiar, redirectUri };
})(window);
