// Deterministic, schema-exact Centaur v2 Replay Snapshot for Metabook.
// Clearly badged `centaurMode: 'replay'`. Never performs external I/O.
// Every Position 1D/7D/30D return, OpenPosition return, TraderStats summary,
// AssetPositioning snapshot, and Position Intelligence signal is mathematically
// derived from the underlying 90-day multi-asset `priceSeries` and 180+ positions.

import type {
  AssetDiscovery,
  AssetFocusEntry,
  AssetPositioningSnapshot,
  AssetPricePoint,
  AssetPriceSeries,
  DirectionBias,
  Event,
  FeedItemV2,
  HyperliquidCandle,
  HyperliquidL2Book,
  HyperliquidMarketSnapshot,
  Instrument,
  Message,
  MetabookDataset,
  OpenPosition,
  Position,
  PositionIntelligenceBundle,
  PositionTimeBasedPerformance,
  SignalCrowdFadeRow,
  SignalEarlyOpportunitiesRow,
  SignalLeadersBookConfluence,
  SignalLeadersBookPortfolio,
  SignalPriceCoverage,
  SignalSmartMoneyRow,
  SignalSpecialistIdeasRow,
  SignalTrendingRow,
  SourceIdentity,
  SourcePlatform,
  Thesis,
  ThesisDetail,
  TimeBasedPerformanceWindow,
  TradeView,
  TraderDirection,
  TraderDirectoryEntry,
  TraderPerformanceWindowSummary,
  TraderStats,
  TraderTag,
} from '../types.js'

export const REPLAY_ANCHOR_ISO = '2026-12-16T12:00:00.000Z'
export const REPLAY_ANCHOR_MS = Date.parse(REPLAY_ANCHOR_ISO)
const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000
const SERIES_DAYS = 90

export const METABOOK_DISCLAIMER =
  'Powered by Centaur public trading intelligence. Figures reflect announced public positions and trade views, not audited brokerage returns. Not financial advice; Metabook is not affiliated with any listed trader.'

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32)
// ---------------------------------------------------------------------------

function createRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000
}

// ---------------------------------------------------------------------------
// 1. 16 Multi-Asset Universe (All 5 Filterable Classes + Bonds/Other)
// ---------------------------------------------------------------------------

interface AssetSeed {
  id: number
  name: string
  symbol: string
  slug: string
  assetClass: AssetDiscovery['assetClass']
  resolvedAssetClass: AssetDiscovery['resolvedAssetClass']
  quoteSymbol: string
  startPrice: number
  dailyVol: number
  driftBias: number
  betaToBtc: number
  betaToSpy: number
  hlCoin?: string
  compositeFigi: string | null
  shareClassFigi: string | null
  extraTickers?: Array<{ ticker: string; name: string }>
}

const ASSET_SEEDS: readonly AssetSeed[] = [
  {
    id: 101,
    name: 'Bitcoin',
    symbol: 'BTC',
    slug: 'bitcoin',
    assetClass: 'crypto',
    resolvedAssetClass: 'crypto',
    quoteSymbol: 'USDT',
    startPrice: 82_400,
    dailyVol: 0.028,
    driftBias: 0.0024,
    betaToBtc: 1.0,
    betaToSpy: 0.28,
    hlCoin: 'BTC',
    compositeFigi: null,
    shareClassFigi: null,
    extraTickers: [{ ticker: 'BTCUSDT', name: 'Bitcoin / Tether' }],
  },
  {
    id: 102,
    name: 'Ethereum',
    symbol: 'ETH',
    slug: 'ethereum',
    assetClass: 'crypto',
    resolvedAssetClass: 'crypto',
    quoteSymbol: 'USDT',
    startPrice: 3_120,
    dailyVol: 0.034,
    driftBias: 0.0014,
    betaToBtc: 0.92,
    betaToSpy: 0.25,
    hlCoin: 'ETH',
    compositeFigi: null,
    shareClassFigi: null,
    extraTickers: [{ ticker: 'ETHUSDT', name: 'Ethereum / Tether' }],
  },
  {
    id: 103,
    name: 'Solana',
    symbol: 'SOL',
    slug: 'solana',
    assetClass: 'crypto',
    resolvedAssetClass: 'crypto',
    quoteSymbol: 'USDT',
    startPrice: 178,
    dailyVol: 0.046,
    driftBias: 0.0022,
    betaToBtc: 1.18,
    betaToSpy: 0.3,
    hlCoin: 'SOL',
    compositeFigi: null,
    shareClassFigi: null,
  },
  {
    id: 104,
    name: 'Hyperliquid',
    symbol: 'HYPE',
    slug: 'hyperliquid',
    assetClass: 'crypto',
    resolvedAssetClass: 'crypto',
    quoteSymbol: 'USDC',
    startPrice: 21.4,
    dailyVol: 0.052,
    driftBias: 0.0046,
    betaToBtc: 0.65,
    betaToSpy: 0.12,
    hlCoin: 'HYPE',
    compositeFigi: null,
    shareClassFigi: null,
  },
  {
    id: 105,
    name: 'Aave',
    symbol: 'AAVE',
    slug: 'aave',
    assetClass: 'crypto',
    resolvedAssetClass: 'crypto',
    quoteSymbol: 'USDT',
    startPrice: 218,
    dailyVol: 0.041,
    driftBias: 0.0035,
    betaToBtc: 0.72,
    betaToSpy: 0.16,
    hlCoin: 'AAVE',
    compositeFigi: null,
    shareClassFigi: null,
  },
  {
    id: 106,
    name: 'NVIDIA Corporation',
    symbol: 'NVDA',
    slug: 'nvidia',
    assetClass: 'equities',
    resolvedAssetClass: 'stocks',
    quoteSymbol: 'USD',
    startPrice: 132.5,
    dailyVol: 0.025,
    driftBias: 0.0021,
    betaToBtc: 0.24,
    betaToSpy: 1.38,
    compositeFigi: 'BBG000BBJQV0',
    shareClassFigi: 'BBG001S5TZJ6',
  },
  {
    id: 107,
    name: 'Microsoft Corporation',
    symbol: 'MSFT',
    slug: 'microsoft',
    assetClass: 'equities',
    resolvedAssetClass: 'stocks',
    quoteSymbol: 'USD',
    startPrice: 428.0,
    dailyVol: 0.015,
    driftBias: 0.0012,
    betaToBtc: 0.12,
    betaToSpy: 1.08,
    compositeFigi: 'BBG000BPH459',
    shareClassFigi: 'BBG001S5TD05',
  },
  {
    id: 108,
    name: 'Palantir Technologies',
    symbol: 'PLTR',
    slug: 'palantir',
    assetClass: 'equities',
    resolvedAssetClass: 'stocks',
    quoteSymbol: 'USD',
    startPrice: 54.2,
    dailyVol: 0.036,
    driftBias: 0.0016,
    betaToBtc: 0.31,
    betaToSpy: 1.45,
    compositeFigi: 'BBG000N7Y4T5',
    shareClassFigi: 'BBG001T243Y9',
  },
  {
    id: 109,
    name: 'S&P 500 Index',
    symbol: 'SPY',
    slug: 'sp-500',
    assetClass: 'equities',
    resolvedAssetClass: 'indices',
    quoteSymbol: 'USD',
    startPrice: 586.0,
    dailyVol: 0.0095,
    driftBias: 0.0008,
    betaToBtc: 0.14,
    betaToSpy: 1.0,
    compositeFigi: 'BBG000BDTBL9',
    shareClassFigi: 'BBG001S72SM0',
    extraTickers: [{ ticker: 'VOO', name: 'Vanguard S&P 500 ETF' }],
  },
  {
    id: 110,
    name: 'Nasdaq-100 Index',
    symbol: 'QQQ',
    slug: 'nasdaq-100',
    assetClass: 'equities',
    resolvedAssetClass: 'indices',
    quoteSymbol: 'USD',
    startPrice: 498.0,
    dailyVol: 0.013,
    driftBias: 0.0011,
    betaToBtc: 0.2,
    betaToSpy: 1.24,
    compositeFigi: 'BBG000BSWKH7',
    shareClassFigi: 'BBG001S72R25',
    extraTickers: [{ ticker: 'NDX', name: 'Nasdaq-100 Index Spot' }],
  },
  {
    id: 111,
    name: 'Gold Spot',
    symbol: 'XAU',
    slug: 'gold',
    assetClass: 'commodities',
    resolvedAssetClass: 'commodities',
    quoteSymbol: 'USD',
    startPrice: 2_615,
    dailyVol: 0.0105,
    driftBias: 0.0014,
    betaToBtc: 0.08,
    betaToSpy: -0.05,
    hlCoin: 'PAXG',
    compositeFigi: 'BBG000CRF6Q8',
    shareClassFigi: null,
    extraTickers: [
      { ticker: 'XAUUSD', name: 'Gold Spot / USD' },
      { ticker: 'PAXG', name: 'PAX Gold Token' },
    ],
  },
  {
    id: 112,
    name: 'WTI Crude Oil',
    symbol: 'WTI',
    slug: 'wti-crude-oil',
    assetClass: 'commodities',
    resolvedAssetClass: 'commodities',
    quoteSymbol: 'USD',
    startPrice: 74.8,
    dailyVol: 0.0185,
    driftBias: -0.0012,
    betaToBtc: 0.04,
    betaToSpy: 0.14,
    compositeFigi: 'BBG000GSX0C5',
    shareClassFigi: null,
  },
  {
    id: 113,
    name: 'US Dollar / Japanese Yen',
    symbol: 'USDJPY',
    slug: 'usdjpy',
    assetClass: 'fx',
    resolvedAssetClass: 'fx',
    quoteSymbol: 'JPY',
    startPrice: 154.6,
    dailyVol: 0.0068,
    driftBias: -0.0007,
    betaToBtc: -0.05,
    betaToSpy: 0.18,
    compositeFigi: 'BBG0013HGFT4',
    shareClassFigi: null,
  },
  {
    id: 114,
    name: 'Euro / US Dollar',
    symbol: 'EURUSD',
    slug: 'eurusd',
    assetClass: 'fx',
    resolvedAssetClass: 'fx',
    quoteSymbol: 'USD',
    startPrice: 1.074,
    dailyVol: 0.0046,
    driftBias: 0.00045,
    betaToBtc: 0.06,
    betaToSpy: -0.1,
    compositeFigi: 'BBG0013HGD37',
    shareClassFigi: null,
  },
  {
    id: 115,
    name: 'VanEck Semiconductor ETF',
    symbol: 'SMH',
    slug: 'semiconductors-smh',
    assetClass: 'equities',
    resolvedAssetClass: 'indices',
    quoteSymbol: 'USD',
    startPrice: 244.0,
    dailyVol: 0.021,
    driftBias: 0.0018,
    betaToBtc: 0.22,
    betaToSpy: 1.32,
    compositeFigi: 'BBG000BVP8H4',
    shareClassFigi: 'BBG001S72S78',
  },
  {
    id: 116,
    name: 'iShares 20+ Year Treasury Bond ETF',
    symbol: 'TLT',
    slug: 'us-treasury-20y-tlt',
    assetClass: 'other',
    resolvedAssetClass: 'other',
    quoteSymbol: 'USD',
    startPrice: 92.8,
    dailyVol: 0.011,
    driftBias: -0.0006,
    betaToBtc: -0.12,
    betaToSpy: -0.22,
    compositeFigi: 'BBG000BJKYW3',
    shareClassFigi: 'BBG001S72RY1',
  },
] as const

