import { api } from './client'

// Data of the report pages (screen and print share it).

export async function loadReport(farmId, days) {
  const [summary, runs, tank] = await Promise.all([
    api(`/farms/${farmId}/reports/summary?days=${days}`),
    api(`/farms/${farmId}/runs?days=${days}&limit=200`).then((d) => d.runs),
    api(`/farms/${farmId}/readings?days=${days}`),
  ])
  return { summary, runs, tank }
}

export function incomeQuery(from, to) {
  return `/billing/reports/income?from=${from}&to=${to}`
}
