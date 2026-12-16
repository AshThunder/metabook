'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import {
  TOY_PALETTE,
  addToyStudioLights,
  createClayMaterial,
  createContactShadowTexture,
  createStudioIBL,
  createVinylMaterial,
  createWoodTableTexture,
  disposeObject3D,
  isWebGLAvailable,
  setupToyRenderer,
} from './toyMaterials'
import {
  type AssetLegInput,
  type AssetTokenHandle,
  type MarketRegimeKind,
  type TraderFigurineHandle,
  type TraderFigurineInput,
  type WeatherCompanionHandle,
  createAssetToken,
  createHedgeShieldBarrier,
  createMarketWeatherCompanion,
  createMiniDeskProps,
  createRoundedPlinthGeometry,
  createTraderFigurine,
} from './toyPrimitives'

export interface TradingDesk3DProps {
  regime: 'trending_bull' | 'trending_bear' | 'high_vol_chop' | 'low_vol_range'
  regimeLabel: string
  traders: Array<{
    traderId: number
    name: string
    netDirection: 'long' | 'short' | 'neutral'
    winRatePct: number | null
    archetype: string
    openCount: number
  }> // up to 5 Dream Team members
  topLegs: Array<{
    assetId: number
    symbol: string
    assetClass: string
    weight: number // signed (-1..1)
    direction: 'long' | 'short'
  }> // top 6 active portfolio legs
  factorHedgeEnabled: boolean
  onSelectAsset?: (assetId: number) => void
  onSelectTrader?: (traderId: number) => void
}

interface HoverTooltipState {
  kind: 'trader' | 'asset'
  title: string
  subtitle: string
  accent: 'emerald' | 'coral' | 'gold'
  xPct: number
  yPct: number
}

interface SceneRuntime {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  dioramaRoot: THREE.Group
  tradersLayer: THREE.Group
  assetsLayer: THREE.Group
  weatherLayer: THREE.Group
  hedgeLayer: THREE.Group
  shadowTex: THREE.CanvasTexture
  traderHandles: TraderFigurineHandle[]
  assetHandles: AssetTokenHandle[]
  weatherHandle: WeatherCompanionHandle | null
  hedgeHandle: { group: THREE.Group; update: (t: number) => void } | null
  hitTargets: THREE.Object3D[]
  hoveredTarget: { kind: 'trader' | 'asset'; index: number } | null
  clickPulse: { kind: 'trader' | 'asset'; index: number; timer: number } | null
  targetYaw: number
  targetPitch: number
  currentYaw: number
  currentPitch: number
  isDragging: boolean
  didDrag: boolean
  dragStartX: number
  dragStartY: number
  baseCameraZ: number
  baseCameraY: number
}

function formatWeightPct(weight: number): string {
  const abs = Math.abs(weight)
  const pct = abs <= 1.0001 ? abs * 100 : abs
  return `${pct.toFixed(1)}%`
}

const REGIME_EMOJI_BADGE: Record<
  MarketRegimeKind,
  { bg: string; dot: string; shortTag: string }
> = {
  trending_bull: { bg: 'bg-[#FEF3C7]', dot: 'bg-[#F59E0B]', shortTag: 'Sunny Bull' },
  trending_bear: { bg: 'bg-[#E0F2FE]', dot: 'bg-[#0EA5E9]', shortTag: 'Stormy Bear' },
  high_vol_chop: { bg: 'bg-[#CCFBF1]', dot: 'bg-[#14B8A6]', shortTag: 'Choppy Waves' },
  low_vol_range: { bg: 'bg-[#FFF1F2]', dot: 'bg-[#FB7185]', shortTag: 'Calm Clouds' },
}

