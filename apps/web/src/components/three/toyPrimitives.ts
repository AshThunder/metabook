import * as THREE from 'three'
import {
  HOODIE_COLORS,
  SKIN_TONES,
  TOY_PALETTE,
  createClayMaterial,
  createHoodieMaterial,
  createTickerPlateTexture,
  createToyMetalMaterial,
  createVinylMaterial,
} from './toyMaterials'

export type MarketRegimeKind =
  | 'trending_bull'
  | 'trending_bear'
  | 'high_vol_chop'
  | 'low_vol_range'

/** Build a centered 2D rounded-rectangle Shape of given width, height, corner radius. */
export function createRoundedRectShape(
  width: number,
  height: number,
  radius: number,
): THREE.Shape {
  const hw = width / 2
  const hh = height / 2
  const r = Math.min(radius, hw * 0.95, hh * 0.95)
  const s = new THREE.Shape()
  s.moveTo(-hw + r, -hh)
  s.lineTo(hw - r, -hh)
  s.quadraticCurveTo(hw, -hh, hw, -hh + r)
  s.lineTo(hw, hh - r)
  s.quadraticCurveTo(hw, hh, hw - r, hh)
  s.lineTo(-hw + r, hh)
  s.quadraticCurveTo(-hw, hh, -hw, hh - r)
  s.lineTo(-hw, -hh + r)
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh)
  return s
}

/** Build a beveled rounded tabletop/plinth resting cleanly with its top at y = thickness + bevel. */
export function createRoundedPlinthGeometry(
  width: number,
  depth: number,
  thickness: number,
  radius: number,
  bevel = 0.08,
): THREE.ExtrudeGeometry {
  const shape = createRoundedRectShape(width, depth, radius)
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 4,
    curveSegments: 16,
  })
  // Orient extrusion upward (+Y) and shift bottom to y = 0
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, bevel, 0)
  geo.computeVertexNormals()
  return geo
}

/** Add a joyful Nintendo/Animal Crossing vinyl-toy face on the +Z front of a sphere head. */
export function attachCuteToyFace(
  parent: THREE.Group,
  opts?: {
    headRadius?: number
    mood?: 'happy' | 'determined' | 'calm'
    blushColor?: number
    eyeScale?: number
  },
): void {
  const r = opts?.headRadius ?? 0.36
  const scale = r / 0.36
  const mood = opts?.mood ?? 'happy'
  const eyeScale = opts?.eyeScale ?? 1.0

  const eyeMat = createVinylMaterial(TOY_PALETTE.ink, {
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  })
  const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const blushMat = createClayMaterial(opts?.blushColor ?? TOY_PALETTE.blush, {
    roughness: 0.65,
  })
  const mouthMat = createClayMaterial(0x7c2d12, { roughness: 0.5 })

  const eyeGeo = new THREE.SphereGeometry(0.062 * scale * eyeScale, 16, 14)
  const bigCatchGeo = new THREE.SphereGeometry(0.017 * scale * eyeScale, 10, 10)
  const smallCatchGeo = new THREE.SphereGeometry(0.0085 * scale * eyeScale, 8, 8)
  const cheekGeo = new THREE.SphereGeometry(0.055 * scale, 12, 10)

  for (const side of [-1, 1] as const) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat)
    eye.scale.set(0.86, 1.15, 0.48)
    eye.position.set(side * 0.125 * scale, 0.025 * scale, 0.332 * scale)
    parent.add(eye)

    // Large upper-left specular catchlight pearl
    const c1 = new THREE.Mesh(bigCatchGeo, catchlightMat)
    c1.position.set(
      side * 0.125 * scale - 0.017 * scale,
      0.048 * scale,
      0.358 * scale,
    )
    parent.add(c1)

    // Tiny lower-right secondary catchlight
    const c2 = new THREE.Mesh(smallCatchGeo, catchlightMat)
    c2.position.set(
      side * 0.125 * scale + 0.017 * scale,
      0.002 * scale,
      0.356 * scale,
    )
    parent.add(c2)

    // Soft rosy vinyl cheek blush
    const cheek = new THREE.Mesh(cheekGeo, blushMat)
    cheek.scale.set(1.15, 0.68, 0.38)
    cheek.position.set(side * 0.215 * scale, -0.052 * scale, 0.282 * scale)
    cheek.rotation.y = side * 0.45
    parent.add(cheek)

    // Expressive eyebrows
    if (mood === 'determined') {
      const brow = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.014 * scale, 0.065 * scale, 4, 8),
        eyeMat,
      )
      brow.position.set(side * 0.125 * scale, 0.125 * scale, 0.328 * scale)
      brow.rotation.z = Math.PI / 2 - side * 0.28
      parent.add(brow)
    }
  }

  // Tiny cute nose bump
  const nose = new THREE.Mesh(
    new THREE.SphereGeometry(0.022 * scale, 10, 10),
    createClayMaterial(0xf2a982, { roughness: 0.55 }),
  )
  nose.scale.set(1.15, 0.85, 0.7)
  nose.position.set(0, -0.02 * scale, 0.358 * scale)
  parent.add(nose)

  // Smile or determined mouth arc
  const mouthGeo = new THREE.TorusGeometry(
    (mood === 'calm' ? 0.042 : 0.05) * scale,
    0.011 * scale,
    8,
    18,
    Math.PI,
  )
  const mouth = new THREE.Mesh(mouthGeo, mouthMat)
  if (mood === 'determined') {
    mouth.position.set(0, -0.095 * scale, 0.342 * scale)
    mouth.scale.set(0.9, 0.65, 1)
  } else {
    mouth.rotation.z = Math.PI
    mouth.position.set(0, -0.055 * scale, 0.345 * scale)
  }
  parent.add(mouth)
}

export interface TraderFigurineInput {
  traderId: number
  name: string
  netDirection: 'long' | 'short' | 'neutral'
  winRatePct: number | null
  archetype: string
  openCount: number
}

export interface TraderFigurineHandle {
  trader: TraderFigurineInput
  group: THREE.Group
  bodyPivot: THREE.Group
  headGroup: THREE.Group
  leftArm: THREE.Group
  rightArm: THREE.Group
  propGroup: THREE.Group
  ringMat: THREE.MeshBasicMaterial
  hitbox: THREE.Mesh
  basePos: THREE.Vector3
  phase: number
  hoverAmount: number
}

