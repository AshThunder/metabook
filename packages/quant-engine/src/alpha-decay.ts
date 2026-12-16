import type {
  Event,
  MetabookDataset,
  TraderDirection,
  TraderStats,
} from '@metabook/centaur-client'
import { clamp, mean, round } from './math.js'
import type {
  AlphaDecayAnalysisResult,
  BayesianAnalysisResult,
  OpenPositionTimingSignal,
  OriginalityQuartile,
  ResolvedMetabookConfig,
  TraderAlphaDecayProfile,
  TraderArchetype,
} from './types.js'

const TWENTY_FOUR_HOURS_MS = 24 * 3_600_000

interface NormalizedCall {
  positionId: number
  traderId: number
  assetId: number
  direction: TraderDirection
  openAtMs: number
}

function estimateHalfLifeHours(
  r1d: number | null,
  r7d: number | null,
  r30d: number | null,
): number | null {
  if (r1d === null) return null

  // Fast-decay case: strong 1D pop fading by 7D or 30D
  if (r1d > 0.5) {
    if (r7d !== null && r7d < r1d) {
      const ratio = clamp(r7d / r1d, 0.05, 0.96)
      // 1D (24h) -> 7D (168h) = 144h interval
      const hl = (144 * Math.LN2) / -Math.log(ratio)
      return round(clamp(hl, 4, 720), 1)
    }
    if (r30d !== null && r30d < r1d) {
      const ratio = clamp(r30d / r1d, 0.05, 0.96)
      // 1D (24h) -> 30D (720h) = 696h interval
      const hl = (696 * Math.LN2) / -Math.log(ratio)
      return round(clamp(hl, 6, 720), 1)
    }
  }

  // Slow-drift compounding case: alpha grows from 1D -> 7D -> 30D
  if (r30d !== null && r7d !== null && r30d > r7d && r30d > r1d && r30d > 1.0) {
    return 720
  }

  if (r30d !== null && r30d > 0) {
    return 360
  }

  return null
}

function selectPeakHorizon(
  r1d: number | null,
  r7d: number | null,
  r30d: number | null,
): '1D' | '7D' | '30D' | null {
  const candidates: Array<{ h: '1D' | '7D' | '30D'; val: number }> = []
  if (r1d !== null) candidates.push({ h: '1D', val: r1d })
  if (r7d !== null) candidates.push({ h: '7D', val: r7d })
  if (r30d !== null) candidates.push({ h: '30D', val: r30d })
  if (candidates.length === 0) return null
  candidates.sort((a, b) => b.val - a.val)
  return candidates[0]!.h
}

export function classifyTraderArchetype(params: {
  scored30d: number
  shrunkSharpe: number
  r1d: number | null
  r7d: number | null
  r30d: number | null
  decaySlope: number | null
}): { archetype: TraderArchetype; eligibleForAutoInversion: boolean } {
  const { scored30d, shrunkSharpe, r1d, r7d, r30d, decaySlope } = params

  if (scored30d < 4 || (r1d === null && r7d === null && r30d === null)) {
    return { archetype: 'insufficient_sample', eligibleForAutoInversion: false }
  }

  // Exact structural contrarian condition
  if (shrunkSharpe < -0.45 && scored30d >= 8) {
    return { archetype: 'structural_contrarian', eligibleForAutoInversion: true }
  }

  // Fast-decay momentum: strong 1D move that erodes significantly by 7D/30D
  if (
    r1d !== null &&
    r1d > 0.6 &&
    ((decaySlope !== null && decaySlope < -1.0) ||
      (r7d !== null && r7d < r1d * 0.7 && (r30d === null || r30d < r1d)) ||
      (r7d !== null && r30d !== null && r30d < r7d * 0.6 && r30d < r1d))
  ) {
    return { archetype: 'fast_decay_momentum', eligibleForAutoInversion: false }
  }

  // Slow-drift compounder: modest/early 1D entry that compounds steadily across 7D -> 30D
  if (
    r30d !== null &&
    r7d !== null &&
    r1d !== null &&
    r1d < 2.5 &&
    r30d > r7d &&
    r30d > 2.0 &&
    decaySlope !== null &&
    decaySlope >= 1.5
  ) {
    return { archetype: 'slow_drift_compounder', eligibleForAutoInversion: false }
  }

  // Negative decay slope even with smaller 1D pop
  if (decaySlope !== null && decaySlope < -2.0 && (r1d ?? 0) > 0) {
    return { archetype: 'fast_decay_momentum', eligibleForAutoInversion: false }
  }

  return { archetype: 'consistent_alpha', eligibleForAutoInversion: false }
}

