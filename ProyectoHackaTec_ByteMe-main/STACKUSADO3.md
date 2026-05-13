# IEEPCNLink

Plataforma de seguimiento operativo en tiempo real de la Jornada Electoral
del estado de Nuevo León.

**Hackathon ByteMe — reto del IEEPCNL** (Instituto Estatal Electoral y de
Participación Ciudadana de Nuevo León).

---

## Qué hay aquí

- **Backend**: API REST + WebSocket en FastAPI (Python).
- **Frontend**: PWA con HTML/CSS/JS vanilla. Tres paneles diferenciados:
  - **CAEL** (captura móvil en campo) — `Frontend/cael.html`
  - **SEL** (supervisión zonal en laptop) — `Frontend/SEL.html`
  - **Supervisión Central** (dashboard + mapa) — `Frontend/central.html`
- **BD**: PostgreSQL 16 con las 7,441 casillas reales del IEEPCNL ya
  sembradas desde `icpbasededatos.csv`.

## Arrancar el proyecto

Solo necesitas Docker Desktop:

```bash
docker compose up -d
```

Espera ~30 segundos a que la base se siembre. Luego:

- Frontend completo: <http://localhost:8080>
- Swagger API: <http://localhost:8080/docs>

## Credenciales demo

| Rol | Folio | Contraseña |
|---|---|---|
| ADMIN | `ADMIN-IEEPCNL` | `admin2026` |
| CENTRAL | `CENTRAL-001` | `central2026` |
| SEL | `SEL-D01` | `sel2026` |
| CAEL | `CAEL-D01Z02A031` | `demo2026` |

En la pantalla de login, **Alt + D** autollena las credenciales del rol activo.

## Documentación adicional

- [`DOCUMENTACION.md`](DOCUMENTACION.md) — qué hace el proyecto, decisiones
  de diseño y cómo cumple el reto.
- [`DOCUMENTACION_TECNICA.md`](DOCUMENTACION_TECNICA.md) — instalación paso a
  paso, estructura de archivos, esquema de BD, endpoints REST.
- [`CLAUDE.md`](CLAUDE.md) — bitácora de implementación e historia del
  desarrollo (sirve como decision log).

## Stack

FastAPI · SQLAlchemy · Pydantic v2 · PostgreSQL 16 · scikit-learn (clasificador)
· JWT + bcrypt · Leaflet + OpenStreetMap · Chart.js · Service Worker + IndexedDB
· Docker Compose · Nginx.

Todo open source, sin licencias de pago, sin "free trials".

## Licencia

Proyecto desarrollado para el Hackathon HackaTec ByteMe en respuesta al reto
del IEEPCNL.
