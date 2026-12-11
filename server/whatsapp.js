import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, RUTAS, costos } from './config.js';
import { db, ahora, getCarta, actualizarCarta, registrarGasto } from './db.js';
import { escuchar, encolar } from './cola.js';
import { enviarMail, escapar } from './mail.js';
import { diasVideos } from './videos.js';

const API = `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || 'v23.0'}/${config.waPhoneId}`;
const SIMULADO = !config.waToken || !config.waPhoneId;
const VENTANA_MS = 23.5 * 3600e3; // WhatsApp deja responder gratis hasta 24 h después del último mensaje del padre

try { db.exec('ALTER TABLE telefonos ADD COLUMN ultimo_mensaje_en TEXT'); } catch { /* ya existe */ }

const TXT = {
  bases: () => `Al pedir el video aceptás las bases: ${config.urlPublica}/bases · Si querés que borremos tus datos, escribí BORRAR.`,
  recibida: (n) => `¡Jo, jo, jo! 🎅 Recibimos la carta de ${n}. Papá Noel ya la está leyendo y en unos minutos te mandamos su video por acá.`,
  enCamino: (n) => `La respuesta para ${n} ya se está preparando 🎄 En unos minutos te llega por acá.`,
  revision: (n) => `Papá Noel está leyendo la carta de ${n} con mucha atención ❤️ Su respuesta puede tardar un poquito más, te la mandamos por acá apenas esté.`,
  postergada: (n) => `¡Hoy Papá Noel recibió muchísimas cartas! 🎅 El video para ${n} te llega mañana por acá.`,
  descartada: (n) => `No pudimos preparar un video para la carta de ${n}. Si fue un error, pueden escribirle de nuevo a Papá Noel desde el tótem de Annuar Shopping 🎄`,
  fallo: (n) => `Tuvimos un problema técnico con el video de ${n} 😔 Ya lo estamos revisando y te lo mandamos por acá apenas esté.`,
  vencida: () => `Ese código ya venció (se puede pedir hasta 2 horas después de escribir la carta). Pueden volver a escribirle a Papá Noel desde el tótem de Annuar Shopping 🎄`,
  noExiste: () => `No encontramos ese código 🤔 Revisá que sea el de 4 letras y números que aparece en la pantalla del tótem.`,
  sinCodigo: () => `¡Hola! 🎅 Para recibir la respuesta de Papá Noel, mandanos el mensaje con el código de 4 letras que aparece en el tótem de Annuar Shopping.`,
  otroTelefono: () => `Ese código ya lo pidió otro número de WhatsApp. Si fuiste vos, escribinos desde ese mismo número.`,
  caption: (n) => `🎅 ¡Papá Noel le responde a ${n}! ¡Feliz Navidad de parte de Annuar Shopping!`,
  borrado: () => `Listo, borramos tus datos y los videos asociados a este número. ¡Feliz Navidad! 🎄`,
};

// ---------- Envío ----------
async function graph(ruta, opciones) {
  const r = await fetch(`${API}${ruta}`, { ...opciones, headers: { Authorization: `Bearer ${config.waToken}`, ...opciones.headers } });
  const cuerpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(`WhatsApp ${r.status}: ${cuerpo.error?.message || JSON.stringify(cuerpo).slice(0, 200)}`);
    e.codigoMeta = cuerpo.error?.code;
    throw e;
  }
  return cuerpo;
}

async function mensaje(to, cuerpo) {
  if (SIMULADO) { console.log(`[WhatsApp simulado → ${to}]`, JSON.stringify(cuerpo).slice(0, 300)); return { simulado: true }; }
  return graph('/messages', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, ...cuerpo }) });
}

export const enviarTexto = (to, texto) => mensaje(to, { type: 'text', text: { body: texto, preview_url: false } });

async function subirVideo(archivo) {
  if (SIMULADO) return 'media-simulada';
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'video/mp4');
  form.append('file', new Blob([fs.readFileSync(archivo)], { type: 'video/mp4' }), path.basename(archivo));
  return (await graph('/media', { method: 'POST', body: form })).id;
}

