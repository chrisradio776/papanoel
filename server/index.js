import express from 'express';
import path from 'node:path';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { config, RUTAS } from './config.js';
import { db, ahora, getCarta } from './db.js';
import { iniciarCola, encolar } from './cola.js';
import { transcribir } from './pipeline/voz.js';

const app = express();
app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));

const REGALOS = ['bici', 'pelota', 'muñeca', 'autito', 'videojuego', 'libro', 'peluche', 'juego de mesa',
  'dinosaurio', 'patines', 'tablet', 'robot', 'pintura y colores', 'cocinita', 'guitarra', 'pileta'];
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function nuevoCodigo() {
  for (;;) {
    const c = Array.from(crypto.randomBytes(4), (b) => ALFABETO[b % ALFABETO.length]).join('');
    if (!getCarta(c)) return c;
  }
}
const limpiarNombre = (n) => {
  const p = String(n || '').normalize('NFC').replace(/[^\p{L}' -]/gu, '').trim().split(/\s+/)[0] || '';
  return p.slice(0, 20).charAt(0).toUpperCase() + p.slice(1, 20).toLowerCase();
};

export const linkWhatsapp = (nombre, codigo) =>
  `https://wa.me/${config.waNumero}?text=${encodeURIComponent(`Quiero la respuesta de Papá Noel para ${nombre} (código ${codigo})`)}`;

app.get('/api/kiosco', (_req, res) => res.json({ demo: config.demo, regalos: REGALOS }));

app.post('/api/cartas', async (req, res) => {
  const nombre = limpiarNombre(req.body.nombre);
  if (!nombre) return res.status(400).json({ error: 'Falta el nombre' });
  const texto = String(req.body.texto || '').slice(0, 1500);
  const regalos = (Array.isArray(req.body.regalos) ? req.body.regalos : []).filter((r) => REGALOS.includes(r)).slice(0, 3);
  const codigo = nuevoCodigo();
  db.prepare(`INSERT INTO cartas (codigo, nombre, texto, regalos, modo, creada_en, estado) VALUES (?,?,?,?,?,?,?)`)
    .run(codigo, nombre, texto, JSON.stringify(regalos), String(req.body.modo || ''), ahora(), 'esperando_padre');
  if (config.demo) encolar(codigo);
  const link = linkWhatsapp(nombre, codigo);
  const qr = config.demo ? null : await QRCode.toString(link, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
  res.json({ codigo, nombre, demo: config.demo, qr });
});

// Solo para el modo demo: el tótem consulta si el video ya está.
app.get('/api/cartas/:codigo/estado', (req, res) => {
  const c = getCarta(req.params.codigo);
  if (!c) return res.status(404).json({ error: 'no existe' });
  res.json({ estado: c.estado, video: config.demo && c.video ? `/videos/${c.video}` : null });
});

app.post('/api/transcribir', express.raw({ type: 'audio/*', limit: '5mb' }), async (req, res) => {
  try { res.json({ texto: await transcribir(req.body, req.headers['content-type']) }); }
  catch (e) { console.error('transcribir:', e.message); res.status(500).json({ error: 'No se pudo transcribir' }); }
});

// En producción los videos no son públicos (se mandan por WhatsApp; el panel los ve con contraseña).
if (config.demo) app.use('/videos', express.static(RUTAS.videos, { maxAge: '1h' }));
app.get('/bases', (_req, res) => res.sendFile(path.join(RUTAS.public, 'bases.html')));
app.get('/', (_req, res) => res.redirect('/kiosco/'));
app.use(express.static(RUTAS.public));

export { app };
const modulos = await Promise.allSettled([import('./whatsapp.js'), import('./creditos.js'), import('./admin.js'), import('./pantallas.js')]);
for (const m of modulos) if (m.status === 'fulfilled' && m.value.montar) m.value.montar(app);
  else if (m.status === 'rejected' && m.reason.code !== 'ERR_MODULE_NOT_FOUND') console.error(m.reason);

iniciarCola();
app.listen(config.puerto, () =>
  console.log(`🎅 Papá Noel escuchando en http://localhost:${config.puerto}  (DEMO=${config.demo})`));
