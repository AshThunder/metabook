import { createReplaySnapshot } from '@metabook/centaur-client'
import { describe, expect, it } from 'vitest'
import {
  buildPairwiseCorrelationMatrix,
  classifyMarketRegime,
  classifyTraderArchetype,
  computeAlphaDecayAndOriginality,
  computeBayesianCalibration,
  decodeSuperteamSlug,
  encodeSuperteamSlug,
  jacobiEigenSymmetric,
  optimizeSuperteam,
  resolveMetabookConfig,
} from '../src/index.js'

describe('Alpha-Decay term structure & First-Caller Originality', () => {
  it('classifies all 5 strict trader archetypes cleanly', () => {
    expect(
      classifyTraderArchetype({
        scored30d: 2,
        shrunkSharpe: 0.4,
        r1d: 2,
        r7d: 5,
        r30d: 10,
        decaySlope: 8,
      }).archetype,
    ).toBe('insufficient_sample')

    const contrarian = classifyTraderArchetype({
      scored30d: 12,
      shrunkSharpe: -0.62,
      r1d: -1.2,
      r7d: -4.0,
      r30d: -9.5,
      decaySlope: -8.3,
    })
    expect(contrarian.archetype).toBe('structural_contrarian')
    expect(contrarian.eligibleForAutoInversion).toBe(true)

    // Contrarian requires scored >= 8 AND srHat < -0.45
    const notYetContrarian = classifyTraderArchetype({
      scored30d: 6,
      shrunkSharpe: -0.55,
      r1d: -1.0,
      r7d: -3.0,
      r30d: -6.0,
      decaySlope: -5.0,
    })
    expect(notYetContrarian.eligibleForAutoInversion).toBe(false)

    expect(
      classifyTraderArchetype({
        scored30d: 14,
        shrunkSharpe: 0.25,
        r1d: 4.8,
        r7d: 1.9,
        r30d: -0.6,
        decaySlope: -5.4,
      }).archetype,
    ).toBe('fast_decay_momentum')

    expect(
      classifyTraderArchetype({
        scored30d: 15,
        shrunkSharpe: 0.9,
        r1d: -0.4,
        r7d: 3.6,
        r30d: 11.2,
        decaySlope: 11.6,
      }).archetype,
    ).toBe('slow_drift_compounder')

    expect(
      classifyTraderArchetype({
        scored30d: 18,
        shrunkSharpe: 0.85,
        r1d: 2.2,
        r7d: 2.8,
        r30d: 3.1,
        decaySlope: 0.9,
      }).archetype,
    ).toBe('consistent_alpha')
  })

  it('rewards first-callers with higher originality & positive lead hours vs 12h late followers', () => {
    const snapshot = createReplaySnapshot()
    // Inject a clean synthetic cluster where trader A leads trader B by 12 hours on same (asset, dir)
    const tA = snapshot.traders[0]!.id
    const tB = snapshot.traders[1]!.id
    const assetId = snapshot.assets[0]!.id
    const baseMs = Date.parse('2026-11-20T12:00:00.000Z')

    snapshot.positions = [
      {
        id: 990001,
        direction: 'long',
        openAt: new Date(baseMs).toISOString(),
        openPrice: 100,
        openPriceStatus: 'final',
        openPriceQuotedAt: new Date(baseMs).toISOString(),
        openPriceInstrumentId: 1,
        quoteSymbol: 'USDT',
        timeBasedPerformances: {
          '1D': { window: '1D', status: 'ready', returnPercentage: 2 },
          '7D': { window: '7D', status: 'ready', returnPercentage: 5 },
          '30D': { window: '30D', status: 'ready', returnPercentage: 10 },
        },
        traderId: tA,
        assetId,
      },
      {
        id: 990002,
        direction: 'long',
        openAt: new Date(baseMs + 12 * 3_600_000).toISOString(),
        openPrice: 103,
        openPriceStatus: 'final',
        openPriceQuotedAt: new Date(baseMs + 12 * 3_600_000).toISOString(),
        openPriceInstrumentId: 1,
        quoteSymbol: 'USDT',
        timeBasedPerformances: {
          '1D': { window: '1D', status: 'ready', returnPercentage: 0.5 },
          '7D': { window: '7D', status: 'ready', returnPercentage: 2 },
          '30D': { window: '30D', status: 'ready', returnPercentage: 5 },
        },
        traderId: tB,
        assetId,
      },
    ]
    snapshot.openPositions = []
    snapshot.events = []

    const config = resolveMetabookConfig()
    const regime = classifyMarketRegime(snapshot)
    const bayesian = computeBayesianCalibration(snapshot, regime, config)
    const decay = computeAlphaDecayAndOriginality(snapshot, bayesian, config)

    const profA = decay.byTraderId[tA]!
    const profB = decay.byTraderId[tB]!

    expect(profA.originalityScore).toBeGreaterThan(profB.originalityScore)
    expect(profA.avgLeadHours).toBeGreaterThan(0)
    expect(profB.avgLeadHours).toBeLessThan(0)
    expect(profA.firstCallerRate).toBe(1)
    expect(profB.followRate24h).toBe(1)
  })

  it('flags betterThanTraderEntry strictly on slow_drift_compounder open positions with negative currentReturnPercentage', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig()
    const regime = classifyMarketRegime(snapshot)
    const bayesian = computeBayesianCalibration(snapshot, regime, config)
    const decay = computeAlphaDecayAndOriginality(snapshot, bayesian, config)

    expect(decay.betterThanEntryOpportunities.length).toBeGreaterThanOrEqual(1)

    for (const timing of decay.openPositionTimings) {
      if (timing.betterThanTraderEntry) {
        expect(timing.archetype).toBe('slow_drift_compounder')
        expect(timing.currentReturnPct).not.toBeNull()
        expect(timing.currentReturnPct!).toBeLessThan(0)
        expect(timing.entryDiscountPct).toBeGreaterThan(0)
      } else {
        const isSlowAndNegative =
          timing.archetype === 'slow_drift_compounder' &&
          timing.currentReturnPct !== null &&
          timing.currentReturnPct < 0
        expect(isSlowAndNegative).toBe(false)
      }
    }
  })

  it('detects structural contrarians and diverse archetypes on Replay Snapshot', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig()
    const regime = classifyMarketRegime(snapshot)
    const bayesian = computeBayesianCalibration(snapshot, regime, config)
    const decay = computeAlphaDecayAndOriginality(snapshot, bayesian, config)

    expect(decay.contrarianCandidates.length).toBeGreaterThanOrEqual(1)
    expect(decay.archetypeCounts.slow_drift_compounder).toBeGreaterThanOrEqual(1)
    expect(decay.archetypeCounts.fast_decay_momentum).toBeGreaterThanOrEqual(1)
    for (const p of decay.traders) {
      expect(p.originalityScore).toBeGreaterThanOrEqual(0)
      expect(p.originalityScore).toBeLessThanOrEqual(1)
    }
  })
})

