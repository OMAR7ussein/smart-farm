import { config } from '../config.js'
import { emailTexts } from '../i18n/emails.js'
import { sendMail } from './mailer.js'

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '')
}

/** Builds a simple, client-safe HTML email (inline styles, RTL for Arabic) plus a plain-text version. */
function render(language, key, vars, link) {
  const lang = emailTexts[language] ? language : 'AR'
  const t = emailTexts[lang][key]
  const dir = lang === 'AR' ? 'rtl' : 'ltr'
  const safeVars = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, escapeHtml(v)]))
  const line = (s) => fill(s, safeVars)

  const html = `<!doctype html>
<html lang="${lang.toLowerCase()}" dir="${dir}">
<body style="margin:0;padding:24px;background:#F6F7F3;font-family:Tahoma,Arial,sans-serif;color:#122017;">
  <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #E3E7E1;border-radius:16px;padding:28px;text-align:${dir === 'rtl' ? 'right' : 'left'};">
    <p style="font-size:16px;font-weight:bold;margin:0 0 12px;">${line(t.greeting)}</p>
    <p style="font-size:14px;line-height:1.7;margin:0 0 20px;">${line(t.body)}</p>
    <p style="margin:0 0 20px;"><a href="${escapeHtml(link)}" style="display:inline-block;background:#1E8E5A;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:bold;font-size:14px;">${line(t.button)}</a></p>
    <p style="font-size:12px;color:#6B7A70;line-height:1.6;margin:0;">${line(t.expiry)}</p>
  </div>
  <p style="text-align:center;font-size:11px;color:#6B7A70;margin-top:16px;">${escapeHtml(emailTexts[lang].footer)}</p>
</body>
</html>`

  const text = [fill(t.greeting, vars), '', fill(t.body, vars), '', `${fill(t.button, vars)}: ${link}`, '', fill(t.expiry, vars)].join('\n')
  return { subject: t.subject, html, text }
}

export function sendInviteEmail(user, inviter, token) {
  const link = `${config.APP_URL}/accept-invite?token=${encodeURIComponent(token)}`
  const vars = { name: user.name, email: user.email, inviter: inviter.name, days: config.INVITE_TTL_DAYS }
  return sendMail({ to: user.email, ...render(user.language, 'invite', vars, link) })
}

export function sendPasswordResetEmail(user, token) {
  const link = `${config.APP_URL}/reset-password?token=${encodeURIComponent(token)}`
  const vars = { name: user.name, minutes: config.PASSWORD_RESET_TTL_MIN }
  return sendMail({ to: user.email, ...render(user.language, 'passwordReset', vars, link) })
}
