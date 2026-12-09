// Genera assets/intro.mp4: Papá Noel (video base) diciendo el texto fijo de la intro, con la voz y lip-sync del sistema.
// Uso: node scripts/hacer-intro.js [modelo]
import fs from 'node:fs';
import path from 'node:path';
import { RUTAS } from '../server/config.js';
import { generarVoz } from '../server/pipeline/voz.js';
import { hacerLipsync } from '../server/pipeline/lipsync.js';
import { ffmpeg } from '../server/pipeline/ffmpeg.js';

const TEXTO = '¡Jo, jo, jo! ¡Qué alegría! Me llegó una carta desde Annuar Shopping… ¡A ver qué dice!';
const modelo = process.argv[2];
const audio = path.join(RUTAS.tmp, 'intro_voz.mp3');
const ls = path.join(RUTAS.tmp, 'intro_ls.mp4');

if (!fs.existsSync(audio)) { const v = await generarVoz(TEXTO, audio); console.log('voz lista, US$', v.costo.toFixed(4)); }
if (process.argv.includes('--solo-voz')) process.exit(0);
const r = await hacerLipsync(audio, ls, modelo);
console.log(`lip-sync ${r.modelo}: ${r.segundos.toFixed(1)} s, US$ ${r.costo.toFixed(3)}`);
const salida = path.join(RUTAS.assets, 'intro.mp4');
await ffmpeg(['-i', ls, '-i', audio, '-map', '0:v', '-map', '1:a', '-shortest',
  '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-ac', '2', salida]);
console.log('intro lista:', salida);
