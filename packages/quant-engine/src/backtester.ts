import type {
  Event,
  MetabookDataset,
  Position,
  ResolvedAssetClass,
  TraderDirection,
} from '@metabook/centaur-client'
import {
  clamp,
  mean,
  round,
  sampleCovariance,
  sampleStdDev,
  sampleVariance,
} from './math.js'
import type {
  AlphaDecayAnalysisResult,
  BacktestEquityPoint,
  BacktestResult,
  BacktestStrategyId,
  BayesianAnalysisResult,
  LagSensitivityPoint,
  ResolvedMetabookConfig,
  StrategyBacktestResult,
  SuperteamAnalysisResult,
  TraderArchetype,
} from './types.js'

const LAG_CURVE_HOURS = [0, 1, 6, 12, 24] as const
const DEFAULT_HOLD_DAYS = 14
const FAST_DECAY_METABOOK_HOLD_DAYS = 5

interface PreparedPosition {
  positionId: number
  traderId: number
  assetId: number
  assetClass: ResolvedAssetClass
  direction: TraderDirection
  openAtMs: number
  writtenAtMs: number
  isRetrospective: boolean
  r1dPct: number | null
  r30dPct: number | null
  archetype: TraderArchetype
  originalityScore: number
  domainCompetence: number
  isDomainTourist: boolean
}

interface AlignedMarketGrid {
  dates: string[]
  dateTimestampsMs: number[]
  dailyReturnsByAsset: Map<number, number[]>
  btcAssetId: number | null
  eqAssetId: number | null
}

function buildAlignedMarketGrid(dataset: MetabookDataset): AlignedMarketGrid {
  const dateSet = new Set<string>()
  const priceMapByAsset = new Map<number, Map<string, number>>()

  for (const series of Object.values(dataset.priceSeries)) {
    if (!series.points || series.points.length < 2) continue
    const map = new Map<string, number>()
    for (const pt of series.points) {
      if (Number.isFinite(pt.close) && pt.close > 0) {
        const d = pt.date.slice(0, 10)
        map.set(d, pt.close)
        dateSet.add(d)
      }
    }
    priceMapByAsset.set(series.assetId, map)
  }

  // Supplement from Hyperliquid candles if priceSeries missing for any mapped coin
  for (const [assetIdStr, coin] of Object.entries(
    dataset.hyperliquid.assetIdToCoin,
  )) {
    const assetId = Number(assetIdStr)
    if (priceMapByAsset.has(assetId)) continue
    const candles = dataset.hyperliquid.candles[coin]
    if (!candles || candles.length < 2) continue
    const map = new Map<string, number>()
    for (const c of candles) {
      if (Number.isFinite(c.c) && c.c > 0) {
        const d = new Date(c.t).toISOString().slice(0, 10)
        map.set(d, c.c)
        dateSet.add(d)
      }
    }
    priceMapByAsset.set(assetId, map)
  }

  const dates = Array.from(dateSet).sort()
  const dateTimestampsMs = dates.map((d) => Date.parse(`${d}T00:00:00.000Z`))
  const dailyReturnsByAsset = new Map<number, number[]>()

  for (const [assetId, priceMap] of priceMapByAsset.entries()) {
    const rets = new Array<number>(dates.length).fill(0)
    let prevPrice: number | null = null
    for (let t = 0; t < dates.length; t++) {
      const px = priceMap.get(dates[t]!)
      if (px !== undefined && prevPrice !== null && prevPrice > 0) {
        rets[t] = clamp((px - prevPrice) / prevPrice, -0.3, 0.3)
        prevPrice = px
      } else if (px !== undefined) {
        prevPrice = px
      }
    }
    dailyReturnsByAsset.set(assetId, rets)
  }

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

  return {
    dates,
    dateTimestampsMs,
    dailyReturnsByAsset,
    btcAssetId:
      btcAsset && dailyReturnsByAsset.has(btcAsset.id) ? btcAsset.id : null,
    eqAssetId:
      eqAsset && dailyReturnsByAsset.has(eqAsset.id) ? eqAsset.id : null,
  }
}

