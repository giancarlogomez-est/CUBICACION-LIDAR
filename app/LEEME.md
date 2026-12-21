# Cubicación LIDAR · volquetas y tractomulas de doble volco

Aplicativo local (sin instalación ni internet). Abrir `index.html` con doble clic en Edge o Chrome.

## Flujo de trabajo
0. **Tipo de vehículo**: *Volqueta sencilla* o *Tractomula · doble volco*.
1. **Escaneo**: escanear el interior del volco con SiteScape (piso, paredes, compuerta y frente completos)
   y arrastrar la **carpeta completa** exportada al recuadro (o "Seleccionar carpeta…").
   - **En tableta o celular** (el navegador no deja elegir carpetas): botón **"ZIP o archivos…"** y elegir
     el **ZIP** del escaneo, o `capture.json` y `Cloud.log` juntos (mantener presionado para elegir varios).
     En el PC también se puede usar ese botón o arrastrar el ZIP.
   - **Tractomula**: elegir cómo se escaneó el tráiler.
     - *Un escaneo por cada volco (recomendado)*: arrastrar el del **volco 1 (delantero, junto al cabezote)**
       y el del **volco 2 (trasero)** en su recuadro.
     - *Un solo escaneo con los dos volcos*: arrastrar una sola carpeta; la app separa los dos volcos.
2. **Datos de la cubicación**: placa (en tractomula: cabezote y tráiler), fecha, empresa, conductor, C.C.,
   cubicado por, medidas con flexómetro (una fila por volco), material y densidad (opcional, para el peso),
   fotos (hasta 6) y observaciones.
   - **Medición manual**: largo, ancho y alto del volco y el **volumen muerto** del cajón del pistón como
     trapecio (base mayor, base menor, alto y ancho). La app calcula
     V muerto = (B + b) ÷ 2 × h × a y **volumen útil = L × A × H − V muerto** (se puede escribir otro valor).
   - **Fotos**: *Tomar foto* abre la cámara de la tableta o el celular; *Desde la galería* elige fotos ya tomadas.
   - Si la placa ya fue cubicada, o si ese mismo escaneo ya está guardado, la app lo avisa.
3. **Resultado**: capacidad a ras (sin colmo y sin volumen muerto), comparación con el flexómetro,
   desglose caja rectangular vs. volumen real y modelo 3D.
   **Cubicación final = capacidad a ras × porcentaje de llenado asignado** (barra, campo % o campo m³).
   - **Tractomula**: el esquema del tráiler muestra los dos volcos; clic en un volco (o en los botones
     *Volco 1 / Volco 2*) para ver su 3D, cortes, desglose, aforo y estado. La cubicación final es la
     **suma de los dos**. Con "mismo % en los dos volcos" marcado, el llenado se aplica a ambos.
   - **Tabla de aforo**: distancia libre del borde al material → volumen. Sirve para cubicar un viaje en
     campo midiendo con flexómetro cuánto le falta al material para llegar al borde.
   - **Peso estimado**: cubicación final × densidad suelta; avisa si supera la carga máxima.
4. **Estado del volco**: mapa de golpes y deformaciones (piso, paredes y compuerta) con calificación
   indicativa (Bueno / Regular / Con daños) y lista de golpes con ubicación.
5. **Firmas** (en el formulario, debajo de Observaciones): *Firmar* abre un recuadro donde el conductor
   y quien cubica firman en la pantalla con el lápiz o el dedo (con lápiz el trazo sigue la presión).
   - Antes de firmar hay que cargar el escaneo, asignar el llenado y escribir el nombre de quien firma.
   - La firma **acepta la cubicación final de ese momento**. Si después cambia el llenado o se recalcula,
     la firma queda marcada en naranja y **no sale en el reporte** hasta firmar de nuevo.
   - Se guarda con el registro (historial y archivo `.cubicaje`) con su fecha y hora.
