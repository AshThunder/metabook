import {
  METABOOK_DISCLAIMER,
  estimateOrderBookSlippage,
  mapCentaurAssetToHyperliquidCoin,
  sanitizeSourceText,
  type AssetDiscovery,
  type HyperliquidL2Book,
  type HyperliquidMarketSnapshot,
  type MetabookDataset,
} from '@metabook/centaur-client'
import type { MetabookAnalysis, PortfolioLeg } from '@metabook/quant-engine'
import type {
  AdapterOptions,
  HyperliquidApproveBuilderFeePayload,
  HyperliquidOrderActionPayload,
  HyperliquidOrderLeg,
  HyperliquidRebalanceTicket,
  HyperliquidWireOrder,
  PaperExecutionState,
  PaperFillRecord,
  UnmappedTradFiLeg,
} from './types.js'

const DEFAULT_PORTFOLIO_USD = 100_000
const DEFAULT_BUILDER_ADDRESS = '0x000000000000000000000000000000000000b00b'
const DEFAULT_BUILDER_FEE_BPS = 5
const ETH_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/

/**
 * Canonical Hyperliquid mainnet perpetual asset indices for well-known coins.
 * Used as a deterministic fallback when full universe ordering is unavailable.
 */
const CANONICAL_HL_ASSET_INDICES: Record<string, number> = {
  BTC: 0,
  ETH: 1,
  ATOM: 2,
  MATIC: 3,
  DYDX: 4,
  SOL: 5,
  AVAX: 6,
  BNB: 7,
  APE: 8,
  OP: 9,
  LTC: 10,
  ARB: 11,
  DOGE: 12,
  INJ: 13,
  SUI: 14,
  kPEPE: 15,
  LINK: 18,
  XRP: 25,
  AAVE: 35,
  PAXG: 109,
  HYPE: 159,
}

const FALLBACK_HL_UNIVERSE = [
  'BTC',
  'ETH',
  'SOL',
  'HYPE',
  'AAVE',
  'PAXG',
  'DOGE',
  'SUI',
  'LINK',
  'ARB',
  'AVAX',
  'XRP',
  'kPEPE',
]

function roundDecimals(value: number, decimals: number): number {
  const factor = 10 ** Math.max(0, Math.min(8, decimals))
  return Math.round(value * factor) / factor
}

function formatWirePrice(px: number): string {
  if (!Number.isFinite(px) || px <= 0) return '0'
  if (px >= 10_000) return px.toFixed(1)
  if (px >= 100) return px.toFixed(2)
  if (px >= 1) return px.toFixed(4)
  return px.toFixed(6)
}

function formatWireSize(qty: number, szDecimals: number): string {
  const d = Math.max(0, Math.min(6, szDecimals))
  const rounded = roundDecimals(qty, d)
  return rounded.toFixed(d)
}

function normalizeBuilderAddress(raw?: string): string {
  const candidate = (raw ?? process.env.HYPERLIQUID_BUILDER_ADDRESS ?? '').trim()
  if (ETH_ADDRESS_RE.test(candidate)) {
    return candidate.toLowerCase()
  }
  return DEFAULT_BUILDER_ADDRESS
}

function normalizeBuilderFeeBps(raw?: number): number {
  const envVal = process.env.HYPERLIQUID_BUILDER_FEE_BPS
  const parsedEnv = envVal ? Number(envVal) : Number.NaN
  const candidate =
    typeof raw === 'number' && Number.isFinite(raw)
      ? raw
      : Number.isFinite(parsedEnv)
        ? parsedEnv
        : DEFAULT_BUILDER_FEE_BPS
  // Hyperliquid builder fee cap is 100 bps (1%) for perps; clamp cleanly to [0, 100]
  return roundDecimals(Math.min(100, Math.max(0, candidate)), 2)
}

function normalizePortfolioUsd(raw?: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return roundDecimals(Math.min(100_000_000, Math.max(100, raw)), 2)
  }
  return DEFAULT_PORTFOLIO_USD
}

