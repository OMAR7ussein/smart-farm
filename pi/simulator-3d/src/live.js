// Shows the simulator's live state on the model: valves (colour + handle), pump (vibration),
// water particles along the real hoses (only while water really flows), tank level, soil colour
// and a moisture tag per plot.
import * as THREE from 'three'
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import { num, pct, t } from './i18n.js'
import { P, SCENE, waterRoute } from './model.js'

const O = Object.fromEntries(SCENE.objects.map((o) => [o.id, o]))
const WATER = new THREE.Color('#2B7BB0')
const VALVE_CLOSED = new THREE.Color('#e9e9e9')
const SOIL_DRY = new THREE.Color('#b48a5e')
const SOIL_WET = new THREE.Color('#3b2618')
const TANK_BOTTOM = 98 // mm, inside the tank
const TANK_TOP = 300
const PARTICLE_SPEED = 260 // mm per second along the hoses
const PLOTS = 6

export function createLive(root, model, labelsRoot) {
  const { dynamic, hoses } = model

  // Valve handles (viewer only, not in scene.json): a small lever on top of each coil,
  // across the pipe when closed, along it when open.
  const handleMat = new THREE.MeshStandardMaterial({ color: '#c62828', roughness: 0.5 })
  const handles = []
  for (let n = 1; n <= PLOTS; n++) {
    const coil = O[`valvecoil${n}`]
    const g = new THREE.Group()
    const bar = new THREE.Mesh(new THREE.BoxGeometry(34, 5, 7), handleMat)
    bar.position.set(8, 0, 0)
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 7, 14), handleMat)
    g.add(bar, hub)
    g.position.copy(P((coil.x0 + coil.x1) / 2, (coil.y0 + coil.y1) / 2, coil.z1 + 4))
    g.castShadow = true
    root.add(g)
    handles.push({ g, angle: 0 })
  }

  // Tank water: a box whose height follows the litres (the scene's own "water" box is a fixed example).
  dynamic.water.visible = false
  const w = O.water
  const waterGeo = new THREE.BoxGeometry(w.x1 - w.x0, 1, w.y1 - w.y0)
  waterGeo.translate(0, 0.5, 0)
  const tankWater = new THREE.Mesh(waterGeo, new THREE.MeshStandardMaterial({ color: '#4fb3ff', transparent: true, opacity: 0.6, roughness: 0.2, depthWrite: false }))
  tankWater.position.copy(P((w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2, TANK_BOTTOM))
  root.add(tankWater)

  // Water particles: one route per plot, small spheres moving along it.
  const routes = Array.from({ length: PLOTS }, (_, i) => waterRoute(hoses, i + 1))
  const MAX = 220
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(2.6, 8, 6), new THREE.MeshStandardMaterial({ color: '#3ea0e6', emissive: '#1e6fa8', emissiveIntensity: 0.6, roughness: 0.2 }), MAX)
  drops.frustumCulled = false
  drops.count = 0
  root.add(drops)
  let particlesPerRoute = 160

  // Moisture tag on each plot.
  const tags = []
  for (let n = 1; n <= PLOTS; n++) {
    const s = O[`soil${n}`]
    const el = document.createElement('div')
    el.className = 'tag'
    const tag = new CSS2DObject(el)
    tag.position.copy(P((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, s.z1 + 70))
    labelsRoot.add(tag)
    tags.push(el)
  }

  let state = null
  let flowT = 0
  const M = new THREE.Matrix4()
  const pumpBase = dynamic.pump.position.clone()

  function setState(s) {
    state = s
    for (let i = 0; i < PLOTS; i++) {
      const p = s.plots[i]
      dynamic[`valve${i + 1}`].material.color.copy(p.valve ? WATER : VALVE_CLOSED)
      dynamic[`soil${i + 1}`].material.color.copy(SOIL_DRY).lerp(SOIL_WET, Math.min(1, Math.max(0, (p.moisture - 5) / 85)))
      const dead = s.faults.moisture[i]
      tags[i].className = `tag${dead ? ' dead' : p.valve ? ' wet' : ''}`
      tags[i].textContent = `${t('views.plot', { n: num(i + 1) })}: ${dead ? t('live.dead') : pct(p.reported ?? p.moisture)}`
    }
    const frac = s.tank.capacity ? s.tank.liters / s.tank.capacity : 0
    tankWater.scale.y = Math.max(0.5, frac * (TANK_TOP - TANK_BOTTOM))
  }

  function setQuality(low) {
    particlesPerRoute = low ? 60 : 160
  }

  /** Called every frame. dt in seconds. */
  function update(dt, now) {
    if (!state) return
    // handles turn over ~0.3 s
    for (let i = 0; i < PLOTS; i++) {
      const target = state.plots[i].valve ? -Math.PI / 2 : 0
      const h = handles[i]
      h.angle += (target - h.angle) * Math.min(1, dt * 8)
      h.g.rotation.y = h.angle
    }
    // pump vibrates while it really runs
    const running = state.pump && !state.faults.pump
    if (running) dynamic.pump.position.set(pumpBase.x + Math.sin(now * 90) * 0.7, pumpBase.y + Math.sin(now * 73) * 0.5, pumpBase.z + Math.cos(now * 81) * 0.6)
    else dynamic.pump.position.copy(pumpBase)
    dynamic.pump_motor.position.copy(dynamic.pump.position).sub(pumpBase)

    // water particles, only while water really flows
    let k = 0
    if (state.flow_lpm > 0) {
      flowT += dt
      const open = state.plots.filter((p) => p.valve).map((p) => p.plot - 1)
      for (const i of open) {
        const route = routes[i]
        const L = route.getLength()
        const n = Math.min(particlesPerRoute, Math.floor(MAX / open.length))
        for (let j = 0; j < n && k < MAX; j++) {
          const u = (j / n + (flowT * PARTICLE_SPEED) / L) % 1
          const pt = route.getPointAt(u)
          M.makeTranslation(pt.x, pt.y, pt.z)
          drops.setMatrixAt(k++, M)
        }
      }
    }
    drops.count = k
    drops.instanceMatrix.needsUpdate = true
  }

  return { setState, update, setQuality }
}
