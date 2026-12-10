import ExcelJS from 'exceljs'
import { reportTexts } from '../i18n/reports.js'
import { localDate, localTime } from './time.js'

// CSV and Excel files. Only ever WRITES workbooks from our own data (never
// parses uploaded spreadsheets).

/**
 * Spreadsheet apps run cells that start with = + - @ (or tab / CR) as
 * formulas, and names here are user-typed: prefix them with ' so they stay text.
 */
export function safeCell(v) {
  if (typeof v !== 'string') return v
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
}

export function toCsv(header, rows) {
  const cell = (v) => {
    if (v === null || v === undefined) return ''
    const s = String(safeCell(v))
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  // BOM so Excel opens UTF-8 (Arabic) correctly.
  return '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

function t(language) {
  return reportTexts[language] ?? reportTexts.AR
}

/**
 * The irrigation history as table rows in the user's language and the farm's
 * local time. An automatic cycle is one row (its pulses are not listed).
 */
export function runRows(runs, plots, tz, language) {
  const L = t(language)
  const plotName = Object.fromEntries(plots.map((p) => [p.id, `${p.channel} — ${p.name}`]))
  const when = (d) => (d ? `${localDate(d, tz)} ${localTime(d, tz)}` : '')
  const header = ['startedAt', 'endedAt', 'plot', 'source', 'status', 'reason', 'targetLiters', 'deliveredLiters', 'durationS', 'pulses', 'moisture'].map(
    (k) => L.columns[k],
  )
  const rows = runs.map((r) => [
    when(r.startedAt ?? r.createdAt),
    when(r.endedAt),
    plotName[r.plotId] ?? '',
    L.source[r.source] ?? r.source,
    L.status[r.status] ?? r.status,
    r.reason ? (L.reason[r.reason] ?? r.reason) : '',
    r.targetLiters,
    r.deliveredLiters,
    r.durationS,
    r.kind === 'cycle' ? r.pulses : null,
    r.kind === 'cycle' ? `${r.moistureStart ?? '—'} → ${r.moistureEnd ?? '—'}` : null,
  ])
  return { header, rows }
}

/** Excel workbook: water per day (per plot) and the irrigation history. */
export async function farmReportWorkbook({ summary, plots, runs, language }) {
  const L = t(language)
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Smart Farm'
  const rtl = language === 'AR'

  const daily = wb.addWorksheet(L.sheetDaily, { views: [{ rightToLeft: rtl }] })
  daily.addRow([L.columns.date, ...plots.map((p) => safeCell(`${p.channel} — ${p.name}`)), L.columns.total])
  for (const d of summary.daily) daily.addRow([d.date, ...plots.map((p) => d.byPlot[p.id] ?? 0), d.liters])
  style(daily)

  const { header, rows } = runRows(runs, plots, summary.timezone, language)
  const history = wb.addWorksheet(L.sheetRuns, { views: [{ rightToLeft: rtl }] })
  history.addRow(header)
  for (const r of rows) history.addRow(r.map(safeCell))
  style(history)

  return wb.xlsx.writeBuffer()
}

export function style(sheet) {
  sheet.getRow(1).font = { bold: true }
  sheet.columns.forEach((c) => {
    c.width = 18
  })
}
