# Cubicación LIDAR · volquetas y tractomulas de doble volco

Aplicativo web local (sin instalación, sin servidor y sin internet) para **cubicar volcos con el sensor
LiDAR del iPhone**. Se escanea el interior del volco con [SiteScape](https://www.sitescape.ai/), se
arrastra la carpeta exportada a la app y esta calcula la capacidad a ras, simula el llenado, evalúa el
estado del volco y deja un registro con modelo 3D, reporte en PDF e historial de control.

Abrir `app/index.html` con doble clic en **Edge o Chrome**, o **instalarla como app** en tableta,
celular o PC (ver abajo).

## App instalable (tableta, celular, PC)

La carpeta `app/` se publica en **GitHub Pages** (HTTPS) con el flujo `.github/workflows/publicar.yml`
cada vez que se sube a `main`. Desde esa dirección:

- **Android (Samsung Tab, celular) y PC**: abrir en Chrome o Edge → botón **Instalar** en la barra de
  abajo (o menú ⋮ → *Instalar app* / *Agregar a pantalla de inicio*).
- **iPhone / iPad**: abrir en Safari → Compartir → *Agregar a inicio*.

Una vez instalada abre como app propia y **funciona sin internet** (`sw.js` guarda todos los archivos).
El historial vive en cada equipo (IndexedDB); para pasarlo entre equipos se usan los archivos `.cubicaje`.

**Primera vez (dueño del repositorio):** Settings → Pages → *Source*: **GitHub Actions**.

### Cómo seguir mejorando sin afectar lo que está en uso

1. Trabajar en la rama **`desarrollo`** y probar en local: `node herramientas/servidor.js app 8080`
   y abrir `http://localhost:8080` en el PC, o la dirección `http://IP-del-PC:8080` que imprime, desde
   la tableta en la misma Wi-Fi. (Por IP no se puede instalar: Chrome exige HTTPS. Sirve para probar.)
2. Al terminar una versión, **subir la versión en dos sitios a la vez**: `VERSION` en `app/sw.js` y
   los `?v=` de `app/index.html` (el flujo de publicación se niega si no coinciden).
3. Pasar `desarrollo` a `main` (pull request). GitHub Pages publica sola en un minuto.
4. Las tabletas con la app instalada muestran **"Hay una versión nueva · Actualizar"** la próxima vez
   que la abran con internet. Si hay una cubicación sin guardar, la app pregunta antes de actualizar.

## Qué hace

| Módulo | Detalle |
|---|---|
| **Volqueta sencilla** | Un volco, un escaneo. |
| **Tractomula · doble volco** | Tráiler con dos volcos: se cubica cada uno y se suma. Acepta **un escaneo por volco** (recomendado) o **un solo escaneo con los dos volcos**, que la app separa automáticamente. |
| Capacidad a ras | Piso (RANSAC), paredes, borde superior, compuerta y frente; integración por celdas de 1–4 cm. Sin colmo. |
| Tope de llenado | Automático (borde de las paredes), horizontal, o **personalizado**: una línea quebrada dibujada sobre la vista lateral para volcos con realces irregulares. |
| Volumen muerto | Detecta el cajón del pistón/gato hidráulico, ajusta su forma (cuña) y lo descuenta según el nivel de llenado. |
| Cubicación final | Capacidad a ras × % de llenado asignado (barra, % o m³). En tractomula, por volco o el mismo % para los dos. |
| Tabla de aforo | Distancia libre del borde al material → volumen neto (cada 5, 10 o 20 cm). En pantalla, en el reporte y en CSV. |
| Peso estimado | Material y densidad suelta → toneladas; avisa si supera la carga máxima y a qué % de llenado equivale. |
| Flexómetro | Compara con la medición manual largo × ancho × alto (por volco) y explica la diferencia (caja rectangular vs. volumen real). |
| Estado del volco | Mapa de golpes y deformaciones en piso, paredes y compuerta, con calificación Bueno / Regular / Con daños. |
| Modelo 3D | Visor WebGL propio (nube, material, vistas, mapa de calor). Ratón o táctil (pellizco). |
| Historial y control | Búsqueda, filtros por tipo/estado/vigencia, orden por columna, indicadores de flota, variación frente a la cubicación anterior de la misma placa, vigencia (vigente / por vencer / vencida), exportación CSV. |
| Reporte | Imprimir / PDF con datos, 3D, planta, cortes, volumen muerto, estado, aforo y fotos. En tractomula: resumen del tráiler + una sección por volco. |
| Respaldo | Cada registro se guarda como archivo `.cubicaje` en una carpeta (OneDrive / compartida) y se puede importar en otro computador. |
| Configuración | Nombre de la organización, proyecto, logo, vigencia y tolerancias. |

## Estructura

```
app/
  index.html      interfaz
  app.js          lógica de la interfaz (tipos de vehículo, formulario, historial, reporte)
  cubicaje.js     motor de cálculo: lectura de SiteScape, análisis, separación de dos volcos, aforo
  estado.js       golpes y deformaciones
  registro.js     registros (IndexedDB), archivos .cubicaje y carpeta de respaldo
  visor3d.js      visor 3D WebGL
  graficos.js     planta, cortes, volumen muerto y mapa de estado (canvas 2D)
  tope.js         editor del tope máximo de llenado (vista lateral)
  zonas.js        editor de zonas en planta (material pegado, límite de altura)
  estilos.css
  pwa.js          app instalable: registra sw.js, botón Instalar y aviso de versión nueva
  sw.js           service worker (uso sin internet); VERSION = versión publicada
  manifest.webmanifest, iconos/   nombre, colores e íconos de la app instalada
  config.ejemplo.js   → copiar como config.local.js para fijar organización y tolerancias por defecto
  LEEME.md        guía de uso
pruebas/
  probar_motor.js prueba del motor con escaneos reales (Node)
herramientas/
  servidor.js     servidor local para probar en el PC y en la tableta por Wi-Fi (Node, sin dependencias)
```

No tiene dependencias: es HTML + JavaScript puro. `app/logo.png` y `app/config.local.js` son locales
(no se versionan); pon tu propio logo en `app/logo.png` o cárgalo desde **Configuración**.

## Tractomula de doble volco

- **Volco 1 = delantero** (junto al cabezote) · **volco 2 = trasero**.
- **Un escaneo por volco** es lo más preciso: cada volco tiene su propio piso, borde y cajón.
- **Un solo escaneo**: la app ubica el piso y la orientación del tráiler, mide la densidad de puntos del
  piso a lo largo (en dos franjas cercanas a las paredes, para no confundirse con el cajón del pistón)
  y corta en el tramo sin piso de la zona media (pared + espacio + pared). Luego analiza cada mitad por
  separado y decide cuál es el delantero por la orientación del frente de los volcos. Si no encuentra
  la separación, lo avisa y pide un escaneo por volco.
- El registro guarda los dos volcos (`units`), cada uno con su 3D, llenado, desglose, aforo y estado.

## Pruebas

```
node pruebas/probar_motor.js <carpeta_escaneo_1> [<carpeta_escaneo_2>]
```

Con dos carpetas arma un tráiler sintético (los dos volcos en línea en una sola nube) y verifica que la
separación automática devuelve los mismos volúmenes que los escaneos originales.

## Compatibilidad

Los registros y archivos `.cubicaje` de la versión anterior (solo volquetas) se abren e importan sin
cambios. Navegador: Edge o Chrome (la carpeta de respaldo usa File System Access API).

## Límites

- La capacidad es **a ras, sin colmo**. La calificación del estado es indicativa y no reemplaza la inspección visual.
- Las densidades de material son valores sueltos de referencia: ajústalas con datos de laboratorio o báscula.
- La separación automática de dos volcos en un solo escaneo se validó con datos sintéticos (dos volquetas
  reales puestas en línea); con un tráiler real conviene contrastar las primeras veces contra un escaneo por volco.
