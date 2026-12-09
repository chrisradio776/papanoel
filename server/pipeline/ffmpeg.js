import { spawn } from 'node:child_process';

export function ffmpeg(args) {
  return new Promise((ok, mal) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (c) => (c === 0 ? ok() : mal(new Error(`ffmpeg: ${err.slice(-800)}`))));
  });
}

export function duracion(archivo) {
  return new Promise((ok, mal) => {
    const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', archivo]);
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', (c) => (c === 0 ? ok(parseFloat(out)) : mal(new Error('ffprobe falló en ' + archivo))));
  });
}

/** Ruta para usar dentro de un filtro de ffmpeg (escapa ":" de Windows). */
export const rutaFiltro = (p) => p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
