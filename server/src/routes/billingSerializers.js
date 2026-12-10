// Shapes of subscription data in API responses. Money (Decimal) is sent as a
// string ("150.00") so no precision is lost; the screenshot is never inlined,
// only fetched through /api/payments/:id/screenshot.

export function serializeStatus(s) {
  return {
    state: s.state,
    onTrial: s.onTrial,
    endsAt: s.endsAt,
    graceEndsAt: s.graceEndsAt,
    readOnly: s.readOnly,
    reviewHoldUntil: s.reviewHoldUntil,
  }
}

export function serializeDiscount(d, { forClient = false } = {}) {
  const base = {
    id: d.id,
    kind: d.kind,
    code: d.code,
    percentOff: d.percentOff,
    amountOff: d.amountOff?.toFixed(2) ?? null,
    validUntil: d.validUntil,
  }
  if (forClient) return base
  return {
    ...base,
    clientId: d.clientId,
    reason: d.reason,
    status: d.status,
    maxUses: d.maxUses,
    usedCount: d.usedCount,
    createdById: d.createdById,
    approvedById: d.approvedById,
    approvedAt: d.approvedAt,
    createdAt: d.createdAt,
  }
}

export function serializePayment(p, { forClient = false } = {}) {
  const out = {
    id: p.id,
    method: p.method,
    amount: p.amount.toFixed(2),
    currency: p.currency,
    reference: p.reference,
    note: p.note,
    hasScreenshot: Boolean(p.screenshotPath),
    recorded: p.recorded,
    paidAt: p.paidAt,
    discount: p.discount ? serializeDiscount(p.discount, { forClient: true }) : null,
    status: p.status,
    rejectReason: p.rejectReason,
    periodStart: p.periodStart,
    periodEnd: p.periodEnd,
    createdAt: p.createdAt,
    reviewedAt: p.reviewedAt,
    receipt: p.receipt ? { id: p.receipt.id, number: p.receipt.number } : null,
  }
  if (forClient) return out
  return {
    ...out,
    client: p.subscription?.client
      ? { id: p.subscription.client.id, name: p.subscription.client.name, email: p.subscription.client.email, farm: p.subscription.client.farm?.name ?? null }
      : null,
    reviewedById: p.reviewedById,
  }
}
