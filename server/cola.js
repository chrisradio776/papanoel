import fs from 'node:fs';
import path from 'node:path';
import { config, RUTAS, hoy } from './config.js';
import { db, ahora, getCarta, actualizarCarta, registrarGasto, videosHoy, ajuste } from './db.js';
import { escribirGuion } from './pipeline/guion.js';
import { generarVoz } from './pipeline/voz.js';
import { hacerLipsync } from './pipeline/lipsync.js';
import { armarVideo } from './pipeline/armado.js';
import { diasVideos } from './videos.js';

/**
 * Otros módulos (WhatsApp, alertas) escuchan estos eventos:
 * videoListo, descartada, revision, fallo, postergada, sinSaldo, gasto.
 */
const oyentes = {};
export function escuchar(evento, fn) { (oyentes[evento] ||= []).push(fn); }
export async function emitir(evento, ...args) {
  for (const fn of oyentes[evento] || []) {
    try { await fn(...args); } catch (e) { console.error(`evento ${evento}:`, e.message); }
  }
}

const enCurso = new Set();
const log = (codigo, ...m) => console.log(`[${new Date().toLocaleTimeString('es-AR')}] ${codigo}:`, ...m);

async function conReintentos(nombre, codigo, fn) {
  let ultimo;
  for (let i = 1; i <= 3; i++) {
    try { return await fn(); } catch (e) {
      ultimo = e;
      log(codigo, `${nombre} falló (intento ${i}/3): ${e.message}`);
      if (e.sinSaldo) { await emitir('sinSaldo', e); break; }
      if (i < 3) await new Promise((r) => setTimeout(r, i * 4000));
    }
  }
  ultimo.paso = nombre;
  throw ultimo;
}

function sumarCosto(codigo, proveedor, monto, detalle) {
  const c = getCarta(codigo);
  const d = JSON.parse(c.costo_detalle || '{}');
  d[proveedor] = (d[proveedor] || 0) + monto;
  actualizarCarta(codigo, { costo_detalle: JSON.stringify(d), costo_estimado: Object.values(d).reduce((s, x) => s + x, 0) });
  registrarGasto(proveedor, monto, codigo, detalle);
  emitir('gasto');
}

export const modoEnsayo = () => (ajuste('ensayo') ?? String(process.env.MODO_ENSAYO === 'true' ? 1 : 0)) === '1';

export async function procesar(codigo) {
  const t0 = Date.now();
  let carta = getCarta(codigo);
  actualizarCarta(codigo, { estado: 'generando', intentos: carta.intentos + 1, error: null });

  // Modo ensayo: recorre todo el circuito con un video ya hecho, sin gastar créditos.
  if (modoEnsayo()) {
    await new Promise((r) => setTimeout(r, 8000));
    fs.copyFileSync(path.join(RUTAS.assets, 'ensayo.mp4'), path.join(RUTAS.videos, `${codigo}.mp4`));
    actualizarCarta(codigo, { estado: 'listo', guion: '(modo ensayo: video de muestra)', video: `${codigo}.mp4`,
      video_listo_en: ahora(), segundos_generacion: (Date.now() - t0) / 1000 });
    log(codigo, 'modo ensayo: video de muestra');
    return emitir('videoListo', getCarta(codigo));
  }

  // 1) Guion (si ya existe es porque un humano lo aprobó/editó)
  if (!carta.guion) {
    const g = await conReintentos('guion', codigo, () =>
      escribirGuion({ nombre: carta.nombre, texto: carta.texto, regalos: JSON.parse(carta.regalos) }));
    sumarCosto(codigo, 'anthropic', g.costo, 'guion');
    if (g.descartar) {
      actualizarCarta(codigo, { estado: 'descartada', motivo: g.motivo || 'contenido inapropiado' });
      log(codigo, 'descartada:', g.motivo);
      return emitir('descartada', getCarta(codigo));
    }
    actualizarCarta(codigo, { guion: g.texto, motivo: g.motivo });
    if (g.requiere_revision) {
      actualizarCarta(codigo, { estado: 'revision_manual' });
      log(codigo, 'a revisión manual:', g.motivo);
      return emitir('revision', getCarta(codigo));
    }
    carta = getCarta(codigo);
  }
  log(codigo, 'guion:', carta.guion);

  const base = path.join(RUTAS.tmp, codigo);
  // 2) Voz
  const voz = await conReintentos('voz', codigo, () => generarVoz(carta.guion, `${base}_voz.mp3`));
  sumarCosto(codigo, 'elevenlabs', voz.costo, `${voz.caracteres} caracteres`);
  // 3) Lip-sync
  const ls = await conReintentos('lipsync', codigo, () => hacerLipsync(voz.archivo, `${base}_ls.mp4`));
  sumarCosto(codigo, 'fal', ls.costo, `${ls.modelo} ${ls.segundos.toFixed(0)} s`);
  log(codigo, `lip-sync ${ls.modelo} tardó ${ls.segundos.toFixed(1)} s`);
  // 4) Armado
  const final = path.join(RUTAS.videos, `${codigo}.mp4`);
  const v = await conReintentos('armado', codigo, () =>
    armarVideo({ lipsync: ls.archivo, audio: voz.archivo, nombre: carta.nombre, salida: final }));
  for (const f of [voz.archivo, ls.archivo]) fs.rmSync(f, { force: true });

  const seg = (Date.now() - t0) / 1000;
  actualizarCarta(codigo, { estado: 'listo', video: path.basename(final), video_listo_en: ahora(), segundos_generacion: seg });
  log(codigo, `video listo en ${seg.toFixed(0)} s (${v.mb.toFixed(1)} MB, ${v.segundos.toFixed(1)} s)`);
  await emitir('videoListo', getCarta(codigo));
}

