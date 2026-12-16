// Canonical TypeScript types for Centaur REST API v2, Webhooks v2, x402,
// Hyperliquid /info microstructure, and the unified MetabookDataset container.

// ---------------------------------------------------------------------------
// 1. Centaur v2 Core Enums & Primitives
// ---------------------------------------------------------------------------

/** Valid values for the `assetClass` query filter on Centaur v2 endpoints. */
export type AssetClassFilter = 'crypto' | 'stocks' | 'indices' | 'commodities' | 'fx'

/** Alias for AssetClassFilter. */
export type AssetClass = AssetClassFilter

/** Raw stored asset class (not a query filter; `equities` spans stocks and indices). */
export type RawAssetClass = 'crypto' | 'equities' | 'commodities' | 'fx' | 'other'

/** UI-facing resolved asset class returned by `/v2/assets`. */
export type ResolvedAssetClass = AssetClassFilter | 'other'

export type TraderDirection = 'long' | 'short'
export type EventType = 'open' | 'close' | 'increase' | 'decrease'
export type SourcePlatform = 'TELEGRAM' | 'X'
export type FeedKind = 'trade' | 'view'
export type PriceStatus = 'final' | 'provisional'
export type TimeBasedPerformanceWindow = '1D' | '7D' | '30D'

export type TimeBasedPerformanceStatus =
  | 'ready'
  | 'too_young'
  | 'missing_forward_price'
  | 'missing_entry_price'
  | 'zero_entry_price'
  | 'calculation_error'

export type PositionQueryReturnStatus =
  | 'not_requested'
  | 'unknown'
  | 'missing_current_price'
  | TimeBasedPerformanceStatus

export type SignalPriceStatus = 'available' | 'missing' | 'failed'

export type ThesisKind = 'standard' | 'technical'
export type ThesisSide = 'long' | 'short' | 'both'
export type ThesisCategory =
  | 'Fundamental'
  | 'Sector/Theme'
  | 'Macro'
  | 'Valuation'
  | 'Technical'
  | 'Flow/Positioning'
  | 'Sentiment'
export type ThesisHorizon = 'tactical' | 'swing' | 'structural'
export type ThesisStatus =
  | 'active'
  | 'emerging'
  | 'stale'
  | 'invalidated'
  | 'target_hit'
  | 'expired'
  | 'played_out'
export type ThesisEndReason = 'invalidated' | 'target_hit' | 'expired' | 'played_out'
export type ThesisFeedbackRating = 'up' | 'down'
export type ThesisFeedbackCategory =
  | 'wrong_side'
  | 'wrong_merge'
  | 'off_topic'
  | 'stale'
  | 'missing_thesis'
  | 'other'

export type TraderRankingMetric =
  | 'event_count'
  | 'position_count'
  | 'win_rate'
  | 'avg_return'
  | 'median_return'
  | 'sharpe_ratio'

export type PerformanceQueryMetric =
  | 'mean_return_pct'
  | 'median_return_pct'
  | 'win_rate_pct'
  | 'return_mean_over_sample_sd'

export type RankingQueryMetricId = 'position_count' | PerformanceQueryMetric

export type WebhookV2EventType =
  | 'trade_event.created'
  | 'trade_event.deleted'
  | 'trade_event.price_finalized'
  | 'trade_view.created'
  | 'feed_item.created'
  | 'feed_item.updated'
  | 'feed_item.deleted'
  | 'positioning.trending.updated'
  | 'positioning.specialist_ideas.updated'
  | 'positioning.early_opportunities.updated'
  | 'positioning.crowd_fade.updated'
  | 'positioning.smart_money.updated'
  | 'positioning.leaders_book.updated'
  | 'thesis.created'
  | 'thesis.ended'

export type WebhookEndpointStatus = 'ACTIVE' | 'PAUSED' | 'DISABLED'
export type WebhookDeliveryStatus = 'PENDING' | 'HELD' | 'IN_FLIGHT' | 'SUCCEEDED' | 'DEAD'

// ---------------------------------------------------------------------------
// 2. Standard Response Envelopes & Errors
// ---------------------------------------------------------------------------

export interface AppliedTimeRange {
  startTime: string | null
  endTime: string | null
}

export interface UtcHalfOpenWindow {
  gte: string
  lt: string
}

export interface PageMeta {
  hasMore: boolean
  nextCursor: string | null
  serverTime: string
  appliedTimeRange?: AppliedTimeRange
  dataComputedAt?: string
  timeSemantics?: 'half_open'
}

export interface PageResponse<T> {
  results: T[]
  meta: PageMeta
}

export interface CentaurSuccessEnvelope<T> {
  success: true
  data: T
  requestId: string
}

export interface CentaurErrorPayload {
  code: string
  message: string
  details?: unknown
}

export interface CentaurErrorEnvelope {
  success: false
  error: CentaurErrorPayload
  requestId: string
}

export interface AmbiguousCandidate {
  id: number
  name: string
  slug?: string | null
  assetClass?: string | null
}

