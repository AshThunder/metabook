import type {
  DataProvenance,
  ResolvedAssetClass,
  SourcePlatform,
  ThesisCategory,
  ThesisCitation,
  ThesisHorizon,
  ThesisSide,
  ThesisStatus,
  TraderDirection,
  TraderTag,
} from '@metabook/centaur-client'

// ---------------------------------------------------------------------------
// 1. Unified Configuration
// ---------------------------------------------------------------------------

export interface MetabookConfig {
  /** Target annualized portfolio volatility in decimal (e.g. 0.20 = 20%). Inputs > 1 are normalized by /100. */
  targetVol: number
  /** Maximum absolute single-asset weight in decimal (e.g. 0.25 = 25%). */
  maxAssetWeight: number
  /** Target Tetlock Superteam pod size (clamped to 3..10). */
  superteamSize: number
  /** Entry latency after message writtenAt / call open in hours (e.g. 0, 0.25, 1, 6, 24). */
  entryLagHours: number
  /** One-way execution slippage assumption in basis points. */
  slippageBps: number
  /** Perpetual funding drag assumption in basis points per day on gross exposure. */
  fundingBpsPerDay: number
  /** Exclude retrospective (after-the-fact) trade events from skill, portfolio, and backtest. */
  excludeRetrospective: boolean
  /** Apply Centaur's Domain-Tourist competence gate (-4.3% / -800 bps out-of-domain penalty). */
  filterDomainTourists: boolean
  /** Strip residual BTC / Equity index beta via explicit factor hedge overlay legs. */
  factorHedgeEnabled: boolean
  /** Auto-invert statistically significant negative-alpha structural contrarians. */
  invertContrarians: boolean
  /** Optional custom user-selected trader pod (e.g. from /desk/[slug] permalink). */
  customTraderIds?: number[]
  /** Optional alias for targetVol in percent (e.g. 20 for 20%); overrides targetVol if explicitly provided. */
  targetVolPct?: number
  /** Gross exposure cap in decimal (default 1.6). */
  grossExposureCap?: number
  /** Pairwise correlation penalty lambda in Superteam objective (default 0.45). */
  corrPenaltyLambda?: number
  /** Black-Litterman tau scaling parameter (default 0.05). */
  tau?: number
  /** Black-Litterman risk aversion delta (default 2.5). */
  riskAversion?: number
}

export interface ResolvedMetabookConfig {
  targetVol: number
  targetVolPct: number
  maxAssetWeight: number
  superteamSize: number
  entryLagHours: number
  slippageBps: number
  fundingBpsPerDay: number
  excludeRetrospective: boolean
  filterDomainTourists: boolean
  factorHedgeEnabled: boolean
  invertContrarians: boolean
  customTraderIds: number[] | null
  grossExposureCap: number
  corrPenaltyLambda: number
  tau: number
  riskAversion: number
}

export const DEFAULT_METABOOK_CONFIG: ResolvedMetabookConfig = {
  targetVol: 0.2,
  targetVolPct: 20,
  maxAssetWeight: 0.25,
  superteamSize: 5,
  entryLagHours: 1,
  slippageBps: 10,
  fundingBpsPerDay: 3,
  excludeRetrospective: true,
  filterDomainTourists: true,
  factorHedgeEnabled: true,
  invertContrarians: false,
  customTraderIds: null,
  grossExposureCap: 1.6,
  corrPenaltyLambda: 0.45,
  tau: 0.05,
  riskAversion: 2.5,
}

