import { config, costos, hoy, horaLocal } from './config.js';
import { db, ahora, ajuste } from './db.js';
import { escuchar } from './cola.js';
import { enviarMail, escapar } from './mail.js';
import { espacioDisco, diasVideos } from './videos.js';

/**
 * Control de saldos. Cada proveedor tiene un saldo base (el que informa su API, o el que cargaste a mano en el panel)
 * y se le descuenta lo gastado desde ese momento. Cada hora se corrige con el saldo real cuando el proveedor lo informa.
 * Para ElevenLabs el saldo se lleva en dólares equivalentes (caracteres restantes × precio por carácter de costos.json).
 */
const PROVEEDORES = {
  fal: {
    nombre: 'fal.ai (lip-sync)', porVideo: 2.0,
    async leer() {
      const r = await fetch('https://rest.alpha.fal.ai/billing/user_balance', { headers: { Authorization: `Key ${config.falKey}` } });
      if (!r.ok) throw new Error(`fal ${r.status}`);
      return { usd: Number(await r.text()) };
    },
  },
  elevenlabs: {
    nombre: 'ElevenLabs (voz)', porVideo: 0.015,
    async leer() {
      const r = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: { 'xi-api-key': config.elevenKey } });
      if (!r.ok) throw new Error(`elevenlabs ${r.status}`);
      const j = await r.json();
      const caracteres = j.character_limit - j.character_count;
      return { usd: (caracteres * costos().elevenlabs.por_mil_caracteres) / 1000, detalle: `${caracteres.toLocaleString('es-AR')} caracteres` };
    },
  },
  anthropic: { nombre: 'Anthropic (guion)', porVideo: 0.0002 },
  whatsapp: { nombre: 'WhatsApp (plantillas)', porVideo: 0 },
};

