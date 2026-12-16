// Null-safe quantitative formatting helpers.
// Centaur compliance invariant: NEVER coerce null/undefined metrics to 0 or 0%.

export function isFiniteNum(v: number | null | undefined): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

export function fmtNum(v: number | null | undefined, digits = 2): string {
  if (!isFiniteNum(v)) return '—'
  return v.toFixed(digits)
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  if (!isFiniteNum(v)) return '—'
  return `${v.toFixed(digits)}%`
}

export function fmtSignedPct(v: number | null | undefined, digits = 1): string {
  if (!isFiniteNum(v)) return '—'
  const sign = v > 0 ? '+' : ''
  return `${sign}${v.toFixed(digits)}%`
}

/** Formats a decimal weight (e.g. 0.145 -> +14.5%) */
export function fmtWeightPct(decimal: number | null | undefined, digits = 1): string {
  if (!isFiniteNum(decimal)) return '—'
  const pct = decimal * 100
  const sign = pct > 0 ? '+' : ''
  return `${sign}${pct.toFixed(digits)}%`
}

export function fmtSharpe(v: number | null | undefined, digits = 2): string {
  if (!isFiniteNum(v)) return '—'
  const sign = v > 0 ? '+' : ''
  return `${sign}${v.toFixed(digits)}`
}

export function fmtBps(v: number | null | undefined, digits = 1): string {
  if (!isFiniteNum(v)) return '—'
  const sign = v > 0 ? '+' : ''
  return `${sign}${v.toFixed(digits)} bps`
}

export function fmtPrice(v: number | null | undefined, quote?: string | null): string {
  if (!isFiniteNum(v)) return '—'
  const abs = Math.abs(v)
  let formatted: string
  if (abs >= 1000) {
    formatted = v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
  } else if (abs >= 10) {
    formatted = v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  } else if (abs >= 0.1) {
    formatted = v.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 })
  } else {
    formatted = v.toLocaleString('en-US', { minimumFractionDigits: 5, maximumFractionDigits: 6 })
  }
  const prefix = !quote || quote === 'USD' || quote === 'USDT' || quote === 'USDC' ? '$' : ''
  return `${prefix}${formatted}`
}

export function fmtCompactUsd(v: number | null | undefined): string {
  if (!isFiniteNum(v)) return '—'
  const abs = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`
  return `${sign}$${abs.toFixed(0)}`
}

export function fmtCompactCount(v: number | null | undefined): string {
  if (!isFiniteNum(v)) return '—'
  const abs = Math.abs(v)
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}K`
  return `${Math.round(v)}`
}

export function fmtUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
}

export function fmtShortDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return d.toISOString().slice(0, 10)
}

export function formatAssetClassLabel(assetClass: string): string {
  switch (assetClass) {
    case 'crypto':
      return 'CRYPTO'
    case 'stocks':
      return 'STOCKS'
    case 'indices':
      return 'INDICES'
    case 'commodities':
      return 'COMMOD'
    case 'fx':
      return 'FX'
    default:
      return assetClass.toUpperCase()
  }
}

export function formatAssetClassPlain(assetClass: string): string {
  switch (assetClass) {
    case 'crypto':
      return 'Crypto'
    case 'stocks':
      return 'Stocks'
    case 'indices':
      return 'Indices'
    case 'commodities':
      return 'Gold & Oil'
    case 'fx':
      return 'Currencies'
    default:
      return assetClass
  }
}

export function formatRegimePlain(regime: string, vol30dPct?: number): string {
  const bigSwings = typeof vol30dPct === 'number' && vol30dPct >= 50
  switch (regime) {
    case 'trending_bull':
      return bigSwings ? 'Trending Bull · Fast Rally' : 'Trending Bull · Steady'
    case 'trending_bear':
      return bigSwings ? 'Trending Bear · Big Swings' : 'Trending Bear · Pullback'
    case 'high_vol_chop':
      return 'Choppy Market · Big Swings'
    case 'low_vol_range':
      return 'Calm Range · Quiet Market'
    default:
      return 'Mixed Market'
  }
}

export function formatArchetypeLabel(archetype: string): string {
  switch (archetype) {
    case 'slow_drift_compounder':
      return 'Slow-Drift Compounder'
    case 'fast_decay_momentum':
      return 'Fast-Decay Momentum'
    case 'structural_contrarian':
      return 'Structural Contrarian'
    case 'consistent_alpha':
      return 'Consistent Alpha'
    default:
      return 'Insufficient Sample'
  }
}

export function formatArchetypePlain(archetype: string): string {
  switch (archetype) {
    case 'slow_drift_compounder':
      return 'Patient Winner'
    case 'fast_decay_momentum':
      return 'Quick Momentum'
    case 'structural_contrarian':
      return 'Fade Candidate'
    case 'consistent_alpha':
      return 'Consistent Winner'
    default:
      return 'Too Few Trades'
  }
}

export function formatQuadrantLabel(quadrant: string): string {
  switch (quadrant) {
    case 'unpriced_smart_conviction':
      return 'Unpriced Smart Conviction'
    case 'crowded_liquidation_trap':
      return 'Crowded Liquidation Trap'
    case 'contrarian_inflection':
      return 'Contrarian Inflection'
    default:
      return 'Neutral Noise'
  }
}

export function formatQuadrantPlain(quadrant: string): string {
  switch (quadrant) {
    case 'unpriced_smart_conviction':
      return 'Best Setup · Early & Calm'
    case 'crowded_liquidation_trap':
      return 'Trap Risk · Too Crowded'
    case 'contrarian_inflection':
      return 'Squeeze Watch · Over-Shorted'
    default:
      return 'Weak Signal · Skip'
  }
}

export function formatStrategyNamePlain(strategyId: string): string {
  switch (strategyId) {
    case 'metabook_superteam':
      return 'Metabook Dream Team'
    case 'naive_top5_leaderboard':
      return 'Top-5 Leaderboard'
    case 'reach_weighted_kols':
      return 'Most Followed Influencers'
    case 'single_kol_copy':
      return 'Copy 1 Top Trader'
    case 'btc_buy_hold':
      return 'Buy & Hold Bitcoin'
    default:
      return strategyId
  }
}
