import { createReplaySnapshot } from '@metabook/centaur-client'
import { describe, expect, it } from 'vitest'
import {
  BETA_PRIOR_ALPHA,
  BETA_PRIOR_BETA,
  classifyMarketRegime,
  computeBayesianCalibration,
  computeDomainCompetence,
  computeEffectiveIndependentBets,
  computeIntegrityMultiplier,
  jacobiEigenSymmetric,
  ledoitWolfShrinkageCovariance,
  matInverse,
  matMul,
  resolveMetabookConfig,
  SHARPE_SHRINKAGE_N0,
  shrinkSharpe,
  shrinkWinRate,
} from '../src/index.js'

describe('Linear algebra & numerical stability primitives', () => {
  it('inverts a well-conditioned symmetric matrix accurately (A * A^-1 = I)', () => {
    const A = [
      [4, 1, 0.5],
      [1, 3, 0.2],
      [0.5, 0.2, 2],
    ]
    const { inverse, regularized } = matInverse(A)
    expect(regularized).toBe(false)
    const prod = matMul(A, inverse)
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        expect(prod[i]![j]!).toBeCloseTo(i === j ? 1 : 0, 8)
      }
    }
  })

  it('regularizes a singular matrix gracefully without NaN or Infinity', () => {
    const singular = [
      [1, 1],
      [1, 1],
    ]
    const { inverse, regularized } = matInverse(singular)
    expect(regularized).toBe(true)
    for (const row of inverse) {
      for (const v of row) {
        expect(Number.isFinite(v)).toBe(true)
      }
    }
  })

  it('computes exact Jacobi eigenvalues & trace invariant on symmetric matrices', () => {
    const S = [
      [1.0, 0.6, 0.2],
      [0.6, 1.0, 0.4],
      [0.2, 0.4, 1.0],
    ]
    const { eigenvalues, eigenvectors } = jacobiEigenSymmetric(S)
    expect(eigenvalues).toHaveLength(3)
    // Sorted descending
    expect(eigenvalues[0]!).toBeGreaterThanOrEqual(eigenvalues[1]!)
    expect(eigenvalues[1]!).toBeGreaterThanOrEqual(eigenvalues[2]!)
    // Trace invariant: sum(lambda) = tr(S) = 3.0
    const trace = eigenvalues.reduce((a, b) => a + b, 0)
    expect(trace).toBeCloseTo(3.0, 8)
    // Verify A * v_m = lambda_m * v_m
    for (let col = 0; col < 3; col++) {
      const v = [eigenvectors[0]![col]!, eigenvectors[1]![col]!, eigenvectors[2]![col]!]
      const Av = [
        S[0]![0]! * v[0]! + S[0]![1]! * v[1]! + S[0]![2]! * v[2]!,
        S[1]![0]! * v[0]! + S[1]![1]! * v[1]! + S[1]![2]! * v[2]!,
        S[2]![0]! * v[0]! + S[2]![1]! * v[1]! + S[2]![2]! * v[2]!,
      ]
      for (let r = 0; r < 3; r++) {
        expect(Av[r]!).toBeCloseTo(eigenvalues[col]! * v[r]!, 7)
      }
    }
  })

  it('guarantees N_eff = K for identity and N_eff = 1 for perfectly correlated matrix', () => {
    const id5 = [
      [1, 0, 0, 0, 0],
      [0, 1, 0, 0, 0],
      [0, 0, 1, 0, 0],
      [0, 0, 0, 1, 0],
      [0, 0, 0, 0, 1],
    ]
    expect(computeEffectiveIndependentBets(id5).nEff).toBeCloseTo(5.0, 6)

    const ones5 = Array.from({ length: 5 }, () => [1, 1, 1, 1, 1])
    expect(computeEffectiveIndependentBets(ones5).nEff).toBeCloseTo(1.0, 6)
  })

  it('satisfies 1 <= N_eff <= K and decreases monotonically as off-diagonal correlation rises', () => {
    const makeEquiCorr = (k: number, rho: number) =>
      Array.from({ length: k }, (_, i) =>
        Array.from({ length: k }, (_, j) => (i === j ? 1 : rho)),
      )

    const n0 = computeEffectiveIndependentBets(makeEquiCorr(5, 0.0)).nEff
    const n2 = computeEffectiveIndependentBets(makeEquiCorr(5, 0.25)).nEff
    const n5 = computeEffectiveIndependentBets(makeEquiCorr(5, 0.55)).nEff
    const n9 = computeEffectiveIndependentBets(makeEquiCorr(5, 0.9)).nEff

    expect(n0).toBeGreaterThan(n2)
    expect(n2).toBeGreaterThan(n5)
    expect(n5).toBeGreaterThan(n9)
    for (const val of [n0, n2, n5, n9]) {
      expect(val).toBeGreaterThanOrEqual(1)
      expect(val).toBeLessThanOrEqual(5)
    }
  })

  it('produces strictly PSD invertible covariance via Ledoit-Wolf shrinkage even on constant/short series', () => {
    const returns = [
      [0.01, -0.02, 0.015, 0.005, -0.01, 0.02],
      [0.0, 0.0, 0.0, 0.0, 0.0, 0.0], // constant zero series
      [0.02, -0.04, 0.03, 0.01, -0.02, 0.04], // perfectly collinear with asset 0
    ]
    const { covariance, shrinkageDelta } = ledoitWolfShrinkageCovariance(returns)
    expect(shrinkageDelta).toBeGreaterThanOrEqual(0.12)
    expect(shrinkageDelta).toBeLessThanOrEqual(0.88)
    const { eigenvalues } = jacobiEigenSymmetric(covariance)
    for (const lam of eigenvalues) {
      expect(lam).toBeGreaterThan(0)
    }
    const { inverse } = matInverse(covariance)
    for (const row of inverse) {
      for (const v of row) expect(Number.isFinite(v)).toBe(true)
    }
  })
})

