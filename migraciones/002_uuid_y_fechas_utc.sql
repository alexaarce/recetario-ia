-- 002: ids UUID y fechas en UTC con CHECK en todas las tablas de datos (convención de docs/DATA-MODEL.md).
-- Generado; no se edita a mano una vez aplicado. Cambios:
-- - recetas y productos: el id pasa a UUID; el id de antes (slug) queda en la columna «slug», única.
-- - compras y cocinadas: el id de 12 caracteres pasa a UUID.
-- - Todas las tablas de datos: CHECK de que «id» tiene forma de UUID.
-- - receta_id y producto_id apuntan al UUID nuevo, también en el plan, el chat, las favoritas y «Cómo me salió».
-- - Fechas de eventos (versiones, fotos, cocinadas, chat, ejecuciones de IA, importada): UTC sin milisegundos, con CHECK.
-- El UUID se calcula con la función uuid_de(clase, id antiguo) que registra src/base/migraciones.ts
-- (UUID v5, src/base/uuids.ts): el mismo id antiguo da siempre el mismo UUID.
-- SQLite no cambia restricciones con ALTER: cada tabla se rehace (tabla_nuevo → copia → borrar la vieja → renombrar).

CREATE TABLE recetas_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  slug TEXT NOT NULL,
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
  importada TEXT CHECK (importada IS NULL OR importada GLOB '????-??-??T??:??:??Z'),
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

CREATE TABLE productos_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  slug TEXT NOT NULL,
  nombre TEXT NOT NULL,
  categoria TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('siempre', 'tengo', 'acabo')),
  proteina_100g REAL,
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

CREATE TABLE receta_ingredientes_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  receta_id TEXT NOT NULL REFERENCES recetas_nuevo(id),
  orden INTEGER NOT NULL,
  grupo TEXT,
  nombre TEXT NOT NULL,
  gramos REAL,
  gramos_aprox INTEGER NOT NULL DEFAULT 0 CHECK (gramos_aprox IN (0, 1)),
  ml INTEGER NOT NULL DEFAULT 0 CHECK (ml IN (0, 1)),
  medida TEXT,
  opcional INTEGER NOT NULL DEFAULT 0 CHECK (opcional IN (0, 1)),
  producto_id TEXT REFERENCES productos_nuevo(id),
  producto_nombre TEXT,
  alimento TEXT,
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE receta_pasos_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  receta_id TEXT NOT NULL REFERENCES recetas_nuevo(id),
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

CREATE TABLE receta_versiones_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  receta_id TEXT NOT NULL REFERENCES recetas_nuevo(id),
  version INTEGER NOT NULL,
  fecha TEXT CHECK (fecha IS NULL OR fecha GLOB '????-??-??T??:??:??Z'),
  cambio TEXT,
  receta TEXT NOT NULL CHECK (json_valid(receta)),
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE receta_fotos_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  receta_id TEXT NOT NULL REFERENCES recetas_nuevo(id),
  orden INTEGER NOT NULL,
  archivo TEXT NOT NULL,
  ruta TEXT NOT NULL,
  bytes INTEGER,
  sha256 TEXT,
  portada INTEGER NOT NULL DEFAULT 0 CHECK (portada IN (0, 1)),
  es_captura INTEGER NOT NULL DEFAULT 0 CHECK (es_captura IN (0, 1)),
  fecha TEXT CHECK (fecha IS NULL OR fecha GLOB '????-??-??T??:??:??Z'),
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE plan_comidas_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  fecha TEXT NOT NULL CHECK (fecha GLOB '????-??-??'),
  momento TEXT NOT NULL,
  receta_id TEXT NOT NULL,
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

CREATE TABLE compras_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  orden INTEGER NOT NULL,
  nombre TEXT NOT NULL,
  categoria TEXT NOT NULL,
  producto_id TEXT REFERENCES productos_nuevo(id),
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

CREATE TABLE cocinadas_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  usuario TEXT NOT NULL,
  receta_id TEXT NOT NULL,
  version INTEGER,
  fecha TEXT NOT NULL CHECK (fecha GLOB '????-??-??T??:??:??Z'),
  escala REAL,
  estrellas INTEGER,
  chips TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(chips)),
  cambie TEXT,
  salio TEXT,
  proxima TEXT,
  foto TEXT,
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE favoritas_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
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

