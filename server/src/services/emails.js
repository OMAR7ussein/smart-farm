import { config } from '../config.js'
import { emailTexts } from '../i18n/emails.js'
import { sendMail } from './mailer.js'

// Every email is built here, in the recipient's language (User.language),
// right-to-left for Arabic. All values are HTML-escaped.

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '')
}

function langOf(language) {
  return emailTexts[language] ? language : 'AR'
}

/** "20 December 2026" / "٢٠ ديسمبر ٢٠٢٦" in the platform time zone. */
export function formatDate(date, language, tz = 'Africa/Cairo') {
  return new Intl.DateTimeFormat(langOf(language) === 'AR' ? 'ar-EG' : 'en-GB', { dateStyle: 'long', timeZone: tz }).format(date)
}

/**
 * Simple, client-safe HTML email (inline styles) plus a plain-text version.
 * `blocks`: extra content as { html, text } (already escaped), shown under the body.
 */
function render(language, key, vars, { link, blocks = [] } = {}) {
  const lang = langOf(language)
  const t = emailTexts[lang][key]
  const dir = lang === 'AR' ? 'rtl' : 'ltr'
  const safeVars = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, escapeHtml(v)]))
  const line = (s) => fill(s, safeVars)
  const note = t.expiry ?? t.note

  const html = `<!doctype html>
<html lang="${lang.toLowerCase()}" dir="${dir}">
<body style="margin:0;padding:24px;background:#F7F8F6;font-family:Tahoma,Arial,sans-serif;color:#1F2A24;">
  <div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #E1E5E0;border-radius:8px;padding:28px;text-align:${dir === 'rtl' ? 'right' : 'left'};">
    <p style="font-size:16px;font-weight:bold;margin:0 0 12px;">${line(t.greeting)}</p>
    <p style="font-size:14px;line-height:1.7;margin:0 0 20px;">${line(t.body)}</p>
    ${blocks.map((b) => b.html).join('\n    ')}
    ${link ? `<p style="margin:0 0 20px;"><a href="${escapeHtml(link)}" style="display:inline-block;background:#2E6B45;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold;font-size:14px;">${line(t.button)}</a></p>` : ''}
    ${note ? `<p style="font-size:12px;color:#5F6D64;line-height:1.6;margin:0;">${line(note)}</p>` : ''}
  </div>
  <p style="text-align:center;font-size:11px;color:#5F6D64;margin-top:16px;">${escapeHtml(emailTexts[lang].footer)}</p>
</body>
</html>`

  const text = [
    fill(t.greeting, vars),
    '',
    fill(t.body, vars),
    ...blocks.flatMap((b) => ['', b.text]),
    ...(link ? ['', `${fill(t.button, vars)}: ${link}`] : []),
    ...(note ? ['', fill(note, vars)] : []),
  ].join('\n')
  return { subject: fill(t.subject, vars), html, text }
}

export function sendInviteEmail(user, inviter, token) {
  const link = `${config.APP_URL}/accept-invite?token=${encodeURIComponent(token)}`
  const vars = { name: user.name, email: user.email, inviter: inviter.name, days: config.INVITE_TTL_DAYS }
  return sendMail({ to: user.email, ...render(user.language, 'invite', vars, { link }) })
}

export function sendPasswordResetEmail(user, token) {
  const link = `${config.APP_URL}/reset-password?token=${encodeURIComponent(token)}`
  const vars = { name: user.name, minutes: config.PASSWORD_RESET_TTL_MIN }
  return sendMail({ to: user.email, ...render(user.language, 'passwordReset', vars, { link }) })
}

const subscriptionLink = () => `${config.APP_URL}/subscription`

export function sendSubscriptionNoticeEmail(client, endsAt, daysLeft) {
  const vars = { name: client.name, days: daysLeft, date: formatDate(endsAt, client.language) }
  return sendMail({ to: client.email, ...render(client.language, 'subscriptionNotice', vars, { link: subscriptionLink() }) })
}

export function sendSubscriptionExpiredEmail(client, endsAt) {
  const vars = { name: client.name, date: formatDate(endsAt, client.language) }
  return sendMail({ to: client.email, ...render(client.language, 'subscriptionExpired', vars, { link: subscriptionLink() }) })
}

