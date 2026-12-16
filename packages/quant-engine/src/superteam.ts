import type {
  MetabookDataset,
  ResolvedAssetClass,
  TraderStats,
} from '@metabook/centaur-client'
import {
  clamp,
  computeEffectiveIndependentBets,
  round,
} from './math.js'
import type {
  AlphaDecayAnalysisResult,
  BayesianAnalysisResult,
  PairwiseCorrelationMatrix,
  PodSwapRecommendation,
  ResolvedMetabookConfig,
  SuperteamAnalysisResult,
  SuperteamMemberSummary,
  TraderPodEvaluation,
} from './types.js'

const FOURTEEN_DAYS_MS = 14 * 86_400_000
const BET_OVERLAP_WEIGHT = 0.72
const ASSET_FOCUS_WEIGHT = 0.28
const DIVERSITY_BONUS_WEIGHT = 0.35

/**
 * Deterministic URL slug encoder for /desk/[slug] permalinks.
 * Format: pod-<id1>-<id2>-...[-h1|-h0]
 */
export function encodeSuperteamSlug(
  traderIds: readonly number[],
  options?: { factorHedge?: boolean },
): string {
  const uniqueSorted = Array.from(
    new Set(traderIds.filter((id) => Number.isInteger(id) && id > 0)),
  ).sort((a, b) => a - b)
  if (uniqueSorted.length === 0) return 'pod-default'
  const base = `pod-${uniqueSorted.join('-')}`
  if (options && typeof options.factorHedge === 'boolean') {
    return `${base}-${options.factorHedge ? 'h1' : 'h0'}`
  }
  return base
}

/**
 * Deterministic URL slug decoder for /desk/[slug] permalinks.
 * Strictly validates format to prevent injection or malformed routes.
 */
export function decodeSuperteamSlug(
  slug: string,
): { traderIds: number[]; factorHedge?: boolean } | null {
  if (typeof slug !== 'string') return null
  const trimmed = slug.trim().toLowerCase()
  const match = /^pod-([0-9]+(?:-[0-9]+){0,14})(?:-(h[01]))?$/.exec(trimmed)
  if (!match) return null
  const idParts = match[1]!.split('-')
  const ids: number[] = []
  for (const part of idParts) {
    const parsed = Number.parseInt(part, 10)
    if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 2_147_483_647) {
      return null
    }
    ids.push(parsed)
  }
  const uniqueIds = Array.from(new Set(ids))
  if (uniqueIds.length === 0) return null
  const hedgeFlag = match[2]
  if (hedgeFlag === 'h1') return { traderIds: uniqueIds, factorHedge: true }
  if (hedgeFlag === 'h0') return { traderIds: uniqueIds, factorHedge: false }
  return { traderIds: uniqueIds }
}

/**
 * Builds a guaranteed Positive Semi-Definite (PSD) pairwise directional correlation matrix rho_ij
 * from an explicit L2-normalized feature map combining:
 *   1. Soft-overlapping 14-day temporal directional bet features (assetId, 14d tent bins, +1/-1), weight 0.72
 *   2. Normalized assetFocus cosine features, weight 0.28
 * Because C = U * U^T with ||u_i||_2 = 1, C is strictly symmetric PSD with C_ii = 1 and C_ij in [-1, 1].
 */
