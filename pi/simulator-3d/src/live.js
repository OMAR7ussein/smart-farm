// Shows the simulator's live state on the model: valves (colour + handle), pump (vibration), water
// moving inside the clear hoses with air bubbles and drops at the drippers (only while water really
// flows), the tank water surface following the litres, soil and plant colour, a moisture tag per plot.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'
import { num, pct, t } from './i18n.js'
import { P, SCENE, plantUniforms, waterNetwork } from './model.js'

const O = Object.fromEntries(SCENE.objects.map((o) => [o.id, o]))
const WATER = new THREE.Color('#2B7BB0')
const VALVE_CLOSED = new THREE.Color('#e9e9e9')
const SOIL_DRY = new THREE.Color('#9a7550')
const SOIL_WET = new THREE.Color('#3a2516')
const SOIL_DRY_TEX = new THREE.Color('#e6d2b5') // tints over the soil texture
const SOIL_WET_TEX = new THREE.Color('#7d6048')
const PLANT_PALE = new THREE.Color('#bdb878') // dry soil: pale, yellowish leaves
const TANK_BOTTOM = 98 // mm, inside the tank
const TANK_TOP = 300
const SPEED = 280 // mm per second: how fast the water front and its ripples move along the hoses
const DRAIN = 35 // mm per second: the outlet hose empties slowly through the dripper
const PLOTS = 6