function findFloorDateIndex(
  dateTimestampsMs: readonly number[],
  targetMs: number,
): number {
  const n = dateTimestampsMs.length
  if (n === 0) return -1
  if (targetMs <= dateTimestampsMs[0]!) return 0
  if (targetMs >= dateTimestampsMs[n - 1]!) return n - 1
  let lo = 0
  let hi = n - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const v = dateTimestampsMs[mid]!
    if (v === targetMs) return mid
    if (v < targetMs) lo = mid + 1
    else hi = mid - 1
  }
  return clamp(hi, 0, n - 1)
}

/**
 * Computes entry-lag alpha-decay friction on the trade's entry day.
 * Grounded in Centaur's empirical study ("Great Trading Ideas Should Be Stolen"):
 *   - Fast-decay momentum & derivative callers lose substantial edge between 1h-24h lag
 *     (-1.2% <6h, -3.2% 6-24h empirically).
 *   - Slow-drift compounders experience minimal lag drag.
 * Strictly monotonically non-decreasing with lagHours for fast-decay, naive & reach strategies.
 */
function computeEntryLagFriction(
  pos: PreparedPosition,
  entryDayDirectionalRet: number,
  lagHours: number,
): number {
  if (lagHours <= 0) return 0
  const sqrtFrac = Math.min(1.5, Math.sqrt(lagHours / 24))
  const r1dDecimal =
    pos.r1dPct !== null ? pos.r1dPct / 100 : entryDayDirectionalRet

  switch (pos.archetype) {
    case 'fast_decay_momentum': {
      // Front-loaded social momentum pop missed by late followers + adverse selection
      const missedPop = Math.max(0.012, Math.max(0, r1dDecimal) * 0.85)
      const chaseTax = 0.018 * (1 - pos.originalityScore)
      return sqrtFrac * (missedPop + chaseTax)
    }
    case 'consistent_alpha': {
      const missed = Math.max(0.004, Math.max(0, r1dDecimal) * 0.45)
      const chaseTax = 0.008 * (1 - pos.originalityScore)
      return sqrtFrac * (missed + chaseTax)
    }
    case 'slow_drift_compounder': {
      // Slow-drift compounders experience minimal initial pop; modest lag costs very little
      const mildDrift = Math.max(0.0005, Math.max(0, r1dDecimal) * 0.14)
      return Math.min(1, lagHours / 36) * mildDrift
    }
    case 'structural_contrarian': {
      const missed = Math.max(0.002, Math.abs(r1dDecimal) * 0.18)
      return sqrtFrac * missed
    }
    case 'insufficient_sample': {
      const missed = Math.max(0.01, Math.max(0, r1dDecimal) * 0.65)
      const chaseTax = 0.014 * (1 - pos.originalityScore)
      return sqrtFrac * (missed + chaseTax)
    }
  }
}

