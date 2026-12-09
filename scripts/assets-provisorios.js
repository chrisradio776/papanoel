// Genera intro.mp4 y cierre.mp4 provisorios (placas con texto) hasta que tengas los definitivos.
import fs from 'node:fs';
import path from 'node:path';
import { RUTAS } from '../server/config.js';
import { ffmpeg, rutaFiltro } from '../server/pipeline/ffmpeg.js';

const fuente = ['C:/Windows/Fonts/georgiab.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf'].find((f) => fs.existsSync(f));
async function placa(archivo, lineas, color, logo = false) {
  const salida = path.join(RUTAS.assets, archivo);
  if (fs.existsSync(salida)) return console.log('ya existe', archivo);
  const textos = lineas.map(([t, tam, y], i) => {
    const f = path.join(RUTAS.tmp, `${archivo}_${i}.txt`); fs.writeFileSync(f, t, 'utf8');
    return `drawtext=textfile='${rutaFiltro(f)}':fontfile='${rutaFiltro(fuente)}':fontsize=${tam}:fontcolor=0xF6DC95:borderw=4:bordercolor=0x3A2410:shadowcolor=black@0.6:shadowx=3:shadowy=3:x=(w-text_w)/2:y=${y}:alpha='min(1,t/0.8)'`;
  });
  const fondo = `[0:v]${textos.join(',')}[t]`;
  const filtro = logo
    ? `${fondo};[2:v]scale=760:-1,format=rgba[lg];color=c=0xFFF6E6:s=840x330:r=30[cr];[cr][lg]overlay=(W-w)/2:(H-h)/2[l];[t][l]overlay=(W-w)/2:1020:shortest=1,format=yuv420p[v]`
    : `${fondo};[t]format=yuv420p[v]`;
  await ffmpeg(['-f', 'lavfi', '-i', `color=c=${color}:s=1080x1920:r=30:d=4.5`, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
    ...(logo ? ['-i', path.join(RUTAS.assets, 'logo.png')] : []),
    '-filter_complex', filtro, '-map', '[v]', '-map', '1:a', '-t', '4.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', salida]);
  console.log('creado', archivo);
}
await placa('intro.mp4', [['Papá Noel', 150, 700], ['te responde la carta', 80, 900], ['Desde el Polo Norte', 55, 1100]], '0x173A28');
await placa('cierre.mp4', [['¡Feliz Navidad!', 130, 680], ['te desea', 70, 880]], '0x173A28', true);
