// Builds the maquette from reference/scene.json (the source of truth, units mm), with the same
// geometry rules as reference/entry_cm.js. For a light GPU load, every part that never changes is
// merged into one mesh per material; the parts that show live state (valves, pump, water, soil) stay
// separate. Picking uses each part's own geometry, kept outside the scene.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import scene from '../reference/scene.json'

export const SCENE = scene
/** scene mm (X right, Y back, Z up) → three.js (Y up). */
export const P = (x, y, z) => new THREE.Vector3(x - 500, z, -(y - 500))

const DYNAMIC = /^(valve\d|valvecoil\d|pump|pump_motor|water|soil\d)$/
const HIDDEN_LAYERS = new Set(['void']) // under-deck cables: not part of the live view

const matCache = {}
function mat(col, op = 1) {
  const k = col + op
  matCache[k] ??= new THREE.MeshStandardMaterial({ color: col, roughness: 0.78, metalness: 0.05, transparent: op < 1, opacity: op, depthWrite: op >= 0.5 })
  return matCache[k]
}
const hoseMat = new THREE.MeshPhysicalMaterial({ color: 0xcfe9f6, roughness: 0.18, metalness: 0, transparent: true, opacity: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.2, depthWrite: false })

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
 *   plants    { full, simple } merged plant meshes (low quality shows the simple one)
 */
export function buildModel(root) {
  const O = scene.objects
  const byId = {}
  const pick = []
  const dynamic = {}
  const hoses = {}
  const staticGeo = new Map() // material → geometries to merge
  const plantGeo = { full: [], simple: [] }
  const trays = O.filter((o) => o.id.startsWith('tray')).map((o) => [o.x0 - 2, o.y0 - 2, o.x1 + 2, o.y1 + 2])
  const yUp = new THREE.Vector3(0, 1, 0)

  const entry = (o) => (byId[o.id] ??= { o, meshes: [], pick: [] })
  function add(o, geo, material, { castShadow = (o.opacity ?? 1) >= 0.5 } = {}) {
    const e = entry(o)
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
      return
    }
    const key = material
    if (!staticGeo.has(key)) staticGeo.set(key, { geos: [], shadow: castShadow })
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
      else {
        g = new THREE.BoxGeometry(o.x1 - o.x0, o.z1 - o.z0, o.y1 - o.y0)
        const c = P((o.x0 + o.x1) / 2, (o.y0 + o.y1) / 2, (o.z0 + o.z1) / 2)
        g.translate(c.x, c.y, c.z)
      }
      add(o, g, mat(o.color, o.opacity ?? 1))
    } else if (o.kind === 'cyl') {
      const h = o.layer === 'holes' ? o.h + 4 : o.h
      const g = new THREE.CylinderGeometry(o.r2, o.r, h, o.seg || 20)
      if (o.axis === 'x') {
        g.rotateZ(Math.PI / 2)
        const c = P(o.cx, o.cy, o.z0)
        g.translate(c.x, c.y, c.z)
      } else {
        const c = P(o.cx, o.cy, o.z0 + h / 2)
        g.translate(c.x, c.y, c.z)
      }
      add(o, g, mat(o.color, o.opacity ?? 1))
    } else if (o.kind === 'sph') {
      const g = new THREE.SphereGeometry(o.r, 16, 10)
      g.scale(1, o.sy || 1, 1)
      const c = P(o.cx, o.cy, o.cz)
      g.translate(c.x, c.y, c.z)
      add(o, g, mat(o.color))
    } else if (o.kind === 'tube') {
      if (o.layer === 'hoses') {
        const hc = hoseCurve(o)
        if (!hc) continue
        hoses[o.id] = hc.curve
        add(o, new THREE.TubeGeometry(hc.curve, hc.segments, o.r, 12, false), hoseMat, { castShadow: false })
      } else {
        const m = mat(o.color)
        for (let i = 0; i < o.pts.length - 1; i++) {
          const a = P(...o.pts[i])
          const b = P(...o.pts[i + 1])
          const d = b.clone().sub(a)
          const L = d.length()
          if (L < 0.01) continue
          const g = new THREE.CylinderGeometry(o.r, o.r, L, 10)
          g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(yUp, d.clone().normalize()))
          const c = a.clone().add(b).multiplyScalar(0.5)
          g.translate(c.x, c.y, c.z)
          add(o, g, m)
        }
      }
    } else if (o.kind === 'plant') {
      // 3 leaves in full quality, 1 in low quality; both merged, only one shown.
      for (let k = 0; k < 3; k++) {
        const g = new THREE.ConeGeometry(4, o.h * (0.75 + 0.12 * k), 5)
        g.rotateZ((k - 1) * 0.35)
        const c = P(o.cx + (k - 1) * 2, o.cy, o.z0 + o.h * 0.4)
        g.translate(c.x, c.y, c.z)
        plantGeo.full.push({ g, color: o.color })
        if (k === 1) plantGeo.simple.push({ g: g.clone(), color: o.color })
        if (k === 1) {
          const pm = new THREE.Mesh(g)
          pm.userData.id = o.id
          pm.updateMatrixWorld()
          entry(o).pick.push(pm)
          pick.push(pm)
        }
      }
    } else if (o.kind === 'posts') {
      const g = new THREE.CylinderGeometry(o.r, o.r, o.h, 8)
      const geos = o.pts.map((p) => {
        const gg = g.clone()
        const c = P(p[0], p[1], o.z0 + o.h / 2)
        gg.translate(c.x, c.y, c.z)
        return gg
      })
      add(o, mergeGeometries(geos.map((x) => x.toNonIndexed()), false), mat(o.color))
    }
  }

  // Merge the static parts: one draw call per material.
  for (const [material, { geos, shadow }] of staticGeo) {
    const merged = mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g)), false)
    const m = new THREE.Mesh(merged, material)
    m.castShadow = shadow
    m.receiveShadow = true
    m.matrixAutoUpdate = false
    root.add(m)
  }
  const plants = {}
  for (const kind of ['full', 'simple']) {
    const byColor = new Map()
    for (const { g, color } of plantGeo[kind]) {
      if (!byColor.has(color)) byColor.set(color, [])
      byColor.get(color).push(g.toNonIndexed())
    }
    const group = new THREE.Group()
    for (const [color, geos] of byColor) {
      const m = new THREE.Mesh(mergeGeometries(geos, false), mat(color))
      m.castShadow = true
      group.add(m)
    }
    root.add(group)
    plants[kind] = group
  }
  plants.simple.visible = false
  return { byId, pick, dynamic, hoses, plants }
}

