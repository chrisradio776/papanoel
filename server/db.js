import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { RUTAS, hoy } from './config.js';

export const db = new DatabaseSync(path.join(RUTAS.data, 'db.sqlite'));
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS cartas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo TEXT UNIQUE NOT NULL,
  nombre TEXT NOT NULL,
  texto TEXT DEFAULT '',
  regalos TEXT DEFAULT '[]',
  modo TEXT,
  creada_en TEXT NOT NULL,
  estado TEXT NOT NULL,          -- esperando_padre | en_cola | generando | listo | enviado | revision_manual | descartada | vencida | error
  telefono TEXT,
  padre_escribio_en TEXT,
  guion TEXT,
  motivo TEXT,
  video TEXT,
  costo_estimado REAL DEFAULT 0,
  costo_detalle TEXT DEFAULT '{}',
  intentos INTEGER DEFAULT 0,
  error TEXT,
  generar_desde TEXT,            -- AAAA-MM-DD: si se pasó el límite diario
  video_listo_en TEXT,
  enviada_en TEXT,
  segundos_generacion REAL
);
CREATE INDEX IF NOT EXISTS ix_cartas_estado ON cartas(estado);
CREATE TABLE IF NOT EXISTS gastos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  proveedor TEXT NOT NULL, monto REAL NOT NULL, codigo TEXT, fecha TEXT NOT NULL, detalle TEXT
);
CREATE TABLE IF NOT EXISTS saldos (
  proveedor TEXT PRIMARY KEY, cargado REAL DEFAULT 0, real_informado REAL, actualizado_en TEXT
);
CREATE TABLE IF NOT EXISTS alertas (clave TEXT PRIMARY KEY, enviada_en TEXT);
CREATE TABLE IF NOT EXISTS telefonos (telefono TEXT PRIMARY KEY, acepto_bases_en TEXT);
CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT);
`);
for (const p of ['fal', 'elevenlabs', 'anthropic', 'whatsapp'])
  db.prepare('INSERT OR IGNORE INTO saldos (proveedor, cargado) VALUES (?, 0)').run(p);

export const ahora = () => new Date().toISOString();

export function ajuste(clave, valor) {
  if (valor === undefined) return db.prepare('SELECT valor FROM ajustes WHERE clave=?').get(clave)?.valor ?? null;
  db.prepare('INSERT INTO ajustes (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor').run(clave, String(valor));
}

export const getCarta = (codigo) => db.prepare('SELECT * FROM cartas WHERE codigo=?').get(String(codigo).toUpperCase());

export function actualizarCarta(codigo, campos) {
  const claves = Object.keys(campos);
  if (!claves.length) return;
  db.prepare(`UPDATE cartas SET ${claves.map((k) => `${k}=?`).join(', ')} WHERE codigo=?`)
    .run(...claves.map((k) => campos[k]), codigo);
}

export function registrarGasto(proveedor, monto, codigo, detalle = '') {
  if (!monto) return;
  db.prepare('INSERT INTO gastos (proveedor, monto, codigo, fecha, detalle) VALUES (?,?,?,?,?)')
    .run(proveedor, monto, codigo, ahora(), detalle);
}

/** Videos ya generados hoy (cuentan para el límite diario). */
export const videosHoy = () =>
  db.prepare(`SELECT COUNT(*) n FROM cartas WHERE video_listo_en IS NOT NULL AND date(video_listo_en, '-3 hours') = ?`).get(hoy()).n;