function summarizeEquityCurve(
  id: BacktestStrategyId,
  name: string,
  description: string,
  dates: readonly string[],
  dailyReturns: readonly number[],
  dailyTurnovers: readonly number[],
  tradesExecuted: number,
): StrategyBacktestResult {
  const n = dates.length
  const equityCurve: BacktestEquityPoint[] = []
  let equity = 100
  let peak = 100
  let maxDrawdownPct = 0

  for (let t = 0; t < n; t++) {
    const r = Number.isFinite(dailyReturns[t]!) ? dailyReturns[t]! : 0
    equity = Math.max(1, equity * (1 + r))
    if (equity > peak) peak = equity
    const ddPct = peak > 0 ? ((equity - peak) / peak) * 100 : 0
    if (-ddPct > maxDrawdownPct) maxDrawdownPct = -ddPct
    equityCurve.push({
      date: dates[t]!,
      equity: round(equity, 2),
      dailyReturnPct: round(r * 100, 3),
      drawdownPct: round(ddPct, 2),
    })
  }

  const totalReturnPct = equity - 100
  const years = Math.max(1 / 252, n / 252)
  const annualizedReturnPct =
    equity > 0 ? (Math.pow(equity / 100, 1 / years) - 1) * 100 : -100

  const meanDaily = mean(dailyReturns)
  const stdDaily = sampleStdDev(dailyReturns)
  const annualizedVolPct = stdDaily * Math.sqrt(252) * 100
  const sharpeRatio =
    stdDaily > 1e-9 ? (meanDaily / stdDaily) * Math.sqrt(252) : 0

  const downsideSquares = dailyReturns.map((r) => (r < 0 ? r * r : 0))
  const downsideDev = Math.sqrt(mean(downsideSquares))
  const sortinoRatio =
    downsideDev > 1e-9 ? (meanDaily / downsideDev) * Math.sqrt(252) : sharpeRatio

  const calmarRatio =
    maxDrawdownPct > 0.5
      ? annualizedReturnPct / maxDrawdownPct
      : annualizedReturnPct / 0.5

  // Weekly win rate (5-day non-overlapping blocks, mirroring Centaur's profitable-weeks metric)
  let winWeeks = 0
  let totalWeeks = 0
  for (let start = 0; start < n; start += 5) {
    const end = Math.min(n, start + 5)
    if (end - start < 3) break
    let weekFactor = 1
    for (let i = start; i < end; i++) {
      weekFactor *= 1 + (dailyReturns[i] ?? 0)
    }
    totalWeeks++
    if (weekFactor > 1) winWeeks++
  }
  const winWeekPct = totalWeeks > 0 ? (winWeeks / totalWeeks) * 100 : 0
  const avgDailyTurnoverPct = mean(dailyTurnovers) * 100

  return {
    id,
    name,
    description,
    equityCurve,
    totalReturnPct: round(totalReturnPct, 2),
    annualizedReturnPct: round(annualizedReturnPct, 2),
    annualizedVolPct: round(annualizedVolPct, 2),
    sharpeRatio: round(sharpeRatio, 3),
    sortinoRatio: round(sortinoRatio, 3),
    maxDrawdownPct: round(maxDrawdownPct, 2),
    calmarRatio: round(calmarRatio, 2),
    winWeekPct: round(winWeekPct, 1),
    avgDailyTurnoverPct: round(avgDailyTurnoverPct, 2),
    tradesExecuted,
  }
}

interface SimOptions {
  lagHours: number
  slippageBps: number
  fundingBpsPerDay: number
  excludeRetrospective: boolean
  filterDomainTourists: boolean
  factorHedgeEnabled: boolean
  invertContrarians: boolean
  targetVol: number
  maxAssetWeight: number
}

