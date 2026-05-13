# IEEPCNLink — Documentación del proyecto

Hackathon ByteMe, reto del IEEPCNL (Instituto Estatal Electoral y de
Participación Ciudadana de Nuevo León).

Última actualización: 13 de mayo de 2026.

## Sobre qué trata el proyecto

!!!!! EN CADA PANEL HAY UN BOTON DE "?" EL CUAL EXPLICA A DETALLE TODAS LAS FUNCIONES DE CADA PANEL!!!!

IEEPCNLink es una plataforma para darle seguimiento en vivo a la jornada
electoral del estado de Nuevo León. La idea es que toda la gente que
participa en una elección (los capacitadores en campo, los supervisores
zonales y la gente que coordina desde la oficina central) trabaje sobre la
misma plataforma y vea lo que está pasando en tiempo real, en lugar de andar
moviendo información por radio o WhatsApp como pasa hoy.

El reto del IEEPCNL pidió básicamente esto:

- Que se pueda capturar rápido lo que va pasando en cada casilla
  (instalación, votación, incidentes, cierre, escrutinio, paquete electoral,
  entrega).
- Que cada perfil vea solo lo que le corresponde (un capacitador no debería
  estar viendo problemas de casillas que no son suyas).
- Que las incidencias se clasifiquen automáticamente por gravedad para que
  no se pierda tiempo decidiendo qué es urgente.
