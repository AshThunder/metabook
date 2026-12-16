// Live unauthenticated Hyperliquid /info client, deterministic L2 order book
// slippage estimator, and Centaur-asset -> Hyperliquid perp coin mapper.

import type {
  AssetDiscovery,
  HyperliquidCandle,
  HyperliquidL2Book,
  HyperliquidL2Level,
  HyperliquidMarketSnapshot,
  HyperliquidMetaAndAssetCtx,
  HyperliquidRawAssetCtx,
  HyperliquidSlippageEstimate,
  HyperliquidUniverseAsset,
} from './types.js'

export const HYPERLIQUID_INFO_URL = 'https://api.hyperliquid.xyz/info'

export type HyperliquidCandleInterval =
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '8h'
  | '12h'
  | '1d'
  | '3d'
  | '1w'
  | '1M'

export interface HyperliquidFetchOptions {
  url?: string
  timeoutMs?: number
  fetcher?: typeof fetch
  signal?: AbortSignal
}

const KNOWN_ALIASES: Record<string, string[]> = {
  BTC: ['BTC'],
  XBT: ['BTC'],
  WBTC: ['BTC'],
  CBBTC: ['BTC'],
  BITCOIN: ['BTC'],
  ETH: ['ETH'],
  WETH: ['ETH'],
  STETH: ['ETH'],
  WSTETH: ['ETH'],
  ETHEREUM: ['ETH'],
  SOL: ['SOL'],
  WSOL: ['SOL'],
  SOLANA: ['SOL'],
  HYPE: ['HYPE'],
  HYPERLIQUID: ['HYPE'],
  DOGE: ['DOGE'],
  SUI: ['SUI'],
  LINK: ['LINK'],
  ARB: ['ARB'],
  AVAX: ['AVAX'],
  AAVE: ['AAVE'],
  ZEC: ['ZEC'],
  XRP: ['XRP'],
  PAXG: ['PAXG'],
  XAU: ['PAXG'],
  GOLD: ['PAXG'],
  XAUUSD: ['PAXG'],
  PEPE: ['kPEPE', 'PEPE'],
  BONK: ['kBONK', 'BONK'],
  SHIB: ['kSHIB', 'SHIB'],
  FLOKI: ['kFLOKI', 'FLOKI'],
  LUNC: ['kLUNC', 'LUNC'],
  NEIRO: ['kNEIRO', 'NEIRO'],
}

function safeNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : fallback
}

async function postHyperliquidInfo<T>(
  payload: Record<string, unknown>,
  options: HyperliquidFetchOptions = {},
): Promise<T> {
  const {
    url = HYPERLIQUID_INFO_URL,
    timeoutMs = 8_000,
    fetcher = fetch,
    signal,
  } = options

  const timeout = AbortSignal.timeout(timeoutMs)
  const response = await fetcher(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
    credentials: 'omit',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })

  if (!response.ok) {
    throw new Error(`Hyperliquid /info returned HTTP ${response.status}`)
  }

  return (await response.json()) as T
}

/**
 * Fetches live perp universe metadata + asset contexts (funding, OI, markPx,
 * oraclePx, 24h volume) from Hyperliquid's unauthenticated `/info` API.
 */
export async function fetchMetaAndAssetCtxs(
  options: HyperliquidFetchOptions = {},
): Promise<HyperliquidMetaAndAssetCtx> {
  const raw = await postHyperliquidInfo<
    [{ universe: HyperliquidUniverseAsset[] }, HyperliquidRawAssetCtx[]]
  >({ type: 'metaAndAssetCtxs' }, options)

  if (!Array.isArray(raw) || raw.length < 2 || !Array.isArray(raw[0]?.universe) || !Array.isArray(raw[1])) {
    throw new Error('Unexpected Hyperliquid metaAndAssetCtxs response shape.')
  }

  const universe = raw[0].universe
  const assetCtxs = raw[1]
  const syncedAt = new Date().toISOString()
  const markets: Record<string, HyperliquidMarketSnapshot> = {}

  const count = Math.min(universe.length, assetCtxs.length)
  for (let i = 0; i < count; i++) {
    const meta = universe[i]
    const ctx = assetCtxs[i]
    if (!meta?.name || !ctx || meta.isDelisted) continue

    const markPx = safeNumber(ctx.markPx)
    const oraclePx = safeNumber(ctx.oraclePx, markPx)
    const midPx = ctx.midPx !== null && ctx.midPx !== undefined ? safeNumber(ctx.midPx, markPx) : markPx
    const prevDayPx = safeNumber(ctx.prevDayPx, markPx)
    const change24hPct = prevDayPx > 0 ? ((markPx - prevDayPx) / prevDayPx) * 100 : 0
    const fundingHourly = safeNumber(ctx.funding)
    const fundingAnnualizedPct = fundingHourly * 24 * 365 * 100
    const openInterestCoins = safeNumber(ctx.openInterest)
    const openInterestUsd = openInterestCoins * markPx
    const dayNotionalVolumeUsd = safeNumber(ctx.dayNtlVlm)
    const premiumPct = ctx.premium !== null && ctx.premium !== undefined ? safeNumber(ctx.premium) * 100 : 0

    markets[meta.name] = {
      coin: meta.name,
      markPx,
      oraclePx,
      midPx,
      prevDayPx,
      change24hPct,
      fundingHourly,
      fundingAnnualizedPct,
      openInterestCoins,
      openInterestUsd,
      dayNotionalVolumeUsd,
      premiumPct,
      maxLeverage: safeNumber(meta.maxLeverage, 1),
      szDecimals: safeNumber(meta.szDecimals, 2),
      syncedAt,
    }
  }

  return {
    universe,
    assetCtxs,
    markets,
    syncedAt,
  }
}

