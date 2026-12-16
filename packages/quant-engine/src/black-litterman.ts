import type {
  AssetDiscovery,
  MetabookDataset,
  ResolvedAssetClass,
  TraderDirection,
} from '@metabook/centaur-client'
import {
  clamp,
  dotProduct,
  ledoitWolfShrinkageCovariance,
  matAdd,
  matInverse,
  matMul,
  matScale,
  matTranspose,
  matVecMul,
  matZeros,
  quadraticForm,
  round,
} from './math.js'
import type {
  AlphaDecayAnalysisResult,
  BayesianAnalysisResult,
  BlackLittermanPortfolioResult,
  CrowdingAnalysisResult,
  FactorDecomposition,
  FactorHedgeLeg,
  PortfolioContributor,
  PortfolioLeg,
  ResolvedMetabookConfig,
  SuperteamAnalysisResult,
} from './types.js'

const IR_SCALE = 0.85
const DUST_WEIGHT_THRESHOLD = 0.012
const FACTOR_HEDGE_NEUTRALIZATION = 0.85
const MAX_BL_UNIVERSE_ASSETS = 30

function countDistinctReturnSteps(rets: readonly number[]): number {
  const seen = new Set<number>()
  for (const r of rets) {
    if (Math.abs(r) > 1e-6) {
      seen.add(Math.round(r * 10_000))
    }
  }
  return seen.size
}

/**
 * Ensures strictly symmetric PSD Barra-style factor covariance structure ONLY for assets
 * whose live series lacks true daily volatility variation (e.g. TradFi stocks reconstructed
 * from 2-3 Centaur event timestamps when no live equity candle feed is present).
 * Never alters assets with real daily OHLCV variance (Replay Snapshot or live Hyperliquid crypto).
 */
function blendStructuralFactorCovarianceIfSparse(
  sigma: number[][],
  dailyReturns: readonly (readonly number[])[],
  universeAssetIds: readonly number[],
  assetById: ReadonlyMap<number, AssetDiscovery>,
  btcIdx: number,
  eqIdx: number,
): number[][] {
  const n = sigma.length
  if (n < 2) return sigma

  // Check if any non-benchmark asset has sparse/piecewise-linear return history (< 8 distinct daily moves)
  const isSparse = dailyReturns.map((rets) => countDistinctReturnSteps(rets) < 8)
  const anySparse = isSparse.some(Boolean)
  if (!anySparse) return sigma

  const vols = sigma.map((row, i) => Math.sqrt(Math.max(0.01, row[i]!)))
  const btcVol = btcIdx >= 0 ? vols[btcIdx]! : 0.45
  const eqVol = eqIdx >= 0 ? vols[eqIdx]! : 0.18

  // Build rank-2 structural factor covariance B * F * B^T + D (guaranteed strictly symmetric PSD!)
  const factorLoadings: Array<[number, number]> = universeAssetIds.map((id, i) => {
    const cls = assetById.get(id)?.resolvedAssetClass ?? 'other'
    if (i === btcIdx) return [1.0, 0.0]
    if (i === eqIdx) return [0.0, 1.0]
    if (cls === 'crypto') return [0.72 * (vols[i]! / btcVol), 0.1 * (vols[i]! / eqVol)]
    if (cls === 'stocks' || cls === 'indices') {
      return [0.08 * (vols[i]! / btcVol), 0.68 * (vols[i]! / eqVol)]
    }
    if (cls === 'commodities') return [0.12 * (vols[i]! / btcVol), 0.15 * (vols[i]! / eqVol)]
    return [0.0, 0.0]
  })

  const F00 = btcVol * btcVol
  const F11 = eqVol * eqVol
  const F01 =
    btcIdx >= 0 && eqIdx >= 0
      ? clamp(sigma[btcIdx]![eqIdx]!, -0.4 * btcVol * eqVol, 0.4 * btcVol * eqVol)
      : 0.15 * btcVol * eqVol

  const structCov = matZeros(n, n)
  for (let i = 0; i < n; i++) {
    const [b0i, b1i] = factorLoadings[i]!
    for (let j = i; j < n; j++) {
      const [b0j, b1j] = factorLoadings[j]!
      const fac =
        b0i * b0j * F00 + (b0i * b1j + b1i * b0j) * F01 + b1i * b1j * F11
      if (i === j) {
        // Preserve each asset's empirical variance strictly
        structCov[i]![i] = Math.max(sigma[i]![i]!, fac + 0.0025)
      } else {
        structCov[i]![j] = fac
        structCov[j]![i] = fac
      }
    }
  }

  // Convex combination of two PSD matrices is ALWAYS strictly PSD!
  // Weight structural factor target proportional to fraction of sparse series (0.35..0.55)
  const sparseRatio =
    isSparse.filter(Boolean).length / Math.max(1, isSparse.length)
  const alpha = clamp(0.35 + 0.25 * sparseRatio, 0.35, 0.55)

  const blended = matZeros(n, n)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      blended[i]![j] = (1 - alpha) * sigma[i]![j]! + alpha * structCov[i]![j]!
    }
  }
  return blended
}

