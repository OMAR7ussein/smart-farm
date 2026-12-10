// Builds the maquette from reference/scene.json (the source of truth, units mm), with the same
// geometry rules as reference/entry_cm.js. For a light GPU load, every part that never changes is
// merged into one mesh per material; the parts that show live state (valves, pump, water, soil) stay
// separate. Picking uses each part's own geometry, kept outside the scene.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import scene from '../reference/scene.json'
import { tex } from './assets.js'

export const SCENE = scene
/** scene mm (X right, Y back, Z up) → three.js (Y up). */
export const P = (x, y, z) => new THREE.Vector3(x - 500, z, -(y - 500))

const DYNAMIC = /^(valve\d|valvecoil\d|pump|pump_motor|water|soil\d)$/
const HIDDEN_LAYERS = new Set(['void']) // under-deck cables: not part of the live view

// ------------------------------------------------------------ procedural materials (no texture files)
// Each part gets a surface by what it is made of: wood, matte paint, soil, plastic, PCB, metal, clear plastic.
const SURFACE = [
  [/^(frame_|joist|deck$|shed$)/, { roughness: 0.68, metalness: 0 }], // plywood / wood
  [/^bed\d/, { roughness: 0.62, metalness: 0 }], // painted wooden bed frames
  [/^(base$|cbox_(floor|front|back|left|right)|shed_roof)/, { roughness: 0.92, metalness: 0 }], // matte black paint
  [/^(soil|tgravel|path|pad$)/, { roughness: 0.96, metalness: 0 }], // soil, gravel, concrete
  [/^grass$/, { roughness: 1, metalness: 0 }],
  [/^(pump_motor|psu|fence_posts|lamp|gate)/, { roughness: 0.32, metalness: 0.85 }], // metal
  [/^(valve\d|valvecoil|pump$|flow$|us_probe|drip|sensorjst|sign|bboard|fuse)/, { roughness: 0.38, metalness: 0 }], // plastic
  [/^(sensor\d|relay|ads|pi$|jsnboard)/, { roughness: 0.5, metalness: 0.05 }], // PCB / plastic case
  [/(lead|scab)/, { roughness: 0.42, metalness: 0 }], // cable insulation
  [/^(crown|shrub|trunk)/, { roughness: 0.85, metalness: 0 }],
]
const CLEAR = /^(tank$|cbox_lid$)/ // clear plastic / acrylic
const matCache = {}
function mat(col, op = 1, id = '') {
  const k = `${col}|${op}|${id.replace(/\d+$/, '')}`
  if (matCache[k]) return matCache[k]
  if (CLEAR.test(id)) {
    matCache[k] = new THREE.MeshPhysicalMaterial({ color: '#eaf6ff', roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide })
    return matCache[k]
  }
  const surf = SURFACE.find(([re]) => re.test(id))?.[1] ?? { roughness: 0.75, metalness: 0.02 }
  const emissive = /^bulb/.test(id) ? { emissive: col, emissiveIntensity: 0.8 } : {}
  matCache[k] = new THREE.MeshStandardMaterial({ color: col, ...surf, ...emissive, transparent: op < 1, opacity: op, depthWrite: op >= 0.5 })
  return matCache[k]
}
// Clear silicone hose: slightly tinted, glossy, see-through. High quality refracts (transmission).
const hoseMat = new THREE.MeshPhysicalMaterial({ color: 0xe4f3fa, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.2, clearcoat: 1, clearcoatRoughness: 0.08, depthWrite: false, side: THREE.DoubleSide })
const hoseMatHigh = new THREE.MeshPhysicalMaterial({ color: 0xeef8fc, roughness: 0.1, metalness: 0, transmission: 1, thickness: 1.5, ior: 1.41, attenuationColor: 0xcfeaf5, attenuationDistance: 12, clearcoat: 1, clearcoatRoughness: 0.06 })