export interface AmbiguousIdentifierDetails {
  entity: string
  ref: string
  candidates: AmbiguousCandidate[]
}

export interface HealthResponseData {
  status: 'ok'
}

// ---------------------------------------------------------------------------
// 3. Discovery: Traders, Assets, Instruments
// ---------------------------------------------------------------------------

export interface Attachment {
  type: string
  url: string
}

export interface SourceIdentity {
  platform: SourcePlatform
  sourceIdentityId: string
  displayName: string | null
  handle: string | null
  avatarUrl: string | null
  profileUrl: string | null
  audienceCount: number | null
}

export interface TraderDirectoryEntry {
  id: number
  name: string
  slug: string | null
  avatarUrl: string | null
  source: SourceIdentity | null
}

export type Trader = TraderDirectoryEntry

export interface AssetSummary {
  id: number
  name: string
  symbol: string
  slug: string | null
  logoUrl: string | null
}

export interface Instrument {
  id: number
  assetId: number
  ticker: string
  name: string
  assetClass: RawAssetClass
  isMain: boolean
  compositeFigi: string | null
  shareClassFigi: string | null
}

export interface AssetDiscovery extends AssetSummary {
  assetClass: RawAssetClass
  resolvedAssetClass: ResolvedAssetClass
  instruments: Instrument[]
  matchedInstrumentId: number | null
}

export type Asset = AssetDiscovery

// ---------------------------------------------------------------------------
// 4. Feed, Events, Trade Views & Source Messages
// ---------------------------------------------------------------------------

export interface XUrl {
  url: string
  displayUrl: string
  attachmentUrls: string[]
}

export interface XReply {
  tweetId: string | null
  userId: string | null
  handle: string | null
}

export type XQuote =
  | {
      status: 'unavailable'
      tweetId: string | null
      url: string | null
    }
  | {
      status: 'available'
      post: {
        tweetId: string
        url: string | null
        writtenAt: string
        text: string | null
        identity: SourceIdentity | null
        attachments: Attachment[]
        urls: XUrl[]
      }
    }
  | null

export interface FeedSource {
  platform: SourcePlatform
  url: string | null
  text: string | null
  attachments: Attachment[]
  identity: SourceIdentity
  x?: {
    urls: XUrl[]
    replyTo: XReply | null
    quote: XQuote
  } | null
}

export interface FeedTrader {
  id: number
  name: string
  slug: string | null
  avatarUrl: string | null
}

export interface FeedEvent {
  id: number
  type: EventType
  direction: TraderDirection
  price: number | null
  priceStatus: PriceStatus | null
  priceQuotedAt: string | null
  priceInstrumentId: number | null
  quoteSymbol: string | null
  timeOfEvent: string
  assumed: boolean
  retrospective: boolean
  positionId: number
  traderId: number
  assetId: number
  asset: AssetSummary
}

export interface FeedTradeView {
  id: number
  direction: TraderDirection
  traderId: number
  assetId: number
  asset: AssetSummary
}

export interface FeedItemV2 {
  id: string
  writtenAt: string
  source: FeedSource
  trader: FeedTrader
  events: FeedEvent[]
  views: FeedTradeView[]
}

export interface Event {
  id: number
  type: EventType
  direction: TraderDirection
  price: number | null
  quoteSymbol: string | null
  timeOfEvent: string
  assumed: boolean
  retrospective: boolean
  autoGenerated: boolean
  positionId: number
  traderId: number
  assetId: number
  messageId: string | null
  priceStatus: PriceStatus | null
  priceQuotedAt: string | null
  priceInstrumentId: number | null
}

/** Beta trade view: trader opinion with no price, position, or PnL. */
export interface TradeView {
  id: number
  direction: TraderDirection
  traderId: number
  assetId: number
  messageId: string
  writtenAt: string
}

export interface SourcePreview {
  platform: SourcePlatform
  writtenAt: string
  url: string | null
  text: string | null
  attachments: Attachment[]
  isEdited: boolean | null
  isReply: boolean | null
  isQuote: boolean | null
  isRepost: boolean | null
}

export interface SourceMessage {
  platform: SourcePlatform
  identity: SourceIdentity
  preview: SourcePreview
}

export interface Message {
  id: string
  traderId: number
  source: SourceMessage
}

// ---------------------------------------------------------------------------
// 5. Positions & Full-Population Position Query
// ---------------------------------------------------------------------------

export interface PositionTimeBasedPerformance {
  window: TimeBasedPerformanceWindow
  status: TimeBasedPerformanceStatus
  /** Null means unknown/not yet evaluable — NEVER coerce to 0. */
  returnPercentage: number | null
}

export interface PositionTimeBasedPerformances {
  '1D': PositionTimeBasedPerformance | null
  '7D': PositionTimeBasedPerformance | null
  '30D': PositionTimeBasedPerformance | null
}

