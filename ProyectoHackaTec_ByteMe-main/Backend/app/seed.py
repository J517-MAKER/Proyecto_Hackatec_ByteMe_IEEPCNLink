"""
Carga inicial de datos para IEEPCNLink.

Pasos:
  1) Importa las 7,442 casillas reales del CSV oficial del IEEPCNL.
  2) Asigna coordenadas (centroide del municipio + jitter).
  3) Genera usuarios sintéticos (admin, CENTRAL, SEL, CAEL) con folios
     coherentes y contraseña conocida para la demo.
  4) Asigna un ARE (usuario CAEL) a cada casilla en bloque.
  5) Distribuye fases iniciales realistas (la mayoría en VOTACION).
  6) Genera 70 incidencias realistas distribuidas por municipio.
  7) Crea paquetes con cadena de custodia para 30 casillas en fase
     avanzada.

Uso (desde el container backend o local):
    python -m app.seed
"""
from __future__ import annotations

import csv
import os
import random
import sys
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Permite ejecutar como `python -m app.seed` o `python app/seed.py`
if __package__ is None or __package__ == "":
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import text
from app.database import engine, SessionLocal
from app.models import (
    Usuario, Casilla, Incidencia, Paquete, EventoCadena,
)
from app.auth import hash_password
from app.clasificador import clasificar


CSV_PATH = Path(
    os.getenv("CSV_PATH",
              "/data/icpbasededatos.csv")
)
# Fallback dev: misma carpeta del repo
if not CSV_PATH.exists():
    CSV_PATH = Path(__file__).resolve().parents[2] / "icpbasededatos.csv"


# ---------------------------------------------------------------------
# Centroides aproximados (lat, lng) de los 51 municipios de Nuevo León.
# Fuente: cabeceras municipales — uso público.
# ---------------------------------------------------------------------
CENTROIDES = {
    "ABASOLO":                    (25.9533, -100.3989),
    "AGUALEGUAS":                 (26.3097,  -99.5489),
    "LOS ALDAMAS":                (26.0500,  -99.1833),
    "ALLENDE":                    (25.2789, -100.0136),
    "ANAHUAC":                    (27.2381, -100.1331),
    "APODACA":                    (25.7813, -100.1882),
    "ARAMBERRI":                  (24.0964,  -99.8167),
    "BUSTAMANTE":                 (26.5469, -100.5089),
    "CADEREYTA JIMENEZ":          (25.5933, -100.0014),
    "CARMEN":                     (25.9197, -100.3597),
    "CERRALVO":                   (26.0903,  -99.6189),
    "CIENEGA DE FLORES":          (25.9531, -100.1797),
    "CHINA":                      (25.6997,  -99.2347),
    "DR. ARROYO":                 (23.6736, -100.1814),
    "DR. COSS":                   (25.9211,  -99.1872),
    "DR. GONZALEZ":               (25.8617,  -99.6406),
    "GALEANA":                    (24.8278, -100.0739),
    "GARCIA":                     (25.8129, -100.5917),
    "SAN PEDRO GARZA GARCIA":     (25.6606, -100.4019),
    "GRAL. BRAVO":                (25.7972,  -99.1742),
    "GRAL. ESCOBEDO":             (25.7969, -100.3186),
    "GRAL. TERAN":                (25.2683,  -99.6789),
    "GRAL. TREVINO":              (26.4283,  -99.4861),
    "GRAL. ZARAGOZA":             (23.9747,  -99.7639),
    "GRAL. ZUAZUA":               (25.8908, -100.1147),
    "GUADALUPE":                  (25.6766, -100.2566),
    "LOS HERRERAS":               (25.9181,  -99.4022),
    "HIDALGO":                    (25.9883, -100.4503),
    "HIGUERAS":                   (25.9747, -100.0150),
    "HUALAHUISES":                (24.8819,  -99.6739),
    "ITURBIDE":                   (24.7256,  -99.9039),
    "JUAREZ":                     (25.6444, -100.0950),
    "LAMPAZOS DE NARANJO":        (27.0228, -100.5083),
    "LINARES":                    (24.8589,  -99.5681),
    "MARIN":                      (25.8814, -100.0353),
    "MELCHOR OCAMPO":             (27.0392,  -99.6406),
    "MIER Y NORIEGA":             (23.4256, -100.1322),
    "MINA":                       (26.0028, -100.5283),
    "MONTEMORELOS":               (25.1864,  -99.8261),
    "MONTERREY":                  (25.6866, -100.3161),
    "PARAS":                      (26.4825,  -99.5247),
    "PESQUERIA":                  (25.7867, -100.0517),
    "LOS RAMONES":                (25.7058,  -99.6314),
    "RAYONES":                    (25.0117, -100.0728),
    "SABINAS HIDALGO":            (26.5097, -100.1797),
    "SALINAS VICTORIA":           (25.9678, -100.2944),
    "SAN NICOLAS DE LOS GARZA":   (25.7484, -100.2840),
    "SANTA CATARINA":             (25.6731, -100.4567),
    "SANTIAGO":                   (25.4239, -100.1397),
    "VALLECILLO":                 (26.6597,  -99.9778),
    "VILLALDAMA":                 (26.5036, -100.4233),
}

