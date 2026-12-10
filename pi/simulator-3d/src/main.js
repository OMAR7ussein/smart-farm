// 3D maquette simulator page: the model, the camera, and the live link to run.py (WebSocket /ws).
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js'
import './style.css'
import { loadEnvironment, setAnisotropy } from './assets.js'
import { getLang, num, onLang, setLang, t } from './i18n.js'
import { createLive } from './live.js'
import { boundsOf, buildModel } from './model.js'
import { renderControls, renderInfo, renderLive, showError, syncControls } from './ui.js'

const stage = document.getElementById('stage')
const FPS = 30 // frame rate cap
const LEVELS = ['low', 'medium', 'high']

// ------------------------------------------------------------------ theme / language / quality
const prefersDark = matchMedia('(prefers-color-scheme: dark)')
let theme = localStorage.getItem('sim3d.theme') ?? (prefersDark.matches ? 'dark' : 'light')
// Quality: 'auto' (from the GPU) or a fixed level. Auto treats Intel integrated graphics as Medium, and
// drops a level by itself if the frame rate stays under 20 fps (the drop is remembered until Auto is picked again).
let mode = localStorage.getItem('sim3d.quality') ?? (localStorage.getItem('sim3d.low') === '1' ? 'low' : 'auto')
if (mode !== 'auto' && !LEVELS.includes(mode)) mode = 'auto'
let level = 'medium'

// ------------------------------------------------------------------ renderer, scene, camera
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' })
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.15
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap // soft edges come from shadow.radius
stage.prepend(renderer.domElement)
const labels = new CSS2DRenderer()
labels.domElement.className = 'labels'
stage.appendChild(labels.domElement)

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(38, 1, 1, 20000)
const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
controls.maxPolarAngle = Math.PI * 0.49
controls.minDistance = 25 // close enough to see the water inside a hose
controls.maxDistance = 4500
controls.zoomToCursor = true

// Soft studio light: sky/ground fill, a warm key light with soft shadows, a cool fill from the other side.
// Medium/High add the bundled studio HDRI for reflections and ambient light (then the sky fill is lower).
const hemi = new THREE.HemisphereLight(0xe8f1ff, 0x6b5a48, 1.05)
scene.add(hemi)
scene.environmentIntensity = 0.7
let envMap = null
const sun = new THREE.DirectionalLight(0xfff3e2, 2.4)
sun.position.set(-900, 1600, 900)
sun.shadow.mapSize.set(2048, 2048)
sun.shadow.bias = -0.0004
sun.shadow.normalBias = 0.6
Object.assign(sun.shadow.camera, { left: -800, right: 800, top: 800, bottom: -800, near: 800, far: 3400 })
scene.add(sun)
const fill = new THREE.DirectionalLight(0xdce8ff, 0.55)
fill.position.set(1100, 700, -800)
scene.add(fill)

const root = new THREE.Group()
scene.add(root)
const labelsRoot = new THREE.Group()
scene.add(labelsRoot)
const model = buildModel(root)
const live = createLive(root, model, labelsRoot)

function applyTheme() {
  document.documentElement.dataset.theme = theme
  document.getElementById('theme').textContent = theme === 'dark' ? t('themeLight') : t('themeDark')
  renderer.setClearColor(new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--stage').trim()))
}
/** Best level for this GPU: software rendering → Low, a dedicated GPU → High, Intel and the rest → Medium. */
function detectLevel() {
  const gl = renderer.getContext()
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
  if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name) || (navigator.deviceMemory ?? 8) < 4) return 'low'
  if (/nvidia|geforce|quadro|rtx|gtx|radeon (rx|pro)|apple (m\d|gpu)/i.test(name)) return 'high'
  return 'medium'
}
const detected = detectLevel()
function autoLevel() {
  const cap = localStorage.getItem('sim3d.autoCap')
  return LEVELS.includes(cap) && LEVELS.indexOf(cap) < LEVELS.indexOf(detected) ? cap : detected
}

// High: ambient occlusion (GTAO) through a post-processing chain, built the first time it is needed.
let composer = null
function getComposer() {
  if (composer) return composer
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
  composer = new EffectComposer(renderer, rt)
  composer.addPass(new RenderPass(scene, camera))
  const ao = new GTAOPass(scene, camera, 1, 1)
  ao.updateGtaoMaterial({ radius: 30, thickness: 8, distanceFallOff: 1, scale: 1, samples: 12 })
  ao.blendIntensity = 0.9
  composer.addPass(ao)
  composer.addPass(new OutputPass())
  return composer
}
function setShadowSize(n) {
  if (sun.shadow.mapSize.x === n) return
  sun.shadow.mapSize.set(n, n)
  sun.shadow.map?.dispose()
  sun.shadow.map = null
}