CREATE TABLE chat_mensajes_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  usuario TEXT NOT NULL,
  receta_id TEXT NOT NULL,
  orden INTEGER NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('yo', 'chef')),
  texto TEXT NOT NULL,
  hipotesis TEXT,
  propuesta TEXT CHECK (propuesta IS NULL OR json_valid(propuesta)),
  paso INTEGER,
  version INTEGER,
  fecha TEXT CHECK (fecha IS NULL OR fecha GLOB '????-??-??T??:??:??Z'),
  creado_en TEXT NOT NULL CHECK (creado_en GLOB '????-??-??T??:??:??Z'),
  creado_por TEXT NOT NULL,
  actualizado_en TEXT NOT NULL CHECK (actualizado_en GLOB '????-??-??T??:??:??Z'),
  actualizado_por TEXT NOT NULL,
  borrado_en TEXT CHECK (borrado_en IS NULL OR borrado_en GLOB '????-??-??T??:??:??Z'),
  procedencia TEXT NOT NULL,
  procedencia_ref TEXT
) STRICT;

CREATE TABLE ejecuciones_ia_nuevo (
  id TEXT PRIMARY KEY CHECK (id GLOB '????????-????-????-????-????????????'),
  para_que TEXT NOT NULL,
  proveedor TEXT,
  modelo TEXT,
  tokens_entrada INTEGER,
  tokens_salida INTEGER,
  coste_usd REAL,
  empezo_en TEXT NOT NULL CHECK (empezo_en GLOB '????-??-??T??:??:??Z'),
  termino_en TEXT NOT NULL CHECK (termino_en GLOB '????-??-??T??:??:??Z'),
  ms INTEGER,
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

INSERT INTO recetas_nuevo (id, slug, usuario, compartida_con, nombre, momento, momento_original, categoria, estado, estado_original, nota_estado, version, raciones, prep_min, coccion_min, dificultad, editada, resumen, importada, equipo, reglas, avisos, por_que, secciones, notas, historial, fuente, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT uuid_de('recetas', id), id, usuario, compartida_con, nombre, momento, momento_original, categoria, estado, estado_original, nota_estado, version, raciones, prep_min, coccion_min, dificultad, editada, resumen, strftime('%Y-%m-%dT%H:%M:%SZ', importada), equipo, reglas, avisos, por_que, secciones, notas, historial, fuente, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM recetas;

INSERT INTO productos_nuevo (id, slug, nombre, categoria, estado, proteina_100g, azucar_100g, g_cda, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT uuid_de('productos', id), id, nombre, categoria, estado, proteina_100g, azucar_100g, g_cda, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM productos;

INSERT INTO receta_ingredientes_nuevo (id, receta_id, orden, grupo, nombre, gramos, gramos_aprox, ml, medida, opcional, producto_id, producto_nombre, alimento, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT id, uuid_de('recetas', receta_id), orden, grupo, nombre, gramos, gramos_aprox, ml, medida, opcional, CASE WHEN producto_id IS NULL THEN NULL ELSE uuid_de('productos', producto_id) END, producto_nombre, alimento, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM receta_ingredientes;

INSERT INTO receta_pasos_nuevo (id, receta_id, orden, texto, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT id, uuid_de('recetas', receta_id), orden, texto, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM receta_pasos;

INSERT INTO receta_versiones_nuevo (id, receta_id, version, fecha, cambio, receta, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT id, uuid_de('recetas', receta_id), version, strftime('%Y-%m-%dT%H:%M:%SZ', fecha), cambio, receta, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM receta_versiones;

INSERT INTO receta_fotos_nuevo (id, receta_id, orden, archivo, ruta, bytes, sha256, portada, es_captura, fecha, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT id, uuid_de('recetas', receta_id), orden, archivo, ruta, bytes, sha256, portada, es_captura, strftime('%Y-%m-%dT%H:%M:%SZ', fecha), creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM receta_fotos;

INSERT INTO plan_comidas_nuevo (id, fecha, momento, receta_id, receta_nombre, escala, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT id, fecha, momento, uuid_de('recetas', receta_id), receta_nombre, escala, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM plan_comidas;

INSERT INTO compras_nuevo (id, orden, nombre, categoria, producto_id, para, tachado, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT uuid_de('compras', id), orden, nombre, categoria, CASE WHEN producto_id IS NULL THEN NULL ELSE uuid_de('productos', producto_id) END, para, tachado, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM compras;

INSERT INTO cocinadas_nuevo (id, usuario, receta_id, version, fecha, escala, estrellas, chips, cambie, salio, proxima, foto, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT uuid_de('cocinadas', id), usuario, uuid_de('recetas', receta_id), version, coalesce(strftime('%Y-%m-%dT%H:%M:%SZ', fecha), creado_en), escala, estrellas, chips, cambie, salio, proxima, foto, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM cocinadas;

INSERT INTO favoritas_nuevo (id, usuario, receta_id, orden, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT id, usuario, uuid_de('recetas', receta_id), orden, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM favoritas;

INSERT INTO chat_mensajes_nuevo (id, usuario, receta_id, orden, rol, texto, hipotesis, propuesta, paso, version, fecha, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT id, usuario, uuid_de('recetas', receta_id), orden, rol, texto, hipotesis, propuesta, paso, version, strftime('%Y-%m-%dT%H:%M:%SZ', fecha), creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM chat_mensajes;

INSERT INTO ejecuciones_ia_nuevo (id, para_que, proveedor, modelo, tokens_entrada, tokens_salida, coste_usd, empezo_en, termino_en, ms, ok, motivo, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref)
  SELECT id, para_que, proveedor, modelo, tokens_entrada, tokens_salida, coste_usd, coalesce(strftime('%Y-%m-%dT%H:%M:%SZ', empezo_en), creado_en), coalesce(strftime('%Y-%m-%dT%H:%M:%SZ', termino_en), creado_en), ms, ok, motivo, creado_en, creado_por, actualizado_en, actualizado_por, borrado_en, procedencia, procedencia_ref FROM ejecuciones_ia;

DROP TABLE ejecuciones_ia;
DROP TABLE chat_mensajes;
DROP TABLE favoritas;
DROP TABLE cocinadas;
DROP TABLE compras;
DROP TABLE plan_comidas;
DROP TABLE receta_fotos;
DROP TABLE receta_versiones;
DROP TABLE receta_pasos;
DROP TABLE receta_ingredientes;
DROP TABLE productos;
DROP TABLE recetas;

ALTER TABLE recetas_nuevo RENAME TO recetas;
ALTER TABLE productos_nuevo RENAME TO productos;
ALTER TABLE receta_ingredientes_nuevo RENAME TO receta_ingredientes;
ALTER TABLE receta_pasos_nuevo RENAME TO receta_pasos;
ALTER TABLE receta_versiones_nuevo RENAME TO receta_versiones;
ALTER TABLE receta_fotos_nuevo RENAME TO receta_fotos;
ALTER TABLE plan_comidas_nuevo RENAME TO plan_comidas;
ALTER TABLE compras_nuevo RENAME TO compras;
ALTER TABLE cocinadas_nuevo RENAME TO cocinadas;
ALTER TABLE favoritas_nuevo RENAME TO favoritas;
ALTER TABLE chat_mensajes_nuevo RENAME TO chat_mensajes;
ALTER TABLE ejecuciones_ia_nuevo RENAME TO ejecuciones_ia;

CREATE UNIQUE INDEX recetas_slug ON recetas (slug);
CREATE UNIQUE INDEX productos_slug ON productos (slug);
CREATE UNIQUE INDEX receta_ingredientes_orden ON receta_ingredientes (receta_id, orden) WHERE borrado_en IS NULL;
CREATE UNIQUE INDEX receta_pasos_orden ON receta_pasos (receta_id, orden) WHERE borrado_en IS NULL;
CREATE UNIQUE INDEX plan_comidas_hueco ON plan_comidas (fecha, momento) WHERE borrado_en IS NULL;
CREATE UNIQUE INDEX favoritas_una ON favoritas (usuario, receta_id) WHERE borrado_en IS NULL;