export function resolveMetabookConfig(
  input?: Partial<MetabookConfig>,
): ResolvedMetabookConfig {
  if (!input) return { ...DEFAULT_METABOOK_CONFIG }

  let targetVol = DEFAULT_METABOOK_CONFIG.targetVol
  if (typeof input.targetVolPct === 'number' && Number.isFinite(input.targetVolPct)) {
    targetVol = input.targetVolPct > 1 ? input.targetVolPct / 100 : input.targetVolPct
  } else if (typeof input.targetVol === 'number' && Number.isFinite(input.targetVol)) {
    targetVol = input.targetVol > 1 ? input.targetVol / 100 : input.targetVol
  }
  targetVol = Math.min(0.6, Math.max(0.05, targetVol))

  const rawMaxW =
    typeof input.maxAssetWeight === 'number' && Number.isFinite(input.maxAssetWeight)
      ? input.maxAssetWeight > 1
        ? input.maxAssetWeight / 100
        : input.maxAssetWeight
      : DEFAULT_METABOOK_CONFIG.maxAssetWeight
  const maxAssetWeight = Math.min(0.6, Math.max(0.05, rawMaxW))

  const superteamSize = Math.min(
    10,
    Math.max(
      3,
      Math.round(
        typeof input.superteamSize === 'number' && Number.isFinite(input.superteamSize)
          ? input.superteamSize
          : DEFAULT_METABOOK_CONFIG.superteamSize,
      ),
    ),
  )

  const entryLagHours = Math.min(
    72,
    Math.max(
      0,
      typeof input.entryLagHours === 'number' && Number.isFinite(input.entryLagHours)
        ? input.entryLagHours
        : DEFAULT_METABOOK_CONFIG.entryLagHours,
    ),
  )

  const slippageBps = Math.min(
    250,
    Math.max(
      0,
      typeof input.slippageBps === 'number' && Number.isFinite(input.slippageBps)
        ? input.slippageBps
        : DEFAULT_METABOOK_CONFIG.slippageBps,
    ),
  )

  const fundingBpsPerDay = Math.min(
    100,
    Math.max(
      0,
      typeof input.fundingBpsPerDay === 'number' && Number.isFinite(input.fundingBpsPerDay)
        ? input.fundingBpsPerDay
        : DEFAULT_METABOOK_CONFIG.fundingBpsPerDay,
    ),
  )

  const customTraderIds =
    Array.isArray(input.customTraderIds) && input.customTraderIds.length > 0
      ? Array.from(
          new Set(
            input.customTraderIds.filter(
              (id): id is number => Number.isInteger(id) && id > 0,
            ),
          ),
        )
      : null

  return {
    targetVol,
    targetVolPct: Math.round(targetVol * 1000) / 10,
    maxAssetWeight,
    superteamSize,
    entryLagHours,
    slippageBps,
    fundingBpsPerDay,
    excludeRetrospective:
      input.excludeRetrospective ?? DEFAULT_METABOOK_CONFIG.excludeRetrospective,
    filterDomainTourists:
      input.filterDomainTourists ?? DEFAULT_METABOOK_CONFIG.filterDomainTourists,
    factorHedgeEnabled:
      input.factorHedgeEnabled ?? DEFAULT_METABOOK_CONFIG.factorHedgeEnabled,
    invertContrarians:
      input.invertContrarians ?? DEFAULT_METABOOK_CONFIG.invertContrarians,
    customTraderIds,
    grossExposureCap: Math.min(
      3.0,
      Math.max(0.5, input.grossExposureCap ?? DEFAULT_METABOOK_CONFIG.grossExposureCap),
    ),
    corrPenaltyLambda: Math.min(
      2.0,
      Math.max(0, input.corrPenaltyLambda ?? DEFAULT_METABOOK_CONFIG.corrPenaltyLambda),
    ),
    tau: Math.min(0.5, Math.max(0.005, input.tau ?? DEFAULT_METABOOK_CONFIG.tau)),
    riskAversion: Math.min(
      10,
      Math.max(0.5, input.riskAversion ?? DEFAULT_METABOOK_CONFIG.riskAversion),
    ),
  }
}

// ---------------------------------------------------------------------------
// 2. Market Regime Classification
// ---------------------------------------------------------------------------

export type MarketRegime =
  | 'trending_bull'
  | 'trending_bear'
  | 'high_vol_chop'
  | 'low_vol_range'

export interface RegimeTimelinePoint {
  date: string
  timestampMs: number
  btcClose: number
  realizedVol30dPct: number
  trend20dPct: number
  smaSpreadPct: number
  regime: MarketRegime
}