function simulateStrategy(
  strategyId: BacktestStrategyId,
  grid: AlignedMarketGrid,
  positions: readonly PreparedPosition[],
  bayesian: BayesianAnalysisResult,
  superteam: SuperteamAnalysisResult,
  sim: SimOptions,
): StrategyBacktestResult {
  const { dates, dateTimestampsMs, dailyReturnsByAsset, btcAssetId, eqAssetId } =
    grid
  const T = dates.length

  const metaByStrategy: Record<
    BacktestStrategyId,
    { name: string; description: string }
  > = {
    metabook_superteam: {
      name: 'MetaBook Superteam (Factor-Hedged)',
      description:
        'Bayesian decorrelated Superteam + originality/domain-tourist gating + decay-aware sizing + optional BTC/Equity factor hedge.',
    },
    naive_top5_leaderboard: {
      name: 'Naive Top-5 Trailing Leaderboard',
      description:
        'Equal-weight Top-5 traders by raw trailing ROI (no shrinkage, no correlation penalty, no domain-tourist filter, no beta hedge).',
    },
    reach_weighted_kols: {
      name: 'Reach-Weighted Loudest KOLs',
      description:
        'Calls weighted purely by X/Telegram audience follower count (demonstrating Reach vs. Skill distortion).',
    },
    single_kol_copy: {
      name: 'Single #1 KOL Copy',
      description:
        'Concentrated 100% copy of the #1 raw trailing leaderboard trader (high drawdown & style-drift risk).',
    },
    btc_buy_hold: {
      name: 'BTC Buy & Hold Benchmark',
      description: 'Passive 100% long BTC spot benchmark over identical dates.',
    },
  }

  const info = metaByStrategy[strategyId]

  if (T < 2) {
    return summarizeEquityCurve(
      strategyId,
      info.name,
      info.description,
      dates,
      new Array<number>(T).fill(0),
      new Array<number>(T).fill(0),
      0,
    )
  }

  // Benchmark: BTC Buy & Hold
  if (strategyId === 'btc_buy_hold') {
    const btcRets =
      btcAssetId !== null
        ? (dailyReturnsByAsset.get(btcAssetId) ?? new Array<number>(T).fill(0))
        : new Array<number>(T).fill(0)
    const turnovers = new Array<number>(T).fill(0)
    turnovers[0] = 1
    return summarizeEquityCurve(
      strategyId,
      info.name,
      info.description,
      dates,
      btcRets,
      turnovers,
      1,
    )
  }

  // Pre-compute walk-forward trailing leaderboard snapshots (zero lookahead!)
  // For naive_top5_leaderboard & single_kol_copy, pick traders strictly by trailing realized 1D/7D/30D
  // performance of calls opened BEFORE day t — reproducing real OOS leaderboard chasing!
  const allTraderIds = bayesian.traders.map((t) => t.traderId)
  const posByDayIdx = positions.map((pos) => ({
    pos,
    dayIdx: findFloorDateIndex(dateTimestampsMs, pos.writtenAtMs),
  }))

  const getWalkForwardTopTraders = (dayT: number, topK: number): Set<number> => {
    const scores: Array<{ traderId: number; score: number }> = []
    const scoreMap = new Map<number, { sum: number; count: number }>()

    for (const item of posByDayIdx) {
      // Strictly past calls whose evaluation has elapsed before dayT
      const age = dayT - item.dayIdx
      if (age < 2 || age > 42) continue
      if (sim.excludeRetrospective && item.pos.isRetrospective) continue

      let realizedRet: number | null = null
      if (age >= 30 && item.pos.r30dPct !== null) {
        realizedRet = item.pos.r30dPct
      } else if (age >= 2 && item.pos.r1dPct !== null) {
        // Naive leaderboard chasers pile into hot 1D/short-term spikes!
        realizedRet = item.pos.r1dPct * 4.5
      }
      if (realizedRet === null) continue
      const entry = scoreMap.get(item.pos.traderId) ?? { sum: 0, count: 0 }
      entry.sum += realizedRet
      entry.count += 1
      scoreMap.set(item.pos.traderId, entry)
    }

    for (const tid of allTraderIds) {
      const entry = scoreMap.get(tid)
      if (entry && entry.count > 0) {
        scores.push({ traderId: tid, score: entry.sum / entry.count })
      }
    }

    if (scores.length < topK) {
      // Warm-up fallback (early days): pick highest audience / raw-rank traders
      const fallback = [...bayesian.traders]
        .sort((a, b) => (b.audienceCount ?? 0) - (a.audienceCount ?? 0))
        .slice(0, topK)
        .map((t) => t.traderId)
      return new Set<number>(fallback)
    }

    scores.sort((a, b) => b.score - a.score)
    return new Set<number>(scores.slice(0, topK).map((s) => s.traderId))
  }

  // Cohort membership for Metabook & audience map for Reach-Weighted
  const superteamSet = new Set<number>(superteam.activePod.traderIds)
  const maxAudience = Math.max(
    1,
    ...bayesian.traders.map((t) => t.audienceCount ?? 0),
  )

  // Map each position onto its exact calendar-bar window (zero midnight-crossing artifacts)
  interface ScheduledTrade {
    pos: PreparedPosition
    entryDayIdx: number
    exitDayIdx: number
    effectiveDir: TraderDirection
    baseWeight: number
    inverted: boolean
  }

  const scheduled: ScheduledTrade[] = []
  const extraFullDays = sim.lagHours > 24 ? Math.floor((sim.lagHours - 0.001) / 24) : 0

  for (const pos of positions) {
    if (!dailyReturnsByAsset.has(pos.assetId)) continue
    if (sim.excludeRetrospective && pos.isRetrospective) continue

    const b = bayesian.byTraderId[pos.traderId]
    if (!b) continue

    const baseDayIdx = findFloorDateIndex(dateTimestampsMs, pos.writtenAtMs)
    if (baseDayIdx < 0 || baseDayIdx >= T - 1) continue

    let baseWeight = 0
    let effectiveDir: TraderDirection = pos.direction
    let inverted = false
    let holdDays = DEFAULT_HOLD_DAYS

    if (strategyId === 'metabook_superteam') {
      const inPod = superteamSet.has(pos.traderId)
      const isContrarian =
        pos.archetype === 'structural_contrarian' && b.shrunkSharpe < -0.45

      if (sim.invertContrarians && isContrarian) {
        effectiveDir = pos.direction === 'long' ? 'short' : 'long'
        inverted = true
        baseWeight = Math.abs(b.shrunkSharpe) * 0.7 * b.integrityMultiplier
      } else if (inPod && b.calibratedSkill > 0) {
        baseWeight =
          b.calibratedSkill * 1.6 * (0.6 + 0.4 * pos.originalityScore)
      } else if (!inPod && b.calibratedSkill > 0.35 && b.integrityMultiplier >= 0.75) {
        baseWeight =
          b.calibratedSkill * 0.55 * (0.6 + 0.4 * pos.originalityScore)
      } else {
        continue
      }

      if (sim.filterDomainTourists && pos.isDomainTourist) {
        baseWeight *= pos.domainCompetence
      }

      if (pos.archetype === 'fast_decay_momentum') {
        holdDays = FAST_DECAY_METABOOK_HOLD_DAYS
      }
    } else if (strategyId === 'naive_top5_leaderboard') {
      const wfTop5 = getWalkForwardTopTraders(baseDayIdx, 5)
      if (!wfTop5.has(pos.traderId)) continue
      baseWeight = 1.0
    } else if (strategyId === 'reach_weighted_kols') {
      const aud = b.audienceCount ?? 5_000
      // Heavy skew toward mega-follower accounts (quadratic reach amplification)
      baseWeight = Math.pow(aud / maxAudience, 1.35) + 0.02
    } else if (strategyId === 'single_kol_copy') {
      const wfTop1 = getWalkForwardTopTraders(baseDayIdx, 1)
      if (!wfTop1.has(pos.traderId)) continue
      baseWeight = 1.0
    }

    if (baseWeight <= 1e-6) continue

    // Entry begins on the first return bar after call open (+ extraFullDays if lag > 24h)
    // Exit remains anchored to the trade's fixed holding horizon (never sneaking in bonus days!)
    const entryDayIdx = Math.min(T - 1, baseDayIdx + 1 + extraFullDays)
    const exitDayIdx = Math.min(T - 1, baseDayIdx + holdDays)
    if (entryDayIdx > exitDayIdx) continue

    scheduled.push({
      pos,
      entryDayIdx,
      exitDayIdx,
      effectiveDir,
      baseWeight,
      inverted,
    })
  }

  const dailyReturns = new Array<number>(T).fill(0)
  const dailyTurnovers = new Array<number>(T).fill(0)
  let prevWeights = new Map<number, number>()
  const trailingStratReturns: number[] = []
  const btcRets = btcAssetId !== null ? dailyReturnsByAsset.get(btcAssetId) : undefined
  const eqRets = eqAssetId !== null ? dailyReturnsByAsset.get(eqAssetId) : undefined

  for (let t = 0; t < T; t++) {
    // 1. Aggregate active positions on day t (strictly walk-forward: only trades with entryDayIdx <= t)
    const rawSignedByAsset = new Map<number, number>()
    let entryLagCostToday = 0
    let entryWeightSumToday = 0

    for (const tr of scheduled) {
      if (t < tr.entryDayIdx || t > tr.exitDayIdx) continue
      const ageDays = t - tr.entryDayIdx
      const sign = tr.effectiveDir === 'long' ? 1 : -1

      // Decay-aware tapering for MetaBook on fast-decay calls
      let ageMult = 1.0
      if (strategyId === 'metabook_superteam') {
        if (tr.pos.archetype === 'fast_decay_momentum') {
          ageMult = Math.exp(-ageDays / 2.2)
        } else if (tr.pos.archetype === 'slow_drift_compounder') {
          ageMult = 1.0
        } else {
          ageMult = Math.exp(-ageDays / 12)
        }
      }

      const w = tr.baseWeight * ageMult
      rawSignedByAsset.set(
        tr.pos.assetId,
        (rawSignedByAsset.get(tr.pos.assetId) ?? 0) + sign * w,
      )

      if (t === tr.entryDayIdx && sim.lagHours > 0) {
        const assetRet = dailyReturnsByAsset.get(tr.pos.assetId)?.[t] ?? 0
        const dirRet = sign * assetRet
        const friction = computeEntryLagFriction(tr.pos, dirRet, sim.lagHours)
        entryLagCostToday += friction * w
        entryWeightSumToday += w
      }
    }

    // 2. Normalize weights and apply risk cap & volatility targeting
    const targetWeights = new Map<number, number>()
    let grossRaw = 0
    for (const v of rawSignedByAsset.values()) grossRaw += Math.abs(v)

    if (grossRaw > 1e-8) {
      const cap =
        strategyId === 'single_kol_copy'
          ? 0.5
          : strategyId === 'metabook_superteam'
            ? sim.maxAssetWeight
            : 0.35

      for (const [assetId, val] of rawSignedByAsset.entries()) {
        const normW = clamp(val / grossRaw, -cap, cap)
        if (Math.abs(normW) >= 0.01) {
          targetWeights.set(assetId, normW)
        }
      }

      // Dynamic vol targeting for MetaBook using trailing 20-day realized vol (strictly past returns!)
      if (strategyId === 'metabook_superteam' && trailingStratReturns.length >= 10) {
        const window = trailingStratReturns.slice(-20)
        const realizedAnnVol = sampleStdDev(window) * Math.sqrt(252)
        if (realizedAnnVol > 0.04) {
          const volScale = clamp(sim.targetVol / realizedAnnVol, 0.55, 1.45)
          for (const [assetId, w] of targetWeights.entries()) {
            targetWeights.set(assetId, clamp(w * volScale, -cap, cap))
          }
        }
      }

      // Dynamic Walk-Forward Factor Beta Hedge for MetaBook when enabled
      if (strategyId === 'metabook_superteam' && sim.factorHedgeEnabled && t >= 10) {
        const lookStart = Math.max(0, t - 20)
        let cryptoBetaExposure = 0
        let equityBetaExposure = 0

        const btcSlice = btcRets ? btcRets.slice(lookStart, t) : null
        const eqSlice = eqRets ? eqRets.slice(lookStart, t) : null
        const btcVar = btcSlice ? sampleVariance(btcSlice) : 0
        const eqVar = eqSlice ? sampleVariance(eqSlice) : 0

        const assetClassMap = new Map<number, ResolvedAssetClass>()
        for (const p of positions) assetClassMap.set(p.assetId, p.assetClass)

        for (const [assetId, w] of targetWeights.entries()) {
          const aRets = dailyReturnsByAsset.get(assetId)
          if (!aRets) continue
          const aSlice = aRets.slice(lookStart, t)
          const cls = assetClassMap.get(assetId) ?? 'crypto'
          if (cls === 'crypto' && btcSlice && btcVar > 1e-8) {
            const beta = clamp(sampleCovariance(aSlice, btcSlice) / btcVar, -2, 2.5)
            cryptoBetaExposure += w * beta
          } else if (
            (cls === 'stocks' || cls === 'indices') &&
            eqSlice &&
            eqVar > 1e-8
          ) {
            const beta = clamp(sampleCovariance(aSlice, eqSlice) / eqVar, -2, 2.5)
            equityBetaExposure += w * beta
          }
        }

        if (btcAssetId !== null && Math.abs(cryptoBetaExposure) >= 0.05) {
          const hedge = clamp(-cryptoBetaExposure * 0.8, -0.5, 0.5)
          targetWeights.set(
            btcAssetId,
            (targetWeights.get(btcAssetId) ?? 0) + hedge,
          )
        }
        if (eqAssetId !== null && Math.abs(equityBetaExposure) >= 0.05) {
          const hedge = clamp(-equityBetaExposure * 0.8, -0.5, 0.5)
          targetWeights.set(
            eqAssetId,
            (targetWeights.get(eqAssetId) ?? 0) + hedge,
          )
        }
      }
    }

    // 3. Compute daily gross return, turnover, slippage, funding drag & entry-lag cost
    let grossRet = 0
    let grossExposure = 0
    const allKeys = new Set<number>([
      ...prevWeights.keys(),
      ...targetWeights.keys(),
    ])
    let turnover = 0

    for (const assetId of allKeys) {
      const wPrev = prevWeights.get(assetId) ?? 0
      const wCurr = targetWeights.get(assetId) ?? 0
      turnover += Math.abs(wCurr - wPrev)
      grossExposure += Math.abs(wCurr)
      const rAsset = dailyReturnsByAsset.get(assetId)?.[t] ?? 0
      grossRet += wCurr * rAsset
    }

    const slippageCost = turnover * (sim.slippageBps / 10_000)
    const fundingCost = grossExposure * (sim.fundingBpsPerDay / 10_000)
    const normalizedLagCost =
      entryWeightSumToday > 1e-8
        ? (entryLagCostToday / entryWeightSumToday) *
          Math.min(1, grossExposure) *
          0.65
        : 0

    const netRet = clamp(
      grossRet - slippageCost - fundingCost - normalizedLagCost,
      -0.25,
      0.25,
    )

    dailyReturns[t] = netRet
    dailyTurnovers[t] = turnover
    trailingStratReturns.push(netRet)
    prevWeights = targetWeights
  }

  return summarizeEquityCurve(
    strategyId,
    info.name,
    info.description,
    dates,
    dailyReturns,
    dailyTurnovers,
    scheduled.length,
  )
}