NOMBRES_PILA = [
    "María Elena", "Juan Carlos", "Sofía", "Diego", "Erika", "Ramón",
    "Laura Patricia", "Andrés", "Mariana", "Roberto", "Cecilia",
    "Fernando", "Adriana", "Eduardo", "Brenda", "Hugo Alejandro",
    "Karla", "Iván", "Ana Lucía", "Jorge Eduardo", "Mónica", "Sergio",
    "Paola", "Luis Enrique", "Carolina", "Pablo", "Verónica",
    "Gerardo", "Daniela", "Óscar",
]
APELLIDOS = [
    "García Ramírez", "Treviño Salazar", "González Cantú", "Cavazos Elizondo",
    "De la Garza Villarreal", "Sáenz Tijerina", "Ayala Quintanilla", "Tamez Hinojosa",
    "Rodríguez Leal", "Martínez Garza", "Lozano Charles", "Reyes Lara",
    "Garza Sada", "Cárdenas Treviño", "Salinas Lozano", "Hernández Garza",
    "Flores Cantú", "Cisneros Garza", "Montelongo Pérez", "Villarreal Treviño",
]


def quitar_acentos(s: str) -> str:
    return "".join(
        c for c in unicodedata.normalize("NFKD", s)
        if not unicodedata.combining(c)
    )


def municipio_para_centroide(nombre: str) -> tuple[float, float]:
    """Devuelve (lat, lng) del centroide del municipio."""
    key = quitar_acentos(nombre).upper().strip()
    # Normalizaciones puntuales
    key = key.replace("TREVIÑO", "TREVINO").replace("Ñ", "N")
    return CENTROIDES.get(key, (25.6866, -100.3161))  # default Monterrey


def jitter(coord: tuple[float, float]) -> tuple[float, float]:
    """Pequeña dispersión geográfica realista (~1 km)."""
    lat, lng = coord
    return (lat + random.uniform(-0.012, 0.012),
            lng + random.uniform(-0.012, 0.012))


# ---------------------------------------------------------------------
# Importación del CSV oficial
# ---------------------------------------------------------------------

def leer_csv() -> list[dict]:
    if not CSV_PATH.exists():
        raise FileNotFoundError(f"No encontré el CSV en {CSV_PATH}")
    filas: list[dict] = []
    # El CSV viene en Latin-1 / Windows-1252
    with CSV_PATH.open("r", encoding="cp1252", errors="replace") as f:
        reader = csv.reader(f, delimiter=";")
        next(reader, None)  # header
        for row in reader:
            if len(row) < 10:
                continue
            try:
                seccion = int(row[1].strip())
            except ValueError:
                continue
            tipo = row[2].strip().replace(" ", "")  # "E1 C1" → "E1C1"
            mun_raw = row[3].strip()
            if " - " in mun_raw:
                distrito, municipio = mun_raw.split(" - ", 1)
            else:
                distrito, municipio = "", mun_raw
            filas.append({
                "seccion": seccion,
                "tipo": tipo or "B",
                "municipio": municipio.strip().title(),
                "distrito": distrito.strip(),
                "tipo_seccion": (row[4].strip() or None),
                "urna_electronica": row[6].strip().upper() == "SI",
                "domicilio": row[7].strip() or None,
                "ubicacion": row[8].strip() or None,
                "tipo_domicilio": row[9].strip() or None,
            })
    return filas