export interface Position {
  id: number
  direction: TraderDirection
  openAt: string
  openPrice: number | null
  openPriceStatus: PriceStatus | null
  openPriceQuotedAt: string | null
  openPriceInstrumentId: number | null
  quoteSymbol: string | null
  timeBasedPerformances: PositionTimeBasedPerformances
  traderId: number
  assetId: number
}

export interface OpenPosition {
  id: number
  direction: TraderDirection
  openAt: string
  openPrice: number | null
  openPriceStatus: PriceStatus | null
  openPriceQuotedAt: string | null
  openPriceInstrumentId: number | null
  quoteSymbol: string | null
  currentPrice: number | null
  /** Live mark-to-market return. Null means unknown — NEVER 0. */
  currentReturnPercentage: number | null
  traderId: number
  assetId: number
}

export type PositionQueryMeasure =
  | { id: 'current_return_pct' }
  | { id: 'fixed_window_return_pct'; horizon: TimeBasedPerformanceWindow }

export type PositionQueryResultSpec =
  | { kind: 'count' }
  | { kind: 'page'; limit?: number; cursor?: string }
  | { kind: 'top'; limit?: number }

export interface PositionQueryRequest {
  cohort?: {
    traderIds?: number[]
    signalVisibility?: 'accessible'
  }
  positions: {
    positionIds?: number[]
    assetIds?: number[]
    direction?: TraderDirection
    state: 'open' | 'closed' | 'any'
    openedAt?: UtcHalfOpenWindow
  }
  measure?: PositionQueryMeasure
  value?: { gte?: number; lt?: number }
  order?: 'opened_desc' | 'opened_asc' | 'value_desc' | 'value_asc'
  result: PositionQueryResultSpec
  priceCoverage?: 'require_complete' | 'allow_partial'
  fixedWindows?: TimeBasedPerformanceWindow[]
  include?: Array<'opening_sources'>
}

export type PositionOpeningEvidence =
  | { availability: 'not_requested' }
  | { availability: 'unavailable' }
  | {
      availability: 'available'
      eventId: number
      messageId: string | null
      eventAt: string
      assumed: boolean
      retrospective: boolean
      autoGenerated: boolean
      sourceUrl: string | null
    }

export interface PositionQueryRow {
  positionId: number
  traderId: number
  assetId: number
  direction: TraderDirection
  state: 'open' | 'closed'
  openedAt: string
  closedAt: string | null
  openPrice: number | null
  quoteSymbol: string | null
  value: number | null
  returnStatus: PositionQueryReturnStatus
  fixedReturns?: Array<{
    window: TimeBasedPerformanceWindow
    status: TimeBasedPerformanceStatus | 'unknown'
    returnPercentage: number | null
  }>
  openingEvidence: PositionOpeningEvidence
}

export interface PositionQueryResponseData {
  context: {
    method: { id: string; revision: number; profile: string }
    selection: Record<string, unknown>
    time: {
      field: 'position.openedAt'
      requested: UtcHalfOpenWindow
      applied: UtcHalfOpenWindow
      coverageComplete: boolean
    }
    measures: Array<{
      id: 'position_count' | 'current_return_pct' | 'fixed_window_return_pct'
      unit: 'count' | 'percent'
      grain: 'position' | 'position_per_horizon'
      aggregation: 'none' | 'count'
      horizon?: TimeBasedPerformanceWindow
    }>
    completeness: {
      kind: 'count' | 'page' | 'top_k'
      complete: boolean
      candidatePositions: number
      scoredPositions: number | null
      matchingPositions: number
      unknownMatchPositions: number
      returned: number
      hasMore: boolean
      nextCursor: string | null
    }
    freshness: {
      positionReadAt: string
      calculatedAt: string
      consistency: 'single_read' | 'live_pages' | 'captured_price_set'
      replayableAsOf: false
      prices?: {
        source: 'core_current'
        requestedMinute: string
        actualQuoteTimeKnown: false
        requestedAssets: number
        availableAssets: number
      }
    }
  }
  rows: PositionQueryRow[]
}

// ---------------------------------------------------------------------------
// 6. Stats, Positioning, Rankings, Cohort Comparison & Definitions
// ---------------------------------------------------------------------------

export interface DirectionBias {
  label: 'long' | 'short' | 'neutral'
  longCount: number
  shortCount: number
  longPercentage: number | null
  shortPercentage: number | null
}

export interface TraderTag {
  category: string
  name: string
}

export interface TraderPerformanceCoverage {
  sampledPositionsCount: number
  scoredPositionsCount: number
  ratio: number
}

export interface TraderPerformanceWindowSummary {
  window: TimeBasedPerformanceWindow
  averageReturnPercentage: number | null
  medianReturnPercentage: number | null
  winRatePercentage: number | null
  /** Unannualized mean / sample_sd, zero risk-free rate, null when <2 scored or zero variance. */
  sharpeRatio: number | null
  positionsCount: number
  coverage: TraderPerformanceCoverage
}

export interface AssetFocusEntry {
  assetId: number
  positionsCount: number
  sharePercentage: number
}

