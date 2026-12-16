import type { MetabookDataset } from '@metabook/centaur-client'
import { computeAlphaDecayAndOriginality } from './alpha-decay.js'
import { runWalkForwardBacktest } from './backtester.js'
import {
  BETA_PRIOR_ALPHA,
  BETA_PRIOR_BETA,
  computeBayesianCalibration,
  DOMAIN_TOURIST_THRESHOLD,
  INTEGRITY_UNBACKED_VIEW_LAMBDA,
  REGIME_SHRINKAGE_N0,
  SHARPE_SHRINKAGE_N0,
} from './bayesian.js'
import { computeBlackLittermanPortfolio } from './black-litterman.js'
import { classifyMarketRegime, computeCrowdingQuadrant } from './crowding.js'
import { optimizeSuperteam } from './superteam.js'
import { auditThesesReality } from './thesis-audit.js'
import type {
  AlphaDecayAnalysisResult,
  BacktestResult,
  BayesianAnalysisResult,
  BlackLittermanPortfolioResult,
  CrowdingAnalysisResult,
  FormulaAuditEntry,
  MarketRegimeSnapshot,
  MetabookAnalysis,
  MetabookConfig,
  ResolvedMetabookConfig,
  SuperteamAnalysisResult,
  ThesisAuditResult,
} from './types.js'
import { resolveMetabookConfig } from './types.js'