# ---------------------------------------------------------------------
# Distribución de fases — simula una jornada en curso ~15:00 hrs
# ---------------------------------------------------------------------
DISTRIBUCION_FASES = [
    ("VOTACION",    0.78),
    ("INSTALADA",   0.04),
    ("CIERRE",      0.03),
    ("ESCRUTINIO",  0.05),
    ("INTEGRACION", 0.03),
    ("TRASLADO",    0.04),
    ("RECIBIDA",    0.02),
    ("PREPARACION", 0.01),
]


def fase_aleatoria(rng: random.Random) -> str:
    r = rng.random()
    acc = 0.0
    for fase, p in DISTRIBUCION_FASES:
        acc += p
        if r <= acc:
            return fase
    return "VOTACION"


# ---------------------------------------------------------------------
# Incidencias sintéticas — texto realista
# ---------------------------------------------------------------------

PLANTILLAS_INC = [
    "Persona armada afuera de la casilla intimidando votantes",
    "Riña entre representantes de partidos dentro del recinto",
    "Se llevaron una urna durante el cambio de turno",
    "Faltan 25 boletas de Ayuntamiento en el paquete recibido",
    "No se pudo instalar la casilla, el local está cerrado",
    "Solo llegó la presidenta, faltan secretarías y escrutinadores",
    "Rechazaron una credencial vigente al votante",
    "Permitieron votar a una persona sin credencial",
    "Cerraron antes de las 18:00 con votantes formados",
    "Las actas no cuadran con el total de boletas escrutadas",
    "Hay propaganda de un partido pegada en la entrada del local",
    "Se observó entrega de despensas a cambio del voto",
    "Funcionario abandonó la mesa a las 13:40 sin avisar",
    "Daño material a la mampara, vandalismo durante la madrugada",
    "Suspendieron la votación por riesgo de violencia en la cuadra",
    "Acarreo organizado de personas en camionetas blancas",
    "Doble voto: persona votó en dos casillas distintas",
    "Sin energía eléctrica desde las 11:00, operando con lámparas",
    "Fila de más de 200 personas, ritmo lento de recepción",
    "Material faltante: no llegó la urna de elección municipal",
    "Hostigamiento a representante de partido por simpatizantes externos",
    "Discrepancia entre el conteo y los votos sacados de la urna",
    "Coacción a votantes adultos mayores por operadores",
    "Información falsa en redes diciendo que la casilla ya cerró",
    "Funcionariado incompleto pero operando con suplentes generales",
    "Personas con playera del partido repartiendo volantes a 20 m",
    "Sanitario: vehículo recoge personas, las lleva a votar y se las lleva",
    "Cierre tardío, siguen votando pasadas las 19:30",
    "Boletas marcadas previamente encontradas en una de las urnas",
    "No ubicamos el domicilio exacto, vamos rumbo al punto alterno",
]


def generar_incidencias_demo(db, rng: random.Random, sels: list,
                             ahora: datetime, *, n: int = 70) -> int:
    """Inserta `n` incidencias sintéticas sobre casillas aleatorias.

    Reusable desde el seed completo o desde el endpoint admin de carga de
    datos demo. Asume que ya hay casillas y SELs en la BD. No borra nada.
    Devuelve el número real de incidencias insertadas (puede ser menor a
    `n` si no hay suficientes casillas).
    """
    rows = db.execute(
        text("SELECT id FROM casilla ORDER BY random() LIMIT :n"),
        {"n": n},
    ).all()
    casillas_ids = [r[0] for r in rows]
    insertadas = 0
    for cid in casillas_ids:
        casilla = db.get(Casilla, cid)
        if not casilla:
            continue
        texto = rng.choice(PLANTILLAS_INC)
        clas = clasificar(texto)
        minutos_atras = rng.randint(5, 60 * 8)
        estado = rng.choice([
            "REPORTADA", "CLASIFICADA", "ASIGNADA",
            "EN_ATENCION", "RESUELTA", "RESUELTA",
        ])
        sel = next(
            (s for s in sels if s.zona == f"D{casilla.distrito or '01':>02}"),
            rng.choice(sels) if sels else None,
        )
        inc = Incidencia(
            casilla_id=cid,
            reportada_por=casilla.are_id,
            asignada_a=sel.id if (sel and estado != "REPORTADA") else None,
            texto=texto,
            categoria=clas.categoria,
            subcategoria=None,
            prioridad=clas.prioridad,
            estado=estado,
            sugerencia=clas.sugerencia,
            lat=casilla.lat,
            lng=casilla.lng,
            ts=ahora - timedelta(minutes=minutos_atras),
            resolved_at=(ahora - timedelta(minutes=minutos_atras - 30))
                        if estado == "RESUELTA" else None,
        )
        db.add(inc)
        insertadas += 1
    db.commit()
    return insertadas