export function buildPairwiseCorrelationMatrix(
  dataset: MetabookDataset,
  traderIds: readonly number[],
  traderNames: readonly string[],
): PairwiseCorrelationMatrix {
  const n = traderIds.length
  const statsByTraderId = new Map<number, TraderStats>()
  for (const s of dataset.traderStats) {
    statsByTraderId.set(s.traderId, s)
  }

  // Group all positions (historical + open, deduplicated by id) per trader
  const posByTrader = new Map<
    number,
    Array<{ assetId: number; direction: 'long' | 'short'; openAtMs: number }>
  >()
  const seenPosIds = new Set<number>()

  const addPos = (p: {
    id: number
    traderId: number
    assetId: number
    direction: 'long' | 'short'
    openAt: string
  }) => {
    if (seenPosIds.has(p.id)) return
    seenPosIds.add(p.id)
    const ms = Date.parse(p.openAt)
    if (!Number.isFinite(ms)) return
    const arr = posByTrader.get(p.traderId)
    const item = { assetId: p.assetId, direction: p.direction, openAtMs: ms }
    if (arr) arr.push(item)
    else posByTrader.set(p.traderId, [item])
  }

  for (const p of dataset.positions) addPos(p)
  for (const p of dataset.openPositions) addPos(p)

  // Sparse normalized feature vector per trader
  const featureMaps: Array<Map<string, number>> = []

  for (let idx = 0; idx < n; idx++) {
    const traderId = traderIds[idx]!
    const betVec = new Map<string, number>()
    const focusVec = new Map<string, number>()

    const positions = posByTrader.get(traderId) ?? []
    for (const pos of positions) {
      const sign = pos.direction === 'long' ? 1 : -1
      // Continuous bin coordinate in 14-day windows using overlapping linear tent basis
      // so two trades within 14 days share positive overlap across bin boundaries!
      const binFloat = pos.openAtMs / FOURTEEN_DAYS_MS
      const binLo = Math.floor(binFloat)
      const frac = binFloat - binLo
      const wLo = 1 - frac
      const wHi = frac

      const kLo = `b:${pos.assetId}:${binLo}`
      const kHi = `b:${pos.assetId}:${binLo + 1}`
      betVec.set(kLo, (betVec.get(kLo) ?? 0) + sign * wLo)
      betVec.set(kHi, (betVec.get(kHi) ?? 0) + sign * wHi)
    }

    const stats = statsByTraderId.get(traderId)
    const assetFocus = stats?.summary.assetFocus ?? []
    if (assetFocus.length > 0) {
      for (const af of assetFocus) {
        if (af.sharePercentage > 0) {
          focusVec.set(`f:${af.assetId}`, af.sharePercentage)
        }
      }
    } else {
      for (const pos of positions) {
        const k = `f:${pos.assetId}`
        focusVec.set(k, (focusVec.get(k) ?? 0) + 1)
      }
    }

    // Normalize betVec and focusVec separately, then combine with sqrt weights
    const normalizeMap = (m: Map<string, number>): number => {
      let sq = 0
      for (const v of m.values()) sq += v * v
      const norm = Math.sqrt(sq)
      if (norm > 1e-12) {
        for (const [k, v] of m.entries()) {
          m.set(k, v / norm)
        }
      }
      return norm
    }

    const betNorm = normalizeMap(betVec)
    const focusNorm = normalizeMap(focusVec)

    const combined = new Map<string, number>()
    if (betNorm > 1e-12 && focusNorm > 1e-12) {
      const sBet = Math.sqrt(BET_OVERLAP_WEIGHT)
      const sFocus = Math.sqrt(ASSET_FOCUS_WEIGHT)
      for (const [k, v] of betVec.entries()) combined.set(k, v * sBet)
      for (const [k, v] of focusVec.entries()) combined.set(k, v * sFocus)
    } else if (betNorm > 1e-12) {
      for (const [k, v] of betVec.entries()) combined.set(k, v)
    } else if (focusNorm > 1e-12) {
      for (const [k, v] of focusVec.entries()) combined.set(k, v)
    } else {
      // Orthogonal unit basis vector for traders with zero recorded history
      combined.set(`id:${traderId}`, 1)
    }

    featureMaps.push(combined)
  }

  // Compute Gram matrix C_ij = u_i . u_j
  const matrix: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0),
  )

  for (let i = 0; i < n; i++) {
    matrix[i]![i] = 1
    const mapI = featureMaps[i]!
    for (let j = i + 1; j < n; j++) {
      const mapJ = featureMaps[j]!
      const [smaller, larger] =
        mapI.size <= mapJ.size ? [mapI, mapJ] : [mapJ, mapI]
      let dot = 0
      for (const [k, v] of smaller.entries()) {
        const other = larger.get(k)
        if (other !== undefined) {
          dot += v * other
        }
      }
      const rho = round(clamp(dot, -1, 1), 4)
      matrix[i]![j] = rho
      matrix[j]![i] = rho
    }
  }

  return {
    traderIds: [...traderIds],
    traderNames: [...traderNames],
    matrix,
  }
}