// ------------------------------------------------------------ textured surfaces (Medium / High)
// Parts made of wood, matte paint, soil or concrete get the bundled CC0 textures, projected in world
// space (box mapping) so the grain keeps its real size on every board. Low quality keeps the plain colours.
const TEXTURED = [
  [/^(frame_|joist|deck$|shed$)/, { kind: 'wood', tile: 320, tint: 0.55 }],
  [/^bed\d/, { kind: 'wood', tile: 220, tint: 0.2 }],
  [/^(base$|cbox_(floor|front|back|left|right)|shed_roof)/, { kind: 'paint', tile: 160 }],
  [/^soil\d/, { kind: 'soil', tile: 170 }],
  [/^(pad$|path)/, { kind: 'pad', tile: 300, tint: 0.5 }],
]
const WHITE = new THREE.Color(1, 1, 1)
function richMat(lo, spec) {
  const m = lo.clone()
  if (spec.kind === 'wood') Object.assign(m, { map: tex('woodColor'), normalMap: tex('woodNormal'), roughnessMap: tex('woodRough'), roughness: 1 })
  if (spec.kind === 'paint') Object.assign(m, { normalMap: tex('paintNormal'), roughnessMap: tex('paintRough'), roughness: 0.95 })
  if (spec.kind === 'soil') Object.assign(m, { map: tex('soilColor'), normalMap: tex('soilNormal') })
  if (spec.kind === 'pad') Object.assign(m, { map: tex('padColor'), normalMap: tex('padNormal') })
  m.normalScale.setScalar({ wood: 0.6, paint: 0.4, soil: 1.2, pad: 0.5 }[spec.kind])
  if (spec.tint) m.color.lerp(WHITE, spec.tint)
  return m
}
/** World-space box mapping: each face takes the two axes it spans, in units of `tile` mm. */
function boxUV(g, tile) {
  const p = g.attributes.position
  const n = g.attributes.normal
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i))
    const ay = Math.abs(n.getY(i))
    const az = Math.abs(n.getZ(i))
    const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)]
    uv[2 * i] = u / tile
    uv[2 * i + 1] = v / tile
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
}

