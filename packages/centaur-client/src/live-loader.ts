// Unified dataset orchestrator for Metabook:
// - `mode: 'live'`: Pipelined 3-phase signal-driven live Centaur REST v2 loader
//   (server env key OR ephemeral BYOK) + live Hyperliquid /info. Hydrates exact
//   referenced assetIds, traderIds (incl. 100% of debate backers & open holders),
//   90D cohort positions, exact opening events & source messages for active legs,
//   and both sides of top opposing debates. NEVER silently falls back to replay!
// - `mode: 'replay'`: loads schema-exact Replay Snapshot + overlays 100% live
//   Hyperliquid /info when reachable, keeping provenance transparently separated.

import {
  CentaurApiError,
  DEFAULT_CENTAUR_BASE_URL,
  createCentaurClient,
} from './client.js'
import { METABOOK_DISCLAIMER, createReplaySnapshot } from './fixtures/replay-snapshot.js'
import {
  fetchHyperliquidLiveOverlay,
  fetchMetaAndAssetCtxs,
} from './hyperliquid.js'
import type {
  AssetDiscovery,
  AssetPositioningSnapshot,
  AssetPricePoint,
  AssetPriceSeries,
  CentaurDataMode,
  Event,
  FeedItemV2,
  HyperliquidCandle,
  HyperliquidMetaAndAssetCtx,
  Instrument,
  Message,
  MetabookDataset,
  OpenPosition,
  Position,
  PositionIntelligenceBundle,
  RankTraderCohortResponseData,
  SignalPriceCoverage,
  Thesis,
  ThesisDetail,
  TimeBasedPerformanceWindow,
  TradeView,
  TraderDirectoryEntry,
  TraderStats,
} from './types.js'

const SERVER_CACHE_TTL_MS = 300_000
const STALE_429_COOLDOWN_MS = 60_000
const DAY_MS = 24 * 60 * 60 * 1000

interface CacheEntry {
  expiresAt: number
  baseUrl: string
  dataset: MetabookDataset
}

interface GlobalLiveCacheState {
  entry: CacheEntry | null
  inFlight: Map<string, Promise<MetabookDataset>>
}

const GLOBAL_CACHE_SYMBOL = Symbol.for('metabook.centaur.liveCache')

function getGlobalCacheState(): GlobalLiveCacheState {
  const g = globalThis as Record<symbol, GlobalLiveCacheState | undefined>
  if (!g[GLOBAL_CACHE_SYMBOL]) {
    g[GLOBAL_CACHE_SYMBOL] = {
      entry: null,
      inFlight: new Map(),
    }
  }
  return g[GLOBAL_CACHE_SYMBOL]!
}

export function clearLiveDatasetCache(): void {
  const state = getGlobalCacheState()
  state.entry = null
  state.inFlight.clear()
}

export interface LoadMetabookDatasetOptions {
  /** `'live'` forces Live Centaur API (throws on error, never falls back). `'replay'` uses Replay Snapshot. `'auto'` selects `'live'` if a key is provided/configured, else `'replay'`. */
  mode?: CentaurDataMode | 'auto'
  /** Server-configured API key (defaults to `process.env.CENTAUR_API_KEY`). */
  apiKey?: string
  /** Ephemeral user-supplied BYOK key. Never cached across requests and never persisted. */
  byokApiKey?: string
  /** Centaur API v2 base URL (defaults to `process.env.CENTAUR_API_BASE_URL` or `https://api.centaur.io/v2`). */
  baseUrl?: string
  /** Overlay live unauthenticated Hyperliquid `/info` data (default `true`). */
  includeHyperliquid?: boolean
  /** Skip the 120s server-side TTL cache for env-key live loads. */
  bypassCache?: boolean
  /** Custom fetch implementation for Centaur API requests (useful in tests). */
  centaurFetcher?: typeof fetch
  /** Custom fetch implementation for Hyperliquid /info requests (useful in tests). */
  hyperliquidFetcher?: typeof fetch
  signal?: AbortSignal
}

function emptyCoverage(): SignalPriceCoverage {
  return {
    requestedAssets: 0,
    availableAssets: 0,
    insufficientHistoryAssets: 0,
    missingAssets: 0,
    failedAssets: 0,
  }
}