function resolveHlAssetIndex(
  coin: string,
  markets: Record<string, HyperliquidMarketSnapshot>,
): number {
  if (coin in CANONICAL_HL_ASSET_INDICES) {
    return CANONICAL_HL_ASSET_INDICES[coin]!
  }
  const keys = Object.keys(markets)
  const idx = keys.indexOf(coin)
  if (idx >= 0) return idx
  // Deterministic hash fallback inside valid non-negative integer range
  let hash = 200
  for (let i = 0; i < coin.length; i++) {
    hash = (hash * 31 + coin.charCodeAt(i)) % 900
  }
  return 200 + hash
}

function buildDeterministicCloid(ticketNonce: number, orderIndex: number, coin: string): string {
  let acc = (ticketNonce ^ ((orderIndex + 1) * 0x9e3779b1)) >>> 0
  for (let i = 0; i < coin.length; i++) {
    acc = Math.imul(acc ^ coin.charCodeAt(i), 0x85ebca6b) >>> 0
  }
  const hi = acc.toString(16).padStart(8, '0')
  const lo = ((orderIndex + 1) * 0x10001).toString(16).padStart(8, '0')
  return `0x${hi}${lo}${'0'.repeat(16)}`
}

function resolveLegMarkPrice(
  leg: PortfolioLeg,
  market: HyperliquidMarketSnapshot | undefined,
  book: HyperliquidL2Book | undefined,
  dataset: MetabookDataset,
): number {
  if (market && market.markPx > 0) return market.markPx
  if (book && book.midPx !== null && book.midPx > 0) return book.midPx
  if (leg.currentPrice !== null && leg.currentPrice > 0) return leg.currentPrice
  const series = dataset.priceSeries[leg.assetId]
  const lastPt = series?.points[series.points.length - 1]
  if (lastPt && lastPt.close > 0) return lastPt.close
  return 100
}

function computeFallbackSlippageBps(
  notionalUsd: number,
  market: HyperliquidMarketSnapshot | undefined,
  configSlippageBps: number,
): number {
  const dayVol = market?.dayNotionalVolumeUsd ?? 0
  if (dayVol > 0) {
    // Square-root market-impact heuristic: base spread + impact proportional to sqrt(notional / ADV)
    const participation = notionalUsd / dayVol
    const impactBps = 2.5 + 120 * Math.sqrt(Math.max(0, participation))
    return roundDecimals(Math.min(75, Math.max(1.5, impactBps)), 2)
  }
  return roundDecimals(Math.max(2, configSlippageBps), 2)
}

function isStopOnValidSide(
  direction: 'long' | 'short',
  markPx: number,
  level: number | null,
): level is number {
  if (level === null || !Number.isFinite(level) || level <= 0 || markPx <= 0) return false
  return direction === 'long' ? level < markPx : level > markPx
}

function isTargetOnValidSide(
  direction: 'long' | 'short',
  markPx: number,
  level: number | null,
): level is number {
  if (level === null || !Number.isFinite(level) || level <= 0 || markPx <= 0) return false
  return direction === 'long' ? level > markPx : level < markPx
}

/**
 * Builds a complete Hyperliquid Perpetual Rebalance Ticket from Metabook's active
 * Black-Litterman + Factor-Hedged portfolio, including:
 * - Centaur-to-Hyperliquid perp mapping (`mapCentaurAssetToHyperliquidCoin`)
 * - Exact USD notional & coin quantity sizing (respecting `szDecimals`)
 * - Live L2 orderbook slippage estimation (`estimateOrderBookSlippage`) with clean fallback
 * - Auto-attached Centaur Thesis `wrongIfLevel` stops & `targetLevel` take-profit brackets
 * - Exact Hyperliquid Builder Code (`approveBuilderFee` + `order` with `builder: { b, f }`) JSON payloads
 */