export interface MarketRegimeSnapshot {
  current: MarketRegime
  label: string
  realizedVol30dPct: number
  trend20dPct: number
  smaSpreadPct: number
  btcPrice: number | null
  ethPrice: number | null
  dataSource: 'hyperliquid_candles' | 'dataset_price_series' | 'fallback'
  asOfDate: string
  rationale: string
  timeline: RegimeTimelinePoint[]
}

// ---------------------------------------------------------------------------
// 3. Bayesian Skill, Forensic Integrity & Domain-Tourist Gate
// ---------------------------------------------------------------------------

export type DomainTag = 'in_domain' | 'domain_tourist'

export interface RegimeSkillStats {
  regime: MarketRegime
  sampleCount: number
  rawMeanReturnPct: number | null
  rawWinRatePct: number | null
  rawSharpe: number | null
  shrunkRegimeSharpe: number
  isFallbackToGlobal: boolean
}

export interface AssetClassCompetence {
  assetClass: ResolvedAssetClass
  focusShare: number
  positionsCount: number
  scoredCount: number
  meanReturn30dPct: number | null
  winRate30dPct: number | null
  competenceScore: number
  tag: DomainTag
}

export interface PositionDomainAudit {
  positionId: number
  traderId: number
  traderName: string
  assetId: number
  assetSymbol: string
  assetClass: ResolvedAssetClass
  direction: TraderDirection
  traderPrimaryClass: ResolvedAssetClass
  classFocusShare: number
  domainCompetence: number
  domainTag: DomainTag
  confidencePenaltyPct: number
  openReturnPct: number | null
}

export interface TraderBayesianProfile {
  traderId: number
  name: string
  slug: string | null
  handle: string | null
  platform: SourcePlatform | null
  audienceCount: number | null
  tags: TraderTag[]
  /** Sample & coverage transparency (Centaur SKILL.md compliance — never coerce null to 0). */
  sampled30d: number
  scored30d: number
  coverageRatio30d: number
  rawWinRatePct: number | null
  winRateAvailable: boolean
  /** Beta-Binomial shrunk win rate in [0, 1] (alpha0 = beta0 = 5). */
  shrunkWinRate: number
  shrunkWinRatePct: number
  rawAvgReturn30dPct: number | null
  rawMedianReturn30dPct: number | null
  rawSharpe30d: number | null
  sharpeAvailable: boolean
  /** Stein / Bayesian shrunk unannualized Sharpe (n0 = 8). */
  shrunkSharpe: number
  /** Forensic Integrity Multiplier I_i in [0, 1]. */
  integrityMultiplier: number
  retrospectiveEvents: number
  totalHumanEvents: number
  autoGeneratedEvents: number
  assumedEvents: number
  retrospectiveRatio: number
  positionsCount: number
  viewsCount: number
  unbackedViewsCount: number
  talkToActionRatio: number
  skinInTheGameRatio: number
  /** Domain competence gate D_{i,c} in [0.2, 1.0]. */
  primaryAssetClass: ResolvedAssetClass
  classCompetence: Record<ResolvedAssetClass, AssetClassCompetence>
  domainTouristOpenPositions: number
  inDomainOpenPositions: number
  /** Regime-conditioned hierarchical shrinkage skill. */
  regimeSkills: Record<MarketRegime, RegimeSkillStats>
  activeRegimeSharpe: number
  /** Composite calibrated skill score & rank delta vs raw leaderboard. */
  calibratedSkill: number
  rawLeaderboardScore: number | null
  rawRank: number
  calibratedRank: number
  /** Positive = rose in calibrated rank; negative = dropped spots after shrinkage/integrity. */
  rankDelta: number
}

export interface BayesianAnalysisResult {
  traders: TraderBayesianProfile[]
  byTraderId: Record<number, TraderBayesianProfile>
  openPositionAudits: PositionDomainAudit[]
  summary: {
    totalTraders: number
    qualifiedTraders: number
    flaggedRetrospectiveTraders: number
    flaggedTalkersCount: number
    totalOpenPositions: number
    domainTouristOpenPositions: number
    largestRankDrop: {
      traderId: number
      name: string
      rawRank: number
      calibratedRank: number
      rankDelta: number
    } | null
    largestRankRise: {
      traderId: number
      name: string
      rawRank: number
      calibratedRank: number
      rankDelta: number
    } | null
  }
}