function dentroDeVentana(telefono) {
  const t = db.prepare('SELECT ultimo_mensaje_en FROM telefonos WHERE telefono=?').get(telefono)?.ultimo_mensaje_en;
  return t && Date.now() - new Date(t).getTime() < VENTANA_MS;
}

/** Manda el video. Dentro de las 24 h, mensaje normal; después, con la plantilla aprobada por Meta. */
async function enviarVideo(carta) {
  const archivo = path.join(RUTAS.videos, carta.video);
  const id = await subirVideo(archivo);
  if (dentroDeVentana(carta.telefono)) {
    return mensaje(carta.telefono, { type: 'video', video: { id, caption: TXT.caption(carta.nombre) } });
  }
  if (!config.waPlantilla) throw new Error('Pasaron más de 24 h desde el mensaje del padre y no hay WHATSAPP_PLANTILLA configurada');
  await mensaje(carta.telefono, {
    type: 'template',
    template: {
      name: config.waPlantilla,
      language: { code: process.env.WHATSAPP_PLANTILLA_IDIOMA || 'es_AR' },
      components: [
        { type: 'header', parameters: [{ type: 'video', video: { id } }] },
        { type: 'body', parameters: [{ type: 'text', text: carta.nombre }] },
      ],
    },
  });
  registrarGasto('whatsapp', costos().whatsapp.por_plantilla_utilidad || 0, carta.codigo, 'plantilla');
}

/** Avisos de texto: solo si estamos dentro de las 24 h (fuera de la ventana Meta los rechaza). */
async function avisar(carta, texto) {
  if (config.demo || !carta.telefono || !dentroDeVentana(carta.telefono)) return;
  await enviarTexto(carta.telefono, texto).catch((e) => console.error('aviso WhatsApp:', e.message));
}

async function entregar(carta) {
  if (config.demo || !carta.telefono) return;
  let ultimo;
  for (let i = 1; i <= 3; i++) {
    try {
      await enviarVideo(getCarta(carta.codigo));
      actualizarCarta(carta.codigo, { estado: 'enviado', enviada_en: ahora(), error: null });
      console.log(`${carta.codigo}: video enviado por WhatsApp`);
      return;
    } catch (e) {
      ultimo = e;
      console.error(`${carta.codigo}: envío falló (${i}/3): ${e.message}`);
      if (i < 3) await new Promise((r) => setTimeout(r, i * 5000));
    }
  }
  actualizarCarta(carta.codigo, { estado: 'error', error: `[envío] ${ultimo.message}`.slice(0, 1000) });
  await avisar(carta, TXT.fallo(carta.nombre));
  await enviarMail(`⚠️ No se pudo enviar el video de ${carta.nombre} (${carta.codigo})`,
    `<p>Fallaron 3 intentos de envío por WhatsApp.</p><p><b>Error:</b> ${escapar(ultimo.message)}</p>
     <p>Podés reintentarlo desde el panel: <a href="${config.urlPublica}/admin">${config.urlPublica}/admin</a></p>`);
}

escuchar('videoListo', entregar);
escuchar('revision', (c) => avisar(c, TXT.revision(c.nombre)));
escuchar('postergada', (c) => avisar(c, TXT.postergada(c.nombre)));
escuchar('descartada', (c) => avisar(c, TXT.descartada(c.nombre)));
escuchar('fallo', async (c, e) => {
  await avisar(c, TXT.fallo(c.nombre));
  await enviarMail(`⚠️ Falló el video de ${c.nombre} (${c.codigo})`,
    `<p>Después de 3 intentos falló el paso <b>${escapar(e.paso || '?')}</b>.</p><p>${escapar(e.message)}</p>
     <p>Reintentalo desde el panel: <a href="${config.urlPublica}/admin">${config.urlPublica}/admin</a></p>`);
});

// ---------- Mensajes entrantes ----------
function buscarCodigo(texto) {
  const t = texto.toUpperCase();
  const explicito = t.match(/C[OÓ]DIGO\W*([A-Z0-9]{4})\b/);
  if (explicito && getCarta(explicito[1])) return { codigo: explicito[1] };
  for (const m of t.matchAll(/\b([A-HJ-NP-Z2-9]{4})\b/g)) if (getCarta(m[1])) return { codigo: m[1] };
  return { intento: explicito?.[1] || null };
}