export interface TraderStats {
  traderId: number
  source: SourceIdentity | null
  tags: TraderTag[]
  summary: {
    timeBasedPerformances: {
      '1D': TraderPerformanceWindowSummary
      '7D': TraderPerformanceWindowSummary
      '30D': TraderPerformanceWindowSummary
    }
    assetFocus: AssetFocusEntry[]
    directionBias: DirectionBias
  }
}

export interface TraderStatsResponseData {
  filtersApplied: {
    assetIds: number[]
    sourcePlatforms: SourcePlatform[]
    direction: TraderDirection | null
    appliedTimeRange: AppliedTimeRange
  }
  results: TraderStats[]
  meta: {
    requestedTraderIds: number[]
    missingTraderIds: number[]
    requestedTraderRefs?: string[]
    missingTraderRefs?: string[]
    serverTime: string
  }
}

export interface AssetStats {
  assetId: number
  summary: {
    marketPositioning: DirectionBias
    topTraderIds: {
      long: number[]
      short: number[]
    }
  }
}

export interface AssetStatsResponseData {
  filtersApplied: {
    traderIds: number[]
    direction: TraderDirection | null
    appliedTimeRange: AppliedTimeRange
  }
  results: AssetStats[]
  meta: {
    requestedAssetIds: number[]
    missingAssetIds: number[]
    requestedAssetRefs?: string[]
    missingAssetRefs?: string[]
    serverTime: string
  }
}

export interface AssetPositioningSnapshot {
  assetId: number
  openLongPositionsCount: number
  openShortPositionsCount: number
  totalOpenPositionsCount: number
  distinctHoldersCount: number
  longPercentage: number | null
  shortPercentage: number | null
  dataComputedAt: string
}

export interface AssetPositioningResponseData {
  results: AssetPositioningSnapshot[]
  meta: {
    requestedAssetIds: number[]
    missingAssetIds: number[]
    requestedAssetRefs?: string[]
    missingAssetRefs?: string[]
    serverTime: string
  }
}

export interface TraderRanking {
  traderId: number
  rank: number
  metricValue: number | null
  eventCount: number
  positionCount: number
  directionBias: DirectionBias
  timeBasedPerformance: TraderPerformanceWindowSummary
}

export interface TraderRankingsResponseData {
  filtersApplied: {
    metric: TraderRankingMetric
    assetIds: number[]
    direction: TraderDirection | null
    timeBasedPerformanceWindow: TimeBasedPerformanceWindow | null
    minPositions: number | null
    windowEvaluability: 'partial' | 'full' | null
    appliedTimeRange: AppliedTimeRange
  }
  results: TraderRanking[]
  meta: {
    totalCandidates: number
    serverTime: string
  }
}

export interface RankTraderCohortRequest {
  cohort?: {
    traderIds?: number[]
    sourcePlatforms?: SourcePlatform[]
    signalVisibility?: 'public' | 'accessible'
  }
  positions?: {
    assetIds?: number[]
    direction?: TraderDirection
    openedAt?: UtcHalfOpenWindow
  }
  metric:
    | { id: 'position_count' }
    | { id: PerformanceQueryMetric; horizon: TimeBasedPerformanceWindow }
  minScoredPositions?: number
  order?: 'asc' | 'desc'
  limit?: number
  include?: Array<'traders'>
}

export interface RankTraderCohortRow {
  rank: number
  traderId: number
  value: number
  sampled: number
  scored: number | null
  coverage: number | null
}

export interface RankTraderCohortResponseData {
  context: {
    method: { id: string; revision: number; profile: string }
    selection: Record<string, unknown>
    time: {
      field: 'position.openedAt'
      requested: UtcHalfOpenWindow
      applied: UtcHalfOpenWindow
      horizon?: TimeBasedPerformanceWindow
    }
    measures: Array<{
      id: RankingQueryMetricId
      unit: 'count' | 'percent' | 'ratio'
      grain: 'position' | 'position_per_horizon'
      aggregation: 'per_trader'
      denominator: 'sampled_positions' | 'scored_positions'
    }>
    completeness: {
      kind: 'top_k'
      complete: true
      matchedTraders: number
      sampledTraders: number
      qualifiedTraders: number
      returned: number
    }
    freshness: {
      calculatedAt: string
      consistency: 'single_read'
      replayableAsOf: false
    }
  }
  rows: RankTraderCohortRow[]
  included?: {
    traders: TraderDirectoryEntry[]
    unavailableTraderIds: number[]
  }
}

export interface CompareTraderPerformanceRequest {
  traderIds: number[]
  sample?: {
    openedAt?: UtcHalfOpenWindow
    assetIds?: number[]
    direction?: TraderDirection
  }
  horizons: TimeBasedPerformanceWindow[]
  metrics: PerformanceQueryMetric[]
  minimumScoredPositions?: number
  include?: Array<'definitions' | 'contributions'>
  contributions?: {
    limit?: number
    cursor?: string
  }
}

export type UnavailableMetricReason =
  | 'no_scored_positions'
  | 'insufficient_scored_positions'
  | 'zero_variance'

