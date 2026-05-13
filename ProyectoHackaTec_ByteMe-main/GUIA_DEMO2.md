# Guía para presentar IEEPCNLink

Este archivo es para nosotros: cómo enseñarle el sistema a los jueces y cómo
probarlo entre el equipo antes del día de la presentación. No tiene nada de
técnico, todo es uso de los paneles.

Si algo se rompe en vivo, en la última sección dejé el plan B.

## Antes de empezar

Lo primero es tener listas tres pantallas, porque el momento más fuerte de
la demo es enseñar los tres paneles sincronizados al mismo tiempo:

- La pantalla grande o el proyector va a ser el panel **Central**.
- Un celular (o la vista móvil del navegador) va a ser el **CAEL**.
- Una laptop al lado va a ser el **SEL**.

En las tres ventanas abres `http://localhost:8080` y dejas la pantalla de
login. Importante: si alguien estuvo probando antes, conviene que entres
como ADMIN y toques "Cargar datos demo" y "Reiniciar jornada del CAEL"
para arrancar con un estado limpio.

Las cuentas que vas a usar:

- ADMIN: `ADMIN-IEEPCNL` / `admin2026`
- CAEL: `CAEL-D01Z02A031` / `demo2026`
- SEL: `SEL-D01` / `sel2026`
- Central: `CENTRAL-001` / `central2026`

En cualquier pantalla de login, **Alt + D** llena solo las credenciales
del rol que tengas seleccionado. Sirve un montón para no estar tecleando
frente a los jueces.

## El recorrido para los jueces

Calcula entre 8 y 10 minutos.

### 1. Abrir con el problema

Empieza explicando de qué va el reto, sin meterte todavía a la pantalla.
Algo así:

> "El IEEPCNL coordina más de siete mil casillas el día de la elección.
> Hoy esa información se mueve por radio, llamadas y WhatsApp. Lo que
> hicimos es unificar todo en una sola plataforma."

### 2. Login y los tres perfiles

En la pantalla grande muestras la pantalla de login. Ahí señalas el
granate institucional y explicas que hay tres perfiles distintos: el
CAEL que está en la casilla, el SEL que supervisa una zona y la
supervisión central que coordina desde la oficina. Eliges **CENTRAL**,
Alt + D, entrar.

### 3. Mostrar que los datos son reales

Cuando carga el dashboard, lo primero que enseñas es el mapa. Aquí el
punto es dejar claro que **no son datos inventados**:

> "Estas son las 7,441 casillas oficiales que nos entregó el IEEPCNL,
> los 51 municipios de Nuevo León. Por defecto vemos el Área
> Metropolitana porque es donde se concentra el volumen."

Cambias el filtro a Monterrey, el mapa se reagrupa. Le das click a
cualquier pin para que vean que sale sección, ubicación, fase y tipo.

### 4. La jornada empieza desde cero

Vas al sidebar, sección "Modo demo". Esta sección solo la ve el ADMIN.
Tocas **"Vaciar operación"** y confirmas. Los KPIs se van a cero.

> "Así es como arranca el sistema antes del día de la elección. El
> catálogo de casillas está listo pero todavía no hay incidencias ni
> paquetes."

Después tocas **"Reiniciar jornada del CAEL"** y confirmas. Eso deja al
CAEL demo con todas sus casillas en fase de preparación, como si
acabaran de empezar el día.

### 5. El CAEL captura desde campo

Te pasas al celular. Login con Alt + D. Lo primero que sale es el hub
del CAEL con sus casillas asignadas y el progreso de la jornada en
cero.

> "Esta es la vista que tiene el capacitador en su teléfono. Ve sus
> casillas, los siete pasos de la jornada y qué tiene que hacer en
> cada momento."

Tocas **"Registrar instalación"**, eliges "Sí, se instaló", confirmas.
El timeline marca la hora real y la casilla pasa a fase **Instalada**.
Tocas **"Confirmar inicio de votación"** para que avance otro paso.

Ahora viene la parte que más impresiona: tocas **"Reportar
incidencia"**, eliges "Sí, es algo grave", luego categoría
**Violencia**, y escribes algo como *"persona armada amenaza en la
entrada"*. Envías.

> "El sistema clasificó solo: lo etiquetó como violencia, prioridad
> crítica, y le sugirió al CAEL qué hacer. Esto pasó sin que nadie
> en una oficina interviniera."

### 6. La sincronización en vivo (el momento clave)

Sin tocar nada, volteas a la pantalla grande del Central. Pausa un
segundo para que los jueces alcancen a ver:

- Aparece un toast rojo arriba.
- El pin de esa casilla empieza a pulsar en el mapa.
- El contador de "Críticas" sube.
- La incidencia aparece en el feed con su categoría y prioridad.

> "Miren, sin recargar nada. La supervisión central se entera al
> instante de lo que captura el CAEL."

Después te pasas a la laptop con el panel del SEL. Ahí ya está
listada también la incidencia. Le das **"Atender"** y cambia a "En
atención". Vuelves al Central y el cambio ya está reflejado.

### 7. Funciona sin internet

Aquí muestras la tolerancia a conectividad limitada, que es uno de los
requisitos explícitos del reto. En el celular del CAEL desactivas la
red (modo avión o desde las herramientas del navegador). Capturas otra
incidencia, algo más leve como *"fila muy larga, gente esperando"*, y
la envías.

> "Aunque no haya señal, el reporte se guarda en el teléfono. No se
> pierde."

Reactivas la red. La incidencia se sincroniza sola y aparece en el
Central. Sin botones, sin nada.

