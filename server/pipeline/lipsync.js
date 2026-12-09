import fs from 'node:fs';
import path from 'node:path';
import { fal } from '@fal-ai/client';
import { config, costos, RUTAS } from '../config.js';
import { ffmpeg, duracion } from './ffmpeg.js';
import { errorProveedor } from './guion.js';

fal.config({ credentials: config.falKey });

/** Entrada propia de cada modelo (todos reciben video_url + audio_url). */
const EXTRA = {
  sync2: { sync_mode: 'cut_off' },
  sync2pro: { sync_mode: 'cut_off' },
  sync3: { sync_mode: 'cut_off' },
  latentsync: { loop_mode: 'pingpong' },
};

export function costoLipsync(modelo, segundos) {
  const m = costos().fal.modelos[modelo];
  if (!m) return 0;
  if (m.por_minuto) return (segundos / 60) * m.por_minuto;
  if (m.por_segundo) return segundos * m.por_segundo;
  if (m.fijo_hasta_40s) return m.fijo_hasta_40s * Math.ceil(segundos / 40);
  if (m.por_segundo_bloques_5s) return Math.ceil(segundos / 5) * 5 * m.por_segundo_bloques_5s;
  return 0;
}

/**
 * Prepara un clip del video base del largo exacto del audio, en baja resolución
 * (menos píxeles = lip-sync más rápido). La versión achicada se cachea una sola vez.
 */
async function prepararBase(segundos, salida) {
  const base = path.join(RUTAS.assets, 'papanoel_base.mp4');
  if (!fs.existsSync(base)) throw new Error('Falta assets/papanoel_base.mp4');
  const chico = path.join(RUTAS.tmp, `base_${config.lipsyncAlto}_${fs.statSync(base).mtimeMs | 0}.mp4`);
  if (!fs.existsSync(chico)) {
    // Ida y vuelta (adelante + al revés): el loop no tiene saltos aunque el base sea corto.
    await ffmpeg(['-i', base, '-filter_complex',
      `[0:v]scale=-2:${config.lipsyncAlto}:flags=lanczos,fps=25,split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0[v]`,
      '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', '25', '-pix_fmt', 'yuv420p', chico]);
  }
  await ffmpeg(['-stream_loop', '-1', '-i', chico, '-t', (segundos + 0.15).toFixed(2), '-an',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p', salida]);
}

async function subir(archivo, tipo) {
  return fal.storage.upload(new Blob([fs.readFileSync(archivo)], { type: tipo }));
}

/** Devuelve { archivo, costo, segundos, modelo }. */
export async function hacerLipsync(audio, salida, modelo = config.lipsyncModelo) {
  const m = costos().fal.modelos[modelo];
  if (!m) throw new Error(`Modelo de lip-sync desconocido: ${modelo}`);
  const seg = await duracion(audio);
  const clip = salida.replace(/\.mp4$/, '_base.mp4');
  await prepararBase(seg, clip);
  const [video_url, audio_url] = await Promise.all([subir(clip, 'video/mp4'), subir(audio, 'audio/mpeg')]);
  fs.rmSync(clip, { force: true });

  const t0 = Date.now();
  let res;
  try {
    res = await fal.subscribe(m.endpoint, { input: { video_url, audio_url, ...(EXTRA[modelo] || {}) } });
  } catch (e) {
    throw errorProveedor('fal', e.status || 500, JSON.stringify(e.body || e.message));
  }
  const url = res.data?.video?.url;
  if (!url) throw new Error('fal no devolvió video: ' + JSON.stringify(res.data).slice(0, 300));
  const r = await fetch(url);
  fs.writeFileSync(salida, Buffer.from(await r.arrayBuffer()));
  return { archivo: salida, costo: costoLipsync(modelo, seg), segundos: (Date.now() - t0) / 1000, modelo };
}