// ---------------------------------------------------------------------------
// 4. Alpha-Decay Term Structure & First-Caller Originality
// ---------------------------------------------------------------------------

export type TraderArchetype =
  | 'fast_decay_momentum'
  | 'slow_drift_compounder'
  | 'consistent_alpha'
  | 'structural_contrarian'
  | 'insufficient_sample'

export type OriginalityQuartile =
  | 'Q1_original'
  | 'Q2_early'
  | 'Q3_consensus'
  | 'Q4_derivative'

export interface TraderAlphaDecayProfile {
  traderId: number
  name: string
  return1dPct: number | null
  return7dPct: number | null
  return30dPct: number | null
  winRate1dPct: number | null
  winRate7dPct: number | null
  winRate30dPct: number | null
  sharpe1d: number | null
  sharpe7d: number | null
  sharpe30d: number | null
  /** r30D - r1D (positive = slow-drift compounding; negative = alpha decays after 1D pop). */
  decaySlope: number | null
  /** Estimated signal edge half-life in hours (null when non-decaying/unestimable). */
  halfLifeHours: number | null
  peakHorizon: '1D' | '7D' | '30D' | null
  archetype: TraderArchetype
  eligibleForAutoInversion: boolean
  /** First-Caller Originality O_i in [0, 1] (Centaur +500 bps original-quartile edge). */
  originalityScore: number
  originalityQuartile: OriginalityQuartile
  /** Average lead time in hours vs peers opening same (assetId, direction) within ±24h. */
  avgLeadHours: number
  firstCallerRate: number
  followRate24h: number
  clusteredCallsCount: number
  soloCallsCount: number
  recommendedAction: string
}

export interface OpenPositionTimingSignal {
  positionId: number
  traderId: number
  traderName: string
  assetId: number
  assetSymbol: string
  direction: TraderDirection
  archetype: TraderArchetype
  openAt: string
  hoursSinceOpen: number
  openPrice: number | null
  currentPrice: number | null
  quoteSymbol: string | null
  currentReturnPct: number | null
  /** True for active open positions of slow_drift_compounder traders currently underwater (< 0%). */
  betterThanTraderEntry: boolean
  entryDiscountPct: number
  freshnessWeight: number
}

export interface AlphaDecayAnalysisResult {
  traders: TraderAlphaDecayProfile[]
  byTraderId: Record<number, TraderAlphaDecayProfile>
  openPositionTimings: OpenPositionTimingSignal[]
  betterThanEntryOpportunities: OpenPositionTimingSignal[]
  contrarianCandidates: TraderAlphaDecayProfile[]
  archetypeCounts: Record<TraderArchetype, number>
}

// ---------------------------------------------------------------------------
// 5. Tetlock Superteam Combinatorial Optimizer & Exact Jacobi N_eff
// ---------------------------------------------------------------------------

export interface PairwiseCorrelationMatrix {
  traderIds: number[]
  traderNames: string[]
  matrix: number[][]
}

export interface SuperteamMemberSummary {
  traderId: number
  name: string
  handle: string | null
  primaryAssetClass: ResolvedAssetClass
  calibratedSkill: number
  shrunkSharpe: number
  shrunkWinRatePct: number
  integrityMultiplier: number
  originalityScore: number
  archetype: TraderArchetype
  avgCorrelationToPod: number
  marginalNEffContribution: number
  rawRank: number
  calibratedRank: number
}

export interface TraderPodEvaluation {
  label: string
  slug: string
  traderIds: number[]
  members: SuperteamMemberSummary[]
  podSize: number
  objectiveScore: number
  /** Exact Jacobi eigenvalue participation ratio: (sum lambda_m)^2 / sum(lambda_m^2), guaranteed in [1, K]. */
  nEff: number
  independenceRatio: number
  eigenvalues: number[]
  submatrix: number[][]
  avgPairwiseCorrelation: number
  maxPairwiseCorrelation: number
  expectedPodSharpe: number
  distinctAssetClasses: ResolvedAssetClass[]
  avgIntegrity: number
  avgOriginality: number
  domainTouristExposurePct: number
}

