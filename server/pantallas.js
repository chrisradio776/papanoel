// Pantallas (TV / tablets con la app Kiosco Tótem) y página pública de descargas.
//  - Cada pantalla tiene un código de 4 números. En la app se escribe el código y carga el link.
//    Si el link de un código se cambia acá, los equipos que lo usan se actualizan solos (~1 min).
//  - /descargas: página pública con APKs y links, cada uno con su QR.
//  - /apk: link corto al APK de la app (para la app "Downloader" del TV).
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import QRCode from 'qrcode';
import { config, RUTAS } from './config.js';
import { db, ahora } from './db.js';
import { sesionValida } from './admin.js';

export const APK_KIOSCO = 'https://github.com/chrisradio776/papanoel/releases/download/kiosco-apk/KioscoTotem.apk';

db.exec(`
CREATE TABLE IF NOT EXISTS pantallas (
  codigo TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  url TEXT NOT NULL,
  creada_en TEXT NOT NULL,
  actualizada_en TEXT NOT NULL,
  visto_en TEXT,
  equipos INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS descargas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  url TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'link',   -- apk | link
  descripcion TEXT DEFAULT '',
  orden INTEGER DEFAULT 0
);
`);
if (!db.prepare('SELECT COUNT(*) n FROM descargas').get().n) {
  db.prepare('INSERT INTO descargas (nombre, url, tipo, descripcion, orden) VALUES (?,?,?,?,?)')
    .run('Kiosco Tótem (app para TV y tablets)', APK_KIOSCO, 'apk',
      'Muestra una página a pantalla completa. Se configura con un código.', 0);
}

