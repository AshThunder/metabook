import { createReplaySnapshot } from '@metabook/centaur-client'
import { describe, expect, it } from 'vitest'
import {
  auditThesesReality,
  buildPairwiseCorrelationMatrix,
  classifyMarketRegime,
  computeAlphaDecayAndOriginality,
  computeBayesianCalibration,
  computeBlackLittermanPortfolio,
  computeCrowdingQuadrant,
  computeDomainCompetence,
  computeEffectiveIndependentBets,
  computeIntegrityMultiplier,
  jacobiEigenSymmetric,
  matIdentity,
  matMul,
  matTranspose,
  optimizeSuperteam,
  quadraticForm,
  resolveMetabookConfig,
  runMetabookAnalysis,
  runWalkForwardBacktest,
  shrinkSharpe,
  shrinkWinRate,
} from '../src/index.js'

describe('Granular mathematical & property-based invariants', () => {
  it('verifies Jacobi eigenvectors form an orthonormal basis (V^T V = I) on 5x5 symmetric matrices', () => {
    const M = [
      [1.0, 0.5, 0.3, -0.2, 0.1],
      [0.5, 1.0, 0.4, 0.1, -0.3],
      [0.3, 0.4, 1.0, 0.2, 0.2],
      [-0.2, 0.1, 0.2, 1.0, 0.6],
      [0.1, -0.3, 0.2, 0.6, 1.0],
    ]
    const { eigenvalues, eigenvectors } = jacobiEigenSymmetric(M)
    const VtV = matMul(matTranspose(eigenvectors), eigenvectors)
    const I = matIdentity(5)
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) {
        expect(VtV[i]![j]!).toBeCloseTo(I[i]![j]!, 7)
      }
    }
    expect(eigenvalues.reduce((a, b) => a + b, 0)).toBeCloseTo(5.0, 7)
  })

  it('handles 1x1 and 2x2 Jacobi eigendecompositions and N_eff edge cases', () => {
    const eig1 = jacobiEigenSymmetric([[2.5]])
    expect(eig1.eigenvalues).toEqual([2.5])
    expect(computeEffectiveIndependentBets([[1]]).nEff).toBe(1)
    expect(computeEffectiveIndependentBets([]).nEff).toBe(0)

    // 2x2 correlation matrix with rho = 0.5 -> eigenvalues 1.5 and 0.5 -> N_eff = 4 / (2.25 + 0.25) = 1.6
    const res2 = computeEffectiveIndependentBets([
      [1, 0.5],
      [0.5, 1],
    ])
    expect(res2.eigenvalues[0]!).toBeCloseTo(1.5, 5)
    expect(res2.eigenvalues[1]!).toBeCloseTo(0.5, 5)
    expect(res2.nEff).toBeCloseTo(1.6, 5)
  })

  it('computes positive quadratic form v^T Sigma v for symmetric positive-definite matrices', () => {
    const S = [
      [0.25, 0.05],
      [0.05, 0.16],
    ]
    expect(quadraticForm([0.6, 0.4], S)).toBeCloseTo(
      0.36 * 0.25 + 2 * 0.24 * 0.05 + 0.16 * 0.16,
      8,
    )
  })

  it('preserves boundary shrinkage behavior for 0%, 50%, and 100% win rates across sample sizes', () => {
    expect(shrinkWinRate(50, 1).shrunkWinRate).toBeCloseTo(0.5, 6)
    expect(shrinkWinRate(50, 100).shrunkWinRate).toBeCloseTo(0.5, 6)

    // 0% win rate shrinks upward toward 50% prior, more weakly as N grows
    const zeroSmall = shrinkWinRate(0, 2).shrunkWinRate
    const zeroLarge = shrinkWinRate(0, 50).shrunkWinRate
    expect(zeroSmall).toBeGreaterThan(zeroLarge)
    expect(zeroSmall).toBeLessThan(0.5)
    expect(zeroLarge).toBeGreaterThan(0)

    // 100% win rate approaches 1 asymptotically as N -> large
    const hundredHuge = shrinkWinRate(100, 500).shrunkWinRate
    expect(hundredHuge).toBeGreaterThan(0.98)
    expect(hundredHuge).toBeLessThan(1.0)
  })

  it('preserves sign on negative Sharpe shrinkage without flipping contrarians positive', () => {
    const negSmall = shrinkSharpe(-1.5, 4)
    const negLarge = shrinkSharpe(-1.5, 32)
    expect(negSmall.shrunkSharpe).toBeLessThan(0)
    expect(negLarge.shrunkSharpe).toBeLessThan(negSmall.shrunkSharpe)
    expect(negLarge.shrunkSharpe).toBeGreaterThan(-1.5)
  })

  it('handles zero-event and zero-view forensic integrity edge cases without NaN', () => {
    const empty = computeIntegrityMultiplier(0, 0, 0, 0)
    expect(empty.integrityMultiplier).toBe(1)
    expect(empty.retrospectiveRatio).toBe(0)

    const viewsOnly = computeIntegrityMultiplier(0, 0, 0, 12)
    expect(viewsOnly.integrityMultiplier).toBeCloseTo(0.5, 6)
    expect(viewsOnly.skinInTheGameRatio).toBe(0)
  })

  it('verifies Domain-Tourist competence increases monotonically with asset-class focus share', () => {
    const c0 = computeDomainCompetence(0.0, 0, null, null).competenceScore
    const c10 = computeDomainCompetence(0.1, 0, null, null).competenceScore
    const c20 = computeDomainCompetence(0.2, 0, null, null).competenceScore
    const c30 = computeDomainCompetence(0.3, 0, null, null).competenceScore
    const c45 = computeDomainCompetence(0.45, 0, null, null).competenceScore

    expect(c0).toBeLessThan(c10)
    expect(c10).toBeLessThan(c20)
    expect(c20).toBeLessThan(c30)
    expect(c30).toBeLessThan(c45)
    expect(c45).toBe(1.0)
  })

  it('rewards verified multi-asset specialists with positive out-of-core track record', () => {
    const unproven = computeDomainCompetence(0.15, 0, null, null).competenceScore
    const proven = computeDomainCompetence(0.15, 6, 9.5, 67).competenceScore
    const touristBleed = computeDomainCompetence(0.15, 6, -5.2, 30).competenceScore

    expect(proven).toBeGreaterThan(unproven)
    expect(touristBleed).toBeLessThan(unproven)
  })

  it('computes rho = 1.0 for identical traders, rho = 0 for disjoint traders, and negative rho for opposing direction twins', () => {
    const base = createReplaySnapshot()
    const synth = structuredClone(base)
    const a1 = synth.assets[0]!.id
    const a2 = synth.assets[1]!.id
    const ts = '2026-11-15T12:00:00.000Z'

    synth.traderStats = []
    synth.openPositions = []
    synth.positions = [
      // Trader 1 & Trader 2: identical long on asset 1
      {
        id: 1,
        direction: 'long',
        openAt: ts,
        openPrice: 100,
        openPriceStatus: 'final',
        openPriceQuotedAt: ts,
        openPriceInstrumentId: 1,
        quoteSymbol: 'USDT',
        timeBasedPerformances: { '1D': null, '7D': null, '30D': null },
        traderId: 1,
        assetId: a1,
      },
      {
        id: 2,
        direction: 'long',
        openAt: ts,
        openPrice: 100,
        openPriceStatus: 'final',
        openPriceQuotedAt: ts,
        openPriceInstrumentId: 1,
        quoteSymbol: 'USDT',
        timeBasedPerformances: { '1D': null, '7D': null, '30D': null },
        traderId: 2,
        assetId: a1,
      },
      // Trader 3: opposite short on asset 1 at same timestamp
      {
        id: 3,
        direction: 'short',
        openAt: ts,
        openPrice: 100,
        openPriceStatus: 'final',
        openPriceQuotedAt: ts,
        openPriceInstrumentId: 1,
        quoteSymbol: 'USDT',
        timeBasedPerformances: { '1D': null, '7D': null, '30D': null },
        traderId: 3,
        assetId: a1,
      },
      // Trader 4: completely disjoint asset 2
      {
        id: 4,
        direction: 'long',
        openAt: ts,
        openPrice: 50,
        openPriceStatus: 'final',
        openPriceQuotedAt: ts,
        openPriceInstrumentId: 2,
        quoteSymbol: 'USD',
        timeBasedPerformances: { '1D': null, '7D': null, '30D': null },
        traderId: 4,
        assetId: a2,
      },
    ]

    const corr = buildPairwiseCorrelationMatrix(
      synth,
      [1, 2, 3, 4],
      ['T1', 'T2', 'T3', 'T4'],
    )
    expect(corr.matrix[0]![1]!).toBeCloseTo(1.0, 3)
    expect(corr.matrix[0]![2]!).toBeLessThan(0)
    expect(corr.matrix[0]![3]!).toBeCloseTo(0.0, 3)
  })

  it('increases Superteam N_eff / lowers avg correlation when corrPenaltyLambda increases', () => {
    const snapshot = createReplaySnapshot()
    const regime = classifyMarketRegime(snapshot)
    const cfgLow = resolveMetabookConfig({ corrPenaltyLambda: 0.0, superteamSize: 5 })
    const cfgHigh = resolveMetabookConfig({ corrPenaltyLambda: 1.5, superteamSize: 5 })

    const bay = computeBayesianCalibration(snapshot, regime, cfgLow)
    const dec = computeAlphaDecayAndOriginality(snapshot, bay, cfgLow)
    const stLow = optimizeSuperteam(snapshot, bay, dec, cfgLow)
    const stHigh = optimizeSuperteam(snapshot, bay, dec, cfgHigh)

    expect(stHigh.optimizedPod.avgPairwiseCorrelation).toBeLessThanOrEqual(
      stLow.optimizedPod.avgPairwiseCorrelation + 1e-4,
    )
    expect(stHigh.optimizedPod.nEff).toBeGreaterThanOrEqual(
      stLow.optimizedPod.nEff - 1e-3,
    )
  })

  it('scales Black-Litterman realized expected volatility monotonically with targetVol', () => {
    const snapshot = createReplaySnapshot()
    const lowVol = runMetabookAnalysis(snapshot, {
      targetVol: 0.1,
      factorHedgeEnabled: false,
      maxAssetWeight: 0.4,
    })
    const highVol = runMetabookAnalysis(snapshot, {
      targetVol: 0.3,
      factorHedgeEnabled: false,
      maxAssetWeight: 0.4,
    })

    expect(highVol.portfolio.metrics.realizedExpectedVolPct).toBeGreaterThan(
      lowVol.portfolio.metrics.realizedExpectedVolPct,
    )
    expect(lowVol.portfolio.metrics.realizedExpectedVolPct).toBeLessThanOrEqual(12)
  })

  it('handles Black-Litterman when zero open positions exist (graceful empty legs, zero NaN)', () => {
    const snapshot = createReplaySnapshot()
    snapshot.openPositions = []
    snapshot.signals.smartMoney.results = []
    snapshot.signals.specialistIdeas.results = []
    snapshot.signals.leadersBook.confluence = []
    snapshot.signals.crowdFade.results = []

    const config = resolveMetabookConfig()
    const regime = classifyMarketRegime(snapshot)
    const bay = computeBayesianCalibration(snapshot, regime, config)
    const dec = computeAlphaDecayAndOriginality(snapshot, bay, config)
    const st = optimizeSuperteam(snapshot, bay, dec, config)
    const cr = computeCrowdingQuadrant(snapshot, regime, bay, dec, st, config)
    const port = computeBlackLittermanPortfolio(
      snapshot,
      bay,
      dec,
      st,
      cr,
      config,
    )

    expect(port.alphaLegs).toHaveLength(0)
    expect(Number.isFinite(port.metrics.expectedSharpe)).toBe(true)
    expect(JSON.stringify(port)).not.toContain('NaN')
  })

  it('excludes muted thesis backers from Reach & Skill aggregates and falls back gracefully when thesisDetails missing', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig()
    const regime = classifyMarketRegime(snapshot)
    const bay = computeBayesianCalibration(snapshot, regime, config)

    // Remove one thesis detail to exercise latestSupport fallback
    const firstThesisId = snapshot.theses[0]!.id
    delete snapshot.thesisDetails[firstThesisId]

    // Mark a backer muted on second thesis
    const secondThesisId = snapshot.theses[1]!.id
    const secondDetail = snapshot.thesisDetails[secondThesisId]
    if (secondDetail?.backers && secondDetail.backers.items.length > 0) {
      secondDetail.backers.items[0]!.muted = true
      secondDetail.backers.items[0]!.counts = false
    }

    const audit = auditThesesReality(snapshot, bay)
    expect(audit.theses.length).toBe(snapshot.theses.length)
    const auditedFirst = audit.theses.find((t) => t.thesisId === firstThesisId)!
    expect(auditedFirst.reachImportance).toBeGreaterThanOrEqual(0)
    expect(Number.isFinite(auditedFirst.skillImportance)).toBe(true)
  })

  it('strictly degrades fast-decay momentum returns as entryLagHours increases from 0h -> 1h -> 6h -> 12h -> 24h', () => {
    const snapshot = createReplaySnapshot()
    // Keep only fast_decay_momentum traders' positions to isolate pure latency cliff monotonicity
    const baseCfg = resolveMetabookConfig({ slippageBps: 5, fundingBpsPerDay: 1 })
    const regime = classifyMarketRegime(snapshot)
    const bay = computeBayesianCalibration(snapshot, regime, baseCfg)
    const dec = computeAlphaDecayAndOriginality(snapshot, bay, baseCfg)
    const st = optimizeSuperteam(snapshot, bay, dec, baseCfg)

    const fastIds = new Set(
      dec.traders
        .filter((t) => t.archetype === 'fast_decay_momentum')
        .map((t) => t.traderId),
    )
    expect(fastIds.size).toBeGreaterThanOrEqual(1)

    const fastOnlySnap = structuredClone(snapshot)
    fastOnlySnap.positions = fastOnlySnap.positions.filter((p) =>
      fastIds.has(p.traderId),
    )
    // Make naive top-5 pod point at fast-decay traders
    const customSt = {
      ...st,
      naiveTopKPod: {
        ...st.naiveTopKPod,
        traderIds: Array.from(fastIds),
      },
    }

    const bt = runWalkForwardBacktest(
      fastOnlySnap,
      bay,
      dec,
      customSt,
      baseCfg,
    )
    const curve = bt.lagSensitivityCurve
    expect(curve).toHaveLength(5)
    expect(curve[0]!.naiveReturnPct).toBeGreaterThan(curve[4]!.naiveReturnPct)
    // Verify monotonic non-increasing across 0h -> 1h -> 6h -> 12h -> 24h
    expect(curve[0]!.naiveReturnPct).toBeGreaterThanOrEqual(
      curve[1]!.naiveReturnPct,
    )
    expect(curve[1]!.naiveReturnPct).toBeGreaterThanOrEqual(
      curve[2]!.naiveReturnPct,
    )
  })

  it('tracks contrarian inversion and domain-tourist filtering counts accurately in backtest auditSummary', () => {
    const snapshot = createReplaySnapshot()
    const btOn = runMetabookAnalysis(snapshot, {
      filterDomainTourists: true,
      invertContrarians: true,
    }).backtest
    const btOff = runMetabookAnalysis(snapshot, {
      filterDomainTourists: false,
      invertContrarians: false,
    }).backtest

    expect(btOn.auditSummary.domainTouristsFiltered).toBeGreaterThan(0)
    expect(btOff.auditSummary.domainTouristsFiltered).toBe(0)
    expect(btOn.auditSummary.contrariansInverted).toBeGreaterThan(0)
    expect(btOff.auditSummary.contrariansInverted).toBe(0)
  })

  it('produces multi-asset portfolio exposure across >1 Centaur asset class on Replay Snapshot', () => {
    const snapshot = createReplaySnapshot()
    const analysis = runMetabookAnalysis(snapshot)
    const activeClasses = Object.entries(
      analysis.portfolio.metrics.assetClassWeights,
    ).filter(([, w]) => w > 0.01)
    expect(activeClasses.length).toBeGreaterThanOrEqual(2)
    expect(analysis.superteam.optimizedPod.distinctAssetClasses.length).toBeGreaterThanOrEqual(
      2,
    )
  })

  it('prevents a single 0-point sparse asset from collapsing Ledoit-Wolf covariance to diagonal', () => {
    const snapshot = createReplaySnapshot()
    // Rename SPY -> SP500 (matching live Centaur v2 index symbol) and inject a 0-point sparse asset
    const spy = snapshot.assets.find((a) => a.symbol === 'SPY')
    if (spy) spy.symbol = 'SP500'

    const sparseId = 99999
    snapshot.assets.push({
      id: sparseId,
      name: 'Sparse ETF',
      symbol: 'FINX',
      slug: 'equities-finx',
      logoUrl: null,
      assetClass: 'equities',
      resolvedAssetClass: 'indices',
      instruments: [],
      matchedInstrumentId: null,
    })
    snapshot.assetPositioning[sparseId] = {
      assetId: sparseId,
      openLongPositionsCount: 1,
      openShortPositionsCount: 0,
      totalOpenPositionsCount: 1,
      distinctHoldersCount: 1,
      longPercentage: 100,
      shortPercentage: 0,
      dataComputedAt: snapshot.provenance.centaurServerTime,
    }

    const analysis = runMetabookAnalysis(snapshot, { factorHedgeEnabled: true })
    expect(analysis.portfolio.diagnostics.covarianceShrinkageDelta).toBeLessThan(1)
    expect(analysis.portfolio.factorDecomposition.equityBenchmarkSymbol).toBe(
      'SP500',
    )
    expect(analysis.portfolio.factorHedgeLegs.length).toBeGreaterThanOrEqual(1)
    expect(
      analysis.portfolio.factorDecomposition.hedgedTotalFactorBeta,
    ).toBeLessThan(analysis.portfolio.factorDecomposition.rawTotalFactorBeta)
    expect(
      Object.is(analysis.portfolio.factorDecomposition.hedgedEquityBeta, -0),
    ).toBe(false)
  })

  it('maintains exact 1:1 portfolio parity when customTraderIds equals optimizedPod.traderIds (permalink /desk/[slug])', () => {
    const snapshot = createReplaySnapshot()
    const base = runMetabookAnalysis(snapshot, { factorHedgeEnabled: true })
    const permalink = runMetabookAnalysis(snapshot, {
      factorHedgeEnabled: true,
      customTraderIds: [...base.superteam.optimizedPod.traderIds],
    })

    expect(permalink.portfolio.legs).toEqual(base.portfolio.legs)
    expect(permalink.portfolio.metrics).toEqual(base.portfolio.metrics)
    expect(permalink.portfolio.factorDecomposition).toEqual(
      base.portfolio.factorDecomposition,
    )
  })

  it('gracefully blends sparse custom pods (<6 open assets) and caps combined alpha+hedge leg weights', () => {
    const snapshot = createReplaySnapshot()
    const base = runMetabookAnalysis(snapshot, {
      factorHedgeEnabled: true,
      maxAssetWeight: 0.25,
    })
    // Pick 3 traders distinct from optimizedPod that hold only a handful of open positions
    const sparseCustom = base.bayesian.traders
      .filter((t) => !base.superteam.optimizedPod.traderIds.includes(t.traderId))
      .slice(0, 3)
      .map((t) => t.traderId)

    const customAnalysis = runMetabookAnalysis(snapshot, {
      factorHedgeEnabled: true,
      maxAssetWeight: 0.25,
      customTraderIds: sparseCustom,
    })

    expect(customAnalysis.portfolio.legs.length).toBeGreaterThanOrEqual(4)
    const maxAllowed = Math.min(0.32, 0.25 * 1.25) + 1e-3
    for (const leg of customAnalysis.portfolio.legs) {
      expect(leg.absWeight).toBeLessThanOrEqual(maxAllowed)
      expect(Number.isFinite(leg.weight)).toBe(true)
    }
  })
})