export interface PodSwapRecommendation {
  removeTraderId: number
  removeTraderName: string
  addTraderId: number
  addTraderName: string
  deltaNEff: number
  deltaObjectiveScore: number
  deltaExpectedSharpe: number
  resultingNEff: number
  rationale: string
}

export interface SuperteamAnalysisResult {
  correlationMatrix: PairwiseCorrelationMatrix
  optimizedPod: TraderPodEvaluation
  naiveTopKPod: TraderPodEvaluation
  customPod: TraderPodEvaluation | null
  activePod: TraderPodEvaluation
  improvementVsNaive: {
    deltaNEff: number
    nEffMultiple: number
    deltaAvgCorrelation: number
    deltaExpectedSharpe: number
    estimatedDrawdownReductionPct: number
    deltaIntegrity: number
    deltaOriginality: number
  }
  swapRecommendations: PodSwapRecommendation[]
}

// ---------------------------------------------------------------------------
// 6. Cross-Venue Crowding Gate (Centaur Social × Hyperliquid Microstructure)
// ---------------------------------------------------------------------------

export type CrowdingQuadrant =
  | 'unpriced_smart_conviction'
  | 'crowded_liquidation_trap'
  | 'contrarian_inflection'
  | 'neutral_noise'

export interface AssetCrowdingProfile {
  assetId: number
  symbol: string
  name: string
  assetClass: ResolvedAssetClass
  hlCoin: string | null
  hasHyperliquidData: boolean
  /** X-axis in [-1, +1]: skill/Superteam-weighted directional conviction. */
  socialConviction: number
  /** Raw crowd open-position net skew in [-1, +1]. */
  crowdSkew: number
  /** Y-axis in [-1, +1]: live derivatives funding/OI/basis crowding (or social crowding proxy for TradFi). */
  derivativesCrowding: number
  quadrant: CrowdingQuadrant
  /** Multiplier gamma_k applied to Black-Litterman Q view. */
  gammaMultiplier: number
  annualizedFundingPct: number | null
  openInterestUsd: number | null
  dayNotionalVolumeUsd: number | null
  markPx: number | null
  oraclePx: number | null
  markOracleBasisBps: number | null
  spreadBps: number | null
  l2DepthUsd: number | null
  bookImbalance: number | null
  smartMoneyGap: number | null
  smartMoneyDirection: TraderDirection | null
  crowdFadeDirection: TraderDirection | null
  specialistCount: number
  leadersConfluenceDirection: TraderDirection | null
  contrarianFlipSuggested: boolean
  rationale: string
}

export interface CrowdingAnalysisResult {
  regime: MarketRegimeSnapshot
  assets: AssetCrowdingProfile[]
  byAssetId: Record<number, AssetCrowdingProfile>
  quadrantCounts: Record<CrowdingQuadrant, number>
}

// ---------------------------------------------------------------------------
// 7. Factor-Hedged Black-Litterman Meta-Portfolio ("Take → Pure Trade")
// ---------------------------------------------------------------------------

export interface PortfolioContributor {
  traderId: number
  traderName: string
  direction: TraderDirection
  inverted: boolean
  effectiveWeight: number
  domainTag: DomainTag
  archetype: TraderArchetype
  openReturnPct: number | null
  betterThanTraderEntry: boolean
}

export interface PortfolioLeg {
  assetId: number
  symbol: string
  name: string
  assetClass: ResolvedAssetClass
  quoteSymbol: string
  hlCoin: string | null
  direction: TraderDirection
  /** Final target portfolio weight (signed: positive = long, negative = short). */
  weight: number
  absWeight: number
  isFactorHedge: boolean
  /** View & Black-Litterman breakdown */
  equilibriumReturnPct: number
  viewReturnPct: number
  posteriorReturnPct: number
  viewUncertaintyPct: number
  effectiveIndependentVoters: number
  annualizedVolPct: number
  crowdingQuadrant: CrowdingQuadrant
  gammaMultiplier: number
  /** Factor exposures of this single asset */
  cryptoBeta: number
  equityBeta: number
  /** Nearest Centaur Thesis risk levels */
  currentPrice: number | null
  wrongIfLevel: number | null
  stopDistancePct: number | null
  targetLevel: number | null
  targetUpsidePct: number | null
  linkedThesisId: number | null
  linkedThesisTitle: string | null
  wrongIfSummary: string | null
  contributors: PortfolioContributor[]
}