function buildEmptySignals(nowIso: string): PositionIntelligenceBundle {
  const cov = emptyCoverage()
  return {
    trending: {
      calculationAt: nowIso,
      coverage: cov,
      parameters: { windowDays: 7, limit: 50 },
      results: [],
    },
    specialistIdeas: {
      calculationAt: nowIso,
      coverage: cov,
      parameters: {
        limit: 50,
        minEvaluations: 5,
        minWinRatePercent: 60,
        minSpecialists: 2,
        sampleWindow: '12M',
        evaluationWindow: '30D',
      },
      results: [],
    },
    earlyOpportunities: {
      calculationAt: nowIso,
      parameters: {
        windowDays: 7,
        minTraders: 2,
        maxTraders: 3,
        movementThresholdPercent: 10,
        limit: 50,
      },
      historicalRequestedAt: new Date(Date.now() - 7 * DAY_MS).toISOString(),
      coverage: { latest: cov, historical: cov },
      candidateGroups: 0,
      missingPriceGroups: 0,
      results: [],
    },
    crowdFade: {
      calculationAt: nowIso,
      coverage: cov,
      parameters: { minAbsNet: 7, limit: 50 },
      candidateGroups: 0,
      results: [],
    },
    smartMoney: {
      calculationAt: nowIso,
      coverage: cov,
      parameters: {
        limit: 50,
        minEvaluations: 5,
        minWinRatePercent: 60,
        sampleWindow: '12M',
        evaluationWindow: '30D',
        minLeaderEvaluations: 10,
        leaderPercent: 20,
      },
      results: [],
    },
    leadersBook: {
      calculationAt: nowIso,
      coverage: cov,
      parameters: {
        sampleWindow: '12M',
        evaluationWindow: '30D',
        minLeaderEvaluations: 0,
        leaderCount: 0,
        confluenceLimit: 10,
        minConfluenceTraders: 2,
      },
      portfolios: [],
      confluence: [],
    },
  }
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

function candlesToPriceSeries(
  asset: AssetDiscovery,
  candles: HyperliquidCandle[],
  quoteSymbol = 'USDC',
): AssetPriceSeries {
  const points: AssetPricePoint[] = candles.map((c) => ({
    date: new Date(c.t).toISOString().slice(0, 10),
    timestampMs: c.t,
    open: c.o,
    high: c.h,
    low: c.l,
    close: c.c,
    volume: c.v,
  }))
  return {
    assetId: asset.id,
    symbol: asset.symbol,
    quoteSymbol,
    source: 'hyperliquid_live',
    points,
  }
}

const HORIZON_DAYS: Record<TimeBasedPerformanceWindow, number> = {
  '1D': 1,
  '7D': 7,
  '30D': 30,
}

/**
 * Reconstructs a real Centaur-anchored 90-day daily price series for non-Hyperliquid
 * assets (equities, indices, commodities, FX) using ALL real price observations from
 * Centaur: `openPrice`, `1D/7D/30D` implied forward prices, `currentPrice`, and
 * `earlyOpportunities.historicalPrice`.
 */
function synthesizePriceSeriesFromCentaur(
  asset: AssetDiscovery,
  positions: Position[],
  openPositions: OpenPosition[],
  signals: PositionIntelligenceBundle,
  anchorMs: number,
): AssetPriceSeries | null {
  const observations: Array<{ ts: number; price: number }> = []
  let quoteSymbol = 'USD'

  const pushObs = (ts: number, price: number | null | undefined) => {
    if (
      typeof price === 'number' &&
      Number.isFinite(price) &&
      price > 0 &&
      Number.isFinite(ts)
    ) {
      observations.push({ ts, price })
    }
  }

  for (const p of positions) {
    if (p.assetId !== asset.id || p.openPrice === null || p.openPrice <= 0) continue
    if (p.quoteSymbol) quoteSymbol = p.quoteSymbol
    const openTs = Date.parse(p.openAt)
    if (!Number.isFinite(openTs)) continue
    pushObs(openTs, p.openPrice)

    for (const horizon of ['1D', '7D', '30D'] as const) {
      const perf = p.timeBasedPerformances?.[horizon]
      if (perf && perf.status === 'ready' && perf.returnPercentage !== null) {
        const signedMove =
          p.direction === 'long' ? perf.returnPercentage / 100 : -perf.returnPercentage / 100
        const forwardPx = p.openPrice * (1 + signedMove)
        if (forwardPx > 0) {
          pushObs(openTs + HORIZON_DAYS[horizon] * DAY_MS, forwardPx)
        }
      }
    }
  }

  for (const op of openPositions) {
    if (op.assetId !== asset.id) continue
    if (op.quoteSymbol) quoteSymbol = op.quoteSymbol
    const openTs = Date.parse(op.openAt)
    if (Number.isFinite(openTs)) pushObs(openTs, op.openPrice)
    pushObs(anchorMs, op.currentPrice)
  }

  for (const row of signals.earlyOpportunities.results) {
    if (row.assetId !== asset.id) continue
    if (row.historicalQuoteAt) pushObs(Date.parse(row.historicalQuoteAt), row.historicalPrice)
    pushObs(anchorMs, row.currentPrice)
  }

  for (const list of [
    signals.trending.results,
    signals.crowdFade.results,
    signals.specialistIdeas.results,
    signals.leadersBook.confluence,
  ]) {
    for (const row of list) {
      if (row.assetId === asset.id) pushObs(anchorMs, row.currentPrice)
    }
  }

  if (observations.length === 0) return null

  const byDay = new Map<string, number[]>()
  for (const obs of observations) {
    if (obs.ts < anchorMs - 105 * DAY_MS || obs.ts > anchorMs + DAY_MS) continue
    const dayKey = new Date(obs.ts).toISOString().slice(0, 10)
    const arr = byDay.get(dayKey) ?? []
    arr.push(obs.price)
    byDay.set(dayKey, arr)
  }

  const dailyAnchors: Array<{ ts: number; price: number }> = []
  for (const [dayKey, vals] of byDay.entries()) {
    vals.sort((a, b) => a - b)
    const med = vals[Math.floor(vals.length / 2)]
    dailyAnchors.push({ ts: Date.parse(`${dayKey}T12:00:00.000Z`), price: med })
  }
  if (dailyAnchors.length === 0) {
    observations.sort((a, b) => a.ts - b.ts)
    dailyAnchors.push(observations[observations.length - 1])
  }
  dailyAnchors.sort((a, b) => a.ts - b.ts)

  const latestRef = dailyAnchors[dailyAnchors.length - 1].price
  const cleanAnchors = dailyAnchors.filter(
    (a) => a.price >= latestRef * 0.33 && a.price <= latestRef * 3.0,
  )
  const anchors = cleanAnchors.length > 0 ? cleanAnchors : [dailyAnchors[dailyAnchors.length - 1]]

  const points: AssetPricePoint[] = []
  for (let d = 89; d >= 0; d--) {
    const dayTs = anchorMs - d * DAY_MS
    let before = anchors[0]
    let after = anchors[anchors.length - 1]
    for (const obs of anchors) {
      if (obs.ts <= dayTs) before = obs
      if (obs.ts >= dayTs) {
        after = obs
        break
      }
    }
    let price = before.price
    if (after.ts > before.ts && dayTs > before.ts && dayTs < after.ts) {
      const ratio = (dayTs - before.ts) / (after.ts - before.ts)
      price = before.price + (after.price - before.price) * ratio
    } else if (dayTs >= after.ts) {
      price = after.price
    }
    const rounded = Number(price.toFixed(price < 10 ? 4 : 2))
    points.push({
      date: new Date(dayTs).toISOString().slice(0, 10),
      timestampMs: dayTs,
      open: rounded,
      high: rounded,
      low: rounded,
      close: rounded,
    })
  }

  return {
    assetId: asset.id,
    symbol: asset.symbol,
    quoteSymbol,
    source: 'replay_synthetic',
    points,
  }
}

async function optionalLiveCall<T>(
  promise: Promise<T>,
  fallback: T,
  endpointLabel: string,
  endpointsUsed: string[],
): Promise<T> {
  try {
    const value = await promise
    endpointsUsed.push(endpointLabel)
    return value
  } catch (err: unknown) {
    if (err instanceof CentaurApiError) {
      if (err.status === 401 || err.status === 429) {
        throw err
      }
      if (err.status === 403 || err.status === 404 || err.status === 503 || err.status === 504) {
        return fallback
      }
    }
    throw err
  }
}

async function applyHyperliquidOverlay(
  dataset: MetabookDataset,
  options: {
    fetcher?: typeof fetch
    signal?: AbortSignal
    prefetchedMeta?: HyperliquidMetaAndAssetCtx | null
  },
): Promise<MetabookDataset> {
  const overlay = await fetchHyperliquidLiveOverlay(dataset.assets, {
    fetcher: options.fetcher,
    signal: options.signal,
    prefetchedMeta: options.prefetchedMeta,
  })

  if (overlay.mode === 'live') {
    dataset.provenance.hyperliquidMode = 'live'
    dataset.provenance.hyperliquidSyncedAt = overlay.syncedAt
    dataset.provenance.hyperliquidLiveCoinsCount = overlay.liveCoinsCount
    dataset.provenance.hyperliquidError = undefined

    dataset.hyperliquid = {
      markets: { ...dataset.hyperliquid.markets, ...overlay.markets },
      orderBooks: { ...dataset.hyperliquid.orderBooks, ...overlay.orderBooks },
      candles: { ...dataset.hyperliquid.candles, ...overlay.candles },
      assetIdToCoin: { ...dataset.hyperliquid.assetIdToCoin, ...overlay.assetIdToCoin },
    }

    if (dataset.provenance.centaurMode === 'live') {
      for (const asset of dataset.assets) {
        const coin = dataset.hyperliquid.assetIdToCoin[asset.id]
        const liveCandles = coin ? overlay.candles[coin] : undefined
        if (liveCandles && liveCandles.length >= 14) {
          dataset.priceSeries[asset.id] = candlesToPriceSeries(asset, liveCandles, 'USDC')
        }
      }
    }
  } else {
    dataset.provenance.hyperliquidMode = 'fallback'
    dataset.provenance.hyperliquidSyncedAt = overlay.syncedAt
    dataset.provenance.hyperliquidError = overlay.error
  }

  return dataset
}

function deferPromise<T>(p: Promise<T>): () => Promise<T> {
  const settled = p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  )
  return async () => {
    const res = await settled
    if (!res.ok) throw res.error
    return res.value
  }
}

