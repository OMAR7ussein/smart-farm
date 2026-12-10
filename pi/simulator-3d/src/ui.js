// Side panels (what is happening now + test controls) and the info card of the clicked part.
import { getLang, num, pct, t } from './i18n.js'
import { sizeCm, tubeLengthCm } from './model.js'

const $ = (sel) => document.querySelector(sel)
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const PLOTS = [1, 2, 3, 4, 5, 6]

// ------------------------------------------------------------------ live panel
export function renderLive(s) {
  const el = $('#live')
  if (!s) {
    el.innerHTML = `<h2>${t('live.title')}</h2><p class="note">${t('connecting')}</p>`
    return
  }
  const cycle = s.cycles[0]
  const run = s.run
  const tankFrac = s.tank.capacity ? s.tank.liters / s.tank.capacity : 0
  el.innerHTML = `
    <h2>${t('live.title')}</h2>
    <dl class="kv">
      <dt>${t('live.run')}</dt>
      <dd>${run ? t('live.runValue', { plot: num(run.plot), source: t(`source.${run.source}`), liters: num(run.liters, 2) }) : `<span style="font-weight:400;color:var(--muted)">${t('live.noRun')}</span>`}</dd>
      <dt>${t('live.flow')}</dt>
      <dd class="num">${t('live.lpm', { v: num(s.flow_lpm, 1) })}${s.flow_reported_lpm !== s.flow_lpm ? ` <span style="font-weight:400;color:var(--muted)">(${t('live.flowSensorSays', { v: num(s.flow_reported_lpm ?? 0, 1) })})</span>` : ''}</dd>
      <dt>${t('live.pump')}</dt>
      <dd>${s.faults.pump ? `<span style="color:var(--bad)">${t('info.broken')}</span>` : s.pump ? t('live.on') : t('live.off')}</dd>
      ${cycle ? `<dt>${t('live.cycle')}</dt><dd>${t('live.cycleValue', { plot: num(cycle.plot), pulses: num(cycle.pulses), max: num(cycle.max_pulses), target: num(cycle.target_pct) })}<br><span style="font-weight:400">${cycle.phase === 'soak' ? t('live.soak', { s: num(cycle.soak_left_s ?? 0) }) : t('live.pulsing')}</span></dd>` : ''}
      <dt>${t('live.tank')}</dt>
      <dd class="num">${t('live.tankValue', { liters: num(s.tank.liters, 2), capacity: num(s.tank.capacity, 1) })}
        <div class="bar-meter"><span style="width:${Math.round(tankFrac * 100)}%"></span></div>
        <span style="font-weight:400;color:var(--muted);font-size:12px">${s.faults.tank_sensor || s.tank.reported_pct === null ? t('live.tankSensorDead') : t('live.tankSensorSays', { v: num(s.tank.reported_pct) })}</span>
      </dd>
    </dl>
    <h3>${t('live.plots')}</h3>
    <div class="plots">${s.plots
      .map(
        (p, i) => `<div class="plot-tile${p.valve ? ' watering' : ''}">${t('controls.plotN', { n: num(p.plot) })}
          <b class="num">${s.faults.moisture[i] ? `<span class="dead">${t('live.dead')}</span>` : pct(p.reported ?? p.moisture)}</b>
          <span style="color:var(--muted)">${p.mode ? t(`mode.${p.mode}`) : ''}</span></div>`,
      )
      .join('')}</div>
    <p class="note">${t('live.speed', { v: num(s.speed) })}</p>`
}

// ------------------------------------------------------------------ controls
let lastState = null
let errTimer = null

export function renderControls(send) {
  const el = $('#controls')
  el.innerHTML = `
    <h2>${t('controls.title')}</h2>
    <p class="note" style="margin-top:0">${t('controls.note')}</p>
    <h3>${t('controls.moisture')}</h3>
    ${PLOTS.map((n) => `<div class="row"><label for="m${n}">${t('controls.plotN', { n: num(n) })}</label><input type="range" id="m${n}" min="5" max="95" step="1" data-plot="${n}"><output id="mo${n}" class="num"></output></div>`).join('')}
    <h3>${t('controls.tank')}</h3>
    <div class="row"><button class="btn" id="fill" type="button">${t('controls.fill')}</button><button class="btn" id="empty" type="button">${t('controls.empty')}</button></div>
    <div class="row"><input type="range" id="tank" min="0" max="100" step="1" aria-label="${t('controls.tank')}"><output id="tanko" class="num"></output></div>
    <h3>${t('controls.faults')}</h3>
    <div class="faults">
      ${[['no_water', 'noWater'], ['flow_sensor', 'flowSensor'], ['pump', 'pump'], ['tank_sensor', 'tankSensor']].map(([k, label]) => `<label><input type="checkbox" data-fault="${k}">${t(`controls.${label}`)}</label>`).join('')}
    </div>
    <p class="note" style="margin-top:8px">${t('controls.moistureSensors')}</p>
    <div class="row">${PLOTS.map((n) => `<label style="min-width:0"><input type="checkbox" data-fault="moisture" data-plot="${n}" style="accent-color:var(--bad)"> ${num(n)}</label>`).join('')}</div>
    <h3>${t('controls.network')}</h3>
    <div class="row"><button class="btn danger" id="net" type="button"></button></div>
    <p class="note">${t('controls.netNote')}</p>
    <h3>${t('controls.speed')}</h3>
    <div class="seg" role="group" aria-label="${t('controls.speed')}">${[1, 10, 60].map((v) => `<button type="button" data-speed="${v}">×${num(v)}</button>`).join('')}</div>
    <p class="note">${t('controls.speedNote')}</p>
    <p class="err" id="err" role="alert"></p>`

  for (const n of PLOTS) {
    const r = $(`#m${n}`)
    r.addEventListener('input', () => ($(`#mo${n}`).textContent = pct(+r.value)))
    r.addEventListener('change', () => send({ type: 'moisture', plot: n, pct: +r.value }))
  }
  const tank = $('#tank')
  tank.addEventListener('input', () => ($('#tanko').textContent = pct(+tank.value)))
  tank.addEventListener('change', () => send({ type: 'tank', fraction: +tank.value / 100 }))
  $('#fill').addEventListener('click', () => send({ type: 'tank', fraction: 1 }))
  $('#empty').addEventListener('click', () => send({ type: 'tank', fraction: 0 }))
  el.querySelectorAll('[data-fault]').forEach((cb) =>
    cb.addEventListener('change', () => send({ type: 'fault', name: cb.dataset.fault, on: cb.checked, ...(cb.dataset.plot && { plot: +cb.dataset.plot }) })),
  )
  $('#net').addEventListener('click', () => send({ type: 'network', up: Boolean(lastState?.network_down) }))
  el.querySelectorAll('[data-speed]').forEach((b) => b.addEventListener('click', () => send({ type: 'speed', value: +b.dataset.speed })))
  if (lastState) syncControls(lastState)
}

