-- IEEPCNLink — Schema de seguimiento operativo de la Jornada Electoral
-- PostgreSQL 14+

SET client_encoding = 'UTF8';

-- Enumeraciones de dominio

DO $$ BEGIN
  CREATE TYPE rol_usuario AS ENUM ('CAEL', 'SEL', 'CENTRAL', 'ADMIN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE fase_casilla AS ENUM (
    'PREPARACION', 'INSTALADA', 'VOTACION', 'CIERRE',
    'ESCRUTINIO', 'INTEGRACION', 'TRASLADO', 'RECIBIDA'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE estado_incidencia AS ENUM (
    'REPORTADA', 'CLASIFICADA', 'ASIGNADA',
    'EN_ATENCION', 'RESUELTA', 'ESCALADA'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE prioridad_inc AS ENUM ('BAJA', 'MEDIA', 'ALTA', 'CRITICA');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE tipo_evento_cadena AS ENUM (
    'INTEGRACION', 'SALIDA', 'EN_RUTA', 'RECEPCION', 'ENTREGA_FINAL'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- usuario: CAEL, SEL, Supervisión Central, Admin

CREATE TABLE IF NOT EXISTS usuario (
  id                       SERIAL PRIMARY KEY,
  folio                    VARCHAR(32)  UNIQUE NOT NULL,
  nombre                   VARCHAR(160) NOT NULL,
  rol                      rol_usuario  NOT NULL,
  zona                     VARCHAR(64),
  telefono                 VARCHAR(20),
  password_hash            VARCHAR(255) NOT NULL,
  activo                   BOOLEAN      NOT NULL DEFAULT TRUE,
  -- Marca al CAEL como disponible para apoyar otra ARE/ZORE; lo consulta el
  -- SEL/Central cuando una casilla necesita reasignación operativa.
  disponible_para_apoyo    BOOLEAN      NOT NULL DEFAULT FALSE,
  disponibilidad_ts        TIMESTAMPTZ,
  created_at               TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usuario_rol ON usuario(rol);

-- casilla: refleja la base oficial IEEPCNL (icpbasededatos.csv)
-- + campos operativos (fase, ARE asignada, ZORE, coordenadas)

CREATE TABLE IF NOT EXISTS casilla (
  id                SERIAL PRIMARY KEY,
  seccion           INTEGER       NOT NULL,
  tipo              VARCHAR(16)   NOT NULL,
  municipio         VARCHAR(120)  NOT NULL,
  distrito          VARCHAR(8)    NOT NULL,
  tipo_seccion      VARCHAR(16),
  urna_electronica  BOOLEAN       NOT NULL DEFAULT FALSE,
  domicilio         TEXT,
  ubicacion         VARCHAR(255),
  tipo_domicilio    VARCHAR(64),
  lat               NUMERIC(10,7),
  lng               NUMERIC(10,7),
  fase              fase_casilla  NOT NULL DEFAULT 'PREPARACION',
  are_id            INTEGER       REFERENCES usuario(id) ON DELETE SET NULL,
  zore              VARCHAR(16),
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  CONSTRAINT casilla_unica UNIQUE (seccion, tipo)
);

CREATE INDEX IF NOT EXISTS idx_casilla_municipio ON casilla(municipio);
CREATE INDEX IF NOT EXISTS idx_casilla_distrito  ON casilla(distrito);
CREATE INDEX IF NOT EXISTS idx_casilla_fase      ON casilla(fase);
CREATE INDEX IF NOT EXISTS idx_casilla_are       ON casilla(are_id);
CREATE INDEX IF NOT EXISTS idx_casilla_geo       ON casilla(lat, lng);

-- incidencia: el corazón del sistema

CREATE TABLE IF NOT EXISTS incidencia (
  id              SERIAL PRIMARY KEY,
  casilla_id      INTEGER         NOT NULL REFERENCES casilla(id),
  reportada_por   INTEGER         REFERENCES usuario(id) ON DELETE SET NULL,
  asignada_a      INTEGER         REFERENCES usuario(id) ON DELETE SET NULL,
  texto           TEXT            NOT NULL,
  categoria       VARCHAR(32),
  subcategoria    VARCHAR(80),
  prioridad       prioridad_inc   NOT NULL DEFAULT 'MEDIA',
  estado          estado_incidencia NOT NULL DEFAULT 'REPORTADA',
  sugerencia      TEXT,
  lat             NUMERIC(10,7),
  lng             NUMERIC(10,7),
  ts              TIMESTAMPTZ     NOT NULL DEFAULT NOW(),
  resolved_at     TIMESTAMPTZ,
  metadata        JSONB
);

CREATE INDEX IF NOT EXISTS idx_inc_casilla    ON incidencia(casilla_id);
CREATE INDEX IF NOT EXISTS idx_inc_estado     ON incidencia(estado);
CREATE INDEX IF NOT EXISTS idx_inc_prioridad  ON incidencia(prioridad);
CREATE INDEX IF NOT EXISTS idx_inc_ts         ON incidencia(ts DESC);
CREATE INDEX IF NOT EXISTS idx_inc_categoria  ON incidencia(categoria);

-- evidencia: fotos, audios, documentos adjuntos a incidencias

CREATE TABLE IF NOT EXISTS evidencia (
  id            SERIAL PRIMARY KEY,
  incidencia_id INTEGER     NOT NULL REFERENCES incidencia(id) ON DELETE CASCADE,
  tipo          VARCHAR(16) NOT NULL,
  url           TEXT        NOT NULL,
  mime          VARCHAR(64),
  ts            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_evid_incidencia ON evidencia(incidencia_id);

-- paquete: paquete electoral, una vez integrado

CREATE TABLE IF NOT EXISTS paquete (
  id              SERIAL PRIMARY KEY,
  casilla_id      INTEGER       NOT NULL REFERENCES casilla(id),
  folio           VARCHAR(64)   UNIQUE NOT NULL,
  responsable_id  INTEGER       REFERENCES usuario(id),
  destino         VARCHAR(160),
  estado          VARCHAR(32)   NOT NULL DEFAULT 'PENDIENTE',
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_paq_casilla ON paquete(casilla_id);
CREATE INDEX IF NOT EXISTS idx_paq_estado  ON paquete(estado);

-- evento_cadena: bitácora auditable de cadena de custodia

CREATE TABLE IF NOT EXISTS evento_cadena (
  id            SERIAL PRIMARY KEY,
  paquete_id    INTEGER             NOT NULL REFERENCES paquete(id) ON DELETE CASCADE,
  tipo          tipo_evento_cadena  NOT NULL,
  responsable   VARCHAR(160),
  ts            TIMESTAMPTZ         NOT NULL DEFAULT NOW(),
  lat           NUMERIC(10,7),
  lng           NUMERIC(10,7),
  foto_url      TEXT,
  observaciones TEXT
);

CREATE INDEX IF NOT EXISTS idx_evcad_paq ON evento_cadena(paquete_id);
CREATE INDEX IF NOT EXISTS idx_evcad_ts  ON evento_cadena(ts);

-- log_fase: bitácora de transiciones de fase de cada casilla

CREATE TABLE IF NOT EXISTS log_fase (
  id              SERIAL PRIMARY KEY,
  casilla_id      INTEGER       NOT NULL REFERENCES casilla(id) ON DELETE CASCADE,
  fase_anterior   fase_casilla,
  fase_nueva      fase_casilla  NOT NULL,
  usuario_id      INTEGER       REFERENCES usuario(id),
  ts              TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  observaciones   TEXT
);

CREATE INDEX IF NOT EXISTS idx_logfase_casilla ON log_fase(casilla_id);
CREATE INDEX IF NOT EXISTS idx_logfase_ts      ON log_fase(ts DESC);

-- Vista agregada para el dashboard central

CREATE OR REPLACE VIEW v_dashboard_stats AS
SELECT
  (SELECT COUNT(*) FROM casilla)                                          AS casillas_total,
  (SELECT COUNT(*) FROM casilla WHERE fase = 'PREPARACION')               AS casillas_preparacion,
  (SELECT COUNT(*) FROM casilla WHERE fase = 'INSTALADA')                 AS casillas_instaladas,
  (SELECT COUNT(*) FROM casilla WHERE fase = 'VOTACION')                  AS casillas_votacion,
  (SELECT COUNT(*) FROM casilla WHERE fase = 'CIERRE')                    AS casillas_cierre,
  (SELECT COUNT(*) FROM casilla WHERE fase = 'ESCRUTINIO')                AS casillas_escrutinio,
  (SELECT COUNT(*) FROM casilla WHERE fase = 'INTEGRACION')               AS casillas_integracion,
  (SELECT COUNT(*) FROM casilla WHERE fase = 'TRASLADO')                  AS casillas_traslado,
  (SELECT COUNT(*) FROM casilla WHERE fase = 'RECIBIDA')                  AS casillas_recibidas,
  (SELECT COUNT(*) FROM incidencia WHERE estado <> 'RESUELTA')            AS incidencias_abiertas,
  (SELECT COUNT(*) FROM incidencia WHERE prioridad = 'CRITICA'
                                     AND estado <> 'RESUELTA')            AS incidencias_criticas,
  (SELECT COUNT(*) FROM incidencia WHERE estado = 'RESUELTA')             AS incidencias_resueltas,
  (SELECT COUNT(*) FROM paquete WHERE estado = 'RECIBIDO')                AS paquetes_recibidos,
  (SELECT COUNT(*) FROM paquete WHERE estado = 'EN_TRASLADO')             AS paquetes_en_traslado,
  (SELECT COUNT(*) FROM paquete WHERE estado = 'PENDIENTE')               AS paquetes_pendientes;