export interface TraderPerformanceRow {
  traderId: number
  horizon: TimeBasedPerformanceWindow
  sampled: number
  scored: number
  coverage: number
  qualified: boolean | null
  values: Partial<Record<PerformanceQueryMetric, number | null>>
  unavailableMetrics: Partial<Record<PerformanceQueryMetric, UnavailableMetricReason>>
}

export interface TraderPerformanceContribution {
  positionId: number
  traderId: number
  assetId: number
  direction: TraderDirection
  state: 'open' | 'closed'
  openedAt: string
  horizon: TimeBasedPerformanceWindow
  status: TimeBasedPerformanceStatus | 'unavailable'
  included: boolean
  returnPercent: number | null
  unavailableReason: TimeBasedPerformanceStatus | 'unavailable' | null
}

export interface CompareTraderPerformanceResponseData {
  context: {
    method: { id: string; revision: number; profile: string }
    selection: {
      traderIds: number[]
      assetIds?: number[]
      direction?: TraderDirection
      state: 'any'
    }
    time: {
      field: 'position.openedAt'
      requested: UtcHalfOpenWindow
      applied: UtcHalfOpenWindow
      horizons: TimeBasedPerformanceWindow[]
    }
    measures: Array<{
      id: PerformanceQueryMetric
      unit: 'percent' | 'ratio'
      grain: 'position_per_horizon'
      aggregation: 'per_trader'
      denominator: 'scored_positions'
    }>
    minimumScoredPositions: number | null
    completeness: {
      kind: 'requested_cohort'
      complete: true
      requestedTraders: number
      availableTraders: number
      unavailableTraderIds: number[]
    }
    freshness: {
      calculatedAt: string
      consistency: 'single_read'
      revision: string
      replayableAsOf: false
      ingestionCoverage: 'not_assessed'
    }
  }
  rows: TraderPerformanceRow[]
  definitions?: WorkflowDefinition[]
  contributions?: {
    rows: TraderPerformanceContribution[]
    hasMore: boolean
    eligibleContributions: number
    sampledContributions: number
    historyRestricted: boolean
    nextCursor: string | null
  }
}

export interface WorkflowDefinition {
  method: { id: string; revision: number; profile: string }
  selection: string
  time: string
  metrics: Array<{
    id: string
    unit: string
    grain: string
    aggregation: string
    meaning: string
  }>
  limits: Record<string, number | undefined>
  nonGuarantees: string[]
  [key: string]: unknown
}

export interface WorkflowDefinitionsResponseData {
  definitions: WorkflowDefinition[]
}

// ---------------------------------------------------------------------------
// 7. Position Intelligence — All 6 Signals
// ---------------------------------------------------------------------------

export interface SignalPriceCoverage {
  requestedAssets: number
  availableAssets: number
  insufficientHistoryAssets: number
  missingAssets: number
  failedAssets: number
}

export interface SignalBaseGroupRow {
  assetId: number
  direction: TraderDirection
  traderCount: number
  positionCount: number
  pricedEntries: number
  averageEntry: number | null
  currentPrice: number | null
  currentQuoteAt: string | null
  priceStatus: SignalPriceStatus
  openReturnPercent: number | null
}

export interface SignalTrendingRow extends SignalBaseGroupRow {
  countBefore: number
  netNow: number
  netBefore: number
  delta: number
}

export interface SignalTrending {
  calculationAt: string
  coverage: SignalPriceCoverage
  parameters: {
    windowDays: 1 | 7 | 30
    limit: number
  }
  results: SignalTrendingRow[]
}

export interface SignalSpecialistEntry {
  traderId: number
  evaluatedCount: number
  winRatePercent: number | null
}

export interface SignalSpecialistIdeasRow extends SignalBaseGroupRow {
  specialists: SignalSpecialistEntry[]
}

export interface SignalSpecialistIdeas {
  calculationAt: string
  coverage: SignalPriceCoverage
  parameters: {
    limit: number
    minEvaluations: number
    minWinRatePercent: number
    minSpecialists: number
    sampleWindow: '12M' | 'YTD'
    evaluationWindow: '30D'
  }
  results: SignalSpecialistIdeasRow[]
}

export interface SignalEarlyOpportunitiesRow extends SignalBaseGroupRow {
  historicalPrice: number | null
  historicalQuoteAt: string | null
  movementPercent: number | null
}

export interface SignalEarlyOpportunities {
  calculationAt: string
  parameters: {
    windowDays: 1 | 7 | 30
    minTraders: number
    maxTraders: number
    movementThresholdPercent: number
    limit: number
  }
  historicalRequestedAt: string
  coverage: {
    latest: SignalPriceCoverage
    historical: SignalPriceCoverage
  }
  candidateGroups: number
  missingPriceGroups: number
  results: SignalEarlyOpportunitiesRow[]
}

export interface SignalCrowdFadeRow extends SignalBaseGroupRow {
  net: number
  fadeDirection: TraderDirection
}