function extractAlignedDailyReturns(
  dataset: MetabookDataset,
  assetIds: readonly number[],
): number[][] {
  // Build date -> close maps per asset
  const maps: Array<Map<string, number>> = []
  const dateCounts = new Map<string, number>()

  for (const assetId of assetIds) {
    const m = new Map<string, number>()
    const series = dataset.priceSeries[assetId]
    if (series && series.points.length >= 2) {
      for (const pt of series.points) {
        if (Number.isFinite(pt.close) && pt.close > 0) {
          const d = pt.date.slice(0, 10)
          m.set(d, pt.close)
        }
      }
    } else {
      const coin = dataset.hyperliquid.assetIdToCoin[assetId]
      const candles = coin ? dataset.hyperliquid.candles[coin] : undefined
      if (candles && candles.length >= 2) {
        for (const c of candles) {
          if (Number.isFinite(c.c) && c.c > 0) {
            const d = new Date(c.t).toISOString().slice(0, 10)
            m.set(d, c.c)
          }
        }
      }
    }
    maps.push(m)
    for (const d of m.keys()) {
      dateCounts.set(d, (dateCounts.get(d) ?? 0) + 1)
    }
  }

  // Use sorted union of dates observed in at least 30% of universe
  const minThreshold = Math.max(1, Math.floor(assetIds.length * 0.3))
  const dates = Array.from(dateCounts.entries())
    .filter(([, cnt]) => cnt >= minThreshold)
    .map(([d]) => d)
    .sort()

  if (dates.length < 3) {
    return assetIds.map(() => [])
  }

  return maps.map((priceMap) => {
    const rets: number[] = []
    let prevPrice: number | null = null
    for (const d of dates) {
      const px = priceMap.get(d)
      if (px !== undefined && prevPrice !== null && prevPrice > 0) {
        const r = clamp((px - prevPrice) / prevPrice, -0.35, 0.35)
        rets.push(r)
        prevPrice = px
      } else if (px !== undefined) {
        if (rets.length > 0) rets.push(0)
        prevPrice = px
      } else if (prevPrice !== null) {
        rets.push(0)
      }
    }
    return rets
  })
}

function getLatestAssetPrice(
  dataset: MetabookDataset,
  assetId: number,
  symbol: string,
): number | null {
  const coin =
    dataset.hyperliquid.assetIdToCoin[assetId] ??
    (dataset.hyperliquid.markets[symbol.toUpperCase()]
      ? symbol.toUpperCase()
      : undefined)
  if (coin) {
    const mkt = dataset.hyperliquid.markets[coin]
    if (mkt && Number.isFinite(mkt.markPx) && mkt.markPx > 0) return mkt.markPx
  }
  const series = dataset.priceSeries[assetId]
  if (series && series.points.length > 0) {
    const last = series.points[series.points.length - 1]
    if (last && Number.isFinite(last.close) && last.close > 0) return last.close
  }
  const openPos = dataset.openPositions.find(
    (p) => p.assetId === assetId && p.currentPrice !== null && p.currentPrice > 0,
  )
  return openPos?.currentPrice ?? null
}

function getAssetQuoteSymbol(dataset: MetabookDataset, asset: AssetDiscovery): string {
  const pos = dataset.openPositions.find(
    (p) => p.assetId === asset.id && p.quoteSymbol,
  )
  if (pos?.quoteSymbol) return pos.quoteSymbol
  const series = dataset.priceSeries[asset.id]
  if (series?.quoteSymbol) return series.quoteSymbol
  if (asset.resolvedAssetClass === 'crypto') return 'USDT'
  if (asset.symbol.toUpperCase().endsWith('JPY')) return 'JPY'
  return 'USD'
}

function findNearestThesisRiskLevels(
  dataset: MetabookDataset,
  assetId: number,
  direction: TraderDirection,
  currentPrice: number | null,
): {
  wrongIfLevel: number | null
  stopDistancePct: number | null
  targetLevel: number | null
  targetUpsidePct: number | null
  linkedThesisId: number | null
  linkedThesisTitle: string | null
  wrongIfSummary: string | null
} {
  const matchingTheses = dataset.theses
    .filter(
      (t) =>
        t.assetId === assetId &&
        (t.status === 'active' || t.status === 'emerging' || t.status === 'stale') &&
        (t.side === direction || t.side === 'both'),
    )
    .sort((a, b) => b.importance - a.importance)

  if (matchingTheses.length === 0) {
    return {
      wrongIfLevel: null,
      stopDistancePct: null,
      targetLevel: null,
      targetUpsidePct: null,
      linkedThesisId: null,
      linkedThesisTitle: null,
      wrongIfSummary: null,
    }
  }

  const stopCandidates: Array<{
    level: number
    thesisId: number
    title: string
    wrongIf: string | null
  }> = []
  const targetCandidates: number[] = []

  for (const thesis of matchingTheses) {
    const detail = dataset.thesisDetails[thesis.id]
    if (!detail?.backers) continue
    for (const backer of detail.backers.items) {
      for (const reason of backer.reasons) {
        if (reason.wrongIfLevel !== null && Number.isFinite(reason.wrongIfLevel) && reason.wrongIfLevel > 0) {
          stopCandidates.push({
            level: reason.wrongIfLevel,
            thesisId: thesis.id,
            title: thesis.title,
            wrongIf: thesis.wrongIf ?? reason.source?.wrongIf ?? null,
          })
        }
        if (reason.targetLevel !== null && Number.isFinite(reason.targetLevel) && reason.targetLevel > 0) {
          targetCandidates.push(reason.targetLevel)
        }
      }
    }
  }

  let selectedStop: (typeof stopCandidates)[number] | null = null
  if (stopCandidates.length > 0 && currentPrice !== null && currentPrice > 0) {
    // Prefer protective side (below price for long, above price for short)
    const protective = stopCandidates.filter((c) =>
      direction === 'long' ? c.level < currentPrice : c.level > currentPrice,
    )
    const pool = protective.length > 0 ? protective : stopCandidates
    pool.sort(
      (a, b) =>
        Math.abs(a.level - currentPrice) - Math.abs(b.level - currentPrice),
    )
    selectedStop = pool[0]!
  } else if (stopCandidates.length > 0) {
    selectedStop = stopCandidates[0]!
  }

  let selectedTarget: number | null = null
  if (targetCandidates.length > 0 && currentPrice !== null && currentPrice > 0) {
    const favorable = targetCandidates.filter((lvl) =>
      direction === 'long' ? lvl > currentPrice : lvl < currentPrice,
    )
    const pool = favorable.length > 0 ? favorable : targetCandidates
    pool.sort(
      (a, b) => Math.abs(a - currentPrice) - Math.abs(b - currentPrice),
    )
    selectedTarget = pool[0]!
  } else if (targetCandidates.length > 0) {
    selectedTarget = targetCandidates[0]!
  }

  const topThesis = matchingTheses[0]!
  const wrongIfLevel = selectedStop ? round(selectedStop.level, 4) : null
  const stopDistancePct =
    wrongIfLevel !== null && currentPrice !== null && currentPrice > 0
      ? round(
          ((direction === 'long'
            ? wrongIfLevel - currentPrice
            : currentPrice - wrongIfLevel) /
            currentPrice) *
            100,
          2,
        )
      : null
  const targetLevel = selectedTarget !== null ? round(selectedTarget, 4) : null
  const targetUpsidePct =
    targetLevel !== null && currentPrice !== null && currentPrice > 0
      ? round(
          ((direction === 'long'
            ? targetLevel - currentPrice
            : currentPrice - targetLevel) /
            currentPrice) *
            100,
          2,
        )
      : null

  return {
    wrongIfLevel,
    stopDistancePct,
    targetLevel,
    targetUpsidePct,
    linkedThesisId: selectedStop?.thesisId ?? topThesis.id,
    linkedThesisTitle: selectedStop?.title ?? topThesis.title,
    wrongIfSummary: selectedStop?.wrongIf ?? topThesis.wrongIf,
  }
}