export interface FactorHedgeLeg {
  assetId: number
  symbol: string
  name: string
  hlCoin: string | null
  factor: 'crypto_btc' | 'equities_index'
  direction: TraderDirection
  weight: number
  betaOffset: number
  rationale: string
}

export interface FactorDecomposition {
  factorHedgeEnabled: boolean
  cryptoBenchmarkSymbol: string | null
  equityBenchmarkSymbol: string | null
  rawCryptoBeta: number
  hedgedCryptoBeta: number
  rawEquityBeta: number
  hedgedEquityBeta: number
  rawTotalFactorBeta: number
  hedgedTotalFactorBeta: number
  rawFactorVarianceSharePct: number
  hedgedFactorVarianceSharePct: number
  idiosyncraticAlphaSharePct: number
  betaReductionPct: number
}

export interface BlackLittermanPortfolioResult {
  legs: PortfolioLeg[]
  alphaLegs: PortfolioLeg[]
  factorHedgeLegs: FactorHedgeLeg[]
  factorDecomposition: FactorDecomposition
  metrics: {
    targetVolPct: number
    realizedExpectedVolPct: number
    expectedAnnualReturnPct: number
    expectedSharpe: number
    grossExposure: number
    netExposure: number
    longExposure: number
    shortExposure: number
    activeAssetCount: number
    portfolioNEff: number
    avgStopDistancePct: number | null
    assetClassWeights: Record<ResolvedAssetClass, number>
  }
  diagnostics: {
    covarianceShrinkageDelta: number
    matrixConditionStable: boolean
    viewsCount: number
    excludedRetrospectivePositions: number
    penalizedTouristPositions: number
    invertedContrarianPositions: number
  }
}

// ---------------------------------------------------------------------------
// 8. Reach-vs-Skill Thesis & Debate Reality Check
// ---------------------------------------------------------------------------

export type FalsifiabilityGrade =
  | 'priced_kill'
  | 'time_bounded'
  | 'qualitative_only'

export interface ThesisBackerAudit {
  traderId: number
  traderName: string
  counts: boolean
  muted: boolean
  hasSkinInTheGame: boolean
  holdingDirection: TraderDirection | null
  reachWeight: number
  skillWeight: number
  shrunkSharpe: number
  rawSharpe: number | null
  shrunkWinRatePct: number
  integrityMultiplier: number
  rawRank: number | null
  calibratedRank: number | null
}

export interface ThesisRealityAudit {
  thesisId: number
  assetId: number
  assetSymbol: string
  assetName: string
  assetClass: ResolvedAssetClass
  side: ThesisSide
  title: string
  statement: string
  category: ThesisCategory
  horizon: ThesisHorizon | null
  status: ThesisStatus
  mustBeTrue: string | null
  wrongIf: string | null
  wrongIfLevel: number | null
  targetLevel: number | null
  expiresAt: string | null
  falsifiabilityGrade: FalsifiabilityGrade
  reachImportance: number
  skillImportance: number
  reachToSkillRatio: number
  backerCount: number
  skinInTheGameCount: number
  skinInTheGamePct: number
  avgBackerShrunkSharpe: number | null
  avgBackerIntegrity: number | null
  debateId: number | null
  debateCrux: string | null
  counterpartIds: number[]
  contextNoteText: string | null
  contextNoteCheckedAt: string | null
  citations: ThesisCitation[]
  backers: ThesisBackerAudit[]
}

