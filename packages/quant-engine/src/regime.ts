import type { AssetPricePoint, MetabookDataset } from '@metabook/centaur-client'
import { mean, round, sampleStdDev } from './math.js'
import type {
  MarketRegime,
  MarketRegimeSnapshot,
  RegimeTimelinePoint,
} from './types.js'

const REGIME_LABELS: Record<MarketRegime, string> = {
  trending_bull: 'Trending Bull',
  trending_bear: 'Trending Bear',
  high_vol_chop: 'High-Vol Chop',
  low_vol_range: 'Low-Vol Range',
}

interface DailyBar {
  date: string
  timestampMs: number
  close: number
}

function toIsoDate(timestampMs: number): string {
  return new Date(timestampMs).toISOString().slice(0, 10)
}

function extractBtcDailySeries(dataset: MetabookDataset): {
  bars: DailyBar[]
  dataSource: 'hyperliquid_candles' | 'dataset_price_series' | 'fallback'
} {
  // 1. Prefer live Hyperliquid BTC daily candles when >= 20 bars available
  const hlBtcCandles = dataset.hyperliquid.candles['BTC']
  if (Array.isArray(hlBtcCandles) && hlBtcCandles.length >= 20) {
    const bars = hlBtcCandles
      .filter((c) => Number.isFinite(c.c) && c.c > 0 && Number.isFinite(c.t))
      .map((c) => ({
        date: toIsoDate(c.t),
        timestampMs: c.t,
        close: c.c,
      }))
      .sort((a, b) => a.timestampMs - b.timestampMs)
    if (bars.length >= 20) {
      return { bars, dataSource: 'hyperliquid_candles' }
    }
  }

  // 2. Fall back to dataset priceSeries matching BTC
  const btcAsset = dataset.assets.find(
    (a) =>
      a.symbol.toUpperCase() === 'BTC' ||
      a.symbol.toUpperCase() === 'BTCUSDT' ||
      a.slug?.toLowerCase() === 'bitcoin',
  )
  const seriesCandidate =
    (btcAsset ? dataset.priceSeries[btcAsset.id] : undefined) ??
    Object.values(dataset.priceSeries).find(
      (s) => s.symbol.toUpperCase() === 'BTC',
    ) ??
    Object.values(dataset.priceSeries).sort(
      (a, b) => b.points.length - a.points.length,
    )[0]

  if (seriesCandidate && seriesCandidate.points.length >= 5) {
    const bars = seriesCandidate.points
      .filter((p: AssetPricePoint) => Number.isFinite(p.close) && p.close > 0)
      .map((p: AssetPricePoint) => ({
        date: p.date.slice(0, 10),
        timestampMs: p.timestampMs,
        close: p.close,
      }))
      .sort((a, b) => a.timestampMs - b.timestampMs)

    if (bars.length >= 5) {
      return {
        bars,
        dataSource:
          seriesCandidate.source === 'hyperliquid_live'
            ? 'hyperliquid_candles'
            : 'dataset_price_series',
      }
    }
  }

  return { bars: [], dataSource: 'fallback' }
}

function extractLatestPrice(dataset: MetabookDataset, symbol: string): number | null {
  const upper = symbol.toUpperCase()
  const hlMarket = dataset.hyperliquid.markets[upper]
  if (hlMarket && Number.isFinite(hlMarket.markPx) && hlMarket.markPx > 0) {
    return hlMarket.markPx
  }
  const hlCandles = dataset.hyperliquid.candles[upper]
  if (Array.isArray(hlCandles) && hlCandles.length > 0) {
    const last = hlCandles[hlCandles.length - 1]
    if (last && Number.isFinite(last.c) && last.c > 0) return last.c
  }
  const asset = dataset.assets.find((a) => a.symbol.toUpperCase() === upper)
  const series =
    (asset ? dataset.priceSeries[asset.id] : undefined) ??
    Object.values(dataset.priceSeries).find(
      (s) => s.symbol.toUpperCase() === upper,
    )
  if (series && series.points.length > 0) {
    const last = series.points[series.points.length - 1]
    if (last && Number.isFinite(last.close) && last.close > 0) return last.close
  }
  return null
}

function classifyBarRegime(
  realizedVol30dPct: number,
  trend20dPct: number,
  smaSpreadPct: number,
): MarketRegime {
  if (trend20dPct >= 6 && (smaSpreadPct >= 1.2 || trend20dPct >= 10)) {
    return 'trending_bull'
  }
  if (trend20dPct <= -6 && (smaSpreadPct <= -1.2 || trend20dPct <= -10)) {
    return 'trending_bear'
  }
  if (realizedVol30dPct >= 55) {
    return 'high_vol_chop'
  }
  return 'low_vol_range'
}

export function getRegimeLabel(regime: MarketRegime): string {
  return REGIME_LABELS[regime]
}

/**
 * Classifies current and historical daily market regimes from live Hyperliquid BTC candles
 * (or dataset price series fallback) using 30d annualized realized volatility, 20d return slope,
 * and 14d/35d moving-average spread.
 */