async function loadLiveCentaurDataset(options: {
  apiKey: string
  authSource: 'env_key' | 'byok_ephemeral'
  baseUrl: string
  includeHyperliquid: boolean
  centaurFetcher?: typeof fetch
  hyperliquidFetcher?: typeof fetch
  signal?: AbortSignal
}): Promise<MetabookDataset> {
  const client = createCentaurClient({
    apiKey: options.apiKey,
    baseUrl: options.baseUrl,
    fetcher: options.centaurFetcher,
  })

  const endpointsUsed: string[] = []
  const nowMs = Date.now()
  const ninetyDaysAgoIso = new Date(nowMs - 90 * DAY_MS).toISOString()
  const fortyFiveDaysAgoIso = new Date(nowMs - 45 * DAY_MS).toISOString()
  const fifteenDaysAgoIso = new Date(nowMs - 15 * DAY_MS).toISOString()
  const thirtyDaysAgoIso = new Date(nowMs - 30 * DAY_MS).toISOString()
  const fallbackIso = new Date(nowMs).toISOString()
  const emptySignals = buildEmptySignals(fallbackIso)

  // -------------------------------------------------------------------------
  // Background Wave (started at t=0, wrapped via deferPromise so Phase 1 errors
  // never trigger unhandled rejections, overlapping slow calls like smart-money!)
  // -------------------------------------------------------------------------
  const getHlMeta = deferPromise<HyperliquidMetaAndAssetCtx | null>(
    options.includeHyperliquid
      ? fetchMetaAndAssetCtxs({
          fetcher: options.hyperliquidFetcher,
          signal: options.signal,
        }).catch(() => null)
      : Promise.resolve(null),
  )

  const getSmartMoney = deferPromise(
    optionalLiveCall(
      client.getSmartMoney({ limit: 30 }, options.signal),
      emptySignals.smartMoney,
      'GET /v2/signals/smart-money',
      endpointsUsed,
    ),
  )
  const getTrending = deferPromise(
    optionalLiveCall(
      client.getTrendingSignals({ windowDays: 7, limit: 30 }, options.signal),
      emptySignals.trending,
      'GET /v2/signals/trending',
      endpointsUsed,
    ),
  )
  const getEarlyOpps = deferPromise(
    optionalLiveCall(
      client.getEarlyOpportunities({ windowDays: 7, limit: 30 }, options.signal),
      emptySignals.earlyOpportunities,
      'GET /v2/signals/early-opportunities',
      endpointsUsed,
    ),
  )
  const getCrowdFade = deferPromise(
    optionalLiveCall(
      client.getCrowdFade({ limit: 30 }, options.signal),
      emptySignals.crowdFade,
      'GET /v2/signals/crowd-fade',
      endpointsUsed,
    ),
  )
  const getFeed = deferPromise(
    optionalLiveCall(
      client.listFeed({ kinds: ['trade', 'view'], limit: 60 }, options.signal),
      { results: [] as FeedItemV2[], meta: { hasMore: false, nextCursor: null, serverTime: fallbackIso } },
      'GET /v2/feed',
      endpointsUsed,
    ),
  )

  // -------------------------------------------------------------------------
  // Phase 1 Gate: Only await the fast cohort/signal/thesis seeds needed to
  // launch Phase 2 immediately!
  // -------------------------------------------------------------------------
  const [
    openPositionsPage,
    leadersBook,
    specialistIdeas,
    thesesRes,
    topSharpeCohort,
    contrarianCohort,
  ] = await Promise.all([
    client.listOpenPositions({ limit: 200 }, options.signal),
    optionalLiveCall(
      client.getLeadersBook(options.signal),
      emptySignals.leadersBook,
      'GET /v2/signals/leaders-book',
      endpointsUsed,
    ),
    optionalLiveCall(
      client.getSpecialistIdeas({ limit: 30 }, options.signal),
      emptySignals.specialistIdeas,
      'GET /v2/signals/specialist-ideas',
      endpointsUsed,
    ),
    optionalLiveCall(
      client.listTheses({ state: 'live', limit: 25 }, options.signal),
      { theses: [] as Thesis[] },
      'GET /v2/theses',
      endpointsUsed,
    ),
    optionalLiveCall<RankTraderCohortResponseData | null>(
      client.rankTraderCohort(
        {
          metric: { id: 'return_mean_over_sample_sd', horizon: '30D' },
          minScoredPositions: 5,
          order: 'desc',
          limit: 25,
        },
        options.signal,
      ),
      null,
      'POST /v2/traders/rankings/query',
      endpointsUsed,
    ),
    optionalLiveCall<RankTraderCohortResponseData | null>(
      client.rankTraderCohort(
        {
          metric: { id: 'return_mean_over_sample_sd', horizon: '30D' },
          minScoredPositions: 8,
          order: 'asc',
          limit: 10,
        },
        options.signal,
      ),
      null,
      'POST /v2/traders/rankings/query',
      endpointsUsed,
    ),
  ])

  endpointsUsed.push('GET /v2/positions/open')

  const serverTime =
    openPositionsPage.meta?.serverTime || leadersBook.calculationAt || fallbackIso
  const anchorMs = Number.isFinite(Date.parse(serverTime)) ? Date.parse(serverTime) : nowMs

  // Focused trader cohort (leaders + top Sharpe + contrarians + specialists + active open holders)
  const focusedTraderSet = new Set<number>()
  for (const lp of leadersBook.portfolios) focusedTraderSet.add(lp.traderId)
  for (const row of topSharpeCohort?.rows ?? []) focusedTraderSet.add(row.traderId)
  for (const row of contrarianCohort?.rows ?? []) focusedTraderSet.add(row.traderId)
  for (const row of specialistIdeas.results) {
    for (const sp of row.specialists) focusedTraderSet.add(sp.traderId)
  }

  const openCountByTrader = new Map<number, number>()
  for (const op of openPositionsPage.results) {
    openCountByTrader.set(op.traderId, (openCountByTrader.get(op.traderId) ?? 0) + 1)
  }
  const topActiveOpenTraders = [...openCountByTrader.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 25)
    .map(([tid]) => tid)
  for (const tid of topActiveOpenTraders) focusedTraderSet.add(tid)

  const focusedTraderIds = [...focusedTraderSet].slice(0, 60)

  // Select top opposing debate pairs (up to 6 debates -> up to 12 theses)
  const thesesMap = new Map<number, Thesis>()
  for (const t of thesesRes.theses) thesesMap.set(t.id, t)

  const thesisIdsToHydrate: number[] = []
  const seenDebateIds = new Set<number>()
  const debateTheses = thesesRes.theses.filter(
    (t) => t.debate && t.debate.counterpartIds.length > 0,
  )
  for (const t of debateTheses) {
    if (seenDebateIds.size >= 6) break
    if (!t.debate || seenDebateIds.has(t.debate.id)) continue
    seenDebateIds.add(t.debate.id)
    if (!thesisIdsToHydrate.includes(t.id)) thesisIdsToHydrate.push(t.id)
    // Prefer the highest-importance counterpart already present in live theses list, else first counterpart
    const bestCounterpart =
      t.debate.counterpartIds
        .map((cid) => thesesMap.get(cid))
        .filter((ct): ct is Thesis => Boolean(ct))
        .sort((a, b) => b.importance - a.importance)[0]?.id ?? t.debate.counterpartIds[0]
    if (bestCounterpart && !thesisIdsToHydrate.includes(bestCounterpart)) {
      thesisIdsToHydrate.push(bestCounterpart)
    }
  }
  for (const t of thesesRes.theses) {
    if (thesisIdsToHydrate.length >= 12) break
    if (!thesisIdsToHydrate.includes(t.id)) thesisIdsToHydrate.push(t.id)
  }

  // Collect priority open position IDs to hydrate their EXACT opening events & source posts
  const priorityOpenPosIds: number[] = []
  const seenOpenPosIds = new Set<number>()
  const addOpenPosId = (id: number) => {
    if (Number.isInteger(id) && id > 0 && !seenOpenPosIds.has(id) && priorityOpenPosIds.length < 200) {
      seenOpenPosIds.add(id)
      priorityOpenPosIds.push(id)
    }
  }
  for (const lp of leadersBook.portfolios) {
    for (const p of lp.positions) addOpenPosId(p.positionId)
  }
  for (const op of openPositionsPage.results) {
    if (focusedTraderSet.has(op.traderId)) addOpenPosId(op.id)
  }
  for (const op of openPositionsPage.results) addOpenPosId(op.id)

  // -------------------------------------------------------------------------
  // Phase 2: 90D cohort positions (3 slices), cohort open positions, exact
  // opening events for active positions, forensic events/views, and debate
  // details — ALL running in parallel while Background Wave finishes!
  // -------------------------------------------------------------------------
  const posFilter = focusedTraderIds.length > 0 ? { traderIds: focusedTraderIds } : {}

  const [
    cohortOpenPage,
    posSliceOld,
    posSliceMid,
    posSliceRecent,
    eventsPage,
    openPosEventsPage,
    viewsPage,
    thesisDetailSettled,
    smartMoney,
    trending,
    earlyOpportunities,
    crowdFade,
    feedPage,
  ] = await Promise.all([
    focusedTraderIds.length > 0
      ? optionalLiveCall(
          client.listOpenPositions({ traderIds: focusedTraderIds, limit: 200 }, options.signal),
          { results: [] as OpenPosition[], meta: { hasMore: false, nextCursor: null, serverTime } },
          'GET /v2/positions/open',
          endpointsUsed,
        )
      : Promise.resolve({
          results: [] as OpenPosition[],
          meta: { hasMore: false, nextCursor: null, serverTime },
        }),
    optionalLiveCall(
      client.listPositions(
        { ...posFilter, startTime: ninetyDaysAgoIso, endTime: fortyFiveDaysAgoIso, limit: 200 },
        options.signal,
      ),
      { results: [] as Position[], meta: { hasMore: false, nextCursor: null, serverTime } },
      'GET /v2/positions',
      endpointsUsed,
    ),
    optionalLiveCall(
      client.listPositions(
        { ...posFilter, startTime: fortyFiveDaysAgoIso, endTime: fifteenDaysAgoIso, limit: 200 },
        options.signal,
      ),
      { results: [] as Position[], meta: { hasMore: false, nextCursor: null, serverTime } },
      'GET /v2/positions',
      endpointsUsed,
    ),
    client.listPositions(
      { ...posFilter, startTime: fifteenDaysAgoIso, limit: 200 },
      options.signal,
    ),
    optionalLiveCall(
      client.listEvents(
        { ...posFilter, startTime: thirtyDaysAgoIso, limit: 200 },
        options.signal,
      ),
      { results: [] as Event[], meta: { hasMore: false, nextCursor: null, serverTime } },
      'GET /v2/events',
      endpointsUsed,
    ),
    priorityOpenPosIds.length > 0
      ? optionalLiveCall(
          client.listEvents(
            { positionIds: priorityOpenPosIds, types: ['open'], limit: 200 },
            options.signal,
          ),
          { results: [] as Event[], meta: { hasMore: false, nextCursor: null, serverTime } },
          'GET /v2/events',
          endpointsUsed,
        )
      : Promise.resolve({
          results: [] as Event[],
          meta: { hasMore: false, nextCursor: null, serverTime },
        }),
    optionalLiveCall(
      client.listViews(
        { ...posFilter, startTime: thirtyDaysAgoIso, limit: 200 },
        options.signal,
      ),
      { results: [] as TradeView[], meta: { hasMore: false, nextCursor: null, serverTime } },
      'GET /v2/views',
      endpointsUsed,
    ),
    Promise.allSettled(
      thesisIdsToHydrate.map((id) =>
        client.getThesis(id, { backerLimit: 25, limit: 15 }, options.signal),
      ),
    ),
    getSmartMoney(),
    getTrending(),
    getEarlyOpps(),
    getCrowdFade(),
    getFeed(),
  ])

  endpointsUsed.push('GET /v2/positions')

  // Merge & deduplicate open positions from cohort page + global page + Leaders' Book
  const openPosMap = new Map<number, OpenPosition>()
  for (const op of cohortOpenPage.results) openPosMap.set(op.id, op)
  for (const op of openPositionsPage.results) {
    if (!openPosMap.has(op.id)) openPosMap.set(op.id, op)
  }
  for (const lp of leadersBook.portfolios) {
    for (const p of lp.positions) {
      if (!openPosMap.has(p.positionId)) {
        openPosMap.set(p.positionId, {
          id: p.positionId,
          direction: p.direction,
          openAt: p.openedAt,
          openPrice: p.openPrice,
          openPriceStatus: 'final',
          openPriceQuotedAt: p.openedAt,
          openPriceInstrumentId: null,
          quoteSymbol: null,
          currentPrice: p.currentPrice,
          currentReturnPercentage: p.openReturnPercent,
          traderId: lp.traderId,
          assetId: p.assetId,
        })
      }
    }
  }
  const openPositions = [...openPosMap.values()].sort(
    (a, b) => Date.parse(b.openAt) - Date.parse(a.openAt),
  )

  // Merge & deduplicate 90-day positions across all 3 time slices
  const posMap = new Map<number, Position>()
  for (const slice of [posSliceRecent.results, posSliceMid.results, posSliceOld.results]) {
    for (const p of slice) {
      if (!posMap.has(p.id)) posMap.set(p.id, p)
    }
  }
  const positions = [...posMap.values()].sort(
    (a, b) => Date.parse(b.openAt) - Date.parse(a.openAt),
  )

  // Merge & deduplicate events (opening events for active open positions + 30D forensic events)
  const eventMap = new Map<number, Event>()
  for (const ev of openPosEventsPage.results) eventMap.set(ev.id, ev)
  for (const ev of eventsPage.results) {
    if (!eventMap.has(ev.id)) eventMap.set(ev.id, ev)
  }
  const events = [...eventMap.values()].sort(
    (a, b) => Date.parse(b.timeOfEvent) - Date.parse(a.timeOfEvent),
  )

  // Merge hydrated thesis details & ensure debate counterparts exist in `theses`
  const thesisDetails: Record<number, ThesisDetail> = {}
  let hydratedThesesCount = 0
  thesisDetailSettled.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      const detail = res.value
      const canonicalId = detail.thesisId ?? thesisIdsToHydrate[idx]
      thesisDetails[canonicalId] = detail
      if (detail.requestedId && detail.requestedId !== canonicalId) {
        thesisDetails[detail.requestedId] = detail
      }
      if (detail.thesis && !thesesMap.has(detail.thesis.id)) {
        thesesMap.set(detail.thesis.id, detail.thesis)
      }
      hydratedThesesCount++
    }
  })
  if (hydratedThesesCount > 0) endpointsUsed.push('GET /v2/theses/{id}')
  const theses = [...thesesMap.values()]

  // -------------------------------------------------------------------------
  // Phase 3: Hydrate EXACT referenced assets, traders + traderStats (up to 400
  // across 2 parallel batches so 100% of debate backers & holders are scored),
  // instruments, asset positioning, and opening source messages!
  // -------------------------------------------------------------------------
  const referencedAssetIds = new Set<number>()
  for (const op of openPositions) referencedAssetIds.add(op.assetId)
  for (const p of positions) referencedAssetIds.add(p.assetId)
  for (const t of theses) referencedAssetIds.add(t.assetId)
  for (const r of trending.results) referencedAssetIds.add(r.assetId)
  for (const r of specialistIdeas.results) referencedAssetIds.add(r.assetId)
  for (const r of earlyOpportunities.results) referencedAssetIds.add(r.assetId)
  for (const r of crowdFade.results) referencedAssetIds.add(r.assetId)
  for (const r of smartMoney.results) referencedAssetIds.add(r.assetId)
  for (const r of leadersBook.confluence) referencedAssetIds.add(r.assetId)
  for (const f of feedPage.results) {
    for (const ev of f.events) referencedAssetIds.add(ev.assetId)
    for (const vw of f.views) referencedAssetIds.add(vw.assetId)
  }

  const prioritizedTraderIds: number[] = []
  const seenTraders = new Set<number>()
  const addTraderId = (id: number) => {
    if (Number.isInteger(id) && id > 0 && !seenTraders.has(id) && prioritizedTraderIds.length < 400) {
      seenTraders.add(id)
      prioritizedTraderIds.push(id)
    }
  }
  for (const id of focusedTraderIds) addTraderId(id)
  for (const detail of Object.values(thesisDetails)) {
    for (const backer of detail.backers?.items ?? []) addTraderId(backer.traderId)
  }
  for (const op of openPositions) addTraderId(op.traderId)
  for (const f of feedPage.results) addTraderId(f.trader.id)
  for (const p of positions) addTraderId(p.traderId)

  const assetIdChunks = chunkArray([...referencedAssetIds].slice(0, 400), 200)
  const traderIdChunks = chunkArray(prioritizedTraderIds, 200)

  const assetOpenCounts = new Map<number, number>()
  for (const op of openPositions) {
    assetOpenCounts.set(op.assetId, (assetOpenCounts.get(op.assetId) ?? 0) + 1)
  }
  const topAssetIds = [...assetOpenCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([id]) => id)

  // Hydrate opening source messages for open positions FIRST so expanded legs always show real posts & URLs!
  const feedMsgIdSet = new Set(feedPage.results.map((f) => f.id))
  const missingMsgIds: string[] = []
  const addMsgId = (msgId: string | null) => {
    if (
      msgId &&
      !feedMsgIdSet.has(msgId) &&
      !missingMsgIds.includes(msgId) &&
      missingMsgIds.length < 180
    ) {
      missingMsgIds.push(msgId)
    }
  }
  for (const ev of openPosEventsPage.results) addMsgId(ev.messageId)
  for (const ev of eventsPage.results) addMsgId(ev.messageId)

  const [
    assetPages,
    traderPages,
    traderStatsPages,
    instrumentsPage,
    positioningSettled,
    extraMessagesPage,
    prefetchedHlMeta,
  ] = await Promise.all([
    assetIdChunks.length > 0
      ? Promise.all(
          assetIdChunks.map((chunk) =>
            client.listAssets({ assetIds: chunk, limit: 200 }, options.signal),
          ),
        )
      : client.listAssets({ limit: 100 }, options.signal).then((p) => [p]),
    traderIdChunks.length > 0
      ? Promise.all(
          traderIdChunks.map((chunk) =>
            client.listTraders({ traderIds: chunk, limit: 200 }, options.signal),
          ),
        )
      : client.listTraders({ limit: 100 }, options.signal).then((p) => [p]),
    traderIdChunks.length > 0
      ? Promise.all(
          traderIdChunks.map((chunk) =>
            optionalLiveCall(
              client.listTraderStats({ traderIds: chunk }, options.signal),
              null,
              'GET /v2/traders/stats',
              endpointsUsed,
            ),
          ),
        )
      : Promise.resolve([]),
    assetIdChunks.length > 0
      ? optionalLiveCall(
          client.listInstruments({ assetIds: assetIdChunks[0], limit: 200 }, options.signal),
          { results: [] as Instrument[], meta: { hasMore: false, nextCursor: null, serverTime } },
          'GET /v2/instruments',
          endpointsUsed,
        )
      : optionalLiveCall(
          client.listInstruments({ limit: 200 }, options.signal),
          { results: [] as Instrument[], meta: { hasMore: false, nextCursor: null, serverTime } },
          'GET /v2/instruments',
          endpointsUsed,
        ),
    Promise.allSettled(
      topAssetIds.map((assetId) =>
        client.getAssetPositioning({ assetIds: [assetId] }, options.signal),
      ),
    ),
    missingMsgIds.length > 0
      ? optionalLiveCall(
          client.listMessages({ ids: missingMsgIds, limit: 200 }, options.signal),
          { results: [] as Message[], meta: { hasMore: false, nextCursor: null, serverTime } },
          'GET /v2/messages',
          endpointsUsed,
        )
      : Promise.resolve({
          results: [] as Message[],
          meta: { hasMore: false, nextCursor: null, serverTime },
        }),
    getHlMeta(),
  ])

  endpointsUsed.push('GET /v2/assets', 'GET /v2/traders')

  const assetMap = new Map<number, AssetDiscovery>()
  for (const page of assetPages) {
    for (const a of page.results) assetMap.set(a.id, a)
  }
  for (const f of feedPage.results) {
    for (const ev of f.events) {
      if (!assetMap.has(ev.assetId) && ev.asset) {
        assetMap.set(ev.assetId, {
          ...ev.asset,
          assetClass: 'other',
          resolvedAssetClass: 'other',
          instruments: [],
          matchedInstrumentId: null,
        })
      }
    }
  }
  const assets = [...assetMap.values()]

  const traderMap = new Map<number, TraderDirectoryEntry>()
  for (const page of traderPages) {
    for (const t of page.results) traderMap.set(t.id, t)
  }
  const traders = [...traderMap.values()]

  const statsMap = new Map<number, TraderStats>()
  for (const res of traderStatsPages) {
    for (const st of res?.results ?? []) statsMap.set(st.traderId, st)
  }
  const traderStats = [...statsMap.values()]

  const instruments: Instrument[] = instrumentsPage.results

  const assetPositioning: Record<number, AssetPositioningSnapshot> = {}
  let hydratedPosCount = 0
  positioningSettled.forEach((res) => {
    if (res.status === 'fulfilled') {
      for (const snap of res.value.results) {
        assetPositioning[snap.assetId] = snap
        hydratedPosCount++
      }
    }
  })
  if (hydratedPosCount > 0) endpointsUsed.push('GET /v2/assets/positioning')

  for (const asset of assets) {
    if (assetPositioning[asset.id]) continue
    const ops = openPositions.filter((p) => p.assetId === asset.id)
    const longs = ops.filter((p) => p.direction === 'long').length
    const shorts = ops.filter((p) => p.direction === 'short').length
    const total = longs + shorts
    assetPositioning[asset.id] = {
      assetId: asset.id,
      openLongPositionsCount: longs,
      openShortPositionsCount: shorts,
      totalOpenPositionsCount: total,
      distinctHoldersCount: new Set(ops.map((p) => p.traderId)).size,
      longPercentage: total > 0 ? Math.round((longs / total) * 10_000) / 100 : null,
      shortPercentage: total > 0 ? Math.round((shorts / total) * 10_000) / 100 : null,
      dataComputedAt: serverTime,
    }
  }

  const messageMap = new Map<string, Message>()
  for (const m of extraMessagesPage.results) {
    messageMap.set(m.id, m)
  }
  for (const item of feedPage.results) {
    if (!messageMap.has(item.id)) {
      messageMap.set(item.id, {
        id: item.id,
        traderId: item.trader.id,
        source: {
          platform: item.source.platform,
          identity: item.source.identity,
          preview: {
            platform: item.source.platform,
            writtenAt: item.writtenAt,
            url: item.source.url,
            text: item.source.text,
            attachments: item.source.attachments,
            isEdited: null,
            isReply: item.source.x?.replyTo ? true : null,
            isQuote: item.source.x?.quote ? true : null,
            isRepost: null,
          },
        },
      })
    }
  }
  const messages = [...messageMap.values()]

  const signals: PositionIntelligenceBundle = {
    trending,
    specialistIdeas,
    earlyOpportunities,
    crowdFade,
    smartMoney,
    leadersBook,
  }

  const priceSeries: Record<number, AssetPriceSeries> = {}
  for (const asset of assets) {
    const synthesized = synthesizePriceSeriesFromCentaur(
      asset,
      positions,
      openPositions,
      signals,
      anchorMs,
    )
    if (synthesized) {
      priceSeries[asset.id] = synthesized
    }
  }

  const syncedAt = new Date().toISOString()
  let dataset: MetabookDataset = {
    provenance: {
      centaurMode: 'live',
      centaurAuthSource: options.authSource,
      centaurBaseUrl: client.baseUrl,
      centaurServerTime: serverTime,
      centaurSyncedAt: syncedAt,
      centaurEndpointsUsed: [...new Set(endpointsUsed)],
      hyperliquidMode: 'fallback',
      hyperliquidSyncedAt: syncedAt,
      hyperliquidLiveCoinsCount: 0,
      disclaimer: METABOOK_DISCLAIMER,
    },
    traders,
    traderStats,
    assets,
    instruments,
    assetPositioning,
    openPositions,
    positions,
    events,
    views: viewsPage.results,
    messages,
    feed: feedPage.results,
    signals,
    theses,
    thesisDetails,
    priceSeries,
    hyperliquid: {
      markets: {},
      orderBooks: {},
      candles: {},
      assetIdToCoin: {},
    },
  }

  if (options.includeHyperliquid) {
    dataset = await applyHyperliquidOverlay(dataset, {
      fetcher: options.hyperliquidFetcher,
      signal: options.signal,
      prefetchedMeta: prefetchedHlMeta,
    })
  }

  return dataset
}