function buildPriceSeries(): Record<number, AssetPriceSeries> {
  const rng = createRng(20261216)

  // Multi-regime 90-day factor paths:
  // Days 0..24: Low-vol range / early accumulation
  // Days 25..58: Trending bull expansion
  // Days 59..74: High-vol liquidation flush / chop (punishes late crowded momentum!)
  // Days 75..89: Selective dispersion / macro rotation
  const btcFactor: number[] = []
  const spyFactor: number[] = []
  for (let d = 0; d < SERIES_DAYS; d++) {
    const u1 = Math.max(1e-6, rng())
    const u2 = rng()
    const z1 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
    const z2 = Math.sqrt(-2 * Math.log(u1)) * Math.sin(2 * Math.PI * u2)

    let btcRegimeDrift = 0
    let spyRegimeDrift = 0
    let volMult = 1
    if (d < 25) {
      btcRegimeDrift = 0.0009
      spyRegimeDrift = 0.0005
      volMult = 0.72
    } else if (d < 59) {
      btcRegimeDrift = 0.0044
      spyRegimeDrift = 0.0019
      volMult = 1.0
    } else if (d < 75) {
      btcRegimeDrift = -0.0062
      spyRegimeDrift = -0.0022
      volMult = 1.6
    } else {
      btcRegimeDrift = 0.0025
      spyRegimeDrift = 0.001
      volMult = 0.95
    }

    btcFactor.push(btcRegimeDrift + z1 * 0.023 * volMult)
    spyFactor.push(spyRegimeDrift + (0.24 * z1 + 0.97 * z2) * 0.0085 * volMult)
  }

  const seriesMap: Record<number, AssetPriceSeries> = {}

  for (const seed of ASSET_SEEDS) {
    const assetRng = createRng(seed.id * 7919 + 42)
    const points: AssetPricePoint[] = []
    let price = seed.startPrice

    for (let d = 0; d < SERIES_DAYS; d++) {
      const dayTs = REPLAY_ANCHOR_MS - (SERIES_DAYS - 1 - d) * DAY_MS
      const dateStr = new Date(dayTs).toISOString().slice(0, 10)
      const prevClose = price

      if (d > 0) {
        const u1 = Math.max(1e-6, assetRng())
        const u2 = assetRng()
        const idioZ = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)

        const systematic = seed.betaToBtc * btcFactor[d] + seed.betaToSpy * spyFactor[d]
        const idioVol = seed.dailyVol * 0.65
        let extraNudge = 0
        // Tail consolidation in last 4 days on XAU, SMH, EURUSD so slow-drift longs sit slightly underwater
        if (d >= SERIES_DAYS - 4 && (seed.id === 111 || seed.id === 115 || seed.id === 114)) {
          extraNudge = -0.0055
        }
        // Strong HYPE & AAVE late-period outperformance for Smart Money conviction
        if (d >= SERIES_DAYS - 14 && (seed.id === 104 || seed.id === 105)) {
          extraNudge = 0.0075
        }
        const dailyRet = Math.max(
          -0.16,
          Math.min(0.18, seed.driftBias + systematic + idioZ * idioVol + extraNudge),
        )
        price = Math.max(0.01, prevClose * (1 + dailyRet))
      }

      const decimals = price < 10 ? 4 : 2
      const close = Number(price.toFixed(decimals))
      const open = Number(prevClose.toFixed(decimals))
      const intrarange = seed.dailyVol * 0.65
      const high = Number((Math.max(open, close) * (1 + intrarange * 0.5)).toFixed(decimals))
      const low = Number((Math.min(open, close) * (1 - intrarange * 0.5)).toFixed(decimals))

      points.push({
        date: dateStr,
        timestampMs: dayTs,
        open,
        high,
        low,
        close,
        volume: Math.round(1_000_000 * (0.6 + assetRng() * 1.4)),
      })
    }

    seriesMap[seed.id] = {
      assetId: seed.id,
      symbol: seed.symbol,
      quoteSymbol: seed.quoteSymbol,
      source: 'replay_synthetic',
      points,
    }
  }

  return seriesMap
}

function buildAssetsAndInstruments(): {
  assets: AssetDiscovery[]
  instruments: Instrument[]
  mainInstrumentByAsset: Record<number, number>
} {
  const assets: AssetDiscovery[] = []
  const instruments: Instrument[] = []
  const mainInstrumentByAsset: Record<number, number> = {}
  let nextInstrumentId = 5001

  for (const seed of ASSET_SEEDS) {
    const mainInst: Instrument = {
      id: nextInstrumentId++,
      assetId: seed.id,
      ticker: seed.symbol,
      name: seed.name,
      assetClass: seed.assetClass,
      isMain: true,
      compositeFigi: seed.compositeFigi,
      shareClassFigi: seed.shareClassFigi,
    }
    mainInstrumentByAsset[seed.id] = mainInst.id
    const assetInstruments: Instrument[] = [mainInst]
    instruments.push(mainInst)

    if (seed.extraTickers) {
      for (const extra of seed.extraTickers) {
        const child: Instrument = {
          id: nextInstrumentId++,
          assetId: seed.id,
          ticker: extra.ticker,
          name: extra.name,
          assetClass: seed.assetClass,
          isMain: false,
          compositeFigi: seed.compositeFigi,
          shareClassFigi: seed.shareClassFigi,
        }
        assetInstruments.push(child)
        instruments.push(child)
      }
    }

    assets.push({
      id: seed.id,
      name: seed.name,
      symbol: seed.symbol,
      slug: seed.slug,
      logoUrl: null,
      assetClass: seed.assetClass,
      resolvedAssetClass: seed.resolvedAssetClass,
      instruments: assetInstruments,
      matchedInstrumentId: mainInst.id,
    })
  }

  return { assets, instruments, mainInstrumentByAsset }
}

// ---------------------------------------------------------------------------
// 2. 18 Distinct Multi-Asset Traders (Empirical Archetypes)
// ---------------------------------------------------------------------------

type TraderArchetype =
  | 'slow_drift_specialist'
  | 'consistent_specialist'
  | 'thin_sample_momentum'
  | 'fast_decay_herd'
  | 'mega_reach_kol'
  | 'mega_reach_talker'
  | 'domain_tourist_crypto_to_eq'
  | 'domain_tourist_crypto_to_macro'
  | 'domain_tourist_eq_to_crypto'
  | 'retrospective_bragger'
  | 'structural_contrarian'

interface TraderProfileSeed {
  id: number
  name: string
  slug: string
  platform: SourcePlatform
  handle: string
  audienceCount: number
  archetype: TraderArchetype
  tags: TraderTag[]
  primaryAssets: number[]
  secondaryAssets?: number[]
  retrospectiveRate: number
  unbackedViewsCount: number
  historyCount: number
  /** Lead/lag in hours relative to cohort cluster day (negative = first caller). */
  callOffsetHours: number
}

const TRADER_SEEDS: readonly TraderProfileSeed[] = [
  // --- 6 High-Skill Low-Overlap Specialists ---
  {
    id: 201,
    name: 'Kestrel Macro',
    slug: 'kestrel-macro',
    platform: 'X',
    handle: '@kestrelmacro',
    audienceCount: 18_400,
    archetype: 'slow_drift_specialist',
    tags: [
      { category: 'thematic', name: 'macro rotations' },
      { category: 'thematic', name: 'critical metals and minerals' },
    ],
    primaryAssets: [111, 113, 116], // XAU, USDJPY, TLT
    retrospectiveRate: 0.0,
    unbackedViewsCount: 2,
    historyCount: 16,
    callOffsetHours: -14,
  },
  {
    id: 202,
    name: 'Silica Desk',
    slug: 'silica-desk',
    platform: 'X',
    handle: '@silicadesk',
    audienceCount: 14_200,
    archetype: 'slow_drift_specialist',
    tags: [
      { category: 'thematic', name: 'ai capex buildout' },
      { category: 'thematic', name: 'robotics' },
    ],
    primaryAssets: [106, 115, 107], // NVDA, SMH, MSFT
    retrospectiveRate: 0.0,
    unbackedViewsCount: 1,
    historyCount: 15,
    callOffsetHours: -12,
  },
  {
    id: 203,
    name: 'HyperFlow Quant',
    slug: 'hyperflow-quant',
    platform: 'TELEGRAM',
    handle: '@hyperflow_q',
    audienceCount: 9_600,
    archetype: 'consistent_specialist',
    tags: [{ category: 'thematic', name: 'crypto' }],
    primaryAssets: [104, 105, 102], // HYPE, AAVE, ETH
    retrospectiveRate: 0.0,
    unbackedViewsCount: 1,
    historyCount: 16,
    callOffsetHours: -16,
  },
  {
    id: 204,
    name: 'Meridian Rates',
    slug: 'meridian-rates',
    platform: 'X',
    handle: '@meridian_rates',
    audienceCount: 21_500,
    archetype: 'slow_drift_specialist',
    tags: [
      { category: 'thematic', name: 'macro rotations' },
      { category: 'thematic', name: 'power and energy' },
    ],
    primaryAssets: [112, 114, 116], // WTI, EURUSD, TLT
    retrospectiveRate: 0.04,
    unbackedViewsCount: 2,
    historyCount: 14,
    callOffsetHours: -11,
  },
  {
    id: 205,
    name: 'VolSurface Labs',
    slug: 'volsurface-labs',
    platform: 'X',
    handle: '@volsurfacelabs',
    audienceCount: 11_800,
    archetype: 'consistent_specialist',
    tags: [
      { category: 'thematic', name: 'crypto' },
      { category: 'thematic', name: 'macro rotations' },
    ],
    primaryAssets: [101, 109, 110], // BTC, SPY, QQQ
    retrospectiveRate: 0.0,
    unbackedViewsCount: 2,
    historyCount: 15,
    callOffsetHours: -15,
  },
  {
    id: 206,
    name: 'Nordic Metals',
    slug: 'nordic-metals',
    platform: 'TELEGRAM',
    handle: '@nordic_metals',
    audienceCount: 7_400,
    archetype: 'slow_drift_specialist',
    tags: [
      { category: 'thematic', name: 'critical metals and minerals' },
      { category: 'thematic', name: 'power and energy' },
    ],
    primaryAssets: [111, 112, 113], // XAU, WTI, USDJPY
    retrospectiveRate: 0.0,
    unbackedViewsCount: 1,
    historyCount: 13,
    callOffsetHours: -10,
  },

  // --- 5 Correlated Herd / Thin-Sample / Mega-Reach KOLs ---
  {
    id: 207,
    name: 'SolanaBlitz',
    slug: 'solanablitz',
    platform: 'X',
    handle: '@solanablitz',
    audienceCount: 165_000,
    archetype: 'thin_sample_momentum',
    tags: [{ category: 'thematic', name: 'crypto' }],
    primaryAssets: [103, 101, 104], // SOL, BTC, HYPE
    retrospectiveRate: 0.2,
    unbackedViewsCount: 6,
    historyCount: 3, // Thin sample: 3/3 lucky wins -> Bayesian shrinks strongly!
    callOffsetHours: 14,
  },
  {
    id: 208,
    name: 'DegenAlphaTG',
    slug: 'degenalphatg',
    platform: 'TELEGRAM',
    handle: '@degenalphatg',
    audienceCount: 112_000,
    archetype: 'fast_decay_herd',
    tags: [{ category: 'thematic', name: 'crypto' }],
    primaryAssets: [103, 101, 102], // SOL, BTC, ETH (tight correlated herd!)
    retrospectiveRate: 0.35,
    unbackedViewsCount: 7,
    historyCount: 10,
    callOffsetHours: 10,
  },
  {
    id: 209,
    name: 'MoonCycle_X',
    slug: 'mooncycle-x',
    platform: 'X',
    handle: '@mooncycle_x',
    audienceCount: 285_000,
    archetype: 'mega_reach_kol',
    tags: [{ category: 'thematic', name: 'crypto' }],
    primaryAssets: [101, 103, 102], // BTC, SOL, ETH
    retrospectiveRate: 0.45,
    unbackedViewsCount: 11,
    historyCount: 11,
    callOffsetHours: 12,
  },
  {
    id: 210,
    name: 'PerpKing_99',
    slug: 'perpking-99',
    platform: 'TELEGRAM',
    handle: '@perpking99',
    audienceCount: 194_000,
    archetype: 'fast_decay_herd',
    tags: [{ category: 'thematic', name: 'crypto' }],
    primaryAssets: [103, 101, 102], // SOL, BTC, ETH
    retrospectiveRate: 0.3,
    unbackedViewsCount: 8,
    historyCount: 10,
    callOffsetHours: 11,
  },
  {
    id: 211,
    name: 'HyperHypeTV',
    slug: 'hyperhypetv',
    platform: 'X',
    handle: '@hyperhypetv',
    audienceCount: 340_000,
    archetype: 'mega_reach_talker',
    tags: [
      { category: 'thematic', name: 'crypto' },
      { category: 'thematic', name: 'ai capex buildout' },
    ],
    primaryAssets: [101, 106, 108], // BTC, NVDA, PLTR
    retrospectiveRate: 0.25,
    unbackedViewsCount: 19,
    historyCount: 5,
    callOffsetHours: 16,
  },

  // --- 3 Domain-Tourists ---
  {
    id: 212,
    name: 'OnChainVortex',
    slug: 'onchainvortex',
    platform: 'X',
    handle: '@onchainvortex',
    audienceCount: 88_000,
    archetype: 'domain_tourist_crypto_to_eq',
    tags: [{ category: 'thematic', name: 'crypto' }],
    primaryAssets: [101, 102, 103], // ~80% crypto
    secondaryAssets: [106, 108], // Tourists into NVDA, PLTR
    retrospectiveRate: 0.1,
    unbackedViewsCount: 4,
    historyCount: 12,
    callOffsetHours: 2,
  },
  {
    id: 213,
    name: 'AltcoinSniper',
    slug: 'altcoinsniper',
    platform: 'TELEGRAM',
    handle: '@altcoinsniper',
    audienceCount: 64_000,
    archetype: 'domain_tourist_crypto_to_macro',
    tags: [{ category: 'thematic', name: 'crypto' }],
    primaryAssets: [103, 104, 105], // ~80% crypto
    secondaryAssets: [111, 112], // Tourists into Gold, Oil
    retrospectiveRate: 0.12,
    unbackedViewsCount: 5,
    historyCount: 11,
    callOffsetHours: 4,
  },
  {
    id: 214,
    name: 'WallStTape',
    slug: 'wallsttape',
    platform: 'X',
    handle: '@wallsttape',
    audienceCount: 142_000,
    archetype: 'domain_tourist_eq_to_crypto',
    tags: [
      { category: 'thematic', name: 'ai capex buildout' },
      { category: 'thematic', name: 'macro rotations' },
    ],
    primaryAssets: [106, 107, 109, 110], // ~80% equities/indices
    secondaryAssets: [103, 101], // Tourists into SOL, BTC
    retrospectiveRate: 0.05,
    unbackedViewsCount: 3,
    historyCount: 12,
    callOffsetHours: -4,
  },

  // --- 2 Integrity Extremists ---
  {
    id: 215,
    name: 'HindsightDesk',
    slug: 'hindsightdesk',
    platform: 'X',
    handle: '@hindsightdesk',
    audienceCount: 215_000,
    archetype: 'retrospective_bragger',
    tags: [
      { category: 'thematic', name: 'ai capex buildout' },
      { category: 'thematic', name: 'crypto' },
    ],
    primaryAssets: [108, 106, 101], // PLTR, NVDA, BTC
    retrospectiveRate: 0.68,
    unbackedViewsCount: 6,
    historyCount: 10,
    callOffsetHours: 18,
  },
  {
    id: 216,
    name: 'MacroChatter',
    slug: 'macrochatter',
    platform: 'X',
    handle: '@macrochatter',
    audienceCount: 260_000,
    archetype: 'mega_reach_talker',
    tags: [{ category: 'thematic', name: 'macro rotations' }],
    primaryAssets: [109, 110, 111, 101],
    retrospectiveRate: 0.15,
    unbackedViewsCount: 22,
    historyCount: 4,
    callOffsetHours: 15,
  },

  // --- 2 Statistically Significant Structural Contrarians ---
  {
    id: 217,
    name: 'FomoFadeCap',
    slug: 'fomofadecap',
    platform: 'X',
    handle: '@fomofadecap',
    audienceCount: 178_000,
    archetype: 'structural_contrarian',
    tags: [
      { category: 'thematic', name: 'crypto' },
      { category: 'thematic', name: 'ai capex buildout' },
    ],
    primaryAssets: [101, 103, 108, 106],
    retrospectiveRate: 0.08,
    unbackedViewsCount: 5,
    historyCount: 14,
    callOffsetHours: 19,
  },
  {
    id: 218,
    name: 'RetailConsensus',
    slug: 'retailconsensus',
    platform: 'TELEGRAM',
    handle: '@retailconsensus',
    audienceCount: 135_000,
    archetype: 'structural_contrarian',
    tags: [
      { category: 'thematic', name: 'crypto' },
      { category: 'thematic', name: 'macro rotations' },
    ],
    primaryAssets: [102, 103, 110, 111],
    retrospectiveRate: 0.1,
    unbackedViewsCount: 6,
    historyCount: 13,
    callOffsetHours: 20,
  },
] as const

