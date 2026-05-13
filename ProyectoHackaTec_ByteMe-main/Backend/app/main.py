"""IEEPCNLink — API FastAPI principal."""
from __future__ import annotations

import csv
import io
import os
import re
from datetime import datetime, timezone
from typing import Optional

from fastapi import (
    Depends, FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sqlalchemy import and_, func, or_, text
from sqlalchemy.orm import Session, aliased, selectinload

from . import schemas
from .auth import (
    authenticate, create_token, current_user, hash_password, require_roles,
)
from .clasificador import clasificar
from .database import get_db
from .demo_ops import (
    cargar_demo, contar_operacion, reiniciar_jornada_cael, reset_operacion,
)
from .models import (
    Casilla, EventoCadena, Evidencia, Incidencia, LogFase, Paquete, Usuario,
)


app = FastAPI(
    title="IEEPCNLink API",
    description=(
        "Seguimiento operativo de la Jornada Electoral del IEEPCNL. "
        "Captura desde campo (CAEL), supervisión zonal (SEL) y dashboard "
        "central con clasificación automática de incidencias."
    ),
    version="1.0.0",
    docs_url="/docs",
    redoc_url=None,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)



# WebSocket manager — alertas en tiempo real para el dashboard central

class _WSManager:
    def __init__(self) -> None:
        self.activos: list[WebSocket] = []

    async def conectar(self, ws: WebSocket) -> None:
        await ws.accept()
        self.activos.append(ws)

    def desconectar(self, ws: WebSocket) -> None:
        if ws in self.activos:
            self.activos.remove(ws)

    async def broadcast(self, payload: dict) -> None:
        muertos: list[WebSocket] = []
        for ws in self.activos:
            try:
                await ws.send_json(payload)
            except Exception:
                muertos.append(ws)
        for ws in muertos:
            self.desconectar(ws)


ws_manager = _WSManager()


# Health

@app.get("/api/health", tags=["sys"])
def health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ok", "db": "up", "ts": datetime.now(timezone.utc)}
    except Exception as e:
        raise HTTPException(503, f"db down: {e}")


# Auth

@app.post("/api/auth/login", response_model=schemas.TokenResponse, tags=["auth"])
def login(body: schemas.LoginRequest, db: Session = Depends(get_db)):
    user = authenticate(db, body.folio, body.password)
    if not user:
        raise HTTPException(401, "Folio o contraseña incorrectos")
    return schemas.TokenResponse(
        access_token=create_token(user),
        user=schemas.UsuarioOut.model_validate(user),
    )


@app.get("/api/auth/me", response_model=schemas.UsuarioOut, tags=["auth"])
def me(user: Usuario = Depends(current_user)):
    return user


@app.get("/api/auth/mi-sel", tags=["auth"])
def mi_sel(user: Usuario = Depends(current_user), db: Session = Depends(get_db)):
    """Devuelve el SEL del distrito del CAEL autenticado para que el botón
    'Llamar al SEL' pueda mostrar nombre y teléfono reales."""
    if user.rol != "CAEL":
        raise HTTPException(400, "Solo los CAEL tienen SEL asignado por distrito.")
    if not user.zona:
        raise HTTPException(404, "Tu cuenta no tiene zona asignada.")
    m = re.match(r"(D\d+)", user.zona)
    if not m:
        raise HTTPException(404, "No se pudo determinar tu distrito a partir de la zona.")
    distrito = m.group(1)
    sel = db.query(Usuario).filter(
        Usuario.rol == "SEL",
        Usuario.zona == distrito,
        Usuario.activo.is_(True),
    ).first()
    if not sel:
        raise HTTPException(404, f"No hay SEL activo asignado al distrito {distrito}.")
    return {
        "id": sel.id,
        "folio": sel.folio,
        "nombre": sel.nombre,
        "telefono": sel.telefono,
        "zona": sel.zona,
        "distrito": distrito,
    }


# Apoyos: disponibilidad de CAEL para reasignaciones operativas

@app.patch("/api/auth/me/disponibilidad", tags=["auth"])
def cambiar_mi_disponibilidad(
    body: schemas.DisponibilidadIn,
    db: Session = Depends(get_db),
    user: Usuario = Depends(current_user),
):
    """El CAEL alterna su bandera 'disponible para apoyar otra ARE/ZORE'.

    SEL/Central pueden ver la lista de CAEL disponibles para reasignar
    apoyos cuando una casilla cercana lo requiera. Solo el propio usuario
    puede modificar su disponibilidad.
    """
    if user.rol != "CAEL":
        raise HTTPException(400, "Solo los CAEL marcan disponibilidad para apoyo.")
    user.disponible_para_apoyo = bool(body.disponible)
    user.disponibilidad_ts = datetime.now(timezone.utc)
    db.commit()
    return {
        "ok": True,
        "disponible_para_apoyo": user.disponible_para_apoyo,
        "disponibilidad_ts": user.disponibilidad_ts.isoformat(),
    }


@app.get("/api/apoyos/caeles-disponibles", tags=["apoyos"])
def caeles_disponibles(
    distrito: Optional[str] = Query(None, description="Filtra por código de distrito (ej. D01)"),
    municipio: Optional[str] = Query(None, description="Casillas del CAEL en este municipio"),
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("SEL", "CENTRAL", "ADMIN")),
):
    """Lista CAEL con bandera 'disponible_para_apoyo = TRUE'.

    Para cada uno reporta su zona ARE, distrito derivado, teléfono y los
    municipios donde tiene casillas asignadas — útil para que el SEL pida
    apoyo a CAEL cercanos. Si el solicitante es SEL, el filtro de distrito
    arranca pre-llenado con su propia zona para focalizar la búsqueda.
    """
    # Si el SEL no pasa distrito, default a su propia zona
    if user.rol == "SEL" and not distrito and user.zona:
        distrito = user.zona

    qy = db.query(Usuario).filter(
        Usuario.rol == "CAEL",
        Usuario.activo.is_(True),
        Usuario.disponible_para_apoyo.is_(True),
    )
    if distrito:
        # zona del CAEL es del tipo "D01Z02A031"; matcheamos prefix
        qy = qy.filter(Usuario.zona.like(f"{distrito}%"))
    caels = qy.order_by(Usuario.zona, Usuario.nombre).all()
    if not caels:
        return {"total": 0, "items": []}

    # Pre-cargamos los municipios de TODOS los CAEL filtrados en una sola
    # query agregada para evitar N+1 (antes: una query por cada CAEL).
    ids = [u.id for u in caels]
    rows = db.execute(text("""
        SELECT c.are_id, c.municipio
        FROM casilla c
        WHERE c.are_id = ANY(:ids)
        GROUP BY c.are_id, c.municipio
        ORDER BY c.are_id, c.municipio
    """), {"ids": ids}).all()
    munis_por_cael: dict[int, list[str]] = {}
    for are_id, muni in rows:
        munis_por_cael.setdefault(are_id, []).append(muni)

    items = []
    for u in caels:
        municipios = munis_por_cael.get(u.id, [])
        if municipio and municipio not in municipios:
            continue
        # Distrito derivado de zona (ej. "D01Z02A031" → "D01")
        distrito_uid = None
        if u.zona:
            m = re.match(r"(D\d+)", u.zona)
            distrito_uid = m.group(1) if m else None
        items.append({
            "id": u.id, "folio": u.folio, "nombre": u.nombre,
            "telefono": u.telefono, "zona": u.zona,
            "distrito": distrito_uid,
            "municipios": municipios,
            "disponibilidad_ts": u.disponibilidad_ts.isoformat() if u.disponibilidad_ts else None,
        })
    return {"total": len(items), "items": items}


