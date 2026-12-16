'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import {
  TOY_PALETTE,
  addToyStudioLights,
  createClayMaterial,
  createContactShadowTexture,
  createStadiumTurfTexture,
  createStudioIBL,
  createVinylMaterial,
  disposeObject3D,
  isWebGLAvailable,
  setupToyRenderer,
} from './toyMaterials'
import { createRoundedPlinthGeometry } from './toyPrimitives'
import {
  type MegaphoneSquadHandle,
  type OwlScholarSquadHandle,
  type TugPullerHandle,
  createBraidedTugRope,
  createMegaphoneSquad,
  createOwlScholarSquad,
  createStadiumCornerFlag,
  createTugPuller,
} from './tugCharacters'

export interface TugOfWar3DProps {
  assetSymbol: string
  crux: string
  reachBullShare: number // 0..1 (also safely accepts 0..100 percentages)
  skillBullShare: number // 0..1 (also safely accepts 0..100 percentages)
  verdictFlipped: boolean
  divergencePp: number
}

type TugViewMode = 'hype' | 'skill'

interface ConfettiParticle {
  pos: THREE.Vector3
  vel: THREE.Vector3
  rot: THREE.Euler
  rotVel: THREE.Vector3
  scale: number
  life: number
  maxLife: number
}

interface TugRuntime {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  stadiumRoot: THREE.Group
  tugMover: THREE.Group
  flagBanner: THREE.Group
  haloMat: THREE.MeshBasicMaterial
  pullers: TugPullerHandle[]
  megaphoneLayer: THREE.Group
  owlLayer: THREE.Group
  megaphoneHandle: MegaphoneSquadHandle | null
  owlHandle: OwlScholarSquadHandle | null
  shadowTex: THREE.CanvasTexture
  confettiMesh: THREE.InstancedMesh
  confettiParticles: ConfettiParticle[]
  confettiActive: boolean
  // Physics state
  ropeX: number
  ropeVel: number
  targetRopeX: number
  mode: TugViewMode
  hypeSide: 'bear' | 'bull'
  skillSide: 'bear' | 'bull'
  megaphoneReveal: number
  owlReveal: number
  owlDropOffset: number
  // Camera & drag tilt
  targetYaw: number
  targetPitch: number
  currentYaw: number
  currentPitch: number
  isDragging: boolean
  dragStartX: number
  dragStartY: number
  baseCameraY: number
  baseCameraZ: number
  triggerConfetti: (originX: number) => void
}

/** Normalize reach/skill bull shares cleanly whether passed as 0..1 or 0..100. */
function normalizeBullShares(reachRaw: number, skillRaw: number): {
  reach01: number
  skill01: number
} {
  const safeReach = Number.isFinite(reachRaw) ? reachRaw : 0.5
  const safeSkill = Number.isFinite(skillRaw) ? skillRaw : 0.5
  const isPercentScale = safeReach > 1.0001 || safeSkill > 1.0001
  const r = isPercentScale ? safeReach / 100 : safeReach
  const s = isPercentScale ? safeSkill / 100 : safeSkill
  return {
    reach01: Math.min(1, Math.max(0, r)),
    skill01: Math.min(1, Math.max(0, s)),
  }
}

const CONFETTI_COUNT = 72
const CONFETTI_COLORS = [
  0x10b981, // emerald
  0xf59e0b, // gold
  0xf43f5e, // coral
  0x0ea5e9, // sky
  0x8b5cf6, // lavender
  0xfcd34d, // bright yellow
]