6. **Guardar cubicación** → queda en **Historial y control**. **Imprimir reporte / PDF** genera el reporte
   con logo, datos, 3D, cortes, aforo, fotos, estado y las firmas sobre su línea (en tractomula, una
   sección por volco).
   - Al guardar como PDF el nombre propuesto es `añomesdía_PLACA_medicion Lidar` (por ejemplo
     `20261211_TFT874_medicion Lidar`), con la fecha de la cubicación.
   - Los modelos 3D del informe muestran en azul el **tope máximo de llenado** (también el delimitado a mano).
   - El **formato oficial de medición manual** (*Cubicaje volquetas*) ya no sale como primera hoja. Si se
     necesita, se activa en *Configuración → Formato oficial → Incluir el formato oficial como primera hoja*.
   - **Carpeta de respaldo** (PC con Edge o Chrome): configurarla una vez en *Historial y control* (por ejemplo
     `OneDrive - OHLAGROUP\002 ACCESOS NORTE\008 CUBICACIÓN DE VOLQUETAS`). Al guardar se crea
     **una carpeta por placa** con el **informe** (`…_informe.html`, se abre y se imprime o guarda en PDF),
     el **ZIP del escaneo LiDAR** y el `.cubicaje`.
   - **En tableta o celular** el navegador no puede escribir en carpetas: al guardar se descarga
     `PLACA_fecha_id_respaldo.zip`. En el PC, *Importar .cubicaje o respaldos de tableta…* lo pasa al
     historial y a la carpeta de la placa.

## OneDrive: todo a la misma carpeta desde cualquier dispositivo
Con el **ID de aplicación** en *Configuración → OneDrive*, cada **Guardar cubicación** (tableta, celular, iPhone o PC)
sube a `002 ACCESOS NORTE\008 CUBICACIÓN DE VOLQUETAS\PLACA\` el informe, el ZIP del escaneo LiDAR y el `.cubicaje`.
- La primera vez: botón **☁ Iniciar sesión OneDrive** (arriba a la derecha) con el correo de la empresa.
  La pantalla es la de Microsoft; la app nunca ve la contraseña. La sesión dura ~24 h sin uso; después pide entrar otra vez.
- Sin señal, la cubicación queda **pendiente** (botón naranja) y se sube sola cuando vuelve internet.
- Si la carpeta es del OneDrive de otra persona, compartirla con permiso de **edición** y pegar el **enlace** en Configuración.

**Registro de la app (una sola vez, en Microsoft Entra ID de la empresa; normalmente TI):**
1. entra.microsoft.com → *Aplicaciones → Registros de aplicaciones → Nuevo registro*.
   Nombre: `Cubicación LIDAR`. Cuentas: *solo este directorio organizativo*.
2. *URI de redirección*: plataforma **Aplicación de página única (SPA)** con
   `https://giancarlogomez-est.github.io/CUBICACION-LIDAR/` (y `http://localhost:8080/` para pruebas).
3. *Permisos de API → Microsoft Graph → Delegados*: `Files.ReadWrite.All`, `User.Read`, `offline_access`, `openid`, `profile`
   (si la empresa no deja que los usuarios acepten permisos: *Conceder consentimiento de administrador*).
4. Copiar el **Id. de aplicación (cliente)** y el **Id. de directorio (inquilino)** a *Configuración → OneDrive*.

## Si no deja cargar la carpeta del escaneo
Si aparece "El navegador no pudo leer los archivos del escaneo" (o *A requested file or directory could not
be found…*), la ruta de la carpeta es demasiado larga para Windows (más de 260 caracteres contando el nombre
del archivo) o OneDrive no ha descargado los archivos. **Copia la carpeta del escaneo a una ruta corta**,
por ejemplo `C:\Escaneos\TJY132-2026-Nov-26-archive`, y cárgala desde ahí. El aplicativo y la carpeta de
respaldo sí pueden quedarse en OneDrive.

## Historial y control
- **Recubicar** (en cada fila): empieza una cubicación nueva del mismo vehículo con sus datos ya llenos
  (tipo, placa, empresa, conductor, material); solo se carga el escaneo nuevo. Al guardar queda como otra
  cubicación de la placa, marcada *Recubicaje n.º …*, con su variación frente a la anterior. La cubicación
  anterior no se modifica.
- Buscar por placa, empresa, conductor o C.C.; filtrar por tipo, estado y vigencia; "solo la última por placa".
- Clic en el título de una columna para ordenar.
- **vs. anterior**: variación de la capacidad a ras frente a la cubicación anterior de la misma placa
  (detecta realces o reparaciones del volco).
- **Vigencia**: vigente / por vencer / vencida según los meses definidos en Configuración.
- Exportar a CSV (se abre en Excel) con todos los datos, incluidos los dos volcos de cada tractomula.

