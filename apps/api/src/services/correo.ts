/**
 * Correos que manda KiosFood (recuperar contraseña y bienvenida).
 * Se configura con SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS y MAIL_FROM en el .env.
 */
import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../env.js';

export interface Correo { to: string; subject: string; text: string; html: string }

let transporte: Transporter | null = null;
let enviarFalso: ((c: Correo) => Promise<void>) | null = null;
/** Solo para pruebas: guarda los correos en vez de mandarlos. */
export function _usarCorreoFalso(f: ((c: Correo) => Promise<void>) | null) { enviarFalso = f; }

export const correoActivo = () => !!enviarFalso || !!env.smtp;

export async function enviarCorreo(c: Correo): Promise<void> {
  if (enviarFalso) return enviarFalso(c);
  if (!env.smtp) throw new Error('El correo no está configurado (SMTP_HOST)');
  transporte ??= nodemailer.createTransport({
    host: env.smtp.host, port: env.smtp.port, secure: env.smtp.port === 465,
    auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
  });
  await transporte.sendMail({ from: env.smtp.from, to: c.to, subject: c.subject, text: c.text, html: c.html });
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plantilla simple que se ve bien en Gmail y Outlook (tablas y estilos en línea). */
export function plantilla(p: { titulo: string; parrafos: string[]; boton?: { texto: string; url: string }; pie?: string }) {
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#FFF7EE;font-family:Arial,Helvetica,sans-serif;color:#2A1A10">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFF7EE;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:#FF5A1F;padding:18px 24px;color:#fff;font-size:20px;font-weight:bold">KiosFood</td></tr>
<tr><td style="padding:24px">
<h1 style="font-size:20px;margin:0 0 12px">${esc(p.titulo)}</h1>
${p.parrafos.map((x) => `<p style="font-size:15px;line-height:1.5;margin:0 0 12px">${esc(x)}</p>`).join('')}
${p.boton ? `<p style="margin:20px 0"><a href="${esc(p.boton.url)}" style="background:#FF5A1F;color:#fff;text-decoration:none;font-weight:bold;padding:14px 22px;border-radius:12px;display:inline-block">${esc(p.boton.texto)}</a></p>
<p style="font-size:12px;color:#7A6A5E;line-height:1.5;margin:0">Si el botón no funciona, copia este link en tu navegador:<br><span style="word-break:break-all">${esc(p.boton.url)}</span></p>` : ''}
</td></tr>
<tr><td style="padding:14px 24px;background:#FFF1E3;font-size:12px;color:#7A6A5E">${esc(p.pie ?? 'Recibiste este correo porque tienes una cuenta en KiosFood.')}${env.soporteEmail ? ` · Soporte: ${esc(env.soporteEmail)}` : ''}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [p.titulo, '', ...p.parrafos, ...(p.boton ? ['', `${p.boton.texto}: ${p.boton.url}`] : []), '', p.pie ?? ''].join('\n');
  return { html, text };
}