export function buildHyperliquidRebalanceTicket(
  dataset: MetabookDataset,
  analysis: MetabookAnalysis,
  options: Pick<AdapterOptions, 'portfolioUsd' | 'builderAddress' | 'builderFeeBps'> = {},
): HyperliquidRebalanceTicket {
  const portfolioUsd = normalizePortfolioUsd(options.portfolioUsd)
  const builderAddress = normalizeBuilderAddress(options.builderAddress)
  const builderFeeBps = normalizeBuilderFeeBps(options.builderFeeBps)
  // Hyperliquid expresses builder fee `f` in tenths of a basis point (e.g. 5 bps -> 50)
  const builderFeeTenthsBps = Math.round(builderFeeBps * 10)
  const generatedAt = analysis.computedAt || dataset.provenance.centaurServerTime

  const parsedAnchorMs = Date.parse(generatedAt)
  const nonce = Number.isFinite(parsedAnchorMs) && parsedAnchorMs > 0 ? parsedAnchorMs : 1_797_422_400_000
  const ticketId = `hl-rebal-${analysis.superteam.activePod.slug}-${Math.round(portfolioUsd)}`

  const assetById = new Map<number, AssetDiscovery>()
  for (const asset of dataset.assets) {
    assetById.set(asset.id, asset)
  }

  const hlMarketKeys = Object.keys(dataset.hyperliquid.markets)
  const hlUniverse =
    hlMarketKeys.length > 0
      ? hlMarketKeys
      : Array.from(
          new Set([
            ...Object.values(dataset.hyperliquid.assetIdToCoin),
            ...FALLBACK_HL_UNIVERSE,
          ]),
        )

  const legs: HyperliquidOrderLeg[] = []
  const unmappedTradFiLegs: UnmappedTradFiLeg[] = []

  for (const leg of analysis.portfolio.legs) {
    if (!Number.isFinite(leg.weight) || Math.abs(leg.weight) < 1e-4) continue

    const asset = assetById.get(leg.assetId)
    const mappedCoin =
      (asset ? mapCentaurAssetToHyperliquidCoin(asset, hlUniverse) : null) ??
      dataset.hyperliquid.assetIdToCoin[leg.assetId] ??
      leg.hlCoin

    const notionalUsd = roundDecimals(Math.abs(leg.weight) * portfolioUsd, 2)

    if (!mappedCoin) {
      unmappedTradFiLegs.push({
        assetId: leg.assetId,
        symbol: leg.symbol,
        name: leg.name,
        assetClass: leg.assetClass,
        direction: leg.direction,
        weight: roundDecimals(leg.weight, 4),
        notionalUsd,
        reason: `Asset class '${leg.assetClass}' (${leg.symbol}) has no active Hyperliquid perpetual listing; route via TradFi/QuantConnect sleeve.`,
      })
      continue
    }

    const market = dataset.hyperliquid.markets[mappedCoin]
    const book = dataset.hyperliquid.orderBooks[mappedCoin]
    const markPx = resolveLegMarkPrice(leg, market, book, dataset)
    const szDecimals = market?.szDecimals ?? (markPx >= 10_000 ? 4 : markPx >= 100 ? 3 : 2)
    const side: 'buy' | 'sell' = leg.direction === 'long' ? 'buy' : 'sell'

    let estimatedSlippageBps: number
    let estimatedExecutionPx: number
    let slippageSource: 'live_l2_book' | 'fallback_estimate'
    let insufficientDepth = false
    let levelsConsumed = 0

    if (book && ((side === 'buy' && book.asks.length > 0) || (side === 'sell' && book.bids.length > 0))) {
      const slip = estimateOrderBookSlippage(book, side, notionalUsd)
      estimatedSlippageBps = roundDecimals(slip.slippageBps, 2)
      estimatedExecutionPx = slip.avgExecutionPx > 0 ? slip.avgExecutionPx : markPx
      slippageSource = 'live_l2_book'
      insufficientDepth = slip.insufficientDepth
      levelsConsumed = slip.levelsConsumed
    } else {
      estimatedSlippageBps = computeFallbackSlippageBps(
        notionalUsd,
        market,
        analysis.config.slippageBps,
      )
      const slipMult = estimatedSlippageBps / 10_000
      estimatedExecutionPx =
        side === 'buy' ? markPx * (1 + slipMult) : markPx * (1 - slipMult)
      slippageSource = 'fallback_estimate'
    }

    const quantity = roundDecimals(notionalUsd / markPx, szDecimals)
    if (quantity <= 0) continue

    // Protective IOC limit buffer: estimated slippage + 25 bps execution cushion
    const limitBuffer = Math.max(0.0025, (estimatedSlippageBps + 25) / 10_000)
    const limitPx =
      side === 'buy' ? markPx * (1 + limitBuffer) : markPx * (1 - limitBuffer)

    const validStopPx = isStopOnValidSide(leg.direction, markPx, leg.wrongIfLevel)
      ? leg.wrongIfLevel
      : null
    const validTargetPx = isTargetOnValidSide(leg.direction, markPx, leg.targetLevel)
      ? leg.targetLevel
      : null

    const stopDistancePct =
      validStopPx !== null
        ? roundDecimals((Math.abs(markPx - validStopPx) / markPx) * 100, 2)
        : leg.stopDistancePct !== null
          ? roundDecimals(Math.abs(leg.stopDistancePct), 2)
          : null
    const targetUpsidePct =
      validTargetPx !== null
        ? roundDecimals((Math.abs(validTargetPx - markPx) / markPx) * 100, 2)
        : leg.targetUpsidePct

    legs.push({
      assetId: leg.assetId,
      symbol: leg.symbol,
      coin: mappedCoin,
      hlAssetIndex: resolveHlAssetIndex(mappedCoin, dataset.hyperliquid.markets),
      direction: leg.direction,
      side,
      isFactorHedge: leg.isFactorHedge,
      targetWeight: roundDecimals(leg.weight, 4),
      notionalUsd,
      quantity,
      szDecimals,
      markPx: roundDecimals(markPx, markPx >= 100 ? 2 : 4),
      limitPx: roundDecimals(limitPx, limitPx >= 100 ? 2 : 4),
      estimatedExecutionPx: roundDecimals(
        estimatedExecutionPx,
        estimatedExecutionPx >= 100 ? 2 : 4,
      ),
      estimatedSlippageBps,
      slippageSource,
      insufficientDepth,
      levelsConsumed,
      fundingAnnualizedPct:
        market !== undefined ? roundDecimals(market.fundingAnnualizedPct, 2) : null,
      crowdingQuadrant: leg.crowdingQuadrant,
      wrongIfLevel: leg.wrongIfLevel,
      stopLossPx: validStopPx,
      stopDistancePct,
      targetLevel: leg.targetLevel,
      takeProfitPx: validTargetPx,
      targetUpsidePct,
      linkedThesisId: leg.linkedThesisId,
      linkedThesisTitle: leg.linkedThesisTitle
        ? sanitizeSourceText(leg.linkedThesisTitle)
        : null,
    })
  }

  // Sort deterministically: alpha legs by notional descending, factor hedges at the end
  legs.sort((a, b) => {
    if (a.isFactorHedge !== b.isFactorHedge) return a.isFactorHedge ? 1 : -1
    return b.notionalUsd - a.notionalUsd || a.coin.localeCompare(b.coin)
  })

  const totalMappedNotionalUsd = roundDecimals(
    legs.reduce((sum, l) => sum + l.notionalUsd, 0),
    2,
  )
  const netSignedNotionalUsd = legs.reduce(
    (sum, l) => sum + (l.direction === 'long' ? l.notionalUsd : -l.notionalUsd),
    0,
  )
  const mappedGrossExposurePct = roundDecimals((totalMappedNotionalUsd / portfolioUsd) * 100, 2)
  const mappedNetExposurePct = roundDecimals((netSignedNotionalUsd / portfolioUsd) * 100, 2)

  const estimatedTotalSlippageUsd = roundDecimals(
    legs.reduce((sum, l) => sum + (l.notionalUsd * l.estimatedSlippageBps) / 10_000, 0),
    2,
  )
  const estimatedWeightedSlippageBps =
    totalMappedNotionalUsd > 0
      ? roundDecimals((estimatedTotalSlippageUsd / totalMappedNotionalUsd) * 10_000, 2)
      : 0
  const estimatedBuilderFeeUsd = roundDecimals(
    (totalMappedNotionalUsd * builderFeeBps) / 10_000,
    2,
  )

  const approveBuilderFeePayload: HyperliquidApproveBuilderFeePayload = {
    type: 'approveBuilderFee',
    hyperliquidChain: 'Mainnet',
    signatureChainId: '0xa4b1',
    maxFeeRate: `${(builderFeeBps / 100).toFixed(4)}%`,
    builder: builderAddress,
    nonce,
  }

  const entryWireOrders: HyperliquidWireOrder[] = legs.map((leg, idx) => ({
    a: leg.hlAssetIndex,
    b: leg.side === 'buy',
    p: formatWirePrice(leg.limitPx),
    s: formatWireSize(leg.quantity, leg.szDecimals),
    r: false,
    t: { limit: { tif: 'Ioc' } },
    c: buildDeterministicCloid(nonce, idx, leg.coin),
  }))

  const orderActionPayload: HyperliquidOrderActionPayload = {
    type: 'order',
    orders: entryWireOrders,
    grouping: 'na',
    builder: {
      b: builderAddress,
      f: builderFeeTenthsBps,
    },
  }

  const bracketWireOrders: HyperliquidWireOrder[] = []
  legs.forEach((leg, idx) => {
    const closeIsBuy = leg.direction === 'short'
    if (leg.stopLossPx !== null) {
      bracketWireOrders.push({
        a: leg.hlAssetIndex,
        b: closeIsBuy,
        p: formatWirePrice(leg.stopLossPx),
        s: formatWireSize(leg.quantity, leg.szDecimals),
        r: true,
        t: {
          trigger: {
            isMarket: true,
            triggerPx: formatWirePrice(leg.stopLossPx),
            tpsl: 'sl',
          },
        },
        c: buildDeterministicCloid(nonce + 1000, idx * 2, `${leg.coin}SL`),
      })
    }
    if (leg.takeProfitPx !== null) {
      bracketWireOrders.push({
        a: leg.hlAssetIndex,
        b: closeIsBuy,
        p: formatWirePrice(leg.takeProfitPx),
        s: formatWireSize(leg.quantity, leg.szDecimals),
        r: true,
        t: {
          trigger: {
            isMarket: false,
            triggerPx: formatWirePrice(leg.takeProfitPx),
            tpsl: 'tp',
          },
        },
        c: buildDeterministicCloid(nonce + 2000, idx * 2 + 1, `${leg.coin}TP`),
      })
    }
  })

  const bracketOrdersPayload: HyperliquidOrderActionPayload | null =
    bracketWireOrders.length > 0
      ? {
          type: 'order',
          orders: bracketWireOrders,
          grouping: 'positionTpsl',
          builder: {
            b: builderAddress,
            f: builderFeeTenthsBps,
          },
        }
      : null

  return {
    ticketId,
    generatedAt,
    portfolioUsd,
    totalMappedNotionalUsd,
    mappedGrossExposurePct,
    mappedNetExposurePct,
    legs,
    unmappedTradFiLegs,
    estimatedWeightedSlippageBps,
    estimatedTotalSlippageUsd,
    estimatedBuilderFeeUsd,
    builderAddress,
    builderFeeBps,
    builderFeeTenthsBps,
    approveBuilderFeePayload,
    orderActionPayload,
    bracketOrdersPayload,
    hyperliquidMode: dataset.provenance.hyperliquidMode,
    centaurMode: dataset.provenance.centaurMode,
    disclaimer: METABOOK_DISCLAIMER,
  }
}