## Modelo 3D
- Arrastrar = girar · clic derecho o Shift + arrastrar = mover · rueda = zoom. En pantalla táctil: un dedo
  gira, dos dedos acercan y mueven.
- Vistas: 3D, Planta, Lateral, Compuerta, Frente. Nube / Material / Tope se encienden y apagan.
- La lámina azul es el **tope máximo de llenado**; mientras lo editas se ve en verde el tope nuevo.
- Colores: Real o Altura. Los golpes tienen su propio visor 3D en "Estado del volco".
- El bloque rojo es el **volumen muerto** (cajón del pistón): no se cuenta ni se llena.
- Los puntos fuera del volco se eliminan automáticamente.

## Elegir el frente y la compuerta
La app toma como frente el extremo más alto del volco. Si se equivoca (por ejemplo, una compuerta con realce
más alto que el frente), en **Resultado → Planta y cortes** pulsa **⇄ Intercambiar frente y compuerta**: se
recalcula con los extremos invertidos (el cajón del pistón se busca en el nuevo frente). La elección es de cada
volco, se guarda con el registro y sale en los avisos, en el informe y en la tabla de ajustes con su cambio de
volumen. El tope dibujado a mano y las zonas se quitan al intercambiar, porque se miden desde la compuerta.

## Zonas en planta: material pegado y límites de altura
En **Resultado → Zonas en planta** se ve el volco desde arriba, coloreado por la altura del fondo (más oscuro =
más alto). Al pasar el cursor se lee la altura del fondo en ese punto.
- **＋ Material pegado**: arrastra sobre la mancha de material que quedó pegado al volco. Los puntos de esa
  zona dejan de contar y el fondo se reconstruye con el piso de alrededor, así el material **no resta volumen**.
  El resultado indica cuántos m³ se recuperaron. El cajón del pistón nunca se trata como material.
- **＋ Límite de altura**: dentro de la zona el llenado no pasa de la altura que escribas (metros sobre el piso).
  Sirve para delimitar el tope también en planta, no solo a lo largo.
- **＋ Volumen muerto**: marca en planta un sólido que resta volumen cuando la app no detecta el cajón del
  pistón, o para curvas, refuerzos e irregularidades del volco. Al marcar la zona aparece debajo la **vista en
  altura**: el corte longitudinal y el transversal de la nube de puntos dentro de la zona, con el fondo
  escaneado en marrón. Ahí se dibuja el **perfil** del muerto arrastrando sus puntos (clic en la línea agrega
  uno, doble clic lo quita): pie a 0, cara inclinada y techo plano dan el trapecio típico del cajón del gato.
  El perfil arranca siguiendo el fondo escaneado; **Seguir el perfil escaneado** lo vuelve a ajustar. Lo
  descontado se suma al volumen muerto del resultado y la vista en altura sale en el informe.
  El **corte transversal** se edita igual (arrastrar, clic, doble clic) para darle costados inclinados: el
  sólido que resta es lo que queda bajo los dos perfiles a la vez.
- **Material pegado con alturas (tridimensional)**: en la tabla de zonas, el material pegado tiene **de / a**
  (altura inferior y superior). Vacío = toda la altura, como antes. Con alturas, la zona es un sólido: cada
  esquina en planta lleva su altura inferior y su altura superior (4 esquinas = 8 puntos), editables una por
  una en la tabla de puntos. Solo los puntos escaneados dentro del sólido dejan de contar; lo que hay por
  debajo o por encima sigue contando. La vista en altura pinta en magenta lo que se toma como material.
  En la vista en altura las caras se **arrastran**: en el corte longitudinal sube o baja el lado de la compuerta
  o el del frente; en el transversal, el costado izquierdo o el derecho.
- **Coordenadas**: al seleccionar una zona, debajo aparece la tabla de sus **puntos en planta** (distancia desde
  la compuerta y desde el costado izquierdo) para escribirlos con número; en el volumen muerto, también las
  tablas del perfil longitudinal y del transversal.
- **＋ Quitar puntos** (limpieza a mano): marca en planta los puntos que sobran. La planta muestra también, en
  gris, lo escaneado alrededor del volco (30 cm de margen), para poder marcar lo que queda fuera. En la tabla se
  pone **de / a** qué altura se limpia (por defecto, toda) y la vista en altura pinta en morado lo que se quita.
  Esos puntos no entran al cálculo ni quedan en la nube guardada del registro.
  Las zonas de **quitar** y **devolver puntos**, una vez aplicadas, dejan de dibujarse en la planta para poder
  marcar otra encima; siguen vigentes y aparecen en la tabla **Cambios de puntos ya aplicados**, con **Ver** (la
  muestra de nuevo) y **Deshacer** (la quita y recalcula de una vez). La limpieza de puntos (quitar) corrige
  errores de lectura del escaneo y **no aparece en el reporte final**; sí queda guardada en el registro.