function extractSubmatrix(
  fullMatrix: readonly (readonly number[])[],
  indices: readonly number[],
): number[][] {
  const k = indices.length
  const sub: number[][] = Array.from({ length: k }, () =>
    new Array<number>(k).fill(0),
  )
  for (let a = 0; a < k; a++) {
    for (let b = 0; b < k; b++) {
      sub[a]![b] = fullMatrix[indices[a]!]![indices[b]!]!
    }
  }
  return sub
}

function computePodObjective(
  indices: readonly number[],
  traderIds: readonly number[],
  corrMatrix: readonly (readonly number[])[],
  bayesian: BayesianAnalysisResult,
  alphaDecay: AlphaDecayAnalysisResult,
  lambdaCorr: number,
): number {
  const k = indices.length
  if (k === 0) return -Infinity

  let skillOriginalitySum = 0
  const classes = new Set<ResolvedAssetClass>()
  for (const idx of indices) {
    const tid = traderIds[idx]!
    const b = bayesian.byTraderId[tid]!
    const ad = alphaDecay.byTraderId[tid]
    const orig = ad?.originalityScore ?? 0.5
    skillOriginalitySum += b.calibratedSkill * (0.6 + 0.4 * orig)
    classes.add(b.primaryAssetClass)
  }

  let pairCorrSum = 0
  for (let a = 0; a < k; a++) {
    for (let b = a + 1; b < k; b++) {
      pairCorrSum += corrMatrix[indices[a]!]![indices[b]!]!
    }
  }

  const diversityBonus =
    DIVERSITY_BONUS_WEIGHT * (classes.size / Math.max(1, Math.min(k, 5)))

  return skillOriginalitySum - lambdaCorr * pairCorrSum + diversityBonus
}

