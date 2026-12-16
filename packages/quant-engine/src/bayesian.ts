import type {
  Event,
  MetabookDataset,
  Position,
  ResolvedAssetClass,
  TraderDirectoryEntry,
  TraderStats,
} from '@metabook/centaur-client'
import { clamp, mean, round, sampleStdDev } from './math.js'
import { lookupRegimeAtTimestamp } from './regime.js'
import type {
  AssetClassCompetence,
  BayesianAnalysisResult,
  DomainTag,
  MarketRegime,
  MarketRegimeSnapshot,
  PositionDomainAudit,
  RegimeSkillStats,
  ResolvedMetabookConfig,
  TraderBayesianProfile,
} from './types.js'

export const BETA_PRIOR_ALPHA = 5
export const BETA_PRIOR_BETA = 5
export const SHARPE_SHRINKAGE_N0 = 8
export const INTEGRITY_UNBACKED_VIEW_LAMBDA = 0.5
export const REGIME_SHRINKAGE_N0 = 5
export const DOMAIN_TOURIST_THRESHOLD = 0.65

const ALL_ASSET_CLASSES: readonly ResolvedAssetClass[] = [
  'crypto',
  'stocks',
  'indices',
  'commodities',
  'fx',
  'other',
]

const ALL_REGIMES: readonly MarketRegime[] = [
  'trending_bull',
  'trending_bear',
  'high_vol_chop',
  'low_vol_range',
]

/**
 * Beta-Binomial Win-Rate Shrinkage:
 *   pHat = (wins + alpha0) / (scored + alpha0 + beta0)
 * Handles null win rates honestly (never coerces null to 0% win rate!).
 */
export function shrinkWinRate(
  rawWinRatePct: number | null,
  scoredPositions: number,
  alpha0 = BETA_PRIOR_ALPHA,
  beta0 = BETA_PRIOR_BETA,
): { shrunkWinRate: number; available: boolean } {
  const prior = alpha0 / (alpha0 + beta0)
  if (
    rawWinRatePct === null ||
    !Number.isFinite(rawWinRatePct) ||
    !Number.isFinite(scoredPositions) ||
    scoredPositions <= 0
  ) {
    return { shrunkWinRate: prior, available: false }
  }
  const p = clamp(rawWinRatePct / 100, 0, 1)
  const wins = p * scoredPositions
  const shrunkWinRate = (wins + alpha0) / (scoredPositions + alpha0 + beta0)
  return { shrunkWinRate: clamp(shrunkWinRate, 0, 1), available: true }
}

/**
 * Stein / Bayesian Sharpe Shrinkage:
 *   srHat = (scored / (scored + n0)) * sharpe
 * Handles null or < 2 scored positions honestly (Centaur unannualized Sharpe is null for < 2).
 */
export function shrinkSharpe(
  rawSharpe: number | null,
  scoredPositions: number,
  n0 = SHARPE_SHRINKAGE_N0,
): { shrunkSharpe: number; available: boolean } {
  if (
    rawSharpe === null ||
    !Number.isFinite(rawSharpe) ||
    !Number.isFinite(scoredPositions) ||
    scoredPositions < 2
  ) {
    return { shrunkSharpe: 0, available: false }
  }
  const weight = scoredPositions / (scoredPositions + n0)
  return { shrunkSharpe: weight * rawSharpe, available: true }
}

/**
 * Forensic Integrity Multiplier I_i in [0, 1]:
 *   I_i = (1 - N_retro / N_human_events) * (0.5 + 0.5 * N_pos / (N_pos + lambda * N_unbacked_views))
 * Penalizes retrospective after-the-fact bragging and talkers posting views with zero open skin in the game.
 */