/** Build a handcrafted Nintendo/Pixar clay Dream-Team trader figurine. */
export function createTraderFigurine(
  trader: TraderFigurineInput,
  index: number,
  shadowTex: THREE.Texture,
): TraderFigurineHandle {
  const root = new THREE.Group()
  root.name = `trader-${trader.traderId}`

  const hoodieHex = HOODIE_COLORS[index % HOODIE_COLORS.length]
  const skinHex = SKIN_TONES[index % SKIN_TONES.length]
  const isLong = trader.netDirection === 'long'
  const isShort = trader.netDirection === 'short'

  const hoodieMat = createHoodieMaterial(hoodieHex)
  const skinMat = createVinylMaterial(skinHex, { roughness: 0.36, clearcoat: 0.45 })
  const creamMat = createClayMaterial(TOY_PALETTE.cream, { roughness: 0.45 })
  const darkMat = createClayMaterial(TOY_PALETTE.ink, { roughness: 0.5 })
  const goldMat = createToyMetalMaterial(TOY_PALETTE.goldBright)
  const accentMat = createVinylMaterial(
    isLong ? TOY_PALETTE.emerald : isShort ? TOY_PALETTE.coral : TOY_PALETTE.gold,
    { roughness: 0.25, clearcoat: 0.78 },
  )

  // Soft radial AO contact shadow disc on tabletop
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.95),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    }),
  )
  shadowMesh.rotation.x = -Math.PI / 2
  shadowMesh.position.y = 0.008
  root.add(shadowMesh)

  // Interactive hover/selection ring halo
  const ringMat = new THREE.MeshBasicMaterial({
    color: isLong ? TOY_PALETTE.emerald : isShort ? TOY_PALETTE.coral : TOY_PALETTE.gold,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
  })
  const ringMesh = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.47, 32), ringMat)
  ringMesh.rotation.x = -Math.PI / 2
  ringMesh.position.y = 0.012
  root.add(ringMesh)

  const bodyPivot = new THREE.Group()
  root.add(bodyPivot)

  // --- Cute chunky sneakers & stubby legs ---
  const shoeMat = createVinylMaterial(TOY_PALETTE.ink, { roughness: 0.3, clearcoat: 0.6 })
  const legGeo = new THREE.CapsuleGeometry(0.085, 0.1, 6, 12)
  const shoeGeo = new THREE.SphereGeometry(0.115, 14, 12)
  const soleGeo = new THREE.CylinderGeometry(0.105, 0.112, 0.036, 14)

  for (const side of [-1, 1] as const) {
    const leg = new THREE.Mesh(legGeo, darkMat)
    leg.position.set(side * 0.13, 0.16, 0)
    leg.castShadow = true
    bodyPivot.add(leg)

    const shoe = new THREE.Mesh(shoeGeo, shoeMat)
    shoe.scale.set(0.92, 0.65, 1.32)
    shoe.position.set(side * 0.135, 0.078, 0.04)
    shoe.castShadow = true
    bodyPivot.add(shoe)

    const sole = new THREE.Mesh(soleGeo, creamMat)
    sole.scale.set(0.95, 1, 1.28)
    sole.position.set(side * 0.135, 0.025, 0.04)
    bodyPivot.add(sole)
  }

  // --- Sculpted Pear-Bell Hoodie Torso (LatheGeometry) ---
  const torsoPts = [
    new THREE.Vector2(0.01, 0.18),
    new THREE.Vector2(0.26, 0.19),
    new THREE.Vector2(0.32, 0.27),
    new THREE.Vector2(0.30, 0.44),
    new THREE.Vector2(0.24, 0.62),
    new THREE.Vector2(0.18, 0.72),
    new THREE.Vector2(0.01, 0.74),
  ]
  const torsoGeo = new THREE.LatheGeometry(torsoPts, 24)
  const torso = new THREE.Mesh(torsoGeo, hoodieMat)
  torso.castShadow = true
  torso.receiveShadow = true
  bodyPivot.add(torso)

  // Ribbed hem band at bottom of hoodie
  const hemBand = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.042, 10, 24), creamMat)
  hemBand.rotation.x = Math.PI / 2
  hemBand.position.y = 0.22
  bodyPivot.add(hemBand)

  // Cozy bunched hood collar around neck
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.068, 12, 24), hoodieMat)
  collar.rotation.x = Math.PI / 2
  collar.position.set(0, 0.72, -0.02)
  collar.castShadow = true
  bodyPivot.add(collar)

  // Front kangaroo hoodie pocket (beveled rounded slab)
  const pocketShape = createRoundedRectShape(0.26, 0.13, 0.04)
  const pocketGeo = new THREE.ExtrudeGeometry(pocketShape, {
    depth: 0.035,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 3,
  })
  const pocket = new THREE.Mesh(pocketGeo, hoodieMat)
  pocket.position.set(0, 0.34, 0.275)
  bodyPivot.add(pocket)

  // Twin cream hoodie drawstrings with tiny bead aglets
  for (const side of [-1, 1] as const) {
    const cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.06, 0.69, 0.21),
      new THREE.Vector3(side * 0.075, 0.58, 0.275),
      new THREE.Vector3(side * 0.065, 0.49, 0.295),
    ])
    const cord = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 8, 0.012, 6, false), creamMat)
    bodyPivot.add(cord)
    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 8), creamMat)
    bead.position.set(side * 0.065, 0.485, 0.295)
    bodyPivot.add(bead)
  }

  // Golden star pin on chest if high win rate (>= 55%)
  if ((trader.winRatePct ?? 0) >= 55) {
    const starBadge = new THREE.Mesh(new THREE.OctahedronGeometry(0.042, 0), goldMat)
    starBadge.scale.set(1, 1, 0.45)
    starBadge.position.set(-0.14, 0.55, 0.255)
    bodyPivot.add(starBadge)
  }

  // --- Jointed Left & Right Arms ---
  const leftArm = new THREE.Group()
  leftArm.position.set(-0.30, 0.60, 0.02)
  const armSleeveGeo = new THREE.CapsuleGeometry(0.075, 0.16, 6, 12)
  const leftSleeve = new THREE.Mesh(armSleeveGeo, hoodieMat)
  leftSleeve.position.set(-0.04, -0.09, 0.02)
  leftSleeve.rotation.z = 0.42
  leftSleeve.castShadow = true
  leftArm.add(leftSleeve)
  const leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), skinMat)
  leftHand.position.set(-0.10, -0.20, 0.06)
  leftArm.add(leftHand)
  bodyPivot.add(leftArm)

  const rightArm = new THREE.Group()
  rightArm.position.set(0.30, 0.60, 0.02)
  const rightSleeve = new THREE.Mesh(armSleeveGeo, hoodieMat)
  rightSleeve.position.set(0.05, -0.06, 0.05)
  rightSleeve.rotation.z = -0.58
  rightSleeve.rotation.x = -0.35
  rightSleeve.castShadow = true
  rightArm.add(rightSleeve)
  const rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.072, 12, 10), skinMat)
  rightHand.position.set(0.13, -0.11, 0.14)
  rightArm.add(rightHand)
  bodyPivot.add(rightArm)

  // --- Held Directional Prop (Emerald Pennant Flag / Coral Shield / Compass) ---
  const propGroup = new THREE.Group()
  propGroup.position.set(0.14, -0.10, 0.16)
  rightArm.add(propGroup)

  if (isLong) {
    // Mini wooden flagstaff + beveled swallowtail emerald pennant
    const poleMat = createClayMaterial(0x92400e, { roughness: 0.6 })
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.85, 10), poleMat)
    pole.position.set(0, 0.34, 0)
    pole.castShadow = true
    propGroup.add(pole)

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), goldMat)
    finial.position.set(0, 0.78, 0)
    propGroup.add(finial)

    const flagShape = new THREE.Shape()
    flagShape.moveTo(0, 0)
    flagShape.lineTo(0.46, 0.10)
    flagShape.lineTo(0.36, 0.19)
    flagShape.lineTo(0.46, 0.28)
    flagShape.lineTo(0, 0.34)
    flagShape.closePath()
    const flagGeo = new THREE.ExtrudeGeometry(flagShape, {
      depth: 0.025,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    })
    const flagMesh = new THREE.Mesh(flagGeo, accentMat)
    flagMesh.position.set(0.01, 0.42, -0.012)
    flagMesh.castShadow = true
    propGroup.add(flagMesh)

    // Tiny white upward chevron on flag
    const chev = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.10, 3), creamMat)
    chev.position.set(0.16, 0.59, 0.024)
    chev.scale.set(1, 1, 0.25)
    propGroup.add(chev)
  } else if (isShort) {
    // Chunky beveled Coral Heater Shield with cream rim
    const shieldShape = new THREE.Shape()
    shieldShape.moveTo(0, -0.25)
    shieldShape.quadraticCurveTo(0.22, -0.12, 0.22, 0.15)
    shieldShape.lineTo(0.18, 0.23)
    shieldShape.lineTo(-0.18, 0.23)
    shieldShape.lineTo(-0.22, 0.15)
    shieldShape.quadraticCurveTo(-0.22, -0.12, 0, -0.25)

    const shieldRimGeo = new THREE.ExtrudeGeometry(shieldShape, {
      depth: 0.045,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.016,
      bevelSegments: 3,
    })
    const shieldRim = new THREE.Mesh(shieldRimGeo, creamMat)
    shieldRim.position.set(0.04, 0.08, 0.04)
    shieldRim.rotation.y = -0.25
    shieldRim.castShadow = true
    propGroup.add(shieldRim)

    const shieldCore = new THREE.Mesh(shieldRimGeo, accentMat)
    shieldCore.scale.set(0.82, 0.82, 1.15)
    shieldCore.position.set(0.04, 0.08, 0.05)
    shieldCore.rotation.y = -0.25
    propGroup.add(shieldCore)

    // Tiny downward chevron emblem on shield
    const downChev = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.11, 3), creamMat)
    downChev.rotation.z = Math.PI
    downChev.scale.set(1, 1, 0.28)
    downChev.position.set(0.05, 0.09, 0.125)
    downChev.rotation.y = -0.25
    propGroup.add(downChev)
  } else {
    // Neutral golden compass orb on a wand
    const wand = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.34, 8), darkMat)
    wand.position.set(0, 0.14, 0)
    propGroup.add(wand)
    const compassRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 10, 20), goldMat)
    compassRing.position.set(0, 0.38, 0)
    propGroup.add(compassRing)
    const compassCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), accentMat)
    compassCore.position.set(0, 0.38, 0)
    propGroup.add(compassCore)
  }

  // --- Big Expressive Glossy Vinyl Chibi Head ---
  const headGroup = new THREE.Group()
  headGroup.position.set(0, 1.07, 0.01)
  bodyPivot.add(headGroup)

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.36, 28, 22), skinMat)
  headMesh.scale.set(1.06, 0.96, 1.0)
  headMesh.castShadow = true
  headMesh.receiveShadow = true
  headGroup.add(headMesh)

  // Cute round chibi side ears
  const earGeo = new THREE.SphereGeometry(0.072, 12, 10)
  for (const side of [-1, 1] as const) {
    const ear = new THREE.Mesh(earGeo, skinMat)
    ear.scale.set(0.65, 1.0, 0.75)
    ear.position.set(side * 0.37, -0.01, -0.01)
    headGroup.add(ear)
  }

  attachCuteToyFace(headGroup, {
    headRadius: 0.36,
    mood: isShort ? 'determined' : 'happy',
  })

  // --- Directional Signature Headgear (Bull-Horn Cap vs Bear-Ear Helmet vs Visor) ---
  if (isLong) {
    // Cozy emerald cap dome + front curved brim + twin sculpted golden Bull Horns!
    const capDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.375, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
      accentMat,
    )
    capDome.scale.set(1.06, 0.98, 1.02)
    capDome.position.set(0, 0.045, -0.01)
    capDome.castShadow = true
    headGroup.add(capDome)

    const brimShape = createRoundedRectShape(0.46, 0.24, 0.11)
    const brimGeo = new THREE.ExtrudeGeometry(brimShape, {
      depth: 0.025,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    })
    brimGeo.rotateX(-Math.PI / 2)
    const brim = new THREE.Mesh(brimGeo, accentMat)
    brim.position.set(0, 0.145, 0.27)
    brim.rotation.x = 0.14
    headGroup.add(brim)

    // Twin curved golden bull horns via TubeGeometry!
    for (const side of [-1, 1] as const) {
      const hornCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.22, 0.26, 0.06),
        new THREE.Vector3(side * 0.36, 0.34, 0.12),
        new THREE.Vector3(side * 0.41, 0.49, 0.16),
      ])
      const horn = new THREE.Mesh(
        new THREE.TubeGeometry(hornCurve, 14, 0.044, 10, false),
        goldMat,
      )
      horn.castShadow = true
      headGroup.add(horn)

      // Rounded horn tip cap
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 10), goldMat)
      tip.position.set(side * 0.41, 0.49, 0.16)
      headGroup.add(tip)
    }
  } else if (isShort) {
    // Plush Coral Bear-Ear Helmet + glossy dark pilot brow visor!
    const helmetDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.382, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.6),
      accentMat,
    )
    helmetDome.scale.set(1.06, 0.99, 1.02)
    helmetDome.position.set(0, 0.035, -0.015)
    helmetDome.castShadow = true
    headGroup.add(helmetDome)

    // Glossy visor band across forehead
    const visorBand = new THREE.Mesh(
      new THREE.TorusGeometry(0.355, 0.035, 10, 24, Math.PI * 0.85),
      createVinylMaterial(TOY_PALETTE.ink, { roughness: 0.12, clearcoat: 1.0 }),
    )
    visorBand.rotation.x = Math.PI / 2 - 0.18
    visorBand.rotation.z = Math.PI * 0.075
    visorBand.position.set(0, 0.15, 0.04)
    headGroup.add(visorBand)

    // Cute twin plush Bear Ears with cream inner discs
    for (const side of [-1, 1] as const) {
      const bearEar = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 14), accentMat)
      bearEar.scale.set(1.0, 1.0, 0.68)
      bearEar.position.set(side * 0.27, 0.34, 0.01)
      bearEar.castShadow = true
      headGroup.add(bearEar)

      const innerEar = new THREE.Mesh(new THREE.SphereGeometry(0.078, 12, 10), creamMat)
      innerEar.scale.set(1.0, 1.0, 0.45)
      innerEar.position.set(side * 0.27, 0.34, 0.072)
      headGroup.add(innerEar)
    }
  } else {
    // Cozy beret + tiny golden crown finial for neutral strategist
    const beret = new THREE.Mesh(new THREE.SphereGeometry(0.36, 22, 14), accentMat)
    beret.scale.set(1.12, 0.44, 1.08)
    beret.position.set(0, 0.31, -0.02)
    beret.rotation.z = -0.14
    beret.castShadow = true
    headGroup.add(beret)

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.09, 8), goldMat)
    stem.position.set(0.03, 0.47, -0.02)
    headGroup.add(stem)
  }

  // Invisible generous raycaster hitbox capsule for buttery hover & click
  const hitbox = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.46, 0.95, 4, 8),
    new THREE.MeshBasicMaterial({ visible: false }),
  )
  hitbox.position.set(0, 0.82, 0)
  hitbox.userData = {
    kind: 'trader',
    traderId: trader.traderId,
    index,
  }
  root.add(hitbox)

  return {
    trader,
    group: root,
    bodyPivot,
    headGroup,
    leftArm,
    rightArm,
    propGroup,
    ringMat,
    hitbox,
    basePos: new THREE.Vector3(),
    phase: index * 1.15,
    hoverAmount: 0,
  }
}

