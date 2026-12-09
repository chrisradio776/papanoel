import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { config, RUTAS } from './config.js';

let transporte;

/**
 * Manda un mail a MAIL_ALERTAS. Usa Resend si hay RESEND_API_KEY; si no, Gmail (SMTP_USUARIO + contraseña de aplicación).
 * Sin ninguno configurado, lo deja escrito en data/mails.log para no perderlo.
 */
export async function enviarMail(asunto, html) {
  const para = config.mailAlertas;
  try {
    if (config.resendKey) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.resendKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: 'Papá Noel Annuar <onboarding@resend.dev>', to: [para], subject: asunto, html }),
      });
      if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
      return true;
    }
    if (config.smtpUsuario && config.smtpClave) {
      transporte ||= nodemailer.createTransport({ service: 'gmail', auth: { user: config.smtpUsuario, pass: config.smtpClave } });
      await transporte.sendMail({ from: `"Papá Noel Annuar" <${config.smtpUsuario}>`, to: para, subject: asunto, html });
      return true;
    }
  } catch (e) {
    console.error('mail:', e.message);
  }
  fs.appendFileSync(path.join(RUTAS.data, 'mails.log'),
    `\n===== ${new Date().toISOString()} · ${asunto}\n${html.replace(/<[^>]+>/g, ' ').replace(/\s+\n/g, '\n')}\n`);
  console.log(`[mail no enviado, quedó en data/mails.log] ${asunto}`);
  return false;
}

export const escapar = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