interface RawL2Level {
  px: string | number
  sz: string | number
  n: number
}

interface RawL2BookResponse {
  coin: string
  time: number
  levels: [RawL2Level[], RawL2Level[]]
}

function parseL2Side(levels: RawL2Level[]): HyperliquidL2Level[] {
  return levels
    .map((lvl) => ({
      px: safeNumber(lvl.px),
      sz: safeNumber(lvl.sz),
      n: safeNumber(lvl.n, 1),
    }))
    .filter((lvl) => lvl.px > 0 && lvl.sz > 0)
}

/**
 * Fetches top-of-book L2 orderbook depth for a Hyperliquid perpetual coin.
 */
export async function fetchL2Book(
  coin: string,
  options: HyperliquidFetchOptions = {},
): Promise<HyperliquidL2Book> {
  const raw = await postHyperliquidInfo<RawL2BookResponse>(
    { type: 'l2Book', coin },
    options,
  )

  if (!raw || !Array.isArray(raw.levels) || raw.levels.length < 2) {
    throw new Error(`Unexpected Hyperliquid l2Book response for ${coin}.`)
  }

  const bids = parseL2Side(raw.levels[0] ?? []).sort((a, b) => b.px - a.px)
  const asks = parseL2Side(raw.levels[1] ?? []).sort((a, b) => a.px - b.px)

  const bestBid = bids[0]?.px ?? null
  const bestAsk = asks[0]?.px ?? null
  const midPx = bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : bestBid ?? bestAsk
  const spreadBps =
    bestBid !== null && bestAsk !== null && midPx !== null && midPx > 0
      ? ((bestAsk - bestBid) / midPx) * 10_000
      : null

  const bidDepthUsd = bids.reduce((sum, lvl) => sum + lvl.px * lvl.sz, 0)
  const askDepthUsd = asks.reduce((sum, lvl) => sum + lvl.px * lvl.sz, 0)

  return {
    coin: raw.coin || coin,
    time: safeNumber(raw.time, Date.now()),
    bids,
    asks,
    midPx,
    spreadBps,
    bidDepthUsd,
    askDepthUsd,
  }
}

interface RawCandle {
  t: number
  T: number
  s: string
  i: string
  o: string | number
  c: string | number
  h: string | number
  l: string | number
  v: string | number
  n: number
}

/**
 * Fetches OHLCV candles via Hyperliquid `candleSnapshot`.
 */
export async function fetchCandles(
  coin: string,
  interval: HyperliquidCandleInterval,
  startTime: number,
  endTime: number,
  options: HyperliquidFetchOptions = {},
): Promise<HyperliquidCandle[]> {
  const raw = await postHyperliquidInfo<RawCandle[]>(
    {
      type: 'candleSnapshot',
      req: {
        coin,
        interval,
        startTime: Math.floor(startTime),
        endTime: Math.floor(endTime),
      },
    },
    options,
  )

  if (!Array.isArray(raw)) {
    throw new Error(`Unexpected Hyperliquid candleSnapshot response for ${coin}.`)
  }

  return raw
    .map((c) => ({
      t: safeNumber(c.t),
      T: safeNumber(c.T),
      s: String(c.s ?? coin),
      i: String(c.i ?? interval),
      o: safeNumber(c.o),
      c: safeNumber(c.c),
      h: safeNumber(c.h),
      l: safeNumber(c.l),
      v: safeNumber(c.v),
      n: safeNumber(c.n),
    }))
    .filter((c) => c.t > 0 && c.c > 0)
    .sort((a, b) => a.t - b.t)
}

