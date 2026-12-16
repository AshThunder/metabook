import * as THREE from 'three'
import {
  TOY_PALETTE,
  createClayMaterial,
  createHoodieMaterial,
  createToyMetalMaterial,
  createVinylMaterial,
} from './toyMaterials'
import { attachCuteToyFace, createRoundedPlinthGeometry } from './toyPrimitives'

export interface TugPullerHandle {
  group: THREE.Group
  bodyPivot: THREE.Group
  leftArm: THREE.Group
  rightArm: THREE.Group
  baseLocalX: number
  phase: number
  team: 'bear' | 'bull'
}

/**
 * Handcrafted 3D cartoon Tug-of-War Puller:
 * - Bear Team (Left, Coral Red): plush bear-ear cap, determined face, leaning back gripping rope
 * - Bull Team (Right, Mint Emerald): curved golden bull horns, upbeat face, leaning back gripping rope
 */
export function createTugPuller(
  team: 'bear' | 'bull',
  variantIndex: number,
  shadowTex: THREE.Texture,
): TugPullerHandle {
  const isBull = team === 'bull'
  const root = new THREE.Group()
  root.name = `tug-puller-${team}-${variantIndex}`

  const jerseyMat = createHoodieMaterial(isBull ? TOY_PALETTE.emerald : TOY_PALETTE.coral)
  const trimMat = createVinylMaterial(isBull ? TOY_PALETTE.emeraldDark : TOY_PALETTE.coralDark, {
    roughness: 0.3,
  })
  const skinMat = createVinylMaterial(variantIndex % 2 === 0 ? 0xffe0c4 : 0xf4c39c, {
    roughness: 0.35,
    clearcoat: 0.45,
  })
  const creamMat = createClayMaterial(TOY_PALETTE.cream, { roughness: 0.45 })
  const darkMat = createClayMaterial(TOY_PALETTE.ink, { roughness: 0.55 })
  const goldMat = createToyMetalMaterial(TOY_PALETTE.goldBright)

  // Contact shadow disc
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.85, 0.85),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.01
  root.add(shadow)

  const bodyPivot = new THREE.Group()
  root.add(bodyPivot)

  // Sturdy braced sneakers planted into turf
  const shoeGeo = new THREE.SphereGeometry(0.105, 12, 10)
  for (const side of [-1, 1] as const) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.11, 4, 10), darkMat)
    leg.position.set(side * 0.11, 0.15, side * 0.06)
    leg.rotation.x = -0.18
    leg.castShadow = true
    bodyPivot.add(leg)

    const shoe = new THREE.Mesh(shoeGeo, darkMat)
    shoe.scale.set(0.95, 0.65, 1.32)
    shoe.position.set(side * 0.11, 0.065, side * 0.06 + 0.05)
    shoe.castShadow = true
    bodyPivot.add(shoe)

    const sole = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.102, 0.03, 12), creamMat)
    sole.scale.set(0.95, 1, 1.25)
    sole.position.set(side * 0.11, 0.02, side * 0.06 + 0.05)
    bodyPivot.add(sole)
  }

  // Sculpted sporty jersey torso
  const torsoPts = [
    new THREE.Vector2(0.01, 0.18),
    new THREE.Vector2(0.24, 0.19),
    new THREE.Vector2(0.28, 0.30),
    new THREE.Vector2(0.26, 0.48),
    new THREE.Vector2(0.19, 0.64),
    new THREE.Vector2(0.01, 0.66),
  ]
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoPts, 20), jerseyMat)
  torso.castShadow = true
  bodyPivot.add(torso)

  // Sporty cream varsity stripe across chest
  const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.032, 8, 22), creamMat)
  stripe.rotation.x = Math.PI / 2
  stripe.position.y = 0.41
  bodyPivot.add(stripe)

  // Both arms reaching forward (+Z) to grip the braided rope!
  const leftArm = new THREE.Group()
  leftArm.position.set(-0.24, 0.52, 0.04)
  const armGeo = new THREE.CapsuleGeometry(0.066, 0.22, 4, 10)
  const lMesh = new THREE.Mesh(armGeo, jerseyMat)
  lMesh.rotation.x = Math.PI / 2 - 0.15
  lMesh.rotation.z = -0.25
  lMesh.position.set(0.04, -0.02, 0.16)
  lMesh.castShadow = true
  leftArm.add(lMesh)
  const lHand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 10), skinMat)
  lHand.position.set(0.09, -0.04, 0.32)
  leftArm.add(lHand)
  bodyPivot.add(leftArm)

  const rightArm = new THREE.Group()
  rightArm.position.set(0.24, 0.52, 0.04)
  const rMesh = new THREE.Mesh(armGeo, jerseyMat)
  rMesh.rotation.x = Math.PI / 2 - 0.15
  rMesh.rotation.z = 0.25
  rMesh.position.set(-0.04, -0.02, 0.16)
  rMesh.castShadow = true
  rightArm.add(rMesh)
  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 10), skinMat)
  rHand.position.set(-0.09, -0.04, 0.32)
  rightArm.add(rHand)
  bodyPivot.add(rightArm)

  // Expressive chibi head
  const head = new THREE.Group()
  head.position.set(0, 0.96, 0)
  bodyPivot.add(head)

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.31, 22, 18), skinMat)
  headMesh.scale.set(1.05, 0.95, 1.0)
  headMesh.castShadow = true
  head.add(headMesh)

  attachCuteToyFace(head, {
    headRadius: 0.31,
    mood: isBull ? 'happy' : 'determined',
  })

  // Team cap / horns / bear ears
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.325, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55),
    trimMat,
  )
  cap.scale.set(1.05, 0.98, 1.02)
  cap.position.set(0, 0.035, -0.01)
  cap.castShadow = true
  head.add(cap)

  if (isBull) {
    for (const side of [-1, 1] as const) {
      const hornCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.18, 0.22, 0.04),
        new THREE.Vector3(side * 0.31, 0.30, 0.09),
        new THREE.Vector3(side * 0.35, 0.43, 0.13),
      ])
      const horn = new THREE.Mesh(
        new THREE.TubeGeometry(hornCurve, 12, 0.038, 8, false),
        goldMat,
      )
      horn.castShadow = true
      head.add(horn)
    }
  } else {
    for (const side of [-1, 1] as const) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), trimMat)
      ear.scale.set(1, 1, 0.68)
      ear.position.set(side * 0.23, 0.29, 0.01)
      ear.castShadow = true
      head.add(ear)
      const inner = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), creamMat)
      inner.scale.set(1, 1, 0.45)
      inner.position.set(side * 0.23, 0.29, 0.062)
      head.add(inner)
    }
  }

  // Face toward center of stadium (+X for Bear on left, -X for Bull on right)
  root.rotation.y = isBull ? -Math.PI / 2 : Math.PI / 2

  return {
    group: root,
    bodyPivot,
    leftArm,
    rightArm,
    baseLocalX: 0,
    phase: variantIndex * 1.05 + (isBull ? 0.4 : 0),
    team,
  }
}

