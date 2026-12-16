import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

/**
 * Shared Pixar / Nintendo Vinyl Toy material, texture, lighting & disposal kit
 * for Metabook 3D Cartoon interactive stages.
 */

export const TOY_PALETTE = {
  ink: 0x182230,
  cream: 0xfff9f0,
  warmWood: 0xf7dfc0,
  warmWoodEdge: 0xd9a870,
  emerald: 0x10b981,
  emeraldLight: 0x6ee7b7,
  emeraldDark: 0x059669,
  coral: 0xf43f5e,
  coralLight: 0xfda4af,
  coralDark: 0xe11d48,
  gold: 0xf59e0b,
  goldBright: 0xfcd34d,
  sky: 0x0ea5e9,
  skyLight: 0x7dd3fc,
  lavender: 0x8b5cf6,
  rose: 0xfb7185,
  white: 0xffffff,
  blush: 0xff8fa3,
  ropeGold: 0xe7b96a,
  ropeShadow: 0xb9823c,
} as const

export const HOODIE_COLORS = [
  0x10b981, // Mint Emerald
  0x0ea5e9, // Sky Blue
  0xf59e0b, // Sunny Gold
  0xfb7185, // Rose Coral
  0x8b5cf6, // Playful Lavender
] as const

export const SKIN_TONES = [
  0xffe1c4,
  0xf6c9a2,
  0xffd6b8,
  0xe7b084,
  0xfae0c8,
] as const

/** Probe WebGL availability safely without throwing or polluting logs. */
export function isWebGLAvailable(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    const gl =
      canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext('webgl', { failIfMajorPerformanceCaveat: false })
    return Boolean(gl)
  } catch {
    return false
  }
}

/** Configure WebGLRenderer for warm sunlit Pixar/Nintendo vinyl-toy rendering. */
export function setupToyRenderer(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(Math.max(1, width), Math.max(1, height), false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.94
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.setClearColor(0x000000, 0)
  return renderer
}

/** Bake a lightweight studio RoomEnvironment IBL texture so vinyl & gold gleams warmly. */
export function createStudioIBL(renderer: THREE.WebGLRenderer): {
  texture: THREE.Texture
  dispose: () => void
} {
  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()
  const roomEnv = new RoomEnvironment()
  const rt = pmrem.fromScene(roomEnv, 0.04)
  roomEnv.dispose()
  pmrem.dispose()
  return {
    texture: rt.texture,
    dispose: () => {
      rt.dispose()
    },
  }
}

/** Standard warm sunlit studio light rig matching Nintendo/Pixar clay diorama look. */
export function addToyStudioLights(scene: THREE.Scene): void {
  const hemi = new THREE.HemisphereLight(0xfff9f0, 0xfde68a, 1.1)
  hemi.position.set(0, 10, 0)
  scene.add(hemi)

  const key = new THREE.DirectionalLight(0xfffbeb, 1.42)
  key.position.set(5.5, 9.8, 6.2)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.near = 1
  key.shadow.camera.far = 26
  key.shadow.camera.left = -6.5
  key.shadow.camera.right = 6.5
  key.shadow.camera.top = 5.5
  key.shadow.camera.bottom = -5.5
  key.shadow.bias = -0.0006
  key.shadow.normalBias = 0.025
  scene.add(key)

  const rim = new THREE.DirectionalLight(0x7dd3fc, 0.65)
  rim.position.set(-6.5, 5.2, -5.5)
  scene.add(rim)

  const bounce = new THREE.DirectionalLight(0xfef3c7, 0.28)
  bounce.position.set(0, -3, 5)
  scene.add(bounce)
}

/** Soft matte-satin polymer clay (character cheeks, wood, turf, clouds). */
export function createClayMaterial(
  color: THREE.ColorRepresentation,
  opts?: {
    roughness?: number
    metalness?: number
    emissive?: THREE.ColorRepresentation
    emissiveIntensity?: number
    transparent?: boolean
    opacity?: number
    map?: THREE.Texture | null
    side?: THREE.Side
  },
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts?.roughness ?? 0.56,
    metalness: opts?.metalness ?? 0.02,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
    map: opts?.map ?? null,
    side: opts?.side ?? THREE.FrontSide,
    envMapIntensity: 0.5,
  })
}

/** Glossy vinyl collectible toy shell (heads, helmets, megaphones, tokens). */
export function createVinylMaterial(
  color: THREE.ColorRepresentation,
  opts?: {
    roughness?: number
    clearcoat?: number
    clearcoatRoughness?: number
    emissive?: THREE.ColorRepresentation
    emissiveIntensity?: number
    transparent?: boolean
    opacity?: number
    map?: THREE.Texture | null
  },
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.02,
    roughness: opts?.roughness ?? 0.28,
    clearcoat: opts?.clearcoat ?? 0.72,
    clearcoatRoughness: opts?.clearcoatRoughness ?? 0.16,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
    map: opts?.map ?? null,
    envMapIntensity: 0.85,
  })
}

/** Plush hoodie / jersey fabric with subtle soft edge sheen. */
export function createHoodieMaterial(color: THREE.ColorRepresentation): THREE.MeshPhysicalMaterial {
  const base = new THREE.Color(color)
  const sheenTint = base.clone().lerp(new THREE.Color(0xffffff), 0.55)
  return new THREE.MeshPhysicalMaterial({
    color: base,
    metalness: 0.0,
    roughness: 0.78,
    sheen: 0.85,
    sheenRoughness: 0.55,
    sheenColor: sheenTint,
    envMapIntensity: 0.45,
  })
}