/** Puts the controls in line with the state, except the one being dragged / focused. */
export function syncControls(s) {
  lastState = s
  const active = document.activeElement
  for (const n of PLOTS) {
    const r = $(`#m${n}`)
    if (!r) return
    if (r !== active) {
      r.value = Math.round(s.plots[n - 1].moisture)
      $(`#mo${n}`).textContent = pct(+r.value)
    }
  }
  const tank = $('#tank')
  if (tank !== active) {
    tank.value = Math.round((s.tank.liters / s.tank.capacity) * 100)
    $('#tanko').textContent = pct(+tank.value)
  }
  document.querySelectorAll('[data-fault]').forEach((cb) => {
    cb.checked = cb.dataset.fault === 'moisture' ? s.faults.moisture[+cb.dataset.plot - 1] : s.faults[cb.dataset.fault]
  })
  $('#net').textContent = s.network_down ? t('controls.netRestore') : t('controls.netCut')
  $('#net').className = s.network_down ? 'btn primary' : 'btn danger'
  document.querySelectorAll('[data-speed]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.speed === s.speed)))
}

export function showError(code) {
  const el = $('#err')
  if (!el) return
  el.textContent = t(`errors.${code}`) === `errors.${code}` ? t('errors.default') : t(`errors.${code}`)
  clearTimeout(errTimer)
  errTimer = setTimeout(() => (el.textContent = ''), 4000)
}

// ------------------------------------------------------------------ info card
const PLOT_OF = /^(?:soil|tray|tgravel|sensorjst|sensor|dripper|drip|h_out|h_in|bed|scab|hole_s|hole_v|valvecoil|valve|vlead)(\d)/

function liveRows(id, s) {
  if (!s) return []
  const rows = []
  const m = PLOT_OF.exec(id)
  const plot = m ? +m[1] : null
  if (/^(valve|valvecoil|vlead|h_in)\d/.test(id)) {
    rows.push([t('info.state'), s.plots[plot - 1].valve ? t('info.open', { n: num(plot) }) : t('info.closed')])
  } else if (plot) {
    const p = s.plots[plot - 1]
    rows.push([t('info.moistureReal'), pct(p.moisture, 1)])
    rows.push([t('info.moistureSensor'), s.faults.moisture[plot - 1] ? t('live.dead') : pct(p.reported, 1)])
    if (p.mode) rows.push([t('info.mode'), t(`mode.${p.mode}`)])
  }
  if (/^pump/.test(id)) rows.push([t('info.state'), s.faults.pump ? t('info.broken') : s.pump ? t('info.on') : t('info.off')])
  if (/^(pump|flow|h_suction|h_p2f|h_man)/.test(id)) {
    rows.push([t('info.flow'), t('live.lpm', { v: num(s.flow_lpm, 1) })])
    if (s.run) rows.push([t('info.runLiters'), `${num(s.run.liters, 2)} L`])
  }
  if (/^(tank|water|us_probe)$/.test(id)) {
    rows.push([t('info.water'), t('live.tankValue', { liters: num(s.tank.liters, 2), capacity: num(s.tank.capacity, 1) })])
    rows.push([t('live.tank'), s.tank.reported_pct === null ? t('live.tankSensorDead') : t('live.tankSensorSays', { v: num(s.tank.reported_pct) })])
  }
  if (/^(pi|cbox_)/.test(id)) rows.push([t('info.state'), s.online ? t('info.online') : t('info.offline')])
  return rows
}

export function renderInfo(entry, s, onClose) {
  const el = $('#info')
  if (!entry) {
    el.hidden = true
    return
  }
  const o = entry.o
  const size = sizeCm(o)
  let sizeText = ''
  if (size) sizeText = size.map((v) => num(v, v % 1 ? 1 : 0)).join(' × ')
  else if (o.kind === 'tube') {
    const { d, l } = tubeLengthCm(o)
    sizeText = t('info.length', { d: num(d, 1), l: num(l, 1) })
  }
  const rows = [...(sizeText ? [[t('info.size'), sizeText]] : []), ...liveRows(o.id, s)]
  el.hidden = false
  el.innerHTML = `<button class="btn quiet close" type="button" aria-label="${t('info.close')}">✕</button>
    <div class="nm">${esc(getLang() === 'ar' ? o.ar || o.name : o.name)}</div>
    <dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="num">${esc(v)}</dd>`).join('')}</dl>`
  el.querySelector('.close').addEventListener('click', onClose)
}