export function computeIntegrityMultiplier(
  retrospectiveEvents: number,
  totalHumanEvents: number,
  positionsCount: number,
  unbackedViewsCount: number,
  lambda = INTEGRITY_UNBACKED_VIEW_LAMBDA,
): {
  integrityMultiplier: number
  retrospectiveRatio: number
  skinInTheGameRatio: number
} {
  const retroRatio =
    totalHumanEvents > 0
      ? clamp(retrospectiveEvents / totalHumanEvents, 0, 1)
      : 0

  const denom = positionsCount + lambda * unbackedViewsCount
  const skinRatio =
    positionsCount + unbackedViewsCount > 0
      ? clamp(positionsCount / (positionsCount + unbackedViewsCount), 0, 1)
      : 1

  const weightedSkin = denom > 0 ? clamp(positionsCount / denom, 0, 1) : 1
  const integrityMultiplier = clamp(
    (1 - retroRatio) * (0.5 + 0.5 * weightedSkin),
    0,
    1,
  )

  return {
    integrityMultiplier,
    retrospectiveRatio: retroRatio,
    skinInTheGameRatio: skinRatio,
  }
}

/**
 * In-Domain Competence Gate D_{i,c} in [0.2, 1.0]:
 * Operationalizes Centaur's -4.3% / -800 bps Domain-Tourist Penalty (Oct 29, 2026 blog).
 * Evaluates trader's historical focus share in asset class c plus per-class 30D track record.
 */
export function computeDomainCompetence(
  focusShare: number,
  classScoredCount: number,
  classMeanReturn30dPct: number | null,
  classWinRate30dPct: number | null,
): { competenceScore: number; tag: DomainTag } {
  const share = clamp(focusShare, 0, 1)
  let base: number
  if (share >= 0.4) {
    base = 1.0
  } else if (share >= 0.2) {
    base = 0.72 + 0.28 * ((share - 0.2) / 0.2)
  } else {
    base = 0.25 + 0.47 * (share / 0.2)
  }

  let adjusted = base
  if (classScoredCount >= 2 && classMeanReturn30dPct !== null) {
    if (classMeanReturn30dPct < -1.5) {
      // Empirical tourist drag penalty (e.g. -4.3% avg loss pushes competence toward 0.20 floor)
      const dragPenalty = clamp((-classMeanReturn30dPct - 1.5) * 0.045, 0, 0.35)
      adjusted -= dragPenalty
    } else if (
      classMeanReturn30dPct > 3.0 &&
      (classWinRate30dPct ?? 0) >= 55 &&
      classScoredCount >= 3
    ) {
      // Verified multi-asset competence bonus
      const specialistBonus = clamp((classMeanReturn30dPct - 3.0) * 0.025, 0, 0.25)
      adjusted += specialistBonus
    }
  }

  const competenceScore = clamp(adjusted, 0.2, 1.0)
  const tag: DomainTag =
    competenceScore < DOMAIN_TOURIST_THRESHOLD ? 'domain_tourist' : 'in_domain'
  return { competenceScore, tag }
}

function getBestPositionReturnPct(position: Position): number | null {
  const r30 = position.timeBasedPerformances['30D']
  if (r30 && r30.status === 'ready' && r30.returnPercentage !== null) {
    return r30.returnPercentage
  }
  const r7 = position.timeBasedPerformances['7D']
  if (r7 && r7.status === 'ready' && r7.returnPercentage !== null) {
    return r7.returnPercentage
  }
  return null
}

function indexOpeningEventsByPosition(events: readonly Event[]): Map<number, Event> {
  const map = new Map<number, Event>()
  for (const ev of events) {
    if (ev.type !== 'open') continue
    const existing = map.get(ev.positionId)
    if (!existing || Date.parse(ev.timeOfEvent) < Date.parse(existing.timeOfEvent)) {
      map.set(ev.positionId, ev)
    }
  }
  return map
}

/**
 * Computes full Empirical Bayes calibration, Forensic Integrity, Domain-Tourist Gate,
 * Regime-Conditioned Skill, and Raw-vs-Calibrated Rank Deltas across all traders.
 */