export function TradingDesk3D({
  regime,
  regimeLabel,
  traders,
  topLegs,
  factorHedgeEnabled,
  onSelectAsset,
  onSelectTrader,
}: TradingDesk3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const runtimeRef = useRef<SceneRuntime | null>(null)

  const onSelectAssetRef = useRef(onSelectAsset)
  const onSelectTraderRef = useRef(onSelectTrader)
  onSelectAssetRef.current = onSelectAsset
  onSelectTraderRef.current = onSelectTrader

  const [webglReady, setWebglReady] = useState<boolean>(true)
  const [tooltip, setTooltip] = useState<HoverTooltipState | null>(null)
  const [isCursorPointer, setIsCursorPointer] = useState<boolean>(false)
  const [isGrabbing, setIsGrabbing] = useState<boolean>(false)

  const visibleTraders = useMemo(() => traders.slice(0, 5), [traders])
  const visibleLegs = useMemo(() => topLegs.slice(0, 6), [topLegs])

  // Key signatures for clean incremental rebuilds without tearing down WebGLRenderer
  const tradersSig = useMemo(
    () =>
      visibleTraders
        .map(
          (t) =>
            `${t.traderId}|${t.name}|${t.netDirection}|${t.winRatePct ?? 'n'}|${t.openCount}|${t.archetype}`,
        )
        .join(';;'),
    [visibleTraders],
  )

  const legsSig = useMemo(
    () =>
      visibleLegs
        .map((l) => `${l.assetId}|${l.symbol}|${l.assetClass}|${l.weight.toFixed(4)}|${l.direction}`)
        .join(';;'),
    [visibleLegs],
  )

  // 1. Mount & run Three.js Renderer + Studio Diorama Tabletop once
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
    scene.environmentIntensity = 0.58

    addToyStudioLights(scene)

    const rect = container.getBoundingClientRect()
    const aspect = Math.max(0.8, rect.width / Math.max(1, rect.height))
    const camera = new THREE.PerspectiveCamera(34, aspect, 0.1, 60)

    const LOOK_Y = 0.42
    const LOOK_Z = 0.08
    const computeCamFrame = (w: number, h: number) => {
      const a = Math.max(0.65, w / Math.max(1, h))
      camera.aspect = a
      camera.updateProjectionMatrix()
      const tanHalfV = Math.tan(THREE.MathUtils.degToRad(34 / 2))
      const requiredHalfW = 4.95 // full 7.95 plinth + outer tokens + hedge shield + side margin
      const requiredHalfH = 2.48 // full diorama height + floating weather companion
      const dist = Math.max(requiredHalfW / (tanHalfV * a), requiredHalfH / tanHalfV)
      const elev = THREE.MathUtils.degToRad(31.5)
      return {
        y: LOOK_Y + dist * Math.sin(elev),
        z: LOOK_Z + dist * Math.cos(elev),
      }
    }

    const initCam = computeCamFrame(rect.width || 640, rect.height || 340)
    camera.position.set(0, initCam.y, initCam.z)
    camera.lookAt(0, LOOK_Y, LOOK_Z)

    const dioramaRoot = new THREE.Group()
    scene.add(dioramaRoot)

    // --- 3D Toy Diorama Plinth (Beveled Rounded Wooden/Cream Tabletop + Subtle Pastel Pads) ---
    const woodTex = createWoodTableTexture()
    const woodMat = createClayMaterial(0xffffff, {
      map: woodTex,
      roughness: 0.48,
      metalness: 0.02,
    })
    const outlineMat = createClayMaterial(TOY_PALETTE.ink, { roughness: 0.55 })
    const skirtMat = createClayMaterial(TOY_PALETTE.warmWoodEdge, { roughness: 0.52 })

    // Lower dark-navy toy base rim for unmistakable comic outline silhouette
    const deskOutline = new THREE.Mesh(
      createRoundedPlinthGeometry(7.95, 4.35, 0.16, 0.76, 0.08),
      outlineMat,
    )
    deskOutline.position.y = -0.58
    deskOutline.receiveShadow = true
    dioramaRoot.add(deskOutline)

    // Warm caramel wood underside body
    const deskUnder = new THREE.Mesh(
      createRoundedPlinthGeometry(7.72, 4.12, 0.24, 0.70, 0.08),
      skirtMat,
    )
    deskUnder.position.y = -0.44
    deskUnder.castShadow = true
    deskUnder.receiveShadow = true
    dioramaRoot.add(deskUnder)

    // Sunlit bevelled warm cream/maple tabletop (top surface cleanly at y = 0.0)
    const deskTop = new THREE.Mesh(
      createRoundedPlinthGeometry(7.54, 3.94, 0.18, 0.64, 0.08),
      woodMat,
    )
    deskTop.position.y = -0.34
    deskTop.castShadow = true
    deskTop.receiveShadow = true
    dioramaRoot.add(deskTop)

    // Raised butter-cream back dais (lifts Dream Team cleanly above front asset tokens!)
    const backPad = new THREE.Mesh(
      createRoundedPlinthGeometry(6.55, 1.48, 0.085, 0.36, 0.018),
      createClayMaterial(0xfef3c7, { roughness: 0.62 }),
    )
    backPad.position.set(0, 0.0, -0.92)
    backPad.castShadow = true
    backPad.receiveShadow = true
    dioramaRoot.add(backPad)

    // Sleek front sky-blue showcase ledge for clickable asset tokens
    const frontPad = new THREE.Mesh(
      createRoundedPlinthGeometry(6.82, 1.24, 0.018, 0.32, 0.012),
      createClayMaterial(0xe0f2fe, { roughness: 0.58 }),
    )
    frontPad.position.set(0, 0.0, 1.08)
    frontPad.receiveShadow = true
    dioramaRoot.add(frontPad)

    // Subtle toy rubber feet under plinth corners
    const footMat = createVinylMaterial(TOY_PALETTE.ink, { roughness: 0.4 })
    const footGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.14, 16)
    for (const [fx, fz] of [
      [-3.1, -1.45],
      [3.1, -1.45],
      [-3.1, 1.45],
      [3.1, 1.45],
    ]) {
      const foot = new THREE.Mesh(footGeo, footMat)
      foot.position.set(fx, -0.62, fz)
      dioramaRoot.add(foot)
    }

    // Miniature charming candlestick toy prop perched cleanly on back-right corner of the dais
    const miniProps = createMiniDeskProps()
    miniProps.position.set(3.02, 0.124, -1.36)
    miniProps.rotation.y = -0.35
    miniProps.scale.setScalar(0.78)
    dioramaRoot.add(miniProps)

    // Dynamic layers
    const tradersLayer = new THREE.Group()
    const assetsLayer = new THREE.Group()
    const weatherLayer = new THREE.Group()
    const hedgeLayer = new THREE.Group()
    weatherLayer.position.set(-3.08, 2.02, -0.72)
    dioramaRoot.add(tradersLayer, assetsLayer, weatherLayer, hedgeLayer)

    const shadowTex = createContactShadowTexture()

    const runtime: SceneRuntime = {
      renderer,
      scene,
      camera,
      dioramaRoot,
      tradersLayer,
      assetsLayer,
      weatherLayer,
      hedgeLayer,
      shadowTex,
      traderHandles: [],
      assetHandles: [],
      weatherHandle: null,
      hedgeHandle: null,
      hitTargets: [],
      hoveredTarget: null,
      clickPulse: null,
      targetYaw: 0,
      targetPitch: 0,
      currentYaw: 0,
      currentPitch: 0,
      isDragging: false,
      didDrag: false,
      dragStartX: 0,
      dragStartY: 0,
      baseCameraZ: initCam.z,
      baseCameraY: initCam.y,
    }
    runtimeRef.current = runtime

    // --- Raycasting & Pointer Drag/Click Interactions ---
    const raycaster = new THREE.Raycaster()
    const pointerNdc = new THREE.Vector2()
    const projVec = new THREE.Vector3()

    const updateTooltipFromHit = (hitKind: 'trader' | 'asset', hitIdx: number) => {
      if (hitKind === 'trader') {
        const handle = runtime.traderHandles[hitIdx]
        if (!handle) return
        handle.group.getWorldPosition(projVec)
        projVec.y += 1.62
        projVec.project(camera)
        const xPct = Math.min(82, Math.max(18, (projVec.x * 0.5 + 0.5) * 100))
        const yPct = Math.min(76, Math.max(12, (-projVec.y * 0.5 + 0.5) * 100))
        const dirText =
          handle.trader.netDirection === 'long'
            ? 'LONG'
            : handle.trader.netDirection === 'short'
              ? 'SHORT'
              : 'NEUTRAL'
        const winText =
          handle.trader.winRatePct !== null
            ? `${Math.round(handle.trader.winRatePct)}% Win Rate`
            : `${handle.trader.openCount} Active Calls`
        setTooltip({
          kind: 'trader',
          title: `${handle.trader.name} · ${dirText} · ${winText}`,
          subtitle: 'Click to inspect trader in Dream Team',
          accent:
            handle.trader.netDirection === 'long'
              ? 'emerald'
              : handle.trader.netDirection === 'short'
                ? 'coral'
                : 'gold',
          xPct,
          yPct,
        })
      } else {
        const handle = runtime.assetHandles[hitIdx]
        if (!handle) return
        handle.group.getWorldPosition(projVec)
        projVec.y += 1.25
        projVec.project(camera)
        const xPct = Math.min(82, Math.max(18, (projVec.x * 0.5 + 0.5) * 100))
        const yPct = Math.min(78, Math.max(14, (-projVec.y * 0.5 + 0.5) * 100))
        const verb = handle.leg.direction === 'long' ? 'BUY' : 'SHORT'
        setTooltip({
          kind: 'asset',
          title: `${handle.leg.symbol} · ${verb} ${formatWeightPct(handle.leg.weight)}`,
          subtitle: 'Click to view trade breakdown',
          accent: handle.leg.direction === 'long' ? 'emerald' : 'coral',
          xPct,
          yPct,
        })
      }
    }

    const pickHit = (clientX: number, clientY: number) => {
      const box = canvas.getBoundingClientRect()
      if (box.width <= 0 || box.height <= 0) return null
      pointerNdc.x = ((clientX - box.left) / box.width) * 2 - 1
      pointerNdc.y = -((clientY - box.top) / box.height) * 2 + 1
      raycaster.setFromCamera(pointerNdc, camera)
      const hits = raycaster.intersectObjects(runtime.hitTargets, false)
      if (hits.length === 0) return null
      const ud = hits[0].object.userData as {
        kind?: 'trader' | 'asset'
        index?: number
        traderId?: number
        assetId?: number
      }
      if (!ud.kind || typeof ud.index !== 'number') return null
      return ud as {
        kind: 'trader' | 'asset'
        index: number
        traderId?: number
        assetId?: number
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      runtime.isDragging = true
      runtime.didDrag = false
      runtime.dragStartX = e.clientX
      runtime.dragStartY = e.clientY
      canvas.setPointerCapture?.(e.pointerId)
    }

    const onPointerMove = (e: PointerEvent) => {
      if (runtime.isDragging) {
        const dx = e.clientX - runtime.dragStartX
        const dy = e.clientY - runtime.dragStartY
        if (Math.hypot(dx, dy) > 6) {
          runtime.didDrag = true
          setIsGrabbing(true)
          setTooltip(null)
        }
        if (runtime.didDrag) {
          runtime.targetYaw = Math.max(-0.48, Math.min(0.48, dx * 0.0055))
          runtime.targetPitch = Math.max(-0.18, Math.min(0.22, dy * 0.0035))
        }
        return
      }

      const hit = pickHit(e.clientX, e.clientY)
      if (hit) {
        const changed =
          !runtime.hoveredTarget ||
          runtime.hoveredTarget.kind !== hit.kind ||
          runtime.hoveredTarget.index !== hit.index
        runtime.hoveredTarget = { kind: hit.kind, index: hit.index }
        setIsCursorPointer(true)
        if (changed) {
          updateTooltipFromHit(hit.kind, hit.index)
        }
      } else if (runtime.hoveredTarget) {
        runtime.hoveredTarget = null
        setIsCursorPointer(false)
        setTooltip(null)
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      const wasClick = runtime.isDragging && !runtime.didDrag
      runtime.isDragging = false
      runtime.didDrag = false
      runtime.targetYaw = 0
      runtime.targetPitch = 0
      setIsGrabbing(false)

      if (wasClick) {
        const hit = pickHit(e.clientX, e.clientY)
        if (hit) {
          runtime.clickPulse = { kind: hit.kind, index: hit.index, timer: 1.0 }
          if (hit.kind === 'trader' && typeof hit.traderId === 'number') {
            onSelectTraderRef.current?.(hit.traderId)
          } else if (hit.kind === 'asset' && typeof hit.assetId === 'number') {
            onSelectAssetRef.current?.(hit.assetId)
          }
        }
      }
    }

    const onPointerLeave = () => {
      if (!runtime.isDragging) {
        runtime.hoveredTarget = null
        setIsCursorPointer(false)
        setTooltip(null)
      }
    }

    canvas.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointerleave', onPointerLeave)

    // --- ResizeObserver ---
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

    // --- 60fps Animation Loop ---
    let rafId = 0
    const clock = new THREE.Clock()

    const animate = () => {
      rafId = window.requestAnimationFrame(animate)
      const dt = Math.min(0.05, clock.getDelta())
      const t = clock.elapsedTime

      // Smooth spring orbit/tilt return
      const springRate = runtime.isDragging ? 11 : 5.2
      const alpha = 1 - Math.exp(-springRate * dt)
      runtime.currentYaw += (runtime.targetYaw - runtime.currentYaw) * alpha
      runtime.currentPitch += (runtime.targetPitch - runtime.currentPitch) * alpha

      dioramaRoot.rotation.y = runtime.currentYaw + Math.sin(t * 0.45) * 0.025
      dioramaRoot.rotation.x = runtime.currentPitch

      camera.position.y += (runtime.baseCameraY - camera.position.y) * alpha
      camera.position.z += (runtime.baseCameraZ - camera.position.z) * alpha
      camera.lookAt(0, LOOK_Y, LOOK_Z)

      // Decay click bounce pulse
      if (runtime.clickPulse) {
        runtime.clickPulse.timer = Math.max(0, runtime.clickPulse.timer - dt * 2.8)
        if (runtime.clickPulse.timer <= 0) {
          runtime.clickPulse = null
        }
      }

      // Animate Dream-Team 3D figurines
      runtime.traderHandles.forEach((h, idx) => {
        const isHovered =
          runtime.hoveredTarget?.kind === 'trader' && runtime.hoveredTarget.index === idx
        const targetHover = isHovered ? 1 : 0
        h.hoverAmount += (targetHover - h.hoverAmount) * (1 - Math.exp(-12 * dt))

        const clickPop =
          runtime.clickPulse?.kind === 'trader' && runtime.clickPulse.index === idx
            ? Math.sin(runtime.clickPulse.timer * Math.PI) * 0.34
            : 0

        const bob = Math.sin(t * 2.4 + h.phase) * 0.045
        const hoverLift = h.hoverAmount * 0.14 + clickPop
        const scale = 1 + h.hoverAmount * 0.14 + clickPop * 0.22

        h.bodyPivot.position.y = Math.max(0, bob + hoverLift)
        h.bodyPivot.scale.setScalar(scale)
        h.headGroup.rotation.z = Math.sin(t * 1.9 + h.phase) * 0.065
        h.headGroup.rotation.y = Math.sin(t * 1.1 + h.phase * 1.3) * 0.12
        h.leftArm.rotation.x = Math.sin(t * 2.4 + h.phase) * 0.14
        h.rightArm.rotation.x = -Math.sin(t * 2.4 + h.phase) * 0.16 - h.hoverAmount * 0.32
        h.propGroup.rotation.z = Math.sin(t * 4.2 + h.phase) * 0.08
        h.ringMat.opacity = 0.24 + h.hoverAmount * 0.62
      })

      // Animate front 3D Asset Tokens
      runtime.assetHandles.forEach((a, idx) => {
        const isHovered =
          runtime.hoveredTarget?.kind === 'asset' && runtime.hoveredTarget.index === idx
        const targetHover = isHovered ? 1 : 0
        a.hoverAmount += (targetHover - a.hoverAmount) * (1 - Math.exp(-12 * dt))

        const clickPop =
          runtime.clickPulse?.kind === 'asset' && runtime.clickPulse.index === idx
            ? Math.sin(runtime.clickPulse.timer * Math.PI) * 0.28
            : 0

        a.sculpture.position.y =
          0.19 + Math.sin(t * 2.1 + a.phase) * 0.025 + a.hoverAmount * 0.11 + clickPop
        a.sculpture.rotation.y = Math.sin(t * 0.9 + a.phase) * 0.12 + a.hoverAmount * 0.32
        a.group.scale.setScalar(1 + a.hoverAmount * 0.12 + clickPop * 0.15)
        a.ringMat.opacity = 0.20 + a.hoverAmount * 0.65
      })

      // Animate Weather Companion & Factor Hedge Shield
      runtime.weatherHandle?.update(t)
      runtime.hedgeHandle?.update(t)

      renderer.render(scene, camera)
    }

    animate()

    return () => {
      window.cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      canvas.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      canvas.removeEventListener('pointerleave', onPointerLeave)
      runtimeRef.current = null
      disposeObject3D(scene)
      shadowTex.dispose()
      ibl.dispose()
      renderer.dispose()
    }
  }, [])

  // 2. Sync Dream Team 3D Figurines whenever `traders` change
  useEffect(() => {
    const rt = runtimeRef.current
    if (!rt) return

    disposeObject3D(rt.tradersLayer)
    rt.tradersLayer.clear()
    rt.traderHandles = []

    const list: TraderFigurineInput[] = visibleTraders
    const count = list.length
    const span = count <= 1 ? 0 : Math.min(5.2, (count - 1) * 1.28)

    list.forEach((trader, i) => {
      const handle = createTraderFigurine(trader, i, rt.shadowTex)
      const u = count <= 1 ? 0 : i / (count - 1) - 0.5
      const x = u * span
      const z = -0.96 + Math.abs(u) * 0.28
      handle.group.position.set(x, 0.124, z)
      handle.group.rotation.y = -u * 0.22 // gently turned inward toward camera
      handle.basePos.copy(handle.group.position)
      rt.tradersLayer.add(handle.group)
      rt.traderHandles.push(handle)
    })

    rt.hitTargets = [
      ...rt.traderHandles.map((h) => h.hitbox),
      ...rt.assetHandles.map((h) => h.hitbox),
    ]
    rt.hoveredTarget = null
    setTooltip(null)
  }, [tradersSig, visibleTraders])

  // 3. Sync Front Showcase 3D Asset Tokens whenever `topLegs` change
  useEffect(() => {
    const rt = runtimeRef.current
    if (!rt) return

    disposeObject3D(rt.assetsLayer)
    rt.assetsLayer.clear()
    rt.assetHandles = []

    const legs: AssetLegInput[] = visibleLegs
    const count = legs.length
    const maxW = legs.reduce((m, l) => Math.max(m, Math.abs(l.weight)), 0.01)
    const span = count <= 1 ? 0 : Math.min(5.6, (count - 1) * 1.12)

    legs.forEach((leg, i) => {
      const handle = createAssetToken(leg, i, maxW, rt.shadowTex)
      const u = count <= 1 ? 0 : i / (count - 1) - 0.5
      const x = u * span
      const z = 1.14 - Math.abs(u) * 0.14
      handle.group.position.set(x, 0.04, z)
      handle.group.rotation.y = -u * 0.14
      handle.basePos.copy(handle.group.position)
      rt.assetsLayer.add(handle.group)
      rt.assetHandles.push(handle)
    })

    rt.hitTargets = [
      ...rt.traderHandles.map((h) => h.hitbox),
      ...rt.assetHandles.map((h) => h.hitbox),
    ]
    rt.hoveredTarget = null
    setTooltip(null)
  }, [legsSig, visibleLegs])

  // 4. Sync Market Weather Companion whenever `regime` changes
  useEffect(() => {
    const rt = runtimeRef.current
    if (!rt) return

    disposeObject3D(rt.weatherLayer)
    rt.weatherLayer.clear()
    const weather = createMarketWeatherCompanion(regime)
    rt.weatherLayer.add(weather.group)
    rt.weatherHandle = weather
  }, [regime])

  // 5. Sync Factor Hedge Orbital Shield whenever `factorHedgeEnabled` toggles
  useEffect(() => {
    const rt = runtimeRef.current
    if (!rt) return

    disposeObject3D(rt.hedgeLayer)
    rt.hedgeLayer.clear()
    rt.hedgeHandle = null

    if (factorHedgeEnabled) {
      const barrier = createHedgeShieldBarrier()
      rt.hedgeLayer.add(barrier.group)
      rt.hedgeHandle = barrier
    }
  }, [factorHedgeEnabled])

  const regimeBadge = REGIME_EMOJI_BADGE[regime] ?? REGIME_EMOJI_BADGE.low_vol_range

  // Graceful non-WebGL fallback stage preserving 100% click interactivity & warm toy-box charm
  if (!webglReady) {
    return (
      <div className="relative flex h-full min-h-[280px] w-full flex-col justify-between overflow-hidden bg-gradient-to-b from-[#E0F2FE] via-[#FFF9F0] to-[#FEF3C7] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#182230] bg-[#FFF9F0] px-3 py-1 text-xs font-extrabold text-[#182230] shadow-[2px_2px_0_#182230]">
            <span className={`h-2.5 w-2.5 rounded-full ${regimeBadge.dot}`} />
            {regimeLabel}
          </span>
          {factorHedgeEnabled && (
            <span className="inline-flex items-center gap-1 rounded-full border-2 border-[#182230] bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-bold text-[#059669]">
              Market Swing Shield ON
            </span>
          )}
        </div>

        <div className="my-3 space-y-2.5">
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#475569]">
            Dream Team ({visibleTraders.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {visibleTraders.map((t) => (
              <button
                key={t.traderId}
                type="button"
                onClick={() => onSelectTrader?.(t.traderId)}
                className="rounded-xl border-2 border-[#182230] border-b-4 bg-white px-3 py-1.5 text-xs font-bold text-[#182230] transition-transform active:translate-y-0.5"
              >
                {t.name}{' '}
                <span
                  className={
                    t.netDirection === 'long'
                      ? 'text-[#059669]'
                      : t.netDirection === 'short'
                        ? 'text-[#E11D48]'
                        : 'text-[#D97706]'
                  }
                >
                  ({t.netDirection.toUpperCase()})
                </span>
              </button>
            ))}
          </div>

          <div className="pt-1 text-[11px] font-extrabold uppercase tracking-wide text-[#475569]">
            Top Portfolio Blocks ({visibleLegs.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {visibleLegs.map((l) => (
              <button
                key={l.assetId}
                type="button"
                onClick={() => onSelectAsset?.(l.assetId)}
                className={`rounded-xl border-2 border-[#182230] border-b-4 px-3 py-1.5 text-xs font-extrabold transition-transform active:translate-y-0.5 ${
                  l.direction === 'long'
                    ? 'bg-[#ECFDF5] text-[#047857]'
                    : 'bg-[#FFF1F2] text-[#BE123C]'
                }`}
              >
                {l.symbol} · {l.direction === 'long' ? 'BUY' : 'SHORT'} {formatWeightPct(l.weight)}
              </button>
            ))}
          </div>
        </div>

        <div className="text-[11px] font-semibold text-[#475569]">
          3D canvas unavailable in this browser — interactive cards active.
        </div>
      </div>
    )
  }

  return (
    <div
      ref={containerRef}
      className="relative h-full min-h-[280px] w-full select-none overflow-hidden bg-[radial-gradient(circle_at_22%_18%,#FEF9C3_0%,#E0F2FE_44%,#FFF9F0_100%)]"
    >
      {/* Subtle decorative sky clouds in CSS backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            'radial-gradient(circle, rgba(24,34,48,0.06) 1.2px, transparent 1.2px)',
          backgroundSize: '18px 18px',
        }}
      />

      {/* Live 60fps Three.js Canvas */}
      <canvas
        ref={canvasRef}
        className={`relative z-10 block h-full w-full touch-none ${
          isGrabbing ? 'cursor-grabbing' : isCursorPointer ? 'cursor-pointer' : 'cursor-grab'
        }`}
        aria-label="Interactive 3D Cartoon Trading Desk Diorama"
      />

      {/* Top-Left Market Weather Regime Pill */}
      <div className="pointer-events-none absolute top-2.5 left-2.5 z-20 flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border-2 border-[#182230] ${regimeBadge.bg} px-2.5 py-0.5 text-[11px] font-extrabold text-[#182230] shadow-[2px_2px_0_#182230]`}
        >
          <span className={`h-2 w-2 rounded-full ${regimeBadge.dot}`} />
          <span>{regimeLabel || regimeBadge.shortTag}</span>
        </span>

        {factorHedgeEnabled && (
          <span className="inline-flex items-center gap-1 rounded-full border-2 border-[#182230] bg-[#ECFDF5] px-2.5 py-0.5 text-[10px] font-extrabold text-[#047857] shadow-[2px_2px_0_#182230]">
            <span className="h-2 w-2 rounded-full bg-[#10B981]" />
            Hedge Shield ON
          </span>
        )}
      </div>

      {/* Crisp Comic-Outlined Floating Hover Tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-full transition-all duration-100"
          style={{
            left: `${tooltip.xPct}%`,
            top: `${tooltip.yPct}%`,
          }}
        >
          <div className="max-w-[270px] rounded-xl border-2 border-[#182230] bg-[#FFF9F0] px-3 py-1.5 shadow-[3px_3px_0_#182230]">
            <div className="flex items-center gap-1.5">
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full border border-[#182230] ${
                  tooltip.accent === 'emerald'
                    ? 'bg-[#10B981]'
                    : tooltip.accent === 'coral'
                      ? 'bg-[#F43F5E]'
                      : 'bg-[#F59E0B]'
                }`}
              />
              <span className="truncate text-xs font-extrabold text-[#182230]">
                {tooltip.title}
              </span>
            </div>
            <div className="mt-0.5 text-[10px] font-semibold text-[#475569]">
              {tooltip.subtitle}
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Left Interactive Legend Hint */}
      <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-20">
        <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#182230] bg-white/92 px-2.5 py-0.5 text-[10px] font-bold text-[#182230] shadow-[2px_2px_0_#182230]">
          Drag to tilt · Click any character or asset block
        </span>
      </div>
    </div>
  )
}