**Dos PDF.** *Reporte final / PDF* es el que firma el conductor (`añomesdía_PLACA_medicion Lidar`): muestra los
esquemas (planta, vistas en altura, tope) pero no menciona los ajustes hechos a mano ni la limpieza de puntos. *Informe técnico / PDF* (`añomesdía_PLACA_informe tecnico Lidar`) es de uso interno y
lleva todas las modificaciones, incluida la limpieza: cuántos puntos se quitaron, dónde y su efecto.
- **⬚ Ajustar contorno** (hasta dónde se mide): si la app deja volco sin medir (por ejemplo, el frente quedó
  corto) o mide de más, este botón pone sobre la planta el contorno detectado como una línea a trazos. Se
  arrastran el **frente**, la **compuerta** o los **costados** (o las esquinas) hasta donde va el volco; la
  planta muestra en gris lo escaneado alrededor. Al aplicar, todo se recalcula con ese contorno (también el
  cajón del pistón). El informe dice cuánto se movió cada lado y su efecto. Quitar la zona vuelve al automático.
- **＋ Devolver puntos**: si el contorno automático dejó por fuera una parte que sí es volco (un abombamiento,
  una esquina, un realce), márcala en planta: las celdas con puntos escaneados dentro de la zona vuelven al
  cálculo. Alcanza hasta 25 cm por fuera del contorno; lo que queda por debajo del piso del volco no se devuelve.
- **Registro de ajustes**: el informe trae la tabla *Ajustes hechos a mano y su efecto en la capacidad*, con una
  fila por cada zona y por el tope dibujado a mano: cómo se definió, su área y cuántos m³ sumó o restó, más la
  capacidad sin ajustes y con ellos. La tabla de zonas en pantalla muestra el mismo cambio por zona.
- Las esquinas se arrastran; clic en un borde agrega una esquina y doble clic la quita. Al terminar, **Aplicar y
  recalcular**. Las zonas son de cada volco, se guardan con el registro y salen en el 3D (contorno magenta o
  azul), en los avisos y en el informe.

## Tope máximo de llenado (realces irregulares)
Por defecto el volco se llena hasta el plano del borde de las paredes laterales. Si el volco tiene
realces extraños, tramos más altos o más bajos, o una pieza que une la compuerta con el realce
lateral, define tú el tope en **Resultado → Tope máximo de llenado** (debajo del modelo 3D):

- La gráfica es la vista lateral del volco: en gris la nube, en azul y naranja el borde detectado de
  cada pared, en morado la altura de la compuerta y del frente, y la línea azul es el tope actual.
- **Seguir el borde detectado**: crea el tope siguiendo el borde real (el más bajo de los dos lados).
- **Dibujar a mano**: parte del tope actual. Arrastra los puntos; clic sobre la línea agrega un punto y
  doble clic lo quita. También puedes escribir distancia y altura en la tabla.
- **Aplicar y recalcular** vuelve a cubicar con ese tope. **Volver al automático** lo quita.
- El tope es una línea quebrada a lo largo del volco y recto de lado a lado. En tractomula cada volco
  tiene el suyo. Queda guardado en el registro, sale en el reporte (con la gráfica y los puntos) y en
  el CSV (columna `tope_llenado`).
- También se puede cambiar en un **registro abierto desde el historial** (*Abrir 3D*), sin volver a cargar el
  escaneo: se recalcula con la nube guardada en el registro (hasta 900.000 puntos). El resultado puede variar
  hasta cerca de 1 % frente al escaneo completo y el registro queda con ese aviso; para el valor definitivo
  carga de nuevo la carpeta o el ZIP del escaneo. Lo mismo aplica al cambiar el criterio y pulsar *Recalcular*.

## Método de cálculo
1. Piso (RANSAC), orientación de paredes, frente (extremo más alto) y compuerta.
2. Plano del borde superior de las paredes laterales → nivel a ras (paralelo al borde, recomendado;
   u horizontal). Opción de limitar a la altura de la compuerta, o tope personalizado (ver arriba).
