/* =========================================================================
   App instalable (PWA): registra el service worker, ofrece "Instalar" y avisa
   cuando hay una versión nueva publicada. Abierta con doble clic (file://)
   no hace nada: la app sigue funcionando como siempre.
   ========================================================================= */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
  const $ = id => document.getElementById(id);
  let accion = null;
  function barra(msg, boton, fn) {
    $('pwaMsg').textContent = msg; $('pwaGo').textContent = boton; accion = fn;
    $('pwaBar').classList.remove('hidden');
  }
  $('pwaGo').addEventListener('click', () => { $('pwaBar').classList.add('hidden'); if (accion) accion(); });
  $('pwaNo').addEventListener('click', () => $('pwaBar').classList.add('hidden'));

  // ---- instalar (Chrome / Edge en Android y Windows; en iPhone: Compartir → "Agregar a inicio")
  let prompt = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); prompt = e;
    barra('Instala Cubicación LIDAR en este equipo: abre como app y funciona sin internet.', 'Instalar', async () => {
      prompt.prompt(); await prompt.userChoice.catch(() => { }); prompt = null;
    });
  });
  window.addEventListener('appinstalled', () => $('pwaBar').classList.add('hidden'));

  // iPhone / iPad: no hay botón "Instalar"; se explica cómo agregarla a la pantalla de inicio
  const IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  const instalada = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const NO_IOS = 'cubicacion-ios-aviso';
  if (IOS && !instalada && !localStorage.getItem(NO_IOS)) {
    setTimeout(() => barra('Para instalar la app en el iPhone: toca Compartir (el cuadro con la flecha ⬆) y luego "Agregar a inicio". Así abre como app y funciona sin internet.',
      'Entendido', () => { try { localStorage.setItem(NO_IOS, '1'); } catch (e) { } }), 1500);
  }

  // ---- versión nueva
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!recargando) { recargando = true; location.reload(); } });
  function avisar(sw) {
    barra('Hay una versión nueva de la app.', 'Actualizar', () => {
      const sinGuardar = /Sin guardar/.test(($('saveState') || {}).textContent || '');
      if (sinGuardar && !confirm('Hay una cubicación sin guardar que se perderá al actualizar. ¿Actualizar de todas formas?')) { avisar(sw); return; }
      sw.postMessage('activar');
    });
  }
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      const vigilar = sw => sw && sw.addEventListener('statechange', () => { if (sw.state === 'installed' && navigator.serviceWorker.controller) avisar(sw); });
      if (reg.waiting && navigator.serviceWorker.controller) avisar(reg.waiting);
      vigilar(reg.installing);
      reg.addEventListener('updatefound', () => vigilar(reg.installing));
      // buscar versiones nuevas al volver a la app y cada hora
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => { }); });
      setInterval(() => reg.update().catch(() => { }), 3600 * 1000);
    } catch (e) { console.warn('Service worker no registrado:', e); }
  });
})();
