// Mide cuánto tarda cada modelo de lip-sync con el mismo audio, y cuánto cuesta.
// Uso: node scripts/comparar-lipsync.js [modelo1,modelo2,...]
import fs from 'node:fs';
import path from 'node:path';
import { RUTAS, costos } from '../server/config.js';
import { generarVoz } from '../server/pipeline/voz.js';
import { hacerLipsync } from '../server/pipeline/lipsync.js';

const modelos = (process.argv[2] || 'sync2,veed,latentsync,sync2pro').split(',');
const audio = path.join(RUTAS.tmp, 'comparar_voz.mp3');
if (!fs.existsSync(audio)) {
  await generarVoz('¡Hola Martina! Recibí tu carta y me puse muy contento. Vi que querés una bici roja. Mis duendes ya están trabajando y lo anoté en mi lista especial. Portate bien, cuidá a tus papás y tomá mucha agua con este calor de Jujuy. ¡Feliz Navidad, Martina!', audio);
}
console.log('Probando en paralelo:', modelos.join(', '));
const resultados = await Promise.allSettled(modelos.map(async (m) => {
  const t0 = Date.now();
  const r = await hacerLipsync(audio, path.join(RUTAS.tmp, `comparar_${m}.mp4`), m);
  return { modelo: m, total_s: ((Date.now() - t0) / 1000).toFixed(1), solo_modelo_s: r.segundos.toFixed(1), costo_usd: r.costo.toFixed(3), archivo: r.archivo };
}));
console.table(resultados.map((r, i) => r.status === 'fulfilled' ? r.value : { modelo: modelos[i], error: r.reason.message.slice(0, 120) }));
console.log('Mirá los videos en data/tmp/comparar_*.mp4 y elegí en .env LIPSYNC_MODELO=<el mejor>');
console.log('Endpoints:', Object.fromEntries(modelos.map((m) => [m, costos().fal.modelos[m]?.endpoint])));