export interface SignalCrowdFade {
  calculationAt: string
  coverage: SignalPriceCoverage
  parameters: {
    minAbsNet: number
    limit: number
  }
  candidateGroups: number
  results: SignalCrowdFadeRow[]
}

export interface SignalSmartMoneySide {
  direction: TraderDirection
  longs: number
  shorts: number
  net: number
  eligibleCount: number
  netPercent: number | null
  averageEntry: number | null
  currentPrice: number | null
  currentQuoteAt: string | null
  priceStatus: SignalPriceStatus
  openReturnPercent: number | null
}

export interface SignalSmartMoneyRow {
  assetId: number
  gap: number | null
  smart: SignalSmartMoneySide
  crowd: SignalSmartMoneySide
}

export interface SignalSmartMoney {
  calculationAt: string
  coverage: SignalPriceCoverage
  parameters: {
    limit: number
    minEvaluations: number
    minWinRatePercent: number
    sampleWindow: '12M' | 'YTD'
    evaluationWindow: '30D'
    minLeaderEvaluations: number
    leaderPercent: number
  }
  results: SignalSmartMoneyRow[]
}

export interface SignalLeadersBookPosition {
  positionId: number
  assetId: number
  direction: TraderDirection
  openPrice: number | null
  openedAt: string
  currentPrice: number | null
  currentQuoteAt: string | null
  priceStatus: SignalPriceStatus
  openReturnPercent: number | null
}

export interface SignalLeadersBookPortfolio {
  traderId: number
  rank: number
  medianReturnPercent: number | null
  evaluatedCount: number
  positions: SignalLeadersBookPosition[]
}

export interface SignalLeadersBookConfluence extends SignalBaseGroupRow {
  netCount: number
}

export interface SignalLeadersBook {
  calculationAt: string
  coverage: SignalPriceCoverage
  parameters: {
    sampleWindow: '12M' | 'YTD'
    evaluationWindow: '30D'
    minLeaderEvaluations: 0
    leaderCount: number
    confluenceLimit: number
    minConfluenceTraders: number
  }
  portfolios: SignalLeadersBookPortfolio[]
  confluence: SignalLeadersBookConfluence[]
}

export interface PositionIntelligenceBundle {
  trending: SignalTrending
  specialistIdeas: SignalSpecialistIdeas
  earlyOpportunities: SignalEarlyOpportunities
  crowdFade: SignalCrowdFade
  smartMoney: SignalSmartMoney
  leadersBook: SignalLeadersBook
}

// ---------------------------------------------------------------------------
// 8. Theses, Debates, Thesis Detail & Feedback
// ---------------------------------------------------------------------------

export interface ThesisCitation {
  title: string
  url: string
  publishedOn: string | null
}

export interface ThesisEnd {
  at: string
  reason: ThesisEndReason
  reasonId: number | null
  silenceDays: number | null
  check?: {
    citations: ThesisCitation[]
  }
}

export interface ThesisDebate {
  id: number
  crux: string
  counterpartIds: number[]
}

export interface ThesisSupportCounts {
  voices: number
  tradeEvents: number
  tradeViews: number
}

export interface ThesisLatestSupport {
  kind: 'voice' | 'trade_event' | 'trade_view'
  id: number
  traderId: number
  at: string
}

export interface Thesis {
  id: number
  assetId: number
  kind: ThesisKind
  side: ThesisSide
  title: string
  statement: string
  category: ThesisCategory
  horizon: ThesisHorizon | null
  mustBeTrue: string | null
  wrongIf: string | null
  status: ThesisStatus
  importance: number
  backerCount: number
  firstVoicedAt: string | null
  lastSupportAt: string | null
  end: ThesisEnd | null
  debate: ThesisDebate | null
  supportCounts: ThesisSupportCounts
  latestSupport: ThesisLatestSupport[]
}

export interface ThesisListResponseData {
  theses: Thesis[]
}

export interface AssetThesesGeneration {
  id: number
  activatedAt: string | null
  finalizedAt: string | null
  asOfDay: string | null
  dirty: boolean
}

export interface AssetThesesResponseData {
  assetId: number
  generation: AssetThesesGeneration | null
  theses: Array<Omit<Thesis, 'assetId'>>
}

export interface ThesisBackerHolding {
  positionId: number
  direction: TraderDirection
  openedAt: string
}

export interface ThesisBackerReasonEnd {
  at: string
  reason: 'invalidated' | 'target_hit' | 'expired'
  price: number | null
}

export interface ThesisBackerReasonSource {
  messageId: string
  title: string
  statement: string
  mustBeTrue: string
  wrongIf: string
  target: string | null
  truncated: boolean
}

export interface ThesisBackerReason {
  id: number
  side: TraderDirection
  category: ThesisCategory
  horizon: ThesisHorizon
  wrongIfLevel: number | null
  wrongIfClose: 'daily' | 'weekly' | null
  targetLevel: number | null
  expiresAt: string | null
  messageWrittenAt: string
  hasQualifyingRow: boolean
  attachedThesisId: number
  end: ThesisBackerReasonEnd | null
  source: ThesisBackerReasonSource | null
}

