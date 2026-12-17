import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import express from 'express';
import { config, RUTAS } from './config.js';
import { db, ajuste, getCarta, actualizarCarta, videosHoy } from './db.js';
import { emitir, generandoAhora, modoEnsayo } from './cola.js';
import { espacioDisco, diasConVideos, enviarZip, diasVideos } from './videos.js';
import { estadoSaldos, cargarSaldo, actualizarReales, resumenDelDia, videosPorDia } from './creditos.js';

const COOKIE = 'pn_admin';
const DURACION = 12 * 3600e3;

const firmar = (venc) => crypto.createHmac('sha256', config.adminPassword).update(String(venc)).digest('hex');
export function sesionValida(req) {
  const m = (req.headers.cookie || '').match(new RegExp(`${COOKIE}=(\\d+)\\.([a-f0-9]{64})`));
  if (!m || Number(m[1]) < Date.now()) return false;
  const esperado = firmar(m[1]);
  return crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(esperado));
}
function igualSeguro(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

const intentos = new Map(); // freno simple a la fuerza bruta: 5 intentos por IP cada 15 min

export function montar(app) {
  const r = express.Router();
  app.get('/admin', (_req, res) => res.sendFile(path.join(RUTAS.public, 'admin', 'index.html')));
  app.use('/admin/api', r);

  r.post('/login', (req, res) => {
    if (!config.adminPassword) return res.status(503).json({ error: 'Falta ADMIN_PASSWORD en el .env' });
    const ip = req.ip;
    const t = intentos.get(ip) || { n: 0, desde: Date.now() };
    if (Date.now() - t.desde > 15 * 60e3) Object.assign(t, { n: 0, desde: Date.now() });
    if (t.n >= 5) return res.status(429).json({ error: 'Demasiados intentos. Probá en 15 minutos.' });
    if (!igualSeguro(req.body?.password || '', config.adminPassword)) {
      t.n++; intentos.set(ip, t);
      return res.status(401).json({ error: 'Contraseña incorrecta' });
    }
    intentos.delete(ip);
    const venc = Date.now() + DURACION;
    const seguro = config.urlPublica.startsWith('https') ? '; Secure' : '';
    res.setHeader('Set-Cookie', `${COOKIE}=${venc}.${firmar(venc)}; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=${DURACION / 1000}${seguro}`);
    res.json({ ok: true });
  });
  r.post('/logout', (_req, res) => { res.setHeader('Set-Cookie', `${COOKIE}=; Path=/admin; Max-Age=0`); res.json({ ok: true }); });

  r.use((req, res, next) => (config.adminPassword && sesionValida(req) ? next() : res.status(401).json({ error: 'Sesión vencida' })));

  r.get('/resumen', (_req, res) => {
    const porEstado = Object.fromEntries(db.prepare('SELECT estado, COUNT(*) n FROM cartas GROUP BY estado').all().map((f) => [f.estado, f.n]));
    const totalGasto = db.prepare('SELECT COALESCE(SUM(monto),0) s FROM gastos').get().s;
    const videos = db.prepare('SELECT COUNT(*) n, AVG(costo_estimado) c, AVG(segundos_generacion) s FROM cartas WHERE video_listo_en IS NOT NULL').get();
    res.json({
      demo: config.demo, ensayo: modoEnsayo(), pausa: ajuste('pausa') === '1', pausaMotivo: ajuste('pausa_motivo') || '',
      porEstado, generando: generandoAhora(), videosHoy: videosHoy(), limiteDia: config.limiteDia,
      videosPorDia: videosPorDia(), totalGasto, costoPromedio: videos.c || 0, segundosPromedio: videos.s || 0,
      hoy: resumenDelDia(), saldos: estadoSaldos(), lipsync: config.lipsyncModelo,
      disco: espacioDisco(), diasVideos: diasVideos(),
    });
  });

  r.get('/cartas', (req, res) => {
    const where = [], args = [];
    if (req.query.estado) { where.push('estado = ?'); args.push(req.query.estado); }
    if (req.query.q) {
      where.push('(codigo LIKE ? OR nombre LIKE ? OR texto LIKE ? OR telefono LIKE ?)');
      const q = `%${req.query.q}%`; args.push(q, q, q, q);
    }
    const sql = `SELECT codigo, nombre, texto, regalos, modo, creada_en, estado, telefono, guion, motivo, video,
      costo_estimado, intentos, error, generar_desde, enviada_en, segundos_generacion
      FROM cartas ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 300`;
    res.json(db.prepare(sql).all(...args));
  });

  const accion = (fn) => (req, res) => {
    const c = getCarta(req.params.codigo);
    if (!c) return res.status(404).json({ error: 'No existe' });
    try { fn(c, req.body || {}); res.json(getCarta(c.codigo)); } catch (e) { res.status(400).json({ error: e.message }); }
  };
  r.post('/cartas/:codigo/aprobar', accion((c, b) => {
    const guion = String(b.guion || c.guion || '').trim();
    if (!guion) throw new Error('El guion está vacío');
    if (guion.split(/\s+/).length > 45) throw new Error('El guion es muy largo (máximo 45 palabras)');
    actualizarCarta(c.codigo, { guion, estado: 'en_cola', error: null, motivo: (c.motivo || '') + ' · aprobado a mano' });
  }));
  r.post('/cartas/:codigo/rechazar', accion((c) => {
    actualizarCarta(c.codigo, { estado: 'descartada', motivo: (c.motivo || '') + ' · rechazado a mano' });
    emitir('descartada', getCarta(c.codigo));
  }));
  r.post('/cartas/:codigo/reintentar', accion((c) => {
    if (c.video && c.estado === 'error') return emitir('videoListo', c); // ya hay video: solo falta mandarlo
    actualizarCarta(c.codigo, { estado: 'en_cola', error: null });
  }));

  r.get('/video/:codigo', (req, res) => {
    const c = getCarta(req.params.codigo);
    const archivo = c?.video && path.join(RUTAS.videos, c.video);
    if (!archivo || !fs.existsSync(archivo)) return res.sendStatus(404);
    res.sendFile(archivo);
  });

  r.post('/pausa', (req, res) => {
    ajuste('pausa', req.body?.pausa ? '1' : '0');
    if (!req.body?.pausa) ajuste('pausa_motivo', '');
    else ajuste('pausa_motivo', 'Pausado a mano desde el panel.');
    res.json({ pausa: ajuste('pausa') === '1' });
  });

  r.post('/ensayo', (req, res) => { ajuste('ensayo', req.body?.ensayo ? '1' : '0'); res.json({ ensayo: modoEnsayo() }); });

  r.post('/saldos', async (req, res) => {
    try {
      if (req.body?.actualizar) await actualizarReales();
      else cargarSaldo(req.body?.proveedor, req.body?.monto);
      if (req.body?.videosDia) ajuste('videos_dia_estimados', Number(req.body.videosDia));
      res.json(estadoSaldos());
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  r.post('/videos-dia', (req, res) => { ajuste('videos_dia_estimados', Math.max(1, Number(req.body?.n) || 40)); res.json({ ok: true }); });

  r.get('/videos-dias', (_req, res) => res.json(diasConVideos()));
  r.get('/videos.zip', async (req, res) => {
    const dia = /^\d{4}-\d{2}-\d{2}$/.test(req.query.dia || '') ? req.query.dia : null;
    try { await enviarZip(res, dia); } catch (e) { console.error('zip:', e.message); if (!res.headersSent) res.status(500).json({ error: e.message }); else res.destroy(); }
  });

  r.get('/telefonos.csv', (_req, res) => {
    const filas = db.prepare(`SELECT t.telefono, t.acepto_bases_en, GROUP_CONCAT(DISTINCT c.nombre) nombres, COUNT(c.id) cartas
      FROM telefonos t LEFT JOIN cartas c ON c.telefono = t.telefono GROUP BY t.telefono ORDER BY t.acepto_bases_en`).all();
    const csv = ['telefono,primer_contacto,nombres,cartas',
      ...filas.map((f) => [f.telefono, f.acepto_bases_en, `"${(f.nombres || '').replace(/"/g, '""')}"`, f.cartas].join(','))].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="telefonos-papanoel.csv"');
    res.send('﻿' + csv);
  });
}
