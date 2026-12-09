// Shared wording and colours of subscriptions and payments.
export const PAYMENT_TONE = { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'bad' }
export const STATE_TONE = { TRIAL: 'water', ACTIVE: 'ok', EXPIRING: 'warn', GRACE: 'warn', EXPIRED: 'bad' }

export function discountText(t, d) {
  const off = d.percentOff ? t('payments.percentOff', { value: d.percentOff }) : t('payments.amountOff', { value: d.amountOff })
  return d.code ? t('payments.codeDiscount', { code: d.code, off }) : t('payments.directDiscount', { off })
}