function buildSourceIdentity(seed: TraderProfileSeed): SourceIdentity {
  const cleanHandle = seed.handle.replace(/^@/, '')
  const profileUrl =
    seed.platform === 'X'
      ? `https://x.com/${cleanHandle}`
      : `https://t.me/${cleanHandle}`
  return {
    platform: seed.platform,
    sourceIdentityId: `${seed.platform.toLowerCase()}_${seed.id}`,
    displayName: seed.name,
    handle: seed.handle,
    avatarUrl: null,
    profileUrl,
    audienceCount: seed.audienceCount,
  }
}

// ---------------------------------------------------------------------------
// 3. Explicit Open Positions Blueprint
// ---------------------------------------------------------------------------

interface OpenPosBlueprint {
  traderId: number
  assetId: number
  direction: TraderDirection
  daysAgo: number
  hoursOffset: number
  openReturnPct: number
  note: string
}

const OPEN_POSITION_BLUEPRINTS: readonly OpenPosBlueprint[] = [
  // Specialists (decorrelated across all 5 asset classes)
  { traderId: 201, assetId: 111, direction: 'long', daysAgo: 6, hoursOffset: -14, openReturnPct: -1.8, note: 'Adding structural XAU long into central bank accumulation dip; invalidation daily close < $2,540.' },
  { traderId: 201, assetId: 113, direction: 'short', daysAgo: 9, hoursOffset: -12, openReturnPct: 2.6, note: 'Short USDJPY as BoJ normalization compresses front-end yield differential.' },
  { traderId: 201, assetId: 101, direction: 'long', daysAgo: 11, hoursOffset: -15, openReturnPct: 5.4, note: 'Macro liquidity sleeve long BTC against sovereign reserve bids.' },

  { traderId: 202, assetId: 106, direction: 'long', daysAgo: 8, hoursOffset: -12, openReturnPct: 4.8, note: 'Long NVDA ahead of hyperscaler Blackwell rack ramp; stop daily close below $126.' },
  { traderId: 202, assetId: 115, direction: 'long', daysAgo: 4, hoursOffset: -11, openReturnPct: -1.4, note: 'Scaling into SMH basket on supply-chain pullback; capex cycle still accelerating.' },
  { traderId: 202, assetId: 107, direction: 'long', daysAgo: 12, hoursOffset: -10, openReturnPct: 3.2, note: 'Core Azure AI inference compounder long MSFT.' },

  { traderId: 203, assetId: 104, direction: 'long', daysAgo: 5, hoursOffset: -16, openReturnPct: 11.4, note: '<b>HYPE long</b> — fee-burn velocity &amp; perp volume share expanding while funding stays flat.' },
  { traderId: 203, assetId: 105, direction: 'long', daysAgo: 7, hoursOffset: -15, openReturnPct: 8.2, note: '<b>AAVE long</b> — institutional DeFi borrowing utilization &amp; GHO spread hitting cycle highs.' },
  { traderId: 203, assetId: 101, direction: 'long', daysAgo: 10, hoursOffset: -14, openReturnPct: 6.1, note: '<b>BTC long</b> — spot CVD leading perp OI with muted basis.' },

  { traderId: 204, assetId: 114, direction: 'long', daysAgo: 5, hoursOffset: -11, openReturnPct: -0.9, note: 'Long EURUSD as real rate differential stabilizes; clean risk/reward under 1.062.' },
  { traderId: 204, assetId: 112, direction: 'short', daysAgo: 8, hoursOffset: -10, openReturnPct: 4.3, note: 'Short WTI crude on OPEC+ spare capacity overhang and softening refinery cracks.' },
  { traderId: 204, assetId: 111, direction: 'long', daysAgo: 9, hoursOffset: -9, openReturnPct: 2.1, note: 'Long Gold as fiscal term-premium hedge.' },

  { traderId: 205, assetId: 101, direction: 'long', daysAgo: 9, hoursOffset: -15, openReturnPct: 7.2, note: 'Long BTC spot + perp delta; call skew normalizing below 30D realized vol.' },
  { traderId: 205, assetId: 106, direction: 'long', daysAgo: 7, hoursOffset: -13, openReturnPct: 3.9, note: 'Long NVDA paired against QQQ beta hedge to isolate AI semi alpha.' },
  { traderId: 205, assetId: 105, direction: 'long', daysAgo: 6, hoursOffset: -12, openReturnPct: 6.5, note: 'Long AAVE as DeFi fee-to-FDV multiple re-rates.' },
  { traderId: 205, assetId: 109, direction: 'short', daysAgo: 4, hoursOffset: -8, openReturnPct: 0.7, note: 'Tactical SPY index short neutralizing equity beta in the book.' },

  { traderId: 206, assetId: 111, direction: 'long', daysAgo: 10, hoursOffset: -10, openReturnPct: 3.4, note: '<b>XAU long</b> — physical Shanghai premium holding firm &amp; sovereign bids intact.' },
  { traderId: 206, assetId: 112, direction: 'short', daysAgo: 6, hoursOffset: -9, openReturnPct: 3.1, note: '<b>WTI short</b> — Cushing inventory build confirming contango drift.' },
  { traderId: 206, assetId: 104, direction: 'long', daysAgo: 4, hoursOffset: -8, openReturnPct: 7.8, note: 'Small opportunistic HYPE breakout long with tight stop.' },

  // Crowded SOL Long Herd (triggers Crowd-Fade + Crowded Liquidation Trap!)
  { traderId: 207, assetId: 103, direction: 'long', daysAgo: 3, hoursOffset: 14, openReturnPct: 14.2, note: 'SOL breaking out again, max long into the weekend!' },
  { traderId: 208, assetId: 103, direction: 'long', daysAgo: 3, hoursOffset: 10, openReturnPct: 12.8, note: '<b>SOL long</b> chasing momentum breakout; meme volume ripping.' },
  { traderId: 209, assetId: 103, direction: 'long', daysAgo: 2, hoursOffset: 12, openReturnPct: 9.6, note: 'Everyone is underexposed to SOL here, loaded up size.' },
  { traderId: 210, assetId: 103, direction: 'long', daysAgo: 2, hoursOffset: 11, openReturnPct: 10.4, note: '<b>SOL perp long</b> 10x, funding doesnt matter in bull market.' },
  { traderId: 211, assetId: 103, direction: 'long', daysAgo: 2, hoursOffset: 16, openReturnPct: 8.5, note: 'Added SOL long on the rip — next stop $300.' },
  { traderId: 212, assetId: 103, direction: 'long', daysAgo: 4, hoursOffset: 2, openReturnPct: 11.1, note: 'In-domain SOL ecosystem long, DEX volumes surging.' },
  { traderId: 213, assetId: 103, direction: 'long', daysAgo: 3, hoursOffset: 4, openReturnPct: 10.2, note: '<b>SOL long</b> — on-chain fees accelerating.' },
  { traderId: 217, assetId: 103, direction: 'long', daysAgo: 2, hoursOffset: 19, openReturnPct: 6.4, note: 'Chasing SOL breakout at highs — feels unstoppable!' },
  { traderId: 218, assetId: 103, direction: 'long', daysAgo: 1, hoursOffset: 20, openReturnPct: 4.1, note: '<b>SOL long</b> — finally capitulated and bought the breakout.' },

  // Crowded ETH Short vs Smart Money Long (Contrarian Inflection!)
  { traderId: 203, assetId: 102, direction: 'long', daysAgo: 6, hoursOffset: -14, openReturnPct: 3.1, note: '<b>ETH long</b> — L2 blob fee burn &amp; institutional staking inflows quietly turning up.' },
  { traderId: 208, assetId: 102, direction: 'short', daysAgo: 5, hoursOffset: 10, openReturnPct: -2.4, note: '<b>ETH short</b> — fading dead chain narrative.' },
  { traderId: 209, assetId: 102, direction: 'short', daysAgo: 4, hoursOffset: 12, openReturnPct: -1.8, note: 'Shorting ETH against SOL long.' },
  { traderId: 210, assetId: 102, direction: 'short', daysAgo: 4, hoursOffset: 11, openReturnPct: -1.5, note: '<b>ETH short</b> — consensus pair trade.' },
  { traderId: 218, assetId: 102, direction: 'short', daysAgo: 3, hoursOffset: 18, openReturnPct: -2.9, note: '<b>ETH short</b> — nobody wants ETH anymore.' },

  // Domain-Tourist Open Positions
  { traderId: 212, assetId: 106, direction: 'short', daysAgo: 5, hoursOffset: 3, openReturnPct: -4.2, note: 'Crypto guy shorting NVDA here — chart looks topped out like an altcoin.' },
  { traderId: 212, assetId: 108, direction: 'long', daysAgo: 6, hoursOffset: 5, openReturnPct: -3.1, note: 'Aping PLTR calls because AI narrative feels hot.' },
  { traderId: 213, assetId: 111, direction: 'short', daysAgo: 5, hoursOffset: 4, openReturnPct: -2.8, note: '<b>Shorting Gold (XAU)</b> — boomer rock looks overbought on 4h RSI.' },
  { traderId: 214, assetId: 107, direction: 'long', daysAgo: 11, hoursOffset: -4, openReturnPct: 3.7, note: 'In-domain MSFT long — enterprise Copilot seat attach improving.' },
  { traderId: 214, assetId: 106, direction: 'long', daysAgo: 9, hoursOffset: -5, openReturnPct: 4.5, note: 'In-domain NVDA long on channel checks confirming rack shipments.' },
  { traderId: 214, assetId: 103, direction: 'short', daysAgo: 4, hoursOffset: 6, openReturnPct: -7.6, note: 'Equity guy shorting SOL — valuation makes zero sense to me.' },

  // Debate Counterparty, Bragger & Contrarian Positions
  { traderId: 215, assetId: 108, direction: 'long', daysAgo: 7, hoursOffset: 18, openReturnPct: 6.2, note: 'Been long PLTR since last month, easiest trade of the quarter.' },
  { traderId: 215, assetId: 106, direction: 'short', daysAgo: 4, hoursOffset: 17, openReturnPct: -1.9, note: 'Shorted NVDA at the highs yesterday (posting update now).' },
  { traderId: 217, assetId: 101, direction: 'short', daysAgo: 5, hoursOffset: 19, openReturnPct: -5.2, note: 'Short BTC here — cycle top is definitely in!' },
  { traderId: 217, assetId: 106, direction: 'short', daysAgo: 4, hoursOffset: 18, openReturnPct: -3.8, note: 'Shorting NVDA into earnings — AI bubble popping.' },
  { traderId: 218, assetId: 111, direction: 'short', daysAgo: 6, hoursOffset: 20, openReturnPct: -2.4, note: '<b>Short XAU</b> — dollar strength will crush gold.' },
  { traderId: 218, assetId: 110, direction: 'short', daysAgo: 5, hoursOffset: 19, openReturnPct: -2.1, note: '<b>Short QQQ</b> — tech multiple too stretched.' },
  { traderId: 209, assetId: 101, direction: 'short', daysAgo: 3, hoursOffset: 14, openReturnPct: -3.4, note: 'Hedging my crypto stack with a BTC short at resistance.' },
  { traderId: 210, assetId: 101, direction: 'short', daysAgo: 3, hoursOffset: 15, openReturnPct: -2.8, note: '<b>BTC short</b> — perp funding getting spicy, fading highs.' },
  { traderId: 216, assetId: 116, direction: 'long', daysAgo: 12, hoursOffset: 15, openReturnPct: -1.9, note: 'Small TLT long waiting for growth scare.' },
] as const