function applyQuality() {
  level = mode === 'auto' ? autoLevel() : mode
  renderQualitySelect()
  const low = level === 'low'
  const high = level === 'high'
  renderer.setPixelRatio(low ? 1 : Math.min(devicePixelRatio, high ? 1.5 : 1.25))
  sun.castShadow = !low
  setShadowSize(high ? 2048 : 1024)
  sun.shadow.radius = high ? 4 : 3
  hemi.intensity = low ? 1.05 : 0.45
  if (!low) loadEnvironment(renderer).then((env) => {
    envMap = env
    if (level !== 'low') scene.environment = envMap
  })
  scene.environment = low ? null : envMap
  setAnisotropy(high ? 8 : 4)
  model.setDetail(level)
  live.setQuality(level)
  if (high) getComposer()
  settleUntil = performance.now() + 8000 // shaders compile after a change: don't judge the frame rate yet
  slowSecs = 0
  resize()
}
function renderQualitySelect() {
  const sel = document.getElementById('quality')
  sel.setAttribute('aria-label', t('quality'))
  sel.title = t('quality')
  sel.innerHTML = ['auto', 'high', 'medium', 'low']
    .map((k) => `<option value="${k}">${k === 'auto' ? t('q.autoIs', { q: t(`q.${mode === 'auto' ? level : autoLevel()}`) }) : t(`q.${k}`)}</option>`)
    .join('')
  sel.value = mode
}
let noticeTimer = 0
function showNotice(text) {
  const el = document.getElementById('notice')
  el.textContent = text
  el.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => (el.hidden = true), 9000)
}

// ------------------------------------------------------------------ camera presets (smooth)
const HOME_DIR = new THREE.Vector3(-0.52, 0.56, 0.65).normalize()
let tween = null
function flyTo(target, position, ms = 700) {
  tween = { t0: performance.now(), ms, fromT: controls.target.clone(), fromP: camera.position.clone(), toT: target, toP: position }
}
function frame(box, dir = HOME_DIR, factor = 1.9) {
  const c = box.getCenter(new THREE.Vector3())
  const r = Math.max(60, box.getSize(new THREE.Vector3()).length())
  flyTo(c, c.clone().addScaledVector(dir, r * factor))
}
const ids = (re) => Object.values(model.byId).filter((e) => re.test(e.o.id))
const VIEWS = [
  ['full', () => flyTo(new THREE.Vector3(0, 60, 0), new THREE.Vector3(-890, 960, 1190))],
  ['top', () => flyTo(new THREE.Vector3(0, 60, 0), new THREE.Vector3(0, 2000, 1))],
  ...[1, 2, 3, 4, 5, 6].map((n) => [`plot${n}`, () => frame(boundsOf(ids(new RegExp(`^(soil|bed)${n}`))), HOME_DIR, 1.25)]),
  ['tank', () => frame(boundsOf(ids(/^(tank|pump|flow)$/)), new THREE.Vector3(-0.5, 0.55, 0.67).normalize(), 1.2)],
  ['box', () => frame(boundsOf(ids(/^cbox_/)), new THREE.Vector3(0.5, 0.75, 0.42).normalize(), 1.05)],
]
function renderViews() {
  document.getElementById('views').innerHTML = VIEWS.map(([k]) => {
    const label = k.startsWith('plot') ? t('views.plot', { n: num(+k.slice(4)) }) : t(`views.${k}`)
    return `<button class="btn" type="button" data-view="${k}">${label}</button>`
  }).join('')
}
document.getElementById('views').addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]')
  if (b) VIEWS.find(([k]) => k === b.dataset.view)[1]()
})

// ------------------------------------------------------------------ picking
let selected = null
const outline = new THREE.Box3Helper(new THREE.Box3(), 0x2e6b45)
outline.visible = false
scene.add(outline)
const ray = new THREE.Raycaster()
const mouse = new THREE.Vector2()
let down = null
renderer.domElement.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]))
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return
  const r = renderer.domElement.getBoundingClientRect()
  mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, (-(e.clientY - r.top) / r.height) * 2 + 1)
  ray.setFromCamera(mouse, camera)
  const hit = ray.intersectObjects(model.pick, false).find((h) => !['base', 'deck', 'grass'].includes(h.object.userData.id))
  if (hit) select(hit.object.userData.id)
})
function select(id) {
  selected = id ? model.byId[id] : null
  outline.visible = Boolean(selected)
  if (selected) {
    const box = boundsOf(selected)
    outline.box.copy(box).expandByScalar(2)
    const dir = camera.position.clone().sub(controls.target).normalize()
    frame(box, dir, 2.2)
  }
  renderInfo(selected, state, () => select(null))
}

