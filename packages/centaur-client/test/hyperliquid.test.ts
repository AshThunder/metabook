import { describe, expect, it, vi } from 'vitest'
import {
  estimateOrderBookSlippage,
  fetchCandles,
  fetchHyperliquidLiveOverlay,
  fetchL2Book,
  fetchMetaAndAssetCtxs,
  mapCentaurAssetToHyperliquidCoin,
} from '../src/hyperliquid.js'
import type { AssetDiscovery, HyperliquidL2Book } from '../src/types.js'

describe('Hyperliquid /info client, slippage simulator, and asset mapper', () => {
  it('parses metaAndAssetCtxs into annualized funding, OI USD, and 24h change', async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify([
          {
            universe: [
              { name: 'BTC', szDecimals: 5, maxLeverage: 40 },
              { name: 'DELISTED', szDecimals: 2, maxLeverage: 5, isDelisted: true },
            ],
          },
          [
            {
              funding: '0.0000125',
              openInterest: '10000',
              prevDayPx: '90000',
              dayNtlVlm: '1500000000',
              premium: '0.0002',
              oraclePx: '94500',
              markPx: '94500',
              midPx: '94505',
              impactPxs: ['94490', '94510'],
            },
            {
              funding: '0',
              openInterest: '0',
              prevDayPx: '1',
              dayNtlVlm: '0',
              premium: '0',
              oraclePx: '1',
              markPx: '1',
              midPx: '1',
              impactPxs: null,
            },
          ],
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    )

    const result = await fetchMetaAndAssetCtxs({ fetcher: fetcher as unknown as typeof fetch })
    expect(result.markets.BTC).toBeDefined()
    expect(result.markets.DELISTED).toBeUndefined()
    expect(result.markets.BTC.markPx).toBe(94_500)
    expect(result.markets.BTC.change24hPct).toBeCloseTo(5.0, 4)
    expect(result.markets.BTC.fundingAnnualizedPct).toBeCloseTo(0.0000125 * 24 * 365 * 100, 4)
    expect(result.markets.BTC.openInterestUsd).toBe(945_000_000)
  })

  it('parses l2Book and computes deterministic multi-level slippage for buys and sells', async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify({
          coin: 'SOL',
          time: 1765886400000,
          levels: [
            [
              { px: '199.9', sz: '250', n: 4 }, // $49,975
              { px: '199.5', sz: '500', n: 8 }, // $99,750
            ],
            [
              { px: '200.1', sz: '250', n: 5 }, // $50,025
              { px: '200.5', sz: '500', n: 9 }, // $100,250
            ],
          ],
        }),
        { status: 200 },
      ),
    )

    const book = await fetchL2Book('SOL', { fetcher: fetcher as unknown as typeof fetch })
    expect(book.midPx).toBeCloseTo(200.0, 6)
    expect(book.spreadBps).toBeCloseTo(10.0, 4)

    // Small buy fills entirely at top ask (200.1 vs mid 200.0 => 5 bps)
    const smallBuy = estimateOrderBookSlippage(book, 'buy', 10_000)
    expect(smallBuy.levelsConsumed).toBe(1)
    expect(smallBuy.avgExecutionPx).toBeCloseTo(200.1, 4)
    expect(smallBuy.slippageBps).toBeCloseTo(5.0, 2)
    expect(smallBuy.insufficientDepth).toBe(false)

    // Larger buy walks both ask levels (higher slippage than small buy)
    const largeBuy = estimateOrderBookSlippage(book, 'buy', 120_000)
    expect(largeBuy.levelsConsumed).toBe(2)
    expect(largeBuy.slippageBps).toBeGreaterThan(smallBuy.slippageBps)
    expect(largeBuy.filledPct).toBeCloseTo(100, 4)
    expect(largeBuy.insufficientDepth).toBe(false)

    // Huge sell exceeds book depth cleanly
    const hugeSell = estimateOrderBookSlippage(book, 'sell', 500_000)
    expect(hugeSell.insufficientDepth).toBe(true)
    expect(hugeSell.filledPct).toBeLessThan(100)
    expect(hugeSell.slippageBps).toBeGreaterThan(0)

    // Zero notional edge case
    const zeroOrder = estimateOrderBookSlippage(book, 'buy', 0)
    expect(zeroOrder.slippageBps).toBe(0)
    expect(zeroOrder.filledPct).toBe(100)
  })

  it('handles unsorted input books gracefully in estimateOrderBookSlippage', () => {
    const unsortedBook: HyperliquidL2Book = {
      coin: 'BTC',
      time: 1,
      bids: [
        { px: 99_000, sz: 1, n: 1 },
        { px: 99_900, sz: 1, n: 1 },
      ],
      asks: [
        { px: 101_000, sz: 1, n: 1 },
        { px: 100_100, sz: 1, n: 1 },
      ],
      midPx: 100_000,
      spreadBps: 20,
      bidDepthUsd: 198_900,
      askDepthUsd: 201_100,
    }
    const est = estimateOrderBookSlippage(unsortedBook, 'buy', 50_000)
    expect(est.avgExecutionPx).toBeCloseTo(100_100, 4)
    expect(est.slippageBps).toBeCloseTo(10, 2)
  })

  it('parses candleSnapshot chronologically', async () => {
    const fetcher = vi.fn(async () =>
      new Response(
        JSON.stringify([
          { t: 2000, T: 2999, s: 'BTC', i: '1d', o: '101', c: '105', h: '106', l: '100', v: '12', n: 5 },
          { t: 1000, T: 1999, s: 'BTC', i: '1d', o: '99', c: '101', h: '102', l: '98', v: '10', n: 4 },
        ]),
        { status: 200 },
      ),
    )

    const candles = await fetchCandles('BTC', '1d', 0, 5000, {
      fetcher: fetcher as unknown as typeof fetch,
    })
    expect(candles).toHaveLength(2)
    expect(candles[0].t).toBe(1000)
    expect(candles[1].c).toBe(105)
  })

  it('maps Centaur crypto & gold assets to Hyperliquid coins while excluding traditional equities/FX', () => {
    const universe = ['BTC', 'ETH', 'SOL', 'HYPE', 'AAVE', 'PAXG', 'kPEPE', 'DOGE', 'SUI', 'LINK', 'ARB', 'AVAX', 'ZEC', 'XRP'].map(
      (name) => ({ name, isDelisted: false }),
    )

    const mkAsset = (
      symbol: string,
      name: string,
      slug: string,
      resolvedAssetClass: AssetDiscovery['resolvedAssetClass'],
    ) => ({ symbol, name, slug, resolvedAssetClass, instruments: [] })

    expect(mapCentaurAssetToHyperliquidCoin(mkAsset('BTC', 'Bitcoin', 'bitcoin', 'crypto'), universe)).toBe('BTC')
    expect(mapCentaurAssetToHyperliquidCoin(mkAsset('BTCUSDT', 'Bitcoin', 'bitcoin', 'crypto'), universe)).toBe('BTC')
    expect(mapCentaurAssetToHyperliquidCoin(mkAsset('WBTC', 'Wrapped Bitcoin', 'wbtc', 'crypto'), universe)).toBe('BTC')
    expect(mapCentaurAssetToHyperliquidCoin(mkAsset('HYPE', 'Hyperliquid', 'hyperliquid', 'crypto'), universe)).toBe('HYPE')
    expect(mapCentaurAssetToHyperliquidCoin(mkAsset('PEPE', 'Pepe', 'pepe', 'crypto'), universe)).toBe('kPEPE')
    expect(mapCentaurAssetToHyperliquidCoin(mkAsset('XAU', 'Gold Spot', 'gold', 'commodities'), universe)).toBe('PAXG')
    expect(mapCentaurAssetToHyperliquidCoin(mkAsset('NVDA', 'NVIDIA', 'nvidia', 'stocks'), universe)).toBeNull()
    expect(mapCentaurAssetToHyperliquidCoin(mkAsset('SPY', 'S&P 500', 'sp-500', 'indices'), universe)).toBeNull()
    expect(mapCentaurAssetToHyperliquidCoin(mkAsset('USDJPY', 'USD/JPY', 'usdjpy', 'fx'), universe)).toBeNull()
  })

  it('gracefully falls back without throwing when Hyperliquid network is unreachable', async () => {
    const failingFetcher = vi.fn(async () => {
      throw new Error('ECONNREFUSED')
    })

    const overlay = await fetchHyperliquidLiveOverlay([], {
      fetcher: failingFetcher as unknown as typeof fetch,
    })
    expect(overlay.mode).toBe('fallback')
    expect(overlay.liveCoinsCount).toBe(0)
    expect(overlay.error).toContain('ECONNREFUSED')
  })

  it('maps Set universe and child instrument tickers cleanly', () => {
    const universeSet = new Set(['BTC', 'PAXG', 'ETH'])
    expect(
      mapCentaurAssetToHyperliquidCoin(
        {
          symbol: 'GOLD_SPOT',
          name: 'Precious Metal',
          slug: 'metal',
          resolvedAssetClass: 'commodities',
          instruments: [{ ticker: 'XAUUSD' }],
        },
        universeSet,
      ),
    ).toBe('PAXG')
    expect(
      mapCentaurAssetToHyperliquidCoin(
        { symbol: 'BTC', name: 'Bitcoin', slug: 'bitcoin', resolvedAssetClass: 'crypto' },
        new Set(),
      ),
    ).toBeNull()
  })

  it('throws descriptive error when Hyperliquid /info returns non-200 status', async () => {
    const badFetcher = vi.fn(async () => new Response('upstream error', { status: 503 }))
    await expect(
      fetchMetaAndAssetCtxs({ fetcher: badFetcher as unknown as typeof fetch }),
    ).rejects.toThrow('HTTP 503')
  })
})