const usd = (n) => `US$ ${Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const gastadoDesde = (p, desde) =>
  db.prepare('SELECT COALESCE(SUM(monto),0) s FROM gastos WHERE proveedor=? AND fecha > ?').get(p, desde || '').s;

function costoPorVideo(p) {
  const filas = db.prepare(`SELECT costo_detalle FROM cartas WHERE video_listo_en IS NOT NULL ORDER BY video_listo_en DESC LIMIT 20`).all();
  const valores = filas.map((f) => JSON.parse(f.costo_detalle || '{}')[p]).filter((x) => x > 0);
  return valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : PROVEEDORES[p].porVideo;
}

export function videosPorDia() {
  const reales = db.prepare(`SELECT COUNT(*) n FROM cartas WHERE video_listo_en > ?`).get(new Date(Date.now() - 864e5).toISOString()).n;
  const estimados = Number(ajuste('videos_dia_estimados') || process.env.VIDEOS_DIA_ESTIMADOS || 40);
  return Math.max(reales, estimados);
}

function diasHastaNavidad() {
  const [a, m, d] = hoy().split('-').map(Number);
  const hoyUTC = Date.UTC(a, m - 1, d);
  return Math.max(1, Math.round((Date.UTC(a, 11, 25) - hoyUTC) / 864e5) + 1);
}

/** Todo lo que el panel y los mails necesitan saber de un proveedor. */
export function estadoProveedor(p) {
  const fila = db.prepare('SELECT * FROM saldos WHERE proveedor=?').get(p);
  const configurado = !!fila?.actualizado_en;
  const base = fila?.real_informado ?? fila?.cargado ?? 0;
  const saldo = base - gastadoDesde(p, fila?.actualizado_en);
  const porVideo = costoPorVideo(p);
  const consumoDia = porVideo * videosPorDia();
  const dias = consumoDia > 0 ? saldo / consumoDia : Infinity;
  const faltan = diasHastaNavidad();
  const recarga = consumoDia > 0 ? Math.max(0, Math.ceil(((faltan * consumoDia - saldo) * 1.1) / 5) * 5) : 0;
  return {
    proveedor: p, nombre: PROVEEDORES[p].nombre, configurado, saldo, porVideo, consumoDia, dias,
    videosCubiertos: porVideo > 0 ? Math.max(0, Math.floor(saldo / porVideo)) : null,
    recargaHasta25: recarga, diasHasta25: faltan,
    automatico: !!PROVEEDORES[p].leer, detalle: ajuste(`saldo_detalle_${p}`) || '',
    actualizadoEn: fila?.actualizado_en, link: costos().recarga?.[p] || '',
  };
}
export const estadoSaldos = () => Object.keys(PROVEEDORES).map(estadoProveedor);

/** Carga manual desde el panel (o cuando recargás un proveedor sin API de saldo). */
export function cargarSaldo(p, monto) {
  if (!PROVEEDORES[p]) throw new Error('Proveedor desconocido');
  db.prepare('UPDATE saldos SET cargado=?, real_informado=NULL, actualizado_en=? WHERE proveedor=?').run(Number(monto), ahora(), p);
  for (const tipo of ['2dias', 'medio', '402']) db.prepare('DELETE FROM alertas WHERE clave=?').run(`${p}:${tipo}`);
}

export async function actualizarReales() {
  for (const [p, prov] of Object.entries(PROVEEDORES)) {
    if (!prov.leer) continue;
    try {
      const { usd: real, detalle } = await prov.leer();
      db.prepare('UPDATE saldos SET real_informado=?, actualizado_en=? WHERE proveedor=?').run(real, ahora(), p);
      if (detalle) ajuste(`saldo_detalle_${p}`, detalle);
    } catch (e) { console.error(`saldo ${p}:`, e.message); }
  }
}

// ---------- Alertas ----------
async function alerta(clave, asunto, html) {
  const ultima = db.prepare('SELECT enviada_en FROM alertas WHERE clave=?').get(clave)?.enviada_en;
  if (ultima && Date.now() - new Date(ultima).getTime() < 6 * 3600e3) return; // máximo una cada 6 h
  db.prepare('INSERT INTO alertas (clave, enviada_en) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET enviada_en=excluded.enviada_en').run(clave, ahora());
  await enviarMail(asunto, html);
}

function fichaHtml(e, extra = '') {
  return `<table cellpadding="6" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:15px">
    <tr><td><b>Proveedor</b></td><td>${escapar(e.nombre)}</td></tr>
    <tr><td><b>Saldo restante</b></td><td>${usd(e.saldo)} ${e.detalle ? `(${escapar(e.detalle)})` : ''}</td></tr>
    <tr><td><b>Videos que cubre</b></td><td>${e.videosCubiertos ?? '—'} (a ${usd(e.porVideo)} por video)</td></tr>
    <tr><td><b>Alcanza para</b></td><td>${Number.isFinite(e.dias) ? `${e.dias.toFixed(1)} días` : '—'} (calculado con ${videosPorDia()} videos por día)</td></tr>
    <tr><td><b>Recarga recomendada</b></td><td><b>${usd(e.recargaHasta25)}</b> para llegar al 25 de diciembre (faltan ${e.diasHasta25} días)</td></tr>
    <tr><td><b>Recargar acá</b></td><td><a href="${e.link}">${e.link}</a></td></tr>
  </table>${extra}
  <p style="font-family:Arial;color:#666">Después de recargar, si el proveedor no informa el saldo solo, cargalo en el panel: <a href="${config.urlPublica}/admin">${config.urlPublica}/admin</a></p>`;
}

export async function revisarSaldos() {
  for (const e of estadoSaldos()) {
    if (!e.configurado || !Number.isFinite(e.dias) || e.porVideo <= 0) continue;
    if (e.dias < 0.5)
      await alerta(`${e.proveedor}:medio`, `🔴 URGENTE: a ${e.nombre} le queda menos de medio día de saldo`, fichaHtml(e));
    else if (e.dias < 2)
      await alerta(`${e.proveedor}:2dias`, `🟠 A ${e.nombre} le quedan menos de 2 días de saldo`, fichaHtml(e));
  }
}

async function sinSaldo(error) {
  const p = error.proveedor;
  if (PROVEEDORES[p]?.leer) await actualizarReales();
  const e = estadoProveedor(p);
  await alerta(`${p}:402`, `⛔ ${e.nombre} se quedó SIN SALDO: los videos están en pausa`,
    fichaHtml(e, `<p style="font-family:Arial"><b>La cola quedó en pausa</b> para no perder cartas. Recargá y tocá <b>Reanudar</b> en el panel.</p>
      <p style="font-family:Arial;color:#666">Respuesta del proveedor: ${escapar(error.message)}</p>`));
}

// ---------- Resumen diario (22 h) ----------
export function resumenDelDia(dia = hoy()) {
  const desde = new Date(`${dia}T00:00:00-03:00`).toISOString();
  const cuenta = (sql, ...a) => db.prepare(sql).get(...a).n;
  return {
    dia,
    cartas: cuenta('SELECT COUNT(*) n FROM cartas WHERE creada_en >= ?', desde),
    reclamadas: cuenta('SELECT COUNT(*) n FROM cartas WHERE padre_escribio_en >= ?', desde),
    videos: cuenta('SELECT COUNT(*) n FROM cartas WHERE video_listo_en >= ?', desde),
    enviados: cuenta('SELECT COUNT(*) n FROM cartas WHERE enviada_en >= ?', desde),
    revision: cuenta(`SELECT COUNT(*) n FROM cartas WHERE estado='revision_manual'`),
    errores: cuenta(`SELECT COUNT(*) n FROM cartas WHERE estado='error' AND creada_en >= ?`, desde),
    gasto: db.prepare('SELECT proveedor, SUM(monto) total FROM gastos WHERE fecha >= ? GROUP BY proveedor').all(desde),
  };
}

async function mandarResumen() {
  const r = resumenDelDia();
  const total = r.gasto.reduce((s, g) => s + g.total, 0);
  const saldos = estadoSaldos().filter((e) => e.configurado);
  await enviarMail(`🎅 Resumen del ${r.dia}: ${r.videos} videos, ${usd(total)}`, `
    <div style="font-family:Arial,sans-serif;font-size:15px">
    <h2 style="color:#b3121f">Papá Noel te responde · resumen del ${r.dia}</h2>
    <p>Cartas escritas en el tótem: <b>${r.cartas}</b><br>Pedidas por WhatsApp: <b>${r.reclamadas}</b><br>
    Videos generados: <b>${r.videos}</b> · enviados: <b>${r.enviados}</b><br>
    Esperando revisión manual: <b>${r.revision}</b> · con error: <b>${r.errores}</b></p>
    <p>Gasto del día: <b>${usd(total)}</b> ${r.gasto.map((g) => `· ${g.proveedor} ${usd(g.total)}`).join(' ')}</p>
    <h3>Saldos</h3>
    <table cellpadding="6" border="1" style="border-collapse:collapse">
      <tr><th>Proveedor</th><th>Saldo</th><th>Videos</th><th>Días</th><th>Recarga al 25/12</th></tr>
      ${saldos.map((e) => `<tr><td>${escapar(e.nombre)}</td><td>${usd(e.saldo)}</td><td>${e.videosCubiertos ?? '—'}</td>
        <td>${Number.isFinite(e.dias) ? e.dias.toFixed(1) : '—'}</td><td>${e.recargaHasta25 ? `<a href="${e.link}">${usd(e.recargaHasta25)}</a>` : '—'}</td></tr>`).join('')}
    </table>
    ${discoHtml()}
    <p><a href="${config.urlPublica}/admin">Abrir el panel</a></p></div>`);
}

function discoHtml() {
  const d = espacioDisco();
  const libre = d.libreGB == null ? '—' : `${d.libreGB.toFixed(1)} GB libres de ${d.totalGB.toFixed(1)} GB`;
  const alerta = d.libreGB != null && (d.libreGB < 1 || d.pctLibre < 0.15);
  return `<h3>Espacio para videos</h3><p${alerta ? ' style="color:#b3121f"' : ''}>${libre} · ${d.archivos} videos guardados (${d.videosGB.toFixed(2)} GB).
    Se borran solos a los ${diasVideos()} días: si los querés guardar, bajalos desde el panel → Cartas → Descargar videos (ZIP).</p>`;
}

/** Aviso si el disco del servidor se está llenando (máximo uno cada 6 h). */
async function revisarDisco() {
  const d = espacioDisco();
  if (d.libreGB != null && (d.libreGB < 1 || d.pctLibre < 0.15))
    await alerta('disco', `💾 Se está llenando el disco de los videos: quedan ${d.libreGB.toFixed(1)} GB`,
      `<div style="font-family:Arial,sans-serif;font-size:15px">${discoHtml()}<p>Bajá los videos desde el panel y, si hace falta, agrandá el disco (Volume) en Railway.</p></div>`);
}

export function montar() {
  escuchar('sinSaldo', sinSaldo);
  let pendiente = false;
  escuchar('gasto', async () => {
    if (pendiente) return;
    pendiente = true;
    setTimeout(() => { pendiente = false; revisarSaldos().catch((e) => console.error('saldos:', e.message)); }, 5000);
  });

  const cadaHora = () => { actualizarReales().then(revisarSaldos).catch((e) => console.error('saldos:', e.message)); revisarDisco().catch((e) => console.error('disco:', e.message)); };
  cadaHora();
  setInterval(cadaHora, 3600e3);

  setInterval(() => {
    if (horaLocal() >= 22 && ajuste('resumen_enviado') !== hoy()) {
      ajuste('resumen_enviado', hoy());
      mandarResumen().catch((e) => console.error('resumen:', e.message));
    }
  }, 60e3);
}