# Casillas

@app.get("/api/casillas", response_model=list[schemas.CasillaOut], tags=["casillas"])
def listar_casillas(
    municipio: Optional[str] = None,
    distrito: Optional[str] = None,
    fase: Optional[str] = None,
    are_id: Optional[int] = None,
    q: Optional[str] = None,
    page: int = Query(1, ge=1),
    size: int = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
    user: Usuario = Depends(current_user),
):
    qy = db.query(Casilla)
    if municipio:
        qy = qy.filter(Casilla.municipio == municipio)
    if distrito:
        qy = qy.filter(Casilla.distrito == distrito)
    if fase:
        qy = qy.filter(Casilla.fase == fase)
    if are_id:
        qy = qy.filter(Casilla.are_id == are_id)
    if q:
        like = f"%{q}%"
        qy = qy.filter(or_(
            Casilla.domicilio.ilike(like),
            Casilla.ubicacion.ilike(like),
            Casilla.municipio.ilike(like),
        ))
    if user.rol == "CAEL":
        qy = qy.filter(Casilla.are_id == user.id)

    return qy.order_by(Casilla.seccion, Casilla.tipo)\
             .offset((page - 1) * size).limit(size).all()


@app.get("/api/casillas/mapa", response_model=list[schemas.CasillaMapaOut], tags=["casillas"])
def casillas_mapa(
    municipios: Optional[str] = Query(None, description="Lista separada por coma"),
    fase: Optional[str] = None,
    seccion: Optional[int] = Query(None, description="Filtra por número de sección exacto"),
    limit: int = Query(8000, ge=1, le=10000),
    db: Session = Depends(get_db),
):
    """Payload ligero optimizado para Leaflet (sin domicilio/ubicación completa)."""
    qy = db.query(
        Casilla.id, Casilla.seccion, Casilla.tipo, Casilla.municipio,
        Casilla.ubicacion, Casilla.lat, Casilla.lng, Casilla.fase,
    ).filter(Casilla.lat.isnot(None), Casilla.lng.isnot(None))
    if municipios:
        lista = [m.strip() for m in municipios.split(",") if m.strip()]
        qy = qy.filter(Casilla.municipio.in_(lista))
    if fase:
        qy = qy.filter(Casilla.fase == fase)
    if seccion:
        qy = qy.filter(Casilla.seccion == seccion)
    return [dict(zip(
        ["id", "seccion", "tipo", "municipio", "ubicacion", "lat", "lng", "fase"],
        row,
    )) for row in qy.limit(limit).all()]


@app.get("/api/casillas/{cid}", response_model=schemas.CasillaOut, tags=["casillas"])
def detalle_casilla(cid: int, db: Session = Depends(get_db),
                    user: Usuario = Depends(current_user)):
    c = db.get(Casilla, cid)
    if not c:
        raise HTTPException(404, "Casilla no encontrada")
    return c


@app.get("/api/casillas/{cid}/popup", tags=["casillas"])
def casilla_popup(cid: int, db: Session = Depends(get_db),
                  user: Usuario = Depends(current_user)):
    """Detalle enriquecido para el popup del mapa Central:
    casilla + CAEL asignado + conteos de incidencias + última actualización."""
    row = db.execute(text("""
        SELECT
          c.id, c.seccion, c.tipo, c.municipio, c.distrito,
          c.tipo_seccion, c.urna_electronica, c.ubicacion, c.domicilio,
          c.fase, c.lat, c.lng, c.zore,
          u.folio    AS cael_folio,
          u.nombre   AS cael_nombre,
          u.telefono AS cael_telefono,
          (SELECT COUNT(*) FROM incidencia i
             WHERE i.casilla_id = c.id AND i.estado <> 'RESUELTA') AS incidencias_activas,
          (SELECT COUNT(*) FROM incidencia i
             WHERE i.casilla_id = c.id
               AND i.prioridad = 'CRITICA' AND i.estado <> 'RESUELTA') AS incidencias_criticas,
          (SELECT COUNT(*) FROM incidencia i
             WHERE i.casilla_id = c.id) AS incidencias_total,
          (SELECT MAX(lf.ts) FROM log_fase lf WHERE lf.casilla_id = c.id) AS ultima_fase_ts
        FROM casilla c
        LEFT JOIN usuario u ON u.id = c.are_id
        WHERE c.id = :cid
    """), {"cid": cid}).mappings().first()
    if not row:
        raise HTTPException(404, "Casilla no encontrada")
    return dict(row)