function evaluatePod(
  label: string,
  indices: readonly number[],
  traderIds: readonly number[],
  corrMatrix: readonly (readonly number[])[],
  bayesian: BayesianAnalysisResult,
  alphaDecay: AlphaDecayAnalysisResult,
  config: ResolvedMetabookConfig,
): TraderPodEvaluation {
  const k = indices.length
  const podTraderIds = indices.map((idx) => traderIds[idx]!)
  const submatrix = extractSubmatrix(corrMatrix, indices)
  const { nEff, eigenvalues } = computeEffectiveIndependentBets(submatrix)
  const objectiveScore = computePodObjective(
    indices,
    traderIds,
    corrMatrix,
    bayesian,
    alphaDecay,
    config.corrPenaltyLambda,
  )

  let pairSum = 0
  let pairCount = 0
  let maxPairCorr = k <= 1 ? 0 : -1
  let totalCorrMatrixSum = 0
  for (let a = 0; a < k; a++) {
    for (let b = 0; b < k; b++) {
      const c = submatrix[a]![b]!
      totalCorrMatrixSum += c
      if (b > a) {
        pairSum += c
        pairCount++
        if (c > maxPairCorr) maxPairCorr = c
      }
    }
  }
  const avgPairwiseCorrelation = pairCount > 0 ? pairSum / pairCount : 0

  // Equal-weight pod expected Sharpe: sum(srHat_i) / sqrt(1^T C 1)
  let sumShrunkSharpe = 0
  let sumIntegrity = 0
  let sumOriginality = 0
  let totalOpenPos = 0
  let touristOpenPos = 0
  const distinctClassSet = new Set<ResolvedAssetClass>()

  const members: SuperteamMemberSummary[] = indices.map((idx, localIdx) => {
    const tid = traderIds[idx]!
    const b = bayesian.byTraderId[tid]!
    const ad = alphaDecay.byTraderId[tid]
    sumShrunkSharpe += b.shrunkSharpe
    sumIntegrity += b.integrityMultiplier
    sumOriginality += ad?.originalityScore ?? 0.5
    totalOpenPos += b.inDomainOpenPositions + b.domainTouristOpenPositions
    touristOpenPos += b.domainTouristOpenPositions
    distinctClassSet.add(b.primaryAssetClass)

    let corrSum = 0
    for (let other = 0; other < k; other++) {
      if (other !== localIdx) corrSum += submatrix[localIdx]![other]!
    }
    const avgCorrelationToPod = k > 1 ? corrSum / (k - 1) : 0

    // Leave-one-out marginal N_eff contribution
    let marginalNEffContribution = 0
    if (k > 1) {
      const withoutIdx = indices.filter((_, pos) => pos !== localIdx)
      const subWithout = extractSubmatrix(corrMatrix, withoutIdx)
      const { nEff: nEffWithout } = computeEffectiveIndependentBets(subWithout)
      marginalNEffContribution = nEff - nEffWithout
    }

    return {
      traderId: tid,
      name: b.name,
      handle: b.handle,
      primaryAssetClass: b.primaryAssetClass,
      calibratedSkill: b.calibratedSkill,
      shrunkSharpe: b.shrunkSharpe,
      shrunkWinRatePct: b.shrunkWinRatePct,
      integrityMultiplier: b.integrityMultiplier,
      originalityScore: ad?.originalityScore ?? 0.5,
      archetype: ad?.archetype ?? 'insufficient_sample',
      avgCorrelationToPod: round(avgCorrelationToPod, 4),
      marginalNEffContribution: round(marginalNEffContribution, 3),
      rawRank: b.rawRank,
      calibratedRank: b.calibratedRank,
    }
  })

  const denom = Math.sqrt(Math.max(1e-6, totalCorrMatrixSum))
  const expectedPodSharpe = k > 0 ? sumShrunkSharpe / denom : 0

  return {
    label,
    slug: encodeSuperteamSlug(podTraderIds, {
      factorHedge: config.factorHedgeEnabled,
    }),
    traderIds: podTraderIds,
    members,
    podSize: k,
    objectiveScore: round(objectiveScore, 4),
    nEff: round(nEff, 3),
    independenceRatio: k > 0 ? round(nEff / k, 4) : 0,
    eigenvalues,
    submatrix,
    avgPairwiseCorrelation: round(avgPairwiseCorrelation, 4),
    maxPairwiseCorrelation: round(Math.max(0, maxPairCorr), 4),
    expectedPodSharpe: round(expectedPodSharpe, 4),
    distinctAssetClasses: Array.from(distinctClassSet),
    avgIntegrity: k > 0 ? round(sumIntegrity / k, 4) : 0,
    avgOriginality: k > 0 ? round(sumOriginality / k, 4) : 0,
    domainTouristExposurePct:
      totalOpenPos > 0 ? round((touristOpenPos / totalOpenPos) * 100, 1) : 0,
  }
}

/**
 * Operationalizes Centaur's "What Is a Leaderboard Actually Worth?" Tetlock Superteam study.
 * Runs Greedy + 2-Opt Combinatorial Optimization to select a K-trader decorrelated pod,
 * computes exact Jacobi N_eff for Optimized vs Naive Top-K vs Custom pods, and recommends
 * best single-trader swaps.
 */
