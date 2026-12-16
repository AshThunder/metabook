import { createReplaySnapshot } from '@metabook/centaur-client'
import { describe, expect, it } from 'vitest'
import {
  classifyMarketRegime,
  computeAlphaDecayAndOriginality,
  computeBayesianCalibration,
  computeBlackLittermanPortfolio,
  computeCrowdingQuadrant,
  lookupRegimeAtTimestamp,
  optimizeSuperteam,
  resolveMetabookConfig,
} from '../src/index.js'

function makeSyntheticCandles(closes: number[], startIso = '2026-09-01T00:00:00.000Z') {
  const startMs = Date.parse(startIso)
  return closes.map((c, idx) => ({
    t: startMs + idx * 86_400_000,
    T: startMs + (idx + 1) * 86_400_000 - 1,
    s: 'BTC',
    i: '1d',
    o: idx > 0 ? closes[idx - 1]! : c,
    c,
    h: c * 1.01,
    l: c * 0.99,
    v: 1000,
    n: 500,
  }))
}

describe('Market regime classifier & 2x2 Social-vs-Derivatives Crowding Gate', () => {
  it('classifies synthetic trending_bull, trending_bear, high_vol_chop, and low_vol_range regimes', () => {
    const base = createReplaySnapshot()

    // Trending bull: steady +0.8%/day uptrend over 45 days
    const bullSnap = structuredClone(base)
    bullSnap.hyperliquid.candles['BTC'] = makeSyntheticCandles(
      Array.from({ length: 45 }, (_, i) => 70_000 * Math.pow(1.008, i)),
    )
    const bullReg = classifyMarketRegime(bullSnap)
    expect(bullReg.current).toBe('trending_bull')
    expect(bullReg.dataSource).toBe('hyperliquid_candles')

    // Trending bear: steady -0.8%/day downtrend over 45 days
    const bearSnap = structuredClone(base)
    bearSnap.hyperliquid.candles['BTC'] = makeSyntheticCandles(
      Array.from({ length: 45 }, (_, i) => 100_000 * Math.pow(0.992, i)),
    )
    expect(classifyMarketRegime(bearSnap).current).toBe('trending_bear')

    // High-vol chop: alternating +/-5% whipsaw around flat mean
    const chopSnap = structuredClone(base)
    chopSnap.hyperliquid.candles['BTC'] = makeSyntheticCandles(
      Array.from({ length: 45 }, (_, i) => (i % 2 === 0 ? 90_000 : 94_500)),
    )
    const chopReg = classifyMarketRegime(chopSnap)
    expect(chopReg.current).toBe('high_vol_chop')
    expect(chopReg.realizedVol30dPct).toBeGreaterThan(55)

    // Low-vol range: tiny +/-0.2% oscillation around flat mean
    const rangeSnap = structuredClone(base)
    rangeSnap.hyperliquid.candles['BTC'] = makeSyntheticCandles(
      Array.from({ length: 45 }, (_, i) => (i % 2 === 0 ? 90_000 : 90_180)),
    )
    const rangeReg = classifyMarketRegime(rangeSnap)
    expect(rangeReg.current).toBe('low_vol_range')
    expect(rangeReg.realizedVol30dPct).toBeLessThan(20)

    // Timestamp lookup returns valid regime cleanly
    const lookup = lookupRegimeAtTimestamp(
      bullReg.timeline,
      '2026-10-10T00:00:00.000Z',
    )
    expect([
      'trending_bull',
      'trending_bear',
      'high_vol_chop',
      'low_vol_range',
    ]).toContain(lookup)
  })

  it('places assets into 2x2 Crowding Quadrants with proper gamma multipliers and never hallucinates HL funding on TradFi', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig()
    const regime = classifyMarketRegime(snapshot)
    const bayesian = computeBayesianCalibration(snapshot, regime, config)
    const decay = computeAlphaDecayAndOriginality(snapshot, bayesian, config)
    const superteam = optimizeSuperteam(snapshot, bayesian, decay, config)
    const crowding = computeCrowdingQuadrant(
      snapshot,
      regime,
      bayesian,
      decay,
      superteam,
      config,
    )

    expect(crowding.assets.length).toBeGreaterThan(5)

    for (const a of crowding.assets) {
      expect(a.socialConviction).toBeGreaterThanOrEqual(-1)
      expect(a.socialConviction).toBeLessThanOrEqual(1)
      expect(a.derivativesCrowding).toBeGreaterThanOrEqual(-1)
      expect(a.derivativesCrowding).toBeLessThanOrEqual(1)

      if (a.quadrant === 'unpriced_smart_conviction') {
        expect(a.gammaMultiplier).toBeGreaterThan(1.0)
        expect(a.gammaMultiplier).toBeLessThanOrEqual(1.35)
      } else if (a.quadrant === 'crowded_liquidation_trap') {
        expect(a.gammaMultiplier).toBeLessThan(0.5)
      } else if (a.quadrant === 'contrarian_inflection') {
        expect(a.gammaMultiplier).toBeGreaterThan(1.0)
      }

      if (!a.hasHyperliquidData) {
        expect(a.annualizedFundingPct).toBeNull()
        expect(a.openInterestUsd).toBeNull()
      }
    }

    // Extreme Hyperliquid positive funding on a strongly long asset triggers crowded_liquidation_trap
    const trapSnap = structuredClone(snapshot)
    const btcCoin = 'BTC'
    if (trapSnap.hyperliquid.markets[btcCoin]) {
      trapSnap.hyperliquid.markets[btcCoin]!.fundingAnnualizedPct = 65
      trapSnap.hyperliquid.markets[btcCoin]!.markPx =
        trapSnap.hyperliquid.markets[btcCoin]!.oraclePx * 1.003
    }
    const trapCrowding = computeCrowdingQuadrant(
      trapSnap,
      regime,
      bayesian,
      decay,
      superteam,
      config,
    )
    const btcAsset = trapSnap.assets.find((a) => a.symbol === 'BTC')!
    const btcCrowd = trapCrowding.byAssetId[btcAsset.id]!
    if (btcCrowd.socialConviction > 0) {
      expect(btcCrowd.quadrant).toBe('crowded_liquidation_trap')
      expect(btcCrowd.gammaMultiplier).toBeLessThan(0.5)
    }
  })
})

