import nodemailer from 'nodemailer'
import { config } from '../config.js'
import { logger } from '../logger.js'

// Any SMTP provider, configured in .env (Gmail now: smtp.gmail.com:465 with an
// App Password; Brevo later: smtp-relay.brevo.com:587, SMTP_SECURE=false).
// With SMTP_HOST empty (development), emails are written to the log instead.
const transport = config.SMTP_HOST
  ? nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
    })
  : null

// Tests read what would have been sent from here.
export const testOutbox = []

/** Returns true if the email was handed to the SMTP server (or captured in dev/test). */
export async function sendMail({ to, subject, text, html }) {
  if (config.isTest) {
    testOutbox.push({ to, subject, text, html })
    return true
  }
  if (!transport) {
    logger.info({ to, subject, text }, 'Email not sent (SMTP_HOST is empty) — content logged instead')
    return true
  }
  try {
    await transport.sendMail({ from: config.MAIL_FROM, to, subject, text, html })
    return true
  } catch (err) {
    logger.error({ err, to, subject }, 'Email sending failed')
    return false
  }
}