/** Toy gold / brass / chrome metallic material for ingots, coins, horns, crowns. */
export function createToyMetalMaterial(
  color: THREE.ColorRepresentation,
  opts?: { roughness?: number; metalness?: number; emissive?: THREE.ColorRepresentation; emissiveIntensity?: number },
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: opts?.metalness ?? 0.84,
    roughness: opts?.roughness ?? 0.22,
    clearcoat: 0.5,
    clearcoatRoughness: 0.14,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    envMapIntensity: 1.25,
  })
}

/** Procedural warm maple/cream toy tabletop canvas texture with soft wood grain & cream border. */
export function createWoodTableTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 512, 512)
    grad.addColorStop(0, '#FFF5E4')
    grad.addColorStop(0.5, '#F9E3C2')
    grad.addColorStop(1, '#F2D3A4')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 512, 512)

    // Subtle soft wood-plank bands
    for (let i = 0; i < 16; i++) {
      const y = (i / 16) * 512
      ctx.fillStyle = i % 2 === 0 ? 'rgba(217, 155, 86, 0.06)' : 'rgba(255, 255, 255, 0.08)'
      ctx.fillRect(0, y, 512, 512 / 16)
      ctx.strokeStyle = 'rgba(180, 120, 60, 0.08)'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(0, y)
      for (let x = 0; x <= 512; x += 32) {
        ctx.lineTo(x, y + Math.sin(x * 0.025 + i) * 3.5)
      }
      ctx.stroke()
    }

    // Subtle playful toy-desk grid dots
    ctx.fillStyle = 'rgba(160, 110, 60, 0.09)'
    for (let gx = 24; gx < 512; gx += 32) {
      for (let gy = 24; gy < 512; gy += 32) {
        ctx.beginPath()
        ctx.arc(gx, gy, 2, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(0.24, 0.24)
  tex.needsUpdate = true
  return tex
}

/** Procedural pastel stadium mowed-turf texture with clean stripe mowing bands. */
export function createStadiumTurfTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const stripes = 12
    const w = canvas.width / stripes
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#A7F3D0' : '#86EFAC'
      ctx.fillRect(i * w, 0, w + 1, canvas.height)
    }

    // Soft playful sun-dappled speckle
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)'
    for (let i = 0; i < 180; i++) {
      const x = (i * 73) % 512
      const y = (i * 41) % 256
      ctx.beginPath()
      ctx.arc(x, y, 2.2, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(0.14, 0.25)
  tex.needsUpdate = true
  return tex
}

/** Soft radial AO contact-shadow texture so every toy sits grounded on the tabletop. */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60)
    grad.addColorStop(0, 'rgba(24, 34, 48, 0.34)')
    grad.addColorStop(0.55, 'rgba(24, 34, 48, 0.14)')
    grad.addColorStop(1, 'rgba(24, 34, 48, 0.0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 128, 128)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

/** Crisp high-contrast comic-bordered canvas badge showing asset ticker + direction triangle. */
export function createTickerPlateTexture(
  symbol: string,
  direction: 'long' | 'short',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 224
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const isLong = direction === 'long'
    // Crisp solid dark-navy comic backing
    ctx.fillStyle = '#182230'
    ctx.fillRect(0, 0, 512, 224)

    // Rounded cream card face with thick ink border
    ctx.fillStyle = '#FFFDF8'
    ctx.strokeStyle = '#182230'
    ctx.lineWidth = 18
    ctx.beginPath()
    ctx.roundRect(14, 14, 484, 196, 36)
    ctx.fill()
    ctx.stroke()

    // High-contrast colored left accent tab
    ctx.fillStyle = isLong ? '#059669' : '#E11D48'
    ctx.beginPath()
    ctx.roundRect(30, 30, 96, 164, 22)
    ctx.fill()

    // Bold white direction triangle inside accent tab
    ctx.fillStyle = '#FFFFFF'
    ctx.beginPath()
    if (isLong) {
      ctx.moveTo(78, 66)
      ctx.lineTo(108, 148)
      ctx.lineTo(48, 148)
    } else {
      ctx.moveTo(78, 158)
      ctx.lineTo(108, 76)
      ctx.lineTo(48, 76)
    }
    ctx.closePath()
    ctx.fill()

    // Razor-sharp ultra-bold dark ticker text
    const clean = symbol.trim().toUpperCase().slice(0, 6)
    const fontSize = clean.length <= 3 ? 98 : clean.length === 4 ? 88 : clean.length === 5 ? 76 : 66
    ctx.fillStyle = '#0F172A'
    ctx.font = `900 ${fontSize}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(clean, 308, 118)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  tex.needsUpdate = true
  return tex
}

/** Thorough recursive cleanup of geometries, materials, and maps under any Object3D. */
export function disposeObject3D(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (mesh.geometry) {
      geometries.add(mesh.geometry)
    }
    const mat = mesh.material
    if (Array.isArray(mat)) {
      for (const m of mat) {
        if (m) materials.add(m)
      }
    } else if (mat) {
      materials.add(mat)
    }
  })

  for (const mat of materials) {
    const record = mat as unknown as Record<string, unknown>
    for (const value of Object.values(record)) {
      if (value && typeof value === 'object' && 'isTexture' in value) {
        textures.add(value as THREE.Texture)
      }
    }
    mat.dispose()
  }

  for (const tex of textures) {
    tex.dispose()
  }

  for (const geo of geometries) {
    geo.dispose()
  }
}