/** Box3 of a part (for framing the camera on it). */
export function boundsOf(entryOrEntries) {
  const box = new THREE.Box3()
  for (const e of [].concat(entryOrEntries)) for (const m of e.pick) box.expandByObject(m)
  return box
}

/**
 * The way water takes from the tank to plot n, along the real hoses:
 * tank → suction hose → pump → hose → flow meter → manifold (up to plot n's tee) → valve n → its hose → dripper.
 * Inside the pump, flow meter and valve the particles are hidden by the parts themselves.
 */
export function waterRoute(hoses, n) {
  const O = Object.fromEntries(scene.objects.map((o) => [o.id, o]))
  const tee = O[`h_in${n}`].pts[0][0] // x of plot n's tee on the manifold
  const route = new THREE.CurvePath()
  const line = (a, b) => route.add(new THREE.LineCurve3(P(...a), P(...b)))
  route.add(hoses.h_suction)
  line([810, 950, 112.5], [720, 950, 112.5]) // through the pump
  route.add(hoses.h_p2f)
  line([711, 954, 112.5], [649, 954, 112.5]) // through the flow meter
  // the manifold hose, from the flow meter up to the tee of plot n
  const man = hoses.h_man.getSpacedPoints(400)
  const cut = man.filter((p) => p.x >= tee - 500 - 0.5)
  route.add(new THREE.CatmullRomCurve3(cut.length > 1 ? cut : [man[0], P(tee, 954, 112.5)], false, 'centripetal'))
  route.add(hoses[`h_in${n}`])
  const vx = O[`h_in${n}`].pts[1]
  line([vx[0], 942, 112.5], [vx[0], 858, 112.5]) // through the valve
  route.add(hoses[`h_out${n}`])
  route.updateArcLengths()
  return route
}