export interface WeatherCompanionHandle {
  group: THREE.Group
  update: (t: number) => void
}

/** Build the floating 3D Cartoon Market Weather Companion for the active market regime. */
export function createMarketWeatherCompanion(
  regime: MarketRegimeKind,
): WeatherCompanionHandle {
  const group = new THREE.Group()
  group.name = `weather-${regime}`

  const goldMat = createVinylMaterial(TOY_PALETTE.goldBright, {
    roughness: 0.24,
    clearcoat: 0.78,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.16,
  })
  const warmAmberMat = createVinylMaterial(0xf59e0b, { roughness: 0.3, clearcoat: 0.7 })
  const creamMat = createClayMaterial(TOY_PALETTE.cream, { roughness: 0.5 })
  const coralMat = createVinylMaterial(TOY_PALETTE.coral, { roughness: 0.25, clearcoat: 0.75 })
  const skyMat = createVinylMaterial(TOY_PALETTE.sky, { roughness: 0.22, clearcoat: 0.8 })

  if (regime === 'trending_bull') {
    // Chubby smiling 3D Golden Sun + rotating conical sunbeams + tiny orbiting toy rocket!
    const sunCore = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 20), goldMat)
    sunCore.castShadow = true
    group.add(sunCore)

    attachCuteToyFace(group, { headRadius: 0.42, mood: 'happy', eyeScale: 0.95 })

    const raysGroup = new THREE.Group()
    const rayGeo = new THREE.ConeGeometry(0.105, 0.26, 12)
    const rayCount = 10
    for (let i = 0; i < rayCount; i++) {
      const angle = (i / rayCount) * Math.PI * 2
      const ray = new THREE.Mesh(rayGeo, warmAmberMat)
      ray.position.set(Math.cos(angle) * 0.56, Math.sin(angle) * 0.56, -0.02)
      ray.rotation.z = angle - Math.PI / 2
      raysGroup.add(ray)
    }
    group.add(raysGroup)

    // Tiny adorable orbiting toy rocket
    const rocketOrbit = new THREE.Group()
    const rocket = new THREE.Group()
    rocket.position.set(0.92, 0.08, 0.18)
    rocket.scale.setScalar(0.85)

    const hullPts = [
      new THREE.Vector2(0.01, -0.18),
      new THREE.Vector2(0.095, -0.15),
      new THREE.Vector2(0.115, 0.04),
      new THREE.Vector2(0.08, 0.19),
      new THREE.Vector2(0.01, 0.29),
    ]
    const hull = new THREE.Mesh(new THREE.LatheGeometry(hullPts, 16), creamMat)
    hull.castShadow = true
    rocket.add(hull)

    const noseCap = new THREE.Mesh(new THREE.ConeGeometry(0.082, 0.13, 14), coralMat)
    noseCap.position.y = 0.24
    rocket.add(noseCap)

    const porthole = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), skyMat)
    porthole.position.set(0, 0.05, 0.095)
    porthole.scale.set(1, 1, 0.5)
    rocket.add(porthole)

    for (let f = 0; f < 3; f++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.12, 0.11), coralMat)
      const a = (f / 3) * Math.PI * 2
      fin.position.set(Math.cos(a) * 0.105, -0.11, Math.sin(a) * 0.105)
      fin.rotation.y = -a
      rocket.add(fin)
    }

    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.06, 0.15, 10),
      createVinylMaterial(0xfcd34d, { emissive: 0xf59e0b, emissiveIntensity: 0.7 }),
    )
    flame.rotation.x = Math.PI
    flame.position.y = -0.24
    rocket.add(flame)

    rocket.rotation.z = -0.35
    rocketOrbit.add(rocket)
    group.add(rocketOrbit)

    return {
      group,
      update: (t) => {
        group.position.y = Math.sin(t * 1.8) * 0.09
        raysGroup.rotation.z = t * 0.55
        rocketOrbit.rotation.y = t * 1.35
        rocketOrbit.rotation.z = Math.sin(t * 0.9) * 0.18
        flame.scale.y = 0.85 + Math.sin(t * 18) * 0.25
      },
    }
  }

  if (regime === 'trending_bear') {
    // Cute puffy multi-sphere 3D Storm Cloud + bouncy bright-yellow zigzag lightning + blue teardrops!
    const cloudMat = createClayMaterial(0x94a3b8, { roughness: 0.72 })
    const cloudGroup = new THREE.Group()
    const puffs: Array<[number, number, number, number]> = [
      [0, 0.12, 0, 0.34],
      [-0.31, 0.03, 0.02, 0.26],
      [0.31, 0.04, 0.02, 0.27],
      [-0.18, 0.24, -0.05, 0.23],
      [0.19, 0.25, -0.04, 0.24],
      [-0.45, -0.04, -0.03, 0.19],
      [0.45, -0.03, -0.03, 0.20],
    ]
    for (const [x, y, z, r] of puffs) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), cloudMat)
      puff.position.set(x, y, z)
      puff.castShadow = true
      cloudGroup.add(puff)
    }
    const faceAnchor = new THREE.Group()
    faceAnchor.position.set(0, 0.09, 0.06)
    attachCuteToyFace(faceAnchor, { headRadius: 0.31, mood: 'determined', blushColor: 0x93c5fd })
    cloudGroup.add(faceAnchor)
    group.add(cloudGroup)

    // Chunky beveled yellow 3D Lightning Bolt
    const boltShape = new THREE.Shape()
    boltShape.moveTo(0.05, 0.26)
    boltShape.lineTo(-0.14, 0.02)
    boltShape.lineTo(0.01, 0.02)
    boltShape.lineTo(-0.11, -0.26)
    boltShape.lineTo(0.15, -0.01)
    boltShape.lineTo(0.01, -0.01)
    boltShape.closePath()
    const boltGeo = new THREE.ExtrudeGeometry(boltShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.02,
      bevelSegments: 2,
    })
    const boltMat = createVinylMaterial(0xfde047, {
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    })
    const bolt = new THREE.Mesh(boltGeo, boltMat)
    bolt.position.set(0.02, -0.36, -0.04)
    bolt.castShadow = true
    group.add(bolt)

    // 3 glossy cyan 3D Teardrops (LatheGeometry)
    const dropPts = [
      new THREE.Vector2(0.004, -0.09),
      new THREE.Vector2(0.058, -0.05),
      new THREE.Vector2(0.052, 0.01),
      new THREE.Vector2(0.022, 0.06),
      new THREE.Vector2(0.002, 0.11),
    ]
    const dropGeo = new THREE.LatheGeometry(dropPts, 14)
    const dropMat = createVinylMaterial(0x38bdf8, { roughness: 0.15, clearcoat: 0.95 })
    const drops: THREE.Mesh[] = []
    for (let i = 0; i < 3; i++) {
      const drop = new THREE.Mesh(dropGeo, dropMat)
      drop.position.set((i - 1) * 0.28 + (i === 1 ? 0.14 : 0), -0.34 - (i % 2) * 0.12, 0.12)
      group.add(drop)
      drops.push(drop)
    }

    return {
      group,
      update: (t) => {
        group.position.y = Math.sin(t * 1.5) * 0.07
        bolt.position.y = -0.36 + Math.sin(t * 5.2) * 0.06
        bolt.rotation.z = Math.sin(t * 3.4) * 0.09
        boltMat.emissiveIntensity = 0.32 + Math.abs(Math.sin(t * 4.5)) * 0.45
        drops.forEach((d, idx) => {
          const cycle = (t * 1.15 + idx * 0.37) % 1
          d.position.y = -0.22 - cycle * 0.42
          const s = Math.sin(cycle * Math.PI)
          d.scale.setScalar(0.55 + s * 0.55)
        })
      },
    }
  }

  if (regime === 'high_vol_chop') {
    // Undulating 3D teal cartoon wave crests + tiny bobbing white-and-coral paper sailboat!
    const waveTealMat = createVinylMaterial(0x14b8a6, { roughness: 0.28, clearcoat: 0.72 })
    const waveSkyMat = createVinylMaterial(0x0ea5e9, { roughness: 0.28, clearcoat: 0.75 })

    const makeWaveMesh = (mat: THREE.Material, width: number, amp: number): THREE.Mesh => {
      const s = new THREE.Shape()
      s.moveTo(-width / 2, -0.22)
      const steps = 28
      for (let i = 0; i <= steps; i++) {
        const u = i / steps
        const x = -width / 2 + u * width
        const y = Math.sin(u * Math.PI * 3.0) * amp + 0.02
        s.lineTo(x, y)
      }
      s.lineTo(width / 2, -0.22)
      s.closePath()
      const geo = new THREE.ExtrudeGeometry(s, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.03,
        bevelSize: 0.025,
        bevelSegments: 3,
      })
      const m = new THREE.Mesh(geo, mat)
      m.castShadow = true
      return m
    }

    const waveFront = makeWaveMesh(waveTealMat, 1.35, 0.11)
    waveFront.position.set(0, -0.22, 0.06)
    group.add(waveFront)

    const waveBack = makeWaveMesh(waveSkyMat, 1.45, 0.095)
    waveBack.position.set(0.05, -0.17, -0.14)
    group.add(waveBack)

    // Tiny white-and-coral paper sailboat rocking on the waves!
    const boat = new THREE.Group()
    boat.position.set(0, -0.02, 0.04)

    const hullShape = new THREE.Shape()
    hullShape.moveTo(-0.34, 0.12)
    hullShape.lineTo(0.34, 0.12)
    hullShape.lineTo(0.22, -0.07)
    hullShape.lineTo(-0.22, -0.07)
    hullShape.closePath()
    const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
    })
    hullGeo.translate(0, 0, -0.09)
    const boatHull = new THREE.Mesh(hullGeo, creamMat)
    boatHull.castShadow = true
    boat.add(boatHull)

    // Coral trim stripe along hull
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.215), coralMat)
    stripe.position.set(0, 0.04, 0)
    boat.add(stripe)

    // Mast + billowing triangular paper sail
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.018, 0.56, 8),
      createClayMaterial(0x92400e),
    )
    mast.position.set(0, 0.34, 0)
    boat.add(mast)

    const sailShape = new THREE.Shape()
    sailShape.moveTo(0.02, 0.14)
    sailShape.lineTo(0.32, 0.18)
    sailShape.quadraticCurveTo(0.18, 0.42, 0.02, 0.60)
    sailShape.closePath()
    const sailGeo = new THREE.ExtrudeGeometry(sailShape, {
      depth: 0.025,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    })
    const sail = new THREE.Mesh(sailGeo, creamMat)
    sail.position.z = -0.012
    sail.castShadow = true
    boat.add(sail)

    const jibShape = new THREE.Shape()
    jibShape.moveTo(-0.02, 0.16)
    jibShape.lineTo(-0.22, 0.18)
    jibShape.lineTo(-0.02, 0.50)
    jibShape.closePath()
    const jib = new THREE.Mesh(
      new THREE.ExtrudeGeometry(jibShape, {
        depth: 0.02,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.006,
        bevelSegments: 2,
      }),
      coralMat,
    )
    jib.position.z = -0.01
    boat.add(jib)

    group.add(boat)

    return {
      group,
      update: (t) => {
        group.position.y = Math.sin(t * 1.7) * 0.05
        waveFront.position.x = Math.sin(t * 2.4) * 0.08
        waveBack.position.x = Math.cos(t * 2.1) * 0.08
        boat.position.y = 0.01 + Math.sin(t * 3.1) * 0.08
        boat.rotation.z = Math.sin(t * 2.7) * 0.22
        boat.rotation.x = Math.cos(t * 2.1) * 0.08
      },
    }
  }

  // Default / low_vol_range: Fluffy pastel marshmallow cloud + gently spinning golden compass ring!
  const fluffMat = createClayMaterial(0xfff1f2, { roughness: 0.62 })
  const puffs: Array<[number, number, number, number]> = [
    [0, 0.06, 0, 0.34],
    [-0.31, -0.02, 0.02, 0.26],
    [0.31, -0.01, 0.02, 0.26],
    [-0.17, 0.20, -0.04, 0.22],
    [0.18, 0.20, -0.04, 0.22],
  ]
  for (const [x, y, z, r] of puffs) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), fluffMat)
    puff.position.set(x, y, z)
    puff.castShadow = true
    group.add(puff)
  }
  const calmFace = new THREE.Group()
  calmFace.position.set(0, 0.05, 0.07)
  attachCuteToyFace(calmFace, { headRadius: 0.3, mood: 'calm' })
  group.add(calmFace)

  const compassGroup = new THREE.Group()
  compassGroup.position.set(0, -0.44, 0.06)
  const brassMat = createToyMetalMaterial(TOY_PALETTE.goldBright)
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.036, 12, 28), brassMat)
  outerRing.castShadow = true
  compassGroup.add(outerRing)

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2
    const pip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), brassMat)
    pip.position.set(Math.cos(a) * 0.28, Math.sin(a) * 0.28, 0.03)
    compassGroup.add(pip)
  }

  const needlePivot = new THREE.Group()
  const northNeedle = new THREE.Mesh(
    new THREE.ConeGeometry(0.055, 0.20, 4),
    createVinylMaterial(TOY_PALETTE.emerald),
  )
  northNeedle.position.y = 0.10
  needlePivot.add(northNeedle)

  const southNeedle = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.20, 4), coralMat)
  southNeedle.rotation.z = Math.PI
  southNeedle.position.y = -0.10
  needlePivot.add(southNeedle)
  compassGroup.add(needlePivot)
  group.add(compassGroup)

  return {
    group,
    update: (t) => {
      group.position.y = Math.sin(t * 1.4) * 0.07
      compassGroup.rotation.y = t * 0.85
      needlePivot.rotation.z = Math.sin(t * 2.1) * 0.45
    },
  }
}

