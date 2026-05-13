"""
Clasificador semiautomático de incidencias electorales.

Combina dos capas:
  1) Reglas determinísticas por palabras clave (rápidas, explicables).
  2) Naive Bayes entrenado al arranque con un corpus sintético de
     descripciones reales-like de la Jornada Electoral.

Devuelve: categoría, prioridad y sugerencia operativa.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Iterable

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import Pipeline


CATEGORIAS = [
    "VIOLENCIA", "ROBO", "SUSPENSION", "PAQUETE",
    "NO_INSTALACION", "FUNCIONARIADO", "IMPEDIMENTO_VOTO",
    "RECEPCION_ILEGAL", "CIERRE_FUERA_TIEMPO",
    "PROBLEMA_ESCRUTINIO", "PROPAGANDA", "COMPRA_VOTOS", "OTRO",
]

# Reglas: palabras clave por categoría. Si dispara una regla, ese es el resultado.
REGLAS: list[tuple[str, list[str]]] = [
    ("VIOLENCIA",          ["violencia", "amenaza", "agresión", "agresion", "arma", "armado", "disparos", "balazos", "riña", "pleito", "golpear"]),
    ("ROBO",               ["robo", "robaron", "asalto", "asaltan", "daño", "daño material", "vandalismo", "rompieron", "saqueo", "saquearon"]),
    ("SUSPENSION",         ["suspensión", "suspension", "suspendida", "suspendieron", "cancelada", "evacuación", "evacuar"]),
    ("PAQUETE",            ["paquete", "boleta", "boletas", "urna", "material electoral", "actas", "faltan boletas", "no llegó el material"]),
    ("NO_INSTALACION",     ["no se instaló", "no se instalo", "no abrió", "no abrio", "no abrieron", "no pudimos instalar", "local cerrado", "no se ubicó"]),
    ("FUNCIONARIADO",      ["funcionario", "funcionaria", "no llegó", "no llego", "abandonó", "abandono", "ausente", "falta personal", "incompleta"]),
    ("IMPEDIMENTO_VOTO",   ["no me dejan votar", "impidieron", "impide", "rechazaron credencial", "no me permitieron", "acarreo"]),
    ("RECEPCION_ILEGAL",   ["sin credencial", "fuera de lista", "no aparece en lista", "votó dos veces", "doble voto", "voto múltiple"]),
    ("CIERRE_FUERA_TIEMPO",["cerraron antes", "cierre temprano", "cierre tardío", "cerraron tarde", "siguen votando"]),
    ("PROBLEMA_ESCRUTINIO",["escrutinio", "conteo", "actas erróneas", "discrepancia", "no cuadra"]),
    ("PROPAGANDA",         ["propaganda", "campaña", "playera", "gorra del partido", "información falsa", "fake news"]),
    ("COMPRA_VOTOS",       ["compra de votos", "compraron", "dinero por voto", "despensa", "tarjeta", "coacción", "coaccion"]),
]

# Prioridad por categoría (CRITICA, ALTA, MEDIA, BAJA).
PRIORIDAD_BASE: dict[str, str] = {
    "VIOLENCIA":           "CRITICA",
    "ROBO":                "CRITICA",
    "SUSPENSION":          "CRITICA",
    "PAQUETE":             "ALTA",
    "NO_INSTALACION":      "ALTA",
    "FUNCIONARIADO":       "MEDIA",
    "IMPEDIMENTO_VOTO":    "ALTA",
    "RECEPCION_ILEGAL":    "ALTA",
    "CIERRE_FUERA_TIEMPO": "MEDIA",
    "PROBLEMA_ESCRUTINIO": "MEDIA",
    "PROPAGANDA":          "BAJA",
    "COMPRA_VOTOS":        "ALTA",
    "OTRO":                "MEDIA",
}

# Sugerencias operativas por categoría.
SUGERENCIAS: dict[str, str] = {
    "VIOLENCIA":           "Notificar inmediatamente a Coordinación Central y enlace C5. No exponer al funcionariado. Evaluar suspensión temporal.",
    "ROBO":                "Documentar fotográficamente. Activar protocolo de cadena de custodia. Avisar a CME y Coordinación Central.",
    "SUSPENSION":          "Registrar causa exacta y hora. Coordinación Central decide reanudación o cierre definitivo.",
    "PAQUETE":             "Levantar acta de hechos. Verificar material faltante contra inventario. Solicitar reposición a CME.",
    "NO_INSTALACION":      "Confirmar dirección y disponibilidad del local. Escalar al SEL para reubicación o nombramiento emergente.",
    "FUNCIONARIADO":       "Verificar la lista de funcionariado tomado en sorteo. Buscar sustitución entre suplentes o votantes formados.",
    "IMPEDIMENTO_VOTO":    "Validar credencial contra Lista Nominal. Si está vigente y en lista, garantizar el voto. Documentar a quien impide.",
    "RECEPCION_ILEGAL":    "Suspender recepción del voto observado. Registrar hechos en acta. Notificar al SEL.",
    "CIERRE_FUERA_TIEMPO": "Documentar hora exacta y causa. Si hay personas formadas a las 18:00, garantizar su voto.",
    "PROBLEMA_ESCRUTINIO": "Realizar recuento si la diferencia entre primer y segundo lugar es menor al 1%. Acta circunstanciada.",
    "PROPAGANDA":          "Solicitar retiro de propaganda. Documentar fotográficamente. Reportar a Coordinación IEEPCNL.",
    "COMPRA_VOTOS":        "Documentar sin exposición personal. Reportar a Fiscalía Electoral. Solicitar presencia de seguridad.",
    "OTRO":                "Documentar con detalle. Mantener al SEL informado. Esperar canalización por nivel de riesgo.",
}


_NORM_RX = re.compile(r"[^a-záéíóúüñ\s]", re.IGNORECASE)


def _norm(s: str) -> str:
    return _NORM_RX.sub(" ", (s or "").lower())


def _aplicar_reglas(texto: str) -> str | None:
    t = _norm(texto)
    for cat, palabras in REGLAS:
        for p in palabras:
            if _norm(p) in t:
                return cat
    return None


# Corpus sintético para Naive Bayes
# Cada entrada: (descripción, categoría). Lenguaje natural operativo.

_CORPUS: list[tuple[str, str]] = [
    # VIOLENCIA
    ("Una persona armada está afuera de la casilla intimidando votantes", "VIOLENCIA"),
    ("Riña entre representantes de partidos dentro de la casilla", "VIOLENCIA"),
    ("Grupo de personas amenaza al funcionariado de mesa", "VIOLENCIA"),
    ("Se escucharon disparos en la cuadra cercana", "VIOLENCIA"),
    # ROBO
    ("Se llevaron una urna durante la votación", "ROBO"),
    ("Robaron boletas del paquete antes de iniciar la jornada", "ROBO"),
    ("Vandalismo a la mampara, daño material visible", "ROBO"),
    ("Rompieron el sello de seguridad del paquete", "ROBO"),
    # SUSPENSION
    ("Se suspendió la votación por amenaza de inundación", "SUSPENSION"),
    ("Suspendieron la jornada por riesgo de violencia", "SUSPENSION"),
    ("La casilla fue evacuada por fuga de gas", "SUSPENSION"),
    # PAQUETE
    ("Faltan 50 boletas en el paquete recibido", "PAQUETE"),
    ("No llegó el material electoral a la casilla", "PAQUETE"),
    ("El paquete viene incompleto, falta acta de jornada", "PAQUETE"),
    ("Urna dañada al desempacar el material", "PAQUETE"),
    # NO_INSTALACION
    ("No se pudo instalar la casilla porque el local está cerrado", "NO_INSTALACION"),
    ("No ubicamos el domicilio asignado en la sección", "NO_INSTALACION"),
    ("La casilla no abrió por falta de espacio adecuado", "NO_INSTALACION"),
    # FUNCIONARIADO
    ("Solo llegó la presidenta, faltan secretarías y escrutaduría", "FUNCIONARIADO"),
    ("El secretario uno abandonó la mesa a las 11", "FUNCIONARIADO"),
    ("Personal de mesa incompleto, requerimos suplentes", "FUNCIONARIADO"),
    ("Funcionaria ausente por enfermedad sin previo aviso", "FUNCIONARIADO"),
    # IMPEDIMENTO_VOTO
    ("Una persona dice que le impiden votar pese a tener credencial", "IMPEDIMENTO_VOTO"),
    ("Rechazaron una credencial válida del votante", "IMPEDIMENTO_VOTO"),
    ("Hay acarreo organizado afuera de la casilla", "IMPEDIMENTO_VOTO"),
    # RECEPCION_ILEGAL
    ("Permitieron votar a alguien sin credencial", "RECEPCION_ILEGAL"),
    ("Persona votó dos veces y nadie lo detuvo", "RECEPCION_ILEGAL"),
    ("Recibieron voto de alguien que no aparece en la lista nominal", "RECEPCION_ILEGAL"),
    # CIERRE_FUERA_TIEMPO
    ("La casilla cerró antes de las seis con gente formada", "CIERRE_FUERA_TIEMPO"),
    ("Siguen votando pasadas las nueve de la noche", "CIERRE_FUERA_TIEMPO"),
    ("Cierre temprano sin justificación", "CIERRE_FUERA_TIEMPO"),
    # PROBLEMA_ESCRUTINIO
    ("Las actas no cuadran con el total de boletas", "PROBLEMA_ESCRUTINIO"),
    ("Diferencia importante entre el conteo y los votos sacados de la urna", "PROBLEMA_ESCRUTINIO"),
    ("Funcionarios no se ponen de acuerdo en el escrutinio", "PROBLEMA_ESCRUTINIO"),
    # PROPAGANDA
    ("Hay propaganda de un partido pegada en la entrada", "PROPAGANDA"),
    ("Personas con playera del partido están repartiendo volantes", "PROPAGANDA"),
    ("Información falsa circulando en redes sobre cierre de casillas", "PROPAGANDA"),
    # COMPRA_VOTOS
    ("Están entregando despensas a cambio del voto", "COMPRA_VOTOS"),
    ("Se vio entrega de dinero en la fila de votantes", "COMPRA_VOTOS"),
    ("Sanitario organizado: vehículos llevan personas a votar y luego se las llevan", "COMPRA_VOTOS"),
    ("Coacción de votantes por parte de operadores", "COMPRA_VOTOS"),
    # OTRO
    ("Hace mucho calor y los votantes piden agua", "OTRO"),
    ("Se fue la luz pero seguimos con linternas", "OTRO"),
    ("Pequeño retraso por trámite del primer votante", "OTRO"),
]


@dataclass
class Clasificacion:
    categoria: str
    prioridad: str
    sugerencia: str
    confianza: float

    def to_dict(self) -> dict:
        return {
            "categoria": self.categoria,
            "prioridad": self.prioridad,
            "sugerencia": self.sugerencia,
            "confianza": round(self.confianza, 3),
        }


class _ModeloHibrido:
    def __init__(self) -> None:
        textos = [t for t, _ in _CORPUS]
        labels = [c for _, c in _CORPUS]
        self.pipe: Pipeline = Pipeline([
            ("tfidf", TfidfVectorizer(
                ngram_range=(1, 2), min_df=1, lowercase=True,
                strip_accents="unicode",
            )),
            ("nb", MultinomialNB(alpha=0.3)),
        ])
        self.pipe.fit(textos, labels)

    def predecir(self, texto: str) -> Clasificacion:
        regla = _aplicar_reglas(texto)
        if regla:
            cat = regla
            confianza = 0.95  # certeza alta por regla explícita
        else:
            probs = self.pipe.predict_proba([texto])[0]
            idx = probs.argmax()
            cat = self.pipe.classes_[idx]
            confianza = float(probs[idx])
            if confianza < 0.30:
                cat = "OTRO"
        return Clasificacion(
            categoria=cat,
            prioridad=PRIORIDAD_BASE.get(cat, "MEDIA"),
            sugerencia=SUGERENCIAS.get(cat, SUGERENCIAS["OTRO"]),
            confianza=confianza,
        )


_modelo: _ModeloHibrido | None = None


def clasificar(texto: str) -> Clasificacion:
    """Punto de entrada público. Carga el modelo lazy en el primer uso."""
    global _modelo
    if _modelo is None:
        _modelo = _ModeloHibrido()
    return _modelo.predecir(texto)