export interface MegaphoneSquadHandle {
  group: THREE.Group
  mascots: Array<{
    root: THREE.Group
    hornPivot: THREE.Group
    rings: THREE.Mesh[]
    phase: number
  }>
}

/**
 * Giant chunky 3D Cartoon Megaphone Characters blasting pulsing 3D sound rings
 * (shown on the winning side during `Follower Hype (Loudest)` mode!).
 */
export function createMegaphoneSquad(
  side: 'bear' | 'bull',
  shadowTex: THREE.Texture,
): MegaphoneSquadHandle {
  const isBull = side === 'bull'
  const group = new THREE.Group()
  group.name = `megaphone-squad-${side}`

  const mainColor = isBull ? TOY_PALETTE.emerald : TOY_PALETTE.coral
  const accentColor = TOY_PALETTE.goldBright
  const hornMat = createVinylMaterial(mainColor, { roughness: 0.22, clearcoat: 0.85 })
  const creamMat = createVinylMaterial(TOY_PALETTE.cream, { roughness: 0.26, clearcoat: 0.7 })
  const darkMat = createClayMaterial(TOY_PALETTE.ink, { roughness: 0.45 })
  const goldMat = createToyMetalMaterial(accentColor)

  // Lathed flared cartoon megaphone cone bell
  const hornPts = [
    new THREE.Vector2(0.01, -0.36),
    new THREE.Vector2(0.14, -0.34),
    new THREE.Vector2(0.16, -0.14),
    new THREE.Vector2(0.24, 0.08),
    new THREE.Vector2(0.38, 0.34),
    new THREE.Vector2(0.42, 0.40),
    new THREE.Vector2(0.35, 0.42),
    new THREE.Vector2(0.28, 0.28),
    new THREE.Vector2(0.12, -0.10),
  ]
  const hornGeo = new THREE.LatheGeometry(hornPts, 24)
  hornGeo.rotateX(Math.PI / 2) // flare points toward +Z

  const mascots: MegaphoneSquadHandle['mascots'] = []
  const offsets: Array<[number, number, number]> = [
    [0, 0, -0.82],
    [isBull ? 0.72 : -0.72, 0, 0.78],
  ]

  offsets.forEach(([ox, oy, oz], idx) => {
    const root = new THREE.Group()
    root.position.set(ox, oy, oz)
    // Face slightly toward center & camera so the megaphone silhouette pops!
    root.rotation.y = isBull ? -Math.PI / 2 + 0.32 : Math.PI / 2 - 0.32

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 1.1),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.72,
      }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = 0.012
    root.add(shadow)

    // Bouncy stubby cartoon legs + shoes under megaphone body
    for (const s of [-1, 1] as const) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.18, 4, 8), darkMat)
      leg.position.set(s * 0.16, 0.22, -0.06)
      leg.castShadow = true
      root.add(leg)
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), creamMat)
      foot.scale.set(0.95, 0.62, 1.35)
      foot.position.set(s * 0.16, 0.06, 0.02)
      foot.castShadow = true
      root.add(foot)
    }

    const hornPivot = new THREE.Group()
    hornPivot.position.set(0, 0.68, 0)
    root.add(hornPivot)

    // Main flared megaphone cone
    const cone = new THREE.Mesh(hornGeo, hornMat)
    cone.castShadow = true
    cone.receiveShadow = true
    hornPivot.add(cone)

    // Thick glossy cream front lip ring around speaker bell
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.048, 12, 26), creamMat)
    lip.position.z = 0.40
    lip.castShadow = true
    hornPivot.add(lip)

    // Golden inner speaker dome inside megaphone bell
    const innerDome = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 12), goldMat)
    innerDome.position.z = 0.16
    hornPivot.add(innerDome)

    // Rear grip handle & battery cap
    const handle = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.055, 0.26, 4, 10),
      darkMat,
    )
    handle.position.set(0, -0.25, -0.20)
    handle.rotation.x = 0.35
    hornPivot.add(handle)

    const backCap = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.14, 0.09, 16), goldMat)
    backCap.rotation.x = Math.PI / 2
    backCap.position.z = -0.37
    hornPivot.add(backCap)

    // Adorable cartoon eyes on the camera-facing cheek of the megaphone!
    const eyeSide = isBull ? -1 : 1
    const eyeMat = createVinylMaterial(TOY_PALETTE.ink, { roughness: 0.08, clearcoat: 1 })
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
    for (const ex of [-0.07, 0.09]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), whiteMat)
      eye.scale.set(0.45, 1.1, 0.95)
      eye.position.set(eyeSide * 0.22, 0.12, ex)
      hornPivot.add(eye)
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 10), eyeMat)
      pupil.scale.set(0.5, 1.0, 0.9)
      pupil.position.set(eyeSide * 0.245, 0.12, ex + 0.015)
      hornPivot.add(pupil)
    }

    // 3 pulsing expanding 3D Sound Wave Torus Rings shooting out the bell!
    const rings: THREE.Mesh[] = []
    for (let r = 0; r < 3; r++) {
      const ringMat = new THREE.MeshStandardMaterial({
        color: r % 2 === 0 ? TOY_PALETTE.goldBright : mainColor,
        emissive: r % 2 === 0 ? 0xf59e0b : mainColor,
        emissiveIntensity: 0.45,
        roughness: 0.2,
        transparent: true,
        opacity: 0.85,
      })
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.032, 10, 26), ringMat)
      ring.position.z = 0.55 + r * 0.28
      hornPivot.add(ring)
      rings.push(ring)
    }

    group.add(root)
    mascots.push({ root, hornPivot, rings, phase: idx * 1.4 })
  })

  return { group, mascots }
}