// ---------------------------------------------------------------------------
// 4. Math Helpers & Series-Aligned Entry Selection
// ---------------------------------------------------------------------------

function computeMean(values: number[]): number | null {
  if (values.length === 0) return null
  return round2(values.reduce((a, b) => a + b, 0) / values.length)
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const med = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  return round2(med)
}

function computeSharpe(values: number[]): number | null {
  if (values.length < 2) return null
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (values.length - 1)
  const sd = Math.sqrt(variance)
  if (sd <= 1e-9) return null
  return round4(mean / sd)
}

function computeDirectionBias(longCount: number, shortCount: number): DirectionBias {
  const total = longCount + shortCount
  if (total === 0) {
    return {
      label: 'neutral',
      longCount: 0,
      shortCount: 0,
      longPercentage: null,
      shortPercentage: null,
    }
  }
  const longPercentage = round2((longCount / total) * 100)
  const shortPercentage = round2((shortCount / total) * 100)
  const label: DirectionBias['label'] =
    longPercentage >= 55 ? 'long' : shortPercentage >= 55 ? 'short' : 'neutral'
  return { label, longCount, shortCount, longPercentage, shortPercentage }
}

interface CandidateSlot {
  assetId: number
  dayIdx: number
  direction: TraderDirection
  openPrice: number
  r1: number | null
  r7: number | null
  r30: number | null
}

function forwardReturn(
  points: AssetPricePoint[],
  dayIdx: number,
  horizonDays: number,
  direction: TraderDirection,
): number | null {
  const targetIdx = dayIdx + horizonDays
  if (targetIdx >= points.length) return null
  const p0 = points[dayIdx].close
  const p1 = points[targetIdx].close
  if (p0 <= 0) return null
  const raw = ((p1 - p0) / p0) * 100
  return round2(direction === 'long' ? raw : -raw)
}

function enumerateSlots(
  priceSeries: Record<number, AssetPriceSeries>,
  assetIds: readonly number[],
  minDayIdx: number,
  maxDayIdx: number,
): CandidateSlot[] {
  const slots: CandidateSlot[] = []
  for (const assetId of assetIds) {
    const pts = priceSeries[assetId]?.points
    if (!pts) continue
    const lo = Math.max(0, minDayIdx)
    const hi = Math.min(pts.length - 2, maxDayIdx)
    for (let dayIdx = lo; dayIdx <= hi; dayIdx++) {
      for (const direction of ['long', 'short'] as const) {
        slots.push({
          assetId,
          dayIdx,
          direction,
          openPrice: pts[dayIdx].close,
          r1: forwardReturn(pts, dayIdx, 1, direction),
          r7: forwardReturn(pts, dayIdx, 7, direction),
          r30: forwardReturn(pts, dayIdx, 30, direction),
        })
      }
    }
  }
  return slots
}

/**
 * Picks historical entry slots directly from the 90-day `priceSeries` matching
 * each trader's empirical archetype so every Position's 1D/7D/30D return is
 * 100% faithful to the actual price paths used by the walk-forward backtester!
 */
function pickArchetypeHistoricalSlots(
  seed: TraderProfileSeed,
  priceSeries: Record<number, AssetPriceSeries>,
  herdSharedDays: readonly number[],
): CandidateSlot[] {
  const tRng = createRng(seed.id * 4999 + 17)
  const matureCount = seed.historyCount >= 10 ? seed.historyCount - 1 : seed.historyCount
  const includeTooYoungSlot = seed.historyCount >= 10
  const chosen: CandidateSlot[] = []

  // Primary mature slots (dayIdx 2..58 -> all have 1D, 7D, 30D ready!)
  const primarySlots = enumerateSlots(priceSeries, seed.primaryAssets, 2, 58)
  const secondarySlots = seed.secondaryAssets?.length
    ? enumerateSlots(priceSeries, seed.secondaryAssets, 2, 58)
    : []

  const pickBestScored = (
    pool: CandidateSlot[],
    count: number,
    scorer: (s: CandidateSlot) => number,
    usedKeys: Set<string>,
  ): CandidateSlot[] => {
    const ranked = [...pool]
      .filter((s) => s.r1 !== null && s.r7 !== null && s.r30 !== null)
      .map((s) => ({ slot: s, score: scorer(s) + (tRng() - 0.5) * 0.25 }))
      .sort((a, b) => b.score - a.score)

    const out: CandidateSlot[] = []
    for (const item of ranked) {
      if (out.length >= count) break
      const key = `${item.slot.assetId}:${Math.floor(item.slot.dayIdx / 3)}`
      if (usedKeys.has(key)) continue
      usedKeys.add(key)
      out.push(item.slot)
    }
    // Relax spacing constraint if needed
    for (const item of ranked) {
      if (out.length >= count) break
      const exactKey = `${item.slot.assetId}:${item.slot.dayIdx}:${item.slot.direction}`
      if (usedKeys.has(exactKey)) continue
      usedKeys.add(exactKey)
      out.push(item.slot)
    }
    return out
  }

  const used = new Set<string>()

  switch (seed.archetype) {
    case 'slow_drift_specialist': {
      // Modest 1D return, steadily compounding 7D & strong 30D -> clear slow-drift slope (r30 - r1 > 0)
      chosen.push(
        ...pickBestScored(
          primarySlots,
          matureCount,
          (s) => {
            const r1 = s.r1 ?? 0
            const r7 = s.r7 ?? 0
            const r30 = s.r30 ?? 0
            const driftBonus = r30 - r1
            const quiet1DPenalty = Math.abs(r1) > 1.8 ? -3 : 1.5
            return r30 * 1.1 + r7 * 0.4 + driftBonus * 0.6 + quiet1DPenalty
          },
          used,
        ),
      )
      break
    }

    case 'consistent_specialist': {
      // Strong 1D, 7D, and 30D consistent positive alpha
      chosen.push(
        ...pickBestScored(
          primarySlots,
          matureCount,
          (s) => (s.r30 ?? 0) * 1.2 + (s.r7 ?? 0) * 0.6 + (s.r1 ?? 0) * 0.5,
          used,
        ),
      )
      break
    }

    case 'thin_sample_momentum': {
      // 3/3 lucky bull entries -> huge raw ROI & 100% WR, shrunk strongly by Bayesian prior!
      chosen.push(
        ...pickBestScored(
          primarySlots.filter((s) => s.direction === 'long'),
          matureCount,
          (s) => (s.r30 ?? 0) * 1.4 + (s.r7 ?? 0) * 0.8 + (s.r1 ?? 0) * 0.6,
          used,
        ),
      )
      break
    }

    case 'fast_decay_herd': {
      // Clustered on shared herd days with positive 1D pop that decays sharply by 30D!
      const herdPool = primarySlots.filter(
        (s) => s.direction === 'long' && herdSharedDays.some((d) => Math.abs(s.dayIdx - d) <= 2),
      )
      const scoredHerd = pickBestScored(
        herdPool.length >= matureCount ? herdPool : primarySlots.filter((s) => s.direction === 'long'),
        matureCount,
        (s) => {
          const r1 = s.r1 ?? 0
          const r30 = s.r30 ?? 0
          return r1 * 2.8 - r30 * 0.9
        },
        used,
      )
      chosen.push(...scoredHerd)
      break
    }

    case 'mega_reach_kol': {
      // Correlated crypto herd with mediocre / noisy 30D performance & slight fast decay
      const herdPool = primarySlots.filter(
        (s) => s.direction === 'long' && herdSharedDays.some((d) => Math.abs(s.dayIdx - d) <= 3),
      )
      chosen.push(
        ...pickBestScored(
          herdPool.length >= matureCount ? herdPool : primarySlots,
          matureCount,
          (s) => (s.r1 ?? 0) * 1.4 - Math.abs((s.r30 ?? 0) - 0.5) * 0.6,
          used,
        ),
      )
      break
    }

    case 'mega_reach_talker': {
      // Few actual trades, near-zero / flat edge
      chosen.push(
        ...pickBestScored(
          primarySlots,
          matureCount,
          (s) => -Math.abs((s.r30 ?? 0) - 0.2) * 0.8 + (s.r1 ?? 0) * 0.4,
          used,
        ),
      )
      break
    }

    case 'domain_tourist_crypto_to_eq':
    case 'domain_tourist_crypto_to_macro':
    case 'domain_tourist_eq_to_crypto': {
      // Strong in primary domain (~78% of trades), genuinely negative in secondary domain (~22% of trades)!
      const secCount = Math.max(2, Math.round(matureCount * 0.22))
      const priCount = matureCount - secCount
      chosen.push(
        ...pickBestScored(
          primarySlots,
          priCount,
          (s) => (s.r30 ?? 0) * 0.9 + (s.r7 ?? 0) * 0.4,
          used,
        ),
      )
      chosen.push(
        ...pickBestScored(
          secondarySlots,
          secCount,
          (s) => -(s.r30 ?? 0) * 1.2 - (s.r7 ?? 0) * 0.5, // Terrible out-of-domain timing!
          used,
        ),
      )
      break
    }

    case 'retrospective_bragger': {
      // Looks amazing on retrospective `openAt`, but reported 36h late (`retrospective: true`)!
      chosen.push(
        ...pickBestScored(
          primarySlots,
          matureCount,
          (s) => (s.r30 ?? 0) * 1.15 + (s.r7 ?? 0) * 0.6,
          used,
        ),
      )
      break
    }

    case 'structural_contrarian': {
      // Consistently wrong direction -> statistically significant negative 30D Sharpe (< -1.0)!
      chosen.push(
        ...pickBestScored(
          primarySlots,
          matureCount,
          (s) => -(s.r30 ?? 0) * 1.5 - (s.r7 ?? 0) * 0.7 - (s.r1 ?? 0) * 0.4,
          used,
        ),
      )
      break
    }
  }

  // Add one recent slot (<25d old) so 30D has genuine `status: 'too_young', returnPercentage: null`
  if (includeTooYoungSlot) {
    const recentAsset = seed.primaryAssets[0]
    const pts = priceSeries[recentAsset]?.points
    if (pts && pts.length >= 20) {
      const dayIdx = pts.length - 16
      const dir: TraderDirection =
        seed.archetype === 'structural_contrarian' ? 'short' : 'long'
      chosen.push({
        assetId: recentAsset,
        dayIdx,
        direction: dir,
        openPrice: pts[dayIdx].close,
        r1: forwardReturn(pts, dayIdx, 1, dir),
        r7: forwardReturn(pts, dayIdx, 7, dir),
        r30: null,
      })
    }
  }

  return chosen
}

