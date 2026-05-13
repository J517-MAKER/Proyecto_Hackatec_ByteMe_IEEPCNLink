# IEEPCNLink — Documentación técnica

Este archivo es para alguien que va a bajar el proyecto a una computadora
nueva y quiere arrancarlo desde cero. Lo escribimos pensando en que la
persona puede no haber tocado el código antes.

Equipo ByteMe, Hackathon HackaTec, reto del IEEPCNL.

## Qué necesitas tener instalado antes

Para correr este proyecto solo se necesita una cosa instalada:

Docker Desktop. Es un programa gratis que se descarga desde
docker.com/products/docker-desktop. Funciona en Windows, Mac y Linux.
Cuando lo abres por primera vez te pide que actives la "WSL 2" en Windows
(si no la tienes, el mismo Docker te dice cómo prenderla, son dos clicks).

Adicionalmente, si vas a clonar el proyecto desde un repositorio en lugar
de copiarlo a mano, vas a necesitar Git instalado. Lo bajas desde
git-scm.com.

Eso es todo. No necesitas tener instalado Python, ni PostgreSQL, ni Node,
ni nada. Todo eso viene empaquetado adentro de los contenedores de Docker
y se descarga solo cuando levantas el proyecto.

Requisitos de la máquina: cualquier laptop normal sirve. El sistema usa
alrededor de 1 GB de RAM cuando está corriendo. La primera vez que
construye los contenedores ocupa unos 800 MB en disco.

## Cómo bajar el proyecto

Si lo tienes en un USB o en un ZIP, simplemente cópialo a una carpeta de
tu computadora. Por ejemplo a `C:\Proyectos\IEEPCNLink` en Windows o a
`~/Proyectos/IEEPCNLink` en Mac/Linux. La ruta no importa, pero evitar
ponerle espacios o caracteres raros para no romper el directorio

Si lo vas a clonar desde un repositorio Git, abre una terminal y corre
`git clone <url-del-repo>`. Te creará la carpeta del proyecto.

## Cómo arrancarlo paso a paso

Una vez que tienes Docker Desktop corriendo (busca el ícono de la ballena
en la barra de tareas, debe estar en verde) y la carpeta del proyecto en
tu computadora, abre una terminal.

En Windows, lo más fácil es abrir la carpeta del proyecto en el explorador
de archivos, hacer click derecho en un espacio en blanco y elegir "Abrir
en Terminal" o "Abrir PowerShell aquí". En Mac/Linux es lo mismo pero con
la terminal del sistema.

Lo primero es construir los contenedores. Esto se hace solo una vez (la
primera vez que levantas el proyecto). Corre este comando:

```
docker compose up --build
```

La primera vez tarda unos 5-10 minutos porque Docker tiene que descargar
las imágenes base de PostgreSQL, Python y nginx. Vas a ver mucho texto
pasando, eso es normal. Cuando ya está listo verás algo así en la terminal:

```
ieepcn_db       | database system is ready to accept connections
ieepcn_backend  | INFO:     Uvicorn running on http://0.0.0.0:8000
ieepcn_web      | nginx ready to handle connections
```

Eso significa que los tres contenedores ya están funcionando: la base de
datos, el backend y el servidor web. Deja esa terminal abierta, no la
cierres porque ahí están corriendo los servicios.

Lo siguiente es sembrar la base de datos. Esto carga las 7,441 casillas
reales del IEEPCNL desde el archivo CSV oficial y crea los usuarios demo.
Esto también se hace solo una vez.

Abre una segunda terminal (sin cerrar la primera) en la misma carpeta del
proyecto y corre:

```
docker compose exec backend python -m app.seed
```

Esto tarda como 30 segundos. Cuando termine vas a ver un resumen de cuántas
casillas, usuarios e incidencias se crearon.

Ya está. El sistema está corriendo.

## Cómo verificar que todo funciona

Abre tu navegador (Chrome, Edge, Firefox, lo que sea) y entra a:

```
http://localhost:8080
```

Debería aparecer la pantalla de inicio de sesión con el logo morado.

Si quieres comprobar más a fondo que el backend está respondiendo, entra a
`http://localhost:8080/docs`. Esa es la documentación interactiva del API
(Swagger). Si carga bien, todo está en orden.

Una forma rápida de verificar en terminal que los tres servicios están
vivos es esta:

```
curl http://localhost:8080/api/health
```

Si responde con `{"status":"ok"}` el backend está conectado a la base de
datos correctamente. Si responde un error o no responde, revisa la sección
de errores comunes más abajo.

Las cuentas principales para la demo son estas:

- Admin: folio ADMIN-IEEPCNL, contraseña admin2026
- Central: folio CENTRAL-001, contraseña central2026
- SEL: folio SEL-D01, contraseña sel2026
- CAEL: folio CAEL-D01Z02A031, contraseña demo2026

Si quieres entrar con otro usuario, en el sistema hay 25 SEL adicionales
(folios SEL-D02 a SEL-D26) con contraseña `sel2026`, y 120 CAEL adicionales
con folios del tipo `CAEL-DxxZ0yAzzz` y contraseña `cael2026`. La lista
completa la puedes consultar entrando como Admin en la sección Usuarios.