function scaleAndCapWeights(
  rawWeights: readonly number[],
  cov: readonly (readonly number[])[],
  targetVol: number,
  maxAssetWeight: number,
  grossCap: number,
): number[] {
  const n = rawWeights.length
  const w = rawWeights.map((val) =>
    Math.abs(val) < DUST_WEIGHT_THRESHOLD ? 0 : val,
  )

  const grossInitial = w.reduce((acc, v) => acc + Math.abs(v), 0)
  if (grossInitial < 1e-8) return new Array<number>(n).fill(0)

  // Normalize to unit gross before vol-target iteration
  for (let i = 0; i < n; i++) {
    w[i] = w[i]! / grossInitial
  }

  for (let iter = 0; iter < 12; iter++) {
    // Cap per-asset weights
    for (let i = 0; i < n; i++) {
      w[i] = clamp(w[i]!, -maxAssetWeight, maxAssetWeight)
    }

    // Cap gross exposure
    const gross = w.reduce((acc, v) => acc + Math.abs(v), 0)
    if (gross > grossCap && gross > 1e-12) {
      const shrink = grossCap / gross
      for (let i = 0; i < n; i++) w[i] = w[i]! * shrink
    }

    const portVar = Math.max(0, quadraticForm(w, cov))
    const portVol = Math.sqrt(portVar)
    if (portVol < 1e-8) break

    const scale = targetVol / portVol
    if (Math.abs(scale - 1) < 0.01) break

    // If scaling up hits both asset caps and gross cap simultaneously, apply damped scale and re-cap
    let canScaleUp = false
    if (scale > 1) {
      const headroomGross = gross < grossCap - 1e-4
      const headroomAsset = w.some(
        (val) => Math.abs(val) > 1e-6 && Math.abs(val) < maxAssetWeight - 1e-4,
      )
      canScaleUp = headroomGross && headroomAsset
      if (!canScaleUp) break
    }

    for (let i = 0; i < n; i++) {
      w[i] = clamp(w[i]! * scale, -maxAssetWeight, maxAssetWeight)
    }
  }

  // Final gross enforcement
  const finalGross = w.reduce((acc, v) => acc + Math.abs(v), 0)
  if (finalGross > grossCap && finalGross > 1e-12) {
    const shrink = grossCap / finalGross
    for (let i = 0; i < n; i++) w[i] = w[i]! * shrink
  }

  return w.map((v) => (Math.abs(v) < DUST_WEIGHT_THRESHOLD * 0.75 ? 0 : v))
}

function computeFactorVarianceShare(
  weights: readonly number[],
  cov: readonly (readonly number[])[],
  factorIndices: readonly number[],
): {
  totalVar: number
  explainedVar: number
  factorVarianceSharePct: number
  factorCovVector: number[]
  factorSubCov: number[][]
} {
  const totalVar = Math.max(0, quadraticForm(weights, cov))
  if (factorIndices.length === 0 || totalVar < 1e-12) {
    return {
      totalVar,
      explainedVar: 0,
      factorVarianceSharePct: 0,
      factorCovVector: [],
      factorSubCov: [],
    }
  }

  const m = factorIndices.length
  const covWithPort = matVecMul(cov, weights)
  const factorCovVector = factorIndices.map((fi) => covWithPort[fi]!)
  const factorSubCov = matZeros(m, m)
  for (let a = 0; a < m; a++) {
    for (let b = 0; b < m; b++) {
      factorSubCov[a]![b] = cov[factorIndices[a]!]![factorIndices[b]!]!
    }
  }

  const { inverse: subInv } = matInverse(factorSubCov)
  const invC = matVecMul(subInv, factorCovVector)
  const explainedVar = Math.max(0, dotProduct(factorCovVector, invC))
  const sharePct = clamp((explainedVar / totalVar) * 100, 0, 100)

  return {
    totalVar,
    explainedVar,
    factorVarianceSharePct: sharePct,
    factorCovVector,
    factorSubCov,
  }
}

/**
 * Operationalizes Centaur's "The Take Is Not the Trade" & "The Four Stages of Alpha":
 *   1. PSD-regularized Ledoit-Wolf shrinkage covariance matrix Sigma
 *   2. Superteam + Signal Intelligence views encoded into (P, Q, Omega) with Crowding Gate gamma_k
 *   3. Exact Black-Litterman posterior: mu_BL = [(tau Sigma)^-1 + P^T Omega^-1 P]^-1 [(tau Sigma)^-1 Pi + P^T Omega^-1 Q]
 *   4. Volatility-targeted, risk-capped weights
 *   5. Explicit Factor / Market-Beta Stripping (BTC + SPY/QQQ factor hedge overlay legs)
 *   6. Nearest active Centaur Thesis wrongIfLevel hard stop-loss & target attachment
 */