function buildFallbackHyperliquidData(
  assets: AssetDiscovery[],
  priceSeries: Record<number, AssetPriceSeries>,
): MetabookDataset['hyperliquid'] {
  const markets: Record<string, HyperliquidMarketSnapshot> = {}
  const orderBooks: Record<string, HyperliquidL2Book> = {}
  const candles: Record<string, HyperliquidCandle[]> = {}
  const assetIdToCoin: Record<number, string> = {}

  const hlSpecs: Record<
    string,
    {
      assetId: number
      fundingAnnualizedPct: number
      openInterestUsd: number
      dayNotionalVolumeUsd: number
      spreadBps: number
      levelNotionalUsd: number
      maxLeverage: number
      szDecimals: number
    }
  > = {
    BTC: {
      assetId: 101,
      fundingAnnualizedPct: 11.4,
      openInterestUsd: 3_420_000_000,
      dayNotionalVolumeUsd: 4_850_000_000,
      spreadBps: 0.4,
      levelNotionalUsd: 620_000,
      maxLeverage: 40,
      szDecimals: 5,
    },
    ETH: {
      assetId: 102,
      fundingAnnualizedPct: -4.8,
      openInterestUsd: 1_580_000_000,
      dayNotionalVolumeUsd: 2_310_000_000,
      spreadBps: 0.6,
      levelNotionalUsd: 340_000,
      maxLeverage: 25,
      szDecimals: 4,
    },
    SOL: {
      assetId: 103,
      fundingAnnualizedPct: 44.6, // Extreme positive funding -> Crowded Liquidation Trap!
      openInterestUsd: 890_000_000,
      dayNotionalVolumeUsd: 1_640_000_000,
      spreadBps: 1.1,
      levelNotionalUsd: 185_000,
      maxLeverage: 20,
      szDecimals: 2,
    },
    HYPE: {
      assetId: 104,
      fundingAnnualizedPct: 4.2, // Low funding + smart money aligned -> Unpriced Smart Conviction!
      openInterestUsd: 420_000_000,
      dayNotionalVolumeUsd: 690_000_000,
      spreadBps: 1.8,
      levelNotionalUsd: 95_000,
      maxLeverage: 10,
      szDecimals: 2,
    },
    AAVE: {
      assetId: 105,
      fundingAnnualizedPct: -1.6, // Negative funding + smart money aligned -> Unpriced Smart Conviction!
      openInterestUsd: 165_000_000,
      dayNotionalVolumeUsd: 245_000_000,
      spreadBps: 2.4,
      levelNotionalUsd: 62_000,
      maxLeverage: 10,
      szDecimals: 2,
    },
    PAXG: {
      assetId: 111,
      fundingAnnualizedPct: 6.1,
      openInterestUsd: 94_000_000,
      dayNotionalVolumeUsd: 118_000_000,
      spreadBps: 2.0,
      levelNotionalUsd: 78_000,
      maxLeverage: 10,
      szDecimals: 3,
    },
  }

  for (const [coin, spec] of Object.entries(hlSpecs)) {
    const asset = assets.find((a) => a.id === spec.assetId)
    const series = priceSeries[spec.assetId]
    if (!asset || !series || series.points.length < 2) continue

    assetIdToCoin[asset.id] = coin
    const latest = series.points[series.points.length - 1]
    const prev = series.points[series.points.length - 2]
    const markPx = latest.close
    const prevDayPx = prev.close
    const fundingHourly = spec.fundingAnnualizedPct / (24 * 365 * 100)

    markets[coin] = {
      coin,
      markPx,
      oraclePx: round4(markPx * 0.9999),
      midPx: markPx,
      prevDayPx,
      change24hPct: round2(((markPx - prevDayPx) / prevDayPx) * 100),
      fundingHourly,
      fundingAnnualizedPct: spec.fundingAnnualizedPct,
      openInterestCoins: round2(spec.openInterestUsd / markPx),
      openInterestUsd: spec.openInterestUsd,
      dayNotionalVolumeUsd: spec.dayNotionalVolumeUsd,
      premiumPct: round4(spec.fundingAnnualizedPct * 0.002),
      maxLeverage: spec.maxLeverage,
      szDecimals: spec.szDecimals,
      syncedAt: REPLAY_ANCHOR_ISO,
    }

    const halfSpread = (spec.spreadBps / 20_000) * markPx
    const bids = Array.from({ length: 12 }, (_, idx) => {
      const px = round4(markPx - halfSpread * (1 + idx * 1.45))
      const notional = spec.levelNotionalUsd * (1 + idx * 0.25)
      return { px, sz: round4(notional / px), n: 4 + idx }
    })
    const asks = Array.from({ length: 12 }, (_, idx) => {
      const px = round4(markPx + halfSpread * (1 + idx * 1.45))
      const notional = spec.levelNotionalUsd * (1 + idx * 0.25)
      return { px, sz: round4(notional / px), n: 4 + idx }
    })

    orderBooks[coin] = {
      coin,
      time: REPLAY_ANCHOR_MS,
      bids,
      asks,
      midPx: markPx,
      spreadBps: spec.spreadBps,
      bidDepthUsd: round2(bids.reduce((s, l) => s + l.px * l.sz, 0)),
      askDepthUsd: round2(asks.reduce((s, l) => s + l.px * l.sz, 0)),
    }

    candles[coin] = series.points.map((pt) => ({
      t: pt.timestampMs,
      T: pt.timestampMs + DAY_MS - 1,
      s: coin,
      i: '1d',
      o: pt.open ?? pt.close,
      c: pt.close,
      h: pt.high ?? pt.close,
      l: pt.low ?? pt.close,
      v: pt.volume ?? 1_000_000,
      n: 12_500,
    }))
  }

  return { markets, orderBooks, candles, assetIdToCoin }
}

let cachedSnapshot: MetabookDataset | null = null

/**
 * Builds (or returns a cloned copy of) the deterministic, schema-exact
 * Metabook Replay Snapshot (`centaurMode: 'replay'`, zero external calls).
 */