/**
 * Deterministically simulates local paper-ledger execution of a Hyperliquid
 * Rebalance Ticket using its estimated L2 VWAP fill prices, slippage, and
 * Hyperliquid Builder Code fee — zero live orders sent.
 */
export function simulatePaperExecution(
  ticket: HyperliquidRebalanceTicket,
): PaperExecutionState {
  const fills: PaperFillRecord[] = ticket.legs.map((leg, idx) => {
    const slippageCostUsd = roundDecimals(
      (leg.notionalUsd * leg.estimatedSlippageBps) / 10_000,
      2,
    )
    const builderFeeUsd = roundDecimals(
      (leg.notionalUsd * ticket.builderFeeBps) / 10_000,
      2,
    )

    return {
      orderIndex: idx,
      coin: leg.coin,
      symbol: leg.symbol,
      side: leg.side,
      direction: leg.direction,
      isFactorHedge: leg.isFactorHedge,
      quantity: leg.quantity,
      markPx: leg.markPx,
      fillPx: leg.estimatedExecutionPx,
      notionalUsd: leg.notionalUsd,
      slippageBps: leg.estimatedSlippageBps,
      slippageCostUsd,
      builderFeeUsd,
      stopLossPx: leg.stopLossPx,
      takeProfitPx: leg.takeProfitPx,
      status: 'filled',
    }
  })

  const totalNotionalFilledUsd = roundDecimals(
    fills.reduce((sum, f) => sum + f.notionalUsd, 0),
    2,
  )
  const totalSlippageCostUsd = roundDecimals(
    fills.reduce((sum, f) => sum + f.slippageCostUsd, 0),
    2,
  )
  const totalBuilderFeeUsd = roundDecimals(
    fills.reduce((sum, f) => sum + f.builderFeeUsd, 0),
    2,
  )
  const totalExecutionCostUsd = roundDecimals(
    totalSlippageCostUsd + totalBuilderFeeUsd,
    2,
  )
  const endingEquityUsd = roundDecimals(
    ticket.portfolioUsd - totalExecutionCostUsd,
    2,
  )
  // Conservative 3x initial margin estimate for perp basket
  const usedMarginEstimateUsd = roundDecimals(totalNotionalFilledUsd / 3, 2)
  const freeMarginEstimateUsd = roundDecimals(
    Math.max(0, endingEquityUsd - usedMarginEstimateUsd),
    2,
  )
  const grossLeverage =
    ticket.portfolioUsd > 0
      ? roundDecimals(totalNotionalFilledUsd / ticket.portfolioUsd, 3)
      : 0
  const netExposureUsd = roundDecimals(
    fills.reduce(
      (sum, f) => sum + (f.direction === 'long' ? f.notionalUsd : -f.notionalUsd),
      0,
    ),
    2,
  )
  const activeStopsCount = fills.filter((f) => f.stopLossPx !== null).length
  const activeTargetsCount = fills.filter((f) => f.takeProfitPx !== null).length

  return {
    executionId: `paper-${ticket.ticketId}`,
    ticketId: ticket.ticketId,
    executedAt: ticket.generatedAt,
    mode: 'paper_simulated',
    startingEquityUsd: ticket.portfolioUsd,
    endingEquityUsd,
    totalNotionalFilledUsd,
    totalSlippageCostUsd,
    totalBuilderFeeUsd,
    totalExecutionCostUsd,
    usedMarginEstimateUsd,
    freeMarginEstimateUsd,
    grossLeverage,
    netExposureUsd,
    activeStopsCount,
    activeTargetsCount,
    fills,
    disclaimer: ticket.disclaimer,
  }
}