const limpiarUrl = (u) => {
  let s = String(u || '').trim().replace(/\s/g, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try { return new URL(s).toString(); } catch { return ''; }
};
const texto = (t, max = 80) => String(t || '').trim().slice(0, max);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function codigoLibre() {
  for (let i = 0; i < 1000; i++) {
    const c = String(crypto.randomInt(1000, 10000));
    if (!db.prepare('SELECT 1 FROM pantallas WHERE codigo=?').get(c)) return c;
  }
  throw new Error('No quedan códigos libres');
}

// Freno simple a quien prueba códigos al azar: 60 consultas por minuto por IP.
const consultas = new Map();
function frenar(req, res, next) {
  const t = consultas.get(req.ip) || { n: 0, desde: Date.now() };
  if (Date.now() - t.desde > 60e3) Object.assign(t, { n: 0, desde: Date.now() });
  t.n++; consultas.set(req.ip, t);
  if (consultas.size > 5000) consultas.clear();
  return t.n > 60 ? res.status(429).json({ error: 'Demasiadas consultas' }) : next();
}

export function montar(app) {
  // ---------- Público ----------
  app.get('/api/pantalla/:codigo', frenar, (req, res) => {
    const p = db.prepare('SELECT codigo, nombre, url, actualizada_en FROM pantallas WHERE codigo=?')
      .get(String(req.params.codigo).replace(/\D/g, ''));
    if (!p) return res.status(404).json({ error: 'Ese código no existe' });
    db.prepare('UPDATE pantallas SET visto_en=? WHERE codigo=?').run(ahora(), p.codigo);
    res.set('Cache-Control', 'no-store').json(p);
  });

  app.get('/apk', (_req, res) => res.redirect(APK_KIOSCO));

  app.get('/descargas', async (_req, res) => {
    const filas = db.prepare('SELECT * FROM descargas ORDER BY orden, id').all();
    const tarjetas = await Promise.all(filas.map(async (d) => {
      const qr = await QRCode.toString(d.url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      return `<article>
        <div class="qr">${qr}</div>
        <div class="info">
          <span class="tipo ${d.tipo}">${d.tipo === 'apk' ? 'APP ANDROID' : 'PÁGINA'}</span>
          <h2>${esc(d.nombre)}</h2>
          ${d.descripcion ? `<p>${esc(d.descripcion)}</p>` : ''}
          <a class="btn" href="${esc(d.url)}">${d.tipo === 'apk' ? '⬇ Descargar' : 'Abrir'}</a>
          <small>${esc(d.url)}</small>
        </div></article>`;
    }));
    const corto = `${config.urlPublica}/apk`;
    res.send(`<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Descargas</title>
<style>
  body{margin:0;font-family:system-ui,sans-serif;background:#f3f1ec;color:#222}
  header{background:#b3122e;color:#fff;padding:22px;text-align:center}
  header h1{margin:0;font-size:28px}
  main{max-width:900px;margin:auto;padding:18px}
  article{display:flex;gap:18px;background:#fff;border-radius:14px;padding:16px;margin-bottom:14px;border:1px solid #ddd;align-items:center}
  .qr svg{width:150px;height:150px;display:block}
  .info{flex:1;min-width:0}
  h2{margin:6px 0}
  .tipo{font-size:12px;font-weight:800;padding:3px 8px;border-radius:6px;background:#2f7a3a;color:#fff}
  .tipo.apk{background:#b3122e}
  .btn{display:inline-block;margin:8px 0;padding:12px 22px;background:#2f7a3a;color:#fff;border-radius:10px;text-decoration:none;font-weight:700;font-size:18px}
  small{display:block;color:#888;word-break:break-all}
  .tv{background:#fff8e1;border:1px solid #e6c96b;border-radius:14px;padding:16px;margin-bottom:14px}
  .tv code{font-size:20px;background:#fff;padding:2px 8px;border-radius:6px}
  @media(max-width:560px){article{flex-direction:column;text-align:center}}
</style></head><body>
<header><h1>Descargas</h1></header>
<main>
  <div class="tv"><b>📺 ¿Instalás en un TV?</b> Abrí la app <b>Downloader</b> en el TV y escribí:
    <code>${esc(corto)}</code></div>
  ${tarjetas.join('') || '<p>No hay descargas todavía.</p>'}
</main></body></html>`);
  });

  // ---------- Panel (con la misma contraseña del panel) ----------
  app.get('/admin/pantallas', (_req, res) => res.sendFile(path.join(RUTAS.public, 'admin', 'pantallas.html')));
  const r = express.Router();
  app.use('/admin/pantallas-api', r);
  r.use((req, res, next) => (config.adminPassword && sesionValida(req) ? next() : res.status(401).json({ error: 'Sesión vencida' })));

  r.get('/', (_req, res) => res.json({
    pantallas: db.prepare('SELECT * FROM pantallas ORDER BY nombre COLLATE NOCASE').all(),
    descargas: db.prepare('SELECT * FROM descargas ORDER BY orden, id').all(),
    urlPublica: config.urlPublica,
  }));

  r.post('/pantallas', (req, res) => {
    const nombre = texto(req.body?.nombre), url = limpiarUrl(req.body?.url);
    if (!nombre || !url) return res.status(400).json({ error: 'Faltan el nombre o el link' });
    let codigo = String(req.body?.codigo || '').replace(/\D/g, '');
    if (codigo) {
      if (codigo.length < 3 || codigo.length > 8) return res.status(400).json({ error: 'El código tiene que tener entre 3 y 8 números' });
      if (db.prepare('SELECT 1 FROM pantallas WHERE codigo=?').get(codigo)) return res.status(400).json({ error: 'Ese código ya está usado' });
    } else codigo = codigoLibre();
    db.prepare('INSERT INTO pantallas (codigo, nombre, url, creada_en, actualizada_en) VALUES (?,?,?,?,?)')
      .run(codigo, nombre, url, ahora(), ahora());
    res.json({ codigo });
  });

  r.post('/pantallas/:codigo', (req, res) => {
    const nombre = texto(req.body?.nombre), url = limpiarUrl(req.body?.url);
    if (!nombre || !url) return res.status(400).json({ error: 'Faltan el nombre o el link' });
    const r2 = db.prepare('UPDATE pantallas SET nombre=?, url=?, actualizada_en=? WHERE codigo=?')
      .run(nombre, url, ahora(), req.params.codigo);
    res.json({ ok: r2.changes > 0 });
  });

  r.post('/pantallas/:codigo/borrar', (req, res) => {
    db.prepare('DELETE FROM pantallas WHERE codigo=?').run(req.params.codigo);
    res.json({ ok: true });
  });

  r.post('/descargas', (req, res) => {
    const nombre = texto(req.body?.nombre), url = limpiarUrl(req.body?.url);
    if (!nombre || !url) return res.status(400).json({ error: 'Faltan el nombre o el link' });
    const tipo = req.body?.tipo === 'apk' ? 'apk' : 'link';
    const descripcion = texto(req.body?.descripcion, 200);
    const orden = Number(req.body?.orden) || 0;
    if (req.body?.id) {
      db.prepare('UPDATE descargas SET nombre=?, url=?, tipo=?, descripcion=?, orden=? WHERE id=?')
        .run(nombre, url, tipo, descripcion, orden, Number(req.body.id));
    } else {
      db.prepare('INSERT INTO descargas (nombre, url, tipo, descripcion, orden) VALUES (?,?,?,?,?)')
        .run(nombre, url, tipo, descripcion, orden);
    }
    res.json({ ok: true });
  });

  r.post('/descargas/:id/borrar', (req, res) => {
    db.prepare('DELETE FROM descargas WHERE id=?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  r.get('/qr', async (req, res) => {
    const u = String(req.query.u || '').slice(0, 2000);
    res.type('image/svg+xml').send(await QRCode.toString(u || ' ', { type: 'svg', margin: 1 }));
  });
}