export interface AssetLegInput {
  assetId: number
  symbol: string
  assetClass: string
  weight: number
  direction: 'long' | 'short'
}

export interface AssetTokenHandle {
  leg: AssetLegInput
  group: THREE.Group
  sculpture: THREE.Group
  ringMat: THREE.MeshBasicMaterial
  hitbox: THREE.Mesh
  basePos: THREE.Vector3
  phase: number
  hoverAmount: number
}

function classifyAssetSculpture(
  assetClass: string,
  symbol: string,
): 'commodity' | 'crypto' | 'equity' | 'fx' {
  const cls = assetClass.toLowerCase()
  const sym = symbol.toUpperCase()
  if (
    cls.includes('commod') ||
    cls.includes('metal') ||
    cls.includes('energy') ||
    sym === 'XAU' ||
    sym === 'XAG' ||
    sym === 'GOLD' ||
    sym === 'OIL' ||
    sym === 'WTI' ||
    sym === 'CL' ||
    sym === 'GC' ||
    sym === 'COPPER'
  ) {
    return 'commodity'
  }
  if (
    cls.includes('crypto') ||
    cls.includes('defi') ||
    cls.includes('token') ||
    cls.includes('coin') ||
    sym === 'BTC' ||
    sym === 'ETH' ||
    sym === 'SOL' ||
    sym === 'HYPE' ||
    sym === 'SUI' ||
    sym === 'AVAX' ||
    sym === 'DOGE'
  ) {
    return 'crypto'
  }
  if (
    cls.includes('equit') ||
    cls.includes('stock') ||
    cls.includes('index') ||
    cls.includes('indices') ||
    cls.includes('etf') ||
    sym === 'SPY' ||
    sym === 'QQQ' ||
    sym === 'NVDA' ||
    sym === 'AAPL' ||
    sym === 'TSLA' ||
    sym === 'MSFT' ||
    sym === 'META' ||
    sym === 'SPX' ||
    sym === 'NDX'
  ) {
    return 'equity'
  }
  return 'fx'
}

