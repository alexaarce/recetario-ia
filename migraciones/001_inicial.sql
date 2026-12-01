-- Base del Recetario (datos/recetario.db). Modelo de datos común, versión 2.1: secciones 2.1, 2.8 y 3.8.
-- Toda tabla de negocio lleva los campos fijos: id, creado_en, creado_por, actualizado_en, actualizado_por,
-- borrado_en (papelera: la fila no se borra), procedencia y procedencia_ref. Momentos en UTC: 2026-11-26T10:30:00Z.
-- Las listas que solo se leen enteras (equipo, avisos, chips…) van como JSON en una columna.

CREATE TABLE recetas (
  id TEXT PRIMARY KEY,                       -- el slug de siempre; nunca se reutiliza
  usuario TEXT NOT NULL,
  compartida_con TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(compartida_con)),
  nombre TEXT NOT NULL,
  momento TEXT,
  momento_original TEXT,
  categoria TEXT,
  estado TEXT,
  estado_original TEXT,
  nota_estado TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  raciones REAL,
  prep_min REAL,
  coccion_min REAL,
  dificultad INTEGER,
  editada INTEGER NOT NULL DEFAULT 0 CHECK (editada IN (0, 1)),
  resumen TEXT,
  importada TEXT,
  equipo TEXT CHECK (equipo IS NULL OR json_valid(equipo)),
  reglas TEXT CHECK (reglas IS NULL OR json_valid(reglas)),
  avisos TEXT CHECK (avisos IS NULL OR json_valid(avisos)),
  por_que TEXT CHECK (por_que IS NULL OR json_valid(por_que)),
  secciones TEXT CHECK (secciones IS NULL OR json_valid(secciones)),
  notas TEXT CHECK (notas IS NULL OR json_valid(notas)),
  historial TEXT CHECK (historial IS NULL OR json_valid(historial)),
  fuente TEXT CHECK (fuente IS NULL OR json_valid(fuente)),
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE productos (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  categoria TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('siempre', 'tengo', 'acabo')),
  proteina_100g REAL,                        -- la etiqueta propia, si la hay
  azucar_100g REAL,
  g_cda REAL,
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE receta_ingredientes (
  id TEXT PRIMARY KEY,
  receta_id TEXT NOT NULL REFERENCES recetas(id),
  orden INTEGER NOT NULL,
  grupo TEXT,
  nombre TEXT NOT NULL,
  gramos REAL,
  gramos_aprox INTEGER NOT NULL DEFAULT 0 CHECK (gramos_aprox IN (0, 1)),
  ml INTEGER NOT NULL DEFAULT 0 CHECK (ml IN (0, 1)),
  medida TEXT,
  opcional INTEGER NOT NULL DEFAULT 0 CHECK (opcional IN (0, 1)),
  producto_id TEXT REFERENCES productos(id), -- vacío si no está en la despensa
  producto_nombre TEXT,
  alimento TEXT,                             -- clave de la tabla de nutrición (sigue en config/)
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;
CREATE UNIQUE INDEX receta_ingredientes_orden ON receta_ingredientes (receta_id, orden) WHERE borrado_en IS NULL;

CREATE TABLE receta_pasos (
  id TEXT PRIMARY KEY,
  receta_id TEXT NOT NULL REFERENCES recetas(id),
  orden INTEGER NOT NULL,
  texto TEXT NOT NULL,
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;
CREATE UNIQUE INDEX receta_pasos_orden ON receta_pasos (receta_id, orden) WHERE borrado_en IS NULL;

CREATE TABLE receta_versiones (
  id TEXT PRIMARY KEY,
  receta_id TEXT NOT NULL REFERENCES recetas(id),
  version INTEGER NOT NULL,
  fecha TEXT,
  cambio TEXT,
  receta TEXT NOT NULL CHECK (json_valid(receta)), -- foto de cómo era la receta
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE receta_fotos (
  id TEXT PRIMARY KEY,
  receta_id TEXT NOT NULL REFERENCES recetas(id),
  orden INTEGER NOT NULL,
  archivo TEXT NOT NULL,
  ruta TEXT NOT NULL,                        -- relativa a la carpeta de datos; el archivo sigue en su carpeta
  bytes INTEGER,                             -- vacío si el archivo no está
  sha256 TEXT,
  portada INTEGER NOT NULL DEFAULT 0 CHECK (portada IN (0, 1)),
  es_captura INTEGER NOT NULL DEFAULT 0 CHECK (es_captura IN (0, 1)),
  fecha TEXT,
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE plan_comidas (
  id TEXT PRIMARY KEY,
  fecha TEXT NOT NULL CHECK (fecha GLOB '????-??-??'),
  momento TEXT NOT NULL,
  receta_id TEXT NOT NULL,                   -- sin enlace obligatorio: el plan puede citar una receta que ya no está
  receta_nombre TEXT,
  escala REAL NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;
CREATE UNIQUE INDEX plan_comidas_hueco ON plan_comidas (fecha, momento) WHERE borrado_en IS NULL;

CREATE TABLE compras (
  id TEXT PRIMARY KEY,
  orden INTEGER NOT NULL,
  nombre TEXT NOT NULL,
  categoria TEXT NOT NULL,
  producto_id TEXT REFERENCES productos(id),
  para TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(para)),
  tachado INTEGER NOT NULL DEFAULT 0 CHECK (tachado IN (0, 1)),
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE cocinadas (
  id TEXT PRIMARY KEY,
  usuario TEXT NOT NULL,
  receta_id TEXT NOT NULL,
  version INTEGER,
  fecha TEXT NOT NULL,
  escala REAL,
  estrellas INTEGER,
  chips TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(chips)),
  cambie TEXT,
  salio TEXT,
  proxima TEXT,
  foto TEXT,                                 -- nombre del archivo de la foto de la receta
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE favoritas (
  id TEXT PRIMARY KEY,
  usuario TEXT NOT NULL,
  receta_id TEXT NOT NULL,
  orden INTEGER NOT NULL,
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;
CREATE UNIQUE INDEX favoritas_una ON favoritas (usuario, receta_id) WHERE borrado_en IS NULL;

CREATE TABLE chat_mensajes (
  id TEXT PRIMARY KEY,
  usuario TEXT NOT NULL,
  receta_id TEXT NOT NULL,
  orden INTEGER NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('yo', 'chef')),
  texto TEXT NOT NULL,
  hipotesis TEXT,
  propuesta TEXT CHECK (propuesta IS NULL OR json_valid(propuesta)),
  paso INTEGER,
  version INTEGER,
  fecha TEXT,
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE ejecuciones_ia (
  id TEXT PRIMARY KEY,
  para_que TEXT NOT NULL,
  proveedor TEXT,
  modelo TEXT,
  tokens_entrada INTEGER,
  tokens_salida INTEGER,
  coste_usd REAL,                            -- vacío con la suscripción
  empezo_en TEXT NOT NULL,
  termino_en TEXT NOT NULL,
  ms INTEGER,                                -- duración exacta (los momentos van sin milisegundos)
  ok INTEGER NOT NULL CHECK (ok IN (0, 1)),
  motivo TEXT,
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

-- Historial campo a campo (se llena cuando la app escriba en la base).
CREATE TABLE cambios (
  id INTEGER PRIMARY KEY,
  tabla TEXT NOT NULL,
  fila_id TEXT NOT NULL,
  campo TEXT NOT NULL,
  antes TEXT,
  despues TEXT,
  en TEXT NOT NULL CHECK (en GLOB '????-??-??T??:??:??Z'),
  por TEXT NOT NULL
) STRICT;
CREATE INDEX cambios_fila ON cambios (tabla, fila_id);

-- Ids que ya se dieron o se borraron y no se vuelven a usar, aunque no haya fila.
CREATE TABLE ids_usados (
  clase TEXT NOT NULL CHECK (clase IN ('recetas', 'productos')),
  id TEXT NOT NULL,
  PRIMARY KEY (clase, id)
) STRICT;