export interface OwlScholarSquadHandle {
  group: THREE.Group
  owls: Array<{
    root: THREE.Group
    bodyPivot: THREE.Group
    leftWing: THREE.Group
    rightWing: THREE.Group
    crown: THREE.Group
    phase: number
  }>
}

/**
 * Cute 3D Cartoon Owl Scholar Squad wearing round scholarly glasses + tiny gleaming golden crowns!
 * Leaps onto the winning skill side during `Proven Track Records (Smartest)` mode.
 */
export function createOwlScholarSquad(
  side: 'bear' | 'bull',
  shadowTex: THREE.Texture,
): OwlScholarSquadHandle {
  const isBull = side === 'bull'
  const group = new THREE.Group()
  group.name = `owl-scholar-squad-${side}`

  const featherColor = isBull ? 0x059669 : 0xe11d48
  const featherLight = isBull ? 0x34d399 : 0xfb7185
  const featherMat = createVinylMaterial(featherColor, { roughness: 0.34, clearcoat: 0.62 })
  const wingMat = createVinylMaterial(featherLight, { roughness: 0.36, clearcoat: 0.55 })
  const bellyMat = createClayMaterial(TOY_PALETTE.cream, { roughness: 0.55 })
  const beakMat = createVinylMaterial(TOY_PALETTE.gold, { roughness: 0.22, clearcoat: 0.8 })
  const goldMat = createToyMetalMaterial(TOY_PALETTE.goldBright, {
    emissive: 0xf59e0b,
    emissiveIntensity: 0.22,
  })
  const frameMat = createVinylMaterial(TOY_PALETTE.ink, { roughness: 0.18, clearcoat: 0.9 })
  const lensMat = createVinylMaterial(0xe0f2fe, {
    transparent: true,
    opacity: 0.35,
    roughness: 0.08,
    clearcoat: 1.0,
  })
  const eyeMat = createVinylMaterial(TOY_PALETTE.ink, { roughness: 0.08, clearcoat: 1.0 })
  const whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff })

  const owls: OwlScholarSquadHandle['owls'] = []
  const offsets: Array<[number, number, number]> = [
    [0, 0, -0.78],
    [isBull ? 0.68 : -0.68, 0, 0.78],
    [isBull ? 1.05 : -1.05, 0, -0.35],
  ]

  offsets.forEach(([ox, oy, oz], idx) => {
    const root = new THREE.Group()
    root.position.set(ox, oy, oz)
    // Angle owls proudly 3/4 toward camera & center!
    root.rotation.y = isBull ? -Math.PI * 0.28 : Math.PI * 0.28

    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.75,
      }),
    )
    shadow.rotation.x = -Math.PI / 2
    shadow.position.y = 0.012
    root.add(shadow)

    const bodyPivot = new THREE.Group()
    root.add(bodyPivot)

    // Tiny golden owl feet
    for (const s of [-1, 1] as const) {
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), beakMat)
      foot.scale.set(1.2, 0.55, 1.35)
      foot.position.set(s * 0.14, 0.045, 0.05)
      bodyPivot.add(foot)
    }

    // Plump adorable vinyl owl body (pear-oval sphere)
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.39, 24, 20), featherMat)
    body.scale.set(1.02, 1.18, 0.94)
    body.position.set(0, 0.48, 0)
    body.castShadow = true
    body.receiveShadow = true
    bodyPivot.add(body)

    // Cozy cream heart-shaped belly & facial disc
    const belly = new THREE.Mesh(new THREE.SphereGeometry(0.28, 18, 16), bellyMat)
    belly.scale.set(1.0, 1.08, 0.45)
    belly.position.set(0, 0.38, 0.27)
    bodyPivot.add(belly)

    // Feathered owl ear tufts
    for (const s of [-1, 1] as const) {
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 10), featherMat)
      tuft.position.set(s * 0.25, 0.87, 0.02)
      tuft.rotation.z = -s * 0.42
      tuft.castShadow = true
      bodyPivot.add(tuft)
    }

    // Flapping sculpted wings (pivot at shoulders)
    const makeWing = (s: -1 | 1): THREE.Group => {
      const wPivot = new THREE.Group()
      wPivot.position.set(s * 0.36, 0.54, 0)
      const wMesh = new THREE.Mesh(new THREE.SphereGeometry(0.20, 14, 12), wingMat)
      wMesh.scale.set(0.48, 1.25, 0.85)
      wMesh.position.set(s * 0.06, -0.10, 0)
      wMesh.rotation.z = s * 0.25
      wMesh.castShadow = true
      wPivot.add(wMesh)
      return wPivot
    }
    const leftWing = makeWing(-1)
    const rightWing = makeWing(1)
    bodyPivot.add(leftWing, rightWing)

    // Big adorable owl eyes + glossy catchlights + Scholar Round Glasses!
    for (const s of [-1, 1] as const) {
      const socket = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 14), bellyMat)
      socket.scale.set(1, 1, 0.38)
      socket.position.set(s * 0.14, 0.61, 0.33)
      bodyPivot.add(socket)

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), eyeMat)
      eye.scale.set(1, 1, 0.55)
      eye.position.set(s * 0.14, 0.61, 0.37)
      bodyPivot.add(eye)

      const c1 = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), whiteMat)
      c1.position.set(s * 0.14 - 0.022, 0.635, 0.408)
      bodyPivot.add(c1)

      // Scholarly round glasses rim + translucent glossy lens
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.022, 10, 22), frameMat)
      rim.position.set(s * 0.14, 0.61, 0.415)
      bodyPivot.add(rim)

      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.125, 18), lensMat)
      lens.position.set(s * 0.14, 0.61, 0.415)
      bodyPivot.add(lens)
    }

    // Glasses bridge bar
    const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.08, 8), frameMat)
    bridge.rotation.z = Math.PI / 2
    bridge.position.set(0, 0.62, 0.418)
    bodyPivot.add(bridge)

    // Cute diamond golden beak
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.15, 4), beakMat)
    beak.rotation.x = Math.PI / 2 + 0.35
    beak.position.set(0, 0.51, 0.39)
    bodyPivot.add(beak)

    // Gleaming Tiny Golden 3D Crown perched jauntily on head!
    const crown = new THREE.Group()
    crown.position.set(0, 0.95, 0.02)
    crown.rotation.z = idx % 2 === 0 ? -0.10 : 0.10

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.135, 0.10, 16), goldMat)
    band.castShadow = true
    crown.add(band)

    const jewelMat = createVinylMaterial(isBull ? TOY_PALETTE.emerald : TOY_PALETTE.coral, {
      emissive: isBull ? TOY_PALETTE.emerald : TOY_PALETTE.coral,
      emissiveIntensity: 0.35,
    })
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.13, 6), goldMat)
      spike.position.set(Math.cos(a) * 0.125, 0.095, Math.sin(a) * 0.125)
      crown.add(spike)

      const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), p === 0 ? jewelMat : goldMat)
      pearl.position.set(Math.cos(a) * 0.125, 0.165, Math.sin(a) * 0.125)
      crown.add(pearl)
    }
    bodyPivot.add(crown)

    group.add(root)
    owls.push({ root, bodyPivot, leftWing, rightWing, crown, phase: idx * 0.95 })
  })

  return { group, owls }
}

