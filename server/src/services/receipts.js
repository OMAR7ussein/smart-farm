import { zonedParts } from './time.js'

// Receipts for approved payments. The number is SF-<year>-<seq>: the year is
// the calendar year in Cairo when the receipt is issued, and the sequence
// comes from ReceiptCounter, which is only ever incremented, so a number is
// never reused (not even if a receipt's payment or Client is later deleted).
const TZ = 'Africa/Cairo'

export function receiptNumber(year, seq) {
  return `SF-${year}-${String(seq).padStart(4, '0')}`
}

/**
 * Issues the receipt of a payment that was just approved. Must run inside
 * the approval transaction (`tx`) so a payment is never approved without a
 * receipt, and two approvals never get the same number (the counter row is
 * locked by the upsert until the transaction ends).
 * `payment` includes discount and subscription.client.farm.
 */
export async function issueReceipt(tx, payment, approver, issuedAt) {
  const year = zonedParts(issuedAt, TZ).year
  // A single INSERT … ON CONFLICT DO UPDATE in PostgreSQL: atomic, and the
  // row stays locked until the transaction commits.
  const { last } = await tx.receiptCounter.upsert({
    where: { year },
    create: { year, last: 1 },
    update: { last: { increment: 1 } },
  })
  const client = payment.subscription.client
  const d = payment.discount
  return tx.receipt.create({
    data: {
      number: receiptNumber(year, last),
      year,
      seq: last,
      paymentId: payment.id,
      clientId: client.id,
      clientName: client.name,
      clientEmail: client.email,
      farmName: client.farm?.name ?? null,
      periodStart: payment.periodStart,
      periodEnd: payment.periodEnd,
      method: payment.method,
      amount: payment.amount,
      currency: payment.currency,
      reference: payment.reference,
      discountPercentOff: d?.percentOff ?? null,
      discountAmountOff: d?.amountOff ?? null,
      discountReason: d?.reason ?? null,
      approvedById: approver.id,
      approvedByName: approver.name,
      issuedAt,
    },
  })
}

export function serializeReceipt(r) {
  return {
    id: r.id,
    number: r.number,
    issuedAt: r.issuedAt,
    paymentId: r.paymentId,
    client: { name: r.clientName, email: r.clientEmail },
    farmName: r.farmName,
    periodStart: r.periodStart,
    periodEnd: r.periodEnd,
    method: r.method,
    amount: r.amount.toFixed(2),
    currency: r.currency,
    reference: r.reference,
    discount:
      r.discountPercentOff !== null || r.discountAmountOff !== null
        ? { percentOff: r.discountPercentOff, amountOff: r.discountAmountOff?.toFixed(2) ?? null, reason: r.discountReason }
        : null,
    approvedBy: r.approvedByName,
  }
}
