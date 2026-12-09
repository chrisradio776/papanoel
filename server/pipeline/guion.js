import { config, costos } from '../config.js';

const GROSERIAS = /\b(puto|puta|put[oa]s|pija|concha|chot[oa]|culo|mierda|forro|pelotud[oa]|boludo|garch|cogi|coger|verga|sexo|porno|tetas|orto|trolo|hdp|ctm)\b/i;
const DELICADO = /\b(muri[oó]|murio|muert[oa]|fallec|enferm|c[aá]ncer|hospital|internad|separad|divorci|vuelva|volver a casa|extra[nñ]o a mi|pobre|hambre|plata para|me pegan|golpe|violencia|preso|c[aá]rcel)\w*/i;

const SISTEMA = `Sos Papá Noel y le respondés la carta a un chico o chica de Jujuy, Argentina, en un video corto.
Reglas obligatorias:
- MUY corto: 4 frases breves, entre 20 y 28 palabras en total (se dice en unos 12 segundos).
  Estructura: 1) NOMBRE + saludo. 2) Lo que pidió + que lo anotaste o que tus duendes trabajan. 3) Una frase cálida corta. 4) ¡Feliz Navidad, NOMBRE!
  Ejemplo (24 palabras): Sofía, ¡qué linda tu carta! Anoté la bici roja y la muñeca en mi lista especial. Seguí portándote así de bien. ¡Feliz Navidad, Sofía!
- Empezá diciendo el nombre del chico.
- Mencioná lo que pidió, pero NUNCA prometas el regalo. Usá frases como "mis duendes ya están trabajando", "voy a hacer todo lo posible", "lo anoté en mi lista especial".
- Tono cálido, español rioplatense neutro, sin lunfardo exagerado. Podés hacer un guiño a Jujuy, los cerros o el calor del verano.
- Escribí para ser dicho en voz alta: frases cortas, sin emojis, sin comillas, sin asteriscos, sin abreviaturas.
- Terminá exactamente con: "¡Feliz Navidad, NOMBRE!"
- Si la carta habla de temas delicados (muerte, enfermedad, padres separados, que alguien vuelva, violencia, pobreza): respuesta tierna y general, SIN mencionar el tema y sin prometer nada, y requiere_revision=true con el motivo.
- Si la carta tiene groserías, contenido sexual o es claramente una broma: descartar=true y texto vacío.
Respondé SOLO con JSON válido: {"texto": "...", "requiere_revision": false, "motivo": "", "descartar": false}`;

/** Devuelve { texto, requiere_revision, motivo, descartar, costo }. */
export async function escribirGuion({ nombre, texto, regalos }) {
  const carta = [
    texto?.trim() ? `Carta: ${texto.trim()}` : '',
    regalos?.length ? `Regalos que eligió con dibujos: ${regalos.join(', ')}` : '',
  ].filter(Boolean).join('\n') || 'No escribió nada, solo quiere saludarte.';

  if (GROSERIAS.test(carta)) return { texto: '', requiere_revision: false, motivo: 'groserías (filtro local)', descartar: true, costo: 0 };

  const c = costos().anthropic;
  const mensajes = [{ role: 'user', content: `Nombre: ${nombre}
${carta}` }];
  let json, costo = 0;
  // Cada segundo de lip-sync cuesta: si el guion viene largo, se le pide que lo acorte (hasta 3 veces).
  for (let intento = 1; ; intento++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': config.anthropicKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: config.modeloGuion,
        max_tokens: 1024,
        thinking: { type: 'disabled' }, // Haiku 5.5 piensa por defecto; para un guion corto no hace falta
        output_config: { effort: 'low' },
        system: SISTEMA,
        messages: mensajes,
      }),
    });
    if (!r.ok) throw errorProveedor('anthropic', r.status, await r.text());
    const data = await r.json();
    costo += (data.usage.input_tokens * c.entrada_por_millon + data.usage.output_tokens * c.salida_por_millon) / 1e6;
    const crudo = data.content.map((b) => b.text || '').join('');
    try { json = JSON.parse(crudo.slice(crudo.indexOf('{'), crudo.lastIndexOf('}') + 1)); }
    catch { throw new Error(`Respuesta del guion sin JSON (${data.stop_reason}): ${crudo.slice(0, 200)}`); }
    const palabras = String(json.texto || '').split(/\s+/).filter(Boolean).length;
    if (json.descartar || palabras <= 30) break;
    if (intento === 3) throw new Error(`El guion vino largo (${palabras} palabras)`);
    mensajes.push({ role: 'assistant', content: crudo },
      { role: 'user', content: `Tiene ${palabras} palabras, es demasiado largo. Reescribilo con menos de 28 palabras, mismo formato JSON.` });
  }

  const out = {
    texto: String(json.texto || '').replace(/[*"“”]/g, '').trim(),
    requiere_revision: !!json.requiere_revision,
    motivo: json.motivo || '',
    descartar: !!json.descartar,
    costo,
  };
  // Doble control: si el filtro local detecta un tema delicado, va a revisión aunque el modelo no lo marque.
  if (!out.descartar && DELICADO.test(carta) && !out.requiere_revision) {
    out.requiere_revision = true;
    out.motivo = out.motivo || 'posible tema delicado (filtro local)';
  }
  if (!out.descartar && !out.texto) throw new Error('El guion vino vacío');
  return out;
}

export function errorProveedor(proveedor, status, cuerpo) {
  const e = new Error(`${proveedor} respondió ${status}: ${String(cuerpo).slice(0, 300)}`);
  e.proveedor = proveedor;
  e.status = status;
  e.sinSaldo = status === 402 || /insufficient|quota|balance|credit|exhausted|saldo/i.test(cuerpo);
  return e;
}