/**
 * Deterministically walks an L2 order book to estimate VWAP execution price and
 * market-impact slippage in basis points for a given USD notional order.
 */
export function estimateOrderBookSlippage(
  book: HyperliquidL2Book,
  side: 'buy' | 'sell',
  notionalUsd: number,
): HyperliquidSlippageEstimate {
  const sortedLevels =
    side === 'buy'
      ? [...book.asks].sort((a, b) => a.px - b.px)
      : [...book.bids].sort((a, b) => b.px - a.px)

  const bestBid = book.bids[0]?.px ?? null
  const bestAsk = book.asks[0]?.px ?? null
  const midPx =
    book.midPx ??
    (bestBid !== null && bestAsk !== null
      ? (bestBid + bestAsk) / 2
      : sortedLevels[0]?.px ?? 0)

  if (notionalUsd <= 0 || sortedLevels.length === 0 || midPx <= 0) {
    return {
      coin: book.coin,
      side,
      notionalUsd: Math.max(0, notionalUsd),
      midPx,
      avgExecutionPx: midPx,
      worstPx: midPx,
      slippageBps: 0,
      filledNotionalUsd: 0,
      filledPct: notionalUsd <= 0 ? 100 : 0,
      levelsConsumed: 0,
      insufficientDepth: notionalUsd > 0 && sortedLevels.length === 0,
    }
  }

  let remainingUsd = notionalUsd
  let filledNotionalUsd = 0
  let totalBaseQty = 0
  let worstPx = sortedLevels[0].px
  let levelsConsumed = 0

  for (const level of sortedLevels) {
    if (remainingUsd <= 1e-9) break
    const levelNotional = level.px * level.sz
    if (levelNotional <= 0) continue

    levelsConsumed += 1
    worstPx = level.px

    if (levelNotional >= remainingUsd) {
      const partialQty = remainingUsd / level.px
      totalBaseQty += partialQty
      filledNotionalUsd += remainingUsd
      remainingUsd = 0
      break
    } else {
      totalBaseQty += level.sz
      filledNotionalUsd += levelNotional
      remainingUsd -= levelNotional
    }
  }

  const avgExecutionPx = totalBaseQty > 0 ? filledNotionalUsd / totalBaseQty : midPx
  const rawSlippageBps =
    side === 'buy'
      ? ((avgExecutionPx - midPx) / midPx) * 10_000
      : ((midPx - avgExecutionPx) / midPx) * 10_000

  const filledPct = Math.min(100, (filledNotionalUsd / notionalUsd) * 100)

  return {
    coin: book.coin,
    side,
    notionalUsd,
    midPx,
    avgExecutionPx,
    worstPx,
    slippageBps: Number(Math.max(0, rawSlippageBps).toFixed(4)),
    filledNotionalUsd: Number(filledNotionalUsd.toFixed(2)),
    filledPct: Number(filledPct.toFixed(4)),
    levelsConsumed,
    insufficientDepth: remainingUsd > 1e-4,
  }
}

function stripQuoteSuffix(rawSymbol: string): string {
  const upper = rawSymbol.toUpperCase().replace(/[^A-Z0-9]/g, '')
  for (const suffix of ['USDT', 'USDC', 'USD', 'PERP']) {
    if (upper.length > suffix.length + 1 && upper.endsWith(suffix)) {
      return upper.slice(0, -suffix.length)
    }
  }
  return upper
}

/**
 * Maps a Centaur `AssetDiscovery` (or minimal symbol/slug/instruments object)
 * to its matching live Hyperliquid perpetual coin symbol. Returns `null` when
 * the asset is not listed on Hyperliquid (e.g., traditional equities/indices/FX).
 */