export function TugOfWar3D({
  assetSymbol,
  crux,
  reachBullShare,
  skillBullShare,
  verdictFlipped,
  divergencePp,
}: TugOfWar3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const runtimeRef = useRef<TugRuntime | null>(null)

  const [mode, setMode] = useState<TugViewMode>('skill')
  const [webglReady, setWebglReady] = useState<boolean>(true)
  const [isGrabbing, setIsGrabbing] = useState<boolean>(false)

  const { reach01, skill01 } = useMemo(
    () => normalizeBullShares(reachBullShare, skillBullShare),
    [reachBullShare, skillBullShare],
  )

  const activeBull01 = mode === 'skill' ? skill01 : reach01
  const activeBullPct = activeBull01 * 100
  const activeBearPct = 100 - activeBullPct
  const reachBullPct = reach01 * 100
  const skillBullPct = skill01 * 100

  const hypeSide: 'bear' | 'bull' = reach01 >= 0.5 ? 'bull' : 'bear'
  const skillSide: 'bear' | 'bull' = skill01 >= 0.5 ? 'bull' : 'bear'

  const displayDivergencePp = useMemo(() => {
    if (Number.isFinite(divergencePp) && divergencePp > 0) {
      return divergencePp <= 1 && Math.abs(skillBullPct - reachBullPct) > 2
        ? divergencePp * 100
        : divergencePp
    }
    return Math.abs(skillBullPct - reachBullPct)
  }, [divergencePp, reachBullPct, skillBullPct])

  // 1. Initialize Three.js Cartoon Stadium once on mount
  useEffect(() => {
    const container = containerRef.current
    const canvas = canvasRef.current
    if (!container || !canvas) return

    if (!isWebGLAvailable()) {
      setWebglReady(false)
      return
    }

    let renderer: THREE.WebGLRenderer
    try {
      const rect = container.getBoundingClientRect()
      renderer = setupToyRenderer(canvas, Math.max(300, rect.width), Math.max(240, rect.height))
    } catch {
      setWebglReady(false)
      return
    }
    setWebglReady(true)

    const scene = new THREE.Scene()
    const ibl = createStudioIBL(renderer)
    scene.environment = ibl.texture
    scene.environmentIntensity = 0.55
    addToyStudioLights(scene)

    const rect = container.getBoundingClientRect()
    const aspect = Math.max(0.85, rect.width / Math.max(1, rect.height))
    const camera = new THREE.PerspectiveCamera(34, aspect, 0.1, 70)

    const LOOK_Y = 0.52
    const computeCamFrame = (w: number, h: number) => {
      const a = Math.max(0.65, w / Math.max(1, h))
      camera.aspect = a
      camera.updateProjectionMatrix()
      const tanHalfV = Math.tan(THREE.MathUtils.degToRad(34 / 2))
      const requiredHalfW = 5.75 // full 10.35 stadium width + corner flags + margin
      const requiredHalfH = 2.55 // full height + center flag + confetti arc
      const dist = Math.max(requiredHalfW / (tanHalfV * a), requiredHalfH / tanHalfV)
      const elev = THREE.MathUtils.degToRad(24.5)
      return {
        y: LOOK_Y + dist * Math.sin(elev),
        z: dist * Math.cos(elev),
      }
    }

    const initCam = computeCamFrame(rect.width || 720, rect.height || 320)
    camera.position.set(0, initCam.y, initCam.z)
    camera.lookAt(0, LOOK_Y, 0)

    const stadiumRoot = new THREE.Group()
    scene.add(stadiumRoot)

    // --- 3D Toy Stadium Pitch (Beveled Mint Turf + Coral Bear & Mint Bull Endzones + Chalk Lines) ---
    const turfTex = createStadiumTurfTexture()
    const turfMat = createClayMaterial(0xffffff, { map: turfTex, roughness: 0.68 })
    const curbMat = createClayMaterial(TOY_PALETTE.cream, { roughness: 0.45 })
    const inkMat = createClayMaterial(TOY_PALETTE.ink, { roughness: 0.55 })
    const chalkMat = new THREE.MeshBasicMaterial({ color: 0xffffff })

    // Bold comic dark outline rim underneath stadium
    const outerRim = new THREE.Mesh(
      createRoundedPlinthGeometry(10.35, 3.85, 0.14, 0.72, 0.08),
      inkMat,
    )
    outerRim.position.y = -0.52
    stadiumRoot.add(outerRim)

    // Rounded cream stadium border curb
    const creamCurb = new THREE.Mesh(
      createRoundedPlinthGeometry(10.05, 3.58, 0.24, 0.65, 0.08),
      curbMat,
    )
    creamCurb.position.y = -0.40
    creamCurb.castShadow = true
    creamCurb.receiveShadow = true
    stadiumRoot.add(creamCurb)

    // Main mowed-stripe mint turf pitch (top sits flush at y = 0.0)
    const pitch = new THREE.Mesh(
      createRoundedPlinthGeometry(9.60, 3.16, 0.16, 0.52, 0.06),
      turfMat,
    )
    pitch.position.y = -0.28
    pitch.receiveShadow = true
    stadiumRoot.add(pitch)

    // Left BEAR Endzone (Coral Red) & Right BULL Endzone (Mint Emerald) flush painted turf zones
    const bearZone = new THREE.Mesh(
      createRoundedPlinthGeometry(1.75, 2.74, 0.004, 0.28, 0.003),
      createClayMaterial(0xfda4af, { roughness: 0.62 }),
    )
    bearZone.position.set(-3.72, 0.001, 0)
    bearZone.receiveShadow = true
    stadiumRoot.add(bearZone)

    const bullZone = new THREE.Mesh(
      createRoundedPlinthGeometry(1.75, 2.74, 0.004, 0.28, 0.003),
      createClayMaterial(0x6ee7b7, { roughness: 0.62 }),
    )
    bullZone.position.set(3.72, 0.001, 0)
    bullZone.receiveShadow = true
    stadiumRoot.add(bullZone)

    // Crisp painted white chalk center line + center circle + side lines
    const centerLine = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.018, 2.95), chalkMat)
    centerLine.position.set(0, 0.015, 0)
    stadiumRoot.add(centerLine)

    const centerCircle = new THREE.Mesh(new THREE.RingGeometry(0.64, 0.74, 36), chalkMat)
    centerCircle.rotation.x = -Math.PI / 2
    centerCircle.position.set(0, 0.018, 0)
    stadiumRoot.add(centerCircle)

    // Endzone chalk lines
    for (const lx of [-2.82, 2.82]) {
      const zLine = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.016, 2.84), chalkMat)
      zLine.position.set(lx, 0.016, 0)
      stadiumRoot.add(zLine)
    }

    // Playful miniature corner stadium flags (Coral on Bear Left, Emerald on Bull Right)
    const corners: Array<[number, number, number]> = [
      [-4.55, -1.32, TOY_PALETTE.coral],
      [-4.55, 1.32, TOY_PALETTE.coral],
      [4.55, -1.32, TOY_PALETTE.emerald],
      [4.55, 1.32, TOY_PALETTE.emerald],
    ]
    for (const [cx, cz, col] of corners) {
      const cf = createStadiumCornerFlag(col)
      cf.position.set(cx, 0.01, cz)
      cf.rotation.y = cx < 0 ? 0.2 : Math.PI - 0.2
      stadiumRoot.add(cf)
    }

    const shadowTex = createContactShadowTexture()

    // --- Moving Rope + Core Tug-of-War Pullers Assembly ---
    const tugMover = new THREE.Group()
    stadiumRoot.add(tugMover)

    const { ropeAssembly, flagBanner, haloMat } = createBraidedTugRope(5.8)
    tugMover.add(ropeAssembly)

    const pullers: TugPullerHandle[] = []
    const bearPositions = [-1.42, -2.26]
    bearPositions.forEach((bx, idx) => {
      const p = createTugPuller('bear', idx, shadowTex)
      p.baseLocalX = bx
      p.group.position.set(bx, 0.02, idx === 0 ? 0.11 : -0.11)
      p.group.rotation.y = Math.PI / 2 + (idx === 0 ? 0.12 : -0.12)
      tugMover.add(p.group)
      pullers.push(p)
    })

    const bullPositions = [1.42, 2.26]
    bullPositions.forEach((bx, idx) => {
      const p = createTugPuller('bull', idx, shadowTex)
      p.baseLocalX = bx
      p.group.position.set(bx, 0.02, idx === 0 ? -0.11 : 0.11)
      p.group.rotation.y = -Math.PI / 2 + (idx === 0 ? 0.12 : -0.12)
      tugMover.add(p.group)
      pullers.push(p)
    })

    // Dynamic Megaphone & Owl Scholar Squad Layers
    const megaphoneLayer = new THREE.Group()
    const owlLayer = new THREE.Group()
    stadiumRoot.add(megaphoneLayer, owlLayer)

    // --- Celebratory 3D Confetti Cube Fountain (Single InstancedMesh draw call!) ---
    const confettiGeo = new THREE.BoxGeometry(0.13, 0.13, 0.045)
    const confettiMat = createVinylMaterial(0xffffff, { roughness: 0.22, clearcoat: 0.75 })
    const confettiMesh = new THREE.InstancedMesh(confettiGeo, confettiMat, CONFETTI_COUNT)
    confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    const dummy = new THREE.Object3D()
    const colorScratch = new THREE.Color()
    const confettiParticles: ConfettiParticle[] = []

    for (let i = 0; i < CONFETTI_COUNT; i++) {
      colorScratch.setHex(CONFETTI_COLORS[i % CONFETTI_COLORS.length])
      confettiMesh.setColorAt(i, colorScratch)
      dummy.position.set(0, -10, 0)
      dummy.scale.setScalar(0.0001)
      dummy.updateMatrix()
      confettiMesh.setMatrixAt(i, dummy.matrix)

      confettiParticles.push({
        pos: new THREE.Vector3(0, -10, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        scale: 1,
        life: 0,
        maxLife: 1,
      })
    }
    if (confettiMesh.instanceColor) {
      confettiMesh.instanceColor.needsUpdate = true
    }
    confettiMesh.instanceMatrix.needsUpdate = true
    stadiumRoot.add(confettiMesh)

    const triggerConfetti = (originX: number) => {
      const clampedOrigin = Math.max(-2.6, Math.min(2.6, originX))
      for (let i = 0; i < CONFETTI_COUNT; i++) {
        const p = confettiParticles[i]
        const angle = (i / CONFETTI_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.5
        const speed = 1.2 + Math.random() * 2.4
        p.pos.set(clampedOrigin + (Math.random() - 0.5) * 0.4, 1.15 + Math.random() * 0.35, (Math.random() - 0.5) * 0.3)
        p.vel.set(
          Math.cos(angle) * speed,
          3.2 + Math.random() * 2.8,
          Math.sin(angle) * speed * 0.65,
        )
        p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6)
        p.rotVel.set(
          (Math.random() - 0.5) * 11,
          (Math.random() - 0.5) * 11,
          (Math.random() - 0.5) * 11,
        )
        p.scale = 0.75 + Math.random() * 0.65
        p.maxLife = 1.65 + Math.random() * 1.15
        p.life = p.maxLife
      }
      if (runtimeRef.current) {
        runtimeRef.current.confettiActive = true
      }
    }

    const startRopeX = (reach01 - 0.5) * 4.2
    const targetRopeX = (skill01 - 0.5) * 4.2

    const runtime: TugRuntime = {
      renderer,
      scene,
      camera,
      stadiumRoot,
      tugMover,
      flagBanner,
      haloMat,
      pullers,
      megaphoneLayer,
      owlLayer,
      megaphoneHandle: null,
      owlHandle: null,
      shadowTex,
      confettiMesh,
      confettiParticles,
      confettiActive: false,
      ropeX: startRopeX,
      ropeVel: 0,
      targetRopeX,
      mode: 'skill',
      hypeSide,
      skillSide,
      megaphoneReveal: 0,
      owlReveal: 0.01,
      owlDropOffset: 1.6,
      targetYaw: 0,
      targetPitch: 0,
      currentYaw: 0,
      currentPitch: 0,
      isDragging: false,
      dragStartX: 0,
      dragStartY: 0,
      baseCameraY: initCam.y,
      baseCameraZ: initCam.z,
      triggerConfetti,
    }
    runtimeRef.current = runtime

    // Pointer-drag gentle tilt with smooth spring return
    const onPointerDown = (e: PointerEvent) => {
      runtime.isDragging = true
      runtime.dragStartX = e.clientX
      runtime.dragStartY = e.clientY
      setIsGrabbing(true)
      canvas.setPointerCapture?.(e.pointerId)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!runtime.isDragging) return
      const dx = e.clientX - runtime.dragStartX
      const dy = e.clientY - runtime.dragStartY
      runtime.targetYaw = Math.max(-0.38, Math.min(0.38, dx * 0.005))
      runtime.targetPitch = Math.max(-0.15, Math.min(0.18, dy * 0.0032))
    }

    const onPointerUp = () => {
      runtime.isDragging = false
      runtime.targetYaw = 0
      runtime.targetPitch = 0
      setIsGrabbing(false)
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      const w = Math.max(1, Math.floor(entry.contentRect.width))
      const h = Math.max(1, Math.floor(entry.contentRect.height))
      renderer.setSize(w, h, false)
      const cam = computeCamFrame(w, h)
      runtime.baseCameraY = cam.y
      runtime.baseCameraZ = cam.z
    })
    resizeObserver.observe(container)

    // --- 60fps Physics & Animation Loop ---
    let rafId = 0
    const clock = new THREE.Clock()

    const animate = () => {
      rafId = window.requestAnimationFrame(animate)
      const dt = Math.min(0.045, clock.getDelta())
      const t = clock.elapsedTime

      // Damped harmonic spring physics for dramatic tug-of-war rope yank!
      const stiffness = 34
      const damping = 7.4
      const accel = (runtime.targetRopeX - runtime.ropeX) * stiffness - runtime.ropeVel * damping
      runtime.ropeVel += accel * dt
      runtime.ropeX += runtime.ropeVel * dt

      // Subtle live heave-ho micro-tug oscillation on top of spring equilibrium
      const heave = Math.sin(t * 4.4) * 0.055
      tugMover.position.x = runtime.ropeX + heave

      // Center flag waves vigorously proportional to rope velocity!
      flagBanner.rotation.z = Math.max(
        -0.45,
        Math.min(0.45, -runtime.ropeVel * 0.09 + Math.sin(t * 6.0) * 0.07),
      )
      flagBanner.rotation.y = Math.sin(t * 3.8) * 0.16
      haloMat.opacity = 0.42 + Math.abs(Math.sin(t * 3.6)) * 0.32

      // Animate core Bear & Bull tug pullers leaning back & straining!
      const pullEffort = Math.sin(t * 4.4)
      runtime.pullers.forEach((p) => {
        const isBull = p.team === 'bull'
        const leanBack = -0.26 - Math.max(0, isBull ? pullEffort : -pullEffort) * 0.14
        p.bodyPivot.rotation.x = leanBack
        p.bodyPivot.position.y = Math.abs(Math.sin(t * 4.4 + p.phase)) * 0.05
        p.leftArm.rotation.x = Math.sin(t * 4.4 + p.phase) * 0.08
        p.rightArm.rotation.x = -Math.sin(t * 4.4 + p.phase) * 0.08
      })

      // Smoothly transition Megaphone Squad (Hype) vs Owl Scholar Squad (Skill)
      const wantHype = runtime.mode === 'hype' ? 1 : 0
      const wantSkill = runtime.mode === 'skill' ? 1 : 0
      const revealAlpha = 1 - Math.exp(-9 * dt)
      runtime.megaphoneReveal += (wantHype - runtime.megaphoneReveal) * revealAlpha
      runtime.owlReveal += (wantSkill - runtime.owlReveal) * revealAlpha
      runtime.owlDropOffset *= Math.exp(-8.5 * dt)

      // Animate Megaphone mascots & expanding 3D Torus sound rings
      if (runtime.megaphoneHandle) {
        const s = runtime.megaphoneReveal
        runtime.megaphoneLayer.visible = s > 0.015
        runtime.megaphoneLayer.scale.setScalar(Math.max(0.001, s))
        runtime.megaphoneHandle.mascots.forEach((m) => {
          const blast = (t * 2.6 + m.phase) % 1
          m.hornPivot.scale.set(
            1 + Math.sin(t * 10 + m.phase) * 0.05,
            1 + Math.sin(t * 10 + m.phase) * 0.05,
            1 - Math.sin(t * 10 + m.phase) * 0.04,
          )
          m.root.position.y = Math.abs(Math.sin(t * 5.2 + m.phase)) * 0.09
          m.rings.forEach((ring, rIdx) => {
            const prog = (blast + rIdx / 3) % 1
            ring.position.z = 0.48 + prog * 1.45
            const ringScale = 0.72 + prog * 1.45
            ring.scale.setScalar(ringScale)
            const mat = ring.material as THREE.MeshStandardMaterial
            mat.opacity = Math.max(0, (1 - prog) * 0.88)
          })
        })
      }

      // Animate Owl Scholar Squad (bouncy celebratory hops, wing flaps, golden crown shimmer)
      if (runtime.owlHandle) {
        const s = runtime.owlReveal
        runtime.owlLayer.visible = s > 0.015
        runtime.owlLayer.scale.setScalar(Math.max(0.001, s))
        runtime.owlLayer.position.y = runtime.owlDropOffset
        runtime.owlHandle.owls.forEach((o) => {
          const hop = Math.abs(Math.sin(t * 3.6 + o.phase)) * 0.14
          o.bodyPivot.position.y = hop
          o.bodyPivot.rotation.z = Math.sin(t * 2.8 + o.phase) * 0.08
          o.leftWing.rotation.z = 0.25 + Math.sin(t * 8.5 + o.phase) * 0.38
          o.rightWing.rotation.z = -0.25 - Math.sin(t * 8.5 + o.phase) * 0.38
          o.crown.rotation.y = t * 1.2 + o.phase
        })
      }

      // Update 3D Confetti Cube Fountain
      if (runtime.confettiActive) {
        let aliveCount = 0
        for (let i = 0; i < CONFETTI_COUNT; i++) {
          const p = runtime.confettiParticles[i]
          if (p.life > 0) {
            aliveCount++
            p.life -= dt
            p.vel.y -= 7.8 * dt // crisp cartoon gravity
            p.pos.addScaledVector(p.vel, dt)
            if (p.pos.y < 0.07) {
              p.pos.y = 0.07
              p.vel.y *= -0.35
              p.vel.x *= 0.78
              p.vel.z *= 0.78
            }
            p.rot.x += p.rotVel.x * dt
            p.rot.y += p.rotVel.y * dt
            p.rot.z += p.rotVel.z * dt

            const fade = Math.min(1, p.life / 0.45)
            dummy.position.copy(p.pos)
            dummy.rotation.copy(p.rot)
            dummy.scale.setScalar(Math.max(0.0001, p.scale * fade))
          } else {
            dummy.position.set(0, -10, 0)
            dummy.scale.setScalar(0.0001)
          }
          dummy.updateMatrix()
          confettiMesh.setMatrixAt(i, dummy.matrix)
        }
        confettiMesh.instanceMatrix.needsUpdate = true
        if (aliveCount === 0) {
          runtime.confettiActive = false
        }
      }

      // Smooth spring tilt & camera fit
      const camAlpha = 1 - Math.exp(-(runtime.isDragging ? 11 : 5.5) * dt)
      runtime.currentYaw += (runtime.targetYaw - runtime.currentYaw) * camAlpha
      runtime.currentPitch += (runtime.targetPitch - runtime.currentPitch) * camAlpha
      stadiumRoot.rotation.y = runtime.currentYaw + Math.sin(t * 0.42) * 0.02
      stadiumRoot.rotation.x = runtime.currentPitch

      camera.position.y += (runtime.baseCameraY - camera.position.y) * camAlpha
      camera.position.z += (runtime.baseCameraZ - camera.position.z) * camAlpha
      camera.lookAt(0, LOOK_Y, 0)

      renderer.render(scene, camera)
    }

    animate()

    return () => {
      window.cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      canvas.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      runtimeRef.current = null
      disposeObject3D(scene)
      shadowTex.dispose()
      ibl.dispose()
      renderer.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 2. Rebuild Megaphone Squad & Owl Scholar Squad whenever winning sides change
  useEffect(() => {
    const rt = runtimeRef.current
    if (!rt) return

    disposeObject3D(rt.megaphoneLayer)
    rt.megaphoneLayer.clear()
    const mega = createMegaphoneSquad(hypeSide, rt.shadowTex)
    mega.group.position.set(hypeSide === 'bull' ? 2.45 : -2.45, 0.02, 0)
    rt.megaphoneLayer.add(mega.group)
    rt.megaphoneHandle = mega
    rt.hypeSide = hypeSide

    disposeObject3D(rt.owlLayer)
    rt.owlLayer.clear()
    const owls = createOwlScholarSquad(skillSide, rt.shadowTex)
    owls.group.position.set(skillSide === 'bull' ? 2.15 : -2.15, 0.02, 0)
    rt.owlLayer.add(owls.group)
    rt.owlHandle = owls
    rt.skillSide = skillSide
  }, [hypeSide, skillSide])

  // 3. Spring-animate rope, jump Owls in, and pop celebratory Confetti on mode or debate changes!
  useEffect(() => {
    const rt = runtimeRef.current
    if (!rt) return

    rt.mode = mode
    const nextTargetX = ((mode === 'skill' ? skill01 : reach01) - 0.5) * 4.2
    rt.targetRopeX = nextTargetX

    if (mode === 'skill') {
      rt.owlDropOffset = 1.45
      if (verdictFlipped) {
        // Kick off rope from Hype side when switching debates in Skill mode so flip is visually dramatic!
        if (Math.abs(rt.ropeX - nextTargetX) < 0.25) {
          rt.ropeX = (reach01 - 0.5) * 4.2
          rt.ropeVel = 0
        }
        rt.triggerConfetti(nextTargetX)
      }
    }
  }, [mode, reach01, skill01, verdictFlipped, assetSymbol])

  // Graceful non-WebGL fallback stage
  if (!webglReady) {
    const markerPct = Math.min(94, Math.max(6, activeBullPct))
    return (
      <div className="flex h-full min-h-[280px] w-full flex-col justify-between bg-gradient-to-b from-[#E0F2FE] via-[#FFF9F0] to-[#ECFDF5] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setMode('hype')}
              className={`rounded-xl border-2 border-[#182230] border-b-4 px-3 py-1.5 text-xs font-extrabold transition-all active:translate-y-0.5 ${
                mode === 'hype'
                  ? 'bg-[#FEF3C7] text-[#182230]'
                  : 'bg-white text-[#475569] hover:bg-[#FFF9F0]'
              }`}
            >
              1. Follower Hype (Loudest)
            </button>
            <button
              type="button"
              onClick={() => setMode('skill')}
              className={`rounded-xl border-2 border-[#182230] border-b-4 px-3 py-1.5 text-xs font-extrabold transition-all active:translate-y-0.5 ${
                mode === 'skill'
                  ? 'bg-[#10B981] text-white'
                  : 'bg-white text-[#475569] hover:bg-[#FFF9F0]'
              }`}
            >
              2. Proven Track Records (Smartest)
            </button>
          </div>
          {verdictFlipped && (
            <span className="rounded-full border-2 border-[#182230] bg-[#FCD34D] px-2.5 py-0.5 text-[11px] font-extrabold text-[#182230]">
              VERDICT FLIPPED (+{displayDivergencePp.toFixed(1)} pp)
            </span>
          )}
        </div>

        <div className="my-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-extrabold">
            <span className="text-[#E11D48]">BEAR {activeBearPct.toFixed(1)}%</span>
            <span className="text-[#182230]">{assetSymbol} LIVE ROPE</span>
            <span className="text-[#059669]">BULL {activeBullPct.toFixed(1)}%</span>
          </div>
          <div className="relative h-6 overflow-hidden rounded-full border-2 border-[#182230] bg-gradient-to-r from-[#FDA4AF] via-[#FEF3C7] to-[#6EE7B7]">
            <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-[#182230]/40" />
            <div
              className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#182230] bg-[#F59E0B] transition-all duration-500"
              style={{ left: `${markerPct}%` }}
            />
          </div>
        </div>

        <p className="text-xs font-bold text-[#182230]">
          {assetSymbol}: {reachBullPct.toFixed(1)}% Bull by Followers →{' '}
          {skillBullPct.toFixed(1)}% Bull by Proven Winners!
        </p>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className="relative h-full min-h-[280px] w-full select-none overflow-hidden bg-[radial-gradient(circle_at_50%_14%,#E0F2FE_0%,#FFF9F0_55%,#ECFDF5_100%)]"
    >
      {/* Subtle tactile comic dot grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-50"
        style={{
          backgroundImage:
            'radial-gradient(circle, rgba(24,34,48,0.06) 1.2px, transparent 1.2px)',
          backgroundSize: '18px 18px',
        }}
      />

      {/* Live 60fps Three.js Cartoon Tug-of-War Stadium Canvas */}
      <canvas
        ref={canvasRef}
        className={`relative z-10 block h-full w-full touch-none ${
          isGrabbing ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        aria-label={`Interactive 3D Cartoon Tug-of-War Stadium for ${assetSymbol}`}
      />

      {/* Top In-Stage Tactile Mode Toggle Buttons */}
      <div className="absolute top-2.5 right-2.5 left-2.5 z-20 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMode('hype')}
            className={`cursor-pointer rounded-xl border-2 border-[#182230] border-b-4 px-2.5 py-1 text-[11px] font-extrabold transition-all active:translate-y-0.5 sm:px-3 sm:text-xs ${
              mode === 'hype'
                ? 'bg-[#F59E0B] text-[#182230] shadow-[2px_2px_0_#182230]'
                : 'bg-[#FFF9F0]/95 text-[#475569] hover:bg-white'
            }`}
          >
            1. Follower Hype (Loudest)
          </button>
          <button
            type="button"
            onClick={() => setMode('skill')}
            className={`cursor-pointer rounded-xl border-2 border-[#182230] border-b-4 px-2.5 py-1 text-[11px] font-extrabold transition-all active:translate-y-0.5 sm:px-3 sm:text-xs ${
              mode === 'skill'
                ? 'bg-[#10B981] text-white shadow-[2px_2px_0_#182230]'
                : 'bg-[#FFF9F0]/95 text-[#475569] hover:bg-white'
            }`}
          >
            2. Proven Track Records (Smartest)
          </button>
        </div>

        {verdictFlipped && (
          <span
            className={`pointer-events-none inline-flex items-center gap-1 rounded-full border-2 border-[#182230] px-2.5 py-0.5 text-[11px] font-extrabold shadow-[2px_2px_0_#182230] transition-colors ${
              mode === 'skill'
                ? 'bg-[#FCD34D] text-[#182230]'
                : 'bg-white/95 text-[#475569]'
            }`}
          >
            <span>VERDICT FLIPPED</span>
            <span className="font-mono">+{displayDivergencePp.toFixed(0)}pp</span>
          </span>
        )}
      </div>

      {/* Mid-Stage Floating Team Readout Pills: BEAR (Left) | LIVE ROPE (Center) | BULL (Right) */}
      <div className="pointer-events-none absolute top-[54px] right-3 left-3 z-20 flex items-center justify-between gap-2 sm:top-[56px]">
        <div className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#182230] bg-[#FFF1F2]/95 px-2.5 py-0.5 shadow-[2px_2px_0_#182230]">
          <span className="h-2.5 w-2.5 rounded-full border border-[#182230] bg-[#F43F5E]" />
          <span className="text-[11px] font-extrabold text-[#BE123C]">BEAR</span>
          <span className="font-mono text-[11px] font-black text-[#182230]">
            {activeBearPct.toFixed(1)}%
          </span>
        </div>

        <div className="hidden items-center gap-1.5 rounded-full border-2 border-[#182230] bg-[#FEF3C7]/95 px-2.5 py-0.5 shadow-[2px_2px_0_#182230] sm:inline-flex">
          <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
          <span className="text-[10px] font-extrabold tracking-wide text-[#182230]">
            {assetSymbol} · LIVE ROPE
          </span>
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#182230] bg-[#ECFDF5]/95 px-2.5 py-0.5 shadow-[2px_2px_0_#182230]">
          <span className="font-mono text-[11px] font-black text-[#182230]">
            {activeBullPct.toFixed(1)}%
          </span>
          <span className="text-[11px] font-extrabold text-[#047857]">BULL</span>
          <span className="h-2.5 w-2.5 rounded-full border border-[#182230] bg-[#10B981]" />
        </div>
      </div>

      {/* Bottom Floating Readout Pill showing Exact Follower vs Proven-Winner Shift */}
      <div className="pointer-events-none absolute right-2.5 bottom-2.5 left-2.5 z-20 flex flex-wrap items-center justify-between gap-2">
        <div className="max-w-full rounded-xl border-2 border-[#182230] bg-[#FFF9F0]/95 px-3 py-1 shadow-[2px_2px_0_#182230]">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-extrabold text-[#182230]">
            <span className="rounded bg-[#182230] px-1.5 py-0.5 font-mono text-[10px] text-[#FFF9F0]">
              {assetSymbol}
            </span>
            <span className="font-mono text-[#D97706]">{reachBullPct.toFixed(1)}% Bull</span>
            <span className="text-[#475569]">by Followers</span>
            <span className="text-[#182230]">→</span>
            <span className="font-mono text-[#059669]">{skillBullPct.toFixed(1)}% Bull</span>
            <span className="text-[#475569]">by Proven Winners</span>
          </div>
          {crux && (
            <div className="mt-0.5 max-w-[560px] truncate text-[10px] font-semibold text-[#475569]">
              Debate: {crux}
            </div>
          )}
        </div>

        <span className="hidden rounded-full border-2 border-[#182230] bg-white/92 px-2.5 py-0.5 text-[10px] font-bold text-[#182230] shadow-[2px_2px_0_#182230] md:inline-block">
          Click buttons above to pull rope · Drag to tilt
        </span>
      </div>
    </div>
  )
}