describe('Bayesian shrinkage, forensic integrity & domain-tourist gate', () => {
  it('enforces Beta-Binomial win-rate shrinkage monotonicity and exact prior formula', () => {
    // 3/3 = 100% small sample -> (3 + 5) / (3 + 10) = 8/13 = 0.6154
    const smallLucky = shrinkWinRate(100, 3)
    expect(smallLucky.available).toBe(true)
    expect(smallLucky.shrunkWinRate).toBeCloseTo(
      (3 + BETA_PRIOR_ALPHA) / (3 + BETA_PRIOR_ALPHA + BETA_PRIOR_BETA),
      6,
    )

    // 70% over 30 trades beats 100% over 3 trades!
    const largeConsistent = shrinkWinRate(70, 30)
    expect(largeConsistent.shrunkWinRate).toBeGreaterThan(smallLucky.shrunkWinRate)

    // Monotonicity in raw win rate for fixed sample size
    expect(shrinkWinRate(65, 20).shrunkWinRate).toBeGreaterThan(
      shrinkWinRate(55, 20).shrunkWinRate,
    )

    // Monotonicity in sample size for win rate > 50%
    expect(shrinkWinRate(70, 40).shrunkWinRate).toBeGreaterThan(
      shrinkWinRate(70, 10).shrunkWinRate,
    )
  })

  it('handles null win rate honestly (never coerces null to 0%)', () => {
    const res = shrinkWinRate(null, 10)
    expect(res.available).toBe(false)
    expect(res.shrunkWinRate).toBeCloseTo(0.5, 6)

    const zeroScored = shrinkWinRate(80, 0)
    expect(zeroScored.available).toBe(false)
    expect(zeroScored.shrunkWinRate).toBeCloseTo(0.5, 6)
  })

  it('enforces Stein Sharpe shrinkage monotonicity and handles null / <2 scored cleanly', () => {
    const sNull = shrinkSharpe(null, 15)
    expect(sNull.available).toBe(false)
    expect(sNull.shrunkSharpe).toBe(0)

    const sOne = shrinkSharpe(2.5, 1)
    expect(sOne.available).toBe(false)
    expect(sOne.shrunkSharpe).toBe(0)

    const sLowN = shrinkSharpe(1.8, 4)
    const sHighN = shrinkSharpe(1.8, 24)
    expect(sLowN.available).toBe(true)
    expect(sLowN.shrunkSharpe).toBeCloseTo((4 / (4 + SHARPE_SHRINKAGE_N0)) * 1.8, 6)
    expect(sHighN.shrunkSharpe).toBeGreaterThan(sLowN.shrunkSharpe)
    expect(sHighN.shrunkSharpe).toBeLessThan(1.8)
  })

  it('computes Forensic Integrity Multiplier in [0, 1] penalizing retrospective & unbacked views', () => {
    const clean = computeIntegrityMultiplier(0, 20, 15, 0)
    expect(clean.integrityMultiplier).toBeCloseTo(1.0, 6)

    const retroHeavy = computeIntegrityMultiplier(10, 20, 15, 0)
    expect(retroHeavy.retrospectiveRatio).toBeCloseTo(0.5, 6)
    expect(retroHeavy.integrityMultiplier).toBeCloseTo(0.5, 6)

    const talker = computeIntegrityMultiplier(0, 10, 2, 16)
    expect(talker.integrityMultiplier).toBeLessThan(clean.integrityMultiplier)
    expect(talker.integrityMultiplier).toBeGreaterThanOrEqual(0.5)
    expect(talker.skinInTheGameRatio).toBeCloseTo(2 / 18, 4)

    const worst = computeIntegrityMultiplier(10, 10, 0, 10)
    expect(worst.integrityMultiplier).toBe(0)
  })

  it('operationalizes Centaur Domain-Tourist Penalty in [0.2, 1.0]', () => {
    // Core specialist (>=40% class focus)
    const core = computeDomainCompetence(0.75, 12, 8.5, 68)
    expect(core.tag).toBe('in_domain')
    expect(core.competenceScore).toBe(1.0)

    // Crypto-first tourist pitching stocks with Centaur's -4.3% empirical drag
    const tourist = computeDomainCompetence(0.05, 5, -4.3, 35)
    expect(tourist.tag).toBe('domain_tourist')
    expect(tourist.competenceScore).toBeGreaterThanOrEqual(0.2)
    expect(tourist.competenceScore).toBeLessThan(0.45)

    // Extreme negative performance stays clamped at 0.2 floor
    const floorCheck = computeDomainCompetence(0.0, 10, -25, 10)
    expect(floorCheck.competenceScore).toBe(0.2)
  })

  it('calibrates Replay Snapshot traders, exposes rank deltas, domain tourists & regime skills', () => {
    const snapshot = createReplaySnapshot()
    const config = resolveMetabookConfig()
    const regime = classifyMarketRegime(snapshot)
    const bayesian = computeBayesianCalibration(snapshot, regime, config)

    expect(bayesian.traders.length).toBe(snapshot.traders.length)
    expect(bayesian.summary.qualifiedTraders).toBeGreaterThan(5)

    // Ranks are strict 1..N permutations
    const rawRanks = bayesian.traders.map((t) => t.rawRank).sort((a, b) => a - b)
    const calRanks = bayesian.traders.map((t) => t.calibratedRank).sort((a, b) => a - b)
    expect(rawRanks).toEqual(bayesian.traders.map((_, i) => i + 1))
    expect(calRanks).toEqual(bayesian.traders.map((_, i) => i + 1))

    // Shrinkage & forensic integrity visibly reorder hyped/thin/retrospective traders
    expect(bayesian.summary.largestRankDrop).not.toBeNull()
    expect(bayesian.summary.largestRankDrop!.rankDelta).toBeLessThan(0)
    expect(bayesian.summary.flaggedRetrospectiveTraders).toBeGreaterThanOrEqual(1)
    expect(bayesian.summary.domainTouristOpenPositions).toBeGreaterThanOrEqual(1)

    // Every open position audit has bounded competence [0.2, 1.0]
    for (const audit of bayesian.openPositionAudits) {
      expect(audit.domainCompetence).toBeGreaterThanOrEqual(0.2)
      expect(audit.domainCompetence).toBeLessThanOrEqual(1.0)
      expect(audit.confidencePenaltyPct).toBeGreaterThanOrEqual(0)
      expect(audit.confidencePenaltyPct).toBeLessThanOrEqual(80)
    }
  })
})