/** Build a clickable, weight-scaled 3D Cartoon Asset Token with distinct asset-class silhouette. */
export function createAssetToken(
  leg: AssetLegInput,
  index: number,
  maxAbsWeight: number,
  shadowTex: THREE.Texture,
): AssetTokenHandle {
  const root = new THREE.Group()
  root.name = `asset-${leg.assetId}-${leg.symbol}`

  const isLong = leg.direction === 'long'
  const norm = maxAbsWeight > 0 ? Math.min(1, Math.abs(leg.weight) / maxAbsWeight) : 0.6
  const heightScale = 0.56 + norm * 0.58 // compact proportional 0.56..1.14 (never blocks figurines!)
  const kind = classifyAssetSculpture(leg.assetClass, leg.symbol)

  const dirColor = isLong ? TOY_PALETTE.emerald : TOY_PALETTE.coral
  const dirRich = isLong ? TOY_PALETTE.emeraldDark : TOY_PALETTE.coralDark
  const pedMat = createVinylMaterial(dirColor, { roughness: 0.28, clearcoat: 0.68 })
  const trimMat = createClayMaterial(TOY_PALETTE.ink, { roughness: 0.55 })
  const creamMat = createClayMaterial(TOY_PALETTE.cream, { roughness: 0.45 })
  const goldMat = createToyMetalMaterial(TOY_PALETTE.goldBright)

  // Contact shadow disc
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.92, 0.92),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.008
  root.add(shadow)

  // Hover glow ring
  const ringMat = new THREE.MeshBasicMaterial({
    color: dirColor,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
  })
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.38, 0.47, 28), ringMat)
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.012
  root.add(ring)

  // Rounded toy base tile with dark outline lip
  const baseLip = new THREE.Mesh(createRoundedPlinthGeometry(0.74, 0.68, 0.04, 0.14, 0.025), trimMat)
  baseLip.position.y = 0.01
  root.add(baseLip)

  const basePad = new THREE.Mesh(createRoundedPlinthGeometry(0.68, 0.62, 0.085, 0.12, 0.03), pedMat)
  basePad.position.y = 0.05
  basePad.castShadow = true
  basePad.receiveShadow = true
  root.add(basePad)

  // Razor-sharp unlit comic ticker badge mounted cleanly on front bevel (immune to specular washout!)
  const plateTex = createTickerPlateTexture(leg.symbol, leg.direction)
  const plateBacking = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.30, 0.028), trimMat)
  plateBacking.position.set(0, 0.15, 0.355)
  plateBacking.rotation.x = -0.46
  root.add(plateBacking)

  const plateFace = new THREE.Mesh(
    new THREE.PlaneGeometry(0.66, 0.285),
    new THREE.MeshBasicMaterial({
      map: plateTex,
      toneMapped: false,
    }),
  )
  plateFace.position.set(0, 0.156, 0.371)
  plateFace.rotation.x = -0.46
  root.add(plateFace)

  // --- Sculptural Asset-Class Token sitting atop pedestal (y = 0.19) ---
  const sculpture = new THREE.Group()
  sculpture.position.set(0, 0.19, -0.02)
  root.add(sculpture)

  if (kind === 'commodity') {
    // Chunky stacked beveled trapezoidal Gold Ingot Bars!
    const ingotShape = new THREE.Shape()
    ingotShape.moveTo(-0.21, 0)
    ingotShape.lineTo(0.21, 0)
    ingotShape.lineTo(0.15, 0.14)
    ingotShape.lineTo(-0.15, 0.14)
    ingotShape.closePath()
    const ingotGeo = new THREE.ExtrudeGeometry(ingotShape, {
      depth: 0.30,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.02,
      bevelSegments: 3,
    })
    ingotGeo.translate(0, 0, -0.15)

    const barCount = Math.max(1, Math.min(3, Math.round(heightScale * 2.1)))
    const ingotMat = createToyMetalMaterial(isLong ? 0xf59e0b : 0xfbbf24, {
      roughness: 0.22,
      metalness: 0.84,
      emissive: isLong ? 0x10b981 : 0xf43f5e,
      emissiveIntensity: 0.06,
    })

    for (let b = 0; b < barCount; b++) {
      const bar = new THREE.Mesh(ingotGeo, ingotMat)
      bar.position.set((b % 2 === 0 ? -0.02 : 0.03) * (b > 0 ? 1 : 0), b * 0.16, 0)
      bar.rotation.y = b * 0.24 - 0.12
      bar.castShadow = true
      bar.receiveShadow = true
      sculpture.add(bar)
    }

    const stamp = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), pedMat)
    stamp.scale.set(1, 0.55, 1)
    stamp.position.set(0, barCount * 0.16 + 0.02, 0)
    sculpture.add(stamp)
  } else if (kind === 'crypto') {
    // Ridged Toy Crypto Coin Stack!
    const coinCount = Math.max(2, Math.min(4, Math.round(heightScale * 3.4)))
    const coinMat = createToyMetalMaterial(isLong ? 0x10b981 : 0xf43f5e, {
      roughness: 0.24,
      metalness: 0.72,
    })
    const coinRimMat = goldMat
    const coinBodyGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.08, 20)
    const coinRimGeo = new THREE.TorusGeometry(0.205, 0.021, 8, 22)

    for (let c = 0; c < coinCount; c++) {
      const coinWrap = new THREE.Group()
      const jitterX = Math.sin(c * 2.1 + index) * 0.028
      const jitterZ = Math.cos(c * 1.7 + index) * 0.022
      coinWrap.position.set(jitterX, 0.042 + c * 0.095, jitterZ)

      const body = new THREE.Mesh(coinBodyGeo, coinMat)
      body.castShadow = true
      body.receiveShadow = true
      coinWrap.add(body)

      const rim = new THREE.Mesh(coinRimGeo, coinRimMat)
      rim.rotation.x = Math.PI / 2
      rim.position.y = 0.034
      coinWrap.add(rim)
      sculpture.add(coinWrap)
    }

    const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.095, 0), goldMat)
    crest.position.set(0, coinCount * 0.095 + 0.10, 0)
    crest.scale.set(0.85, 1.2, 0.85)
    crest.castShadow = true
    sculpture.add(crest)
  } else if (kind === 'equity') {
    // Rich saturated Mini Tiered Toy Skyscraper Building (compact height so figurines stay clear!)
    const towerH = 0.28 + heightScale * 0.30
    const bldgMat = createVinylMaterial(dirColor, { roughness: 0.32, clearcoat: 0.62 })
    const wingMat = createVinylMaterial(dirRich, { roughness: 0.34, clearcoat: 0.55 })
    const windowMat = createVinylMaterial(0xfef08a, {
      emissive: 0xf59e0b,
      emissiveIntensity: 0.45,
      roughness: 0.18,
    })

    // Main lower tower
    const mainTower = new THREE.Mesh(
      createRoundedPlinthGeometry(0.35, 0.33, towerH, 0.05, 0.02),
      bldgMat,
    )
    mainTower.position.set(-0.04, 0, -0.02)
    mainTower.castShadow = true
    mainTower.receiveShadow = true
    sculpture.add(mainTower)

    // Stepped side annex wing in richer contrast tone
    const wingH = towerH * 0.62
    const wing = new THREE.Mesh(
      createRoundedPlinthGeometry(0.21, 0.23, wingH, 0.04, 0.018),
      wingMat,
    )
    wing.position.set(0.16, 0, 0.04)
    wing.castShadow = true
    sculpture.add(wing)

    // Crisp framed golden window rows on front facade
    const rows = Math.max(2, Math.min(4, Math.floor(towerH / 0.145)))
    const winGeo = new THREE.BoxGeometry(0.082, 0.064, 0.022)
    for (let r = 0; r < rows; r++) {
      for (const col of [-0.08, 0.04]) {
        const w = new THREE.Mesh(winGeo, windowMat)
        w.position.set(-0.02 + col, 0.12 + r * 0.13, 0.172)
        sculpture.add(w)
      }
    }

    // Compact rooftop cap + golden spire
    const cap = new THREE.Mesh(createRoundedPlinthGeometry(0.23, 0.21, 0.055, 0.04, 0.014), creamMat)
    cap.position.set(-0.04, towerH + 0.04, -0.02)
    sculpture.add(cap)

    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.14, 8), goldMat)
    spire.position.set(-0.04, towerH + 0.16, -0.02)
    sculpture.add(spire)

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), trimMat)
    beacon.position.set(-0.04, towerH + 0.24, -0.02)
    sculpture.add(beacon)
  } else {
    // Rich Stacked Folded Currency Bill Block bound with golden strap band (FX / Macro)!
    const billLayers = Math.max(2, Math.min(4, Math.round(heightScale * 3.1)))
    const billMat = createClayMaterial(isLong ? 0x34d399 : 0xfb7185, { roughness: 0.48 })
    const billEdgeMat = createClayMaterial(0xfef3c7, { roughness: 0.52 })

    for (let i = 0; i < billLayers; i++) {
      const layer = new THREE.Mesh(
        createRoundedPlinthGeometry(0.45, 0.27, 0.06, 0.05, 0.015),
        i % 2 === 0 ? billMat : billEdgeMat,
      )
      layer.position.set(0, i * 0.09, 0)
      layer.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.04
      layer.castShadow = true
      layer.receiveShadow = true
      sculpture.add(layer)
    }

    const totalH = billLayers * 0.09 + 0.035
    const strap = new THREE.Mesh(
      createRoundedPlinthGeometry(0.15, 0.305, totalH + 0.01, 0.025, 0.014),
      goldMat,
    )
    strap.position.set(0, -0.005, 0)
    strap.castShadow = true
    sculpture.add(strap)

    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.032, 16), pedMat)
    seal.position.set(0, totalH + 0.02, 0)
    sculpture.add(seal)
  }

  // Generous invisible hitbox for clean hover & click raycasting
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(0.88, 1.35, 0.88),
    new THREE.MeshBasicMaterial({ visible: false }),
  )
  hitbox.position.set(0, 0.65, 0)
  hitbox.userData = {
    kind: 'asset',
    assetId: leg.assetId,
    index,
  }
  root.add(hitbox)

  return {
    leg,
    group: root,
    sculpture,
    ringMat,
    hitbox,
    basePos: new THREE.Vector3(),
    phase: index * 0.85,
    hoverAmount: 0,
  }
}