export function mapCentaurAssetToHyperliquidCoin(
  asset: Pick<AssetDiscovery, 'symbol' | 'slug' | 'name' | 'resolvedAssetClass'> & {
    instruments?: Array<Pick<AssetDiscovery['instruments'][number], 'ticker'>>
  },
  hlUniverse:
    | ReadonlyArray<Pick<HyperliquidUniverseAsset, 'name' | 'isDelisted'> | string>
    | ReadonlySet<string>,
): string | null {
  const activeCoins = new Map<string, string>()
  for (const item of hlUniverse) {
    if (typeof item === 'string') {
      if (item) activeCoins.set(item.toUpperCase(), item)
    } else if (!item.isDelisted && item.name) {
      activeCoins.set(item.name.toUpperCase(), item.name)
    }
  }

  if (activeCoins.size === 0) return null

  const candidates: string[] = []
  const pushCandidate = (value: string | null | undefined) => {
    if (!value) return
    const upper = value.trim().toUpperCase()
    if (!upper) return
    candidates.push(upper)
    const stripped = stripQuoteSuffix(upper)
    if (stripped && stripped !== upper) candidates.push(stripped)
  }

  pushCandidate(asset.symbol)
  if (asset.instruments) {
    for (const inst of asset.instruments) {
      pushCandidate(inst.ticker)
    }
  }
  pushCandidate(asset.slug)
  pushCandidate(asset.name)

  // Restrict direct matching for non-crypto assets unless explicitly mapped (e.g. XAU/Gold -> PAXG)
  const allowDirect =
    asset.resolvedAssetClass === 'crypto' || asset.resolvedAssetClass === 'commodities'

  for (const candidate of candidates) {
    const aliasTargets = KNOWN_ALIASES[candidate]
    if (aliasTargets) {
      for (const target of aliasTargets) {
        const hit = activeCoins.get(target.toUpperCase())
        if (hit) return hit
      }
    }
    if (allowDirect) {
      const exact = activeCoins.get(candidate)
      if (exact) return exact
      const kPrefixed = activeCoins.get(`K${candidate}`)
      if (kPrefixed) return kPrefixed
    }
  }

  return null
}

export interface HyperliquidOverlayResult {
  mode: 'live' | 'fallback'
  syncedAt: string
  markets: Record<string, HyperliquidMarketSnapshot>
  orderBooks: Record<string, HyperliquidL2Book>
  candles: Record<string, HyperliquidCandle[]>
  assetIdToCoin: Record<number, string>
  liveCoinsCount: number
  error?: string
}

/**
 * Fetches live Hyperliquid derivatives context, L2 order books for mapped assets,
 * and daily OHLCV candles (90 days) gracefully — never throws on network outage.
 */
export async function fetchHyperliquidLiveOverlay(
  assets: readonly AssetDiscovery[],
  options: HyperliquidFetchOptions & {
    maxOrderBooks?: number
    maxCandleCoins?: number
    candleCoins?: string[]
    candleLookbackDays?: number
    prefetchedMeta?: HyperliquidMetaAndAssetCtx | null
  } = {},
): Promise<HyperliquidOverlayResult> {
  const syncedAt = new Date().toISOString()
  try {
    const meta = options.prefetchedMeta ?? (await fetchMetaAndAssetCtxs(options))
    const assetIdToCoin: Record<number, string> = {}
    const mappedCoins: string[] = []

    for (const asset of assets) {
      const coin = mapCentaurAssetToHyperliquidCoin(asset, meta.universe)
      if (coin) {
        assetIdToCoin[asset.id] = coin
        if (!mappedCoins.includes(coin)) mappedCoins.push(coin)
      }
    }

    const priorityCoins = ['BTC', 'ETH', 'SOL', 'HYPE', 'AAVE', 'PAXG'].filter((c) =>
      Boolean(meta.markets[c]),
    )
    const prioritizedMapped = [
      ...priorityCoins,
      ...mappedCoins.filter((c) => !priorityCoins.includes(c)),
    ]

    const maxOrderBooks = options.maxOrderBooks ?? 12
    const booksToFetch = prioritizedMapped.slice(0, maxOrderBooks)

    const maxCandleCoins = options.maxCandleCoins ?? 16
    const candleCoins =
      options.candleCoins ?? prioritizedMapped.slice(0, maxCandleCoins)
    const lookbackDays = options.candleLookbackDays ?? 90
    const nowMs = Date.now()
    const startMs = nowMs - lookbackDays * 24 * 60 * 60 * 1000

    const [bookSettled, candleSettled] = await Promise.all([
      Promise.allSettled(booksToFetch.map((coin) => fetchL2Book(coin, options))),
      Promise.allSettled(
        candleCoins.map((coin) => fetchCandles(coin, '1d', startMs, nowMs, options)),
      ),
    ])

    const orderBooks: Record<string, HyperliquidL2Book> = {}
    bookSettled.forEach((res, idx) => {
      if (res.status === 'fulfilled') {
        orderBooks[booksToFetch[idx]] = res.value
      }
    })

    const candles: Record<string, HyperliquidCandle[]> = {}
    candleSettled.forEach((res, idx) => {
      if (res.status === 'fulfilled' && res.value.length > 0) {
        candles[candleCoins[idx]] = res.value
      }
    })

    return {
      mode: 'live',
      syncedAt: meta.syncedAt,
      markets: meta.markets,
      orderBooks,
      candles,
      assetIdToCoin,
      liveCoinsCount: Object.keys(meta.markets).length,
    }
  } catch (error: unknown) {
    return {
      mode: 'fallback',
      syncedAt,
      markets: {},
      orderBooks: {},
      candles: {},
      assetIdToCoin: {},
      liveCoinsCount: 0,
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