@app.patch("/api/casillas/{cid}/fase", response_model=schemas.CasillaOut, tags=["casillas"])
def cambiar_fase(
    cid: int,
    body: schemas.CambioFaseIn,
    db: Session = Depends(get_db),
    user: Usuario = Depends(current_user),
):
    c = db.get(Casilla, cid)
    if not c:
        raise HTTPException(404, "Casilla no encontrada")
    if user.rol == "CAEL" and c.are_id != user.id:
        raise HTTPException(403, "Casilla fuera de tu ARE")

    db.add(LogFase(
        casilla_id=cid, fase_anterior=c.fase, fase_nueva=body.fase,
        usuario_id=user.id, observaciones=body.observaciones,
    ))
    c.fase = body.fase
    db.commit()
    db.refresh(c)
    return c


@app.get("/api/casillas-meta/municipios", tags=["casillas"])
def municipios_disponibles(db: Session = Depends(get_db)):
    rows = db.execute(text(
        "SELECT municipio, COUNT(*) AS n FROM casilla "
        "GROUP BY municipio ORDER BY municipio"
    )).all()
    return [{"municipio": r[0], "n": r[1]} for r in rows]


# Incidencias

@app.post("/api/incidencias", response_model=schemas.IncidenciaOut,
          status_code=201, tags=["incidencias"])
async def crear_incidencia(
    body: schemas.IncidenciaIn,
    db: Session = Depends(get_db),
    user: Usuario = Depends(current_user),
):
    c = db.get(Casilla, body.casilla_id)
    if not c:
        raise HTTPException(404, "Casilla no encontrada")

    clas = clasificar(body.texto)
    inc = Incidencia(
        casilla_id=body.casilla_id,
        reportada_por=user.id,
        texto=body.texto,
        categoria=body.categoria_sugerida or clas.categoria,
        subcategoria=None,
        prioridad=clas.prioridad,
        estado="CLASIFICADA",
        sugerencia=clas.sugerencia,
        lat=body.lat or (float(c.lat) if c.lat is not None else None),
        lng=body.lng or (float(c.lng) if c.lng is not None else None),
        inc_metadata={"confianza_modelo": clas.confianza},
    )
    db.add(inc)
    db.commit()
    db.refresh(inc)

    if body.foto_url:
        db.add(Evidencia(
            incidencia_id=inc.id, tipo="FOTO", url=body.foto_url, mime="image/jpeg",
        ))
        db.commit()

    await ws_manager.broadcast({
        "evento": "incidencia_nueva",
        "id": inc.id,
        "casilla_id": inc.casilla_id,
        "municipio": c.municipio,
        "seccion": c.seccion,
        "tipo_casilla": c.tipo,
        "ubicacion": c.ubicacion,
        "distrito": c.distrito,
        "casilla_fase": c.fase,
        "categoria": inc.categoria,
        "prioridad": inc.prioridad,
        "estado": inc.estado,
        "texto": inc.texto,
        "sugerencia": inc.sugerencia,
        "lat": float(inc.lat) if inc.lat is not None else None,
        "lng": float(inc.lng) if inc.lng is not None else None,
        "ts": inc.ts.isoformat() if inc.ts else None,
        "reportante_folio": user.folio,
        "reportante_nombre": user.nombre,
        "reportante_telefono": user.telefono,
        "reportante_zona": user.zona,
        "foto_url": body.foto_url,
    })
    return inc


@app.get("/api/incidencias", response_model=list[schemas.IncidenciaOut], tags=["incidencias"])
def listar_incidencias(
    estado: Optional[str] = None,
    prioridad: Optional[str] = None,
    categoria: Optional[str] = None,
    municipio: Optional[str] = None,
    casilla_id: Optional[int] = None,
    desde_min: Optional[int] = Query(None, description="Solo incidencias de los últimos N minutos"),
    limit: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
    user: Usuario = Depends(current_user),
):
    qy = db.query(Incidencia).join(Casilla, Incidencia.casilla_id == Casilla.id)
    if estado:
        qy = qy.filter(Incidencia.estado == estado)
    if prioridad:
        qy = qy.filter(Incidencia.prioridad == prioridad)
    if categoria:
        qy = qy.filter(Incidencia.categoria == categoria)
    if municipio:
        qy = qy.filter(Casilla.municipio == municipio)
    if casilla_id:
        qy = qy.filter(Incidencia.casilla_id == casilla_id)
    if desde_min:
        cutoff = datetime.now(timezone.utc).timestamp() - desde_min * 60
        qy = qy.filter(func.extract("epoch", Incidencia.ts) >= cutoff)

    if user.rol == "SEL":
        if user.zona:
            # SEL solo ve incidencias asignadas a él o reportadas por un CAEL
            # de su distrito (prefijo de zona). El CAEL demo D01Z02A031
            # matchea con el SEL-D01; un CAEL de D02 no matchearía.
            Reporter = aliased(Usuario)
            qy = qy.outerjoin(Reporter, Incidencia.reportada_por == Reporter.id)
            qy = qy.filter(or_(
                Incidencia.asignada_a == user.id,
                and_(
                    Incidencia.estado.in_(("REPORTADA", "CLASIFICADA")),
                    Reporter.zona.startswith(user.zona),
                ),
            ))
        else:
            qy = qy.filter(or_(
                Incidencia.asignada_a == user.id,
                Incidencia.estado.in_(("REPORTADA", "CLASIFICADA")),
            ))

    return qy.order_by(Incidencia.ts.desc()).limit(limit).all()


