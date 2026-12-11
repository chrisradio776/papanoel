import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { RUTAS } from './config.js';
import { db } from './db.js';

/** Días que se guardan los videos en el servidor antes de borrarse solos. */
export const diasVideos = () => Math.max(1, Number(process.env.DIAS_VIDEOS) || 7);

// Argentina no tiene horario de verano: el día local es UTC-3.
const DIA_LOCAL = `date(datetime(video_listo_en, '-3 hours'))`;

/** Espacio del disco donde están los videos (en GB). */
export function espacioDisco() {
  let usadoVideos = 0, archivos = 0;
  for (const f of fs.readdirSync(RUTAS.videos)) {
    if (!f.endsWith('.mp4')) continue;
    usadoVideos += fs.statSync(path.join(RUTAS.videos, f)).size; archivos++;
  }
  const gb = (b) => b / 1024 ** 3;
  try {
    const s = fs.statfsSync(RUTAS.videos);
    const total = s.blocks * s.bsize, libre = s.bavail * s.bsize;
    return { totalGB: gb(total), libreGB: gb(libre), videosGB: gb(usadoVideos), archivos, pctLibre: total ? libre / total : 1 };
  } catch {
    return { totalGB: null, libreGB: null, videosGB: gb(usadoVideos), archivos, pctLibre: 1 };
  }
}

/** Días que tienen videos guardados, con cuántos hay. */
export function diasConVideos() {
  return db.prepare(`SELECT ${DIA_LOCAL} dia, COUNT(*) n FROM cartas WHERE video IS NOT NULL AND video_listo_en IS NOT NULL
    GROUP BY dia ORDER BY dia DESC`).all();
}

function videosDe(dia) {
  const filas = dia
    ? db.prepare(`SELECT codigo, nombre, video, ${DIA_LOCAL} dia FROM cartas WHERE video IS NOT NULL AND ${DIA_LOCAL} = ? ORDER BY video_listo_en`).all(dia)
    : db.prepare(`SELECT codigo, nombre, video, ${DIA_LOCAL} dia FROM cartas WHERE video IS NOT NULL ORDER BY video_listo_en`).all();
  return filas.map((f) => ({ ...f, ruta: path.join(RUTAS.videos, f.video) })).filter((f) => fs.existsSync(f.ruta));
}

const limpio = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'sin_nombre';

/**
 * Manda un ZIP (sin comprimir: los MP4 ya vienen comprimidos) con los videos de un día, o todos si no se indica día.
 * Se escribe archivo por archivo, así no hace falta memoria para el ZIP entero.
 */
export async function enviarZip(res, dia) {
  const lista = videosDe(dia);
  if (!lista.length) return res.status(404).json({ error: 'No hay videos guardados para ese día.' });
  const total = lista.reduce((s, v) => s + fs.statSync(v.ruta).size, 0);
  if (total > 3.8 * 1024 ** 3) return res.status(413).json({ error: 'Son demasiados videos para un solo ZIP: bajalos de a un día.' });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="videos-papanoel-${dia || 'todos'}.zip"`);

  const escribir = (buf) => new Promise((ok) => (res.write(buf) ? ok() : res.once('drain', ok)));
  const central = [];
  let offset = 0;
  const ahora = new Date();
  const hora = ((ahora.getHours() << 11) | (ahora.getMinutes() << 5) | (ahora.getSeconds() >> 1)) & 0xffff;
  const fecha = (((ahora.getFullYear() - 1980) << 9) | ((ahora.getMonth() + 1) << 5) | ahora.getDate()) & 0xffff;

  for (const v of lista) {
    if (res.destroyed) return;
    const datos = await fs.promises.readFile(v.ruta);
    const nombre = Buffer.from(`${v.dia}_${v.codigo}_${limpio(v.nombre)}.mp4`, 'utf8');
    const crc = zlib.crc32(datos) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(hora, 10); local.writeUInt16LE(fecha, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(datos.length, 18); local.writeUInt32LE(datos.length, 22); local.writeUInt16LE(nombre.length, 26); local.writeUInt16LE(0, 28);
    await escribir(local); await escribir(nombre); await escribir(datos);

    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(0, 10);
    c.writeUInt16LE(hora, 12); c.writeUInt16LE(fecha, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(datos.length, 20); c.writeUInt32LE(datos.length, 24);
    c.writeUInt16LE(nombre.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, nombre);
    offset += 30 + nombre.length + datos.length;
  }
  const dir = Buffer.concat(central);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(lista.length, 8); fin.writeUInt16LE(lista.length, 10);
  fin.writeUInt32LE(dir.length, 12); fin.writeUInt32LE(offset, 16);
  await escribir(dir); await escribir(fin);
  res.end();
}