// Water inside a hose: a slightly smaller tube along the path. Only the filled part [back, front] is
// drawn. The path has two sections split at uSplit, each with its own flow offset (so one part can stand
// still while the other moves). Medium quality: see-through water with air bubbles; Low/High: opaque
// (High's refracting hose only shows opaque things through it).
function waterColumnMaterial(length) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLen: { value: length },
      uFront: { value: 0 },
      uBack: { value: 0 },
      uSplit: { value: 0 },
      uShiftA: { value: 0 },
      uShiftB: { value: 0 },
      uAlpha: { value: 1 },
      uDeep: { value: new THREE.Color('#1765a3') },
      uLight: { value: new THREE.Color('#5fb8ec') },
    },
    vertexShader: `
      varying float vS;
      varying vec3 vN;
      varying vec3 vV;
      uniform float uLen;
      void main() {
        vS = uv.x * uLen;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying float vS;
      varying vec3 vN;
      varying vec3 vV;
      uniform float uFront;
      uniform float uBack;
      uniform float uSplit;
      uniform float uShiftA;
      uniform float uShiftB;
      uniform float uAlpha;
      uniform vec3 uDeep;
      uniform vec3 uLight;
      void main() {
        if (vS > uFront || vS < uBack) discard;
        float s = vS - (vS < uSplit ? uShiftA : uShiftB);
        float streak = 0.5 + 0.5 * sin(s * 0.22) * sin(s * 0.061 + 1.7);
        vec3 col = mix(uDeep, uLight, 0.25 + 0.45 * streak);
        col += 0.25 * smoothstep(5.0, 0.0, uFront - vS); // bright meniscus at the water front
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        vec3 l = normalize(vec3(0.3, 0.9, 0.4));
        float diff = 0.55 + 0.45 * max(dot(n, l), 0.0);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 2.0);
        float spec = pow(max(dot(reflect(-l, n), v), 0.0), 40.0);
        gl_FragColor = vec4(col * diff + fres * 0.25 + spec * 0.6, mix(uAlpha, 1.0, fres * 0.85));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

/** Equal-arc samples of a path with a "top" and a "side" direction at each one (for the bubbles). */
function sampled(path, step = 2) {
  const L = path.getLength()
  const N = Math.max(2, Math.ceil(L / step))
  const pts = path.getSpacedPoints(N)
  const top = []
  const side = []
  const yUp = new THREE.Vector3(0, 1, 0)
  for (let i = 0; i <= N; i++) {
    const tg = pts[Math.min(N, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize()
    let u = yUp.clone().addScaledVector(tg, -tg.y)
    if (u.length() < 0.3) u = new THREE.Vector3(0, 0, 1).addScaledVector(tg, -tg.z) // vertical run
    u.normalize()
    top.push(u)
    side.push(new THREE.Vector3().crossVectors(tg, u).normalize())
  }
  return { L, N, pts, top, side }
}

export function createLive(root, model, labelsRoot) {
  const { dynamic, hoses } = model

  // Valve handles (viewer only, not in scene.json): a small lever on top of each coil,
  // across the pipe when closed, along it when open.
  const handleMat = new THREE.MeshStandardMaterial({ color: '#c62828', roughness: 0.4 })
  const handles = []
  for (let n = 1; n <= PLOTS; n++) {
    const coil = O[`valvecoil${n}`]
    const g = new THREE.Group()
    const bar = new THREE.Mesh(new RoundedBoxGeometry(34, 5, 7, 2, 2), handleMat)
    bar.position.set(8, 0, 0)
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 7, 24), handleMat)
    bar.castShadow = hub.castShadow = true
    g.add(bar, hub)
    g.position.copy(P((coil.x0 + coil.x1) / 2, (coil.y0 + coil.y1) / 2, coil.z1 + 4))
    root.add(g)
    handles.push({ g, angle: 0 })
  }

  // Tank water: a body whose height follows the litres, and a glossy surface on top with gentle
  // ripples, stronger while the pump runs (the scene's own "water" box is a fixed example, hidden).
  dynamic.water.visible = false
  const w = O.water
  const ww = w.x1 - w.x0
  const wd = w.y1 - w.y0
  const bodyGeo = new THREE.BoxGeometry(ww, 1, wd)
  bodyGeo.translate(0, 0.5, 0)
  const body = new THREE.Mesh(bodyGeo, new THREE.MeshPhysicalMaterial({ color: '#2f86c2', roughness: 0.1, transparent: true, opacity: 0.55, depthWrite: false }))
  body.position.copy(P((w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2, TANK_BOTTOM))
  body.renderOrder = 1
  const surfGeo = new THREE.PlaneGeometry(ww, wd, 24, 18)
  surfGeo.rotateX(-Math.PI / 2)
  const surface = new THREE.Mesh(surfGeo, new THREE.MeshPhysicalMaterial({ color: '#3c95cf', roughness: 0.04, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, transparent: true, opacity: 0.85 }))
  surface.renderOrder = 1
  root.add(body, surface)
  const surfBase = surfGeo.attributes.position.array.slice()
  let rippleAmp = 0
  let rippleIdle = 0

  // Water columns: the trunk (tank → pump → flow meter → manifold) and one branch per plot
  // (tee → valve → outlet hose → dripper). Pipes stay full once filled; only the outlet hose drains.
  const net = waterNetwork(hoses)
  function column(path) {
    const smp = sampled(path)
    const geo = new THREE.TubeGeometry(path, Math.ceil(smp.L / 4), 3.1, 12, false)
    const m = new THREE.Mesh(geo, waterColumnMaterial(smp.L))
    m.visible = false
    m.frustumCulled = false
    m.renderOrder = 1.5 // after the bubbles, before the clear hose
    root.add(m)
    return { m, u: m.material.uniforms, smp, L: smp.L, front: 0, back: 0, split: 0, shiftA: 0, shiftB: 0, bubbles: [] }
  }
  const trunk = column(net.trunk)
  const branches = []
  for (let n = 1; n <= PLOTS; n++) {
    const c = column(net.branches[n])
    c.split = net.valveEnd[n]
    c.tee = net.tee[n]
    branches.push(c)
  }

  // Air bubbles (Medium/High): one instanced mesh; they ride along the top of the water.
  const bubbleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.5, roughness: 0.08, transparent: true, opacity: 0.85, depthWrite: false })
  let nB = 0
  for (const c of [trunk, ...branches]) {
    const span = c === trunk ? net.tee[4] : c.L - c.split // where they move
    const k = Math.max(4, Math.floor(span / 28))
    for (let i = 0; i < k; i++) {
      const r = Math.sin((nB + 1) * 12.9898) * 43758.5453
      const f = r - Math.floor(r)
      c.bubbles.push({ i: nB++, base: ((i + f * 0.8) / k) * span, size: 0.55 + 0.75 * f, ang: (f - 0.5) * 1.1, ph: f * 6.28 })
    }
  }
  const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), bubbleMat, nB)
  bubbles.frustumCulled = false
  bubbles.renderOrder = 1
  root.add(bubbles)
  let bubbleR = 2.3

  // Drops at each dripper: form at the tip, then fall onto the soil.
  const dropMat = new THREE.MeshStandardMaterial({ color: '#a9d8f5', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.9 })
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 10), dropMat, PLOTS * 2)
  drops.frustumCulled = false
  root.add(drops)
  const drip = []
  for (let n = 1; n <= PLOTS; n++) {
    const d = O[`dripper${n}`]
    const soil = O[`soil${n}`]
    drip.push({ tip: P(d.cx, d.cy, d.z0), floor: soil.z1, phase: [0, 0.5], rate: 0 })
  }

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

  // Plant colour per plot: pale when the soil is dry, fresh when it is moist.
  const leaves = model.plants.full
  const leafBase = Array.from({ length: leaves.count }, (_, i) => leaves.getColorAt(i, new THREE.Color()))
  const plantWet = new Array(PLOTS).fill(-1)
  const tmpC = new THREE.Color()

  let state = null
  let level = 'medium'
  const pumpBase = dynamic.pump.position.clone()

  function setState(s) {
    state = s
    for (let i = 0; i < PLOTS; i++) {
      const p = s.plots[i]
      dynamic[`valve${i + 1}`].material.color.copy(p.valve ? WATER : VALVE_CLOSED)
      // wet soil is darker and a little glossy (textured soil gets a lighter tint: the map has the colour)
      const wet = Math.min(1, Math.max(0, (p.moisture - 5) / 85))
      const soil = dynamic[`soil${i + 1}`].material
      if (soil.map) soil.color.copy(SOIL_DRY_TEX).lerp(SOIL_WET_TEX, wet)
      else soil.color.copy(SOIL_DRY).lerp(SOIL_WET, wet)
      soil.roughness = 0.97 - 0.4 * wet
      const fresh = Math.round(Math.min(1, Math.max(0, (p.moisture - 12) / 30)) * 50) / 50
      if (fresh !== plantWet[i]) {
        plantWet[i] = fresh
        for (let k = 0; k < leaves.count; k++) {
          if (model.plants.plot[k] !== i + 1) continue
          leaves.setColorAt(k, tmpC.copy(PLANT_PALE).lerp(leafBase[k], fresh))
        }
        leaves.instanceColor.needsUpdate = true
      }
      const dead = s.faults.moisture[i]
      tags[i].className = `tag${dead ? ' dead' : p.valve ? ' wet' : ''}`
      tags[i].textContent = `${t('views.plot', { n: num(i + 1) })}: ${dead ? t('live.dead') : pct(p.reported ?? p.moisture)}`
    }
    const frac = s.tank.capacity ? s.tank.liters / s.tank.capacity : 0
    const lvl = Math.max(0.5, frac * (TANK_TOP - TANK_BOTTOM))
    body.scale.y = lvl
    surface.position.copy(body.position).setY(body.position.y + lvl + 0.2)
    surface.visible = frac > 0.002
  }

  /** 'low' | 'medium' | 'high' */
  function setQuality(q) {
    level = q
    const clear = q === 'medium'
    for (const c of [trunk, ...branches]) {
      c.u.uAlpha.value = clear ? 0.8 : 1
      c.m.material.transparent = clear
    }
    bubbleMat.transparent = clear
    bubbleMat.depthWrite = !clear
    bubbleMat.needsUpdate = true
    bubbles.visible = q !== 'low'
    bubbleR = q === 'high' ? 2.8 : 2.6
    rippleIdle = q === 'low' ? 0 : 0.12
  }

  const mat4 = new THREE.Matrix4()
  const HIDE = new THREE.Matrix4().makeScale(0, 0, 0)
  const v3 = new THREE.Vector3()
  function placeBubbles(c, now, from, span, shift) {
    const { smp } = c
    for (const b of c.bubbles) {
      const s = from + ((((b.base + shift) % span) + span) % span)
      if (s < c.back + 1 || s > c.front - 1) {
        bubbles.setMatrixAt(b.i, HIDE)
        continue
      }
      const k = Math.min(smp.N, Math.round((s / smp.L) * smp.N))
      const a = b.ang + 0.25 * Math.sin(now * 2.7 + b.ph)
      const r = bubbleR - b.size * 0.4
      v3.copy(smp.pts[k]).addScaledVector(smp.top[k], r * Math.cos(a)).addScaledVector(smp.side[k], r * Math.sin(a))
      const sz = b.size * (1 + 0.08 * Math.sin(now * 9 + b.ph))
      mat4.makeScale(sz * 1.25, sz, sz).setPosition(v3)
      bubbles.setMatrixAt(b.i, mat4)
    }
  }

  /** Called every frame. dt in seconds. */
  function update(dt, now) {
    plantUniforms.uTime.value = now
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

    // Water: while it flows, the trunk fills from the tank and moves up to the furthest open branch;
    // a branch fills once the trunk water passes its tee. When the flow stops everything stands still,
    // and only the outlet hose (after the valve) slowly drains out through the dripper.
    const flowing = state.flow_lpm > 0
    const open = branches.map((_, i) => flowing && state.plots[i].valve)
    const step = SPEED * dt
    if (flowing) {
      trunk.front = Math.min(trunk.L, trunk.front + step)
      trunk.shiftA += step
      trunk.split = Math.max(0, ...branches.filter((_, i) => open[i]).map((c) => c.tee))
    }
    branches.forEach((c, i) => {
      if (open[i]) {
        if (c.back > 0) {
          c.back = 0 // flow came back while it was draining: refill the outlet hose
          c.front = Math.min(c.front, c.split)
        }
        if (trunk.front >= c.tee) {
          c.front = Math.min(c.L, c.front + step)
          c.shiftA += step
          c.shiftB += step
        }
      } else if (c.front > c.split) {
        c.back = Math.max(c.back, c.split) + DRAIN * dt
        c.shiftB += DRAIN * dt
        if (c.back >= c.front) {
          c.front = c.split
          c.back = 0
        }
      }
    })
    for (const c of [trunk, ...branches]) {
      c.u.uFront.value = c.front
      c.u.uBack.value = c.back
      c.u.uSplit.value = c.split
      c.u.uShiftA.value = c.shiftA
      c.u.uShiftB.value = c.shiftB
      c.m.visible = c.front > 0
    }
    if (bubbles.visible) {
      placeBubbles(trunk, now, 0, Math.max(1, trunk.split || net.tee[4]), trunk.shiftA)
      for (const c of branches) placeBubbles(c, now, c.split, c.L - c.split, c.shiftB)
      bubbles.instanceMatrix.needsUpdate = true
    }

    // drops: steady while water reaches the dripper, slower while the outlet hose drains
    branches.forEach((c, i) => {
      const d = drip[i]
      const atTip = c.front >= c.L - 1
      d.rate = atTip ? (open[i] ? 1.4 : 0.45) : 0
      for (let k = 0; k < 2; k++) {
        if (d.rate === 0) {
          drops.setMatrixAt(i * 2 + k, HIDE)
          continue
        }
        d.phase[k] = (d.phase[k] + dt * d.rate) % 1
        const p = d.phase[k]
        let r
        let y
        if (p < 0.75) {
          r = 1.7 * Math.sqrt(p / 0.75) // grows at the tip
          y = d.tip.y - r * 1.2
        } else {
          r = 1.7
          y = d.tip.y - r * 1.2 - ((p - 0.75) / 0.25) ** 2 * (d.tip.y - d.floor + 1.5) // falls into the soil
        }
        mat4.makeScale(r * 0.85, r * 1.2, r * 0.85).setPosition(d.tip.x, y, d.tip.z)
        drops.setMatrixAt(i * 2 + k, mat4)
      }
    })
    drops.instanceMatrix.needsUpdate = true

    // tank surface: always a little alive, stronger ripples while the pump draws water
    rippleAmp += ((running ? 0.7 : rippleIdle) - rippleAmp) * Math.min(1, dt * 2)
    if (rippleAmp > 0.01 || surface.userData.rippled) {
      const pos = surfGeo.attributes.position
      for (let k = 0; k < pos.count; k++) {
        const x = surfBase[k * 3]
        const z = surfBase[k * 3 + 2]
        pos.array[k * 3 + 1] = rippleAmp * (Math.sin(x * 0.12 + now * 3.1) * 0.6 + Math.sin(z * 0.17 - now * 2.3) * 0.4)
      }
      pos.needsUpdate = true
      surfGeo.computeVertexNormals()
      surface.userData.rippled = rippleAmp > 0.01
    }
  }

  return { setState, update, setQuality }
}