@app.get("/api/incidencias/{iid}", response_model=schemas.IncidenciaOut, tags=["incidencias"])
def detalle_incidencia(iid: int, db: Session = Depends(get_db),
                       user: Usuario = Depends(current_user)):
    inc = db.get(Incidencia, iid)
    if not inc:
        raise HTTPException(404)
    # Mismas reglas de visibilidad que el listado: un SEL solo ve incidencias
    # de su distrito (o asignadas a él); un CAEL solo las suyas.
    if user.rol == "SEL" and user.zona and inc.asignada_a != user.id:
        reporter = db.get(Usuario, inc.reportada_por) if inc.reportada_por else None
        if not reporter or not reporter.zona or not reporter.zona.startswith(user.zona):
            raise HTTPException(403, "Esta incidencia pertenece a otro distrito.")
    elif user.rol == "CAEL":
        if inc.reportada_por != user.id and inc.asignada_a != user.id:
            raise HTTPException(403, "Solo puedes consultar tus propias incidencias.")
    return inc


@app.patch("/api/incidencias/{iid}", response_model=schemas.IncidenciaOut, tags=["incidencias"])
def actualizar_incidencia(
    iid: int,
    body: schemas.IncidenciaUpdate,
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("SEL", "CENTRAL", "ADMIN")),
):
    inc = db.get(Incidencia, iid)
    if not inc:
        raise HTTPException(404)
    # SEL solo puede actuar sobre incidencias asignadas a él o reportadas
    # por un CAEL de su distrito. CENTRAL/ADMIN no tienen esta restricción.
    if user.rol == "SEL" and user.zona and inc.asignada_a != user.id:
        cael = db.get(Usuario, inc.reportada_por) if inc.reportada_por else None
        if not cael or not cael.zona or not cael.zona.startswith(user.zona):
            raise HTTPException(
                403, "Esta incidencia pertenece a otro distrito de supervisión.",
            )
    if body.estado is not None:
        inc.estado = body.estado
        if body.estado == "RESUELTA":
            inc.resolved_at = datetime.now(timezone.utc)
    if body.asignada_a is not None:
        inc.asignada_a = body.asignada_a
    if body.sugerencia is not None:
        inc.sugerencia = body.sugerencia
    db.commit()
    db.refresh(inc)
    return inc