function buildRecommendedAction(
  archetype: TraderArchetype,
  originalityScore: number,
  halfLifeHours: number | null,
): string {
  switch (archetype) {
    case 'fast_decay_momentum':
      return `Fast-decay edge (half-life ~${halfLifeHours ?? 18}h): execute <1h or skip/fade stale entries.`
    case 'slow_drift_compounder':
      return `Slow-drift compounder (originality ${Math.round(originalityScore * 100)}%): ideal for pullback / better-than-trader entry windows.`
    case 'consistent_alpha':
      return `Consistent multi-horizon alpha: core candidate for Bayesian Superteam weighting.`
    case 'structural_contrarian':
      return `Statistically significant negative-alpha profile: eligible for systematic contrarian inversion.`
    case 'insufficient_sample':
      return `Insufficient settled 30D sample (<4 scored): shrunk toward prior; withhold full sizing.`
  }
}

function computeFreshnessWeight(
  archetype: TraderArchetype,
  hoursSinceOpen: number,
  halfLifeHours: number | null,
  betterThanTraderEntry: boolean,
): number {
  const h = Math.max(0, hoursSinceOpen)
  switch (archetype) {
    case 'fast_decay_momentum': {
      const tau = Math.max(6, halfLifeHours ?? 18)
      return round(clamp(Math.exp((-Math.LN2 * h) / tau), 0.12, 1.0), 4)
    }
    case 'slow_drift_compounder': {
      const base = clamp(Math.exp(-h / 480), 0.55, 1.0)
      return round(betterThanTraderEntry ? Math.min(1.15, base * 1.15) : base, 4)
    }
    case 'consistent_alpha':
      return round(clamp(Math.exp(-h / 240), 0.35, 1.0), 4)
    case 'structural_contrarian':
      return round(clamp(Math.exp(-h / 180), 0.35, 1.0), 4)
    case 'insufficient_sample':
      return 0.45
  }
}

/**
 * Analyzes 1D -> 7D -> 30D alpha-decay term structures, classifies trader archetypes,
 * computes First-Caller Originality O_i & avgLeadHours (operationalizing Centaur's
 * +500 bps original-quartile study), and flags Better-Than-Trader Entry opportunities.
 */