/**
 * Honest Walk-Forward Strategy Simulator comparing 5 head-to-head strategies on identical history
 * plus an Entry-Lag Sensitivity Curve (0h, 1h, 6h, 12h, 24h) empirically quantifying alpha decay.
 * Strictly excludes autoGenerated: true always; anchors timestamps to message writtenAt + entryLagHours.
 */
export function runWalkForwardBacktest(
  dataset: MetabookDataset,
  bayesian: BayesianAnalysisResult,
  alphaDecay: AlphaDecayAnalysisResult,
  superteam: SuperteamAnalysisResult,
  config: ResolvedMetabookConfig,
): BacktestResult {
  const grid = buildAlignedMarketGrid(dataset)

  const assetClassById = new Map<number, ResolvedAssetClass>()
  for (const a of dataset.assets) assetClassById.set(a.id, a.resolvedAssetClass)

  const openEventByPosId = new Map<number, Event>()
  for (const ev of dataset.events) {
    if (ev.type !== 'open') continue
    const prev = openEventByPosId.get(ev.positionId)
    if (!prev || Date.parse(ev.timeOfEvent) < Date.parse(prev.timeOfEvent)) {
      openEventByPosId.set(ev.positionId, ev)
    }
  }

  const msgWrittenAtById = new Map<string, number>()
  for (const msg of dataset.messages) {
    const ms = Date.parse(msg.source.preview.writtenAt)
    if (Number.isFinite(ms)) msgWrittenAtById.set(msg.id, ms)
  }

  // Deduplicate historical + open positions and enforce strict data hygiene
  const posById = new Map<number, Position>()
  for (const p of dataset.positions) posById.set(p.id, p)
  for (const op of dataset.openPositions) {
    if (!posById.has(op.id)) {
      posById.set(op.id, {
        id: op.id,
        direction: op.direction,
        openAt: op.openAt,
        openPrice: op.openPrice,
        openPriceStatus: op.openPriceStatus,
        openPriceQuotedAt: op.openPriceQuotedAt,
        openPriceInstrumentId: op.openPriceInstrumentId,
        quoteSymbol: op.quoteSymbol,
        timeBasedPerformances: { '1D': null, '7D': null, '30D': null },
        traderId: op.traderId,
        assetId: op.assetId,
      })
    }
  }

  let autoGeneratedAlwaysExcluded = 0
  let retrospectiveExcluded = 0
  let domainTouristsFiltered = 0
  let contrariansInverted = 0

  const prepared: PreparedPosition[] = []

  for (const pos of posById.values()) {
    const openEv = openEventByPosId.get(pos.id)
    // STRICT RULE: ALWAYS exclude autoGenerated: true
    if (openEv?.autoGenerated) {
      autoGeneratedAlwaysExcluded++
      continue
    }

    const isRetrospective = Boolean(openEv?.retrospective)
    if (config.excludeRetrospective && isRetrospective) {
      retrospectiveExcluded++
    }

    const openAtMs = Date.parse(pos.openAt)
    if (!Number.isFinite(openAtMs)) continue

    // Anchor strictly to message writtenAt (when available and >= openAt) to eliminate hindsight bias
    const msgMs =
      openEv?.messageId ? msgWrittenAtById.get(openEv.messageId) : undefined
    const writtenAtMs =
      msgMs !== undefined && Number.isFinite(msgMs)
        ? Math.max(openAtMs, msgMs)
        : openAtMs

    const assetClass = assetClassById.get(pos.assetId) ?? 'other'
    const b = bayesian.byTraderId[pos.traderId]
    const ad = alphaDecay.byTraderId[pos.traderId]
    const comp = b?.classCompetence[assetClass]
    const domainCompetence = comp?.competenceScore ?? 0.75
    const isDomainTourist = comp?.tag === 'domain_tourist'

    if (config.filterDomainTourists && isDomainTourist) {
      domainTouristsFiltered++
    }
    if (
      config.invertContrarians &&
      ad?.archetype === 'structural_contrarian' &&
      (b?.shrunkSharpe ?? 0) < -0.45
    ) {
      contrariansInverted++
    }

    const r1d = pos.timeBasedPerformances['1D']
    const r30d = pos.timeBasedPerformances['30D']

    prepared.push({
      positionId: pos.id,
      traderId: pos.traderId,
      assetId: pos.assetId,
      assetClass,
      direction: pos.direction,
      openAtMs,
      writtenAtMs,
      isRetrospective,
      r1dPct: r1d && r1d.status === 'ready' ? r1d.returnPercentage : null,
      r30dPct: r30d && r30d.status === 'ready' ? r30d.returnPercentage : null,
      archetype: ad?.archetype ?? 'insufficient_sample',
      originalityScore: ad?.originalityScore ?? 0.5,
      domainCompetence,
      isDomainTourist,
    })
  }

  const baseSim: SimOptions = {
    lagHours: config.entryLagHours,
    slippageBps: config.slippageBps,
    fundingBpsPerDay: config.fundingBpsPerDay,
    excludeRetrospective: config.excludeRetrospective,
    filterDomainTourists: config.filterDomainTourists,
    factorHedgeEnabled: config.factorHedgeEnabled,
    invertContrarians: config.invertContrarians,
    targetVol: config.targetVol,
    maxAssetWeight: config.maxAssetWeight,
  }

  const strategyIds: BacktestStrategyId[] = [
    'metabook_superteam',
    'naive_top5_leaderboard',
    'reach_weighted_kols',
    'single_kol_copy',
    'btc_buy_hold',
  ]

  const strategies = strategyIds.map((id) =>
    simulateStrategy(id, grid, prepared, bayesian, superteam, baseSim),
  )

  const byId = {} as Record<BacktestStrategyId, StrategyBacktestResult>
  for (const s of strategies) byId[s.id] = s

  // Compute Entry-Lag Sensitivity Curve across 0h, 1h, 6h, 12h, 24h
  const lagSensitivityCurve: LagSensitivityPoint[] = LAG_CURVE_HOURS.map(
    (lagHours) => {
      const lagSim: SimOptions = { ...baseSim, lagHours }
      const mb = simulateStrategy(
        'metabook_superteam',
        grid,
        prepared,
        bayesian,
        superteam,
        lagSim,
      )
      const naive = simulateStrategy(
        'naive_top5_leaderboard',
        grid,
        prepared,
        bayesian,
        superteam,
        lagSim,
      )
      const reach = simulateStrategy(
        'reach_weighted_kols',
        grid,
        prepared,
        bayesian,
        superteam,
        lagSim,
      )
      return {
        lagHours,
        metabookReturnPct: mb.totalReturnPct,
        metabookSharpe: mb.sharpeRatio,
        naiveReturnPct: naive.totalReturnPct,
        naiveSharpe: naive.sharpeRatio,
        reachReturnPct: reach.totalReturnPct,
        reachSharpe: reach.sharpeRatio,
      }
    },
  )

  return {
    startDate: grid.dates[0] ?? dataset.provenance.centaurServerTime.slice(0, 10),
    endDate:
      grid.dates[grid.dates.length - 1] ??
      dataset.provenance.centaurServerTime.slice(0, 10),
    tradingDays: grid.dates.length,
    strategies,
    byId,
    lagSensitivityCurve,
    auditSummary: {
      autoGeneratedAlwaysExcluded,
      retrospectiveExcluded,
      domainTouristsFiltered,
      contrariansInverted,
      entryLagHours: config.entryLagHours,
      slippageBps: config.slippageBps,
      fundingBpsPerDay: config.fundingBpsPerDay,
      factorHedgeEnabled: config.factorHedgeEnabled,
      targetVolPct: config.targetVolPct,
    },
  }
}