En la pantalla de login presiona Alt + D para que te autollene las
credenciales del rol seleccionado. Es un atajo útil cuando estás
demostrando.

## Cómo apagar el sistema

Si dejaste la terminal abierta donde corriste `docker compose up`, solo
presiona Ctrl + C ahí. Los contenedores se detienen pero la información
de la base de datos se queda guardada.

Si cerraste la terminal por error y quieres parar los contenedores, abre
una nueva en la carpeta del proyecto y corre:

```
docker compose down
```

Esto los apaga sin borrar los datos.

Si quieres apagarlos y borrar TODO (incluyendo la base de datos, los
usuarios, las casillas cargadas, etc.) corre:

```
docker compose down -v
```

Cuidado con la `-v` porque ahí ya no hay vuelta atrás. Si haces eso,
después tendrás que volver a sembrar con `docker compose exec backend
python -m app.seed`.

## Cómo levantarlo de nuevo después de la primera vez

Cuando ya hiciste el primer arranque y solo quieres encender el sistema
otra vez (por ejemplo al día siguiente), ya no necesitas hacer
`--build` ni sembrar otra vez. Solo corre:

```
docker compose up
```

Y se levanta en unos 10 segundos. La base de datos conserva todo lo que
había.

## Errores comunes y cómo arreglarlos

Si te marca "port is already allocated" o algo de que el puerto está
ocupado, significa que ya tienes algo corriendo en el puerto 8080 o el
5432. Puede ser otro Docker, o un servidor que se quedó prendido. La
solución más fácil es apagar lo otro o reiniciar la computadora.

Si te dice "Cannot connect to the Docker daemon", es porque Docker
Desktop no está abierto. Búscalo en el menú inicio y ábrelo, espera a que
el ícono se ponga verde y vuelve a intentar.

Si las páginas cargan pero los datos no aparecen (KPIs en cero, mapa
vacío, etc.), probablemente no corriste el seed. Hazlo con
`docker compose exec backend python -m app.seed`.

Si te aparece un error como "EOF" o "container exited" cuando levantas
los contenedores, normalmente es porque Docker se está quedando sin
memoria. Cierra otros programas pesados, o si tienes otros stacks de
Docker corriendo en paralelo, apágalos. Una vez que pase eso, vuelve a
intentar con `docker compose up` y debería funcionar.

Si entras al frontend y se ve la página vieja (sin los cambios recientes),
es porque tu navegador cacheó los archivos. Aprieta Ctrl + Shift + R (o
Cmd + Shift + R en Mac) para forzar una recarga sin caché. Si aun así
sigue viéndose viejo, es probable que el Service Worker (que es lo que
permite el modo offline) tenga una versión cacheada. Para limpiarlo abre
las DevTools del navegador (F12), ve a la pestaña Application, busca
Service Workers en la barra izquierda y dale "Unregister". Después
recarga la página y se registrará de nuevo con los archivos más recientes.

Si al iniciar sesión te marca un error raro relacionado con "bcrypt" o
"password cannot be longer than 72 bytes", es un problema de versiones de
librerías Python. Se resuelve corriendo dentro del contenedor:

```
docker compose exec backend pip install bcrypt==4.0.1
docker compose restart backend
```

Esto ya está pineado en requirements.txt, así que solo aparece si alguien
hizo una reconstrucción rara del contenedor. No debería pasar en un
arranque normal.

## Cómo cambiar cosas en el código

El frontend (todos los archivos en la carpeta Frontend) se actualiza al
instante. Si modificas un HTML, CSS o JS, solo refresca el navegador con
Ctrl + Shift + R y verás los cambios.

El backend (la carpeta Backend/app) requiere un paso extra porque está
adentro del contenedor. Si modificas un archivo Python tienes que copiarlo
al contenedor y reiniciar el backend:

```
docker cp Backend/app/main.py ieepcn_backend:/code/app/main.py
docker compose restart backend
```

(Cambia main.py por el archivo que hayas modificado.)

Después de eso el cambio ya está activo.

## Cómo ver qué está pasando si algo falla

Para ver los logs (los mensajes que está imprimiendo el backend o
cualquier otro contenedor), corre:

```
docker compose logs backend
```

Eso te muestra el historial. Si quieres ver los logs en tiempo real
(stream que se va actualizando), agrégale `-f`:

```
docker compose logs -f backend
```

También puedes ver los del backend, base de datos o nginx individualmente:

```
docker compose logs db
docker compose logs web
```

Para salirte del modo stream presiona Ctrl + C.

## Cómo está organizado el proyecto

Esta es la estructura general por si quieres meterle mano:

La carpeta Backend tiene todo lo del servidor en Python. Adentro está
Backend/app que tiene los archivos importantes: main.py es donde están
todos los endpoints del API, models.py define las tablas de la base de
datos, schemas.py los formatos de entrada/salida, auth.py la lógica de
inicio de sesión, clasificador.py el modelo que clasifica las
incidencias, seed.py el script que carga las casillas reales y los datos
demo, y demo_ops.py las funciones de vaciar/cargar/reiniciar para el modo
demo.

