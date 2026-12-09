import fs from 'node:fs';
import path from 'node:path';
import { RUTAS } from '../config.js';
import { ffmpeg, duracion, rutaFiltro } from './ffmpeg.js';

const NORMAL = 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p,setsar=1';
const AUDIO = 'aresample=44100,aformat=channel_layouts=stereo';
const LIMITE_MB = 15.5; // WhatsApp acepta hasta 16 MB

function fuente() {
  const candidatas = [
    process.env.FUENTE_NOMBRE, path.join(RUTAS.assets, 'fuente.ttf'), path.join(RUTAS.assets, 'fuente.otf'),
    'C:/Windows/Fonts/segoepr.ttf', 'C:/Windows/Fonts/arialbd.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  ];
  return candidatas.find((f) => f && fs.existsSync(f));
}

/**
 * Intro fija + lip-sync con el nombre encima + cierre fijo → MP4 1080x1920 H.264 de menos de 16 MB.
 * Si falta la intro o el cierre, se arma sin ellos.
 */
export async function armarVideo({ lipsync, audio, nombre, salida }) {
  const intro = path.join(RUTAS.assets, 'intro.mp4');
  const cierre = path.join(RUTAS.assets, 'cierre.mp4');
  const partes = [fs.existsSync(intro) && intro, '__centro__', fs.existsSync(cierre) && cierre].filter(Boolean);

  const archNombre = salida.replace(/\.mp4$/, '_nombre.txt');
  fs.writeFileSync(archNombre, nombre, 'utf8');
  const f = fuente();
  const texto = `drawtext=textfile='${rutaFiltro(archNombre)}'${f ? `:fontfile='${rutaFiltro(f)}'` : ''}` +
    `:fontsize=120:fontcolor=0xF6DC95:borderw=7:bordercolor=0x3A2410:shadowcolor=black@0.5:shadowx=4:shadowy=4` +
    `:x=(w-text_w)/2:y=h*0.08:alpha='min(1,t/0.6)'`;

  const args = [];
  const filtros = [];
  let idx = 0;
  for (const p of partes) {
    if (p === '__centro__') {
      args.push('-i', lipsync, '-i', audio);
      const v = idx, a = idx + 1;
      filtros.push(`[${v}:v]${NORMAL},${texto}[v${v}]`, `[${a}:a]${AUDIO},apad[a${v}p]`);
      const seg = await duracion(audio);
      filtros.push(`[a${v}p]atrim=0:${seg.toFixed(3)}[a${v}]`);
      filtros.push(`[v${v}]trim=0:${seg.toFixed(3)},setpts=PTS-STARTPTS[v${v}t]`);
      partes.centro = `[v${v}t][a${v}]`;
      idx += 2;
    } else {
      args.push('-i', p);
      filtros.push(`[${idx}:v]${NORMAL}[v${idx}t]`, `[${idx}:a]${AUDIO}[a${idx}]`);
      idx += 1;
    }
  }
  // Orden de concatenación
  const entradas = [];
  let i = 0;
  for (const p of partes) {
    if (p === '__centro__') { entradas.push(partes.centro); i += 2; } else { entradas.push(`[v${i}t][a${i}]`); i += 1; }
  }
  filtros.push(`${entradas.join('')}concat=n=${entradas.length}:v=1:a=1[v][a]`);

  const total = (await Promise.all(partes.map((p) => (p === '__centro__' ? duracion(audio) : duracion(p))))).reduce((s, d) => s + d, 0);
  // Bitrate para quedar holgado bajo 16 MB
  const kbps = Math.min(4500, Math.floor((LIMITE_MB * 8 * 1024 * 0.92) / total) - 128);

  const codificar = (k) => ffmpeg([...args, '-filter_complex', filtros.join(';'), '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'veryfast', '-profile:v', 'high', '-b:v', `${k}k`, '-maxrate', `${Math.round(k * 1.3)}k`, '-bufsize', `${k * 2}k`,
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', salida]);

  await codificar(kbps);
  if (fs.statSync(salida).size / 1048576 > LIMITE_MB) await codificar(Math.floor(kbps * 0.7));
  fs.rmSync(archNombre, { force: true });
  return { archivo: salida, mb: fs.statSync(salida).size / 1048576, segundos: total };
}