export interface ThesisBacker {
  traderId: number
  traderName: string
  muted: boolean
  counts: boolean
  reachWeight: number
  boost: number
  decay: number
  weight: number
  firstVoicedAt: string
  lastVoicedAt: string
  lastSupportAt: string
  holding: ThesisBackerHolding | null
  reasons: ThesisBackerReason[]
  reasonsTotal: number
}

export interface ThesisLink {
  kind: 'trade_event' | 'trade_view'
  id: number
  traderId: number
  supportAt: string
  direction: TraderDirection
  eventType: EventType | null
  messageId: string | null
}

export interface ThesisContextNote {
  text: string
  checkedAt: string
  citations: ThesisCitation[]
}

export interface ThesisDetail {
  requestedId: number
  thesisId: number
  mergedFromId: number | null
  generation: {
    id: number
    state: 'building' | 'active' | 'retired'
    dirty: boolean
  }
  thesis: Thesis | null
  backers: {
    items: ThesisBacker[]
    total: number
    returned: number
  } | null
  links: {
    items: ThesisLink[]
    total: number
    nextCursor: string | null
  }
  contextNote?: ThesisContextNote
}

export type ThesisResponseData = ThesisDetail

export interface ThesisFeedbackRequest {
  thesisId?: number
  assetId?: number
  rating: ThesisFeedbackRating
  category?: ThesisFeedbackCategory
  comment?: string
}

export interface ThesisFeedbackResponseData {
  recorded: true
  thesisId: number | null
  assetId: number
}

// ---------------------------------------------------------------------------
// 9. Webhooks v2 Management & Delivery
// ---------------------------------------------------------------------------

export interface WebhookEndpointV2Filters {
  traderIds?: number[]
  sourceIdentityIds?: string[]
  assetIds?: number[]
  assetClasses?: AssetClassFilter[]
  kinds?: FeedKind[]
}

export interface WebhookEndpointV2 {
  id: string
  url: string
  description: string | null
  eventTypes: WebhookV2EventType[]
  filters: WebhookEndpointV2Filters
  status: WebhookEndpointStatus
  statusChangedAt: string
  disabledReason: string | null
  maxInFlight: number
  consecutiveFailures: number
  lastSuccessAt: string | null
  lastFailureAt: string | null
  lastSequence: number
  secretRotatedAt: string | null
  previousSecretExpiresAt: string | null
  createdAt: string
  updatedAt: string
  payloadSchemaVersion: 1 | 2
}

export interface WebhookEndpointV2WithSecret extends WebhookEndpointV2 {
  secret: string
}

export interface WebhookEndpointV2Create {
  url: string
  description?: string
  eventTypes: WebhookV2EventType[]
  filters?: WebhookEndpointV2Filters
  maxInFlight?: number
}

export interface WebhookTestDelivery {
  eventId: string
  deliveryId: number
  status: 'PENDING' | 'HELD'
}

export interface WebhookDeliveryV2 {
  id: number
  eventId: string
  eventType: WebhookV2EventType
  sequence: number | null
  status: WebhookDeliveryStatus
  attemptCount: number
  lastAttemptAt: string | null
  lastResponseStatus: number | null
  lastError: string | null
  deliveredAt: string | null
  replayOfDeliveryId: number | null
  createdAt: string
}

export interface WebhookEndpointsV2ResponseData {
  results: WebhookEndpointV2[]
  meta: { hasMore: boolean; nextCursor: string | null; serverTime: string }
}

export interface WebhookDeliveriesV2ResponseData {
  results: WebhookDeliveryV2[]
  meta: { hasMore: boolean; nextCursor: string | null; serverTime: string }
}

export interface WebhookEnvelope<T = Record<string, unknown>> {
  id: string
  type: WebhookV2EventType
  occurredAt: string
  sequence: number
  schemaVersion: 1 | 2
  test?: boolean
  data: T
}

export interface WebhookHeaders {
  'centaur-signature'?: string | null
  'centaur-event-id'?: string | null
  'centaur-event-type'?: string | null
  'centaur-sequence'?: string | null
}

export interface WebhookVerificationResult {
  valid: boolean
  reason?:
    | 'missing_signature_header'
    | 'malformed_signature_header'
    | 'missing_secrets'
    | 'timestamp_out_of_range'
    | 'signature_mismatch'
  timestamp?: number
  matchedSecret?: 'current' | 'previous'
}

// ---------------------------------------------------------------------------
// 10. x402 Pay-Per-Request Discovery & Bazaar Metadata
// ---------------------------------------------------------------------------

export interface X402EndpointSpec {
  id: string
  path: string
  method: 'GET'
  title: string
  priceUsdc: number
  pricingUnit: string
  description: string
  requiredParams: string[]
  optionalParams: string[]
  notes: string
}