def generar_paquetes_demo(db, rng: random.Random, caels: list,
                          ahora: datetime, *, n: int = 30) -> int:
    """Inserta `n` paquetes con sus 4 eventos de cadena de custodia.

    Reusable desde el seed completo o desde el endpoint admin de carga de
    datos demo. Asume que hay casillas en fase avanzada y CAELs en la BD.
    No borra nada. Devuelve el número real de paquetes insertados.
    """
    casillas_avanz = db.execute(
        text("""
            SELECT id, seccion, tipo, municipio, lat, lng
            FROM casilla
            WHERE fase IN ('INTEGRACION','TRASLADO','RECIBIDA')
            ORDER BY random() LIMIT :n
        """),
        {"n": n},
    ).all()
    insertados = 0
    for c in casillas_avanz:
        resp = rng.choice(caels) if caels else None
        folio = (
            f"PKG-{c.seccion:04d}-{c.tipo}-"
            f"{ahora.strftime('%Y%m%d%H%M%S')}-"
            f"{rng.randint(100, 999)}"
        )
        paquete = Paquete(
            casilla_id=c.id,
            folio=folio,
            responsable_id=resp.id if resp else None,
            destino=f"CME {c.municipio}",
            estado=rng.choice(["EN_TRASLADO", "RECIBIDO", "RECIBIDO"]),
        )
        db.add(paquete)
        db.flush()
        t = ahora - timedelta(hours=rng.randint(1, 5))
        for tipo, dt in [
            ("INTEGRACION", 0),
            ("SALIDA",     15),
            ("EN_RUTA",    30),
            ("RECEPCION",  rng.randint(45, 90)),
        ]:
            db.add(EventoCadena(
                paquete_id=paquete.id,
                tipo=tipo,
                responsable=resp.nombre if resp else None,
                ts=t + timedelta(minutes=dt),
                lat=float(c.lat) if c.lat else None,
                lng=float(c.lng) if c.lng else None,
                observaciones=None,
            ))
        insertados += 1
    db.commit()
    return insertados