export function computeBayesianCalibration(
  dataset: MetabookDataset,
  regime: MarketRegimeSnapshot,
  config: ResolvedMetabookConfig,
): BayesianAnalysisResult {
  const assetClassByAssetId = new Map<number, ResolvedAssetClass>()
  const assetSymbolByAssetId = new Map<number, string>()
  for (const asset of dataset.assets) {
    assetClassByAssetId.set(asset.id, asset.resolvedAssetClass)
    assetSymbolByAssetId.set(asset.id, asset.symbol)
  }

  const traderDirById = new Map<number, TraderDirectoryEntry>()
  for (const t of dataset.traders) {
    traderDirById.set(t.id, t)
  }

  const statsByTraderId = new Map<number, TraderStats>()
  for (const s of dataset.traderStats) {
    statsByTraderId.set(s.traderId, s)
  }

  const allTraderIds = Array.from(
    new Set<number>([
      ...dataset.traders.map((t) => t.id),
      ...dataset.traderStats.map((s) => s.traderId),
      ...dataset.openPositions.map((p) => p.traderId),
      ...dataset.positions.map((p) => p.traderId),
    ]),
  ).sort((a, b) => a - b)

  const openingEventByPosId = indexOpeningEventsByPosition(dataset.events)

  // Group events, views, positions, openPositions by traderId
  const eventsByTrader = new Map<number, Event[]>()
  for (const ev of dataset.events) {
    const arr = eventsByTrader.get(ev.traderId)
    if (arr) arr.push(ev)
    else eventsByTrader.set(ev.traderId, [ev])
  }

  const viewsByTrader = new Map<number, typeof dataset.views>()
  for (const v of dataset.views) {
    const arr = viewsByTrader.get(v.traderId)
    if (arr) arr.push(v)
    else viewsByTrader.set(v.traderId, [v])
  }

  const positionsByTrader = new Map<number, Position[]>()
  for (const p of dataset.positions) {
    const arr = positionsByTrader.get(p.traderId)
    if (arr) arr.push(p)
    else positionsByTrader.set(p.traderId, [p])
  }

  const openPositionsByTrader = new Map<number, typeof dataset.openPositions>()
  for (const p of dataset.openPositions) {
    const arr = openPositionsByTrader.get(p.traderId)
    if (arr) arr.push(p)
    else openPositionsByTrader.set(p.traderId, [p])
  }

  const profiles: TraderBayesianProfile[] = []

  for (const traderId of allTraderIds) {
    const dir = traderDirById.get(traderId)
    const stats = statsByTraderId.get(traderId)
    const source = dir?.source ?? stats?.source ?? null
    const traderEvents = eventsByTrader.get(traderId) ?? []
    const traderViews = viewsByTrader.get(traderId) ?? []
    const traderPositions = positionsByTrader.get(traderId) ?? []
    const traderOpenPositions = openPositionsByTrader.get(traderId) ?? []

    // 1. Beta-Binomial Win-Rate & Stein Sharpe Shrinkage from 30D stats
    const perf30 = stats?.summary.timeBasedPerformances['30D']
    const sampled30d = perf30?.coverage.sampledPositionsCount ?? traderPositions.length
    const scored30d = perf30?.coverage.scoredPositionsCount ?? 0
    const coverageRatio30d =
      perf30?.coverage.ratio ?? (sampled30d > 0 ? scored30d / sampled30d : 0)

    const rawWinRatePct = perf30?.winRatePercentage ?? null
    const rawAvgReturn30dPct = perf30?.averageReturnPercentage ?? null
    const rawMedianReturn30dPct = perf30?.medianReturnPercentage ?? null
    const rawSharpe30d = perf30?.sharpeRatio ?? null

    const { shrunkWinRate, available: winRateAvailable } = shrinkWinRate(
      rawWinRatePct,
      scored30d,
    )
    const { shrunkSharpe, available: sharpeAvailable } = shrinkSharpe(
      rawSharpe30d,
      scored30d,
    )

    // 2. Forensic Integrity Multiplier I_i
    let autoGeneratedEvents = 0
    let assumedEvents = 0
    let retrospectiveEvents = 0
    let totalHumanEvents = 0
    for (const ev of traderEvents) {
      if (ev.autoGenerated) {
        autoGeneratedEvents++
        continue
      }
      totalHumanEvents++
      if (ev.assumed) assumedEvents++
      if (ev.retrospective) retrospectiveEvents++
    }

    // Deduplicate total real positions held/opened by this trader
    const uniquePosIds = new Set<number>()
    for (const p of traderPositions) uniquePosIds.add(p.id)
    for (const p of traderOpenPositions) uniquePosIds.add(p.id)
    const positionsCount = Math.max(uniquePosIds.size, perf30?.positionsCount ?? 0)

    // Determine unbacked views: views with no matching (assetId, direction) position within ±7 days
    const allPosMeta = [
      ...traderPositions.map((p) => ({
        assetId: p.assetId,
        direction: p.direction,
        ts: Date.parse(p.openAt),
      })),
      ...traderOpenPositions.map((p) => ({
        assetId: p.assetId,
        direction: p.direction,
        ts: Date.parse(p.openAt),
      })),
    ]
    const SEVEN_DAYS_MS = 7 * 86_400_000
    let unbackedViewsCount = 0
    for (const view of traderViews) {
      const vTs = Date.parse(view.writtenAt)
      const backed = allPosMeta.some(
        (pm) =>
          pm.assetId === view.assetId &&
          pm.direction === view.direction &&
          (!Number.isFinite(vTs) ||
            !Number.isFinite(pm.ts) ||
            Math.abs(pm.ts - vTs) <= SEVEN_DAYS_MS),
      )
      if (!backed) unbackedViewsCount++
    }

    const { integrityMultiplier, retrospectiveRatio, skinInTheGameRatio } =
      computeIntegrityMultiplier(
        retrospectiveEvents,
        totalHumanEvents,
        positionsCount,
        unbackedViewsCount,
      )
    const talkToActionRatio =
      positionsCount > 0
        ? traderViews.length / positionsCount
        : traderViews.length

    // 3. In-Domain Competence Gate D_{i,c} across all 6 resolved asset classes
    const focusShareByClass: Record<ResolvedAssetClass, number> = {
      crypto: 0,
      stocks: 0,
      indices: 0,
      commodities: 0,
      fx: 0,
      other: 0,
    }
    const posCountByClass: Record<ResolvedAssetClass, number> = {
      crypto: 0,
      stocks: 0,
      indices: 0,
      commodities: 0,
      fx: 0,
      other: 0,
    }

    const assetFocus = stats?.summary.assetFocus ?? []
    if (assetFocus.length > 0) {
      let totalShare = 0
      for (const af of assetFocus) {
        const cls = assetClassByAssetId.get(af.assetId) ?? 'other'
        focusShareByClass[cls] += af.sharePercentage
        posCountByClass[cls] += af.positionsCount
        totalShare += af.sharePercentage
      }
      const norm = totalShare > 1.5 ? totalShare : 100
      for (const cls of ALL_ASSET_CLASSES) {
        focusShareByClass[cls] = clamp(focusShareByClass[cls] / norm, 0, 1)
      }
    } else if (traderPositions.length + traderOpenPositions.length > 0) {
      const combined = [...traderPositions, ...traderOpenPositions]
      for (const p of combined) {
        const cls = assetClassByAssetId.get(p.assetId) ?? 'other'
        posCountByClass[cls] += 1
      }
      for (const cls of ALL_ASSET_CLASSES) {
        focusShareByClass[cls] = posCountByClass[cls] / combined.length
      }
    }

    // Per-class 30D performance from historical positions (excluding autoGenerated and optionally retrospective)
    const classReturns: Record<ResolvedAssetClass, number[]> = {
      crypto: [],
      stocks: [],
      indices: [],
      commodities: [],
      fx: [],
      other: [],
    }
    for (const p of traderPositions) {
      const openEv = openingEventByPosId.get(p.id)
      if (openEv?.autoGenerated) continue
      if (config.excludeRetrospective && openEv?.retrospective) continue
      const cls = assetClassByAssetId.get(p.assetId) ?? 'other'
      const ret = getBestPositionReturnPct(p)
      if (ret !== null) {
        classReturns[cls].push(ret)
      }
    }

    const classCompetence = {} as Record<ResolvedAssetClass, AssetClassCompetence>
    let primaryAssetClass: ResolvedAssetClass = 'crypto'
    let highestFocus = -1

    for (const cls of ALL_ASSET_CLASSES) {
      const rets = classReturns[cls]
      const classMeanRet = rets.length > 0 ? mean(rets) : null
      const classWinRate =
        rets.length > 0
          ? (rets.filter((r) => r > 0).length / rets.length) * 100
          : null
      const focusShare = focusShareByClass[cls]
      if (focusShare > highestFocus) {
        highestFocus = focusShare
        primaryAssetClass = cls
      }

      const { competenceScore, tag } = computeDomainCompetence(
        focusShare,
        rets.length,
        classMeanRet,
        classWinRate,
      )

      classCompetence[cls] = {
        assetClass: cls,
        focusShare: round(focusShare, 4),
        positionsCount: posCountByClass[cls],
        scoredCount: rets.length,
        meanReturn30dPct: classMeanRet !== null ? round(classMeanRet, 2) : null,
        winRate30dPct: classWinRate !== null ? round(classWinRate, 2) : null,
        competenceScore: round(competenceScore, 4),
        tag,
      }
    }

    // 4. Regime-Conditioned Skill via hierarchical shrinkage
    const returnsByRegime: Record<MarketRegime, number[]> = {
      trending_bull: [],
      trending_bear: [],
      high_vol_chop: [],
      low_vol_range: [],
    }

    for (const p of traderPositions) {
      const openEv = openingEventByPosId.get(p.id)
      if (openEv?.autoGenerated) continue
      if (config.excludeRetrospective && openEv?.retrospective) continue
      const ret = getBestPositionReturnPct(p)
      if (ret === null) continue
      const posRegime = lookupRegimeAtTimestamp(
        regime.timeline,
        p.openAt,
        regime.current,
      )
      returnsByRegime[posRegime].push(ret)
    }

    const regimeSkills = {} as Record<MarketRegime, RegimeSkillStats>
    for (const r of ALL_REGIMES) {
      const rets = returnsByRegime[r]
      const n = rets.length
      const rawMeanRet = n > 0 ? mean(rets) : null
      const rawWr =
        n > 0 ? (rets.filter((v) => v > 0).length / n) * 100 : null
      const sd = n >= 2 ? sampleStdDev(rets) : 0
      const rawRegimeSharpe =
        n >= 2 && sd > 1e-9 && rawMeanRet !== null ? rawMeanRet / sd : null

      let shrunkRegimeSharpe: number
      let isFallbackToGlobal: boolean
      if (n < 3 || rawRegimeSharpe === null) {
        shrunkRegimeSharpe = shrunkSharpe
        isFallbackToGlobal = true
      } else {
        const wRegime = n / (n + REGIME_SHRINKAGE_N0)
        shrunkRegimeSharpe =
          wRegime * rawRegimeSharpe + (1 - wRegime) * shrunkSharpe
        isFallbackToGlobal = false
      }

      regimeSkills[r] = {
        regime: r,
        sampleCount: n,
        rawMeanReturnPct: rawMeanRet !== null ? round(rawMeanRet, 2) : null,
        rawWinRatePct: rawWr !== null ? round(rawWr, 2) : null,
        rawSharpe: rawRegimeSharpe !== null ? round(rawRegimeSharpe, 4) : null,
        shrunkRegimeSharpe: round(shrunkRegimeSharpe, 4),
        isFallbackToGlobal,
      }
    }

    const activeRegimeSharpe = regimeSkills[regime.current].shrunkRegimeSharpe

    // 5. Composite Calibrated Skill & Raw Leaderboard Score
    const winEdge = (shrunkWinRate - 0.5) * 3.0
    const baseSkill =
      0.55 * shrunkSharpe + 0.25 * activeRegimeSharpe + 0.2 * winEdge
    // Integrity multiplier scales positive skill cleanly; preserves negative sign on contrarians
    const effectiveIntegrity = config.excludeRetrospective
      ? integrityMultiplier
      : 0.5 + 0.5 * skinInTheGameRatio
    const calibratedSkill =
      baseSkill >= 0 ? baseSkill * effectiveIntegrity : baseSkill

    // Raw trailing leaderboard score mirrors naive ROI-chasing leaderboards
    const rawLeaderboardScore =
      rawAvgReturn30dPct !== null
        ? rawAvgReturn30dPct
        : rawSharpe30d !== null
          ? rawSharpe30d * 10
          : rawWinRatePct !== null
            ? rawWinRatePct - 50
            : null

    profiles.push({
      traderId,
      name: dir?.name ?? `Trader #${traderId}`,
      slug: dir?.slug ?? null,
      handle: source?.handle ?? null,
      platform: source?.platform ?? null,
      audienceCount: source?.audienceCount ?? null,
      tags: stats?.tags ?? [],
      sampled30d,
      scored30d,
      coverageRatio30d: round(coverageRatio30d, 4),
      rawWinRatePct: rawWinRatePct !== null ? round(rawWinRatePct, 2) : null,
      winRateAvailable,
      shrunkWinRate: round(shrunkWinRate, 4),
      shrunkWinRatePct: round(shrunkWinRate * 100, 2),
      rawAvgReturn30dPct:
        rawAvgReturn30dPct !== null ? round(rawAvgReturn30dPct, 2) : null,
      rawMedianReturn30dPct:
        rawMedianReturn30dPct !== null ? round(rawMedianReturn30dPct, 2) : null,
      rawSharpe30d: rawSharpe30d !== null ? round(rawSharpe30d, 4) : null,
      sharpeAvailable,
      shrunkSharpe: round(shrunkSharpe, 4),
      integrityMultiplier: round(integrityMultiplier, 4),
      retrospectiveEvents,
      totalHumanEvents,
      autoGeneratedEvents,
      assumedEvents,
      retrospectiveRatio: round(retrospectiveRatio, 4),
      positionsCount,
      viewsCount: traderViews.length,
      unbackedViewsCount,
      talkToActionRatio: round(talkToActionRatio, 2),
      skinInTheGameRatio: round(skinInTheGameRatio, 4),
      primaryAssetClass,
      classCompetence,
      domainTouristOpenPositions: 0,
      inDomainOpenPositions: 0,
      regimeSkills,
      activeRegimeSharpe: round(activeRegimeSharpe, 4),
      calibratedSkill: round(calibratedSkill, 4),
      rawLeaderboardScore:
        rawLeaderboardScore !== null ? round(rawLeaderboardScore, 2) : null,
      rawRank: 0,
      calibratedRank: 0,
      rankDelta: 0,
    })
  }

  // Assign Raw Leaderboard Rank (descending rawLeaderboardScore, nulls last, tie-break by traderId)
  const rawSorted = [...profiles].sort((a, b) => {
    if (a.rawLeaderboardScore === null && b.rawLeaderboardScore === null) {
      return a.traderId - b.traderId
    }
    if (a.rawLeaderboardScore === null) return 1
    if (b.rawLeaderboardScore === null) return -1
    if (b.rawLeaderboardScore !== a.rawLeaderboardScore) {
      return b.rawLeaderboardScore - a.rawLeaderboardScore
    }
    return (b.rawWinRatePct ?? -1) - (a.rawWinRatePct ?? -1)
  })
  rawSorted.forEach((p, idx) => {
    p.rawRank = idx + 1
  })

  // Assign Bayesian Calibrated Rank (descending calibratedSkill)
  const calibratedSorted = [...profiles].sort((a, b) => {
    if (b.calibratedSkill !== a.calibratedSkill) {
      return b.calibratedSkill - a.calibratedSkill
    }
    return a.traderId - b.traderId
  })
  calibratedSorted.forEach((p, idx) => {
    p.calibratedRank = idx + 1
    p.rankDelta = p.rawRank - p.calibratedRank
  })

  const byTraderId: Record<number, TraderBayesianProfile> = {}
  for (const p of calibratedSorted) {
    byTraderId[p.traderId] = p
  }

  // Audit every open position for In-Domain vs Domain-Tourist
  const openPositionAudits: PositionDomainAudit[] = []
  let domainTouristOpenPositions = 0

  for (const pos of dataset.openPositions) {
    const profile = byTraderId[pos.traderId]
    if (!profile) continue
    const assetClass = assetClassByAssetId.get(pos.assetId) ?? 'other'
    const assetSymbol = assetSymbolByAssetId.get(pos.assetId) ?? `ASSET-${pos.assetId}`
    const comp = profile.classCompetence[assetClass]
    if (comp.tag === 'domain_tourist') {
      profile.domainTouristOpenPositions++
      domainTouristOpenPositions++
    } else {
      profile.inDomainOpenPositions++
    }

    openPositionAudits.push({
      positionId: pos.id,
      traderId: pos.traderId,
      traderName: profile.name,
      assetId: pos.assetId,
      assetSymbol,
      assetClass,
      direction: pos.direction,
      traderPrimaryClass: profile.primaryAssetClass,
      classFocusShare: comp.focusShare,
      domainCompetence: comp.competenceScore,
      domainTag: comp.tag,
      confidencePenaltyPct: round((1 - comp.competenceScore) * 100, 1),
      openReturnPct:
        pos.currentReturnPercentage !== null
          ? round(pos.currentReturnPercentage, 2)
          : null,
    })
  }

  // Summary highlights
  const qualifiedTraders = calibratedSorted.filter((p) => p.scored30d >= 5).length
  const flaggedRetrospectiveTraders = calibratedSorted.filter(
    (p) => p.retrospectiveRatio >= 0.15,
  ).length
  const flaggedTalkersCount = calibratedSorted.filter(
    (p) => p.talkToActionRatio >= 1.5 && p.unbackedViewsCount >= 3,
  ).length

  let largestDropProfile: TraderBayesianProfile | null = null
  let largestRiseProfile: TraderBayesianProfile | null = null
  for (const p of calibratedSorted) {
    if (!largestDropProfile || p.rankDelta < largestDropProfile.rankDelta) {
      largestDropProfile = p
    }
    if (!largestRiseProfile || p.rankDelta > largestRiseProfile.rankDelta) {
      largestRiseProfile = p
    }
  }

  return {
    traders: calibratedSorted,
    byTraderId,
    openPositionAudits,
    summary: {
      totalTraders: calibratedSorted.length,
      qualifiedTraders,
      flaggedRetrospectiveTraders,
      flaggedTalkersCount,
      totalOpenPositions: openPositionAudits.length,
      domainTouristOpenPositions,
      largestRankDrop:
        largestDropProfile && largestDropProfile.rankDelta < 0
          ? {
              traderId: largestDropProfile.traderId,
              name: largestDropProfile.name,
              rawRank: largestDropProfile.rawRank,
              calibratedRank: largestDropProfile.calibratedRank,
              rankDelta: largestDropProfile.rankDelta,
            }
          : null,
      largestRankRise:
        largestRiseProfile && largestRiseProfile.rankDelta > 0
          ? {
              traderId: largestRiseProfile.traderId,
              name: largestRiseProfile.name,
              rawRank: largestRiseProfile.rawRank,
              calibratedRank: largestRiseProfile.calibratedRank,
              rankDelta: largestRiseProfile.rankDelta,
            }
          : null,
    },
  }
}
