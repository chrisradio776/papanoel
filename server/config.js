import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (fs.existsSync(path.join(RAIZ, '.env'))) process.loadEnvFile(path.join(RAIZ, '.env'));

const e = process.env;
const bool = (v) => String(v).toLowerCase() === 'true';

export const config = {
  demo: bool(e.DEMO),
  puerto: Number(e.PORT || e.PUERTO || 3000),
  urlPublica: (e.URL_PUBLICA || 'http://localhost:3000').replace(/\/$/, ''),
  anthropicKey: e.ANTHROPIC_API_KEY,
  modeloGuion: e.MODELO_GUION || 'claude-haiku-5-5',
  elevenKey: e.ELEVENLABS_API_KEY,
  vozId: e.ELEVENLABS_VOZ_ID,
  elevenModelo: e.ELEVENLABS_MODELO || 'eleven_flash_v2_5',
  elevenSttModelo: e.ELEVENLABS_STT_MODELO || 'scribe_v1',
  falKey: e.FAL_KEY,
  lipsyncModelo: e.LIPSYNC_MODELO || 'sync2',
  lipsyncAlto: Number(e.LIPSYNC_ALTO || 1280),
  waToken: e.WHATSAPP_TOKEN,
  waPhoneId: e.WHATSAPP_PHONE_ID,
  waVerify: e.WHATSAPP_VERIFY_TOKEN,
  waNumero: (e.WHATSAPP_NUMERO || '').replace(/\D/g, ''),
  waPlantilla: e.WHATSAPP_PLANTILLA,
  mailAlertas: e.MAIL_ALERTAS || 'reflexavproductora@gmail.com',
  smtpUsuario: e.SMTP_USUARIO,
  smtpClave: e.SMTP_CLAVE,
  resendKey: e.RESEND_API_KEY,
  adminPassword: e.ADMIN_PASSWORD,
  limiteDia: Number(e.LIMITE_VIDEOS_DIA || 100),
  concurrencia: Number(e.CONCURRENCIA || 2),
  zona: e.ZONA_HORARIA || 'America/Argentina/Jujuy',
};

export const RUTAS = {
  data: path.join(RAIZ, 'data'),
  videos: path.join(RAIZ, 'data', 'videos'),
  tmp: path.join(RAIZ, 'data', 'tmp'),
  assets: path.join(RAIZ, 'assets'),
  public: path.join(RAIZ, 'public'),
};
for (const d of [RUTAS.data, RUTAS.videos, RUTAS.tmp]) fs.mkdirSync(d, { recursive: true });

/** costos.json se relee cada vez, así se puede editar sin reiniciar. */
export function costos() {
  return JSON.parse(fs.readFileSync(path.join(RAIZ, 'costos.json'), 'utf8'));
}

/** Fecha local (Jujuy) en formato AAAA-MM-DD. */
export function hoy(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: config.zona }).format(d);
}
export function horaLocal(d = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: config.zona, hour: '2-digit', hour12: false }).format(d));
}
