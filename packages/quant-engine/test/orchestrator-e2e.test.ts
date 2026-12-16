import { createReplaySnapshot, type MetabookDataset } from '@metabook/centaur-client'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_METABOOK_CONFIG,
  recomputeBacktest,
  recomputePortfolio,
  recomputeSuperteam,
  resolveMetabookConfig,
  runMetabookAnalysis,
} from '../src/index.js'

describe('Unified Orchestrator & End-to-End Replay Snapshot Invariants', () => {
  it('runs deterministically end-to-end on the Replay Snapshot (zero randomness / identical re-runs)', () => {
    const snapshot1 = createReplaySnapshot()
    const snapshot2 = createReplaySnapshot()

    const analysis1 = runMetabookAnalysis(snapshot1)
    const analysis2 = runMetabookAnalysis(snapshot2)

    expect(analysis1).toEqual(analysis2)
    expect(analysis1.provenance.centaurMode).toBe('replay')
    expect(analysis1.formulaAudits).toHaveLength(8)
    for (const entry of analysis1.formulaAudits) {
      expect(entry.title.length).toBeGreaterThan(5)
      expect(entry.formulaLatex.length).toBeGreaterThan(5)
      expect(entry.liveResultSummary.length).toBeGreaterThan(10)
    }
  })

  it('ensures fast sub-runners match full runMetabookAnalysis identically', () => {
    const snapshot = createReplaySnapshot()
    const cfg = {
      superteamSize: 6,
      targetVol: 0.18,
      entryLagHours: 6,
      factorHedgeEnabled: true,
    }
    const full = runMetabookAnalysis(snapshot, cfg)

    const subSt = recomputeSuperteam(snapshot, cfg, {
      regime: full.regime,
      bayesian: full.bayesian,
      alphaDecay: full.alphaDecay,
    })
    expect(subSt).toEqual(full.superteam)

    const subPort = recomputePortfolio(snapshot, cfg, {
      regime: full.regime,
      bayesian: full.bayesian,
      alphaDecay: full.alphaDecay,
      superteam: full.superteam,
    })
    expect(subPort.crowding).toEqual(full.crowding)
    expect(subPort.portfolio).toEqual(full.portfolio)

    const subBt = recomputeBacktest(snapshot, cfg, {
      regime: full.regime,
      bayesian: full.bayesian,
      alphaDecay: full.alphaDecay,
      superteam: full.superteam,
    })
    expect(subBt).toEqual(full.backtest)
  })

  it('resolves MetabookConfig normalizing both decimal and percent targetVol and clamping out-of-range values', () => {
    expect(resolveMetabookConfig()).toEqual(DEFAULT_METABOOK_CONFIG)

    const fromPct = resolveMetabookConfig({ targetVol: 25, maxAssetWeight: 30 })
    expect(fromPct.targetVol).toBeCloseTo(0.25, 6)
    expect(fromPct.targetVolPct).toBe(25)
    expect(fromPct.maxAssetWeight).toBeCloseTo(0.3, 6)

    const fromAlias = resolveMetabookConfig({ targetVolPct: 15 })
    expect(fromAlias.targetVol).toBeCloseTo(0.15, 6)
    expect(fromAlias.targetVolPct).toBe(15)

    const clamped = resolveMetabookConfig({
      targetVol: 500,
      superteamSize: 99,
      entryLagHours: -5,
      slippageBps: 9999,
    })
    expect(clamped.targetVol).toBe(0.6)
    expect(clamped.superteamSize).toBe(10)
    expect(clamped.entryLagHours).toBe(0)
    expect(clamped.slippageBps).toBe(250)
  })

  it('handles an empty MetabookDataset gracefully with zero exceptions and zero NaN values', () => {
    const base = createReplaySnapshot()
    const emptyDataset: MetabookDataset = {
      provenance: base.provenance,
      traders: [],
      traderStats: [],
      assets: [],
      instruments: [],
      assetPositioning: {},
      openPositions: [],
      positions: [],
      events: [],
      views: [],
      messages: [],
      feed: [],
      signals: {
        ...base.signals,
        trending: { ...base.signals.trending, results: [] },
        specialistIdeas: { ...base.signals.specialistIdeas, results: [] },
        earlyOpportunities: { ...base.signals.earlyOpportunities, results: [] },
        crowdFade: { ...base.signals.crowdFade, results: [] },
        smartMoney: { ...base.signals.smartMoney, results: [] },
        leadersBook: {
          ...base.signals.leadersBook,
          portfolios: [],
          confluence: [],
        },
      },
      theses: [],
      thesisDetails: {},
      priceSeries: {},
      hyperliquid: {
        markets: {},
        orderBooks: {},
        candles: {},
        assetIdToCoin: {},
      },
    }

    const res = runMetabookAnalysis(emptyDataset)
    expect(res.bayesian.traders).toHaveLength(0)
    expect(res.superteam.optimizedPod.podSize).toBe(0)
    expect(res.portfolio.legs).toHaveLength(0)
    expect(res.thesisAudit.theses).toHaveLength(0)
    expect(res.backtest.strategies).toHaveLength(5)
    expect(JSON.stringify(res)).not.toContain('NaN')
  })

  it('proves Metabook Superteam outperforms Naive Top-5 Leaderboard on the Replay Snapshot', () => {
    const snapshot = createReplaySnapshot()
    const analysis = runMetabookAnalysis(snapshot)

    const mb = analysis.backtest.byId.metabook_superteam
    const naive = analysis.backtest.byId.naive_top5_leaderboard

    expect(analysis.superteam.optimizedPod.nEff).toBeGreaterThan(
      analysis.superteam.naiveTopKPod.nEff,
    )
    expect(mb.sharpeRatio).toBeGreaterThan(naive.sharpeRatio)
    expect(mb.maxDrawdownPct).toBeLessThan(naive.maxDrawdownPct)
    expect(analysis.portfolio.factorDecomposition.betaReductionPct).toBeGreaterThan(
      30,
    )
  })
})