async function tick() {
  // Cartas que nadie reclamó por WhatsApp en 2 h: vencen sin gastar créditos
  db.prepare(`UPDATE cartas SET estado='vencida' WHERE estado='esperando_padre' AND creada_en < ?`)
    .run(new Date(Date.now() - 2 * 3600e3).toISOString());

  if (ajuste('pausa') === '1') return;
  const libres = config.concurrencia - enCurso.size;
  if (libres <= 0) return;

  const pendientes = db.prepare(`SELECT codigo FROM cartas WHERE estado='en_cola'
      AND (generar_desde IS NULL OR generar_desde <= ?) ORDER BY id LIMIT ?`).all(hoy(), libres);
  for (const { codigo } of pendientes) {
    if (videosHoy() + enCurso.size >= config.limiteDia) {
      const manana = hoy(new Date(Date.now() + 864e5));
      const c = getCarta(codigo);
      if (c.generar_desde !== manana) {
        actualizarCarta(codigo, { generar_desde: manana });
        emitir('postergada', getCarta(codigo));
      }
      continue;
    }
    enCurso.add(codigo);
    procesar(codigo)
      .catch(async (e) => {
        log(codigo, 'ERROR:', e.message);
        if (e.sinSaldo) {
          // Sin saldo: la carta vuelve a la cola y se pausa todo hasta que se recargue (se reanuda desde el panel).
          actualizarCarta(codigo, { estado: 'en_cola', error: `[${e.paso}] sin saldo en ${e.proveedor}` });
          ajuste('pausa', '1');
          ajuste('pausa_motivo', `Sin saldo en ${e.proveedor}. Recargá y tocá Reanudar.`);
          return;
        }
        actualizarCarta(codigo, { estado: 'error', error: `[${e.paso || '?'}] ${e.message}`.slice(0, 1000) });
        await emitir('fallo', getCarta(codigo), e);
      })
      .finally(() => enCurso.delete(codigo));
  }
}

export function iniciarCola() {
  // Si el servidor se reinició a mitad de un video, se reintenta.
  db.prepare(`UPDATE cartas SET estado='en_cola' WHERE estado='generando'`).run();
  setInterval(() => tick().catch((e) => console.error('cola:', e)), 2000);
  limpiarViejos();
  setInterval(limpiarViejos, 3600e3);
}

/** Privacidad y espacio: los videos se borran a los DIAS_VIDEOS días (7 por defecto); los temporales, al día. */
function limpiarViejos() {
  const limite = new Date(Date.now() - diasVideos() * 864e5).toISOString();
  for (const c of db.prepare(`SELECT codigo, video FROM cartas WHERE video IS NOT NULL AND video_listo_en < ?`).all(limite)) {
    fs.rmSync(path.join(RUTAS.videos, c.video), { force: true });
    actualizarCarta(c.codigo, { video: null });
  }
  for (const f of fs.readdirSync(RUTAS.tmp)) {
    const ruta = path.join(RUTAS.tmp, f);
    if (/^[A-Z0-9]{4}_/.test(f) && Date.now() - fs.statSync(ruta).mtimeMs > 864e5) fs.rmSync(ruta, { force: true });
  }
}

export function encolar(codigo) {
  actualizarCarta(codigo, { estado: 'en_cola' });
}
export const generandoAhora = () => enCurso.size;