@app.delete("/api/incidencias/{iid}", status_code=204, tags=["incidencias"])
async def eliminar_incidencia(
    iid: int,
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Elimina una incidencia y sus evidencias (cascade). Solo ADMIN.
    Pensado para limpiar reportes ruidosos o duplicados desde el mapa."""
    inc = db.get(Incidencia, iid)
    if not inc:
        raise HTTPException(404)
    db.delete(inc)
    db.commit()
    await ws_manager.broadcast({"evento": "incidencia_eliminada", "id": iid})
    return None


# Clasificación on-demand (sin persistir): útil para CAEL mientras escribe
@app.post("/api/incidencias/clasificar", tags=["incidencias"])
def clasificar_texto(body: schemas.ClasificacionIn,
                     user: Usuario = Depends(current_user)):
    texto = body.texto.strip()
    if not texto:
        raise HTTPException(400, "Texto requerido")
    return clasificar(texto).to_dict()


# Paquetes y cadena de custodia

@app.post("/api/paquetes", response_model=schemas.PaqueteOut, status_code=201, tags=["paquetes"])
def crear_paquete(body: schemas.PaqueteIn, db: Session = Depends(get_db),
                  user: Usuario = Depends(current_user)):
    c = db.get(Casilla, body.casilla_id)
    if not c:
        raise HTTPException(404, "Casilla no encontrada")
    folio = (
        f"PKG-{c.seccion:04d}-{c.tipo}-"
        f"{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-"
        f"{(body.responsable_id or user.id):03d}"
    )
    p = Paquete(
        casilla_id=body.casilla_id,
        folio=folio,
        responsable_id=body.responsable_id or user.id,
        destino=body.destino or f"CME {c.municipio}",
        estado="PENDIENTE",
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


@app.post("/api/paquetes/{pid}/eventos", response_model=schemas.EventoCadenaOut,
          status_code=201, tags=["paquetes"])
def agregar_evento(pid: int, body: schemas.EventoCadenaIn,
                   db: Session = Depends(get_db),
                   user: Usuario = Depends(current_user)):
    p = db.get(Paquete, pid)
    if not p:
        raise HTTPException(404, "Paquete no encontrado")
    ev = EventoCadena(
        paquete_id=pid,
        tipo=body.tipo,
        responsable=body.responsable,
        lat=body.lat, lng=body.lng,
        foto_url=body.foto_url,
        observaciones=body.observaciones,
    )
    db.add(ev)
    if body.tipo == "SALIDA":
        p.estado = "EN_TRASLADO"
    elif body.tipo in ("RECEPCION", "ENTREGA_FINAL"):
        p.estado = "RECIBIDO"
    db.commit()
    db.refresh(ev)
    return ev


@app.get("/api/paquetes", tags=["paquetes"])
def listar_paquetes(
    estado: Optional[str] = None,
    municipio: Optional[str] = None,
    limit: int = Query(200, ge=1, le=1000),
    db: Session = Depends(get_db),
    user: Usuario = Depends(current_user),
):
    """Lista paquetes con resumen (no incluye eventos completos).

    Reglas de visibilidad:
      - CAEL: solo paquetes de casillas asignadas a él (are_id = user.id) o
        donde él sea responsable.
      - SEL:  paquetes de casillas cuyo CAEL pertenece a su distrito (zona
        del CAEL empieza con la zona del SEL) o asignados a él.
      - CENTRAL/ADMIN: sin restricción.
    """
    # Filtro por rol expresado como WHERE adicional. Lo añadimos como SQL
    # parametrizado para no caer en string interpolation.
    extra_where = ""
    extra_params: dict = {}
    if user.rol == "CAEL":
        extra_where = " AND (c.are_id = :uid OR p.responsable_id = :uid)"
        extra_params["uid"] = user.id
    elif user.rol == "SEL" and user.zona:
        # LEFT JOIN al CAEL de la casilla para filtrar por prefijo de zona.
        extra_where = (
            " AND (p.responsable_id = :uid OR ("
            "  c.are_id IS NOT NULL AND EXISTS ("
            "    SELECT 1 FROM usuario uc WHERE uc.id = c.are_id "
            "    AND uc.zona LIKE :zona_prefix"
            "  )"
            "))"
        )
        extra_params["uid"] = user.id
        extra_params["zona_prefix"] = f"{user.zona}%"

    sql = """
        SELECT p.id, p.folio, p.estado, p.destino, p.created_at,
               c.id AS casilla_id, c.seccion, c.tipo AS tipo_casilla,
               c.municipio, c.ubicacion,
               u.nombre AS responsable_nombre,
               (SELECT COUNT(*) FROM evento_cadena ec WHERE ec.paquete_id = p.id) AS n_eventos,
               (SELECT MAX(ec.ts) FROM evento_cadena ec WHERE ec.paquete_id = p.id) AS ultimo_evento
        FROM paquete p
        JOIN casilla c ON c.id = p.casilla_id
        LEFT JOIN usuario u ON u.id = p.responsable_id
        WHERE (CAST(:estado AS TEXT) IS NULL OR p.estado = :estado)
          AND (CAST(:municipio AS TEXT) IS NULL OR c.municipio = :municipio)
    """ + extra_where + """
        ORDER BY p.created_at DESC
        LIMIT :lim
    """
    params = {"estado": estado, "municipio": municipio, "lim": limit, **extra_params}
    rows = db.execute(text(sql), params).mappings().all()
    return [dict(r) for r in rows]


@app.get("/api/paquetes/{pid}", response_model=schemas.PaqueteOut, tags=["paquetes"])
def detalle_paquete(pid: int, db: Session = Depends(get_db),
                    user: Usuario = Depends(current_user)):
    p = db.query(Paquete).options(selectinload(Paquete.eventos)).filter(Paquete.id == pid).first()
    if not p:
        raise HTTPException(404)
    # Mismas reglas de visibilidad que el listado de paquetes.
    if user.rol == "CAEL":
        cas = db.get(Casilla, p.casilla_id)
        if not cas or (cas.are_id != user.id and p.responsable_id != user.id):
            raise HTTPException(403, "Este paquete pertenece a otra casilla.")
    elif user.rol == "SEL" and user.zona:
        if p.responsable_id != user.id:
            cas = db.get(Casilla, p.casilla_id)
            cael = db.get(Usuario, cas.are_id) if cas and cas.are_id else None
            if not cael or not cael.zona or not cael.zona.startswith(user.zona):
                raise HTTPException(403, "Este paquete pertenece a otro distrito.")
    return p


# Dashboard

@app.get("/api/dashboard/stats", response_model=schemas.DashboardStats, tags=["dashboard"])
def stats(db: Session = Depends(get_db),
          user: Usuario = Depends(current_user)):
    row = db.execute(text("SELECT * FROM v_dashboard_stats")).mappings().first()
    return row


@app.get("/api/dashboard/por-municipio", tags=["dashboard"])
def por_municipio(db: Session = Depends(get_db),
                  user: Usuario = Depends(current_user)):
    rows = db.execute(text("""
        SELECT
          c.municipio,
          COUNT(c.id)                                                 AS total,
          SUM(CASE WHEN c.fase IN ('PREPARACION','INSTALADA') THEN 1 ELSE 0 END) AS sin_iniciar,
          SUM(CASE WHEN c.fase = 'VOTACION' THEN 1 ELSE 0 END)        AS en_votacion,
          SUM(CASE WHEN c.fase IN ('CIERRE','ESCRUTINIO','INTEGRACION') THEN 1 ELSE 0 END) AS en_cierre,
          SUM(CASE WHEN c.fase IN ('TRASLADO','RECIBIDA') THEN 1 ELSE 0 END) AS entregadas,
          (SELECT COUNT(*) FROM incidencia i
             JOIN casilla cc ON cc.id = i.casilla_id
             WHERE cc.municipio = c.municipio AND i.estado <> 'RESUELTA') AS inc_abiertas
        FROM casilla c
        GROUP BY c.municipio
        ORDER BY c.municipio
    """)).mappings().all()
    return [dict(r) for r in rows]


@app.get("/api/dashboard/alertas-operacion", tags=["dashboard"])
def alertas_operacion(
    horas_max: float = Query(
        2.0, ge=0.25, le=24.0,
        description="Umbral de inactividad en horas. Casillas que llevan más"
                    " de este lapso sin cambio de fase ni incidencia se reportan.",
    ),
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("CENTRAL", "ADMIN", "SEL")),
):
    """Detecta casillas con problemas operativos (retraso/inactividad).

    Para cada casilla en fases intermedias (INSTALADA…TRASLADO) toma la
    última actividad registrada (último log_fase, última incidencia, o
    created_at como fallback) y la compara con la hora actual. Si la
    diferencia supera el umbral, la considera estancada.

    Excluye explícitamente PREPARACION (estado inicial, aún no inicia
    jornada) y RECIBIDA (jornada terminada para esa casilla). Sin esta
    exclusión, al vaciar la operación todas las 7,441 casillas aparecían
    como "estancadas hace X horas" porque su created_at es viejo.

    Severidad: > 6 h → CRITICA, > 3 h → ALTA, resto → MEDIA.
    """
    rows = db.execute(text("""
        WITH ult AS (
          SELECT c.id, c.seccion, c.tipo, c.municipio, c.distrito, c.fase,
                 c.are_id, c.lat, c.lng, c.ubicacion,
                 COALESCE(
                   (SELECT MAX(lf.ts) FROM log_fase   lf WHERE lf.casilla_id = c.id),
                   (SELECT MAX(i.ts)  FROM incidencia i  WHERE i.casilla_id  = c.id),
                   c.created_at
                 ) AS ult_actividad
          FROM casilla c
          WHERE c.fase NOT IN ('PREPARACION', 'RECIBIDA')
        )
        SELECT u.id, u.seccion, u.tipo, u.municipio, u.distrito, u.fase,
               u.ult_actividad, u.lat, u.lng, u.ubicacion,
               EXTRACT(EPOCH FROM (now() - u.ult_actividad)) / 3600.0 AS horas_inactivo,
               us.folio    AS cael_folio,
               us.nombre   AS cael_nombre,
               us.telefono AS cael_telefono
        FROM ult u
        LEFT JOIN usuario us ON us.id = u.are_id
        WHERE EXTRACT(EPOCH FROM (now() - u.ult_actividad)) / 3600.0 > :h
        ORDER BY horas_inactivo DESC
        LIMIT 300
    """), {"h": horas_max}).mappings().all()

    items = []
    for r in rows:
        h = float(r["horas_inactivo"] or 0)
        if h > 6.0:
            sev = "CRITICA"
        elif h > 3.0:
            sev = "ALTA"
        else:
            sev = "MEDIA"
        items.append({
            "casilla_id": r["id"], "seccion": r["seccion"], "tipo": r["tipo"],
            "municipio": r["municipio"], "distrito": r["distrito"],
            "fase": r["fase"], "ubicacion": r["ubicacion"],
            "lat": float(r["lat"]) if r["lat"] is not None else None,
            "lng": float(r["lng"]) if r["lng"] is not None else None,
            "horas_inactivo": round(h, 1),
            "ultima_actividad": r["ult_actividad"].isoformat() if r["ult_actividad"] else None,
            "severidad": sev,
            "cael_folio": r["cael_folio"],
            "cael_nombre": r["cael_nombre"],
            "cael_telefono": r["cael_telefono"],
            "motivo": f"Sin actividad en {round(h, 1)} h. Fase actual: {r['fase']}.",
        })
    return {
        "total": len(items),
        "umbral_horas": horas_max,
        "criticas": sum(1 for x in items if x["severidad"] == "CRITICA"),
        "altas":    sum(1 for x in items if x["severidad"] == "ALTA"),
        "items": items,
    }


@app.get("/api/dashboard/incidencias-recientes", tags=["dashboard"])
def incidencias_recientes(
    limit: int = 20,
    municipio: Optional[str] = None,
    municipios: Optional[str] = Query(None, description="Lista separada por coma"),
    solo_activas: bool = False,
    db: Session = Depends(get_db),
    user: Usuario = Depends(current_user),
):
    """Lista enriquecida: incluye reportante (CAEL) y sugerencia operativa
    del clasificador, para que el frontend pueda mostrar detalle completo
    en el popup del mapa y en el panel lateral de la tabla."""
    munis_lista = None
    if municipios:
        munis_lista = [m.strip() for m in municipios.split(",") if m.strip()]
    rows = db.execute(text("""
        SELECT i.id, i.texto, i.categoria, i.subcategoria, i.prioridad,
               i.estado, i.sugerencia, i.ts, i.resolved_at,
               i.lat, i.lng,
               c.id AS casilla_id, c.seccion, c.tipo AS tipo_casilla,
               c.municipio, c.distrito, c.ubicacion, c.fase AS casilla_fase,
               c.domicilio,
               r.folio    AS reportante_folio,
               r.nombre   AS reportante_nombre,
               r.telefono AS reportante_telefono,
               r.zona     AS reportante_zona,
               a.nombre   AS asignado_nombre,
               a.folio    AS asignado_folio,
               (
                 SELECT e.url FROM evidencia e
                 WHERE e.incidencia_id = i.id AND e.tipo = 'FOTO'
                 ORDER BY e.ts ASC LIMIT 1
               ) AS foto_url
        FROM incidencia i
        JOIN casilla c       ON c.id = i.casilla_id
        LEFT JOIN usuario r  ON r.id = i.reportada_por
        LEFT JOIN usuario a  ON a.id = i.asignada_a
        WHERE (CAST(:municipio AS TEXT) IS NULL OR c.municipio = :municipio)
          AND (:municipios_filtra = FALSE OR c.municipio = ANY(:municipios_lista))
          AND (:solo_activas = FALSE OR i.estado <> 'RESUELTA')
        ORDER BY i.ts DESC LIMIT :lim
    """), {
        "lim": limit,
        "municipio": municipio,
        "municipios_filtra": bool(munis_lista),
        "municipios_lista": munis_lista or [],
        "solo_activas": solo_activas,
    }).mappings().all()
    return [dict(r) for r in rows]


@app.get("/api/dashboard/export.csv", tags=["dashboard"])
def export_csv(db: Session = Depends(get_db),
               user: Usuario = Depends(require_roles("CENTRAL", "ADMIN", "SEL"))):
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([
        "incidencia_id", "ts", "categoria", "prioridad", "estado",
        "municipio", "distrito", "seccion", "tipo_casilla", "ubicacion",
        "texto", "sugerencia",
    ])
    for r in db.execute(text("""
        SELECT i.id, i.ts, i.categoria, i.prioridad, i.estado,
               c.municipio, c.distrito, c.seccion, c.tipo AS tipo_casilla,
               c.ubicacion, i.texto, i.sugerencia
        FROM incidencia i JOIN casilla c ON c.id = i.casilla_id
        ORDER BY i.ts DESC
    """)).all():
        w.writerow(r)
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=ieepcnlink_reporte.csv"},
    )


# Administración — modo demo (solo ADMIN)

@app.get("/api/admin/demo-status", tags=["admin"])
def admin_demo_status(
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Estado actual de las tablas operativas (incidencias, paquetes, eventos)."""
    return contar_operacion(db)


@app.post("/api/admin/reset-operacion", tags=["admin"])
async def admin_reset_operacion(
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Vacía las tablas operativas. NO toca casillas ni usuarios.

    Útil para mostrar el sistema 'en limpio' antes de la jornada y luego
    poblarlo en vivo durante la demostración.
    """
    borrados = reset_operacion(db)
    await ws_manager.broadcast({
        "evento": "operacion_reseteada",
        "ts": datetime.now(timezone.utc).isoformat(),
    })
    return {"ok": True, "borrados": borrados}


@app.post("/api/admin/reiniciar-jornada-cael", tags=["admin"])
async def admin_reiniciar_jornada_cael(
    folio: str = Query("CAEL-D01Z02A031", description="Folio del CAEL a reiniciar"),
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Pone TODAS las casillas del CAEL indicado en fase PREPARACION
    y borra sus incidencias, paquetes y log_fase asociados.

    Útil para dejar al CAEL demo listo para mostrar el flujo completo
    de jornada desde el primer paso (instalación). El resto del catálogo
    queda intacto.
    """
    resultado = reiniciar_jornada_cael(db, folio=folio)
    await ws_manager.broadcast({
        "evento": "jornada_cael_reiniciada",
        "ts": datetime.now(timezone.utc).isoformat(),
        **resultado,
    })
    return resultado


@app.post("/api/admin/cargar-demo", tags=["admin"])
async def admin_cargar_demo(
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Repuebla la BD con 70 incidencias + 30 paquetes (4 eventos cada uno).

    Idempotente: si ya había datos, los reemplaza por un set fresco. Reusa
    los generadores oficiales del seed para mantener una sola fuente de
    verdad sobre cómo se ven los datos demo.
    """
    resultado = cargar_demo(db)
    await ws_manager.broadcast({
        "evento": "demo_cargada",
        "ts": datetime.now(timezone.utc).isoformat(),
        **resultado,
    })
    return {"ok": True, **resultado}


# 
# Administración — CRUD de Casillas (solo ADMIN)
# 

@app.post("/api/admin/casillas", response_model=schemas.CasillaOut,
          status_code=201, tags=["admin"])
async def admin_crear_casilla(
    body: schemas.CasillaCreate,
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Da de alta una casilla. Si no se aportan lat/lng, se asignan a partir
    del centroide del municipio + jitter para que aparezca en el mapa."""
    # Unicidad por (seccion, tipo) — la BD también lo valida pero damos un
    # error legible.
    existe = db.query(Casilla).filter(
        Casilla.seccion == body.seccion, Casilla.tipo == body.tipo,
    ).first()
    if existe:
        raise HTTPException(409, f"Ya existe casilla {body.seccion} {body.tipo}")

    if body.are_id is not None:
        cael = db.get(Usuario, body.are_id)
        if not cael or cael.rol != "CAEL":
            raise HTTPException(400, "are_id debe referir a un usuario con rol CAEL")

    lat, lng = body.lat, body.lng
    if lat is None or lng is None:
        from .seed import jitter, municipio_para_centroide
        lat, lng = jitter(municipio_para_centroide(body.municipio))

    c = Casilla(
        seccion=body.seccion,
        tipo=body.tipo,
        municipio=body.municipio,
        distrito=body.distrito,
        tipo_seccion=body.tipo_seccion,
        urna_electronica=body.urna_electronica,
        domicilio=body.domicilio,
        ubicacion=body.ubicacion,
        tipo_domicilio=body.tipo_domicilio,
        lat=lat, lng=lng,
        fase="PREPARACION",
        are_id=body.are_id,
        zore=body.zore,
    )
    db.add(c)
    db.commit()
    db.refresh(c)
    await ws_manager.broadcast({
        "evento": "casilla_creada", "id": c.id, "seccion": c.seccion,
        "tipo": c.tipo, "municipio": c.municipio,
    })
    return c


@app.patch("/api/admin/casillas/{cid}", response_model=schemas.CasillaOut,
           tags=["admin"])
async def admin_actualizar_casilla(
    cid: int,
    body: schemas.CasillaUpdate,
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Actualiza campos de una casilla. Reasigna CAEL si se manda are_id."""
    c = db.get(Casilla, cid)
    if not c:
        raise HTTPException(404, "Casilla no encontrada")

    data = body.model_dump(exclude_unset=True)

    # Validación de are_id explícito (puede venir None para desasignar)
    if "are_id" in data and data["are_id"] is not None:
        cael = db.get(Usuario, data["are_id"])
        if not cael or cael.rol != "CAEL":
            raise HTTPException(400, "are_id debe referir a un usuario con rol CAEL")

    for campo, valor in data.items():
        setattr(c, campo, valor)

    db.commit()
    db.refresh(c)
    await ws_manager.broadcast({
        "evento": "casilla_actualizada", "id": c.id,
    })
    return c


@app.delete("/api/admin/casillas/{cid}", status_code=204, tags=["admin"])
async def admin_eliminar_casilla(
    cid: int,
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Elimina una casilla y todo lo que cuelga de ella (incidencias,
    paquetes, eventos, log_fase). Acción destructiva."""
    c = db.get(Casilla, cid)
    if not c:
        raise HTTPException(404, "Casilla no encontrada")

    # Borrado cascada manual (las FK no tienen ON DELETE CASCADE en todos
    # los pares; ver init.sql). Orden seguro:
    db.execute(text("DELETE FROM evento_cadena WHERE paquete_id IN "
                    "(SELECT id FROM paquete WHERE casilla_id = :cid)"),
               {"cid": cid})
    db.execute(text("DELETE FROM paquete WHERE casilla_id = :cid"), {"cid": cid})
    db.execute(text("DELETE FROM evidencia WHERE incidencia_id IN "
                    "(SELECT id FROM incidencia WHERE casilla_id = :cid)"),
               {"cid": cid})
    db.execute(text("DELETE FROM incidencia WHERE casilla_id = :cid"), {"cid": cid})
    db.execute(text("DELETE FROM log_fase WHERE casilla_id = :cid"), {"cid": cid})
    db.delete(c)
    db.commit()
    await ws_manager.broadcast({"evento": "casilla_eliminada", "id": cid})
    return None


# 
# Administración — CRUD de Usuarios (solo ADMIN)
# 

@app.get("/api/admin/usuarios", response_model=list[schemas.UsuarioAdminOut],
         tags=["admin"])
def admin_listar_usuarios(
    rol: Optional[str] = None,
    q: Optional[str] = Query(None, description="Búsqueda por nombre o folio"),
    activo: Optional[bool] = None,
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Lista usuarios con conteo de casillas asignadas (para CAELs)."""
    qy = db.query(Usuario)
    if rol:
        qy = qy.filter(Usuario.rol == rol)
    if activo is not None:
        qy = qy.filter(Usuario.activo == activo)
    if q:
        like = f"%{q}%"
        qy = qy.filter(or_(Usuario.nombre.ilike(like), Usuario.folio.ilike(like)))

    usuarios = qy.order_by(Usuario.rol, Usuario.folio).limit(limit).all()

    # Conteo de casillas por CAEL en una sola consulta para evitar N+1
    conteos = dict(db.execute(text(
        "SELECT are_id, COUNT(*) FROM casilla "
        "WHERE are_id IS NOT NULL GROUP BY are_id"
    )).all())

    out = []
    for u in usuarios:
        item = schemas.UsuarioAdminOut.model_validate(u).model_dump()
        item["casillas_asignadas"] = int(conteos.get(u.id, 0))
        out.append(item)
    return out


@app.post("/api/admin/usuarios", response_model=schemas.UsuarioOut,
          status_code=201, tags=["admin"])
def admin_crear_usuario(
    body: schemas.UsuarioCreate,
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Crea un usuario. Folio debe ser único. Contraseña se hashea con bcrypt."""
    if db.query(Usuario).filter(Usuario.folio == body.folio).first():
        raise HTTPException(409, f"Folio '{body.folio}' ya existe")

    u = Usuario(
        folio=body.folio,
        nombre=body.nombre,
        rol=body.rol,
        zona=body.zona,
        telefono=body.telefono,
        password_hash=hash_password(body.password),
        activo=body.activo,
    )
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


@app.patch("/api/admin/usuarios/{uid}", response_model=schemas.UsuarioOut,
           tags=["admin"])
def admin_actualizar_usuario(
    uid: int,
    body: schemas.UsuarioUpdate,
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Edición parcial. Si viene `password`, la rehashea."""
    u = db.get(Usuario, uid)
    if not u:
        raise HTTPException(404, "Usuario no encontrado")

    data = body.model_dump(exclude_unset=True)
    if "password" in data and data["password"]:
        u.password_hash = hash_password(data.pop("password"))
    elif "password" in data:
        data.pop("password")

    for campo, valor in data.items():
        setattr(u, campo, valor)

    db.commit()
    db.refresh(u)
    return u


@app.delete("/api/admin/usuarios/{uid}", status_code=204, tags=["admin"])
def admin_eliminar_usuario(
    uid: int,
    db: Session = Depends(get_db),
    user: Usuario = Depends(require_roles("ADMIN")),
):
    """Borrado lógico: marca al usuario como inactivo (no puede iniciar sesión).
    Las FK con SET NULL desasignan automáticamente sus casillas si decide
    eliminar físicamente, pero por seguridad de auditoría usamos baja lógica."""
    if uid == user.id:
        raise HTTPException(400, "No puedes eliminar tu propia cuenta")
    u = db.get(Usuario, uid)
    if not u:
        raise HTTPException(404, "Usuario no encontrado")
    u.activo = False
    db.commit()
    return None


# 
# WebSocket: alertas en vivo
# 

@app.websocket("/api/ws/alertas")
async def ws_alertas(ws: WebSocket):
    await ws_manager.conectar(ws)
    try:
        await ws.send_json({"evento": "conectado",
                            "ts": datetime.now(timezone.utc).isoformat()})
        while True:
            await ws.receive_text()  # keep-alive
    except WebSocketDisconnect:
        ws_manager.desconectar(ws)


# 
# Root
# 

@app.get("/", tags=["sys"])
def root():
    return {
        "name": "IEEPCNLink API",
        "version": "1.0.0",
        "docs": "/docs",
    }