export interface X402PaymentAccept {
  scheme: string
  network: string
  asset: string
  payTo: string
  amount?: string
  maxAmountRequired?: string
  maxTimeoutSeconds?: number
  extra?: Record<string, unknown>
}

export interface X402ProbeResult {
  path: string
  url: string
  httpStatus: number
  probedAt: string
  x402Version?: number
  accepts: X402PaymentAccept[]
  network?: string
  assetContract?: string
  payTo?: string
  amountAtomic?: string
  priceUsdc?: number
  bazaarOutputSchema?: unknown
  bazaarSampleOutput?: unknown
  rawDecodedHeader?: unknown
  error?: string
}

// ---------------------------------------------------------------------------
// 11. Hyperliquid /info Market & Microstructure Types
// ---------------------------------------------------------------------------

export interface HyperliquidUniverseAsset {
  name: string
  szDecimals: number
  maxLeverage: number
  onlyIsolated?: boolean
  isDelisted?: boolean
}

export interface HyperliquidRawAssetCtx {
  funding: string
  openInterest: string
  prevDayPx: string
  dayNtlVlm: string
  premium: string | null
  oraclePx: string
  markPx: string
  midPx: string | null
  impactPxs: [string, string] | null
  dayBaseVlm?: string
}

export interface HyperliquidMarketSnapshot {
  coin: string
  markPx: number
  oraclePx: number
  midPx: number
  prevDayPx: number
  change24hPct: number
  /** Per-hour funding rate as decimal (e.g. 0.0000125 = 0.00125%/hr). */
  fundingHourly: number
  /** Annualized funding rate in percent (fundingHourly * 24 * 365 * 100). */
  fundingAnnualizedPct: number
  openInterestCoins: number
  openInterestUsd: number
  dayNotionalVolumeUsd: number
  premiumPct: number
  maxLeverage: number
  szDecimals: number
  syncedAt: string
}

export interface HyperliquidMetaAndAssetCtx {
  universe: HyperliquidUniverseAsset[]
  assetCtxs: HyperliquidRawAssetCtx[]
  markets: Record<string, HyperliquidMarketSnapshot>
  syncedAt: string
}

export interface HyperliquidL2Level {
  px: number
  sz: number
  n: number
}

export interface HyperliquidL2Book {
  coin: string
  time: number
  bids: HyperliquidL2Level[]
  asks: HyperliquidL2Level[]
  midPx: number | null
  spreadBps: number | null
  bidDepthUsd: number
  askDepthUsd: number
}

export interface HyperliquidSlippageEstimate {
  coin: string
  side: 'buy' | 'sell'
  notionalUsd: number
  midPx: number
  avgExecutionPx: number
  worstPx: number
  slippageBps: number
  filledNotionalUsd: number
  filledPct: number
  levelsConsumed: number
  insufficientDepth: boolean
}

export interface HyperliquidCandle {
  t: number
  T: number
  s: string
  i: string
  o: number
  c: number
  h: number
  l: number
  v: number
  n: number
}

// ---------------------------------------------------------------------------
// 12. Unified MetabookDataset & Provenance Container
// ---------------------------------------------------------------------------

export interface AssetPricePoint {
  date: string
  timestampMs: number
  close: number
  open?: number
  high?: number
  low?: number
  volume?: number
}

export interface AssetPriceSeries {
  assetId: number
  symbol: string
  quoteSymbol: string
  source: 'hyperliquid_live' | 'replay_synthetic'
  points: AssetPricePoint[]
}

export type CentaurDataMode = 'live' | 'replay'
export type HyperliquidDataMode = 'live' | 'fallback'

export interface DataProvenance {
  centaurMode: CentaurDataMode
  centaurAuthSource: 'env_key' | 'byok_ephemeral' | 'none'
  centaurBaseUrl: string
  centaurServerTime: string
  centaurSyncedAt: string
  centaurEndpointsUsed: string[]
  hyperliquidMode: HyperliquidDataMode
  hyperliquidSyncedAt: string
  hyperliquidLiveCoinsCount: number
  hyperliquidError?: string
  snapshotLabel?: string
  warnings?: string[]
  disclaimer: string
}

export interface MetabookDataset {
  provenance: DataProvenance
  traders: TraderDirectoryEntry[]
  traderStats: TraderStats[]
  assets: AssetDiscovery[]
  instruments: Instrument[]
  assetPositioning: Record<number, AssetPositioningSnapshot>
  openPositions: OpenPosition[]
  positions: Position[]
  events: Event[]
  views: TradeView[]
  messages: Message[]
  feed: FeedItemV2[]
  signals: PositionIntelligenceBundle
  theses: Thesis[]
  thesisDetails: Record<number, ThesisDetail>
  priceSeries: Record<number, AssetPriceSeries>
  hyperliquid: {
    markets: Record<string, HyperliquidMarketSnapshot>
    orderBooks: Record<string, HyperliquidL2Book>
    candles: Record<string, HyperliquidCandle[]>
    assetIdToCoin: Record<number, string>
  }
}