export function computeAlphaDecayAndOriginality(
  dataset: MetabookDataset,
  bayesian: BayesianAnalysisResult,
  config: ResolvedMetabookConfig,
): AlphaDecayAnalysisResult {
  const statsByTraderId = new Map<number, TraderStats>()
  for (const s of dataset.traderStats) {
    statsByTraderId.set(s.traderId, s)
  }

  const assetSymbolById = new Map<number, string>()
  for (const a of dataset.assets) {
    assetSymbolById.set(a.id, a.symbol)
  }

  const openEventByPosId = new Map<number, Event>()
  for (const ev of dataset.events) {
    if (ev.type !== 'open') continue
    const prev = openEventByPosId.get(ev.positionId)
    if (!prev || Date.parse(ev.timeOfEvent) < Date.parse(prev.timeOfEvent)) {
      openEventByPosId.set(ev.positionId, ev)
    }
  }

  // Deduplicate all historical + open calls for First-Caller Originality O_i
  const callByPosId = new Map<number, NormalizedCall>()
  const ingestPosition = (p: {
    id: number
    traderId: number
    assetId: number
    direction: TraderDirection
    openAt: string
  }): void => {
    const openEv = openEventByPosId.get(p.id)
    if (openEv?.autoGenerated) return
    if (config.excludeRetrospective && openEv?.retrospective) return
    const ms = Date.parse(p.openAt)
    if (!Number.isFinite(ms)) return
    if (!callByPosId.has(p.id)) {
      callByPosId.set(p.id, {
        positionId: p.id,
        traderId: p.traderId,
        assetId: p.assetId,
        direction: p.direction,
        openAtMs: ms,
      })
    }
  }
  for (const p of dataset.positions) ingestPosition(p)
  for (const p of dataset.openPositions) ingestPosition(p)

  // Group calls by (assetId, direction)
  const callsByKey = new Map<string, NormalizedCall[]>()
  for (const call of callByPosId.values()) {
    const key = `${call.assetId}:${call.direction}`
    const arr = callsByKey.get(key)
    if (arr) arr.push(call)
    else callsByKey.set(key, [call])
  }

  // Accumulate per-trader originality and peer lead-time metrics
  const traderCallScores = new Map<
    number,
    {
      scores: number[]
      leadsHours: number[]
      firstCalls: number
      clusteredCalls: number
      followedCalls: number
      soloCalls: number
    }
  >()

  const getBucket = (traderId: number) => {
    let b = traderCallScores.get(traderId)
    if (!b) {
      b = {
        scores: [],
        leadsHours: [],
        firstCalls: 0,
        clusteredCalls: 0,
        followedCalls: 0,
        soloCalls: 0,
      }
      traderCallScores.set(traderId, b)
    }
    return b
  }

  for (const group of callsByKey.values()) {
    group.sort((a, b) => a.openAtMs - b.openAtMs)
    for (let i = 0; i < group.length; i++) {
      const call = group[i]!
      const peers: NormalizedCall[] = []
      for (let j = 0; j < group.length; j++) {
        if (i === j) continue
        const other = group[j]!
        if (other.traderId === call.traderId) continue
        if (Math.abs(other.openAtMs - call.openAtMs) <= TWENTY_FOUR_HOURS_MS) {
          peers.push(other)
        }
      }

      const bucket = getBucket(call.traderId)
      if (peers.length === 0) {
        bucket.soloCalls++
        bucket.scores.push(0.95)
      } else {
        bucket.clusteredCalls++
        let earliestPeerMs = Infinity
        let sumPeerMs = 0
        for (const peer of peers) {
          if (peer.openAtMs < earliestPeerMs) earliestPeerMs = peer.openAtMs
          sumPeerMs += peer.openAtMs
        }
        const avgPeerMs = sumPeerMs / peers.length
        const leadHours = (avgPeerMs - call.openAtMs) / 3_600_000
        bucket.leadsHours.push(leadHours)

        // First caller (within 30m of earliest or strictly earlier)
        if (call.openAtMs <= earliestPeerMs + 30 * 60_000) {
          bucket.firstCalls++
          bucket.scores.push(1.0)
        } else {
          const lagAfterFirstHours = (call.openAtMs - earliestPeerMs) / 3_600_000
          if (lagAfterFirstHours >= 1.0) {
            bucket.followedCalls++
          }
          // Linear decay from 0.90 at 0h lag down to 0.05 at 24h lag
          const score = clamp(1 - lagAfterFirstHours / 24, 0.05, 0.95)
          bucket.scores.push(score)
        }
      }
    }
  }

  const profiles: TraderAlphaDecayProfile[] = []
  const archetypeCounts: Record<TraderArchetype, number> = {
    fast_decay_momentum: 0,
    slow_drift_compounder: 0,
    consistent_alpha: 0,
    structural_contrarian: 0,
    insufficient_sample: 0,
  }

  for (const bProfile of bayesian.traders) {
    const stats = statsByTraderId.get(bProfile.traderId)
    const p1 = stats?.summary.timeBasedPerformances['1D']
    const p7 = stats?.summary.timeBasedPerformances['7D']
    const p30 = stats?.summary.timeBasedPerformances['30D']

    const r1d = p1?.averageReturnPercentage ?? null
    const r7d = p7?.averageReturnPercentage ?? null
    const r30d = p30?.averageReturnPercentage ?? null
    const decaySlope =
      r30d !== null && r1d !== null ? round(r30d - r1d, 2) : null
    const halfLifeHours = estimateHalfLifeHours(r1d, r7d, r30d)
    const peakHorizon = selectPeakHorizon(r1d, r7d, r30d)

    const { archetype, eligibleForAutoInversion } = classifyTraderArchetype({
      scored30d: bProfile.scored30d,
      shrunkSharpe: bProfile.shrunkSharpe,
      r1d,
      r7d,
      r30d,
      decaySlope,
    })
    archetypeCounts[archetype]++

    const callStats = traderCallScores.get(bProfile.traderId)
    const totalTrackedCalls = callStats?.scores.length ?? 0
    // Mild Bayesian smoothing toward 0.55 for very thin call counts
    const rawOrigSum =
      callStats?.scores.reduce((acc, val) => acc + val, 0) ?? 0
    const originalityScore = clamp(
      (rawOrigSum + 0.55 * 1.5) / (totalTrackedCalls + 1.5),
      0,
      1,
    )
    const avgLeadHours =
      callStats && callStats.leadsHours.length > 0
        ? mean(callStats.leadsHours)
        : 0
    const firstCallerRate =
      callStats && callStats.clusteredCalls > 0
        ? callStats.firstCalls / callStats.clusteredCalls
        : totalTrackedCalls > 0
          ? 1
          : 0.5
    const followRate24h =
      callStats && totalTrackedCalls > 0
        ? callStats.followedCalls / totalTrackedCalls
        : 0

    profiles.push({
      traderId: bProfile.traderId,
      name: bProfile.name,
      return1dPct: r1d !== null ? round(r1d, 2) : null,
      return7dPct: r7d !== null ? round(r7d, 2) : null,
      return30dPct: r30d !== null ? round(r30d, 2) : null,
      winRate1dPct:
        p1?.winRatePercentage !== null && p1?.winRatePercentage !== undefined
          ? round(p1.winRatePercentage, 2)
          : null,
      winRate7dPct:
        p7?.winRatePercentage !== null && p7?.winRatePercentage !== undefined
          ? round(p7.winRatePercentage, 2)
          : null,
      winRate30dPct:
        p30?.winRatePercentage !== null && p30?.winRatePercentage !== undefined
          ? round(p30.winRatePercentage, 2)
          : null,
      sharpe1d:
        p1?.sharpeRatio !== null && p1?.sharpeRatio !== undefined
          ? round(p1.sharpeRatio, 4)
          : null,
      sharpe7d:
        p7?.sharpeRatio !== null && p7?.sharpeRatio !== undefined
          ? round(p7.sharpeRatio, 4)
          : null,
      sharpe30d:
        p30?.sharpeRatio !== null && p30?.sharpeRatio !== undefined
          ? round(p30.sharpeRatio, 4)
          : null,
      decaySlope,
      halfLifeHours,
      peakHorizon,
      archetype,
      eligibleForAutoInversion,
      originalityScore: round(originalityScore, 4),
      originalityQuartile: 'Q2_early',
      avgLeadHours: round(avgLeadHours, 2),
      firstCallerRate: round(firstCallerRate, 4),
      followRate24h: round(followRate24h, 4),
      clusteredCallsCount: callStats?.clusteredCalls ?? 0,
      soloCallsCount: callStats?.soloCalls ?? 0,
      recommendedAction: buildRecommendedAction(
        archetype,
        originalityScore,
        halfLifeHours,
      ),
    })
  }

  // Assign originality quartiles across cohort
  const byOrig = [...profiles].sort((a, b) => {
    if (b.originalityScore !== a.originalityScore) {
      return b.originalityScore - a.originalityScore
    }
    return b.avgLeadHours - a.avgLeadHours
  })
  const n = byOrig.length
  byOrig.forEach((p, idx) => {
    const pct = n > 0 ? idx / n : 0
    const q: OriginalityQuartile =
      pct < 0.25
        ? 'Q1_original'
        : pct < 0.5
          ? 'Q2_early'
          : pct < 0.75
            ? 'Q3_consensus'
            : 'Q4_derivative'
    p.originalityQuartile = q
  })

  const byTraderId: Record<number, TraderAlphaDecayProfile> = {}
  for (const p of profiles) {
    byTraderId[p.traderId] = p
  }

  // Anchor open-position freshness strictly to meta.serverTime (deterministic, zero Date.now drift!)
  const serverTimeMs = Date.parse(dataset.provenance.centaurServerTime)
  const anchorMs = Number.isFinite(serverTimeMs) ? serverTimeMs : Date.now()

  const openPositionTimings: OpenPositionTimingSignal[] = []
  for (const pos of dataset.openPositions) {
    const traderDecay = byTraderId[pos.traderId]
    if (!traderDecay) continue
    const openMs = Date.parse(pos.openAt)
    const hoursSinceOpen = Number.isFinite(openMs)
      ? Math.max(0, (anchorMs - openMs) / 3_600_000)
      : 24
    const curRet = pos.currentReturnPercentage
    const betterThanTraderEntry =
      traderDecay.archetype === 'slow_drift_compounder' &&
      curRet !== null &&
      curRet < 0
    const entryDiscountPct =
      betterThanTraderEntry && curRet !== null ? round(Math.abs(curRet), 2) : 0
    const freshnessWeight = computeFreshnessWeight(
      traderDecay.archetype,
      hoursSinceOpen,
      traderDecay.halfLifeHours,
      betterThanTraderEntry,
    )

    openPositionTimings.push({
      positionId: pos.id,
      traderId: pos.traderId,
      traderName: traderDecay.name,
      assetId: pos.assetId,
      assetSymbol: assetSymbolById.get(pos.assetId) ?? `ASSET-${pos.assetId}`,
      direction: pos.direction,
      archetype: traderDecay.archetype,
      openAt: pos.openAt,
      hoursSinceOpen: round(hoursSinceOpen, 1),
      openPrice: pos.openPrice,
      currentPrice: pos.currentPrice,
      quoteSymbol: pos.quoteSymbol,
      currentReturnPct: curRet !== null ? round(curRet, 2) : null,
      betterThanTraderEntry,
      entryDiscountPct,
      freshnessWeight,
    })
  }

  const betterThanEntryOpportunities = openPositionTimings
    .filter((t) => t.betterThanTraderEntry)
    .sort((a, b) => b.entryDiscountPct - a.entryDiscountPct)

  const contrarianCandidates = profiles
    .filter((p) => p.eligibleForAutoInversion)
    .sort((a, b) => (a.sharpe30d ?? 0) - (b.sharpe30d ?? 0))

  return {
    traders: profiles,
    byTraderId,
    openPositionTimings,
    betterThanEntryOpportunities,
    contrarianCandidates,
    archetypeCounts,
  }
}