export function computeBlackLittermanPortfolio(
  dataset: MetabookDataset,
  bayesian: BayesianAnalysisResult,
  alphaDecay: AlphaDecayAnalysisResult,
  superteam: SuperteamAnalysisResult,
  crowding: CrowdingAnalysisResult,
  config: ResolvedMetabookConfig,
): BlackLittermanPortfolioResult {
  const assetById = new Map<number, AssetDiscovery>(
    dataset.assets.map((a) => [a.id, a]),
  )

  // Identify benchmark assets for factor decomposition
  // Matches live Centaur symbols (`BTC`, `SP500`, `SPY`, `QQQ`) cleanly
  const btcAsset =
    dataset.assets.find((a) => a.symbol.toUpperCase() === 'BTC') ??
    dataset.assets.find((a) => a.slug?.toLowerCase().includes('btc')) ??
    null
  const eqAsset =
    dataset.assets.find((a) => a.symbol.toUpperCase() === 'SP500') ??
    dataset.assets.find((a) => a.symbol.toUpperCase() === 'SPY') ??
    dataset.assets.find((a) => a.symbol.toUpperCase() === 'QQQ') ??
    dataset.assets.find((a) => a.resolvedAssetClass === 'indices') ??
    null

  const activeSuperteamSet = new Set<number>(superteam.activePod.traderIds)
  const optimizedPodSet = new Set<number>(superteam.optimizedPod.traderIds)
  const isCustomPodOverride =
    Boolean(config.customTraderIds && config.customTraderIds.length > 0) &&
    (activeSuperteamSet.size !== optimizedPodSet.size ||
      Array.from(activeSuperteamSet).some((id) => !optimizedPodSet.has(id)))

  // Pre-index opening events for retrospective/autoGenerated checks
  const openEventByPosId = new Map(
    dataset.events.filter((e) => e.type === 'open').map((e) => [e.positionId, e]),
  )

  // Universe = benchmarks + assets held open by activeSuperteamSet + top high-conviction
  // crowding assets (keeps Replay 16-asset universe intact while focusing Live 295-asset
  // universe on highest-conviction ideas AND guaranteeing active pod open positions are included!)
  const universeIdSet = new Set<number>()
  if (btcAsset) universeIdSet.add(btcAsset.id)
  if (eqAsset) universeIdSet.add(eqAsset.id)

  const activePodOpenAssetIds = new Set<number>()
  for (const pos of dataset.openPositions) {
    if (!activeSuperteamSet.has(pos.traderId)) continue
    const openEv = openEventByPosId.get(pos.id)
    if (openEv?.autoGenerated) continue
    if (config.excludeRetrospective && openEv?.retrospective) continue
    if (assetById.has(pos.assetId)) {
      activePodOpenAssetIds.add(pos.assetId)
    }
  }

  const rankedCrowdingAssets = [...crowding.assets].sort((a, b) => {
    const scoreA =
      Math.abs(a.socialConviction * a.gammaMultiplier) +
      (a.hasHyperliquidData ? 0.08 : 0) +
      (a.specialistCount > 0 ? 0.1 : 0)
    const scoreB =
      Math.abs(b.socialConviction * b.gammaMultiplier) +
      (b.hasHyperliquidData ? 0.08 : 0) +
      (b.specialistCount > 0 ? 0.1 : 0)
    return scoreB - scoreA
  })

  // Prioritize active pod open assets first (ranked by crowding score)
  const crowdingOrder = new Map(
    rankedCrowdingAssets.map((c, idx) => [c.assetId, idx]),
  )
  const sortedActivePodAssetIds = Array.from(activePodOpenAssetIds).sort(
    (a, b) => (crowdingOrder.get(a) ?? 9999) - (crowdingOrder.get(b) ?? 9999),
  )
  for (const aid of sortedActivePodAssetIds) {
    if (universeIdSet.size >= MAX_BL_UNIVERSE_ASSETS) break
    universeIdSet.add(aid)
  }

  for (const c of rankedCrowdingAssets) {
    if (universeIdSet.size >= MAX_BL_UNIVERSE_ASSETS) break
    universeIdSet.add(c.assetId)
  }

  const universeAssetIds = Array.from(universeIdSet).sort((a, b) => a - b)
  const n = universeAssetIds.length

  if (n === 0) {
    return {
      legs: [],
      alphaLegs: [],
      factorHedgeLegs: [],
      factorDecomposition: {
        factorHedgeEnabled: config.factorHedgeEnabled,
        cryptoBenchmarkSymbol: null,
        equityBenchmarkSymbol: null,
        rawCryptoBeta: 0,
        hedgedCryptoBeta: 0,
        rawEquityBeta: 0,
        hedgedEquityBeta: 0,
        rawTotalFactorBeta: 0,
        hedgedTotalFactorBeta: 0,
        rawFactorVarianceSharePct: 0,
        hedgedFactorVarianceSharePct: 0,
        idiosyncraticAlphaSharePct: 100,
        betaReductionPct: 0,
      },
      metrics: {
        targetVolPct: config.targetVolPct,
        realizedExpectedVolPct: 0,
        expectedAnnualReturnPct: 0,
        expectedSharpe: 0,
        grossExposure: 0,
        netExposure: 0,
        longExposure: 0,
        shortExposure: 0,
        activeAssetCount: 0,
        portfolioNEff: 0,
        avgStopDistancePct: null,
        assetClassWeights: {
          crypto: 0,
          stocks: 0,
          indices: 0,
          commodities: 0,
          fx: 0,
          other: 0,
        },
      },
      diagnostics: {
        covarianceShrinkageDelta: 1,
        matrixConditionStable: true,
        viewsCount: 0,
        excludedRetrospectivePositions: 0,
        penalizedTouristPositions: 0,
        invertedContrarianPositions: 0,
      },
    }
  }

  const assetIndexById = new Map<number, number>()
  universeAssetIds.forEach((id, idx) => assetIndexById.set(id, idx))

  const btcIdxPre = btcAsset ? (assetIndexById.get(btcAsset.id) ?? -1) : -1
  const eqIdxPre = eqAsset ? (assetIndexById.get(eqAsset.id) ?? -1) : -1

  // 1. Empirical Ledoit-Wolf shrinkage annualized covariance matrix Sigma
  const dailyReturns = extractAlignedDailyReturns(dataset, universeAssetIds)
  const { covariance: rawSigma, shrinkageDelta } = ledoitWolfShrinkageCovariance(
    dailyReturns,
    252,
    0.1,
  )
  const sigma = blendStructuralFactorCovarianceIfSparse(
    rawSigma,
    dailyReturns,
    universeAssetIds,
    assetById,
    btcIdxPre,
    eqIdxPre,
  )
  const assetVols = universeAssetIds.map((_, i) =>
    Math.sqrt(Math.max(0.01, sigma[i]![i]!)),
  )

  // 2. Inverse-vol Equilibrium Prior Pi = delta * Sigma * w_eq
  const invVolSum = assetVols.reduce((acc, s) => acc + 1 / s, 0)
  const wEq = assetVols.map((s) => (1 / s) / invVolSum)
  const pi = matVecMul(sigma, wEq).map((v) => v * config.riskAversion)

  // 3. Construct Views (P, Q, Omega) from Superteam + calibrated traders + crowding gate
  const freshnessByPosId = new Map(
    alphaDecay.openPositionTimings.map((t) => [t.positionId, t]),
  )

  // Determine whether a genuinely custom pod (distinct from optimizedPod) has enough
  // open asset breadth (>= 6 assets) to stand alone, or should gracefully blend with
  // calibrated specialists while giving the custom pod strong primary priority.
  const customPodOpenAssetCount = activePodOpenAssetIds.size
  const strictCustomPodOnly = isCustomPodOverride && customPodOpenAssetCount >= 6

  let excludedRetrospectivePositions = 0
  let penalizedTouristPositions = 0
  let invertedContrarianPositions = 0

  interface ViewSpec {
    assetIdx: number
    assetId: number
    q: number
    omegaDiag: number
    nEffVoters: number
    conviction: number
    contributors: PortfolioContributor[]
  }

  const views: ViewSpec[] = []
  const viewByAssetIdx = new Map<number, ViewSpec>()

  for (let idx = 0; idx < n; idx++) {
    const assetId = universeAssetIds[idx]!
    const asset = assetById.get(assetId)!
    const crowd = crowding.byAssetId[assetId]
    const sigmaK = assetVols[idx]!

    const openForAsset = dataset.openPositions.filter(
      (p) => p.assetId === assetId,
    )

    const voters: Array<{
      weight: number
      dirSign: number
      contributor: PortfolioContributor
    }> = []

    for (const pos of openForAsset) {
      const openEv = openEventByPosId.get(pos.id)
      if (openEv?.autoGenerated) continue
      if (config.excludeRetrospective && openEv?.retrospective) {
        excludedRetrospectivePositions++
        continue
      }

      const b = bayesian.byTraderId[pos.traderId]
      if (!b) continue
      const ad = alphaDecay.byTraderId[pos.traderId]
      const timing = freshnessByPosId.get(pos.id)
      const freshness = timing?.freshnessWeight ?? 0.75
      const orig = ad?.originalityScore ?? 0.5
      const compInfo = b.classCompetence[asset.resolvedAssetClass]

      let domainMult = 1.0
      if (config.filterDomainTourists) {
        domainMult = compInfo.competenceScore
        if (compInfo.tag === 'domain_tourist') {
          penalizedTouristPositions++
        }
      }

      const inActivePod = activeSuperteamSet.has(pos.traderId)
      // When user explicitly selected a custom pod (distinct from default optimizedPod) with
      // >= 6 open assets, focus strictly on the custom pod (plus inverted contrarians if toggled).
      // When customTraderIds matches optimizedPod (e.g. /desk/[slug] permalink for default pod),
      // use identical 1.55/0.85 cohort weighting so /desk/[slug] matches / 1:1.
      // When a custom pod has < 6 open assets, gracefully blend (2.6x custom pod vs 0.55x specialists).
      if (
        strictCustomPodOnly &&
        !inActivePod &&
        !(config.invertContrarians && ad?.eligibleForAutoInversion)
      ) {
        continue
      }

      const podBoost = isCustomPodOverride
        ? inActivePod
          ? 2.6
          : 0.55
        : inActivePod
          ? 1.55
          : 0.85
      let effectiveDir: TraderDirection = pos.direction
      let inverted = false
      let weight = 0

      if (
        config.invertContrarians &&
        ad?.eligibleForAutoInversion &&
        b.shrunkSharpe < -0.45
      ) {
        effectiveDir = pos.direction === 'long' ? 'short' : 'long'
        inverted = true
        invertedContrarianPositions++
        weight =
          Math.abs(b.shrunkSharpe) *
          0.7 *
          b.integrityMultiplier *
          domainMult *
          freshness
      } else if (b.calibratedSkill > 0) {
        weight =
          b.calibratedSkill *
          podBoost *
          domainMult *
          (0.6 + 0.4 * orig) *
          freshness
      }

      if (weight <= 1e-6) continue

      voters.push({
        weight,
        dirSign: effectiveDir === 'long' ? 1 : -1,
        contributor: {
          traderId: b.traderId,
          traderName: b.name,
          direction: effectiveDir,
          inverted,
          effectiveWeight: round(weight, 4),
          domainTag: compInfo.tag,
          archetype: ad?.archetype ?? 'insufficient_sample',
          openReturnPct:
            pos.currentReturnPercentage !== null
              ? round(pos.currentReturnPercentage, 2)
              : null,
          betterThanTraderEntry: timing?.betterThanTraderEntry ?? false,
        },
      })
    }

    const sumW = voters.reduce((acc, v) => acc + v.weight, 0)
    const sumW2 = voters.reduce((acc, v) => acc + v.weight * v.weight, 0)
    const signedSum = voters.reduce((acc, v) => acc + v.weight * v.dirSign, 0)

    let conviction =
      sumW > 0 ? clamp(signedSum / (sumW + 0.25), -1, 1) : 0

    // Incorporate Centaur Position Intelligence / Crowding contrarian flip unless strict custom pod override
    if (crowd && !strictCustomPodOnly) {
      if (voters.length === 0 && Math.abs(crowd.socialConviction) >= 0.22) {
        conviction = crowd.socialConviction * 0.65
      } else if (
        crowd.contrarianFlipSuggested &&
        crowd.crowdFadeDirection &&
        Math.abs(conviction) < 0.25
      ) {
        conviction = crowd.crowdFadeDirection === 'long' ? 0.35 : -0.35
      }
    }

    if (Math.abs(conviction) < 0.04) continue

    const gammaK = crowd?.gammaMultiplier ?? 1.0
    const nEffVoters = sumW2 > 1e-12 ? Math.max(1, (sumW * sumW) / sumW2) : 1

    // Cross-trader directional dispersion around conviction
    let weightedDispSq = 0
    if (sumW > 1e-12) {
      for (const v of voters) {
        const diff = v.dirSign - conviction
        weightedDispSq += (v.weight / sumW) * diff * diff
      }
    } else {
      weightedDispSq = 0.5
    }
    const dispersion = Math.sqrt(Math.max(0, weightedDispSq))
    const sigmaView = sigmaK * (0.35 + 0.65 * clamp(dispersion, 0, 1))

    const q = gammaK * conviction * sigmaK * IR_SCALE
    const omegaDiag = (sigmaView * sigmaView + 1e-4) / Math.max(1, nEffVoters)

    voters.sort((a, b) => b.weight - a.weight)

    const viewSpec: ViewSpec = {
      assetIdx: idx,
      assetId,
      q,
      omegaDiag,
      nEffVoters,
      conviction,
      contributors: voters.map((v) => v.contributor),
    }
    views.push(viewSpec)
    viewByAssetIdx.set(idx, viewSpec)
  }

  // 4. Exact Black-Litterman Posterior:
  //    mu_BL = [(tau Sigma)^-1 + P^T Omega^-1 P]^-1 [(tau Sigma)^-1 Pi + P^T Omega^-1 Q]
  const tauSigma = matScale(sigma, config.tau)
  const { inverse: tauSigmaInv, regularized: reg1 } = matInverse(tauSigma)

  let muBL = [...pi]
  let sigmaBL = sigma
  let reg2 = false
  let reg3 = false

  if (views.length > 0) {
    const kViews = views.length
    const P = matZeros(kViews, n)
    const omegaInv = matZeros(kViews, kViews)
    const Q = new Array<number>(kViews).fill(0)

    for (let r = 0; r < kViews; r++) {
      const v = views[r]!
      P[r]![v.assetIdx] = 1
      omegaInv[r]![r] = 1 / Math.max(1e-8, v.omegaDiag)
      Q[r] = v.q
    }

    const Pt = matTranspose(P)
    const PtOmegaInv = matMul(Pt, omegaInv)
    const PtOmegaInvP = matMul(PtOmegaInv, P)
    const A = matAdd(tauSigmaInv, PtOmegaInvP)

    const tauSigmaInvPi = matVecMul(tauSigmaInv, pi)
    const PtOmegaInvQ = matVecMul(PtOmegaInv, Q)
    const bVec = tauSigmaInvPi.map((val, i) => val + PtOmegaInvQ[i]!)

    const invA = matInverse(A)
    reg2 = invA.regularized
    muBL = matVecMul(invA.inverse, bVec)
    sigmaBL = matAdd(sigma, invA.inverse)
  }

  const invSigmaBL = matInverse(sigmaBL)
  reg3 = invSigmaBL.regularized
  const rawMvWeights = matVecMul(invSigmaBL.inverse, muBL).map(
    (v) => v / config.riskAversion,
  )

  // Keep weights only on assets with active views (avoid passive equilibrium drift on unviewed benchmarks)
  const activeOnlyRawWeights = rawMvWeights.map((w, idx) =>
    viewByAssetIdx.has(idx) ? w : 0,
  )

  const alphaWeights = scaleAndCapWeights(
    activeOnlyRawWeights,
    sigma,
    config.targetVol,
    config.maxAssetWeight,
    config.grossExposureCap,
  )

  // 5. Factor / Market-Beta Decomposition & Explicit Factor Hedge Overlay ("Take -> Pure Trade")
  const btcIdx = btcAsset ? (assetIndexById.get(btcAsset.id) ?? -1) : -1
  const eqIdx = eqAsset ? (assetIndexById.get(eqAsset.id) ?? -1) : -1

  const btcVar = btcIdx >= 0 ? Math.max(1e-6, sigma[btcIdx]![btcIdx]!) : 1
  const eqVar = eqIdx >= 0 ? Math.max(1e-6, sigma[eqIdx]![eqIdx]!) : 1

  const cryptoBetas = universeAssetIds.map((_, i) =>
    btcIdx >= 0 ? clamp(sigma[i]![btcIdx]! / btcVar, -2.5, 3.0) : 0,
  )
  const equityBetas = universeAssetIds.map((_, i) =>
    eqIdx >= 0 ? clamp(sigma[i]![eqIdx]! / eqVar, -2.5, 3.0) : 0,
  )

  const computePortfolioBetas = (weights: readonly number[]) => {
    let cBeta = 0
    let eBeta = 0
    for (let i = 0; i < n; i++) {
      const asset = assetById.get(universeAssetIds[i]!)!
      const w = weights[i]!
      if (asset.resolvedAssetClass === 'crypto') {
        cBeta += w * cryptoBetas[i]!
      } else if (
        asset.resolvedAssetClass === 'stocks' ||
        asset.resolvedAssetClass === 'indices'
      ) {
        eBeta += w * equityBetas[i]!
      } else {
        // Cross-asset minor factor spillover
        cBeta += w * cryptoBetas[i]! * 0.25
        eBeta += w * equityBetas[i]! * 0.25
      }
    }
    return {
      cryptoBeta: cBeta,
      equityBeta: eBeta,
      totalFactorBeta: Math.abs(cBeta) + Math.abs(eBeta),
    }
  }

  const factorIndices: number[] = []
  if (btcIdx >= 0) factorIndices.push(btcIdx)
  if (eqIdx >= 0 && eqIdx !== btcIdx) factorIndices.push(eqIdx)

  const rawBetas = computePortfolioBetas(alphaWeights)
  const rawFactorStats = computeFactorVarianceShare(
    alphaWeights,
    sigma,
    factorIndices,
  )

  const hedgeWeights = new Array<number>(n).fill(0)
  const factorHedgeLegs: FactorHedgeLeg[] = []

  if (config.factorHedgeEnabled && factorIndices.length > 0) {
    // Exact covariance-neutralizing hedge solve: h = -alpha * Sigma_FF^-1 * c
    const { factorCovVector, factorSubCov } = rawFactorStats
    const { inverse: subInv } = matInverse(factorSubCov)
    const exactHedge = matVecMul(subInv, factorCovVector).map(
      (v) => -v * FACTOR_HEDGE_NEUTRALIZATION,
    )
    const maxHedgeLeg = Math.min(
      config.maxAssetWeight * 1.15,
      config.grossExposureCap * 0.25,
    )

    for (let fPos = 0; fPos < factorIndices.length; fPos++) {
      const fIdx = factorIndices[fPos]!
      const hWeight = clamp(exactHedge[fPos]!, -maxHedgeLeg, maxHedgeLeg)
      if (Math.abs(hWeight) < 0.025) continue
      hedgeWeights[fIdx] = hWeight

      const fAsset = assetById.get(universeAssetIds[fIdx]!)!
      const isCryptoFactor = fIdx === btcIdx
      const rawFactorBeta = isCryptoFactor
        ? rawBetas.cryptoBeta
        : rawBetas.equityBeta

      factorHedgeLegs.push({
        assetId: fAsset.id,
        symbol: fAsset.symbol,
        name: fAsset.name,
        hlCoin: dataset.hyperliquid.assetIdToCoin[fAsset.id] ?? null,
        factor: isCryptoFactor ? 'crypto_btc' : 'equities_index',
        direction: hWeight >= 0 ? 'long' : 'short',
        weight: round(hWeight, 4),
        betaOffset: round(-hWeight, 4),
        rationale: isCryptoFactor
          ? `Strips ${Math.round(FACTOR_HEDGE_NEUTRALIZATION * 100)}% of crypto market beta (raw BTC beta ${rawFactorBeta >= 0 ? '+' : ''}${rawFactorBeta.toFixed(2)}) to isolate pure idiosyncratic token alpha.`
          : `Strips ${Math.round(FACTOR_HEDGE_NEUTRALIZATION * 100)}% of equity/AI index beta (raw ${fAsset.symbol} beta ${rawFactorBeta >= 0 ? '+' : ''}${rawFactorBeta.toFixed(2)}) so positions express pure stock selection, not ETF beta.`,
      })
    }
  }

  // Combined weights = alphaWeights + hedgeWeights, clamped per-leg & rescaled if exceeding gross cap
  const maxCombinedLeg = Math.min(0.32, config.maxAssetWeight * 1.25)
  let combinedWeights = alphaWeights.map((w, i) => {
    const sum = w + hedgeWeights[i]!
    const clamped = clamp(sum, -maxCombinedLeg, maxCombinedLeg)
    if (Math.abs(sum - clamped) > 1e-6 && Math.abs(hedgeWeights[i]!) >= 0.025) {
      const adjustedHedge = clamped - w
      hedgeWeights[i] = adjustedHedge
      const hl = factorHedgeLegs.find(
        (leg) => leg.assetId === universeAssetIds[i]!,
      )
      if (hl) {
        hl.weight = round(adjustedHedge, 4)
        hl.betaOffset = round(-adjustedHedge, 4)
      }
    }
    return clamped
  })
  const combinedGross = combinedWeights.reduce((acc, v) => acc + Math.abs(v), 0)
  if (combinedGross > config.grossExposureCap && combinedGross > 1e-12) {
    const scale = config.grossExposureCap / combinedGross
    combinedWeights = combinedWeights.map((v) => v * scale)
    for (const hl of factorHedgeLegs) {
      hl.weight = round(hl.weight * scale, 4)
      hl.betaOffset = round(-hl.weight, 4)
    }
  }

  const hedgedBetas = computePortfolioBetas(combinedWeights)
  const hedgedFactorStats = computeFactorVarianceShare(
    combinedWeights,
    sigma,
    factorIndices,
  )

  const betaReductionPct =
    rawBetas.totalFactorBeta > 1e-4
      ? round(
          clamp(
            ((rawBetas.totalFactorBeta - hedgedBetas.totalFactorBeta) /
              rawBetas.totalFactorBeta) *
              100,
            0,
            100,
          ),
          1,
        )
      : 0

  const factorDecomposition: FactorDecomposition = {
    factorHedgeEnabled: config.factorHedgeEnabled,
    cryptoBenchmarkSymbol: btcAsset?.symbol ?? null,
    equityBenchmarkSymbol: eqAsset?.symbol ?? null,
    rawCryptoBeta: round(rawBetas.cryptoBeta, 3),
    hedgedCryptoBeta: round(hedgedBetas.cryptoBeta, 3),
    rawEquityBeta: round(rawBetas.equityBeta, 3),
    hedgedEquityBeta: round(hedgedBetas.equityBeta, 3),
    rawTotalFactorBeta: round(rawBetas.totalFactorBeta, 3),
    hedgedTotalFactorBeta: round(hedgedBetas.totalFactorBeta, 3),
    rawFactorVarianceSharePct: round(rawFactorStats.factorVarianceSharePct, 1),
    hedgedFactorVarianceSharePct: round(
      hedgedFactorStats.factorVarianceSharePct,
      1,
    ),
    idiosyncraticAlphaSharePct: round(
      clamp(100 - hedgedFactorStats.factorVarianceSharePct, 0, 100),
      1,
    ),
    betaReductionPct,
  }

  // 6. Build Portfolio Legs + Attach Nearest Active Centaur Thesis wrongIfLevel stops
  const buildLeg = (
    idx: number,
    weight: number,
    isFactorHedge: boolean,
  ): PortfolioLeg => {
    const assetId = universeAssetIds[idx]!
    const asset = assetById.get(assetId)!
    const crowd = crowding.byAssetId[assetId]
    const view = viewByAssetIdx.get(idx)
    const direction: TraderDirection = weight >= 0 ? 'long' : 'short'
    const currentPrice = getLatestAssetPrice(dataset, assetId, asset.symbol)
    const thesisLevels = findNearestThesisRiskLevels(
      dataset,
      assetId,
      direction,
      currentPrice,
    )

    return {
      assetId,
      symbol: asset.symbol,
      name: asset.name,
      assetClass: asset.resolvedAssetClass,
      quoteSymbol: getAssetQuoteSymbol(dataset, asset),
      hlCoin:
        crowd?.hlCoin ?? dataset.hyperliquid.assetIdToCoin[assetId] ?? null,
      direction,
      weight: round(weight, 4),
      absWeight: round(Math.abs(weight), 4),
      isFactorHedge,
      equilibriumReturnPct: round(pi[idx]! * 100, 2),
      viewReturnPct: view ? round(view.q * 100, 2) : 0,
      posteriorReturnPct: round(muBL[idx]! * 100, 2),
      viewUncertaintyPct: view
        ? round(Math.sqrt(view.omegaDiag) * 100, 2)
        : round(assetVols[idx]! * 100, 2),
      effectiveIndependentVoters: view ? round(view.nEffVoters, 2) : 0,
      annualizedVolPct: round(assetVols[idx]! * 100, 1),
      crowdingQuadrant: crowd?.quadrant ?? 'neutral_noise',
      gammaMultiplier: crowd?.gammaMultiplier ?? 1,
      cryptoBeta: round(cryptoBetas[idx]!, 3),
      equityBeta: round(equityBetas[idx]!, 3),
      currentPrice,
      wrongIfLevel: thesisLevels.wrongIfLevel,
      stopDistancePct: thesisLevels.stopDistancePct,
      targetLevel: thesisLevels.targetLevel,
      targetUpsidePct: thesisLevels.targetUpsidePct,
      linkedThesisId: thesisLevels.linkedThesisId,
      linkedThesisTitle: thesisLevels.linkedThesisTitle,
      wrongIfSummary: thesisLevels.wrongIfSummary,
      contributors: view?.contributors ?? [],
    }
  }

  const alphaLegs: PortfolioLeg[] = []
  const legs: PortfolioLeg[] = []

  for (let i = 0; i < n; i++) {
    const wAlpha = alphaWeights[i]!
    const wCombined = combinedWeights[i]!
    if (Math.abs(wAlpha) >= DUST_WEIGHT_THRESHOLD * 0.75) {
      alphaLegs.push(buildLeg(i, wAlpha, false))
    }
    if (Math.abs(wCombined) >= DUST_WEIGHT_THRESHOLD * 0.75) {
      const isPureHedge =
        Math.abs(wAlpha) < DUST_WEIGHT_THRESHOLD * 0.75 &&
        Math.abs(hedgeWeights[i]!) >= 0.025
      legs.push(buildLeg(i, wCombined, isPureHedge))
    }
  }

  alphaLegs.sort((a, b) => b.absWeight - a.absWeight)
  legs.sort((a, b) => b.absWeight - a.absWeight)

  // Portfolio-level summary risk & return metrics
  const portVar = Math.max(0, quadraticForm(combinedWeights, sigma))
  const portVol = Math.sqrt(portVar)
  const expectedAnnualReturn = dotProduct(combinedWeights, muBL)
  const expectedSharpe = portVol > 1e-6 ? expectedAnnualReturn / portVol : 0

  let longExposure = 0
  let shortExposure = 0
  const assetClassWeights: Record<ResolvedAssetClass, number> = {
    crypto: 0,
    stocks: 0,
    indices: 0,
    commodities: 0,
    fx: 0,
    other: 0,
  }
  const stopDistances: number[] = []

  for (const leg of legs) {
    if (leg.weight >= 0) longExposure += leg.weight
    else shortExposure += Math.abs(leg.weight)
    assetClassWeights[leg.assetClass] += leg.absWeight
    if (leg.stopDistancePct !== null) {
      stopDistances.push(Math.abs(leg.stopDistancePct))
    }
  }

  for (const cls of Object.keys(assetClassWeights) as ResolvedAssetClass[]) {
    assetClassWeights[cls] = round(assetClassWeights[cls], 4)
  }

  // Portfolio Effective Bets (Herfindahl over risk contributions)
  const marginalRisk = matVecMul(sigma, combinedWeights)
  const riskContribs = combinedWeights.map((w, i) =>
    Math.abs(w * marginalRisk[i]!),
  )
  const rcSum = riskContribs.reduce((acc, v) => acc + v, 0)
  const rcSqSum = riskContribs.reduce((acc, v) => acc + v * v, 0)
  const portfolioNEff = rcSqSum > 1e-12 ? (rcSum * rcSum) / rcSqSum : 0

  return {
    legs,
    alphaLegs,
    factorHedgeLegs,
    factorDecomposition,
    metrics: {
      targetVolPct: config.targetVolPct,
      realizedExpectedVolPct: round(portVol * 100, 2),
      expectedAnnualReturnPct: round(expectedAnnualReturn * 100, 2),
      expectedSharpe: round(expectedSharpe, 3),
      grossExposure: round(longExposure + shortExposure, 4),
      netExposure: round(longExposure - shortExposure, 4),
      longExposure: round(longExposure, 4),
      shortExposure: round(shortExposure, 4),
      activeAssetCount: legs.length,
      portfolioNEff: round(portfolioNEff, 2),
      avgStopDistancePct:
        stopDistances.length > 0
          ? round(
              stopDistances.reduce((acc, v) => acc + v, 0) / stopDistances.length,
              2,
            )
          : null,
      assetClassWeights,
    },
    diagnostics: {
      covarianceShrinkageDelta: shrinkageDelta,
      matrixConditionStable: !(reg1 || reg2 || reg3),
      viewsCount: views.length,
      excludedRetrospectivePositions,
      penalizedTouristPositions,
      invertedContrarianPositions,
    },
  }
}