// Plants: natural greens and a gentle sway in the vertex shader (cheap: no per-frame CPU work).
export const plantUniforms = { uTime: { value: 0 }, uBase: { value: 0 } }
const PLANT_GREEN = { '#4f9e2f': '#4c8a3a', '#77c043': '#6fa64e' }
const plantMats = {}
function plantMat(col) {
  if (plantMats[col]) return plantMats[col]
  const m = new THREE.MeshStandardMaterial({ color: PLANT_GREEN[col] ?? col, roughness: 0.62, metalness: 0, side: THREE.DoubleSide })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = plantUniforms.uTime
    sh.uniforms.uBase = plantUniforms.uBase
    sh.vertexShader = 'uniform float uTime;\nuniform float uBase;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float hgt = max(0.0, position.y - uBase);
      float ph = position.x * 0.05 + position.z * 0.07;
      transformed.x += sin(uTime * 1.3 + ph) * hgt * 0.035;
      transformed.z += cos(uTime * 1.1 + ph) * hgt * 0.025;`,
    )
  }
  plantMats[col] = m
  return m
}

// Medium/High plants: one instanced mesh of real leaf shapes (a rosette of curved, folded leaves).
// The colour per plant (pale when the soil is dry, fresh when moist) is set from the live state.
const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0, side: THREE.DoubleSide })
leafMat.onBeforeCompile = (sh) => {
  sh.uniforms.uTime = plantUniforms.uTime
  sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
    '#include <begin_vertex>',
    `#include <begin_vertex>
    float hgt = max(0.0, position.y);
    vec2 ip = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
    float ph = ip.x * 0.05 + ip.y * 0.07;
    transformed.x += sin(uTime * 1.3 + ph) * hgt * hgt * 0.08;
    transformed.z += cos(uTime * 1.1 + ph) * hgt * hgt * 0.06;`,
  )
}
/** One plant, 1 unit tall-ish: 5 spreading outer leaves and 3 upright inner ones. */
function plantPrototype() {
  const spec = [
    ...[0, 1, 2, 3, 4].map((k) => [(k * 2 * Math.PI) / 5, 0.8, 1, 0.34]),
    ...[0, 1, 2].map((k) => [(k * 2 * Math.PI) / 3 + 0.6, 0.3, 0.8, 0.28]),
  ]
  const leaves = spec.map(([yaw, tilt, len, wid]) => {
    const g = new THREE.PlaneGeometry(1, 1, 2, 8)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) * 2 // -1..1 across the leaf
      const t = p.getY(i) + 0.5 // 0..1 along it
      const w = wid * Math.sin(Math.PI * Math.min(1, t ** 0.7)) * (1 - 0.15 * t)
      const a = t * len
      const out = Math.sin(tilt) * a + 0.35 * a * a // curves outwards
      const up = Math.cos(tilt) * a - 0.45 * a * a * Math.sin(tilt) // and droops at the tip
      p.setXYZ(i, u * w * 0.5 * len, up + Math.abs(u) * w * 0.22 * len, out) // folded along the midrib
    }
    g.rotateY(yaw)
    return g
  })
  const g = mergeGeometries(leaves)
  g.computeVertexNormals()
  return g
}
const hash01 = (s, k = 0) => {
  let h = 2166136261 ^ k
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return ((h >>> 0) % 10007) / 10007
}

/** Box geometry centred on the part; rounded where the real part is round-edged, a small bevel elsewhere. */
const ROUND = /^(valve\d|valvecoil|pump$|flow$|tank$|sensorjst|psu|pi$|relay|jsnboard|fuse|bboard)/
function boxGeo(o) {
  const w = o.x1 - o.x0
  const h = o.z1 - o.z0
  const d = o.y1 - o.y0
  const min = Math.min(w, h, d)
  let g
  if (ROUND.test(o.id) && min >= 4) g = new RoundedBoxGeometry(w, h, d, 3, Math.min(o.id === 'tank' ? 10 : 6, min * 0.3))
  else if (min >= 4) g = new RoundedBoxGeometry(w, h, d, 1, Math.min(1.5, min * 0.2)) // bevelled board edges
  else g = new THREE.BoxGeometry(w, h, d)
  const c = P((o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, (o.z0 + o.z1) / 2)
  g.translate(c.x, c.y, c.z)
  return g
}

function rectHoleShape(o, holes) {
  const s = new THREE.Shape()
  s.moveTo(o.x0, o.y0); s.lineTo(o.x1, o.y0); s.lineTo(o.x1, o.y1); s.lineTo(o.x0, o.y1); s.closePath()
  for (const h of holes) {
    const p = new THREE.Path()
    p.moveTo(h[0], h[1]); p.lineTo(h[0], h[3]); p.lineTo(h[2], h[3]); p.lineTo(h[2], h[1]); p.closePath()
    s.holes.push(p)
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: o.z1 - o.z0, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  g.translate(-500, o.z0, 500)
  return g
}

/** The soft hose path of entry_cm.js: rounded bends plus a slight sideways slack. */
function hoseCurve(o) {
  const pts = o.pts.map((p) => P(...p))
  const RAD = 40
  const path = new THREE.CurvePath()
  let cur = pts[0].clone()
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i]
    const nx = pts[i + 1]
    if (!nx) {
      if (cur.distanceTo(p) > 0.01) path.add(new THREE.LineCurve3(cur.clone(), p.clone()))
      break
    }
    const d1 = p.clone().sub(pts[i - 1])
    const d2 = nx.clone().sub(p)
    const l1 = d1.length()
    const l2 = d2.length()
    if (l1 < 0.01 || l2 < 0.01) continue
    const r = Math.min(RAD, l1 / 2, l2 / 2)
    const a = p.clone().sub(d1.normalize().multiplyScalar(r))
    const b = p.clone().add(d2.normalize().multiplyScalar(r))
    if (cur.distanceTo(a) > 0.01) path.add(new THREE.LineCurve3(cur.clone(), a))
    path.add(new THREE.QuadraticBezierCurve3(a, p.clone(), b))
    cur = b
  }
  if (!path.curves.length) return null
  const N = Math.max(60, Math.round(path.getLength() / 3))
  const sp = path.getSpacedPoints(N)
  const tot = path.getLength()
  let seed = 0
  for (const ch of o.id) seed = (seed * 31 + ch.charCodeAt(0)) % 997
  const up = new THREE.Vector3(0, 1, 0)
  const wp = sp.map((p, i) => {
    const t = sp[Math.min(N, i + 1)].clone().sub(sp[Math.max(0, i - 1)])
    if (t.length() < 1e-6) return p
    t.normalize()
    const side = new THREE.Vector3().crossVectors(t, up)
    const k = side.length()
    if (k < 0.5) return p
    side.divideScalar(k)
    const s = (i / N) * tot
    const env = Math.min(1, s / 40, (tot - s) / 40) * Math.min(1, k * k)
    const off = env * (2.4 * Math.sin(s / 38 + seed) + 1.2 * Math.sin(s / 17 + seed * 1.7))
    return p.clone().add(side.multiplyScalar(off))
  })
  return { curve: new THREE.CatmullRomCurve3(wp, false, 'centripetal'), segments: N * 2 }
}

/** Size in cm for the info card (scene units are mm). */
export function sizeCm(o) {
  const f = (v) => Math.round(v) / 10
  if (o.kind === 'box') return [o.x1 - o.x0, o.y1 - o.y0, o.z1 - o.z0].map(f)
  if (o.kind === 'cyl') return (o.axis === 'x' ? [o.h, 2 * o.r, 2 * o.r] : [2 * o.r, 2 * o.r, o.h]).map(f)
  if (o.kind === 'sph') return [2 * o.r, 2 * o.r, 2 * o.r * (o.sy || 1)].map(f)
  return null
}
export function tubeLengthCm(o) {
  let L = 0
  for (let i = 0; i < o.pts.length - 1; i++) L += Math.hypot(...o.pts[i].map((v, k) => v - o.pts[i + 1][k]))
  return { d: Math.round(2 * o.r) / 10, l: Math.round(L) / 10 }
}

/**
 * Builds everything into `root`. Returns
 *   byId      id → { o, meshes: [render meshes], pick: [pick meshes] }
 *   pick      all pick meshes (not in the scene; raycast them directly)
 *   dynamic   id → render mesh, for the live parts
 *   hoses     id → hose curve (water particles follow these)
 *   plants    { full: instanced leaf plants, simple: merged cones (Low), plot: plot number per instance }
 *   setDetail(level)  'low' | 'medium' | 'high': plain or textured materials, plants and hose look
 */
export function buildModel(root) {
  const O = scene.objects
  const byId = {}
  const pick = []
  const dynamic = {}
  const hoses = {}
  const staticGeo = new Map() // material → geometries to merge
  const plantGeo = { simple: [] }
  const plantObjs = []
  const detail = [] // { mesh, lo, spec }: meshes whose material is textured on Medium/High
  const hoseGeo = { hi: [], lo: [] }
  const trays = O.filter((o) => o.id.startsWith('tray')).map((o) => [o.x0 - 2, o.y0 - 2, o.x1 + 2, o.y1 + 2])
  const yUp = new THREE.Vector3(0, 1, 0)

  const entry = (o) => (byId[o.id] ??= { o, meshes: [], pick: [] })
  function add(o, geo, material, { castShadow = (o.opacity ?? 1) >= 0.5 } = {}) {
    const e = entry(o)
    const spec = TEXTURED.find(([re]) => re.test(o.id))?.[1]
    if (spec) boxUV(geo, spec.tile)
    const pm = new THREE.Mesh(geo)
    pm.userData.id = o.id
    pm.updateMatrixWorld()
    e.pick.push(pm)
    pick.push(pm)
    if (DYNAMIC.test(o.id)) {
      const m = new THREE.Mesh(geo, material.clone())
      m.castShadow = castShadow
      m.receiveShadow = true
      root.add(m)
      e.meshes.push(m)
      dynamic[o.id] = m
      if (spec) detail.push({ mesh: m, lo: m.material, spec })
      return
    }
    const key = material
    if (!staticGeo.has(key)) staticGeo.set(key, { geos: [], shadow: castShadow, spec })
    staticGeo.get(key).geos.push(geo)
  }

  for (const o of O) {
    if (HIDDEN_LAYERS.has(o.layer)) continue
    if (o.kind === 'box') {
      if (o.id.startsWith('tray')) {
        const m = mat(o.color, 0.55)
        const t = 2
        for (const [a, b, c, e, f, z] of [
          [o.x0, o.y0, o.z0, o.x1, o.y0 + t, o.z1],
          [o.x0, o.y1 - t, o.z0, o.x1, o.y1, o.z1],
          [o.x0, o.y0, o.z0, o.x0 + t, o.y1, o.z1],
          [o.x1 - t, o.y0, o.z0, o.x1, o.y1, o.z1],
          [o.x0, o.y0, o.z0, o.x1, o.y1, o.z0 + t],
        ]) {
          const g = new THREE.BoxGeometry(e - a, z - c, f - b)
          const cc = P((a + e) / 2, (b + f) / 2, (c + z) / 2)
          g.translate(cc.x, cc.y, cc.z)
          add(o, g, m)
        }
        continue
      }
      let g
      if (o.id === 'deck' || o.id === 'grass') g = rectHoleShape(o, trays)
      else g = boxGeo(o)
      add(o, g, mat(o.color, o.opacity ?? 1, o.id), { castShadow: !CLEAR.test(o.id) && (o.opacity ?? 1) >= 0.5 })
    } else if (o.kind === 'cyl') {
      const h = o.layer === 'holes' ? o.h + 4 : o.h
      const g = new THREE.CylinderGeometry(o.r2, o.r, h, Math.max(o.seg || 20, 28))
      if (o.axis === 'x') {
        g.rotateZ(Math.PI / 2)
        const c = P(o.cx, o.cy, o.z0)
        g.translate(c.x, c.y, c.z)
      } else {
        const c = P(o.cx, o.cy, o.z0 + h / 2)
        g.translate(c.x, c.y, c.z)
      }
      add(o, g, mat(o.color, o.opacity ?? 1, o.id))
    } else if (o.kind === 'sph') {
      const g = new THREE.SphereGeometry(o.r, 20, 14)
      g.scale(1, o.sy || 1, 1)
      const c = P(o.cx, o.cy, o.cz)
      g.translate(c.x, c.y, c.z)
      add(o, g, mat(o.color, 1, o.id))
    } else if (o.kind === 'tube') {
      if (o.layer === 'hoses') {
        const hc = hoseCurve(o)
        if (!hc) continue
        hoses[o.id] = hc.curve
        // Two detail levels; Low quality shows the light one.
        const hi = new THREE.TubeGeometry(hc.curve, hc.segments, o.r, 18, false)
        hoseGeo.hi.push(hi)
        hoseGeo.lo.push(new THREE.TubeGeometry(hc.curve, Math.ceil(hc.segments / 2), o.r, 8, false))
        const pm = new THREE.Mesh(hi)
        pm.userData.id = o.id
        entry(o).pick.push(pm)
        pick.push(pm)
      } else {
        const m = mat(o.color, 1, o.id)
        for (let i = 0; i < o.pts.length - 1; i++) {
          const a = P(...o.pts[i])
          const b = P(...o.pts[i + 1])
          const d = b.clone().sub(a)
          const L = d.length()
          if (L < 0.01) continue
          const g = new THREE.CylinderGeometry(o.r, o.r, L, 12)
          g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(yUp, d.clone().normalize()))
          const c = a.clone().add(b).multiplyScalar(0.5)
          g.translate(c.x, c.y, c.z)
          add(o, g, m)
        }
      }
    } else if (o.kind === 'plant') {
      // Low quality: one merged cone per plant. Medium/High: instanced leaf rosettes (built below).
      const g = new THREE.ConeGeometry(4, o.h * 0.87, 5)
      const c = P(o.cx, o.cy, o.z0 + o.h * 0.4)
      g.translate(c.x, c.y, c.z)
      plantGeo.simple.push({ g, color: o.color })
      const pm = new THREE.Mesh(g)
      pm.userData.id = o.id
      pm.updateMatrixWorld()
      entry(o).pick.push(pm)
      pick.push(pm)
      plantObjs.push(o)
    } else if (o.kind === 'posts') {
      const g = new THREE.CylinderGeometry(o.r, o.r, o.h, 8)
      const geos = o.pts.map((p) => {
        const gg = g.clone()
        const c = P(p[0], p[1], o.z0 + o.h / 2)
        gg.translate(c.x, c.y, c.z)
        return gg
      })
      add(o, mergeGeometries(geos.map((x) => x.toNonIndexed()), false), mat(o.color, 1, o.id))
    }
  }

  // Merge the static parts: one draw call per material.
  for (const [material, { geos, shadow, spec }] of staticGeo) {
    const merged = mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)), false)
    const m = new THREE.Mesh(merged, material)
    m.castShadow = shadow
    m.receiveShadow = true
    m.matrixAutoUpdate = false
    root.add(m)
    if (spec) detail.push({ mesh: m, lo: material, spec })
  }
  const plants = { plot: plantObjs.map((o) => +o.id.match(/^plant(\d+)_/)[1]) }
  {
    const byColor = new Map()
    for (const { g, color } of plantGeo.simple) {
      if (!byColor.has(color)) byColor.set(color, [])
      byColor.get(color).push(g.toNonIndexed())
    }
    const group = new THREE.Group()
    for (const [color, geos] of byColor) {
      const m = new THREE.Mesh(mergeGeometries(geos, false), plantMat(color))
      m.castShadow = true
      group.add(m)
    }
    root.add(group)
    plants.simple = group
  }
  {
    const leaves = new THREE.InstancedMesh(plantPrototype(), leafMat, plantObjs.length)
    const d = new THREE.Object3D()
    plantObjs.forEach((o, i) => {
      d.position.copy(P(o.cx, o.cy, o.z0))
      d.rotation.set(0, hash01(o.id) * Math.PI * 2, 0)
      d.scale.setScalar(o.h * (0.8 + 0.25 * hash01(o.id, 7)))
      d.updateMatrix()
      leaves.setMatrixAt(i, d.matrix)
      leaves.setColorAt(i, new THREE.Color(o.color))
    })
    leaves.castShadow = true
    leaves.receiveShadow = true
    root.add(leaves)
    plants.full = leaves
  }
  plants.simple.visible = false
  plantUniforms.uBase.value = scene.objects.find((o) => o.id === 'soil1').z1
  const hoseMeshes = {}
  for (const k of ['hi', 'lo']) {
    const m = new THREE.Mesh(mergeGeometries(hoseGeo[k].map((g) => g.toNonIndexed()), false), hoseMat)
    m.renderOrder = 2 // after the water inside, so the water shows through
    m.matrixAutoUpdate = false
    root.add(m)
    hoseMeshes[k] = m
  }
  hoseMeshes.lo.visible = false

  const rich = new Map()
  function setDetail(level) {
    const low = level === 'low'
    for (const d of detail) {
      if (!low && !rich.has(d.lo)) rich.set(d.lo, richMat(d.lo, d.spec))
      d.mesh.material = low ? d.lo : rich.get(d.lo)
    }
    plants.full.visible = !low
    plants.simple.visible = low
    hoseMeshes.hi.visible = !low
    hoseMeshes.lo.visible = low
    hoseMeshes.hi.material = level === 'high' ? hoseMatHigh : hoseMat
  }
  return { byId, pick, dynamic, hoses, plants, hoseMeshes, setDetail }
}

/** Box3 of a part (for framing the camera on it). */
export function boundsOf(entryOrEntries) {
  const box = new THREE.Box3()
  for (const e of [].concat(entryOrEntries)) for (const m of e.pick) box.expandByObject(m)
  return box
}

/**
 * The way water takes along the real hoses, in two parts:
 *   trunk     tank → suction hose → pump → hose → flow meter → the whole manifold (a dead end, it fills up)
 *   branch n  manifold tee → valve n inlet hose → through the valve → outlet hose → dripper
 * tee[n] is where branch n leaves the trunk (arc length along the trunk), valveEnd[n] where the outlet
 * hose starts on branch n. Inside the pump, flow meter and valve the water is hidden by the parts.
 */
export function waterNetwork(hoses) {
  const O = Object.fromEntries(scene.objects.map((o) => [o.id, o]))
  const trunk = new THREE.CurvePath()
  const line = (path, a, b) => path.add(new THREE.LineCurve3(P(...a), P(...b)))
  trunk.add(hoses.h_suction)
  line(trunk, [810, 950, 112.5], [720, 950, 112.5]) // through the pump
  trunk.add(hoses.h_p2f)
  line(trunk, [711, 954, 112.5], [649, 954, 112.5]) // through the flow meter
  const before = trunk.getLength()
  trunk.add(hoses.h_man)
  trunk.updateArcLengths()
  const man = O.h_man.pts
  const manLen = hoses.h_man.getLength()
  const tee = {}
  const valveEnd = {}
  const branches = {}
  for (let n = 1; n <= 6; n++) {
    const x = O[`h_in${n}`].pts[0][0]
    tee[n] = before + ((man[0][0] - x) / (man[0][0] - man[man.length - 1][0])) * manLen
    const b = new THREE.CurvePath()
    b.add(hoses[`h_in${n}`])
    const vx = O[`h_in${n}`].pts[1]
    line(b, [vx[0], 942, 112.5], [vx[0], 858, 112.5]) // through the valve
    valveEnd[n] = b.getLength()
    b.add(hoses[`h_out${n}`])
    b.updateArcLengths()
    branches[n] = b
  }
  return { trunk, branches, tee, valveEnd }
}
