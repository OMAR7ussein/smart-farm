// 3D maquette simulator page: the model, the camera, and the live link to run.py (WebSocket /ws).
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js'
import './style.css'
import { getLang, num, onLang, setLang, t } from './i18n.js'
import { createLive } from './live.js'
import { boundsOf, buildModel } from './model.js'
import { renderControls, renderInfo, renderLive, showError, syncControls } from './ui.js'

const stage = document.getElementById('stage')
const FPS = 30

// ------------------------------------------------------------------ theme / language / quality
const prefersDark = matchMedia('(prefers-color-scheme: dark)')
let theme = localStorage.getItem('sim3d.theme') ?? (prefersDark.matches ? 'dark' : 'light')
let low = localStorage.getItem('sim3d.low') === '1'

// ------------------------------------------------------------------ renderer, scene, camera
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' })
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap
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

scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.15))
const sun = new THREE.DirectionalLight(0xffffff, 1.6)
sun.position.set(-900, 1600, 900)
sun.shadow.mapSize.set(2048, 2048)
Object.assign(sun.shadow.camera, { left: -1000, right: 1000, top: 1000, bottom: -1000, near: 100, far: 4000 })
scene.add(sun)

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
function applyQuality() {
  document.getElementById('low').checked = low
  renderer.setPixelRatio(low ? 1 : Math.min(devicePixelRatio, 1.5))
  sun.castShadow = !low
  model.plants.full.visible = !low
  model.plants.simple.visible = low
  live.setQuality(low)
  resize()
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
  document.getElementById('low').setAttribute('aria-label', t('lowQuality'))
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
document.getElementById('low').addEventListener('change', (e) => {
  low = e.target.checked
  localStorage.setItem('sim3d.low', low ? '1' : '0')
  applyQuality()
})

// ------------------------------------------------------------------ size + loop (capped frame rate)
function resize() {
  const w = stage.clientWidth
  const h = stage.clientHeight
  renderer.setSize(w, h)
  labels.setSize(w, h)
  camera.aspect = w / Math.max(1, h)
  camera.updateProjectionMatrix()
}
new ResizeObserver(resize).observe(stage)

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
  renderer.render(scene, camera)
  labels.render(scene, camera)
}

setLang(getLang())
applyQuality()
VIEWS[0][1]()
camera.position.set(-890, 960, 1190)
controls.target.set(0, 60, 0)
tween = null
connect()
requestAnimationFrame(loop)