export function optimizeSuperteam(
  dataset: MetabookDataset,
  bayesian: BayesianAnalysisResult,
  alphaDecay: AlphaDecayAnalysisResult,
  config: ResolvedMetabookConfig,
): SuperteamAnalysisResult {
  const orderedTraders = [...bayesian.traders]
  const traderIds = orderedTraders.map((t) => t.traderId)
  const traderNames = orderedTraders.map((t) => t.name)
  const indexByTraderId = new Map<number, number>()
  traderIds.forEach((id, idx) => indexByTraderId.set(id, idx))

  const correlationMatrix = buildPairwiseCorrelationMatrix(
    dataset,
    traderIds,
    traderNames,
  )

  const n = traderIds.length
  const k = Math.min(config.superteamSize, n)

  // Candidate pool: prefer qualified positive-skill non-contrarians, fallback to all if < k
  let candidateIndices = traderIds
    .map((_, idx) => idx)
    .filter((idx) => {
      const tid = traderIds[idx]!
      const b = bayesian.byTraderId[tid]!
      const ad = alphaDecay.byTraderId[tid]
      return (
        b.scored30d >= 4 &&
        b.calibratedSkill > 0 &&
        ad?.archetype !== 'structural_contrarian'
      )
    })

  if (candidateIndices.length < k) {
    candidateIndices = traderIds.map((_, idx) => idx)
  }

  // Step 1: Greedy Construction
  const selected: number[] = []
  const selectedSet = new Set<number>()

  if (k > 0) {
    // Seed with best individual trader on skill * (0.6 + 0.4 * originality)
    let bestSeed = candidateIndices[0]!
    let bestSeedVal = -Infinity
    for (const idx of candidateIndices) {
      const tid = traderIds[idx]!
      const b = bayesian.byTraderId[tid]!
      const orig = alphaDecay.byTraderId[tid]?.originalityScore ?? 0.5
      const score = b.calibratedSkill * (0.6 + 0.4 * orig)
      if (score > bestSeedVal) {
        bestSeedVal = score
        bestSeed = idx
      }
    }
    selected.push(bestSeed)
    selectedSet.add(bestSeed)

    while (selected.length < k) {
      let bestCand = -1
      let bestObj = -Infinity
      for (const idx of candidateIndices) {
        if (selectedSet.has(idx)) continue
        const trial = [...selected, idx]
        const obj = computePodObjective(
          trial,
          traderIds,
          correlationMatrix.matrix,
          bayesian,
          alphaDecay,
          config.corrPenaltyLambda,
        )
        if (obj > bestObj) {
          bestObj = obj
          bestCand = idx
        }
      }
      if (bestCand === -1) break
      selected.push(bestCand)
      selectedSet.add(bestCand)
    }
  }

  // Step 2: 2-Opt Combinatorial Local Search (1-for-1 and 2-for-2 swaps)
  let currentObj = computePodObjective(
    selected,
    traderIds,
    correlationMatrix.matrix,
    bayesian,
    alphaDecay,
    config.corrPenaltyLambda,
  )

  for (let pass = 0; pass < 40; pass++) {
    let improved = false

    // 1-for-1 swaps
    for (let pos = 0; pos < selected.length; pos++) {
      for (const cand of candidateIndices) {
        if (selectedSet.has(cand)) continue
        const trial = [...selected]
        trial[pos] = cand
        const obj = computePodObjective(
          trial,
          traderIds,
          correlationMatrix.matrix,
          bayesian,
          alphaDecay,
          config.corrPenaltyLambda,
        )
        if (obj > currentObj + 1e-9) {
          selectedSet.delete(selected[pos]!)
          selected[pos] = cand
          selectedSet.add(cand)
          currentObj = obj
          improved = true
        }
      }
    }

    // 2-for-2 swaps (tractable for cohort size <= 40)
    if (!improved && candidateIndices.length <= 40 && selected.length >= 2) {
      const outside = candidateIndices.filter((c) => !selectedSet.has(c))
      outer: for (let p1 = 0; p1 < selected.length; p1++) {
        for (let p2 = p1 + 1; p2 < selected.length; p2++) {
          for (let o1 = 0; o1 < outside.length; o1++) {
            for (let o2 = o1 + 1; o2 < outside.length; o2++) {
              const trial = [...selected]
              trial[p1] = outside[o1]!
              trial[p2] = outside[o2]!
              const obj = computePodObjective(
                trial,
                traderIds,
                correlationMatrix.matrix,
                bayesian,
                alphaDecay,
                config.corrPenaltyLambda,
              )
              if (obj > currentObj + 1e-9) {
                selectedSet.delete(selected[p1]!)
                selectedSet.delete(selected[p2]!)
                selected[p1] = outside[o1]!
                selected[p2] = outside[o2]!
                selectedSet.add(outside[o1]!)
                selectedSet.add(outside[o2]!)
                currentObj = obj
                improved = true
                break outer
              }
            }
          }
        }
      }
    }

    if (!improved) break
  }

  // Sort selected members by calibratedSkill desc for clean display
  selected.sort(
    (a, b) =>
      bayesian.byTraderId[traderIds[b]!]!.calibratedSkill -
      bayesian.byTraderId[traderIds[a]!]!.calibratedSkill,
  )

  const optimizedPod = evaluatePod(
    `Decorrelated Superteam (Top-${k})`,
    selected,
    traderIds,
    correlationMatrix.matrix,
    bayesian,
    alphaDecay,
    config,
  )

  // Naive Top-K Trailing Leaderboard pod (ranked strictly by rawRank)
  const naiveIndices = [...bayesian.traders]
    .sort((a, b) => a.rawRank - b.rawRank)
    .slice(0, k)
    .map((t) => indexByTraderId.get(t.traderId)!)
    .filter((idx) => idx !== undefined)

  const naiveTopKPod = evaluatePod(
    `Naive Top-${k} Trailing Leaderboard`,
    naiveIndices,
    traderIds,
    correlationMatrix.matrix,
    bayesian,
    alphaDecay,
    config,
  )

  // Optional Custom Pod from user selection / /desk/[slug]
  let customPod: TraderPodEvaluation | null = null
  if (config.customTraderIds && config.customTraderIds.length > 0) {
    const customIndices = config.customTraderIds
      .map((id) => indexByTraderId.get(id))
      .filter((idx): idx is number => idx !== undefined)
    if (customIndices.length > 0) {
      customPod = evaluatePod(
        `Custom Desk Pod (${customIndices.length})`,
        customIndices,
        traderIds,
        correlationMatrix.matrix,
        bayesian,
        alphaDecay,
        config,
      )
    }
  }

  const activePod = customPod ?? optimizedPod

  // Compute Pod Swap Recommendations for activePod (or naive pod if activePod is already optimal and no higher N_eff swap exists)
  const activeIndices = activePod.traderIds
    .map((id) => indexByTraderId.get(id)!)
    .filter((idx) => idx !== undefined)
  const activeSet = new Set<number>(activeIndices)

  const swapCandidates: PodSwapRecommendation[] = []
  for (let pos = 0; pos < activeIndices.length; pos++) {
    const removeIdx = activeIndices[pos]!
    const removeTid = traderIds[removeIdx]!
    const removeTrader = bayesian.byTraderId[removeTid]!

    for (const addIdx of candidateIndices) {
      if (activeSet.has(addIdx)) continue
      const addTid = traderIds[addIdx]!
      const addTrader = bayesian.byTraderId[addTid]!

      const trial = [...activeIndices]
      trial[pos] = addIdx
      const trialEval = evaluatePod(
        'trial',
        trial,
        traderIds,
        correlationMatrix.matrix,
        bayesian,
        alphaDecay,
        config,
      )

      const deltaNEff = round(trialEval.nEff - activePod.nEff, 3)
      const deltaObj = round(
        trialEval.objectiveScore - activePod.objectiveScore,
        4,
      )
      const deltaSharpe = round(
        trialEval.expectedPodSharpe - activePod.expectedPodSharpe,
        4,
      )

      if (deltaObj > 0.001 || deltaNEff > 0.05) {
        const rationale =
          deltaObj > 0 && deltaNEff > 0
            ? `Boosts both Superteam score (+${deltaObj.toFixed(2)}) and effective independent bets (+${deltaNEff.toFixed(2)} N_eff) by adding ${addTrader.primaryAssetClass} diversification.`
            : deltaNEff > 0.05
              ? `Diversification trade-off: raises effective independent bets to ${trialEval.nEff.toFixed(2)} (+${deltaNEff.toFixed(2)} N_eff) via ${addTrader.primaryAssetClass} exposure.`
              : `Improves skill-weighted Superteam objective (+${deltaObj.toFixed(2)}) with higher calibrated Sharpe (${addTrader.shrunkSharpe.toFixed(2)}).`

        swapCandidates.push({
          removeTraderId: removeTid,
          removeTraderName: removeTrader.name,
          addTraderId: addTid,
          addTraderName: addTrader.name,
          deltaNEff,
          deltaObjectiveScore: deltaObj,
          deltaExpectedSharpe: deltaSharpe,
          resultingNEff: trialEval.nEff,
          rationale,
        })
      }
    }
  }

  swapCandidates.sort((a, b) => {
    // Prioritize swaps that increase objective + N_eff simultaneously
    const scoreA = a.deltaObjectiveScore * 1.5 + a.deltaNEff
    const scoreB = b.deltaObjectiveScore * 1.5 + b.deltaNEff
    return scoreB - scoreA
  })

  // Deduplicate by addTraderId to give varied recommendations
  const swapRecommendations: PodSwapRecommendation[] = []
  const seenAdd = new Set<number>()
  for (const rec of swapCandidates) {
    if (seenAdd.has(rec.addTraderId)) continue
    seenAdd.add(rec.addTraderId)
    swapRecommendations.push(rec)
    if (swapRecommendations.length >= 3) break
  }

  // Improvement stats: Optimized Superteam vs Naive Top-K
  const deltaNEff = round(optimizedPod.nEff - naiveTopKPod.nEff, 3)
  const nEffMultiple =
    naiveTopKPod.nEff > 0
      ? round(optimizedPod.nEff / naiveTopKPod.nEff, 2)
      : 1
  const deltaAvgCorrelation = round(
    optimizedPod.avgPairwiseCorrelation - naiveTopKPod.avgPairwiseCorrelation,
    4,
  )
  const deltaExpectedSharpe = round(
    optimizedPod.expectedPodSharpe - naiveTopKPod.expectedPodSharpe,
    4,
  )
  // Drawdown scales inversely with sqrt(N_eff) for equal-vol independent bets
  const ddRatio =
    optimizedPod.nEff > 0 && naiveTopKPod.nEff > 0
      ? 1 - Math.sqrt(naiveTopKPod.nEff / optimizedPod.nEff)
      : 0
  const estimatedDrawdownReductionPct = round(
    clamp(ddRatio * 100, -100, 95),
    1,
  )

  return {
    correlationMatrix,
    optimizedPod,
    naiveTopKPod,
    customPod,
    activePod,
    improvementVsNaive: {
      deltaNEff,
      nEffMultiple,
      deltaAvgCorrelation,
      deltaExpectedSharpe,
      estimatedDrawdownReductionPct,
      deltaIntegrity: round(
        optimizedPod.avgIntegrity - naiveTopKPod.avgIntegrity,
        4,
      ),
      deltaOriginality: round(
        optimizedPod.avgOriginality - naiveTopKPod.avgOriginality,
        4,
      ),
    },
    swapRecommendations,
  }
}