3. Fondo por celdas de 2 cm (capa densa más baja de puntos: ignora reflejos sueltos), descuenta paredes
   abombadas, esquinas redondeadas y el **cajón del pistón** (detectado automáticamente).
4. Estado: cada superficie se compara con su forma suavizada (plano local, ventana ~40 cm); se marcan
   deformaciones locales > 1,5 cm y golpes > 2 cm. La calificación es indicativa, no reemplaza la inspección visual.
5. **Dos volcos en un escaneo**: se busca, en la zona media del tráiler, el tramo más largo sin piso
   (pared + espacio + pared) y se corta por su centro; cada mitad se calcula como un volco independiente.

## Datos y respaldo (configurar una sola vez)
1. Ir a **Historial y control → Configurar carpeta de respaldo…** y elegir una carpeta segura
   (ideal: OneDrive o carpeta compartida de la empresa). El navegador pide permiso: aceptar.
2. Desde ese momento, cada **Guardar cubicación** escribe:
   - `registros/PLACA_fecha_id.cubicaje` (registro completo: 3D, datos, fotos y estado; ~5–8 MB por volco).
   - `historial_cubicaciones.csv` (tabla de todas las cubicaciones, se abre en Excel).
3. **Otro computador o recuperación**: abrir el aplicativo, configurar la misma carpeta y pulsar
   **Importar desde la carpeta**. También se pueden importar archivos `.cubicaje` sueltos.
- Los registros de la versión anterior (solo volquetas) se abren e importan sin cambios.
- Usar siempre **Edge o Chrome** (la carpeta de respaldo no funciona en Firefox).

## Configuración
Pestaña **Configuración**: nombre de la organización y proyecto (encabezado y reportes), logo, vigencia
de la cubicación y tolerancias (LiDAR vs. flexómetro y vs. cubicación anterior).
Para fijar valores por defecto en todos los computadores, copiar `config.ejemplo.js` como `config.local.js`.
El logo por defecto es `logo.png` en esta carpeta.

## Para instalar en otro computador
Copiar la carpeta `app` completa (o dejarla en OneDrive/carpeta compartida) y abrir `index.html`.
No necesita instalación, internet ni permisos de administrador.

## Cotas medidas en el escaneo

La planta y los dos cortes (en pantalla y en los dos PDF) llevan cotas sacadas de la nube de puntos, no de
medidas nominales: **largo** interior, **ancho** entre paredes en tres secciones (cerca de la compuerta, mitad
y cerca del frente) y **alto** del piso al tope de llenado en esas mismas secciones. La tabla del informe trae
además el ancho y el alto promedio con su mínimo y máximo.

## Reporte final en 3 hojas, consecutivo y precisión (v2.25)

- **Reporte final / PDF** (un volco): hoja 1 con el volumen certificado, los datos del vehículo, el modelo 3D con
  el llenado, la foto y las firmas; hoja 2 con planta, cortes y volumen muerto; hoja 3 con caja rectangular vs.
  volumen real, estado del volco (el 3D de golpes solo si hay golpes) y tabla de aforo. La tractomula y el
  informe técnico conservan la distribución anterior.
- **Consecutivo**: `PLACA-AAAAMMDD-NN` (NN = número de cubicación de esa placa en ese día). Se fija al guardar y
  sale en el encabezado y en el pie de cada hoja, junto a "Hoja n de N".
- **Capacidad de carga (tarjeta)**: campo opcional, tal como aparece en la licencia de tránsito. Solo informativo.
- Se quitaron de la pantalla y del informe el material y el peso estimado.
- **Precisión**: solo en pantalla (detalle del resultado e indicadores del historial), nunca en el impreso. Es el
  promedio de las diferencias LiDAR vs. medición manual de las cubicaciones que tienen medida manual. El impreso
  del reporte final tampoco lleva la línea "Diferencia capacidad LiDAR vs. manual".
- **Realce** (v2.26): "¿Tiene realce?" Sí / No y, si lo tiene, el tipo (tablas de madera, lámina soldada, otro).
  Sale junto al volumen certificado.
- **Fotos del volco y del realce** (v2.26): la primera foto es la del vehículo (hoja 1); las cuatro siguientes
  salen en la hoja 3 del Reporte final. Las demás solo van en el informe técnico.
