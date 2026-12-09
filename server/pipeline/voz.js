import fs from 'node:fs';
import { config, costos } from '../config.js';
import { errorProveedor } from './guion.js';

/** Genera el mp3 con la voz de Papá Noel. Devuelve { archivo, costo }. */
export async function generarVoz(texto, archivo) {
  if (!config.vozId) throw new Error('Falta ELEVENLABS_VOZ_ID en .env');
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${config.vozId}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': config.elevenKey, 'content-type': 'application/json' },
    body: JSON.stringify({
      text: texto,
      model_id: config.elevenModelo,
      language_code: 'es',
      voice_settings: { stability: 0.55, similarity_boost: 0.8, style: 0.2, speed: 0.95 },
    }),
  });
  if (!r.ok) throw errorProveedor('elevenlabs', r.status, await r.text());
  fs.writeFileSync(archivo, Buffer.from(await r.arrayBuffer()));
  const caracteres = texto.length; // el header character-cost no siempre coincide; se cobra por caracter de texto
  return { archivo, caracteres, costo: (caracteres / 1000) * costos().elevenlabs.por_mil_caracteres };
}

/** Respaldo del dictado: transcribe audio grabado en el tótem. */
export async function transcribir(buffer, tipo = 'audio/webm') {
  const form = new FormData();
  form.append('model_id', config.elevenSttModelo);
  form.append('language_code', 'spa');
  form.append('file', new Blob([buffer], { type: tipo }), 'dictado.webm');
  const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST', headers: { 'xi-api-key': config.elevenKey }, body: form,
  });
  if (!r.ok) throw errorProveedor('elevenlabs', r.status, await r.text());
  return (await r.json()).text || '';
}
