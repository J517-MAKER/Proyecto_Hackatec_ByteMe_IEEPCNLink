"""
Operaciones de demo (modo vacío / cargar datos demo).

Solo afecta a las tablas operativas:
    incidencia, evidencia, paquete, evento_cadena, log_fase

NO toca usuario ni casilla — esos son el catálogo oficial y deben quedar
intactos. Reutiliza los generadores de `seed.py` para no duplicar lógica.
"""
from __future__ import annotations

import random
from datetime import datetime, timezone

from sqlalchemy import text
from sqlalchemy.orm import Session

from .models import Usuario
from .seed import (
    DISTRIBUCION_FASES,
    generar_incidencias_demo,
    generar_paquetes_demo,
)


# Orden de borrado seguro respecto a las foreign keys.
# evento_cadena y evidencia tienen ON DELETE CASCADE en sus padres, pero
# preferimos el DELETE explícito por claridad y para devolver conteos.
_TABLAS_OPERATIVAS = (
    "evento_cadena",
    "paquete",
    "evidencia",
    "incidencia",
    "log_fase",
)


def contar_operacion(db: Session) -> dict[str, int]:
    """Cuenta filas en las tablas operativas. No modifica nada."""
    out: dict[str, int] = {}
    for tbl in _TABLAS_OPERATIVAS:
        out[tbl] = db.execute(text(f"SELECT COUNT(*) FROM {tbl}")).scalar() or 0
    out["total"] = sum(out.values())
    out["modo"] = "vacio" if out["total"] == 0 else "lleno"
    return out


def reset_operacion(db: Session) -> dict[str, int]:
    """Vacía las tablas operativas y deja todas las casillas en PREPARACION.

    La narrativa de 'vaciar operación' es 'volver al estado pre-jornada':
    sin incidencias, sin paquetes y todas las casillas listas para empezar.
    Sin el reset de fase, las casillas se quedaban en VOTACION/CIERRE/etc.
    sin ningún log_fase ni incidencia que las respaldara — lo cual hacía
    que el endpoint /dashboard/alertas-operacion las marcara a todas como
    'estancadas hace X horas', mostrando 300 alertas falsas en BD vacía.

    Idempotente. Devuelve los conteos previos para que la UI pueda mostrar
    'se borraron N incidencias' o similar.
    """
    antes = contar_operacion(db)
    try:
        for tbl in _TABLAS_OPERATIVAS:
            db.execute(text(f"DELETE FROM {tbl}"))
        # Casillas vuelven a estado inicial. NO tocamos are_id / catálogo.
        db.execute(text("UPDATE casilla SET fase = 'PREPARACION'"))
        db.commit()
    except Exception:
        db.rollback()
        raise
    return antes


def reiniciar_jornada_cael(db: Session, folio: str = "CAEL-D01Z02A031") -> dict:
    """Deja al CAEL demo listo para 'empezar la jornada desde cero'.

    Para todas las casillas asignadas al CAEL identificado por `folio`:
      - Pone su fase en PREPARACION
      - Borra sus log_fase, incidencias, paquetes y eventos de cadena

    El resto del catálogo (otras 7,440 casillas, demás incidencias, paquetes
    de otros CAEL) queda intacto. Útil antes de la demo en vivo: el CAEL
    arranca con el timeline 100% en 'Pendiente'.
    """
    cael = db.execute(
        text("SELECT id FROM usuario WHERE folio = :f AND rol = 'CAEL'"),
        {"f": folio},
    ).first()
    if not cael:
        return {"ok": False, "mensaje": f"CAEL con folio {folio} no existe"}

    cael_id = cael[0]
    cas_rows = db.execute(
        text("SELECT id FROM casilla WHERE are_id = :u"),
        {"u": cael_id},
    ).all()
    casilla_ids = [r[0] for r in cas_rows]
    if not casilla_ids:
        return {"ok": True, "mensaje": "El CAEL no tiene casillas asignadas.",
                "casillas_reiniciadas": 0}

    try:
        # Limpia datos operativos asociados a sus casillas
        db.execute(
            text("DELETE FROM evento_cadena WHERE paquete_id IN "
                 "(SELECT id FROM paquete WHERE casilla_id = ANY(:ids))"),
            {"ids": casilla_ids},
        )
        db.execute(text("DELETE FROM paquete WHERE casilla_id = ANY(:ids)"),
                   {"ids": casilla_ids})
        db.execute(
            text("DELETE FROM evidencia WHERE incidencia_id IN "
                 "(SELECT id FROM incidencia WHERE casilla_id = ANY(:ids))"),
            {"ids": casilla_ids},
        )
        db.execute(text("DELETE FROM incidencia WHERE casilla_id = ANY(:ids)"),
                   {"ids": casilla_ids})
        db.execute(text("DELETE FROM log_fase WHERE casilla_id = ANY(:ids)"),
                   {"ids": casilla_ids})
        # Reset de la fase
        db.execute(
            text("UPDATE casilla SET fase = 'PREPARACION' WHERE id = ANY(:ids)"),
            {"ids": casilla_ids},
        )
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {
        "ok": True,
        "folio": folio,
        "casillas_reiniciadas": len(casilla_ids),
    }


def cargar_demo(db: Session) -> dict[str, int]:
    """Vacía las tablas operativas y carga 70 incidencias + 30 paquetes.

    Idempotente: si ya hay datos, los reemplaza con un set fresco. Si no
    hay SELs ni CAELs en la BD (caso extremo), igual intenta y devuelve
    los conteos reales.

    Tras `reset_operacion()` todas las casillas quedan en PREPARACION; aquí
    redistribuimos las fases con la misma curva del seed inicial (jornada
    en curso ~15:00 hrs, 78% en VOTACION, 4% en TRASLADO, etc.) para que
    `generar_paquetes_demo` encuentre casillas en fases avanzadas.
    """
    reset_operacion(db)

    rng = random.Random()
    ahora = datetime.now(timezone.utc)

    # Redistribuir fases: ejecutamos un UPDATE por fase con una proporción
    # aleatoria, en orden de mayor a menor probabilidad. Usamos ORDER BY
    # random() + LIMIT para repartir; las que queden sin asignar conservan
    # PREPARACION (coincide con el ~1% de la distribución original).
    total = db.execute(text("SELECT COUNT(*) FROM casilla")).scalar() or 0
    if total > 0:
        asignadas_ids: set[int] = set()
        for fase, prop in DISTRIBUCION_FASES:
            if fase == "PREPARACION":
                continue  # las restantes se quedan en PREPARACION por default
            n = int(round(total * prop))
            if n <= 0:
                continue
            db.execute(text("""
                UPDATE casilla SET fase = :fase
                WHERE id IN (
                    SELECT id FROM casilla
                    WHERE fase = 'PREPARACION'
                    ORDER BY random()
                    LIMIT :n
                )
            """), {"fase": fase, "n": n})
        db.commit()

    sels = db.query(Usuario).filter(Usuario.rol == "SEL").all()
    caels = db.query(Usuario).filter(Usuario.rol == "CAEL").all()

    n_inc = generar_incidencias_demo(db, rng, sels, ahora, n=70)
    n_pkg = generar_paquetes_demo(db, rng, caels, ahora, n=30)

    return {
        "incidencias_creadas": n_inc,
        "paquetes_creados": n_pkg,
        "eventos_cadena_creados": n_pkg * 4,
    }