def sembrar() -> None:
    rng = random.Random(42)
    print(f"[seed] Leyendo CSV {CSV_PATH}")
    filas = leer_csv()
    print(f"[seed] {len(filas)} casillas en el CSV")

    db = SessionLocal()
    try:
        # ----- Limpieza previa (idempotente) -----
        print("[seed] Limpiando datos previos...")
        for tbl in ("evento_cadena", "paquete", "evidencia", "incidencia",
                    "log_fase", "casilla", "usuario"):
            db.execute(text(f"DELETE FROM {tbl}"))
            db.execute(text(f"ALTER SEQUENCE IF EXISTS {tbl}_id_seq RESTART WITH 1"))
        db.commit()

        # ----- Usuarios -----
        print("[seed] Creando usuarios...")
        admin = Usuario(folio="ADMIN-IEEPCNL", nombre="Administrador IEEPCNLink",
                        rol="ADMIN", zona="CENTRAL",
                        password_hash=hash_password("admin2026"))
        central = Usuario(folio="CENTRAL-001", nombre="Erika Ramos Treviño",
                          rol="CENTRAL", zona="CENTRAL",
                          password_hash=hash_password("central2026"))
        db.add_all([admin, central])
        db.flush()

        sels: list[Usuario] = []
        for i in range(26):  # 26 distritos electorales locales
            nombre = f"{rng.choice(NOMBRES_PILA)} {rng.choice(APELLIDOS)}"
            u = Usuario(
                folio=f"SEL-D{i+1:02d}",
                nombre=nombre,
                rol="SEL",
                zona=f"D{i+1:02d}",
                telefono=f"81{rng.randint(10_000_000, 99_999_999)}",
                password_hash=hash_password("sel2026"),
            )
            sels.append(u)
        db.add_all(sels)
        db.flush()

        caels: list[Usuario] = []
        zonas_usadas: set[str] = {"D01Z02A031"}  # reservado para el CAEL demo
        while len(caels) < 120:
            distrito = f"D{rng.randint(1, 26):02d}"
            zona_id = f"{distrito}Z{rng.randint(1,3):02d}A{rng.randint(1,40):03d}"
            if zona_id in zonas_usadas:
                continue
            zonas_usadas.add(zona_id)
            nombre = f"{rng.choice(NOMBRES_PILA)} {rng.choice(APELLIDOS)}"
            caels.append(Usuario(
                folio=f"CAEL-{zona_id}",
                nombre=nombre,
                rol="CAEL",
                zona=zona_id,
                telefono=f"81{rng.randint(10_000_000, 99_999_999)}",
                password_hash=hash_password("cael2026"),
            ))
        db.add_all(caels)
        db.flush()

        # CAEL demo con credencial conocida (para el pitch)
        cael_demo = Usuario(
            folio="CAEL-D01Z02A031",
            nombre="Sofía García Ramírez",
            rol="CAEL",
            zona="D01Z02A031",
            telefono="8181234567",
            password_hash=hash_password("demo2026"),
        )
        db.add(cael_demo)
        db.flush()
        caels.append(cael_demo)

        print(f"[seed] usuarios: 1 admin, 1 central, {len(sels)} SEL, {len(caels)} CAEL")

        # ----- Casillas (bulk insert) -----
        print("[seed] Insertando casillas (puede tardar)...")
        rows_casilla = []
        for fila in filas:
            lat, lng = jitter(municipio_para_centroide(fila["municipio"]))
            cael = rng.choice(caels)
            rows_casilla.append({
                "seccion": fila["seccion"],
                "tipo": fila["tipo"],
                "municipio": fila["municipio"],
                "distrito": fila["distrito"],
                "tipo_seccion": fila["tipo_seccion"],
                "urna_electronica": fila["urna_electronica"],
                "domicilio": fila["domicilio"],
                "ubicacion": fila["ubicacion"],
                "tipo_domicilio": fila["tipo_domicilio"],
                "lat": round(lat, 7),
                "lng": round(lng, 7),
                "fase": fase_aleatoria(rng),
                "are_id": cael.id,
                "zore": cael.zona[:6] if cael.zona else None,
            })

        # Insertar por lotes de 1000
        BATCH = 1000
        total = len(rows_casilla)
        for i in range(0, total, BATCH):
            db.bulk_insert_mappings(Casilla, rows_casilla[i:i+BATCH])
            db.commit()
            print(f"[seed]   {min(i+BATCH, total):>5}/{total}")
        print(f"[seed] {total} casillas insertadas")

        # ----- Incidencias (70 distribuidas) -----
        print("[seed] Generando incidencias...")
        ahora = datetime.now(timezone.utc)
        n_inc = generar_incidencias_demo(db, rng, sels, ahora, n=70)
        print(f"[seed] {n_inc} incidencias generadas")

        # ----- Paquetes con cadena de custodia (30) -----
        print("[seed] Generando paquetes con cadena de custodia...")
        n_pkg = generar_paquetes_demo(db, rng, caels, ahora, n=30)
        print(f"[seed] {n_pkg} paquetes con cadena de custodia")

        # Resumen final
        n_inc_crit = db.execute(
            text("SELECT COUNT(*) FROM incidencia WHERE prioridad='CRITICA' AND estado<>'RESUELTA'")
        ).scalar()
        print(f"[seed] Listo. Incidencias críticas abiertas: {n_inc_crit}")
        print("[seed] Credenciales demo:")
        print("       admin:  folio=ADMIN-IEEPCNL   pass=admin2026")
        print("       central:folio=CENTRAL-001     pass=central2026")
        print("       SEL:    folio=SEL-D01         pass=sel2026")
        print("       CAEL:   folio=CAEL-D01Z02A031 pass=demo2026")

    finally:
        db.close()


if __name__ == "__main__":
    sembrar()