/** Build the braided 3D hemp Tug-of-War Rope + glowing golden Center Flag marker! */
export function createBraidedTugRope(ropeLen = 5.9): {
  ropeAssembly: THREE.Group
  flagBanner: THREE.Group
  haloMat: THREE.MeshBasicMaterial
} {
  const ropeAssembly = new THREE.Group()
  ropeAssembly.name = 'tug-rope-assembly'

  const ropeMatA = createClayMaterial(TOY_PALETTE.ropeGold, { roughness: 0.72 })
  const ropeMatB = createClayMaterial(TOY_PALETTE.ropeShadow, { roughness: 0.78 })
  const goldMat = createToyMetalMaterial(TOY_PALETTE.goldBright)
  const flagMat = createVinylMaterial(TOY_PALETTE.gold, {
    roughness: 0.22,
    clearcoat: 0.8,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.35,
  })
  const creamMat = createClayMaterial(TOY_PALETTE.cream)

  // Two intertwined helical strands forming a chunky tactile braided rope!
  for (let strand = 0; strand < 2; strand++) {
    const pts: THREE.Vector3[] = []
    const steps = 44
    const phase = strand * Math.PI
    for (let i = 0; i <= steps; i++) {
      const u = i / steps
      const x = -ropeLen / 2 + u * ropeLen
      const theta = u * Math.PI * 14 + phase
      pts.push(new THREE.Vector3(x, 0.48 + Math.sin(theta) * 0.032, Math.cos(theta) * 0.032))
    }
    const curve = new THREE.CatmullRomCurve3(pts)
    const mesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 56, 0.052, 8, false),
      strand === 0 ? ropeMatA : ropeMatB,
    )
    mesh.castShadow = true
    ropeAssembly.add(mesh)
  }

  // Decorative rope end knots
  for (const endX of [-ropeLen / 2, ropeLen / 2]) {
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), ropeMatB)
    knot.scale.set(1.3, 0.9, 0.9)
    knot.position.set(endX, 0.48, 0)
    knot.castShadow = true
    ropeAssembly.add(knot)
  }

  // Center knotted collar + glowing center flag hanging & waving above the rope!
  const knotCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.20, 14), goldMat)
  knotCuff.rotation.z = Math.PI / 2
  knotCuff.position.set(0, 0.48, 0)
  knotCuff.castShadow = true
  ropeAssembly.add(knotCuff)

  const flagBanner = new THREE.Group()
  flagBanner.position.set(0, 0.50, 0)
  ropeAssembly.add(flagBanner)

  // Tall marker staff rising cleanly above the center knot
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 1.35, 12), creamMat)
  pole.position.y = 0.66
  pole.castShadow = true
  flagBanner.add(pole)

  const orbTop = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 12), goldMat)
  orbTop.position.y = 1.36
  flagBanner.add(orbTop)

  // Chunky beveled pennant flag attached to top of staff
  const pShape = new THREE.Shape()
  pShape.moveTo(0, 0)
  pShape.lineTo(0.66, 0.14)
  pShape.lineTo(0.52, 0.26)
  pShape.lineTo(0.66, 0.38)
  pShape.lineTo(0, 0.48)
  pShape.closePath()
  const pGeo = new THREE.ExtrudeGeometry(pShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.012,
    bevelSegments: 2,
  })
  const flagMesh = new THREE.Mesh(pGeo, flagMat)
  flagMesh.position.set(0.02, 0.78, -0.02)
  flagMesh.castShadow = true
  flagBanner.add(flagMesh)

  // Star pip on the flag
  const starPip = new THREE.Mesh(new THREE.OctahedronGeometry(0.09, 0), creamMat)
  starPip.scale.set(1, 1, 0.35)
  starPip.position.set(0.24, 1.02, 0.035)
  flagBanner.add(starPip)

  // Ground glowing spotlight ring directly beneath the center flag
  const haloMat = new THREE.MeshBasicMaterial({
    color: TOY_PALETTE.goldBright,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
  })
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.42, 28), haloMat)
  halo.rotation.x = -Math.PI / 2
  halo.position.y = 0.025
  ropeAssembly.add(halo)

  return { ropeAssembly, flagBanner, haloMat }
}

/** Build miniature stadium corner pennant flags for rich Nintendo Sports arena framing. */
export function createStadiumCornerFlag(color: number): THREE.Group {
  const g = new THREE.Group()
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.03, 0.92, 10),
    createClayMaterial(TOY_PALETTE.cream),
  )
  pole.position.y = 0.46
  pole.castShadow = true
  g.add(pole)

  const base = new THREE.Mesh(
    createRoundedPlinthGeometry(0.24, 0.24, 0.08, 0.06, 0.02),
    createClayMaterial(TOY_PALETTE.ink),
  )
  g.add(base)

  const fShape = new THREE.Shape()
  fShape.moveTo(0, 0)
  fShape.lineTo(0.34, 0.11)
  fShape.lineTo(0, 0.24)
  fShape.closePath()
  const flag = new THREE.Mesh(
    new THREE.ExtrudeGeometry(fShape, {
      depth: 0.02,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 2,
    }),
    createVinylMaterial(color, { roughness: 0.25 }),
  )
  flag.position.set(0.015, 0.65, -0.01)
  g.add(flag)
  return g
}