/** Build a playful translucent pastel-sky/mint orbital hedge barrier around the diorama. */
export function createHedgeShieldBarrier(): {
  group: THREE.Group
  update: (t: number) => void
} {
  const group = new THREE.Group()
  group.name = 'factor-hedge-barrier'

  const ringMat = createVinylMaterial(TOY_PALETTE.skyLight, {
    transparent: true,
    opacity: 0.36,
    roughness: 0.12,
    clearcoat: 1.0,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.22,
  })
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(4.15, 0.045, 10, 64), ringMat)
  outerRing.rotation.x = Math.PI / 2
  outerRing.scale.set(1.08, 0.66, 1)
  outerRing.position.y = 0.32
  group.add(outerRing)

  const shieldPips: THREE.Group[] = []
  const goldMat = createToyMetalMaterial(TOY_PALETTE.goldBright)
  const mintMat = createVinylMaterial(TOY_PALETTE.emerald, { roughness: 0.2 })

  const pipShape = new THREE.Shape()
  pipShape.moveTo(0, -0.14)
  pipShape.quadraticCurveTo(0.13, -0.06, 0.13, 0.10)
  pipShape.lineTo(0, 0.16)
  pipShape.lineTo(-0.13, 0.10)
  pipShape.quadraticCurveTo(-0.13, -0.06, 0, -0.14)
  const pipGeo = new THREE.ExtrudeGeometry(pipShape, {
    depth: 0.04,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  })

  for (let i = 0; i < 3; i++) {
    const pipWrap = new THREE.Group()
    const rim = new THREE.Mesh(pipGeo, goldMat)
    rim.position.z = -0.02
    pipWrap.add(rim)
    const core = new THREE.Mesh(pipGeo, mintMat)
    core.scale.set(0.75, 0.75, 1.2)
    core.position.z = -0.018
    pipWrap.add(core)
    group.add(pipWrap)
    shieldPips.push(pipWrap)
  }

  return {
    group,
    update: (t) => {
      outerRing.position.y = 0.30 + Math.sin(t * 1.9) * 0.045
      shieldPips.forEach((pip, idx) => {
        const angle = t * 0.55 + (idx / 3) * Math.PI * 2
        pip.position.set(
          Math.cos(angle) * 4.42,
          0.42 + Math.sin(t * 2.4 + idx) * 0.08,
          Math.sin(angle) * 2.74,
        )
        pip.rotation.y = -angle + Math.PI / 2
      })
    },
  }
}

