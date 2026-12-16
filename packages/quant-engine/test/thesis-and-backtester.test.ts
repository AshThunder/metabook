import { createReplaySnapshot } from '@metabook/centaur-client'
import { describe, expect, it } from 'vitest'
import {
  auditThesesReality,
  classifyMarketRegime,
  computeAlphaDecayAndOriginality,
  computeBayesianCalibration,
  optimizeSuperteam,
  resolveMetabookConfig,
  runWalkForwardBacktest,
} from '../src/index.js'

describe('Reach-vs-Skill Thesis & Debate Reality Check', () => {
  it('audits Replay Snapshot theses & ranks opposing debates by sharpest Reach-vs-Skill divergence', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig()
    const regime = classifyMarketRegime(snapshot)
    const bayesian = computeBayesianCalibration(snapshot, regime, config)
    const audit = auditThesesReality(snapshot, bayesian)

    expect(audit.theses.length).toBe(snapshot.theses.length)
    expect(audit.debates.length).toBeGreaterThanOrEqual(3)

    // Debates sorted descending by divergencePp
    for (let i = 1; i < audit.debates.length; i++) {
      expect(audit.debates[i - 1]!.divergencePp).toBeGreaterThanOrEqual(
        audit.debates[i]!.divergencePp,
      )
    }

    // At least one debate exhibits a clear Reach-vs-Skill divergence / verdict flip
    expect(audit.debates[0]!.divergencePp).toBeGreaterThan(10)
    expect(audit.summary.pricedKillCount).toBeGreaterThanOrEqual(1)

    for (const d of audit.debates) {
      expect(d.reachBullShare).toBeGreaterThanOrEqual(0)
      expect(d.reachBullShare).toBeLessThanOrEqual(100)
      expect(d.skillBullShare).toBeGreaterThanOrEqual(0)
      expect(d.skillBullShare).toBeLessThanOrEqual(100)
      expect(d.divergencePp).toBeCloseTo(
        Math.abs(d.skillBullShare - d.reachBullShare),
        1,
      )
    }
  })

  it('detects synthetic Reach-vs-Skill verdict flip and grades falsifiability accurately', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig()
    const regime = classifyMarketRegime(snapshot)
    const bayesian = computeBayesianCalibration(snapshot, regime, config)

    // Pick lowest-Sharpe trader as loud reach bull, highest-Sharpe trader as quiet skin-in-the-game bear
    const sortedBySharpe = [...bayesian.traders].sort(
      (a, b) => a.shrunkSharpe - b.shrunkSharpe,
    )
    const loudLoser = sortedBySharpe[0]!
    const quietSpecialist = sortedBySharpe[sortedBySharpe.length - 1]!
    const assetId = snapshot.assets[0]!.id

    const synth = structuredClone(snapshot)
    synth.theses = [
      {
        id: 9001,
        assetId,
        kind: 'standard',
        side: 'long',
        title: 'Loud KOL Moon Call',
        statement: 'Number go up forever',
        category: 'Sentiment',
        horizon: 'swing',
        mustBeTrue: 'Retail piles in',
        wrongIf: 'Price falls below $50k',
        status: 'active',
        importance: 180,
        backerCount: 1,
        firstVoicedAt: '2026-12-10T00:00:00.000Z',
        lastSupportAt: '2026-12-15T00:00:00.000Z',
        end: null,
        debate: { id: 999, crux: 'Hype vs Fundamentals', counterpartIds: [9002] },
        supportCounts: { voices: 1, tradeEvents: 0, tradeViews: 1 },
        latestSupport: [],
      },
      {
        id: 9002,
        assetId,
        kind: 'standard',
        side: 'short',
        title: 'Specialist Macro Headwind',
        statement: 'Liquidity drains into quarter-end',
        category: 'Macro',
        horizon: 'swing',
        mustBeTrue: 'Real yields rise',
        wrongIf: 'Breakout above $110k',
        status: 'active',
        importance: 25,
        backerCount: 1,
        firstVoicedAt: '2026-12-10T00:00:00.000Z',
        lastSupportAt: '2026-12-15T00:00:00.000Z',
        end: null,
        debate: { id: 999, crux: 'Hype vs Fundamentals', counterpartIds: [9001] },
        supportCounts: { voices: 1, tradeEvents: 1, tradeViews: 0 },
        latestSupport: [],
      },
      {
        id: 9003,
        assetId,
        kind: 'standard',
        side: 'long',
        title: 'Qualitative Narrative Only',
        statement: 'Vibes are improving',
        category: 'Sentiment',
        horizon: null,
        mustBeTrue: null,
        wrongIf: null,
        status: 'emerging',
        importance: 10,
        backerCount: 0,
        firstVoicedAt: '2026-12-10T00:00:00.000Z',
        lastSupportAt: '2026-12-15T00:00:00.000Z',
        end: null,
        debate: null,
        supportCounts: { voices: 0, tradeEvents: 0, tradeViews: 0 },
        latestSupport: [],
      },
    ]

    synth.thesisDetails = {
      9001: {
        requestedId: 9001,
        thesisId: 9001,
        mergedFromId: null,
        generation: { id: 1, state: 'active', dirty: false },
        thesis: synth.theses[0]!,
        backers: {
          total: 1,
          returned: 1,
          items: [
            {
              traderId: loudLoser.traderId,
              traderName: loudLoser.name,
              muted: false,
              counts: true,
              reachWeight: 180,
              boost: 1,
              decay: 1,
              weight: 180,
              firstVoicedAt: '2026-12-10T00:00:00.000Z',
              lastVoicedAt: '2026-12-15T00:00:00.000Z',
              lastSupportAt: '2026-12-15T00:00:00.000Z',
              holding: null,
              reasons: [
                {
                  id: 1,
                  side: 'long',
                  category: 'Sentiment',
                  horizon: 'swing',
                  wrongIfLevel: null,
                  wrongIfClose: null,
                  targetLevel: null,
                  expiresAt: '2027-01-30T00:00:00.000Z',
                  messageWrittenAt: '2026-12-10T00:00:00.000Z',
                  hasQualifyingRow: false,
                  attachedThesisId: 9001,
                  end: null,
                  source: null,
                },
              ],
              reasonsTotal: 1,
            },
          ],
        },
        links: { items: [], total: 0, nextCursor: null },
      },
      9002: {
        requestedId: 9002,
        thesisId: 9002,
        mergedFromId: null,
        generation: { id: 1, state: 'active', dirty: false },
        thesis: synth.theses[1]!,
        backers: {
          total: 1,
          returned: 1,
          items: [
            {
              traderId: quietSpecialist.traderId,
              traderName: quietSpecialist.name,
              muted: false,
              counts: true,
              reachWeight: 25,
              boost: 1.25,
              decay: 1,
              weight: 25,
              firstVoicedAt: '2026-12-10T00:00:00.000Z',
              lastVoicedAt: '2026-12-15T00:00:00.000Z',
              lastSupportAt: '2026-12-15T00:00:00.000Z',
              holding: {
                positionId: 555,
                direction: 'short',
                openedAt: '2026-12-10T00:00:00.000Z',
              },
              reasons: [
                {
                  id: 2,
                  side: 'short',
                  category: 'Macro',
                  horizon: 'swing',
                  wrongIfLevel: 110_000,
                  wrongIfClose: 'daily',
                  targetLevel: 78_000,
                  expiresAt: '2027-01-30T00:00:00.000Z',
                  messageWrittenAt: '2026-12-10T00:00:00.000Z',
                  hasQualifyingRow: true,
                  attachedThesisId: 9002,
                  end: null,
                  source: null,
                },
              ],
              reasonsTotal: 1,
            },
          ],
        },
        links: { items: [], total: 0, nextCursor: null },
      },
    }

    const res = auditThesesReality(synth, bayesian)
    const t9001 = res.theses.find((t) => t.thesisId === 9001)!
    const t9002 = res.theses.find((t) => t.thesisId === 9002)!
    const t9003 = res.theses.find((t) => t.thesisId === 9003)!

    expect(t9001.falsifiabilityGrade).toBe('time_bounded')
    expect(t9002.falsifiabilityGrade).toBe('priced_kill')
    expect(t9003.falsifiabilityGrade).toBe('qualitative_only')

    expect(res.debates).toHaveLength(1)
    const debate = res.debates[0]!
    expect(debate.reachWinner).toBe('bull')
    expect(debate.skillWinner).toBe('bear')
    expect(debate.verdictFlipped).toBe(true)
    expect(debate.divergencePp).toBeGreaterThan(50)
    expect(debate.bearSkinInTheGamePct).toBe(100)
    expect(debate.bullSkinInTheGamePct).toBe(0)
  })
})