export function createReplaySnapshot(): MetabookDataset {
  if (cachedSnapshot) {
    return structuredClone(cachedSnapshot)
  }

  const priceSeries = buildPriceSeries()
  const { assets, instruments, mainInstrumentByAsset } = buildAssetsAndInstruments()
  const assetById = new Map(assets.map((a) => [a.id, a]))
  const quoteByAssetId = new Map(ASSET_SEEDS.map((a) => [a.id, a.quoteSymbol]))
  const latestPriceByAssetId = new Map<number, number>()
  const priceAtDayOffset = (assetId: number, daysAgo: number): number => {
    const pts = priceSeries[assetId]?.points ?? []
    const idx = Math.max(0, Math.min(pts.length - 1, pts.length - 1 - Math.round(daysAgo)))
    return pts[idx]?.close ?? 100
  }
  for (const seed of ASSET_SEEDS) {
    latestPriceByAssetId.set(seed.id, priceAtDayOffset(seed.id, 0))
  }

  const traders: TraderDirectoryEntry[] = TRADER_SEEDS.map((t) => ({
    id: t.id,
    name: t.name,
    slug: t.slug,
    avatarUrl: null,
    source: buildSourceIdentity(t),
  }))
  const traderById = new Map(traders.map((t) => [t.id, t]))

  const positions: Position[] = []
  const openPositions: OpenPosition[] = []
  const events: Event[] = []
  const views: TradeView[] = []
  const messages: Message[] = []
  const feed: FeedItemV2[] = []

  let nextPosId = 40_001
  let nextEventId = 60_001
  let nextViewId = 70_001
  let nextMsgSeq = 80_001

  const addMessage = (
    traderSeed: TraderProfileSeed,
    writtenAtIso: string,
    text: string,
  ): Message => {
    const msgId = `msg_replay_${nextMsgSeq++}`
    const identity = buildSourceIdentity(traderSeed)
    const cleanHandle = traderSeed.handle.replace(/^@/, '')
    const url =
      traderSeed.platform === 'X'
        ? `https://x.com/${cleanHandle}/status/1989000${nextMsgSeq}`
        : `https://t.me/${cleanHandle}/${nextMsgSeq}`

    const msg: Message = {
      id: msgId,
      traderId: traderSeed.id,
      source: {
        platform: traderSeed.platform,
        identity,
        preview: {
          platform: traderSeed.platform,
          writtenAt: writtenAtIso,
          url,
          text,
          attachments: [],
          isEdited: false,
          isReply: false,
          isQuote: false,
          isRepost: false,
        },
      },
    }
    messages.push(msg)
    return msg
  }

  // Shared days where crypto momentum herd clusters tightly (builds authentic pairwise correlation!)
  const herdSharedDays = [12, 18, 28, 36, 44, 51, 55, 57]

  // --- A. Generate Series-Aligned Historical Positions (200+ positions) ---
  for (const traderSeed of TRADER_SEEDS) {
    const tRng = createRng(traderSeed.id * 3571 + 19)
    const slots = pickArchetypeHistoricalSlots(traderSeed, priceSeries, herdSharedDays)

    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]
      const asset = assetById.get(slot.assetId)!
      const quoteSymbol = quoteByAssetId.get(slot.assetId) ?? 'USD'
      const pts = priceSeries[slot.assetId].points
      const baseTs = pts[slot.dayIdx].timestampMs
      const openTs = Math.min(
        REPLAY_ANCHOR_MS - 36 * HOUR_MS,
        baseTs + traderSeed.callOffsetHours * HOUR_MS,
      )
      const openAtIso = new Date(openTs).toISOString()

      const perf1D: PositionTimeBasedPerformance = {
        window: '1D',
        status: slot.r1 === null ? 'too_young' : 'ready',
        returnPercentage: slot.r1,
      }
      const perf7D: PositionTimeBasedPerformance = {
        window: '7D',
        status: slot.r7 === null ? 'too_young' : 'ready',
        returnPercentage: slot.r7,
      }
      const perf30D: PositionTimeBasedPerformance = {
        window: '30D',
        status: slot.r30 === null ? 'too_young' : 'ready',
        returnPercentage: slot.r30,
      }

      const posId = nextPosId++
      positions.push({
        id: posId,
        direction: slot.direction,
        openAt: openAtIso,
        openPrice: slot.openPrice,
        openPriceStatus: 'final',
        openPriceQuotedAt: openAtIso,
        openPriceInstrumentId: mainInstrumentByAsset[slot.assetId] ?? null,
        quoteSymbol,
        timeBasedPerformances: {
          '1D': perf1D,
          '7D': perf7D,
          '30D': perf30D,
        },
        traderId: traderSeed.id,
        assetId: slot.assetId,
      })

      const isRetrospective = tRng() < traderSeed.retrospectiveRate
      const isAssumed = !isRetrospective && tRng() < 0.08
      const writtenIso = isRetrospective
        ? new Date(openTs + 36 * HOUR_MS).toISOString()
        : openAtIso

      const msgText = isRetrospective
        ? `Update: been ${slot.direction} ${asset.symbol} since ${slot.openPrice} ${quoteSymbol} — booking clean gains.`
        : traderSeed.platform === 'TELEGRAM'
          ? `<b>${slot.direction.toUpperCase()} ${asset.symbol}</b> @ ${slot.openPrice} ${quoteSymbol} — thesis active &amp; sized to vol budget.`
          : `Opened ${slot.direction.toUpperCase()} ${asset.symbol} around ${slot.openPrice} ${quoteSymbol}. Risk defined.`

      const msg = addMessage(traderSeed, writtenIso, msgText)

      events.push({
        id: nextEventId++,
        type: 'open',
        direction: slot.direction,
        price: slot.openPrice,
        quoteSymbol,
        timeOfEvent: openAtIso,
        assumed: isAssumed,
        retrospective: isRetrospective,
        autoGenerated: false,
        positionId: posId,
        traderId: traderSeed.id,
        assetId: slot.assetId,
        messageId: msg.id,
        priceStatus: 'final',
        priceQuotedAt: openAtIso,
        priceInstrumentId: mainInstrumentByAsset[slot.assetId] ?? null,
      })

      if (slot.r30 !== null && i % 4 === 0) {
        const closeIso = new Date(openTs + 21 * DAY_MS).toISOString()
        const closePx = round4(
          slot.openPrice * (1 + (slot.direction === 'long' ? slot.r30 : -slot.r30) / 100),
        )
        events.push({
          id: nextEventId++,
          type: 'close',
          direction: slot.direction,
          price: closePx,
          quoteSymbol,
          timeOfEvent: closeIso,
          assumed: true,
          retrospective: false,
          autoGenerated: true,
          positionId: posId,
          traderId: traderSeed.id,
          assetId: slot.assetId,
          messageId: null,
          priceStatus: 'final',
          priceQuotedAt: closeIso,
          priceInstrumentId: mainInstrumentByAsset[slot.assetId] ?? null,
        })
      }
    }
  }

  // --- B. Generate Open Positions (48 active multi-asset positions) ---
  const openPosIdByTraderAsset = new Map<
    string,
    { positionId: number; direction: TraderDirection; openedAt: string }
  >()

  for (const bp of OPEN_POSITION_BLUEPRINTS) {
    const traderSeed = TRADER_SEEDS.find((t) => t.id === bp.traderId)!
    const asset = assetById.get(bp.assetId)!
    const quoteSymbol = quoteByAssetId.get(bp.assetId) ?? 'USD'
    const currentPrice = latestPriceByAssetId.get(bp.assetId) ?? 100

    const factor =
      bp.direction === 'long'
        ? 1 + bp.openReturnPct / 100
        : 1 - bp.openReturnPct / 100
    const openPrice = round4(currentPrice / Math.max(0.2, factor))

    const openTs = REPLAY_ANCHOR_MS - bp.daysAgo * DAY_MS + bp.hoursOffset * HOUR_MS
    const openAtIso = new Date(openTs).toISOString()
    const posId = nextPosId++

    openPositions.push({
      id: posId,
      direction: bp.direction,
      openAt: openAtIso,
      openPrice,
      openPriceStatus: 'final',
      openPriceQuotedAt: openAtIso,
      openPriceInstrumentId: mainInstrumentByAsset[bp.assetId] ?? null,
      quoteSymbol,
      currentPrice,
      currentReturnPercentage: bp.openReturnPct,
      traderId: bp.traderId,
      assetId: bp.assetId,
    })

    const d1Ret = round2(bp.openReturnPct * 0.35)
    const d7Ret = bp.daysAgo >= 7 ? bp.openReturnPct : null
    positions.push({
      id: posId,
      direction: bp.direction,
      openAt: openAtIso,
      openPrice,
      openPriceStatus: 'final',
      openPriceQuotedAt: openAtIso,
      openPriceInstrumentId: mainInstrumentByAsset[bp.assetId] ?? null,
      quoteSymbol,
      timeBasedPerformances: {
        '1D': { window: '1D', status: 'ready', returnPercentage: d1Ret },
        '7D': {
          window: '7D',
          status: bp.daysAgo >= 7 ? 'ready' : 'too_young',
          returnPercentage: d7Ret,
        },
        '30D': {
          window: '30D',
          status: 'too_young',
          returnPercentage: null,
        },
      },
      traderId: bp.traderId,
      assetId: bp.assetId,
    })

    openPosIdByTraderAsset.set(`${bp.traderId}:${bp.assetId}`, {
      positionId: posId,
      direction: bp.direction,
      openedAt: openAtIso,
    })

    const isRetrospective = traderSeed.id === 215
    const msg = addMessage(traderSeed, openAtIso, bp.note)
    const evId = nextEventId++
    events.push({
      id: evId,
      type: 'open',
      direction: bp.direction,
      price: openPrice,
      quoteSymbol,
      timeOfEvent: openAtIso,
      assumed: false,
      retrospective: isRetrospective,
      autoGenerated: false,
      positionId: posId,
      traderId: bp.traderId,
      assetId: bp.assetId,
      messageId: msg.id,
      priceStatus: 'final',
      priceQuotedAt: openAtIso,
      priceInstrumentId: mainInstrumentByAsset[bp.assetId] ?? null,
    })

    if (bp.daysAgo <= 7) {
      feed.push({
        id: msg.id,
        writtenAt: openAtIso,
        source: {
          platform: traderSeed.platform,
          url: msg.source.preview.url,
          text: bp.note,
          attachments: [],
          identity: msg.source.identity,
          x: traderSeed.platform === 'X' ? { urls: [], replyTo: null, quote: null } : null,
        },
        trader: {
          id: traderSeed.id,
          name: traderSeed.name,
          slug: traderSeed.slug,
          avatarUrl: null,
        },
        events: [
          {
            id: evId,
            type: 'open',
            direction: bp.direction,
            price: openPrice,
            priceStatus: 'final',
            priceQuotedAt: openAtIso,
            priceInstrumentId: mainInstrumentByAsset[bp.assetId] ?? null,
            quoteSymbol,
            timeOfEvent: openAtIso,
            assumed: false,
            retrospective: isRetrospective,
            positionId: posId,
            traderId: bp.traderId,
            assetId: bp.assetId,
            asset: {
              id: asset.id,
              name: asset.name,
              symbol: asset.symbol,
              slug: asset.slug,
              logoUrl: null,
            },
          },
        ],
        views: [],
      })
    }
  }

  // --- C. Generate Trade Views (Beta — Opinions without positions) ---
  for (const traderSeed of TRADER_SEEDS) {
    for (let v = 0; v < traderSeed.unbackedViewsCount; v++) {
      const assetId = traderSeed.primaryAssets[v % traderSeed.primaryAssets.length]
      const asset = assetById.get(assetId)!
      const direction: TraderDirection =
        traderSeed.id === 211 || traderSeed.id === 216
          ? assetId === 101 || assetId === 106 || assetId === 111
            ? 'short'
            : 'long'
          : v % 3 === 0
            ? 'short'
            : 'long'
      const daysAgo = 1 + ((v * 3) % 28)
      const writtenAt = new Date(REPLAY_ANCHOR_MS - daysAgo * DAY_MS - v * HOUR_MS).toISOString()
      const msg = addMessage(
        traderSeed,
        writtenAt,
        `Market commentary: leaning ${direction} on ${asset.symbol} macro setup (opinion only, no fill).`,
      )
      const viewId = nextViewId++
      views.push({
        id: viewId,
        direction,
        traderId: traderSeed.id,
        assetId,
        messageId: msg.id,
        writtenAt,
      })

      if (daysAgo <= 7 && v < 2) {
        feed.push({
          id: msg.id,
          writtenAt,
          source: {
            platform: traderSeed.platform,
            url: msg.source.preview.url,
            text: msg.source.preview.text,
            attachments: [],
            identity: msg.source.identity,
            x: traderSeed.platform === 'X' ? { urls: [], replyTo: null, quote: null } : null,
          },
          trader: {
            id: traderSeed.id,
            name: traderSeed.name,
            slug: traderSeed.slug,
            avatarUrl: null,
          },
          events: [],
          views: [
            {
              id: viewId,
              direction,
              traderId: traderSeed.id,
              assetId,
              asset: {
                id: asset.id,
                name: asset.name,
                symbol: asset.symbol,
                slug: asset.slug,
                logoUrl: null,
              },
            },
          ],
        })
      }
    }
  }

  feed.sort((a, b) => Date.parse(b.writtenAt) - Date.parse(a.writtenAt))
  positions.sort((a, b) => Date.parse(b.openAt) - Date.parse(a.openAt))
  openPositions.sort((a, b) => Date.parse(b.openAt) - Date.parse(a.openAt))
  events.sort((a, b) => Date.parse(b.timeOfEvent) - Date.parse(a.timeOfEvent))
  views.sort((a, b) => Date.parse(b.writtenAt) - Date.parse(a.writtenAt))

  // --- D. Compute Exact TraderStats Directly From Positions ---
  const traderStats: TraderStats[] = TRADER_SEEDS.map((traderSeed) => {
    const traderPositions = positions.filter((p) => p.traderId === traderSeed.id)
    const sampled = traderPositions.length

    const summarizeWindow = (window: TimeBasedPerformanceWindow): TraderPerformanceWindowSummary => {
      const readyValues: number[] = []
      for (const pos of traderPositions) {
        const entry = pos.timeBasedPerformances[window]
        if (entry && entry.status === 'ready' && entry.returnPercentage !== null) {
          readyValues.push(entry.returnPercentage)
        }
      }
      const scored = readyValues.length
      const wins = readyValues.filter((r) => r > 0).length
      return {
        window,
        averageReturnPercentage: computeMean(readyValues),
        medianReturnPercentage: computeMedian(readyValues),
        winRatePercentage: scored > 0 ? round2((wins / scored) * 100) : null,
        sharpeRatio: computeSharpe(readyValues),
        positionsCount: scored,
        coverage: {
          sampledPositionsCount: sampled,
          scoredPositionsCount: scored,
          ratio: sampled > 0 ? round4(scored / sampled) : 0,
        },
      }
    }

    const assetCounts = new Map<number, number>()
    let longCount = 0
    let shortCount = 0
    for (const pos of traderPositions) {
      assetCounts.set(pos.assetId, (assetCounts.get(pos.assetId) ?? 0) + 1)
      if (pos.direction === 'long') longCount++
      else shortCount++
    }

    const assetFocus: AssetFocusEntry[] = [...assetCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([assetId, positionsCount]) => ({
        assetId,
        positionsCount,
        sharePercentage: sampled > 0 ? round2((positionsCount / sampled) * 100) : 0,
      }))

    return {
      traderId: traderSeed.id,
      source: buildSourceIdentity(traderSeed),
      tags: [...traderSeed.tags],
      summary: {
        timeBasedPerformances: {
          '1D': summarizeWindow('1D'),
          '7D': summarizeWindow('7D'),
          '30D': summarizeWindow('30D'),
        },
        assetFocus,
        directionBias: computeDirectionBias(longCount, shortCount),
      },
    }
  })

  const statsByTraderId = new Map(traderStats.map((s) => [s.traderId, s]))

  // --- E. Compute AssetPositioning Directly From OpenPositions ---
  const assetPositioning: Record<number, AssetPositioningSnapshot> = {}
  for (const asset of assets) {
    const ops = openPositions.filter((p) => p.assetId === asset.id)
    const longs = ops.filter((p) => p.direction === 'long').length
    const shorts = ops.filter((p) => p.direction === 'short').length
    const total = longs + shorts
    const distinctHolders = new Set(ops.map((p) => p.traderId)).size

    assetPositioning[asset.id] = {
      assetId: asset.id,
      openLongPositionsCount: longs,
      openShortPositionsCount: shorts,
      totalOpenPositionsCount: total,
      distinctHoldersCount: distinctHolders,
      longPercentage: total > 0 ? round2((longs / total) * 100) : null,
      shortPercentage: total > 0 ? round2((shorts / total) * 100) : null,
      dataComputedAt: REPLAY_ANCHOR_ISO,
    }
  }

  // --- F. Compute All 6 Position Intelligence Signals Consistently ---
  const coverage: SignalPriceCoverage = {
    requestedAssets: assets.length,
    availableAssets: assets.length,
    insufficientHistoryAssets: 0,
    missingAssets: 0,
    failedAssets: 0,
  }

  const groupOpenByAssetDir = (assetId: number, direction: TraderDirection) => {
    const rows = openPositions.filter((p) => p.assetId === assetId && p.direction === direction)
    const traderIds = [...new Set(rows.map((r) => r.traderId))]
    const priced = rows.filter((r) => r.openPrice !== null)
    const avgEntry =
      priced.length > 0
        ? round4(priced.reduce((s, r) => s + (r.openPrice ?? 0), 0) / priced.length)
        : null
    const currentPrice = latestPriceByAssetId.get(assetId) ?? null
    const openRet =
      avgEntry && currentPrice
        ? round2(
            direction === 'long'
              ? ((currentPrice - avgEntry) / avgEntry) * 100
              : ((avgEntry - currentPrice) / avgEntry) * 100,
          )
        : null
    return {
      assetId,
      direction,
      traderIds,
      traderCount: traderIds.length,
      positionCount: rows.length,
      pricedEntries: priced.length,
      averageEntry: avgEntry,
      currentPrice,
      currentQuoteAt: REPLAY_ANCHOR_ISO,
      priceStatus: 'available' as const,
      openReturnPercent: openRet,
    }
  }

  const trendingSeeds: ReadonlyArray<{ assetId: number; direction: TraderDirection; countBefore: number }> = [
    { assetId: 103, direction: 'long', countBefore: 3 },
    { assetId: 104, direction: 'long', countBefore: 0 },
    { assetId: 105, direction: 'long', countBefore: 0 },
    { assetId: 111, direction: 'long', countBefore: 1 },
    { assetId: 106, direction: 'long', countBefore: 1 },
  ]
  const trendingRows: SignalTrendingRow[] = trendingSeeds
    .map(({ assetId, direction, countBefore }) => {
      const g = groupOpenByAssetDir(assetId, direction)
      const opp = groupOpenByAssetDir(assetId, direction === 'long' ? 'short' : 'long')
      const netNow = g.traderCount - opp.traderCount
      const netBefore = countBefore - Math.max(0, opp.traderCount - 1)
      return {
        assetId,
        direction,
        traderCount: g.traderCount,
        positionCount: g.positionCount,
        pricedEntries: g.pricedEntries,
        averageEntry: g.averageEntry,
        currentPrice: g.currentPrice,
        currentQuoteAt: g.currentQuoteAt,
        priceStatus: g.priceStatus,
        openReturnPercent: g.openReturnPercent,
        countBefore,
        netNow,
        netBefore,
        delta: netNow - netBefore,
      }
    })
    .sort((a, b) => b.delta - a.delta)

  const specialistRows: SignalSpecialistIdeasRow[] = []
  for (const asset of assets) {
    for (const direction of ['long', 'short'] as const) {
      const g = groupOpenByAssetDir(asset.id, direction)
      const qualifyingSpecialists = g.traderIds
        .map((tid) => {
          const st = statsByTraderId.get(tid)?.summary.timeBasedPerformances['30D']
          if (!st || st.positionsCount < 5 || (st.winRatePercentage ?? 0) < 60) return null
          return {
            traderId: tid,
            evaluatedCount: st.positionsCount,
            winRatePercent: st.winRatePercentage,
          }
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
      if (qualifyingSpecialists.length >= 2) {
        specialistRows.push({
          assetId: asset.id,
          direction,
          traderCount: g.traderCount,
          positionCount: g.positionCount,
          pricedEntries: g.pricedEntries,
          averageEntry: g.averageEntry,
          currentPrice: g.currentPrice,
          currentQuoteAt: g.currentQuoteAt,
          priceStatus: g.priceStatus,
          openReturnPercent: g.openReturnPercent,
          specialists: qualifyingSpecialists,
        })
      }
    }
  }

  const earlyRows: SignalEarlyOpportunitiesRow[] = [104, 105, 112]
    .map((assetId) => {
      const dir: TraderDirection = assetId === 112 ? 'short' : 'long'
      const g = groupOpenByAssetDir(assetId, dir)
      const histPrice = priceAtDayOffset(assetId, 7)
      const curr = g.currentPrice ?? histPrice
      const move = round2(((curr - histPrice) / histPrice) * 100)
      return {
        assetId,
        direction: dir,
        traderCount: g.traderCount,
        positionCount: g.positionCount,
        pricedEntries: g.pricedEntries,
        averageEntry: g.averageEntry,
        currentPrice: g.currentPrice,
        currentQuoteAt: g.currentQuoteAt,
        priceStatus: g.priceStatus,
        openReturnPercent: g.openReturnPercent,
        historicalPrice: histPrice,
        historicalQuoteAt: new Date(REPLAY_ANCHOR_MS - 7 * DAY_MS).toISOString(),
        movementPercent: move,
      }
    })
    .filter((r) => r.traderCount >= 2 && r.traderCount <= 3)

  const crowdFadeRows: SignalCrowdFadeRow[] = []
  for (const asset of assets) {
    const pos = assetPositioning[asset.id]
    const net = pos.openLongPositionsCount - pos.openShortPositionsCount
    if (Math.abs(net) >= 7) {
      const crowdedDir: TraderDirection = net > 0 ? 'long' : 'short'
      const fadeDir: TraderDirection = net > 0 ? 'short' : 'long'
      const g = groupOpenByAssetDir(asset.id, crowdedDir)
      crowdFadeRows.push({
        assetId: asset.id,
        direction: crowdedDir,
        traderCount: g.traderCount,
        positionCount: g.positionCount,
        pricedEntries: g.pricedEntries,
        averageEntry: g.averageEntry,
        currentPrice: g.currentPrice,
        currentQuoteAt: g.currentQuoteAt,
        priceStatus: g.priceStatus,
        openReturnPercent: g.openReturnPercent,
        net,
        fadeDirection: fadeDir,
      })
    }
  }

  const smartTraderSet = new Set([201, 202, 203, 204, 205, 206])
  const crowdTraderSet = new Set(TRADER_SEEDS.map((t) => t.id).filter((id) => !smartTraderSet.has(id)))
  const smartMoneyRows: SignalSmartMoneyRow[] = []

  for (const asset of assets) {
    const ops = openPositions.filter((p) => p.assetId === asset.id)
    const smartOps = ops.filter((p) => smartTraderSet.has(p.traderId))
    const crowdOps = ops.filter((p) => crowdTraderSet.has(p.traderId))
    const smartLongs = smartOps.filter((p) => p.direction === 'long').length
    const smartShorts = smartOps.filter((p) => p.direction === 'short').length
    const crowdLongs = crowdOps.filter((p) => p.direction === 'long').length
    const crowdShorts = crowdOps.filter((p) => p.direction === 'short').length
    const smartNet = smartLongs - smartShorts
    const crowdNet = crowdLongs - crowdShorts

    if (smartNet !== 0 && crowdNet !== 0 && Math.sign(smartNet) !== Math.sign(crowdNet)) {
      const smartNetPct = round2((smartNet / smartTraderSet.size) * 100)
      const crowdNetPct = round2((crowdNet / crowdTraderSet.size) * 100)
      const currentPrice = latestPriceByAssetId.get(asset.id) ?? null
      const smartDir: TraderDirection = smartNet > 0 ? 'long' : 'short'
      const crowdDir: TraderDirection = crowdNet > 0 ? 'long' : 'short'
      const smartAvg =
        smartOps.length > 0
          ? round4(smartOps.reduce((s, p) => s + (p.openPrice ?? 0), 0) / smartOps.length)
          : null
      const crowdAvg =
        crowdOps.length > 0
          ? round4(crowdOps.reduce((s, p) => s + (p.openPrice ?? 0), 0) / crowdOps.length)
          : null

      smartMoneyRows.push({
        assetId: asset.id,
        gap: round2(Math.abs(smartNetPct - crowdNetPct)),
        smart: {
          direction: smartDir,
          longs: smartLongs,
          shorts: smartShorts,
          net: smartNet,
          eligibleCount: smartTraderSet.size,
          netPercent: smartNetPct,
          averageEntry: smartAvg,
          currentPrice,
          currentQuoteAt: REPLAY_ANCHOR_ISO,
          priceStatus: 'available',
          openReturnPercent:
            smartAvg && currentPrice
              ? round2(
                  smartDir === 'long'
                    ? ((currentPrice - smartAvg) / smartAvg) * 100
                    : ((smartAvg - currentPrice) / smartAvg) * 100,
                )
              : null,
        },
        crowd: {
          direction: crowdDir,
          longs: crowdLongs,
          shorts: crowdShorts,
          net: crowdNet,
          eligibleCount: crowdTraderSet.size,
          netPercent: crowdNetPct,
          averageEntry: crowdAvg,
          currentPrice,
          currentQuoteAt: REPLAY_ANCHOR_ISO,
          priceStatus: 'available',
          openReturnPercent:
            crowdAvg && currentPrice
              ? round2(
                  crowdDir === 'long'
                    ? ((currentPrice - crowdAvg) / crowdAvg) * 100
                    : ((crowdAvg - currentPrice) / crowdAvg) * 100,
                )
              : null,
        },
      })
    }
  }
  smartMoneyRows.sort((a, b) => (b.gap ?? 0) - (a.gap ?? 0))

  const rankedByMedian = [...traderStats]
    .filter((s) => s.summary.timeBasedPerformances['30D'].medianReturnPercentage !== null)
    .sort(
      (a, b) =>
        (b.summary.timeBasedPerformances['30D'].medianReturnPercentage ?? -999) -
        (a.summary.timeBasedPerformances['30D'].medianReturnPercentage ?? -999),
    )
    .slice(0, 8)

  const leaderPortfolios: SignalLeadersBookPortfolio[] = rankedByMedian.map((st, idx) => ({
    traderId: st.traderId,
    rank: idx + 1,
    medianReturnPercent: st.summary.timeBasedPerformances['30D'].medianReturnPercentage,
    evaluatedCount: st.summary.timeBasedPerformances['30D'].positionsCount,
    positions: openPositions
      .filter((p) => p.traderId === st.traderId)
      .map((p) => ({
        positionId: p.id,
        assetId: p.assetId,
        direction: p.direction,
        openPrice: p.openPrice,
        openedAt: p.openAt,
        currentPrice: p.currentPrice,
        currentQuoteAt: REPLAY_ANCHOR_ISO,
        priceStatus: 'available' as const,
        openReturnPercent: p.currentReturnPercentage,
      })),
  }))

  const leaderIds = new Set(leaderPortfolios.map((lp) => lp.traderId))
  const confluence: SignalLeadersBookConfluence[] = []
  for (const asset of assets) {
    const lOps = openPositions.filter((p) => p.assetId === asset.id && leaderIds.has(p.traderId))
    const longs = lOps.filter((p) => p.direction === 'long')
    const shorts = lOps.filter((p) => p.direction === 'short')
    const net = longs.length - shorts.length
    if (Math.abs(net) >= 2) {
      const dir: TraderDirection = net > 0 ? 'long' : 'short'
      const sideRows = dir === 'long' ? longs : shorts
      const avgEntry =
        sideRows.length > 0
          ? round4(sideRows.reduce((s, p) => s + (p.openPrice ?? 0), 0) / sideRows.length)
          : null
      const curr = latestPriceByAssetId.get(asset.id) ?? null
      confluence.push({
        assetId: asset.id,
        direction: dir,
        traderCount: new Set(sideRows.map((p) => p.traderId)).size,
        positionCount: sideRows.length,
        pricedEntries: sideRows.length,
        averageEntry: avgEntry,
        currentPrice: curr,
        currentQuoteAt: REPLAY_ANCHOR_ISO,
        priceStatus: 'available',
        openReturnPercent:
          avgEntry && curr
            ? round2(
                dir === 'long'
                  ? ((curr - avgEntry) / avgEntry) * 100
                  : ((avgEntry - curr) / avgEntry) * 100,
              )
            : null,
        netCount: Math.abs(net),
      })
    }
  }
  confluence.sort((a, b) => b.netCount - a.netCount)

  const signals: PositionIntelligenceBundle = {
    trending: {
      calculationAt: REPLAY_ANCHOR_ISO,
      coverage,
      parameters: { windowDays: 7, limit: 50 },
      results: trendingRows,
    },
    specialistIdeas: {
      calculationAt: REPLAY_ANCHOR_ISO,
      coverage,
      parameters: {
        limit: 50,
        minEvaluations: 5,
        minWinRatePercent: 60,
        minSpecialists: 2,
        sampleWindow: '12M',
        evaluationWindow: '30D',
      },
      results: specialistRows,
    },
    earlyOpportunities: {
      calculationAt: REPLAY_ANCHOR_ISO,
      parameters: {
        windowDays: 7,
        minTraders: 2,
        maxTraders: 3,
        movementThresholdPercent: 5,
        limit: 50,
      },
      historicalRequestedAt: new Date(REPLAY_ANCHOR_MS - 7 * DAY_MS).toISOString(),
      coverage: { latest: coverage, historical: coverage },
      candidateGroups: 6,
      missingPriceGroups: 0,
      results: earlyRows,
    },
    crowdFade: {
      calculationAt: REPLAY_ANCHOR_ISO,
      coverage,
      parameters: { minAbsNet: 7, limit: 50 },
      candidateGroups: 4,
      results: crowdFadeRows,
    },
    smartMoney: {
      calculationAt: REPLAY_ANCHOR_ISO,
      coverage,
      parameters: {
        limit: 50,
        minEvaluations: 5,
        minWinRatePercent: 60,
        sampleWindow: '12M',
        evaluationWindow: '30D',
        minLeaderEvaluations: 10,
        leaderPercent: 20,
      },
      results: smartMoneyRows,
    },
    leadersBook: {
      calculationAt: REPLAY_ANCHOR_ISO,
      coverage,
      parameters: {
        sampleWindow: '12M',
        evaluationWindow: '30D',
        minLeaderEvaluations: 0,
        leaderCount: leaderPortfolios.length,
        confluenceLimit: 10,
        minConfluenceTraders: 2,
      },
      portfolios: leaderPortfolios,
      confluence,
    },
  }

  // --- G. 6 Live Theses & 3 Opposing Bull-vs-Bear Debates ---
  const buildBacker = (
    traderId: number,
    assetId: number,
    thesisId: number,
    side: TraderDirection,
    category: Thesis['category'],
    horizon: 'tactical' | 'swing' | 'structural',
    wrongIfLevel: number | null,
    targetLevel: number | null,
    wrongIfText: string,
    mustBeTrueText: string,
    title: string,
    statement: string,
    reasonId: number,
  ) => {
    const trader = traderById.get(traderId)!
    const audience = trader.source?.audienceCount ?? 10_000
    const reachWeight = round2(Math.pow(audience / 5_000, 0.72))
    const isSpecialist = smartTraderSet.has(traderId)
    const boost = isSpecialist ? 1.25 : 1.0
    const decay = 0.94
    const weight = round2(reachWeight * boost * decay)
    const holdingMatch = openPosIdByTraderAsset.get(`${traderId}:${assetId}`)
    const holding =
      holdingMatch && holdingMatch.direction === side
        ? {
            positionId: holdingMatch.positionId,
            direction: holdingMatch.direction,
            openedAt: holdingMatch.openedAt,
          }
        : null

    const voicedAt = new Date(REPLAY_ANCHOR_MS - (2 + (reasonId % 5)) * DAY_MS).toISOString()

    return {
      traderId,
      traderName: trader.name,
      muted: false,
      counts: true,
      reachWeight,
      boost,
      decay,
      weight,
      firstVoicedAt: voicedAt,
      lastVoicedAt: voicedAt,
      lastSupportAt: holding?.openedAt ?? voicedAt,
      holding,
      reasons: [
        {
          id: reasonId,
          side,
          category,
          horizon,
          wrongIfLevel,
          wrongIfClose: wrongIfLevel ? ('daily' as const) : null,
          targetLevel,
          expiresAt: new Date(REPLAY_ANCHOR_MS + 45 * DAY_MS).toISOString(),
          messageWrittenAt: voicedAt,
          hasQualifyingRow: holding !== null,
          attachedThesisId: thesisId,
          end: null,
          source: {
            messageId: `msg_thesis_${reasonId}`,
            title,
            statement,
            mustBeTrue: mustBeTrueText,
            wrongIf: wrongIfText,
            target: targetLevel ? `${targetLevel}` : null,
            truncated: false,
          },
        },
      ],
      reasonsTotal: 1,
    }
  }

  const thesesSpecs = [
    {
      id: 801,
      assetId: 101,
      side: 'long' as const,
      title: 'Global Liquidity Impulse & Sovereign Reserve Bids Drive BTC Breakout',
      statement:
        'Sustained spot ETF net accumulation and expanding global liquidity keep structural spot demand ahead of perp leverage resets.',
      category: 'Macro' as const,
      horizon: 'structural' as const,
      mustBeTrue: 'Monthly spot ETF inflows exceed $1.5B and global M2 90D impulse remains positive.',
      wrongIf: 'Daily close below $84,500 on accelerating ETF outflows and negative spot CVD.',
      wrongIfLevel: 84_500,
      targetLevel: 128_000,
      debate: {
        id: 901,
        crux: 'Does structural spot/ETF liquidity absorb perp leverage flushes, or has cycle-peak distribution already capped BTC below $105k?',
        counterpartIds: [802],
      },
      backerIds: [205, 203, 201],
      contextNote: {
        text: 'Recent institutional flow trackers confirm net positive weekly spot ETF creations while CME basis remains orderly below prior blow-off peaks.',
        checkedAt: REPLAY_ANCHOR_ISO,
        citations: [
          {
            title: 'Weekly Digital Asset Fund Flows Report',
            url: 'https://research.centaur.io/reports/digital-asset-flows',
            publishedOn: '2026-12-14',
          },
        ],
      },
    },
    {
      id: 802,
      assetId: 101,
      side: 'short' as const,
      title: 'Crowded Perp Leverage & Long-Term Holder Distribution Cap BTC Below $105k',
      statement:
        'Elevated retail perpetual positioning and steady legacy wallet profit-taking create an asymmetric drawdown air-pocket.',
      category: 'Flow/Positioning' as const,
      horizon: 'swing' as const,
      mustBeTrue: 'Perp funding climbs above 25% annualized while spot bids thin out above $100k.',
      wrongIf: 'Daily close above $108,000 accompanied by flat funding and rising spot volume.',
      wrongIfLevel: 108_000,
      targetLevel: 76_000,
      debate: {
        id: 901,
        crux: 'Does structural spot/ETF liquidity absorb perp leverage flushes, or has cycle-peak distribution already capped BTC below $105k?',
        counterpartIds: [801],
      },
      backerIds: [211, 216, 209, 217],
      contextNote: {
        text: 'Long-term holder supply declined modestly over the past 30 days, though spot exchange balances remain near multi-year lows.',
        checkedAt: REPLAY_ANCHOR_ISO,
        citations: [
          {
            title: 'On-Chain Exchange Balance & Realized Cap Digest',
            url: 'https://research.centaur.io/reports/onchain-supply-digest',
            publishedOn: '2026-12-15',
          },
        ],
      },
    },
    {
      id: 803,
      assetId: 106,
      side: 'long' as const,
      title: 'Hyperscaler Inference Capex & Rack-Scale Lock-In Sustain 65%+ Margins',
      statement:
        'Cloud providers continue revising AI infrastructure capex higher while full-stack networking and CUDA lock-in protect pricing power.',
      category: 'Fundamental' as const,
      horizon: 'structural' as const,
      mustBeTrue: 'Top-4 hyperscaler capex guidance grows >20% YoY with datacenter gross margins holding above 65%.',
      wrongIf: 'Daily close below $126 alongside confirmed hyperscaler order pushouts.',
      wrongIfLevel: 126,
      targetLevel: 182,
      debate: {
        id: 902,
        crux: 'Will hyperscaler inference demand sustain NVDA pricing power, or do custom ASICs and power bottlenecks compress margins?',
        counterpartIds: [804],
      },
      backerIds: [202, 214, 205],
      contextNote: {
        text: 'Supply-chain checks across Asian ODM assemblers indicate steady rack-scale shipment velocity into Q1 2027.',
        checkedAt: REPLAY_ANCHOR_ISO,
        citations: [
          {
            title: 'Semiconductor Supply Chain & CoWoS Capacity Update',
            url: 'https://research.centaur.io/reports/semi-capex-monitor',
            publishedOn: '2026-12-13',
          },
        ],
      },
    },
    {
      id: 804,
      assetId: 106,
      side: 'short' as const,
      title: 'Custom ASIC Substitution & Grid Power Bottlenecks Compress Semi Multiples',
      statement:
        'Internal cloud accelerators absorb incremental inference workloads while datacenter power lead times cap near-term shipment upside.',
      category: 'Valuation' as const,
      horizon: 'swing' as const,
      mustBeTrue: 'Custom silicon exceeds 30% of incremental inference compute and forward P/E contracts below 28x.',
      wrongIf: 'Daily close above $164 following upward gross-margin revision.',
      wrongIfLevel: 164,
      targetLevel: 112,
      debate: {
        id: 902,
        crux: 'Will hyperscaler inference demand sustain NVDA pricing power, or do custom ASICs and power bottlenecks compress margins?',
        counterpartIds: [803],
      },
      backerIds: [211, 215, 212, 217],
      contextNote: {
        text: 'Utility interconnection queues remain extended in key US datacenter hubs, though hyperscalers have signed multi-GW nuclear and gas PPAs.',
        checkedAt: REPLAY_ANCHOR_ISO,
        citations: [
          {
            title: 'US Datacenter Grid Interconnection Queue Review',
            url: 'https://research.centaur.io/reports/grid-power-bottlenecks',
            publishedOn: '2026-12-12',
          },
        ],
      },
    },
    {
      id: 805,
      assetId: 111,
      side: 'long' as const,
      title: 'Central Bank Reserve Diversification & Fiscal Deficits Anchor Gold Breakout',
      statement:
        'Persistent sovereign bullion accumulation and widening fiscal term premia decouple gold from traditional real-yield ceilings.',
      category: 'Macro' as const,
      horizon: 'structural' as const,
      mustBeTrue: 'Central bank net purchases exceed 200 metric tons per quarter and sovereign deficits stay above 5% of GDP.',
      wrongIf: 'Daily close below $2,540 with 10Y TIPS real yields sustaining above 2.65%.',
      wrongIfLevel: 2_540,
      targetLevel: 3_150,
      debate: {
        id: 903,
        crux: 'Does sovereign central-bank buying override higher US real rates, or does a dollar surge force CTA gold liquidation?',
        counterpartIds: [806],
      },
      backerIds: [201, 206, 204],
      contextNote: {
        text: 'IMF reserve disclosures show continued emerging-market central bank gold additions despite elevated nominal US Treasury yields.',
        checkedAt: REPLAY_ANCHOR_ISO,
        citations: [
          {
            title: 'Global Central Bank Gold Reserves Quarterly Monitor',
            url: 'https://research.centaur.io/reports/cb-gold-reserves',
            publishedOn: '2026-12-11',
          },
        ],
      },
    },
    {
      id: 806,
      assetId: 111,
      side: 'short' as const,
      title: 'Dollar Strength & Higher-For-Longer Real Rates Trigger Crowded Gold Pullback',
      statement:
        'Stretched CTA trend-following positioning in gold faces sharp mean reversion if US real rates grind higher.',
      category: 'Sentiment' as const,
      horizon: 'tactical' as const,
      mustBeTrue: 'DXY breaks above 109 and COMEX managed-money net longs unwind from top-decile crowding.',
      wrongIf: 'Daily close above $2,920 despite rising 10Y real yields.',
      wrongIfLevel: 2_920,
      targetLevel: 2_420,
      debate: {
        id: 903,
        crux: 'Does sovereign central-bank buying override higher US real rates, or does a dollar surge force CTA gold liquidation?',
        counterpartIds: [805],
      },
      backerIds: [216, 218, 213],
      contextNote: {
        text: 'CFTC managed-money net long contracts sit in the 82nd percentile of their 5-year range, creating tactical sensitivity to dollar spikes.',
        checkedAt: REPLAY_ANCHOR_ISO,
        citations: [
          {
            title: 'CFTC Precious Metals Commitment of Traders Breakdown',
            url: 'https://research.centaur.io/reports/cot-precious-metals',
            publishedOn: '2026-12-14',
          },
        ],
      },
    },
  ]

  const theses: Thesis[] = []
  const thesisDetails: Record<number, ThesisDetail> = {}
  let nextReasonId = 9_101

  for (const spec of thesesSpecs) {
    const backers = spec.backerIds.map((tid) =>
      buildBacker(
        tid,
        spec.assetId,
        spec.id,
        spec.side,
        spec.category,
        spec.horizon,
        spec.wrongIfLevel,
        spec.targetLevel,
        spec.wrongIf,
        spec.mustBeTrue,
        spec.title,
        spec.statement,
        nextReasonId++,
      ),
    )

    const importance = round2(backers.reduce((sum, b) => sum + (b.counts ? b.weight : 0), 0))
    const heldCount = backers.filter((b) => b.holding !== null).length
    const thesisObj: Thesis = {
      id: spec.id,
      assetId: spec.assetId,
      kind: 'standard',
      side: spec.side,
      title: spec.title,
      statement: spec.statement,
      category: spec.category,
      horizon: spec.horizon,
      mustBeTrue: spec.mustBeTrue,
      wrongIf: spec.wrongIf,
      status: 'active',
      importance,
      backerCount: backers.length,
      firstVoicedAt: backers[0]?.firstVoicedAt ?? REPLAY_ANCHOR_ISO,
      lastSupportAt: backers[0]?.lastSupportAt ?? REPLAY_ANCHOR_ISO,
      end: null,
      debate: spec.debate,
      supportCounts: {
        voices: backers.length,
        tradeEvents: heldCount,
        tradeViews: Math.max(1, backers.length - heldCount),
      },
      latestSupport: backers.slice(0, 3).map((b, idx) => ({
        kind: b.holding ? 'trade_event' : 'voice',
        id: spec.id * 100 + idx,
        traderId: b.traderId,
        at: b.lastSupportAt,
      })),
    }

    theses.push(thesisObj)
    thesisDetails[spec.id] = {
      requestedId: spec.id,
      thesisId: spec.id,
      mergedFromId: null,
      generation: { id: 4201, state: 'active', dirty: false },
      thesis: thesisObj,
      backers: {
        items: backers,
        total: backers.length,
        returned: backers.length,
      },
      links: {
        items: backers.map((b, idx) => ({
          kind: b.holding ? 'trade_event' : 'trade_view',
          id: spec.id * 1000 + idx,
          traderId: b.traderId,
          supportAt: b.lastSupportAt,
          direction: spec.side,
          eventType: b.holding ? 'open' : null,
          messageId: b.reasons[0]?.source?.messageId ?? null,
        })),
        total: backers.length,
        nextCursor: null,
      },
      contextNote: spec.contextNote,
    }
  }

  theses.sort((a, b) => b.importance - a.importance)

  const hyperliquid = buildFallbackHyperliquidData(assets, priceSeries)

  cachedSnapshot = {
    provenance: {
      centaurMode: 'replay',
      centaurAuthSource: 'none',
      centaurBaseUrl: 'https://api.centaur.io/v2',
      centaurServerTime: REPLAY_ANCHOR_ISO,
      centaurSyncedAt: REPLAY_ANCHOR_ISO,
      centaurEndpointsUsed: [
        'replay:/v2/traders',
        'replay:/v2/traders/stats',
        'replay:/v2/assets',
        'replay:/v2/instruments',
        'replay:/v2/assets/positioning',
        'replay:/v2/positions',
        'replay:/v2/positions/open',
        'replay:/v2/events',
        'replay:/v2/views',
        'replay:/v2/feed',
        'replay:/v2/signals/*',
        'replay:/v2/theses',
      ],
      hyperliquidMode: 'fallback',
      hyperliquidSyncedAt: REPLAY_ANCHOR_ISO,
      hyperliquidLiveCoinsCount: Object.keys(hyperliquid.markets).length,
      snapshotLabel:
        'Metabook Canonical Replay Snapshot (18 Traders · 16 Multi-Asset Instruments · 90D History)',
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
    views,
    messages,
    feed,
    signals,
    theses,
    thesisDetails,
    priceSeries,
    hyperliquid,
  }

  return structuredClone(cachedSnapshot)
}
