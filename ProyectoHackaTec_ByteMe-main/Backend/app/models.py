"""ORM SQLAlchemy 2.x — refleja el schema de Database/init.sql."""
from datetime import datetime
from sqlalchemy import (
    Boolean, Column, DateTime, ForeignKey, Integer, Numeric, String, Text,
    UniqueConstraint, func,
)
from sqlalchemy.dialects.postgresql import ENUM, JSONB
from sqlalchemy.orm import relationship
from .database import Base


# Enums declarados con create_type=False: PostgreSQL ya los creó vía init.sql
RolUsuarioEnum = ENUM(
    "CAEL", "SEL", "CENTRAL", "ADMIN",
    name="rol_usuario", create_type=False,
)
FaseCasillaEnum = ENUM(
    "PREPARACION", "INSTALADA", "VOTACION", "CIERRE",
    "ESCRUTINIO", "INTEGRACION", "TRASLADO", "RECIBIDA",
    name="fase_casilla", create_type=False,
)
EstadoIncidenciaEnum = ENUM(
    "REPORTADA", "CLASIFICADA", "ASIGNADA",
    "EN_ATENCION", "RESUELTA", "ESCALADA",
    name="estado_incidencia", create_type=False,
)
PrioridadEnum = ENUM(
    "BAJA", "MEDIA", "ALTA", "CRITICA",
    name="prioridad_inc", create_type=False,
)
TipoEventoCadenaEnum = ENUM(
    "INTEGRACION", "SALIDA", "EN_RUTA", "RECEPCION", "ENTREGA_FINAL",
    name="tipo_evento_cadena", create_type=False,
)


class Usuario(Base):
    __tablename__ = "usuario"

    id = Column(Integer, primary_key=True)
    folio = Column(String(32), unique=True, nullable=False, index=True)
    nombre = Column(String(160), nullable=False)
    rol = Column(RolUsuarioEnum, nullable=False)
    zona = Column(String(64))
    telefono = Column(String(20))
    password_hash = Column(String(255), nullable=False)
    activo = Column(Boolean, nullable=False, default=True)
    disponible_para_apoyo = Column(Boolean, nullable=False, default=False)
    disponibilidad_ts = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    casillas = relationship("Casilla", back_populates="are", foreign_keys="Casilla.are_id")


class Casilla(Base):
    __tablename__ = "casilla"
    __table_args__ = (UniqueConstraint("seccion", "tipo", name="casilla_unica"),)

    id = Column(Integer, primary_key=True)
    seccion = Column(Integer, nullable=False, index=True)
    tipo = Column(String(16), nullable=False)
    municipio = Column(String(120), nullable=False, index=True)
    distrito = Column(String(8), nullable=False, index=True)
    tipo_seccion = Column(String(16))
    urna_electronica = Column(Boolean, nullable=False, default=False)
    domicilio = Column(Text)
    ubicacion = Column(String(255))
    tipo_domicilio = Column(String(64))
    lat = Column(Numeric(10, 7))
    lng = Column(Numeric(10, 7))
    fase = Column(FaseCasillaEnum, nullable=False, default="PREPARACION", index=True)
    are_id = Column(Integer, ForeignKey("usuario.id", ondelete="SET NULL"))
    zore = Column(String(16))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    are = relationship("Usuario", back_populates="casillas", foreign_keys=[are_id])
    incidencias = relationship("Incidencia", back_populates="casilla")
    paquetes = relationship("Paquete", back_populates="casilla")


class Incidencia(Base):
    __tablename__ = "incidencia"

    id = Column(Integer, primary_key=True)
    casilla_id = Column(Integer, ForeignKey("casilla.id"), nullable=False, index=True)
    reportada_por = Column(Integer, ForeignKey("usuario.id", ondelete="SET NULL"))
    asignada_a = Column(Integer, ForeignKey("usuario.id", ondelete="SET NULL"))
    texto = Column(Text, nullable=False)
    categoria = Column(String(32), index=True)
    subcategoria = Column(String(80))
    prioridad = Column(PrioridadEnum, nullable=False, default="MEDIA", index=True)
    estado = Column(EstadoIncidenciaEnum, nullable=False, default="REPORTADA", index=True)
    sugerencia = Column(Text)
    lat = Column(Numeric(10, 7))
    lng = Column(Numeric(10, 7))
    ts = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    resolved_at = Column(DateTime(timezone=True))
    inc_metadata = Column("metadata", JSONB)

    casilla = relationship("Casilla", back_populates="incidencias")
    reportante = relationship("Usuario", foreign_keys=[reportada_por])
    asignado = relationship("Usuario", foreign_keys=[asignada_a])
    evidencias = relationship("Evidencia", back_populates="incidencia", cascade="all, delete-orphan")


class Evidencia(Base):
    __tablename__ = "evidencia"

    id = Column(Integer, primary_key=True)
    incidencia_id = Column(Integer, ForeignKey("incidencia.id", ondelete="CASCADE"), nullable=False)
    tipo = Column(String(16), nullable=False)
    url = Column(Text, nullable=False)
    mime = Column(String(64))
    ts = Column(DateTime(timezone=True), server_default=func.now())

    incidencia = relationship("Incidencia", back_populates="evidencias")


class Paquete(Base):
    __tablename__ = "paquete"

    id = Column(Integer, primary_key=True)
    casilla_id = Column(Integer, ForeignKey("casilla.id"), nullable=False)
    folio = Column(String(64), unique=True, nullable=False)
    responsable_id = Column(Integer, ForeignKey("usuario.id"))
    destino = Column(String(160))
    estado = Column(String(32), nullable=False, default="PENDIENTE")
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    casilla = relationship("Casilla", back_populates="paquetes")
    eventos = relationship("EventoCadena", back_populates="paquete", cascade="all, delete-orphan",
                           order_by="EventoCadena.ts")


class EventoCadena(Base):
    __tablename__ = "evento_cadena"

    id = Column(Integer, primary_key=True)
    paquete_id = Column(Integer, ForeignKey("paquete.id", ondelete="CASCADE"), nullable=False)
    tipo = Column(TipoEventoCadenaEnum, nullable=False)
    responsable = Column(String(160))
    ts = Column(DateTime(timezone=True), server_default=func.now())
    lat = Column(Numeric(10, 7))
    lng = Column(Numeric(10, 7))
    foto_url = Column(Text)
    observaciones = Column(Text)

    paquete = relationship("Paquete", back_populates="eventos")


class LogFase(Base):
    __tablename__ = "log_fase"

    id = Column(Integer, primary_key=True)
    casilla_id = Column(Integer, ForeignKey("casilla.id", ondelete="CASCADE"), nullable=False)
    fase_anterior = Column(FaseCasillaEnum)
    fase_nueva = Column(FaseCasillaEnum, nullable=False)
    usuario_id = Column(Integer, ForeignKey("usuario.id"))
    ts = Column(DateTime(timezone=True), server_default=func.now())
    observaciones = Column(Text)