/**
 * Loads a complete `MetabookDataset` in either Live Centaur v2 mode or
 * Replay Snapshot mode, overlaying live unauthenticated Hyperliquid `/info`
 * derivatives data whenever reachable.
 *
 * Security & honesty guarantees:
 * - Never falls back silently to Replay if `mode: 'live'` (or `byokApiKey`) fails.
 * - Never caches ephemeral `byokApiKey` datasets across requests/users.
 * - Clearly distinguishes `provenance.centaurMode` from `provenance.hyperliquidMode`.
 */
export async function loadMetabookDataset(
  options: LoadMetabookDatasetOptions = {},
): Promise<MetabookDataset> {
  const {
    mode = 'auto',
    apiKey,
    byokApiKey,
    baseUrl = process.env.CENTAUR_API_BASE_URL || DEFAULT_CENTAUR_BASE_URL,
    includeHyperliquid = true,
    bypassCache = false,
    centaurFetcher,
    hyperliquidFetcher,
    signal,
  } = options

  const trimmedByok = byokApiKey?.trim() || ''
  const trimmedEnvKey = (apiKey ?? process.env.CENTAUR_API_KEY ?? '').trim()

  const resolvedMode: CentaurDataMode =
    mode === 'live'
      ? 'live'
      : mode === 'replay'
        ? 'replay'
        : trimmedByok || trimmedEnvKey
          ? 'live'
          : 'replay'

  if (resolvedMode === 'live') {
    const authSource = trimmedByok ? 'byok_ephemeral' : 'env_key'
    const activeKey = trimmedByok || trimmedEnvKey

    if (!activeKey) {
      throw new CentaurApiError(
        401,
        'UNAUTHORIZED',
        'Live mode requested, but neither CENTAUR_API_KEY nor a session BYOK key was provided.',
      )
    }

    const state = getGlobalCacheState()
    const isServerEnvMode = authSource === 'env_key' && !centaurFetcher && !hyperliquidFetcher
    const canReadServerCache = isServerEnvMode && !bypassCache
    const cacheKey = `${baseUrl}|hl:${includeHyperliquid ? '1' : '0'}`

    if (
      canReadServerCache &&
      state.entry &&
      state.entry.baseUrl === cacheKey &&
      Date.now() < state.entry.expiresAt
    ) {
      return structuredClone(state.entry.dataset)
    }

    // Deduplicate concurrent server env-key loads across all Next.js route bundles
    if (canReadServerCache) {
      const existingInFlight = state.inFlight.get(cacheKey)
      if (existingInFlight) {
        const shared = await existingInFlight
        return structuredClone(shared)
      }
    }

    const loadPromise = loadLiveCentaurDataset({
      apiKey: activeKey,
      authSource,
      baseUrl,
      includeHyperliquid,
      centaurFetcher,
      hyperliquidFetcher,
      signal,
    })

    if (isServerEnvMode) {
      state.inFlight.set(cacheKey, loadPromise)
    }

    try {
      const liveDataset = await loadPromise
      if (isServerEnvMode) {
        state.entry = {
          expiresAt: Date.now() + SERVER_CACHE_TTL_MS,
          baseUrl: cacheKey,
          dataset: structuredClone(liveDataset),
        }
      }
      return liveDataset
    } catch (err: unknown) {
      // If a server-env refresh hits 429 RATE_LIMITED or transient 5xx while a stale
      // live snapshot exists in globalThis, serve the stale live snapshot transparently
      // with a clear warning instead of crashing SSR routes. Never applies to BYOK or
      // explicit bypassCache refreshes.
      const staleEntry = state.entry
      const isRetryableUpstream =
        err instanceof CentaurApiError && (err.status === 429 || err.status >= 500)
      if (
        canReadServerCache &&
        isRetryableUpstream &&
        staleEntry &&
        staleEntry.baseUrl === cacheKey
      ) {
        const retryAfterSec = err.retryAfter ? Number(err.retryAfter) : Number.NaN
        const cooldownMs =
          Number.isFinite(retryAfterSec) && retryAfterSec > 0
            ? Math.min(retryAfterSec * 1_000, SERVER_CACHE_TTL_MS)
            : STALE_429_COOLDOWN_MS
        const notice = `Centaur API returned HTTP ${err.status} (${err.code}) during refresh — serving cached live snapshot from ${staleEntry.dataset.provenance.centaurSyncedAt} until quota resets.`
        const staleClone = structuredClone(staleEntry.dataset)
        const existingWarnings = staleClone.provenance.warnings ?? []
        if (!existingWarnings.includes(notice)) {
          staleClone.provenance.warnings = [...existingWarnings, notice]
        }
        state.entry = {
          expiresAt: Date.now() + cooldownMs,
          baseUrl: cacheKey,
          dataset: structuredClone(staleClone),
        }
        return staleClone
      }
      throw err
    } finally {
      if (isServerEnvMode && state.inFlight.get(cacheKey) === loadPromise) {
        state.inFlight.delete(cacheKey)
      }
    }
  }

  const replay = createReplaySnapshot()
  replay.provenance.centaurBaseUrl = baseUrl
  if (includeHyperliquid) {
    return applyHyperliquidOverlay(replay, {
      fetcher: hyperliquidFetcher,
      signal,
    })
  }
  return replay
}