// ------------------------------------------------------------------ live link to run.py
let state = null
let ws = null
let connected = false
function send(msg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
}
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
  ws.onopen = () => {
    connected = true
    renderStatus()
  }
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.type === 'error') return showError(msg.code)
    if (msg.type !== 'state') return
    const first = !state
    state = msg
    live.setState(state)
    renderLive(state)
    syncControls(state)
    renderStatus()
    if (selected && !first) renderInfo(selected, state, () => select(null))
  }
  ws.onclose = () => {
    connected = false
    renderStatus()
    setTimeout(connect, 2000)
  }
}
function renderStatus() {
  const el = document.getElementById('status')
  const overlay = document.getElementById('overlay')
  if (!connected) {
    el.className = 'chip bad'
    el.textContent = t('status.noSim')
    overlay.innerHTML = `<div>${state ? t('noSim') : t('connecting')}</div>`
    return
  }
  overlay.innerHTML = ''
  if (!state) return
  el.className = `chip ${state.network_down ? 'warn' : state.online ? 'ok' : 'bad'}`
  el.textContent = state.network_down ? t('status.netDown') : state.online ? t('status.online') : t('status.offline')
}

// ------------------------------------------------------------------ texts
function renderTexts() {
  document.title = `${t('title')} — Smart Farm`
  document.querySelectorAll('[data-t]').forEach((el) => (el.textContent = t(el.dataset.t)))
  document.getElementById('lang').textContent = t('otherLang')
  renderQualitySelect()
  applyTheme()
  renderViews()
  renderLive(state)
  renderControls(send)
  renderStatus()
  renderInfo(selected, state, () => select(null))
  if (state) live.setState(state)
}
onLang(renderTexts)
document.getElementById('lang').addEventListener('click', () => setLang(getLang() === 'ar' ? 'en' : 'ar'))
document.getElementById('theme').addEventListener('click', () => {
  theme = theme === 'dark' ? 'light' : 'dark'
  localStorage.setItem('sim3d.theme', theme)
  applyTheme()
})
document.getElementById('quality').addEventListener('change', (e) => {
  mode = e.target.value
  localStorage.setItem('sim3d.quality', mode)
  localStorage.removeItem('sim3d.low')
  if (mode === 'auto') localStorage.removeItem('sim3d.autoCap')
  applyQuality()
})

// ------------------------------------------------------------------ size + loop (capped frame rate)
function resize() {
  const w = stage.clientWidth
  const h = stage.clientHeight
  renderer.setSize(w, h)
  composer?.setPixelRatio(renderer.getPixelRatio())
  composer?.setSize(w, h)
  labels.setSize(w, h)
  camera.aspect = w / Math.max(1, h)
  camera.updateProjectionMatrix()
}
new ResizeObserver(resize).observe(stage)

// Frame rate meter (also shown on the stage as data-fps) and the Auto watchdog.
let frames = 0
let winStart = performance.now()
let slowSecs = 0
let settleUntil = 0
function meter(now) {
  frames++
  const span = now - winStart
  if (span < 1000) return
  const fps = (frames * 1000) / span
  frames = 0
  winStart = now
  stage.dataset.fps = fps.toFixed(1)
  stage.dataset.quality = level
  if (span > 2000 || document.hidden || now < settleUntil || mode !== 'auto' || level === 'low') return (slowSecs = 0)
  slowSecs = fps < 20 ? slowSecs + 1 : 0
  if (slowSecs < 4) return
  const lower = LEVELS[LEVELS.indexOf(level) - 1]
  localStorage.setItem('sim3d.autoCap', lower)
  applyQuality()
  showNotice(t('q.dropped', { q: t(`q.${lower}`) }))
}

let last = 0
function loop(now) {
  requestAnimationFrame(loop)
  if (now - last < 1000 / FPS - 2) return
  const dt = Math.min(0.1, (now - last) / 1000)
  last = now
  if (tween) {
    const k = Math.min(1, (now - tween.t0) / tween.ms)
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
    controls.target.lerpVectors(tween.fromT, tween.toT, e)
    camera.position.lerpVectors(tween.fromP, tween.toP, e)
    if (k === 1) tween = null
  }
  controls.update()
  live.update(dt, now / 1000)
  if (level === 'high') composer.render(dt)
  else renderer.render(scene, camera)
  labels.render(scene, camera)
  meter(now)
}

setLang(getLang())
applyQuality()
VIEWS[0][1]()
camera.position.set(-890, 960, 1190)
controls.target.set(0, 60, 0)
tween = null
connect()
requestAnimationFrame(loop)