/** Build a cute miniature candlestick chart toy prop for the back-right corner of the desk. */
export function createMiniDeskProps(): THREE.Group {
  const group = new THREE.Group()
  const baseMat = createClayMaterial(TOY_PALETTE.cream, { roughness: 0.45 })
  const greenMat = createVinylMaterial(TOY_PALETTE.emerald, { roughness: 0.25 })
  const coralMat = createVinylMaterial(TOY_PALETTE.coral, { roughness: 0.25 })
  const goldMat = createToyMetalMaterial(TOY_PALETTE.goldBright)

  const stand = new THREE.Mesh(createRoundedPlinthGeometry(0.88, 0.38, 0.06, 0.08, 0.02), baseMat)
  stand.castShadow = true
  group.add(stand)

  const heights = [0.22, 0.36, 0.28, 0.52, 0.64]
  heights.forEach((h, i) => {
    const isUp = i !== 2
    const bar = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.055, h, 4, 10),
      isUp ? greenMat : coralMat,
    )
    bar.position.set(-0.30 + i * 0.15, 0.10 + h * 0.5, 0)
    bar.castShadow = true
    group.add(bar)

    const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, h + 0.22, 6), goldMat)
    wick.position.set(-0.30 + i * 0.15, 0.12 + h * 0.5, 0)
    group.add(wick)
  })

  return group
}