function buildFormulaAudits(params: {
  config: ResolvedMetabookConfig
  regime: MarketRegimeSnapshot
  bayesian: BayesianAnalysisResult
  alphaDecay: AlphaDecayAnalysisResult
  superteam: SuperteamAnalysisResult
  crowding: CrowdingAnalysisResult
  portfolio: BlackLittermanPortfolioResult
  thesisAudit: ThesisAuditResult
  backtest: BacktestResult
}): FormulaAuditEntry[] {
  const {
    config,
    regime,
    bayesian,
    alphaDecay,
    superteam,
    crowding,
    portfolio,
    thesisAudit,
    backtest,
  } = params

  const mbBt = backtest.byId.metabook_superteam
  const naiveBt = backtest.byId.naive_top5_leaderboard

  return [
    {
      id: 'bayesian-win-rate-sharpe',
      module: 'bayesian',
      title: 'Empirical Bayes Win-Rate & Stein Sharpe Shrinkage',
      formulaLatex:
        '\\hat{p}_i = \\frac{k_i + \\alpha_0}{n_i + \\alpha_0 + \\beta_0}, \\quad \\widehat{SR}_i = \\frac{n_i}{n_i + n_0} \\cdot SR_i',
      plainEnglish:
        'Pulls small-sample lucky streaks toward the cohort prior (50% win rate, 0 Sharpe) using Centaur scored position counts while preserving null metrics honestly.',
      parameters: {
        alpha0: BETA_PRIOR_ALPHA,
        beta0: BETA_PRIOR_BETA,
        n0: SHARPE_SHRINKAGE_N0,
        regimeShrinkageN0: REGIME_SHRINKAGE_N0,
      },
      liveResultSummary: `${bayesian.summary.qualifiedTraders}/${bayesian.summary.totalTraders} qualified traders (>=5 scored); ${
        bayesian.summary.largestRankDrop
          ? `largest hype drop: ${bayesian.summary.largestRankDrop.name} (#${bayesian.summary.largestRankDrop.rawRank} -> #${bayesian.summary.largestRankDrop.calibratedRank})`
          : 'ranks calibrated cleanly'
      }.`,
      centaurResearchRef:
        'Centaur Blog (Oct 2026): "How to Evaluate a Trader\'s Public Track Record" & "A Top Traders List You Can Defend"',
    },
    {
      id: 'forensic-integrity-domain-gate',
      module: 'bayesian',
      title: 'Forensic Integrity & Domain-Tourist Competence Gate',
      formulaLatex:
        'I_i = \\left(1 - \\frac{N_{\\text{retro}}}{N_{\\text{events}}}\\right)\\left(0.5 + 0.5\\frac{N_{\\text{pos}}}{N_{\\text{pos}} + \\lambda N_{\\text{unbacked}}}\\right), \\quad D_{i,c} \\in [0.2, 1.0]',
      plainEnglish:
        'Penalizes after-the-fact retrospective posts, talkers with views but no positions, and cross-asset domain tourists (e.g., crypto-first callers pitching stocks).',
      parameters: {
        unbackedViewLambda: INTEGRITY_UNBACKED_VIEW_LAMBDA,
        touristThreshold: DOMAIN_TOURIST_THRESHOLD,
        excludeRetrospective: config.excludeRetrospective,
        filterDomainTourists: config.filterDomainTourists,
      },
      liveResultSummary: `Flagged ${bayesian.summary.flaggedRetrospectiveTraders} retrospective-heavy traders, ${bayesian.summary.flaggedTalkersCount} talk-heavy accounts, and ${bayesian.summary.domainTouristOpenPositions}/${bayesian.summary.totalOpenPositions} open domain-tourist positions.`,
      centaurResearchRef:
        'Centaur Blog (Oct 29, 2026): "X or Telegram? What 13,000 Trades Say" (-4.3% / -800 bps domain-tourist penalty)',
    },
    {
      id: 'alpha-decay-originality',
      module: 'alpha_decay',
      title: '1D->7D->30D Alpha-Decay Slope & First-Caller Originality',
      formulaLatex:
        '\\delta_i = \\bar{r}_{30D} - \\bar{r}_{1D}, \\quad O_i = \\mathbb{E}\\left[\\max\\left(0.05, 1 - \\frac{\\Delta t_{\\text{lag}}}{24\\text{h}}\\right)\\right]',
      plainEnglish:
        'Separates fast-decay momentum callers from slow-drift compounders (flagging Better-Than-Trader Entry pullbacks) and rewards original first-callers over 24h chasers.',
      parameters: {
        peerWindowHours: 24,
        contrarianSharpeThreshold: -0.45,
        contrarianMinScored: 8,
      },
      liveResultSummary: `${alphaDecay.archetypeCounts.slow_drift_compounder} slow-drift compounders, ${alphaDecay.archetypeCounts.fast_decay_momentum} fast-decay momentum, ${alphaDecay.contrarianCandidates.length} contrarian inversion candidates, ${alphaDecay.betterThanEntryOpportunities.length} active Better-Than-Trader Entry windows.`,
      centaurResearchRef:
        'Centaur Blog (Oct 28, 2026): "Great Trading Ideas Should Be Stolen" (+500 bps original-quartile edge, -3.2% 6-24h copy decay)',
    },
    {
      id: 'tetlock-superteam-neff',
      module: 'superteam',
      title: 'Tetlock Superteam Optimizer & Jacobi Eigenvalue N_eff',
      formulaLatex:
        'J(\\mathcal{T}) = \\sum_{i \\in \\mathcal{T}} S_i (0.6 + 0.4 O_i) - \\lambda \\sum_{i<j} \\rho_{ij}, \\quad N_{\\text{eff}} = \\frac{(\\sum_m \\lambda_m)^2}{\\sum_m \\lambda_m^2}',
      plainEnglish:
        'Constructs a K-trader decorrelated pod via Greedy + 2-Opt optimization over a PSD bet-overlap Gram matrix and measures true independent bets via exact Jacobi eigendecomposition.',
      parameters: {
        superteamSize: config.superteamSize,
        corrPenaltyLambda: config.corrPenaltyLambda,
        betOverlapWeight: 0.72,
        assetFocusWeight: 0.28,
      },
      liveResultSummary: `Optimized Superteam achieves N_eff = ${superteam.optimizedPod.nEff.toFixed(2)} (avg rho ${superteam.optimizedPod.avgPairwiseCorrelation.toFixed(2)}) vs Naive Top-${config.superteamSize} N_eff = ${superteam.naiveTopKPod.nEff.toFixed(2)} (avg rho ${superteam.naiveTopKPod.avgPairwiseCorrelation.toFixed(2)}), ${superteam.improvementVsNaive.nEffMultiple.toFixed(2)}x independence.`,
      centaurResearchRef:
        'Centaur Blog (Oct 29, 2026): "What Is a Leaderboard Actually Worth?" (Superteam 77% profitable weeks vs 38%, 1/6th drawdown)',
    },
    {
      id: 'crowding-quadrant-gate',
      module: 'crowding',
      title: '2x2 Social-vs-Derivatives Crowding Gate & Regime Classifier',
      formulaLatex:
        'Q_k = \\gamma_k \\cdot c_k \\cdot \\sigma_k \\cdot \\text{IR}_{\\text{scale}}, \\quad \\gamma_k \\in [0.22, 1.35]',
      plainEnglish:
        'Fuses Centaur skill conviction & smart-money divergence with live Hyperliquid funding, open interest, basis, and l2Book depth to boost unpriced conviction and haircut liquidation traps.',
      parameters: {
        activeRegime: regime.current,
        btcRealizedVol30dPct: regime.realizedVol30dPct,
        btcTrend20dPct: regime.trend20dPct,
      },
      liveResultSummary: `Regime: ${regime.label}. Classified ${crowding.assets.length} assets: ${crowding.quadrantCounts.unpriced_smart_conviction} Unpriced Conviction, ${crowding.quadrantCounts.contrarian_inflection} Contrarian Inflection, ${crowding.quadrantCounts.crowded_liquidation_trap} Liquidation Traps.`,
      centaurResearchRef:
        'Centaur Blog (Oct 28, 2026): "Can You Trust Sentiment Signals?" + Live Hyperliquid /info derivatives microstructure',
    },
    {
      id: 'black-litterman-factor-hedge',
      module: 'black_litterman',
      title: 'Black-Litterman Posterior & Factor Beta Stripping ("Take -> Pure Trade")',
      formulaLatex:
        '\\mu_{BL} = [(\\tau\\Sigma)^{-1} + P^\\top \\Omega^{-1} P]^{-1}[(\\tau\\Sigma)^{-1}\\Pi + P^\\top \\Omega^{-1} Q], \\quad h_F = -\\alpha \\Sigma_{FF}^{-1} c_F',
      plainEnglish:
        'Blends equilibrium prior with crowding-gated Superteam views using Ledoit-Wolf shrinkage covariance, targets annualized volatility, strips BTC/Equity index beta, and attaches Centaur wrongIf stops.',
      parameters: {
        tau: config.tau,
        riskAversion: config.riskAversion,
        targetVolPct: config.targetVolPct,
        maxAssetWeightPct: Math.round(config.maxAssetWeight * 100),
        factorHedgeEnabled: config.factorHedgeEnabled,
        lwShrinkageDelta: portfolio.diagnostics.covarianceShrinkageDelta,
      },
      liveResultSummary: `${portfolio.metrics.activeAssetCount} target legs, realized exp vol ${portfolio.metrics.realizedExpectedVolPct.toFixed(1)}%, exp Sharpe ${portfolio.metrics.expectedSharpe.toFixed(2)}; factor variance share ${portfolio.factorDecomposition.rawFactorVarianceSharePct.toFixed(1)}% -> ${portfolio.factorDecomposition.hedgedFactorVarianceSharePct.toFixed(1)}% (${portfolio.factorDecomposition.betaReductionPct.toFixed(1)}% beta cut).`,
      centaurResearchRef:
        'Centaur Blog (Oct 29, 2026): "The Take Is Not the Trade" & "The Four Stages of Alpha"',
    },
    {
      id: 'thesis-reach-vs-skill',
      module: 'thesis_audit',
      title: 'Reach-vs-Skill Thesis & Debate Reality Audit',
      formulaLatex:
        '\\Delta_{\\text{div}} = \\left|\\text{SkillBullShare} - \\text{ReachBullShare}\\right|, \\quad W_{\\text{skill}} = \\max(0, \\widehat{SR}_i + 0.35)\\cdot I_i \\cdot M_{\\text{skin}}',
      plainEnglish:
        'Corrects Centaur thesis importance (which weights by follower reach) using backers\' Bayesian shrunk 30D Sharpe, forensic integrity, and open-position skin-in-the-game.',
      parameters: {
        skinInTheGameMultiplier: 1.65,
        talkOnlyMultiplier: 0.4,
      },
      liveResultSummary: `Audited ${thesisAudit.summary.totalTheses} theses across ${thesisAudit.summary.totalDebates} bull/bear debates (${thesisAudit.summary.flippedDebatesCount} verdict flips, ${thesisAudit.summary.pricedKillCount} priced-kill wrongIf stops).`,
      centaurResearchRef:
        'Centaur SKILL.md Thesis Importance Specification (Reach != Track Record warning)',
    },
    {
      id: 'walk-forward-lag-backtester',
      module: 'backtester',
      title: 'Walk-Forward Entry-Lag, Slippage & Alpha-Decay Backtester',
      formulaLatex:
        't_{\\text{entry}} = t_{\\text{writtenAt}} + \\Delta_{\\text{lag}}, \\quad r_{\\text{net}, t} = r_{\\text{gross}, t} - \\text{turnover}_t \\cdot c_{\\text{slip}} - \\text{gross}_t \\cdot c_{\\text{fund}} - c_{\\text{decay}}',
      plainEnglish:
        'Simulates 5 competing strategies strictly walk-forward (autoGenerated always excluded) across configurable entry lag, slippage, funding drag, domain-tourist filtering, and factor hedging.',
      parameters: {
        entryLagHours: config.entryLagHours,
        slippageBps: config.slippageBps,
        fundingBpsPerDay: config.fundingBpsPerDay,
        excludeRetrospective: config.excludeRetrospective,
        factorHedgeEnabled: config.factorHedgeEnabled,
      },
      liveResultSummary: `MetaBook ${mbBt.totalReturnPct >= 0 ? '+' : ''}${mbBt.totalReturnPct.toFixed(1)}% (Sharpe ${mbBt.sharpeRatio.toFixed(2)}, MaxDD ${mbBt.maxDrawdownPct.toFixed(1)}%, ${mbBt.winWeekPct.toFixed(0)}% win wks) vs Naive Top-5 ${naiveBt.totalReturnPct >= 0 ? '+' : ''}${naiveBt.totalReturnPct.toFixed(1)}% (Sharpe ${naiveBt.sharpeRatio.toFixed(2)}, MaxDD ${naiveBt.maxDrawdownPct.toFixed(1)}%).`,
      centaurResearchRef:
        'Centaur Oct 2026 Empirical Trilogy (OOS Leaderboard Decay + Latency Alpha Decay)',
    },
  ]
}

/**
 * Single deterministic entrypoint running the full 7-module Metabook quant pipeline.
 * Pure, zero external I/O, zero hallucination, 100% reproducible given (dataset, config).
 */
export function runMetabookAnalysis(
  dataset: MetabookDataset,
  config?: Partial<MetabookConfig>,
): MetabookAnalysis {
  const resolvedConfig = resolveMetabookConfig(config)
  const regime = classifyMarketRegime(dataset)
  const bayesian = computeBayesianCalibration(dataset, regime, resolvedConfig)
  const alphaDecay = computeAlphaDecayAndOriginality(
    dataset,
    bayesian,
    resolvedConfig,
  )
  const superteam = optimizeSuperteam(
    dataset,
    bayesian,
    alphaDecay,
    resolvedConfig,
  )
  const crowding = computeCrowdingQuadrant(
    dataset,
    regime,
    bayesian,
    alphaDecay,
    superteam,
    resolvedConfig,
  )
  const portfolio = computeBlackLittermanPortfolio(
    dataset,
    bayesian,
    alphaDecay,
    superteam,
    crowding,
    resolvedConfig,
  )
  const thesisAudit = auditThesesReality(dataset, bayesian)
  const backtest = runWalkForwardBacktest(
    dataset,
    bayesian,
    alphaDecay,
    superteam,
    resolvedConfig,
  )

  const formulaAudits = buildFormulaAudits({
    config: resolvedConfig,
    regime,
    bayesian,
    alphaDecay,
    superteam,
    crowding,
    portfolio,
    thesisAudit,
    backtest,
  })

  return {
    computedAt: dataset.provenance.centaurServerTime,
    provenance: dataset.provenance,
    config: resolvedConfig,
    regime,
    bayesian,
    alphaDecay,
    superteam,
    crowding,
    portfolio,
    thesisAudit,
    backtest,
    formulaAudits,
  }
}

/**
 * Fast sub-runner for interactive Superteam Lab recalculations (e.g. changing K or customTraderIds).
 */
export function recomputeSuperteam(
  dataset: MetabookDataset,
  config?: Partial<MetabookConfig>,
  cached?: {
    regime?: MarketRegimeSnapshot
    bayesian?: BayesianAnalysisResult
    alphaDecay?: AlphaDecayAnalysisResult
  },
): SuperteamAnalysisResult {
  const resolved = resolveMetabookConfig(config)
  const regime = cached?.regime ?? classifyMarketRegime(dataset)
  const bayesian =
    cached?.bayesian ?? computeBayesianCalibration(dataset, regime, resolved)
  const alphaDecay =
    cached?.alphaDecay ??
    computeAlphaDecayAndOriginality(dataset, bayesian, resolved)
  return optimizeSuperteam(dataset, bayesian, alphaDecay, resolved)
}

/**
 * Fast sub-runner for interactive Command Deck portfolio recalculations
 * (e.g. toggling factorHedgeEnabled, filterDomainTourists, invertContrarians, targetVol, maxAssetWeight).
 */
export function recomputePortfolio(
  dataset: MetabookDataset,
  config?: Partial<MetabookConfig>,
  cached?: {
    regime?: MarketRegimeSnapshot
    bayesian?: BayesianAnalysisResult
    alphaDecay?: AlphaDecayAnalysisResult
    superteam?: SuperteamAnalysisResult
  },
): {
  crowding: CrowdingAnalysisResult
  portfolio: BlackLittermanPortfolioResult
} {
  const resolved = resolveMetabookConfig(config)
  const regime = cached?.regime ?? classifyMarketRegime(dataset)
  const bayesian =
    cached?.bayesian ?? computeBayesianCalibration(dataset, regime, resolved)
  const alphaDecay =
    cached?.alphaDecay ??
    computeAlphaDecayAndOriginality(dataset, bayesian, resolved)
  const superteam =
    cached?.superteam ??
    optimizeSuperteam(dataset, bayesian, alphaDecay, resolved)
  const crowding = computeCrowdingQuadrant(
    dataset,
    regime,
    bayesian,
    alphaDecay,
    superteam,
    resolved,
  )
  const portfolio = computeBlackLittermanPortfolio(
    dataset,
    bayesian,
    alphaDecay,
    superteam,
    crowding,
    resolved,
  )
  return { crowding, portfolio }
}

/**
 * Fast sub-runner for interactive Honest Backtester slider updates
 * (e.g. entryLagHours, slippageBps, fundingBpsPerDay, excludeRetrospective, factorHedgeEnabled).
 */
export function recomputeBacktest(
  dataset: MetabookDataset,
  config?: Partial<MetabookConfig>,
  cached?: {
    regime?: MarketRegimeSnapshot
    bayesian?: BayesianAnalysisResult
    alphaDecay?: AlphaDecayAnalysisResult
    superteam?: SuperteamAnalysisResult
  },
): BacktestResult {
  const resolved = resolveMetabookConfig(config)
  const regime = cached?.regime ?? classifyMarketRegime(dataset)
  const bayesian =
    cached?.bayesian ?? computeBayesianCalibration(dataset, regime, resolved)
  const alphaDecay =
    cached?.alphaDecay ??
    computeAlphaDecayAndOriginality(dataset, bayesian, resolved)
  const superteam =
    cached?.superteam ??
    optimizeSuperteam(dataset, bayesian, alphaDecay, resolved)
  return runWalkForwardBacktest(
    dataset,
    bayesian,
    alphaDecay,
    superteam,
    resolved,
  )
}