describe('Honest Walk-Forward Entry-Lag & Slippage Backtester', () => {
  it('simulates all 5 strategies on identical aligned dates with finite metrics', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig()
    const regime = classifyMarketRegime(snapshot)
    const bay = computeBayesianCalibration(snapshot, regime, config)
    const dec = computeAlphaDecayAndOriginality(snapshot, bay, config)
    const st = optimizeSuperteam(snapshot, bay, dec, config)
    const bt = runWalkForwardBacktest(snapshot, bay, dec, st, config)

    expect(bt.strategies).toHaveLength(5)
    expect(bt.tradingDays).toBeGreaterThan(60)
    expect(bt.lagSensitivityCurve.map((p) => p.lagHours)).toEqual([
      0, 1, 6, 12, 24,
    ])

    for (const s of bt.strategies) {
      expect(s.equityCurve).toHaveLength(bt.tradingDays)
      expect(Number.isFinite(s.totalReturnPct)).toBe(true)
      expect(Number.isFinite(s.sharpeRatio)).toBe(true)
      expect(Number.isFinite(s.sortinoRatio)).toBe(true)
      expect(Number.isFinite(s.maxDrawdownPct)).toBe(true)
      expect(s.maxDrawdownPct).toBeGreaterThanOrEqual(0)
      expect(s.winWeekPct).toBeGreaterThanOrEqual(0)
      expect(s.winWeekPct).toBeLessThanOrEqual(100)
      for (const pt of s.equityCurve) {
        expect(pt.equity).toBeGreaterThan(0)
        expect(pt.drawdownPct).toBeLessThanOrEqual(0)
      }
    }
  })

  it('ALWAYS excludes autoGenerated: true events and respects excludeRetrospective toggle', () => {
    const snapshot = createReplaySnapshot()
    const regime = classifyMarketRegime(snapshot)

    const cfgExcl = resolveMetabookConfig({ excludeRetrospective: true })
    const cfgIncl = resolveMetabookConfig({ excludeRetrospective: false })

    const bay = computeBayesianCalibration(snapshot, regime, cfgExcl)
    const dec = computeAlphaDecayAndOriginality(snapshot, bay, cfgExcl)
    const st = optimizeSuperteam(snapshot, bay, dec, cfgExcl)

    const btExcl = runWalkForwardBacktest(snapshot, bay, dec, st, cfgExcl)
    const btIncl = runWalkForwardBacktest(snapshot, bay, dec, st, cfgIncl)

    // autoGenerated excluded identically regardless of retrospective toggle
    expect(btExcl.auditSummary.autoGeneratedAlwaysExcluded).toBe(
      btIncl.auditSummary.autoGeneratedAlwaysExcluded,
    )
    expect(btExcl.auditSummary.retrospectiveExcluded).toBeGreaterThan(0)
    expect(btIncl.auditSummary.retrospectiveExcluded).toBe(0)
  })

  it('enforces slippage & funding cost monotonicity (higher friction strictly lowers net returns)', () => {
    const snapshot = createReplaySnapshot()
    const regime = classifyMarketRegime(snapshot)

    const baseCfg = resolveMetabookConfig({
      entryLagHours: 1,
      slippageBps: 0,
      fundingBpsPerDay: 0,
    })
    const midCfg = resolveMetabookConfig({
      entryLagHours: 1,
      slippageBps: 25,
      fundingBpsPerDay: 5,
    })
    const highCfg = resolveMetabookConfig({
      entryLagHours: 1,
      slippageBps: 80,
      fundingBpsPerDay: 15,
    })

    const bay = computeBayesianCalibration(snapshot, regime, baseCfg)
    const dec = computeAlphaDecayAndOriginality(snapshot, bay, baseCfg)
    const st = optimizeSuperteam(snapshot, bay, dec, baseCfg)

    const bt0 = runWalkForwardBacktest(snapshot, bay, dec, st, baseCfg)
    const btMid = runWalkForwardBacktest(snapshot, bay, dec, st, midCfg)
    const btHigh = runWalkForwardBacktest(snapshot, bay, dec, st, highCfg)

    expect(bt0.byId.metabook_superteam.totalReturnPct).toBeGreaterThan(
      btMid.byId.metabook_superteam.totalReturnPct,
    )
    expect(btMid.byId.metabook_superteam.totalReturnPct).toBeGreaterThan(
      btHigh.byId.metabook_superteam.totalReturnPct,
    )
    expect(bt0.byId.naive_top5_leaderboard.totalReturnPct).toBeGreaterThan(
      btHigh.byId.naive_top5_leaderboard.totalReturnPct,
    )
  })

  it('shows entry-lag alpha decay across the 0h -> 24h Latency Cliff curve', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig({ slippageBps: 10, fundingBpsPerDay: 3 })
    const regime = classifyMarketRegime(snapshot)
    const bay = computeBayesianCalibration(snapshot, regime, config)
    const dec = computeAlphaDecayAndOriginality(snapshot, bay, config)
    const st = optimizeSuperteam(snapshot, bay, dec, config)
    const bt = runWalkForwardBacktest(snapshot, bay, dec, st, config)

    const p0 = bt.lagSensitivityCurve[0]!
    const p6 = bt.lagSensitivityCurve[2]!
    const p24 = bt.lagSensitivityCurve[4]!

    expect(p0.lagHours).toBe(0)
    expect(p6.lagHours).toBe(6)
    expect(p24.lagHours).toBe(24)

    // Higher lag erodes fast-decay naive & reach-weighted strategies
    expect(p0.naiveReturnPct).toBeGreaterThanOrEqual(p6.naiveReturnPct)
    expect(p0.naiveReturnPct).toBeGreaterThan(p24.naiveReturnPct)
    expect(p0.reachReturnPct).toBeGreaterThan(p24.reachReturnPct)
  })
})