### 8. Cadena de custodia del paquete

Volvés al Central y del sidebar eliges **"Cadena de custodia"**. Le
das click a cualquier paquete y aparece el timeline con los cuatro
eventos: integración, salida, en ruta y recepción. Cada uno tiene
responsable, hora y observaciones.

> "Cada paquete electoral queda auditable de extremo a extremo, con
> evidencia y georreferenciación."

### 9. Reportes

Del sidebar tocas **"Exportar reporte CSV"** y se descarga el archivo.

> "Reporte listo para el archivo del Instituto, con todos los campos
> que necesita el área de operación."

### 10. Cierre

Termina con una idea fuerte y corta:

> "Datos reales del IEEPCNL, los tres perfiles sincronizados en vivo,
> tolera la falta de internet, cadena de custodia auditable. Cien
> por ciento código abierto, sin servicios de pago. Listo para
> escalar a la jornada 2027."

## Para probar entre el equipo

La idea es que cada quien tome un rol distinto y haga el recorrido
completo en su dispositivo. Si lo corremos varias veces antes de la
presentación, vamos a tener bien medido el tiempo y los gestos.

Reparto sugerido:

- Tú como ADMIN, controlando el Central y la sección de modo demo.
- Una persona como CAEL en un celular real (no en el navegador), para
  que se vea cómo se siente la captura de verdad.
- Una persona como SEL en una laptop.
- Una persona como Central operador (sin admin) para validar que sin
  el rol ADMIN no se ve la sección de modo demo (la verificación de
  permisos es importante).

Cada quien tiene que cubrir esto en su panel:

**El del CAEL:**
- Avanzar las siete fases de la jornada, una por una, sin que se
  rompa nada.
- Reportar una incidencia grave y verificar que se clasifique sola
  como crítica.
- Activar el modo offline, capturar una incidencia, reactivar la red
  y confirmar que aparece en el Central.
- Cerrar sesión desde el botón del header.

**El del SEL:**
- Navegar las cuatro vistas (resumen, casillas, incidencias,
  paquetes). Aclaración: la de paquetes está como placeholder, no es
  un bug, es alcance que recortamos.
- Ver que la incidencia del CAEL aparece en su tabla en estado
  clasificada.
- Tocar "Atender" y ver que pasa a "En atención".
- Probar los filtros de prioridad y estado.

**El del Central:**
- Ver que los KPIs cargan al login.
- Cambiar filtros de municipio y fase en el mapa.
- Recibir las alertas en vivo cuando el CAEL captura algo.
- Probar el botón de pausar el feed.
- Exportar el CSV.

**El ADMIN (que eres tú):**
- Confirmar que la sección "Modo demo" aparece en el sidebar.
- Vaciar operación, cargar demo y reiniciar jornada del CAEL, viendo
  que los otros paneles se enteran sin recargar.

### Frases para probar el clasificador

Estas son útiles tanto para ensayar como para que la persona que
juegue el rol del CAEL en la demo no se trabe pensando qué escribir:

- *"persona armada amenaza"* → violencia, crítica.
- *"están entregando despensas afuera"* → compra de votos, alta.
- *"fila muy larga, tres horas de espera"* → operativa, media.
- *"no sé qué pasa, todo raro"* → cae en "otro", media (baja
  confianza, sirve para mostrar que no inventa).

### Entre ensayos

Después de cada ensayo, como ADMIN haz esto para que el siguiente
arranque limpio:

1. Cargar datos demo (deja la BD con las 70 incidencias y 30 paquetes
   de muestra).
2. Reiniciar jornada del CAEL (deja al CAEL demo en fase cero).

## Plan B si algo se cae

Cosas que sabemos que pueden pasar y cómo salir del paso sin que se
note:

**El navegador no muestra los cambios recientes.** Esto pasa porque
la app guarda cosas en caché para el modo offline. Solución rápida:
Ctrl + F5 dos o tres veces. Si insiste, abre las herramientas del
navegador (F12), pestaña Application, Service Workers, "Unregister",
y recarga.

**El CAEL no logra activar el modo offline en el momento.** No
insistas, sigue con el resto del flujo. La parte offline es bonita
pero el dashboard en vivo es más impactante.

**El WebSocket se desconectó.** Si ves que los toasts ya no aparecen
en el Central, recarga la página. Se reconecta solo cada cuatro
segundos pero a veces tarda y mejor recargar.

**Algo no responde nada.** Lo más probable es que se haya caído el
contenedor del backend. Que alguien del equipo abra una terminal y
corra `docker compose restart backend`. Tarda unos 20 segundos en
volver. Mientras tanto, vas a la sección del mapa, que ya está
cargada en pantalla y no se va a borrar.

**Sin internet en el venue.** Todo el sistema corre local, así que
no importa. Lo único que jala de fuera son las imágenes del mapa
(OpenStreetMap) y las fuentes (Google Fonts). Si quieres seguro,
abre el dashboard en la mañana con red, así las imágenes ya quedan
en caché.

## Lo que mejor no mostrar

Tres cosas que conviene saltar para no exponer huecos:

- La vista de paquetes del SEL: está como placeholder. Si los jueces
  preguntan, di que el detalle de paquetes se ve mejor desde el
  Central (que sí está completo).
- Intentar mover una casilla ajena desde el CAEL: el sistema lo
  bloquea (eso está bien), pero no es algo que quieras mostrar
  porque sale un error feo.
- El endpoint técnico del clasificador en Swagger: el clasificador
  se ve mejor en acción dentro del flujo del CAEL.