La carpeta Database tiene un solo archivo init.sql que crea las tablas
cuando arranca PostgreSQL por primera vez.

La carpeta Frontend tiene todos los HTML, CSS y JavaScript que ve el
usuario. Los archivos importantes son: index.html (login), cael.html (la
vista del capacitador en campo), SEL.html (panel zonal), central.html
(dashboard estatal), form-sel.html (reporte de lapso). En Frontend/css
están los estilos: style.css (compartido por SEL, Central y form-sel) y
cael.css (específico para la vista móvil del CAEL). En Frontend/js está
la lógica: api.js (cliente HTTP), auth.js (inicio de sesión), app.js
(helpers compartidos), offline.js (sincronización sin red), cael.js,
sel.js, central.js (uno por cada panel).

Adicionalmente en Frontend están los archivos para que el sistema
funcione como Progressive Web App: manifest.json (define el nombre,
ícono y colores de la app cuando se instala en el celular), sw.js
(Service Worker que cachea la app shell y maneja la sincronización
offline) y favicon.svg (logo institucional en formato vectorial).

En la raíz del proyecto están los archivos de configuración:
docker-compose.yml define los tres contenedores (base de datos, backend y
nginx) y cómo se conectan, nginx.conf es la configuración del servidor
web, e icpbasededatos.csv es el archivo oficial del IEEPCNL con las 7,441
casillas reales del estado.

## Stack que usamos

Solo software libre y gratuito, fue requisito del reto y lo cumplimos al
100%. Nada de licencias ni "free trials" que se acaben.

Backend: Python 3.12 con FastAPI (un framework moderno para APIs),
SQLAlchemy 2 como ORM y Pydantic v2 para validación. La autenticación es
con JWT y bcrypt. La clasificación de incidencias usa scikit-learn (Naive
Bayes) más reglas explícitas.

Base de datos: PostgreSQL 16, que también es libre.

Frontend: HTML, CSS y JavaScript a pelo, sin frameworks. Decidimos no
usar React ni Vue ni Tailwind porque queríamos que se viera limpio y
propio, no como una plantilla genérica de internet. Para el mapa usamos
Leaflet con tiles de OpenStreetMap. Para gráficas Chart.js. El modo
offline usa Service Workers más IndexedDB del navegador.

Servidor web: nginx, también libre.

Todo orquestado con Docker Compose para que sea fácil de levantar.

## Endpoints principales del API

Para alguien que quiera explorar el API directamente, los endpoints más
importantes son estos. La documentación completa está en
http://localhost:8080/docs cuando el sistema está corriendo (es Swagger
interactivo).

Autenticación: POST /api/auth/login devuelve el token y el usuario.

Casillas: GET /api/casillas lista con filtros, GET /api/casillas/mapa
devuelve un payload ligero para el mapa, PATCH /api/casillas/{id}/fase
cambia de fase con bitácora.

Incidencias: POST /api/incidencias crea una y la clasifica en automático,
PATCH /api/incidencias/{id} cambia estado o asigna un SEL.

Paquetes: POST /api/paquetes crea uno con folio único, POST
/api/paquetes/{id}/eventos agrega un evento a la cadena de custodia, GET
/api/paquetes lista todos.

Dashboard: GET /api/dashboard/stats devuelve los KPIs, GET
/api/dashboard/export.csv exporta el reporte completo.

Administración (solo para rol ADMIN): GET, POST, PATCH, DELETE
/api/admin/casillas y /api/admin/usuarios para gestionar el catálogo. POST
/api/admin/cargar-demo y /api/admin/reset-operacion para el modo demo.

WebSocket: /api/ws/alertas es el stream de incidencias entrantes que usan
Central y SEL para actualizar la pantalla en tiempo real.

## Modelo de datos

Las tablas principales son:

usuario guarda los CAEL, SEL, Central y Admin con su folio, rol, zona y
contraseña hasheada.

casilla guarda las 7,441 casillas reales con sección, tipo, municipio,
distrito, ubicación, coordenadas y la fase actual.

incidencia es cada reporte hecho por un CAEL, con su categoría, prioridad
(asignadas por el clasificador), texto, ubicación y estado.

evidencia son los adjuntos (foto, audio, doc) ligados a una incidencia.

paquete es cada paquete electoral con su folio único.

evento_cadena es la bitácora del paquete: integración, salida, en ruta,
recepción y entrega final.

log_fase guarda el historial de cambios de fase de cada casilla.

## En resumen

Para alguien que se sienta a arrancar el proyecto desde cero en una
computadora limpia, el flujo completo es: instalar Docker Desktop, copiar
o clonar el proyecto, abrir terminal en la carpeta, correr
`docker compose up --build`, en otra terminal correr
`docker compose exec backend python -m app.seed`, abrir
http://localhost:8080 en el navegador y entrar con cualquiera de las
cuentas demo. Eso es todo.