- Que aunque no haya internet, la captura no se pierda.
- Que tenga un mapa con las casillas y filtros útiles.
- Que se puedan exportar reportes.
- Que use solo herramientas gratis y libres (nada de licencias ni "free
  trials" que se acaben).

Eso fue lo que hicimos.

## Los datos son reales

Cargamos las 7,441 casillas reales del IEEPCNL desde su base oficial, con
los 51 municipios verdaderos del estado. No usamos datos inventados ni
"casilla de prueba 1, casilla de prueba 2". Cuando uno entra al sistema y
filtra por Monterrey aparecen las casillas de Monterrey, cuando filtra por
Cadereyta aparecen las de Cadereyta. Eso ayuda a que la demo se sienta
realista.

Como el CSV oficial no traía coordenadas, le pusimos a cada casilla una
ubicación aproximada usando el centroide del municipio con un poco de
dispersión, para que el mapa se vea con casillas repartidas y no todas
encimadas.

## Quiénes usan el sistema

Hay cuatro tipos de usuarios. La idea es que cada uno vea las cosas que le
sirven y nada más.

De **mayor a menor** alcance, los rangos son:

```
ADMIN  >  CENTRAL  >  SEL  >  CAEL
```

A grandes rasgos, esto es lo que hace cada quien:

| Rango | Quién es | Dónde trabaja | Lo que ve y puede hacer |
|---|---|---|---|
| **1. Admin** | Personal técnico del IEEPCNL que mantiene el sistema. | Escritorio. | Lo mismo que la Supervisión Central + da de alta y baja casillas y usuarios, reasigna CAELs, y maneja el "modo demo" para presentaciones (vaciar, cargar datos, reiniciar la jornada de un CAEL). |
| **2. Supervisión Central** | Coordinación a nivel estado, la "torre de control". | Escritorio con pantalla grande. | Mapa de todo Nuevo León, contadores generales (casillas en votación, incidencias abiertas, críticas, etc.), alertas de retrasos o inactividad, feed de incidencias en vivo, cadena de custodia de todos los paquetes, exportación de reportes en CSV. Atiende o escala cualquier incidencia del estado. |
| **3. SEL** | Supervisor Electoral Local, uno por distrito (26 en NL). | Laptop o tableta. | Solo lo de **su distrito**: casillas, incidencias que sus CAELs van reportando, cadena de custodia, y una lista de CAELs disponibles para apoyo cuando hay que reasignar. Atiende incidencias o las escala a Central si es algo grave. |
| **4. CAEL** | Capacitador-Asistente Electoral Local, está físicamente en la casilla. | Celular. | Solo **sus casillas asignadas**. Timeline con los pasos de la jornada (instalación → entrega), botón para reportar incidencias con foto y ubicación, opción para marcarse "disponible para apoyar otra zona", y escáner del QR del paquete electoral al final del día. |

Y la parte humana, contada con calma:

El CAEL (Capacitador-Asistente Electoral Local) es el que está físicamente
en la casilla. Trabaja desde su celular. Ve solo sus casillas asignadas y
los pasos de la jornada que tiene que ir confirmando. Puede reportar
incidencias en cuestión de segundos.

El SEL (Supervisor Electoral Local) supervisa a varios CAELs de una zona.
Trabaja desde una laptop y ve la cola de incidencias que sus CAELs van
reportando, las casillas de su zona y los paquetes electorales que se están
moviendo.

La Supervisión Central es lo más parecido a una "torre de control". Ve
todo el estado en un mapa interactivo, recibe alertas en vivo, tiene KPIs
arriba (casillas en votación, incidencias abiertas, críticas, etc.) y puede
exportar reportes.

El Admin es el que mantiene el catálogo. Puede dar de alta o quitar
casillas, agregar usuarios nuevos, asignar CAELs a casillas y controlar el
estado de la operación cuando se está haciendo una demo. Ve todo lo del
Central más sus opciones de administración.

## Cómo entrar

El sistema corre en `http://localhost:8080` y al abrirlo aparece la pantalla
de inicio de sesión.

Para la demo dejamos cuatro cuentas listas:

- Admin: folio `ADMIN-IEEPCNL`, contraseña `admin2026`.
- Central: folio `CENTRAL-001`, contraseña `central2026`.
- SEL: folio `SEL-D01`, contraseña `sel2026`.
- CAEL: folio `CAEL-D01Z02A031`, contraseña `demo2026`.

Si en la pantalla de login se aprieta Alt + D se autollenan las credenciales
del rol que esté seleccionado, es un atajo que metimos para no andar
escribiendo contraseñas durante la presentación.

Además existen 26 SEL (uno por distrito) y 120 CAELs adicionales con
contraseña `cael2026` y `sel2026` respectivamente, por si se quiere entrar
con cualquier otro perfil.

## Cómo funciona el CAEL (la parte de campo)

Esta es la pantalla más importante porque es donde se captura todo lo que
pasa el día de la elección. Está pensada para celular, con botones grandes
y pasos guiados.

Cuando el capacitador entra ve su sección y tipo de casilla, el área que
tiene asignada y una barra que indica la fase actual de la casilla
(Preparación, Votación, Cierre, etc.) con un avance del tipo "2 de 7".

Lo primero que ve abajo es una **tarjeta granate destacada** que se llama
"Tu siguiente paso". Esa tarjeta cambia según en qué fase está la casilla
y le dice exactamente lo que el sistema espera de él en ese momento. Por
ejemplo, si la casilla está apenas instalada le sale "Iniciar votación,
abre las urnas y registra la hora oficial" con un botón grande para
hacerlo. Si ya está en cierre, le sale "Iniciar escrutinio". Esto evita
que el CAEL se confunda apretando algo que no toca.

Debajo de esa tarjeta hay dos botones de apoyo que están disponibles en
casi todas las fases: "Reportar problema" (para abrir el flujo de
incidencia) y "Llamar al SEL" (línea directa con su supervisor).

Al final aparece el "Registro de la jornada", que es el timeline con los
siete pasos completos (Instalación → Inicio de votación → Cierre →
Escrutinio → Integración → Traslado → Entrega). Los pasos hechos se ven
en verde con su hora real, el actual destacado en naranja y los
pendientes en gris compacto. Funciona como referencia visual sin estorbar.

En todo momento abajo hay un menú con cinco accesos: Inicio, Incidencias,
Jornada, Paquete y Perfil. Ese menú se queda visible aunque cambie de
pantalla.

El flujo de una jornada normal sería más o menos así:

1. Llega temprano y registra la instalación, marca a quién del funcionariado
   ya está, opcionalmente toma una foto y confirma.
2. A las 8:00 toca "Iniciar votación" y confirma la hora.
3. Durante el día, si quiere puede mandar reportes de avance al SEL.
4. Si pasa algo, abre el flujo de reportar incidencia. Son tres pasos:
   primero elige el tipo (violencia, robo, suspensión de la votación, etc.),
   luego el subtipo (por ejemplo en violencia: "dentro de la casilla",
   "fuera", "persona armada"), y finalmente describe lo que pasó y puede
   adjuntar foto. Cuando manda la incidencia el sistema la clasifica solo y
   le dice a quién va a notificar.
5. A las 18:00 registra el cierre.
6. Marca cuándo inicia y cuándo termina el escrutinio (el conteo de votos).
7. Confirma que armó el paquete y subió foto del paquete sellado. Aquí el
   sistema le genera un código QR con un folio único para ese paquete.
8. Elige cómo se va a trasladar el paquete (entrega directa, CRyT fijo,
   CRyT itinerante o DAT) y registra la hora de salida.
9. Cuando llegan al lugar de entrega, escanea el QR de la jefatura o
   teclea el nombre, sube foto del acuse y confirma la entrega.

Al final aparece una pantalla de fin de jornada con todas las horas reales
que él fue registrando y la duración total de su día. Si su jornada empezó
a las 7:48 y terminó a las 22:45, pues le sale eso.

Una cosa que vale la pena mencionar: si el CAEL pierde señal durante la
jornada (porque la casilla está en una zona con mala recepción, por
ejemplo), el sistema sigue funcionando. Las incidencias que mande se quedan
guardadas en su navegador y se mandan solas cuando vuelve la red. No
necesita hacer nada especial, solo seguir trabajando.

La primera vez que se entra a la aplicación, el navegador le pide al CAEL
permiso para acceder a su ubicación. Esto es solo para georreferenciar las
incidencias que reporte: cuando manda un reporte se adjuntan las
coordenadas exactas del teléfono en ese momento, para que en el mapa del
panel Central el pin caiga donde está pasando el hecho y no donde está la
casilla (que puede ser diferente si el problema ocurre afuera, en la fila,
en el estacionamiento, etc.). Si el CAEL rechaza el permiso o no hay
señal de GPS, el sistema usa las coordenadas de la casilla como respaldo.
No hay rastreo en vivo en ningún momento: la ubicación se lee únicamente
cuando el CAEL le da enviar a un reporte, nunca de forma continua, y no se
guarda en ningún historial personal.

## Cómo funciona el SEL (supervisor zonal)

El SEL trabaja desde una laptop. Su pantalla tiene una barra lateral con
cuatro secciones.

Resumen es lo primero que ve cuando entra. Le muestra cuántas casillas hay
en su zona, cuántas están en votación, cuántas incidencias abiertas hay y
cuántas son críticas. Abajo aparecen las últimas incidencias que se han
reportado.

Casillas es una tabla con todas las casillas que están bajo su zona. Tiene
un buscador y un filtro por fase, para encontrar rápido por ejemplo todas
las casillas que todavía están en preparación cuando ya deberían estar
votando.

Incidencias es la cola de problemas. Cada incidencia tiene un botón de
"Atender" que la marca como "en atención" y queda registrado que el SEL ya
la tomó. Esto sirve para que dos SEL no se pongan a atender lo mismo y para
que en el reporte después se vea el flujo completo.

Cadena de custodia es la lista de paquetes electorales de su zona. Cada
fila se puede abrir y muestra el timeline completo del paquete: cuándo se
integró, a qué hora salió, quién lo tenía asignado, si hubo escalas, cuándo
se recibió y cuándo se entregó al final. Esto era muy importante para el
reto porque el paquete es el documento más sensible de toda la jornada.

Cuando un CAEL reporta una incidencia, el SEL la ve aparecer en su pantalla
casi al instante, sin necesidad de refrescar. Esto lo hicimos con
WebSockets.

## Cómo funciona la Supervisión Central

Es el dashboard estatal. Como decíamos, es lo más parecido a una "torre de
control". Tiene varias vistas en una barra lateral.

La vista principal es el Mapa Operativo. Aquí está el mapa de Nuevo León
con las casillas dibujadas. Por defecto se filtra al Área Metropolitana de
Monterrey porque dibujar las 7,441 casillas a la vez se ve saturado, pero
con un dropdown se puede cambiar a cualquier municipio o ver el estado
completo.

La barra de filtros del mapa tiene cuatro controles principales:
filtro por municipio (los 51 del estado o el AMM), filtro por fase
operativa (preparación, votación, cierre, etc.), filtro por categoría de
incidencia (violencia, robo, propaganda, etc.) y un buscador por número
de sección para localizar una casilla específica al instante.

A la derecha de la barra hay un botón "Mapa de calor". Al activarlo el
mapa cambia de mostrar pines de casillas a mostrar un heatmap con las
zonas donde se concentran las incidencias, útil para identificar focos
calientes de problemas a simple vista. El botón se queda en granate
sólido mientras está activo. Abajo de los filtros aparece la leyenda
con el color de cada fase, en formato de chips compactos.

A la derecha del mapa hay un panel con dos cosas: un feed en vivo de
incidencias (que se va actualizando solo conforme entran reportes) y una
gráfica que muestra cómo se distribuyen las incidencias por categoría
(Violencia, Robo, Compra de votos, etc.). El feed se puede pausar con un
botón si la persona quiere quedarse en una incidencia específica sin que se
le mueva la pantalla.

Cuando entra una incidencia crítica, además de aparecer en el feed sale un
toast rojo arriba y el pin en el mapa empieza a pulsar. Esto fue para que
no se pierdan en medio del feed.

Arriba están los KPIs principales: total de casillas, cuántas en votación,
cuántas incidencias abiertas, cuántas críticas, cuántos paquetes recibidos
y un sexto KPI de "Retrasos / inactividad" que es clickeable y abre la
vista completa de alertas operativas. Estos números se actualizan cada 30
segundos.

Hay otras cuatro vistas además del mapa: una para Incidencias (tabla
completa con filtros), una para Cadena de custodia (parecida a la del SEL
pero con todos los paquetes del estado), una para Reportes SEL (los
reportes de lapso que los SEL van mandando durante el día), y una para
Alertas operativas, que muestra las casillas que llevan demasiado tiempo
estancadas en la misma fase sin avanzar ni reportar nada. Esta última
vista permite filtrar por umbral de tiempo (1, 2, 4 u 8 horas) y por
severidad (Crítica si lleva más de 6 horas, Alta más de 3 horas, Media
encima del umbral). Sirve para identificar a tiempo dónde algo no está
fluyendo, antes de que se convierta en una incidencia oficial.

En la barra lateral hay además un toggle de "Alerta sonora": cuando está
activo el sistema reproduce un beep corto al recibir cualquier incidencia
crítica, útil para cuando el operador del Central no está mirando la
pantalla todo el tiempo. La preferencia se guarda en el navegador.

Y en la sección de "Acciones" de la misma barra está el botón para
exportar el reporte CSV. Genera un archivo con todas las incidencias del
día con sus categorías, prioridades, ubicación, etc., listo para abrir en
Excel.

## Cómo funciona el Admin

El Admin ve todo lo que ve el Central pero además tiene una sección de
Administración en la barra lateral con dos opciones.

Casillas es la tabla del catálogo completo. Se puede filtrar por municipio,
por fase, o buscar texto libre (por ejemplo escribir "primaria" y aparecen
todas las casillas que están en escuelas primarias). Cada fila tiene dos
botones: editar (que abre un formulario con los datos de la casilla y
permite cambiar la ubicación, el domicilio, asignar a otro CAEL, etc.) y
eliminar (que pide confirmación porque también borra las incidencias y
paquetes asociados).

Arriba hay un botón de Nueva casilla que abre un formulario para crear una
desde cero. Pide sección, tipo, municipio (de un dropdown con los 51
reales), distrito, ubicación, dirección y opcionalmente a qué CAEL se la
asigna. Si no se aportan coordenadas el sistema las calcula solo a partir
del centroide del municipio.

Usuarios funciona parecido. Es la tabla de los 149 usuarios del sistema, se
puede filtrar por rol y por si están activos o no, y cada fila se puede
editar o desactivar. Para crear un usuario nuevo se abre un formulario que
pide folio, nombre, rol (CAEL, SEL, Central o Admin), zona, teléfono y
contraseña inicial. Al editar se puede cambiar la contraseña si se quiere
(si se deja en blanco se queda con la que tenía).

El admin no se puede eliminar a sí mismo, eso lo bloqueamos para evitar que
alguien se quede sin acceso por accidente.

## Cosas que tiene el sistema que vale la pena mencionar

La clasificación automática de incidencias. Cuando el CAEL escribe el texto
de un reporte, el sistema lo lee y le pone solo la categoría, la prioridad
y hasta una sugerencia de qué hacer. Por ejemplo si escribe "persona armada
en la entrada" lo clasifica como Violencia con prioridad Crítica y sugiere
"Reportar a fuerza pública y Coordinación IEEPCNL". Si escribe "están
entregando despensas" lo marca como Compra de votos con prioridad Alta.
Esto lo hicimos con una mezcla de reglas explícitas y un modelo de Naive
Bayes (scikit-learn). No usa OpenAI ni nada de paga, todo corre en el
servidor.

El folio del QR del paquete electoral es único y trazable. No es un código
genérico, sino que incluye el distrito, la sección, el tipo de casilla y
la fecha-hora exacta de cuando se integró. Eso permite que en cualquier
punto de la cadena se pueda escanear y saber exactamente de qué casilla
viene y cuándo se selló.

El modo offline del CAEL. Esto era pedido en el reto y lo cumplimos en
serio. Si el CAEL pierde señal puede seguir capturando incidencias y se
guardan en una base de datos local del navegador (IndexedDB). Cuando vuelve
la conexión se mandan solas. Probamos en DevTools poniendo "Offline" y
funcionó.

Las alertas en tiempo real. Usamos WebSockets nativos para que las nuevas
incidencias aparezcan al instante en Central y SEL, sin tener que refrescar
la página. La latencia que medimos fue de menos de un segundo desde que el
CAEL le da enviar hasta que aparece el toast en Central.

La ayuda contextual. En los cuatro paneles (CAEL, SEL, Central y
"Reporte de lapso") hay un botón pequeño con un signo de interrogación
en la parte superior derecha. Al tocarlo abre una guía rápida que
explica qué hace cada sección del panel, cómo funciona y cuándo usarla.
Cada panel tiene su propia ayuda escrita en lenguaje claro, sin
tecnicismos. Está pensado para que un usuario nuevo (un CAEL que apenas
recibe el sistema el día anterior, un supervisor que nunca lo había
usado) pueda entender la herramienta sin necesidad de capacitación
formal previa.

Lo que cubre cada ayuda:

- **CAEL**: HUB principal, "Tu siguiente paso", cómo reportar un
  problema, el registro de la jornada con sus 7 etapas, el paquete
  electoral y su QR, llamar al SEL, modo sin conexión, por qué se pide
  el permiso de ubicación y la barra inferior de navegación.
- **SEL**: resumen de zona, casillas asignadas, incidencias (con el
  botón "Atender"), cadena de custodia, apoyos disponibles y reporte de
  lapso.
- **Central**: mapa operativo, los cuatro filtros del mapa (municipio,
  fase, categoría y búsqueda por sección), botón de mapa de calor,
  tabla de incidencias, cadena de custodia, reportes SEL, feed en vivo,
  exportar CSV, alertas operativas, toggle de alerta sonora, y para el
  rol Admin: gestión de casillas, gestión de usuarios y funciones demo.
- **Reporte de lapso (form-sel)**: cuándo usarlo, campos obligatorios,
  qué pasa si hubo percances y qué sucede después de enviar.

Si el usuario abre la ayuda desde una subpantalla (por ejemplo dentro
del flujo de reportar incidencia), también ve el mismo modal: la guía
está pensada como referencia rápida en cualquier momento, no solo al
empezar.

## Qué tecnologías usamos

Todo lo que se usó es software libre. Esto fue un requisito del reto y lo
cumplimos al 100%, no hay nada con licencia de paga ni con período de
prueba que se pueda acabar.

El backend está en Python con FastAPI, la base de datos es PostgreSQL 16 y
todo corre en contenedores con Docker Compose para que sea fácil de
levantar en cualquier máquina. El frontend es HTML, CSS y JavaScript a pelo
sin frameworks (nada de React ni Vue ni Tailwind), porque queríamos que se
viera limpio y propio, no como una plantilla genérica. El mapa lo hicimos
con Leaflet usando los tiles de OpenStreetMap, las gráficas con Chart.js,
la clasificación de incidencias con scikit-learn y el almacenamiento
offline con IndexedDB y Service Workers.

El costo de operar esto es prácticamente cero. Corre en una laptop común y
en producción podría correr en un servidor pequeño sin problemas.

## El modo demo

Esta es una función que metimos pensando específicamente en cómo enseñar el
sistema. Solo el Admin la ve. Sale en la barra lateral del Central con tres
botones.

Vaciar operación borra las incidencias, los paquetes y los eventos de
cadena pero no toca las casillas ni los usuarios. Sirve para mostrar el
sistema "en cero" antes de la jornada.

Cargar datos demo es lo opuesto: rellena el sistema con 70 incidencias y 30
paquetes (con sus 120 eventos de cadena) repartidos por los municipios
reales. En menos de un segundo el dashboard se ve poblado y "vivo".

Reiniciar jornada del CAEL pone todas las casillas del CAEL demo en fase
de Preparación y borra sus incidencias. Esto sirve para mostrar el flujo
del CAEL desde el primer paso sin tener que crear datos a mano.

La idea durante el pitch es: empezar con todo en cero, hacer una captura
en vivo desde el celular del CAEL (que aparezca en tiempo real en
Central), y cuando se quiera mostrar el dashboard "denso" cargar la demo
con un click.

## Recorrido sugerido para presentar al jurado

Pensado para un pitch de unos 12-15 minutos.

Primero contexto rápido (un par de minutos). Explicar el problema: en una
jornada electoral hay miles de personas en campo y la coordinación se hace
con radio y WhatsApp. El IEEPCNL pidió una plataforma única para verlo
todo en tiempo real.

Después entrar como Central y mostrar el dashboard ya vivo. Pasear por el
mapa, abrir un pin para que vean el detalle, mostrar el feed a la derecha,
los KPIs arriba.

Luego abrir otra pestaña como CAEL demo. Mostrar el HUB con sus casillas
reales, pasar al flujo de reportar una incidencia (los tres pasos:
violencia, dentro de la casilla, descripción) y al darle enviar volver
rápido a la pestaña de Central para que vean cómo aparece al instante con
el toast rojo y el pin pulsando.

Luego mostrar el modo offline. Abrir DevTools, poner la red en Offline,
mandar otra incidencia y mostrar que se guardó local. Reconectar y se
sincroniza sola.

Después entrar como SEL. Mostrar la cola de incidencias y atender una.
Pasar a Cadena de custodia y abrir un paquete para que vean el timeline
completo.

Después entrar como Admin. Mostrar las dos vistas nuevas: dar de alta una
casilla en vivo y darla a un CAEL existente. Crear un usuario nuevo. Editar
una casilla.

Finalmente cerrar con la exportación del CSV (descarga al instante) y
mencionando lo importante: 7,441 casillas reales del IEEPCNL, 51 municipios,
sin costos de operación, funciona sin red, código abierto.

## Estado actual

Lo que ya está terminado y se puede mostrar:

Inicio de sesión con los 4 roles. CAEL con sus 8 fases completas, generación
de QR único, captura offline, vista de perfil con datos reales y cierre de
sesión. SEL con sus cuatro vistas incluyendo cadena de custodia funcional
con timeline. Central con mapa de las 7,441 casillas, feed en vivo,
gráficas, KPIs y exportación CSV. Admin con CRUD completo de casillas y
usuarios, búsqueda, filtros, modo demo. Clasificación automática de
incidencias. Cadena de custodia auditable. Tolerancia a conectividad
limitada. Todo con software libre.

Lo que dejamos abierto a propósito:

El WebSocket de alertas no requiere autenticación. Para una demo está bien
pero en producción habría que validar el token al conectar.

La eliminación de usuarios es lógica (los marca como inactivos pero no los
borra de la base) para conservar el histórico de quién reportó qué
incidencia. La eliminación de casillas sí es física y borra en cascada las
incidencias y paquetes asociados, pero pide confirmación antes.

## Glosario

Por si en la presentación se mencionan acrónimos que no se entienden:

- IEEPCNL: Instituto Estatal Electoral y de Participación Ciudadana de
  Nuevo León (el cliente).
- CAEL: Capacitador-Asistente Electoral Local. El que está en campo.
- SEL: Supervisor Electoral Local. Supervisa varios CAELs.
- ARE: Área de Responsabilidad Electoral. La zona que tiene asignada un
  CAEL.
- ZORE: Zona de Responsabilidad. Agrupa varias ARE bajo un SEL.
- CME: Comisión Municipal Electoral.
- CRyT: Centro de Recepción y Traslado de paquetes electorales.
- DAT: Vehículo de apoyo de funcionarios.
- MDC: Mesa Directiva de Casilla.
- Casilla B: Básica.
- Casilla C1, C2, etc.: Contigua.
- Casilla E1, E2, etc.: Extraordinaria.
- Casilla S1, S2, etc.: Especial.
- Las fases de una casilla son, en orden: Preparación, Instalada, Votación,
  Cierre, Escrutinio, Integración, Traslado y Recibida.