export function sendPaymentApprovedEmail(client, payment) {
  const vars = { name: client.name, amount: payment.amount.toFixed(2), currency: payment.currency, date: formatDate(payment.periodEnd, client.language) }
  return sendMail({ to: client.email, ...render(client.language, 'paymentApproved', vars, { link: subscriptionLink() }) })
}

export function sendPaymentRejectedEmail(client, payment) {
  const vars = {
    name: client.name,
    amount: payment.amount.toFixed(2),
    currency: payment.currency,
    sentDate: formatDate(payment.createdAt, client.language),
    reason: payment.rejectReason,
  }
  return sendMail({ to: client.email, ...render(client.language, 'paymentRejected', vars, { link: subscriptionLink() }) })
}

/** `farms`: [{ name, summary }] where summary is services/reports.farmSummary(…, 7). */
export function sendWeeklyReportEmail(user, farms, from, to) {
  const lang = langOf(user.language)
  const t = emailTexts[lang].weeklyReport
  const blocks = farms.map(({ name, summary }) => {
    const s = summary.runsByStatus
    const runs = {
      total: Object.values(s).reduce((a, b) => a + b, 0),
      done: s.DONE ?? 0,
      stopped: s.STOPPED_EARLY ?? 0,
      failed: s.FAILED ?? 0,
      skipped: s.SKIPPED ?? 0,
    }
    const alerts = Object.values(summary.alertsByType).reduce((a, b) => a + b, 0)
    const rows = [
      [t.water, fill(t.liters, { value: summary.totalLiters })],
      [t.runs, fill(t.runsDetail, runs)],
      [t.alerts, String(alerts)],
    ]
    const cell = 'padding:6px 8px;border-bottom:1px solid #E1E5E0;font-size:13px;'
    return {
      html: `<p style="font-size:15px;font-weight:bold;margin:0 0 8px;">${escapeHtml(name)}</p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 20px;">${rows
      .map(([k, v]) => `<tr><td style="${cell}color:#5F6D64;">${escapeHtml(k)}</td><td style="${cell}font-weight:bold;">${escapeHtml(v)}</td></tr>`)
      .join('')}</table>`,
      text: [name, ...rows.map(([k, v]) => `- ${k}: ${v}`)].join('\n'),
    }
  })
  const vars = { name: user.name, from: formatDate(from, lang), to: formatDate(to, lang) }
  return sendMail({ to: user.email, ...render(lang, 'weeklyReport', vars, { link: `${config.APP_URL}/reports`, blocks }) })
}

/** "14:05" in the platform time zone. */
function formatTime(date, language, tz = 'Africa/Cairo') {
  return new Intl.DateTimeFormat(langOf(language) === 'AR' ? 'ar-EG' : 'en-GB', { timeStyle: 'short', timeZone: tz }).format(date)
}

/** An important alert (see services/alerts.js EMAIL_TYPES). `plotName` is null for farm-wide alerts. */
export function sendAlertEmail(user, alert, farmName, plotName) {
  const lang = langOf(user.language)
  const t = emailTexts[lang].alert
  const what = fill(t.types[alert.type], { plot: plotName ?? '' })
  const reason = t.reasons[alert.params?.reason]
  const vars = { name: user.name, farm: farmName, what, time: formatTime(alert.createdAt, lang) }
  const blocks = reason ? [{ html: `<p style="font-size:14px;line-height:1.7;margin:0 0 20px;">${escapeHtml(reason)}</p>`, text: reason }] : []
  return sendMail({ to: user.email, ...render(lang, 'alert', vars, { link: `${config.APP_URL}/alerts`, blocks }) })
}

/** To the Owner when the daily backup (or its Google Drive copy) fails. */
export function sendBackupFailedEmail(owner, step, error, date) {
  const lang = langOf(owner.language)
  const vars = { name: owner.name, date: formatDate(date, lang), step: emailTexts[lang].backupFailed.steps[step] ?? step, error: String(error).slice(0, 500) }
  return sendMail({ to: owner.email, ...render(lang, 'backupFailed', vars) })
}
