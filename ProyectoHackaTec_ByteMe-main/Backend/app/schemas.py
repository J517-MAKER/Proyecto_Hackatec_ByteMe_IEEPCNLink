"""Schemas Pydantic v2 — contratos de entrada/salida del API."""
from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


# ---------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------

class LoginRequest(BaseModel):
    folio: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: "UsuarioOut"


# ---------------------------------------------------------------------
# Usuario
# ---------------------------------------------------------------------

class UsuarioBase(BaseModel):
    folio: str
    nombre: str
    rol: Literal["CAEL", "SEL", "CENTRAL", "ADMIN"]
    zona: Optional[str] = None
    telefono: Optional[str] = None


class UsuarioOut(UsuarioBase):
    model_config = ConfigDict(from_attributes=True)
    id: int
    activo: bool
    disponible_para_apoyo: bool = False
    disponibilidad_ts: Optional[datetime] = None


class DisponibilidadIn(BaseModel):
    disponible: bool


class UsuarioCreate(UsuarioBase):
    """Alta de usuario por ADMIN. La contraseña se hashea en el endpoint."""
    password: str = Field(..., min_length=4, max_length=128)
    activo: bool = True


class UsuarioUpdate(BaseModel):
    """Edición parcial. Cualquier campo omitido se deja igual."""
    nombre: Optional[str] = None
    rol: Optional[Literal["CAEL", "SEL", "CENTRAL", "ADMIN"]] = None
    zona: Optional[str] = None
    telefono: Optional[str] = None
    activo: Optional[bool] = None
    password: Optional[str] = Field(None, min_length=4, max_length=128)


class UsuarioAdminOut(UsuarioOut):
    """Versión enriquecida para tabla admin: cuenta de casillas asignadas."""
    casillas_asignadas: int = 0


# ---------------------------------------------------------------------
# Casilla
# ---------------------------------------------------------------------

Fase = Literal[
    "PREPARACION", "INSTALADA", "VOTACION", "CIERRE",
    "ESCRUTINIO", "INTEGRACION", "TRASLADO", "RECIBIDA",
]


class CasillaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    seccion: int
    tipo: str
    municipio: str
    distrito: str
    tipo_seccion: Optional[str]
    urna_electronica: bool
    domicilio: Optional[str]
    ubicacion: Optional[str]
    tipo_domicilio: Optional[str]
    lat: Optional[float]
    lng: Optional[float]
    fase: Fase
    are_id: Optional[int]
    zore: Optional[str]


class CasillaMapaOut(BaseModel):
    """Versión ligera optimizada para el mapa (sin domicilio largo)."""
    model_config = ConfigDict(from_attributes=True)

    id: int
    seccion: int
    tipo: str
    municipio: str
    ubicacion: Optional[str]
    lat: Optional[float]
    lng: Optional[float]
    fase: Fase


class CambioFaseIn(BaseModel):
    fase: Fase
    observaciones: Optional[str] = None


class CasillaCreate(BaseModel):
    """Alta de casilla por ADMIN. Si no se aportan lat/lng se calculan
    en el endpoint a partir del centroide del municipio."""
    seccion: int = Field(..., ge=1, le=99999)
    tipo: str = Field(..., min_length=1, max_length=16)
    municipio: str = Field(..., min_length=2, max_length=120)
    distrito: str = Field(..., min_length=1, max_length=8)
    tipo_seccion: Optional[str] = None
    urna_electronica: bool = False
    domicilio: Optional[str] = None
    ubicacion: Optional[str] = None
    tipo_domicilio: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    are_id: Optional[int] = None
    zore: Optional[str] = None


class CasillaUpdate(BaseModel):
    """Edición parcial de casilla. Sólo campos enviados se actualizan."""
    tipo: Optional[str] = Field(None, min_length=1, max_length=16)
    municipio: Optional[str] = Field(None, min_length=2, max_length=120)
    distrito: Optional[str] = None
    tipo_seccion: Optional[str] = None
    urna_electronica: Optional[bool] = None
    domicilio: Optional[str] = None
    ubicacion: Optional[str] = None
    tipo_domicilio: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    are_id: Optional[int] = None  # null para desasignar CAEL
    zore: Optional[str] = None
    fase: Optional[Fase] = None


# ---------------------------------------------------------------------
# Incidencia
# ---------------------------------------------------------------------

Prioridad = Literal["BAJA", "MEDIA", "ALTA", "CRITICA"]
EstadoInc = Literal[
    "REPORTADA", "CLASIFICADA", "ASIGNADA",
    "EN_ATENCION", "RESUELTA", "ESCALADA",
]


class IncidenciaIn(BaseModel):
    casilla_id: int
    texto: str = Field(..., min_length=3, max_length=2000)
    lat: Optional[float] = None
    lng: Optional[float] = None
    categoria_sugerida: Optional[str] = None
    foto_url: Optional[str] = None


class IncidenciaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    casilla_id: int
    reportada_por: Optional[int]
    asignada_a: Optional[int]
    texto: str
    categoria: Optional[str]
    subcategoria: Optional[str]
    prioridad: Prioridad
    estado: EstadoInc
    sugerencia: Optional[str]
    lat: Optional[float]
    lng: Optional[float]
    ts: datetime
    resolved_at: Optional[datetime]


class IncidenciaUpdate(BaseModel):
    estado: Optional[EstadoInc] = None
    asignada_a: Optional[int] = None
    sugerencia: Optional[str] = None


class ClasificacionIn(BaseModel):
    texto: str = Field(..., min_length=1, max_length=2000)


# ---------------------------------------------------------------------
# Paquete y cadena de custodia
# ---------------------------------------------------------------------

TipoEvento = Literal["INTEGRACION", "SALIDA", "EN_RUTA", "RECEPCION", "ENTREGA_FINAL"]


class PaqueteIn(BaseModel):
    casilla_id: int
    responsable_id: Optional[int] = None
    destino: Optional[str] = None


class EventoCadenaIn(BaseModel):
    tipo: TipoEvento
    responsable: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    foto_url: Optional[str] = None
    observaciones: Optional[str] = None


class EventoCadenaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    tipo: TipoEvento
    responsable: Optional[str]
    ts: datetime
    lat: Optional[float]
    lng: Optional[float]
    foto_url: Optional[str]
    observaciones: Optional[str]


class PaqueteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    casilla_id: int
    folio: str
    responsable_id: Optional[int]
    destino: Optional[str]
    estado: str
    created_at: datetime
    eventos: list[EventoCadenaOut] = []


# ---------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------

class DashboardStats(BaseModel):
    casillas_total: int
    casillas_preparacion: int
    casillas_instaladas: int
    casillas_votacion: int
    casillas_cierre: int
    casillas_escrutinio: int
    casillas_integracion: int
    casillas_traslado: int
    casillas_recibidas: int
    incidencias_abiertas: int
    incidencias_criticas: int
    incidencias_resueltas: int
    paquetes_recibidos: int
    paquetes_en_traslado: int
    paquetes_pendientes: int


TokenResponse.model_rebuild()