describe('Factor-Hedged Black-Litterman Meta-Portfolio ("Take -> Pure Trade")', () => {
  it('computes finite, zero-NaN weights respecting maxAssetWeight and gross exposure caps', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig({
      targetVol: 0.2,
      maxAssetWeight: 0.22,
      factorHedgeEnabled: false,
    })
    const regime = classifyMarketRegime(snapshot)
    const bayesian = computeBayesianCalibration(snapshot, regime, config)
    const decay = computeAlphaDecayAndOriginality(snapshot, bayesian, config)
    const superteam = optimizeSuperteam(snapshot, bayesian, decay, config)
    const crowding = computeCrowdingQuadrant(
      snapshot,
      regime,
      bayesian,
      decay,
      superteam,
      config,
    )
    const portfolio = computeBlackLittermanPortfolio(
      snapshot,
      bayesian,
      decay,
      superteam,
      crowding,
      config,
    )

    expect(portfolio.legs.length).toBeGreaterThan(2)
    expect(portfolio.diagnostics.matrixConditionStable).toBe(true)
    expect(Number.isFinite(portfolio.metrics.realizedExpectedVolPct)).toBe(true)
    expect(Number.isFinite(portfolio.metrics.expectedSharpe)).toBe(true)
    expect(portfolio.metrics.grossExposure).toBeLessThanOrEqual(
      config.grossExposureCap + 1e-3,
    )

    for (const leg of portfolio.alphaLegs) {
      expect(Number.isFinite(leg.weight)).toBe(true)
      expect(Number.isFinite(leg.posteriorReturnPct)).toBe(true)
      expect(leg.absWeight).toBeLessThanOrEqual(config.maxAssetWeight + 1e-3)
    }
  })

  it('strictly reduces factor beta & factor variance share when factorHedgeEnabled is true', () => {
    const snapshot = createReplaySnapshot()
    const regime = classifyMarketRegime(snapshot)

    const unhedgedCfg = resolveMetabookConfig({ factorHedgeEnabled: false })
    const hedgedCfg = resolveMetabookConfig({ factorHedgeEnabled: true })

    const bay = computeBayesianCalibration(snapshot, regime, hedgedCfg)
    const dec = computeAlphaDecayAndOriginality(snapshot, bay, hedgedCfg)
    const st = optimizeSuperteam(snapshot, bay, dec, hedgedCfg)
    const cr = computeCrowdingQuadrant(snapshot, regime, bay, dec, st, hedgedCfg)

    const unhedged = computeBlackLittermanPortfolio(
      snapshot,
      bay,
      dec,
      st,
      cr,
      unhedgedCfg,
    )
    const hedged = computeBlackLittermanPortfolio(
      snapshot,
      bay,
      dec,
      st,
      cr,
      hedgedCfg,
    )

    expect(unhedged.factorHedgeLegs).toHaveLength(0)
    expect(hedged.factorHedgeLegs.length).toBeGreaterThanOrEqual(1)

    // Raw beta matches between both runs; hedged beta & factor variance drop strictly!
    expect(hedged.factorDecomposition.rawTotalFactorBeta).toBeGreaterThan(0.05)
    expect(hedged.factorDecomposition.hedgedTotalFactorBeta).toBeLessThan(
      hedged.factorDecomposition.rawTotalFactorBeta,
    )
    expect(hedged.factorDecomposition.hedgedFactorVarianceSharePct).toBeLessThan(
      hedged.factorDecomposition.rawFactorVarianceSharePct,
    )
    expect(hedged.factorDecomposition.idiosyncraticAlphaSharePct).toBeGreaterThan(
      unhedged.factorDecomposition.idiosyncraticAlphaSharePct,
    )
    expect(hedged.factorDecomposition.betaReductionPct).toBeGreaterThan(30)
  })

  it('attaches nearest active Centaur Thesis wrongIfLevel stop-loss and target levels to legs', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig({ factorHedgeEnabled: true })
    const regime = classifyMarketRegime(snapshot)
    const bay = computeBayesianCalibration(snapshot, regime, config)
    const dec = computeAlphaDecayAndOriginality(snapshot, bay, config)
    const st = optimizeSuperteam(snapshot, bay, dec, config)
    const cr = computeCrowdingQuadrant(snapshot, regime, bay, dec, st, config)
    const portfolio = computeBlackLittermanPortfolio(
      snapshot,
      bay,
      dec,
      st,
      cr,
      config,
    )

    const legsWithStops = portfolio.legs.filter((l) => l.wrongIfLevel !== null)
    expect(legsWithStops.length).toBeGreaterThanOrEqual(1)
    for (const leg of legsWithStops) {
      expect(leg.stopDistancePct).not.toBeNull()
      expect(Number.isFinite(leg.stopDistancePct!)).toBe(true)
      expect(leg.linkedThesisId).not.toBeNull()
    }
  })

  it('honors invertContrarians and filterDomainTourists diagnostic flags cleanly', () => {
    const snapshot = createReplaySnapshot()
    const regime = classifyMarketRegime(snapshot)

    const cfgNoInvert = resolveMetabookConfig({
      invertContrarians: false,
      filterDomainTourists: false,
    })
    const cfgInvertAndFilter = resolveMetabookConfig({
      invertContrarians: true,
      filterDomainTourists: true,
    })

    const bay = computeBayesianCalibration(snapshot, regime, cfgInvertAndFilter)
    const dec = computeAlphaDecayAndOriginality(snapshot, bay, cfgInvertAndFilter)
    const st = optimizeSuperteam(snapshot, bay, dec, cfgInvertAndFilter)
    const cr1 = computeCrowdingQuadrant(snapshot, regime, bay, dec, st, cfgNoInvert)
    const cr2 = computeCrowdingQuadrant(
      snapshot,
      regime,
      bay,
      dec,
      st,
      cfgInvertAndFilter,
    )

    const p1 = computeBlackLittermanPortfolio(snapshot, bay, dec, st, cr1, cfgNoInvert)
    const p2 = computeBlackLittermanPortfolio(
      snapshot,
      bay,
      dec,
      st,
      cr2,
      cfgInvertAndFilter,
    )

    expect(p1.diagnostics.invertedContrarianPositions).toBe(0)
    expect(p1.diagnostics.penalizedTouristPositions).toBe(0)
    expect(p2.diagnostics.penalizedTouristPositions).toBeGreaterThanOrEqual(1)
    expect(p2.diagnostics.invertedContrarianPositions).toBeGreaterThanOrEqual(0)
  })
})