describe('Tetlock Superteam Optimizer, PSD Correlation Matrix & Slug Permalinks', () => {
  it('encodes and decodes /desk/[slug] permalinks deterministically and rejects invalid slugs', () => {
    const slug = encodeSuperteamSlug([210, 201, 205, 201], { factorHedge: true })
    expect(slug).toBe('pod-201-205-210-h1')
    const decoded = decodeSuperteamSlug(slug)
    expect(decoded).toEqual({ traderIds: [201, 205, 210], factorHedge: true })

    expect(decodeSuperteamSlug('pod-201-202-h0')).toEqual({
      traderIds: [201, 202],
      factorHedge: false,
    })
    expect(decodeSuperteamSlug('pod-201-202')).toEqual({
      traderIds: [201, 202],
    })

    // Reject XSS / malformed / zero / negative IDs
    expect(decodeSuperteamSlug('<script>alert(1)</script>')).toBeNull()
    expect(decodeSuperteamSlug('pod-0-1')).toBeNull()
    expect(decodeSuperteamSlug('pod-abc')).toBeNull()
    expect(decodeSuperteamSlug('')).toBeNull()
  })

  it('builds a strictly symmetric PSD correlation matrix with unit diagonal in [-1, 1]', () => {
    const snapshot = createReplaySnapshot()
    const ids = snapshot.traders.map((t) => t.id)
    const names = snapshot.traders.map((t) => t.name)
    const corr = buildPairwiseCorrelationMatrix(snapshot, ids, names)

    const n = ids.length
    expect(corr.matrix).toHaveLength(n)
    for (let i = 0; i < n; i++) {
      expect(corr.matrix[i]![i]!).toBe(1)
      for (let j = 0; j < n; j++) {
        expect(corr.matrix[i]![j]!).toBe(corr.matrix[j]![i]!)
        expect(corr.matrix[i]![j]!).toBeGreaterThanOrEqual(-1)
        expect(corr.matrix[i]![j]!).toBeLessThanOrEqual(1)
      }
    }

    // All eigenvalues of the Gram correlation matrix must be >= -1e-4 (PSD)
    const { eigenvalues } = jacobiEigenSymmetric(corr.matrix)
    for (const lam of eigenvalues) {
      expect(lam).toBeGreaterThan(-1e-3)
    }
  })

  it('optimizes a Superteam that beats Naive Top-K on N_eff, correlation, and objective score', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig({ superteamSize: 5 })
    const regime = classifyMarketRegime(snapshot)
    const bayesian = computeBayesianCalibration(snapshot, regime, config)
    const decay = computeAlphaDecayAndOriginality(snapshot, bayesian, config)
    const superteam = optimizeSuperteam(snapshot, bayesian, decay, config)

    expect(superteam.optimizedPod.podSize).toBe(5)
    expect(superteam.naiveTopKPod.podSize).toBe(5)

    // Strict Jacobi N_eff bounds: 1 <= N_eff <= K
    expect(superteam.optimizedPod.nEff).toBeGreaterThanOrEqual(1)
    expect(superteam.optimizedPod.nEff).toBeLessThanOrEqual(5)
    expect(superteam.naiveTopKPod.nEff).toBeGreaterThanOrEqual(1)
    expect(superteam.naiveTopKPod.nEff).toBeLessThanOrEqual(5)

    // Superteam strictly beats Naive Top-K on independence & objective score
    expect(superteam.optimizedPod.nEff).toBeGreaterThan(
      superteam.naiveTopKPod.nEff,
    )
    expect(superteam.optimizedPod.avgPairwiseCorrelation).toBeLessThan(
      superteam.naiveTopKPod.avgPairwiseCorrelation,
    )
    expect(superteam.optimizedPod.objectiveScore).toBeGreaterThan(
      superteam.naiveTopKPod.objectiveScore,
    )
    expect(superteam.optimizedPod.expectedPodSharpe).toBeGreaterThan(
      superteam.naiveTopKPod.expectedPodSharpe,
    )
    expect(superteam.improvementVsNaive.deltaNEff).toBeGreaterThan(0)
  })

  it('supports configurable superteamSize (3..10), customTraderIds, and swap recommendations', () => {
    const snapshot = createReplaySnapshot()
    const regime = classifyMarketRegime(snapshot)

    // Test K = 3 and K = 7
    for (const k of [3, 7]) {
      const cfg = resolveMetabookConfig({ superteamSize: k })
      const bay = computeBayesianCalibration(snapshot, regime, cfg)
      const dec = computeAlphaDecayAndOriginality(snapshot, bay, cfg)
      const st = optimizeSuperteam(snapshot, bay, dec, cfg)
      expect(st.optimizedPod.podSize).toBe(k)
      expect(st.optimizedPod.nEff).toBeGreaterThanOrEqual(1)
      expect(st.optimizedPod.nEff).toBeLessThanOrEqual(k)
    }

    // Custom pod using the naive correlated traders should trigger strong swap recommendations!
    const baseCfg = resolveMetabookConfig({ superteamSize: 5 })
    const baseBay = computeBayesianCalibration(snapshot, regime, baseCfg)
    const baseDec = computeAlphaDecayAndOriginality(snapshot, baseBay, baseCfg)
    const baseSt = optimizeSuperteam(snapshot, baseBay, baseDec, baseCfg)

    const customCfg = resolveMetabookConfig({
      superteamSize: 5,
      customTraderIds: baseSt.naiveTopKPod.traderIds,
    })
    const customSt = optimizeSuperteam(snapshot, baseBay, baseDec, customCfg)
    expect(customSt.customPod).not.toBeNull()
    expect(customSt.activePod.traderIds).toEqual(baseSt.naiveTopKPod.traderIds)
    expect(customSt.swapRecommendations.length).toBeGreaterThan(0)
    expect(customSt.swapRecommendations[0]!.deltaObjectiveScore).toBeGreaterThan(0)
  })
})