function borrarDatos(telefono) {
  for (const c of db.prepare('SELECT codigo, video FROM cartas WHERE telefono=?').all(telefono)) {
    if (c.video) fs.rmSync(path.join(RUTAS.videos, c.video), { force: true });
    actualizarCarta(c.codigo, { telefono: null, texto: '', video: null });
  }
  db.prepare('DELETE FROM telefonos WHERE telefono=?').run(telefono);
}

export async function recibir(telefono, texto) {
  const primeraVez = !db.prepare('SELECT 1 FROM telefonos WHERE telefono=?').get(telefono);
  db.prepare(`INSERT INTO telefonos (telefono, acepto_bases_en, ultimo_mensaje_en) VALUES (?, ?, ?)
    ON CONFLICT(telefono) DO UPDATE SET ultimo_mensaje_en=excluded.ultimo_mensaje_en`).run(telefono, ahora(), ahora());

  if (/^\s*borrar\s*$/i.test(texto)) { borrarDatos(telefono); return enviarTexto(telefono, TXT.borrado()); }

  const { codigo } = buscarCodigo(texto);
  let respuesta;
  const carta = codigo && getCarta(codigo);
  if (!codigo) respuesta = /[A-Z0-9]{4}/i.test(texto) && /c[oó]digo/i.test(texto) ? TXT.noExiste() : TXT.sinCodigo();
  else if (carta.telefono && carta.telefono !== telefono) respuesta = TXT.otroTelefono();
  else switch (carta.estado) {
    case 'esperando_padre':
      actualizarCarta(codigo, { telefono, padre_escribio_en: ahora() });
      encolar(codigo);
      respuesta = TXT.recibida(carta.nombre);
      break;
    case 'vencida': respuesta = TXT.vencida(); break;
    case 'en_cola': case 'generando': respuesta = TXT.enCamino(carta.nombre); break;
    case 'revision_manual': respuesta = TXT.revision(carta.nombre); break;
    case 'descartada': respuesta = TXT.descartada(carta.nombre); break;
    case 'error': respuesta = TXT.fallo(carta.nombre); break;
    case 'listo': case 'enviado':
      if (carta.video) { // lo vuelve a mandar
        if (!carta.telefono) actualizarCarta(codigo, { telefono, padre_escribio_en: ahora() });
        entregar(getCarta(codigo));
        if (primeraVez) await enviarTexto(telefono, TXT.bases());
        return;
      }
      respuesta = `Ese video ya no está disponible (los borramos a los ${diasVideos()} días).`;
      break;
    default: respuesta = TXT.enCamino(carta.nombre);
  }
  if (primeraVez) respuesta += `\n\n${TXT.bases()}`;
  return enviarTexto(telefono, respuesta);
}

function firmaValida(req) {
  const secreto = process.env.WHATSAPP_APP_SECRET;
  if (!secreto) return true;
  const firma = req.get('x-hub-signature-256') || '';
  const esperada = 'sha256=' + crypto.createHmac('sha256', secreto).update(req.rawBody || '').digest('hex');
  return firma.length === esperada.length && crypto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada));
}

export function montar(app) {
  // Meta verifica la URL del webhook una sola vez con este GET.
  app.get('/webhook', (req, res) => {
    if (req.query['hub.mode'] === 'subscribe' && req.query['hub.verify_token'] === config.waVerify)
      return res.send(req.query['hub.challenge']);
    res.sendStatus(403);
  });

  app.post('/webhook', (req, res) => {
    if (!firmaValida(req)) return res.sendStatus(401);
    res.sendStatus(200); // Meta exige respuesta rápida; el resto se hace después.
    for (const entrada of req.body?.entry || [])
      for (const cambio of entrada.changes || [])
        for (const m of cambio.value?.messages || []) {
          const texto = m.text?.body || m.button?.text || m.interactive?.button_reply?.title || '';
          recibir(m.from, texto).catch((e) => console.error('webhook:', e.message));
        }
  });

  if (SIMULADO && !config.demo) console.warn('⚠️ Falta WHATSAPP_TOKEN o WHATSAPP_PHONE_ID: los mensajes se simulan en consola.');
}
