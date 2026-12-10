// Local CC0 textures and the studio HDRI (see assets/SOURCES.md). Nothing is fetched from the internet:
// Vite copies these files into dist/ and run.py serves them. Loaded only when Medium/High is first used.
import * as THREE from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import hdrUrl from './assets/studio_small_09_512.hdr?url'
import padColor from './assets/pad_color.webp?url'
import padNormal from './assets/pad_normal.webp?url'
import paintNormal from './assets/paint_normal.webp?url'
import paintRough from './assets/paint_rough.webp?url'
import soilColor from './assets/soil_color.webp?url'
import soilNormal from './assets/soil_normal.webp?url'
import woodColor from './assets/wood_color.webp?url'
import woodNormal from './assets/wood_normal.webp?url'
import woodRough from './assets/wood_rough.webp?url'

const URLS = { padColor, padNormal, paintNormal, paintRough, soilColor, soilNormal, woodColor, woodNormal, woodRough }
const loader = new THREE.TextureLoader()
const cache = {}

/** A repeating texture (colour maps in sRGB, data maps linear). */
export function tex(name) {
  if (cache[name]) return cache[name]
  const t = loader.load(URLS[name])
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = /Color$/.test(name) ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 4
  cache[name] = t
  return t
}
export function setAnisotropy(a) {
  for (const t of Object.values(cache)) {
    if (t.anisotropy !== a) {
      t.anisotropy = a
      t.needsUpdate = true
    }
  }
}

let envPromise = null
/** Prefiltered environment map from the bundled HDRI (reflections + ambient light). */
export function loadEnvironment(renderer) {
  envPromise ??= new HDRLoader().loadAsync(hdrUrl).then((hdr) => {
    hdr.mapping = THREE.EquirectangularReflectionMapping
    const pmrem = new THREE.PMREMGenerator(renderer)
    const env = pmrem.fromEquirectangular(hdr).texture
    hdr.dispose()
    pmrem.dispose()
    return env
  })
  return envPromise
}