export function classifyMarketRegime(
  dataset: MetabookDataset,
): MarketRegimeSnapshot {
  const { bars, dataSource } = extractBtcDailySeries(dataset)
  const btcPrice = extractLatestPrice(dataset, 'BTC')
  const ethPrice = extractLatestPrice(dataset, 'ETH')

  if (bars.length < 5) {
    const fallbackDate = dataset.provenance.centaurServerTime.slice(0, 10)
    return {
      current: 'low_vol_range',
      label: REGIME_LABELS.low_vol_range,
      realizedVol30dPct: 42,
      trend20dPct: 0,
      smaSpreadPct: 0,
      btcPrice,
      ethPrice,
      dataSource: 'fallback',
      asOfDate: fallbackDate,
      rationale:
        'Insufficient daily candle history (<5 bars); defaulting to neutral Low-Vol Range regime.',
      timeline: [],
    }
  }

  // Precompute simple daily returns
  const dailyReturns: number[] = new Array<number>(bars.length).fill(0)
  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1]!.close
    const curr = bars[i]!.close
    dailyReturns[i] = prev > 0 ? (curr - prev) / prev : 0
  }

  const timeline: RegimeTimelinePoint[] = []

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!

    // Trailing 30d realized annualized volatility (crypto 365d convention)
    const volStart = Math.max(1, i - 29)
    const volSlice = i >= 2 ? dailyReturns.slice(volStart, i + 1) : []
    const realizedVol30dPct =
      volSlice.length >= 2 ? sampleStdDev(volSlice) * Math.sqrt(365) * 100 : 40

    // 20d trend return
    const lookbackIdx = Math.max(0, i - 20)
    const baseClose = bars[lookbackIdx]!.close
    const trend20dPct =
      baseClose > 0 ? ((bar.close - baseClose) / baseClose) * 100 : 0

    // 14d vs 35d SMA spread
    const fastStart = Math.max(0, i - 13)
    const slowStart = Math.max(0, i - 34)
    const fastSma = mean(bars.slice(fastStart, i + 1).map((b) => b.close))
    const slowSma = mean(bars.slice(slowStart, i + 1).map((b) => b.close))
    const smaSpreadPct = slowSma > 0 ? ((fastSma - slowSma) / slowSma) * 100 : 0

    const regime = classifyBarRegime(realizedVol30dPct, trend20dPct, smaSpreadPct)

    timeline.push({
      date: bar.date,
      timestampMs: bar.timestampMs,
      btcClose: round(bar.close, 2),
      realizedVol30dPct: round(realizedVol30dPct, 2),
      trend20dPct: round(trend20dPct, 2),
      smaSpreadPct: round(smaSpreadPct, 2),
      regime,
    })
  }

  const latest = timeline[timeline.length - 1]!
  const rationale =
    latest.regime === 'trending_bull'
      ? `BTC 20d trend +${latest.trend20dPct.toFixed(1)}% with positive 14d/35d SMA spread (+${latest.smaSpreadPct.toFixed(1)}%) and ${latest.realizedVol30dPct.toFixed(1)}% annualized vol.`
      : latest.regime === 'trending_bear'
        ? `BTC 20d trend ${latest.trend20dPct.toFixed(1)}% with negative 14d/35d SMA spread (${latest.smaSpreadPct.toFixed(1)}%) and ${latest.realizedVol30dPct.toFixed(1)}% annualized vol.`
        : latest.regime === 'high_vol_chop'
          ? `Elevated 30d annualized vol (${latest.realizedVol30dPct.toFixed(1)}% >= 55%) without directional breakout (20d ${latest.trend20dPct >= 0 ? '+' : ''}${latest.trend20dPct.toFixed(1)}%).`
          : `Contained 30d annualized vol (${latest.realizedVol30dPct.toFixed(1)}% < 55%) and range-bound 20d slope (${latest.trend20dPct >= 0 ? '+' : ''}${latest.trend20dPct.toFixed(1)}%).`

  return {
    current: latest.regime,
    label: REGIME_LABELS[latest.regime],
    realizedVol30dPct: latest.realizedVol30dPct,
    trend20dPct: latest.trend20dPct,
    smaSpreadPct: latest.smaSpreadPct,
    btcPrice: btcPrice ?? latest.btcClose,
    ethPrice,
    dataSource,
    asOfDate: latest.date,
    rationale,
    timeline,
  }
}

/**
 * Looks up the active market regime at a given ISO timestamp using binary search
 * over the regime timeline (zero lookahead: never peeks ahead of timestampMs).
 */
export function lookupRegimeAtTimestamp(
  timeline: readonly RegimeTimelinePoint[],
  isoTimestamp: string,
  fallbackRegime: MarketRegime = 'low_vol_range',
): MarketRegime {
  if (timeline.length === 0) return fallbackRegime
  const targetMs = Date.parse(isoTimestamp)
  if (!Number.isFinite(targetMs)) return fallbackRegime

  if (targetMs <= timeline[0]!.timestampMs) return timeline[0]!.regime
  const lastIdx = timeline.length - 1
  if (targetMs >= timeline[lastIdx]!.timestampMs) return timeline[lastIdx]!.regime

  let lo = 0
  let hi = lastIdx
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const midMs = timeline[mid]!.timestampMs
    if (midMs === targetMs) return timeline[mid]!.regime
    if (midMs < targetMs) {
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }

  return timeline[Math.max(0, hi)]!.regime
}