export interface DebateRealityAudit {
  debateId: number
  assetId: number
  assetSymbol: string
  assetName: string
  assetClass: ResolvedAssetClass
  crux: string
  bullTheses: ThesisRealityAudit[]
  bearTheses: ThesisRealityAudit[]
  /** 0..100% share of native follower-reach importance on the bull side. */
  reachBullShare: number
  /** 0..100% share of Bayesian skill × integrity × skin-in-the-game on the bull side. */
  skillBullShare: number
  /** |skillBullShare - reachBullShare| in percentage points (0..100). */
  divergencePp: number
  reachWinner: 'bull' | 'bear' | 'tied'
  skillWinner: 'bull' | 'bear' | 'tied'
  verdictFlipped: boolean
  bullSkinInTheGamePct: number
  bearSkinInTheGamePct: number
  bullAvgShrunkSharpe: number | null
  bearAvgShrunkSharpe: number | null
  falsifiabilityGrade: FalsifiabilityGrade
  headlineInsight: string
}

export interface ThesisAuditResult {
  theses: ThesisRealityAudit[]
  debates: DebateRealityAudit[]
  summary: {
    totalTheses: number
    totalDebates: number
    flippedDebatesCount: number
    pricedKillCount: number
    timeBoundedCount: number
    qualitativeOnlyCount: number
    avgSkinInTheGamePct: number
    topDivergenceDebate: {
      debateId: number
      assetSymbol: string
      crux: string
      divergencePp: number
      verdictFlipped: boolean
    } | null
  }
}

// ---------------------------------------------------------------------------
// 9. Honest Walk-Forward Entry-Lag & Slippage Backtester
// ---------------------------------------------------------------------------

export type BacktestStrategyId =
  | 'metabook_superteam'
  | 'naive_top5_leaderboard'
  | 'reach_weighted_kols'
  | 'single_kol_copy'
  | 'btc_buy_hold'

export interface BacktestEquityPoint {
  date: string
  equity: number
  dailyReturnPct: number
  /** Non-positive drawdown from peak in percent (e.g. -8.4). */
  drawdownPct: number
}

export interface StrategyBacktestResult {
  id: BacktestStrategyId
  name: string
  description: string
  equityCurve: BacktestEquityPoint[]
  totalReturnPct: number
  annualizedReturnPct: number
  annualizedVolPct: number
  sharpeRatio: number
  sortinoRatio: number
  /** Positive magnitude of worst peak-to-trough drawdown in percent (e.g. 8.4 for -8.4%). */
  maxDrawdownPct: number
  calmarRatio: number
  winWeekPct: number
  avgDailyTurnoverPct: number
  tradesExecuted: number
}

export interface LagSensitivityPoint {
  lagHours: number
  metabookReturnPct: number
  metabookSharpe: number
  naiveReturnPct: number
  naiveSharpe: number
  reachReturnPct: number
  reachSharpe: number
}

export interface BacktestResult {
  startDate: string
  endDate: string
  tradingDays: number
  strategies: StrategyBacktestResult[]
  byId: Record<BacktestStrategyId, StrategyBacktestResult>
  lagSensitivityCurve: LagSensitivityPoint[]
  auditSummary: {
    autoGeneratedAlwaysExcluded: number
    retrospectiveExcluded: number
    domainTouristsFiltered: number
    contrariansInverted: number
    entryLagHours: number
    slippageBps: number
    fundingBpsPerDay: number
    factorHedgeEnabled: boolean
    targetVolPct: number
  }
}

// ---------------------------------------------------------------------------
// 10. Math & Methodology Drawer Audit Entries + Unified Analysis Output
// ---------------------------------------------------------------------------

export interface FormulaAuditEntry {
  id: string
  module:
    | 'bayesian'
    | 'alpha_decay'
    | 'superteam'
    | 'crowding'
    | 'black_litterman'
    | 'thesis_audit'
    | 'backtester'
  title: string
  formulaLatex: string
  plainEnglish: string
  parameters: Record<string, string | number | boolean>
  liveResultSummary: string
  centaurResearchRef: string
}

export interface MetabookAnalysis {
  computedAt: string
  provenance: DataProvenance
  config: ResolvedMetabookConfig
  regime: MarketRegimeSnapshot
  bayesian: BayesianAnalysisResult
  alphaDecay: AlphaDecayAnalysisResult
  superteam: SuperteamAnalysisResult
  crowding: CrowdingAnalysisResult
  portfolio: BlackLittermanPortfolioResult
  thesisAudit: ThesisAuditResult
  backtest: BacktestResult
  formulaAudits: FormulaAuditEntry[]
}
