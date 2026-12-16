'use client'

import dynamic from 'next/dynamic'
import { Fragment, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Layers,
  MessageSquareQuote,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import {
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts'
import type { ResolvedAssetClass } from '@metabook/centaur-client'
import type {
  AssetCrowdingProfile,
  CrowdingQuadrant,
  MetabookAnalysis,
  MetabookConfig,
  PortfolioLeg,
} from '@metabook/quant-engine'
import type { AssetBrief, LanguageMode, SourceEvidenceItem } from '@/lib/types'
import {
  fmtCompactUsd,
  fmtNum,
  fmtPct,
  fmtPrice,
  fmtSharpe,
  fmtSignedPct,
  fmtUtcTimestamp,
  fmtWeightPct,
  formatAssetClassLabel,
  formatAssetClassPlain,
  formatQuadrantLabel,
  formatQuadrantPlain,
  formatRegimePlain,
} from '@/lib/format'
import { InfoTip } from './InfoTip'

const TradingDesk3D = dynamic(
  () => import('./three/TradingDesk3D').then((m) => m.TradingDesk3D),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#FFF9F0] text-xs font-bold text-[#475569]">
        <div className="h-8 w-8 animate-bounce rounded-xl border-2 border-[#182230] bg-[#FEF3C7]" />
        <span>Loading 3D Cartoon Trading Desk...</span>
      </div>
    ),
  },
)

interface CommandDeckTabProps {
  analysis: MetabookAnalysis
  assets: AssetBrief[]
  evidenceByAssetId: Record<number, SourceEvidenceItem[]>
  config: Partial<MetabookConfig>
  langMode: LanguageMode
  isUpdating: boolean
  onUpdateConfig: (patch: Partial<MetabookConfig>) => void
  onResetCustomPod: () => void
  onSelectTrader?: (traderId: number) => void
  onOpenBacktest?: () => void
}

const QUADRANT_COLOR: Record<CrowdingQuadrant, string> = {
  unpriced_smart_conviction: '#10B981',
  crowded_liquidation_trap: '#F43F5E',
  contrarian_inflection: '#F59E0B',
  neutral_noise: '#64748B',
}

const ASSET_CLASS_STYLE: Record<string, string> = {
  crypto: 'bg-[#E0F2FE] text-[#0369A1]',
  stocks: 'bg-[#ECFDF5] text-[#047857]',
  indices: 'bg-[#FEF3C7] text-[#B45309]',
  commodities: 'bg-[#FEF3C7] text-[#92400E]',
  fx: 'bg-[#F1F5F9] text-[#334155]',
  other: 'bg-[#F1F5F9] text-[#475569]',
}

function leverageMoodBadge(
  leg: PortfolioLeg,
  crowding: AssetCrowdingProfile | undefined,
  isPlain: boolean,
  fallbackOiUsd?: number | null,
): { label: string; sub: string | null; cls: string } {
  if (!leg.hlCoin || !crowding?.hasHyperliquidData) {
    return {
      label: isPlain ? 'Stocks / Macro' : 'TradFi / Spot',
      sub: null,
      cls: 'bg-[#F1F5F9] text-[#475569]',
    }
  }
  const fund = crowding.annualizedFundingPct ?? 0
  const oi = fmtCompactUsd(crowding.openInterestUsd ?? fallbackOiUsd)
  if (fund > 25) {
    return {
      label: isPlain ? `Overheated ${fmtSignedPct(fund, 1)}/yr` : `${leg.hlCoin} ${fmtSignedPct(fund, 1)}/yr`,
      sub: `OI ${oi}`,
      cls: 'bg-[#FFF1F2] text-[#BE123C]',
    }
  }
  if (fund < -5) {
    return {
      label: isPlain ? `Over-Shorted ${fmtSignedPct(fund, 1)}/yr` : `${leg.hlCoin} ${fmtSignedPct(fund, 1)}/yr`,
      sub: `OI ${oi}`,
      cls: 'bg-[#ECFDF5] text-[#047857]',
    }
  }
  return {
    label: isPlain ? `Calm ${fmtSignedPct(fund, 1)}/yr` : `${leg.hlCoin} ${fmtSignedPct(fund, 1)}/yr`,
    sub: `OI ${oi}`,
    cls: 'bg-[#E0F2FE] text-[#0369A1]',
  }
}

function edgeBoostLabel(gamma: number, isPlain: boolean): string {
  if (!isPlain) return `γ ${gamma.toFixed(2)}×`
  if (gamma >= 1.12) return 'Boosted: Early & calm'
  if (gamma <= 0.72) return 'Trimmed: Crowded risk'
  return 'Steady signal'
}

interface ScatterPoint extends AssetCrowdingProfile {
  zSize: number
  labelDy: number
  showLabel: boolean
  labelLeft: boolean
}

function CustomTickerDot(props: {
  cx?: number
  cy?: number
  payload?: ScatterPoint
  onPick?: (assetId: number) => void
}) {
  const { cx, cy, payload, onPick } = props
  if (typeof cx !== 'number' || typeof cy !== 'number' || !payload) return null
  const fill = QUADRANT_COLOR[payload.quadrant]
  const radius = Math.max(5.5, Math.min(8.5, Math.sqrt(payload.zSize) * 0.56))
  const textX = payload.labelLeft ? cx - radius - 4 : cx + radius + 4

  return (
    <g onClick={() => onPick?.(payload.assetId)} style={{ cursor: 'pointer' }}>
      <circle
        cx={cx}
        cy={cy}
        r={radius}
        fill={fill}
        stroke="#182230"
        strokeWidth={2}
      />
      {payload.showLabel ? (
        <text
          x={textX}
          y={cy + 3.5 + payload.labelDy}
          textAnchor={payload.labelLeft ? 'end' : 'start'}
          fill="#182230"
          fontSize={10}
          fontWeight={700}
          fontFamily="var(--font-jetbrains-mono), monospace"
        >
          {payload.symbol}
        </text>
      ) : null}
    </g>
  )
}

function CrowdingTooltip({
  active,
  payload,
  isPlain,
}: {
  active?: boolean
  payload?: Array<{ payload: AssetCrowdingProfile }>
  isPlain: boolean
}) {
  if (!active || !payload?.length) return null
  const d = payload[0]?.payload
  if (!d) return null

  return (
    <div className="max-w-[270px] rounded-xl border-2 border-[#182230] bg-[#FFFFFF] p-3 text-xs shadow-[4px_4px_0_#182230]">
      <div className="flex items-center justify-between gap-2">
        <span className="font-display text-sm font-bold text-[#182230]">
          {d.symbol} <span className="font-sans text-xs font-medium text-[#475569]">· {d.name}</span>
        </span>
        <span
          className="rounded-lg border border-[#182230] px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-[#FFFFFF]"
          style={{ backgroundColor: QUADRANT_COLOR[d.quadrant] }}
        >
          {isPlain ? `${d.gammaMultiplier.toFixed(2)}× size` : `γ ${d.gammaMultiplier.toFixed(2)}×`}
        </span>
      </div>
      <div className="mt-1 font-bold" style={{ color: QUADRANT_COLOR[d.quadrant] }}>
        {isPlain ? formatQuadrantPlain(d.quadrant) : formatQuadrantLabel(d.quadrant)}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 font-mono-num text-[11px]">
        <span className="text-[#475569]">{isPlain ? 'Top Trader Signal' : 'Skill Conviction'}</span>
        <span className="text-right font-bold text-[#182230]">
          {d.socialConviction > 0 ? '+' : ''}
          {d.socialConviction.toFixed(2)}
        </span>
        <span className="text-[#475569]">{isPlain ? 'Market Crowding' : 'Derivs Crowding'}</span>
        <span className="text-right font-bold text-[#182230]">
          {d.derivativesCrowding > 0 ? '+' : ''}
          {d.derivativesCrowding.toFixed(2)}
        </span>
        <span className="text-[#475569]">{isPlain ? 'Perp Funding/yr' : 'HL Ann. Funding'}</span>
        <span className="text-right font-bold text-[#182230]">
          {fmtSignedPct(d.annualizedFundingPct, 1)}
        </span>
        <span className="text-[#475569]">{isPlain ? 'Open Interest' : 'HL Open Interest'}</span>
        <span className="text-right font-bold text-[#182230]">{fmtCompactUsd(d.openInterestUsd)}</span>
      </div>
      <p className="mt-2 border-t border-[#E2E8F0] pt-1.5 text-[11px] leading-snug text-[#475569]">
        {d.rationale}
      </p>
    </div>
  )
}

export function CommandDeckTab({
  analysis,
  assets,
  evidenceByAssetId,
  config,
  langMode,
  isUpdating,
  onUpdateConfig,
  onResetCustomPod,
  onSelectTrader,
  onOpenBacktest,
}: CommandDeckTabProps) {
  const isPlain = langMode === 'plain'
  const [expandedAssetId, setExpandedAssetId] = useState<number | null>(
    analysis.portfolio.legs[0]?.assetId ?? null,
  )
  const [classFilter, setClassFilter] = useState<'all' | ResolvedAssetClass>('all')
  const [showAllLegs, setShowAllLegs] = useState(false)

  const { portfolio, crowding, superteam, provenance, regime, bayesian, backtest } = analysis
  const { metrics, factorDecomposition } = portfolio
  const mbBt = backtest.byId.metabook_superteam
  const naiveBt = backtest.byId.naive_top5_leaderboard
  const reachBt = backtest.byId.reach_weighted_kols
  const btcBt = backtest.byId.btc_buy_hold
  const beatLeaderboardSpread = mbBt.totalReturnPct - naiveBt.totalReturnPct

  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets])

  const filteredLegs = useMemo(() => {
    if (classFilter === 'all') return portfolio.legs
    return portfolio.legs.filter((l) => l.assetClass === classFilter)
  }, [portfolio.legs, classFilter])

  const defaultVisibleLimit = classFilter === 'all' ? 6 : filteredLegs.length
  const visibleLegs = showAllLegs ? filteredLegs : filteredLegs.slice(0, defaultVisibleLimit)

  // Compute top 22 most informative assets with strict greedy 2D label collision suppression
  // so every plotted dot stays hoverable/clickable while rendered ticker labels have 0 overlap!
  const scatterData: ScatterPoint[] = useMemo(() => {
    const legOrder = new Map<number, number>()
    portfolio.legs.forEach((l, idx) => {
      if (!legOrder.has(l.assetId)) legOrder.set(l.assetId, idx)
    })

    const prioritized = [...crowding.assets]
      .sort((a, b) => {
        const aRank = legOrder.get(a.assetId) ?? 999
        const bRank = legOrder.get(b.assetId) ?? 999
        if (aRank !== bRank) return aRank - bRank
        const aMag = Math.abs(a.socialConviction) + Math.abs(a.derivativesCrowding)
        const bMag = Math.abs(b.socialConviction) + Math.abs(b.derivativesCrowding)
        return bMag - aMag
      })
      .slice(0, 22)

    interface LabelBox {
      x1: number
      x2: number
      y1: number
      y2: number
      cx: number
      cy: number
    }
    const placed: LabelBox[] = []

    // Reserve corner zones where quadrant badges sit so ticker labels never collide with them
    const reservedCorners: Array<{ x1: number; x2: number; y1: number; y2: number }> = [
      { x1: -1.05, x2: -0.25, y1: 0.72, y2: 1.05 },
      { x1: 0.25, x2: 1.05, y1: 0.72, y2: 1.05 },
      { x1: -1.05, x2: -0.35, y1: -1.05, y2: -0.72 },
      { x1: 0.22, x2: 1.05, y1: -1.05, y2: -0.72 },
    ]

    const boxesOverlap = (
      a: { x1: number; x2: number; y1: number; y2: number },
      b: { x1: number; x2: number; y1: number; y2: number },
    ) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1

    return prioritized.map((a) => {
      const zSize = a.openInterestUsd
        ? Math.max(70, Math.min(220, Math.log10(a.openInterestUsd) * 24))
        : 95

      const labelW = Math.max(0.18, a.symbol.length * 0.055 + 0.07)
      const labelH = 0.16
      const defaultLeft = a.socialConviction > 0.55

      const candidates: Array<{ left: boolean; dyPx: number; dyData: number }> = [
        { left: defaultLeft, dyPx: 0, dyData: 0 },
        { left: !defaultLeft, dyPx: 0, dyData: 0 },
        { left: defaultLeft, dyPx: -12, dyData: 0.09 },
        { left: defaultLeft, dyPx: 12, dyData: -0.09 },
      ]

      let chosen: { left: boolean; dyPx: number } | null = null
      for (const cand of candidates) {
        const x1 = cand.left ? a.socialConviction - 0.06 - labelW : a.socialConviction + 0.06
        const x2 = x1 + labelW
        if (x1 < -1.02 || x2 > 1.02) continue
        const yc = a.derivativesCrowding + cand.dyData
        const box = { x1, x2, y1: yc - labelH / 2, y2: yc + labelH / 2 }

        const hitsCorner = reservedCorners.some((rc) => boxesOverlap(box, rc))
        if (hitsCorner) continue

        const hitsExisting = placed.some(
          (p) =>
            boxesOverlap(box, p) ||
            (Math.abs(a.socialConviction - p.cx) < 0.24 &&
              Math.abs(a.derivativesCrowding - p.cy) < 0.16),
        )
        if (!hitsExisting) {
          placed.push({ ...box, cx: a.socialConviction, cy: a.derivativesCrowding })
          chosen = { left: cand.left, dyPx: cand.dyPx }
          break
        }
      }

      return {
        ...a,
        zSize,
        showLabel: chosen !== null,
        labelLeft: chosen?.left ?? defaultLeft,
        labelDy: chosen?.dyPx ?? 0,
      }
    })
  }, [crowding.assets, portfolio.legs])

  // Build 3D Trading Desk props cleanly from real analysis
  const tradersFor3D = useMemo(() => {
    return superteam.activePod.members.slice(0, 5).map((m) => {
      const profile = bayesian.byTraderId[m.traderId]
      let longCount = 0
      let shortCount = 0
      for (const leg of portfolio.legs) {
        for (const c of leg.contributors) {
          if (c.traderId === m.traderId) {
            if (c.direction === 'long') longCount++
            else shortCount++
          }
        }
      }
      const netDirection: 'long' | 'short' | 'neutral' =
        longCount > shortCount ? 'long' : shortCount > longCount ? 'short' : 'neutral'
      return {
        traderId: m.traderId,
        name: m.name,
        netDirection,
        winRatePct: profile?.shrunkWinRatePct ?? m.shrunkWinRatePct,
        archetype: m.archetype,
        openCount: longCount + shortCount || (profile?.inDomainOpenPositions ?? 1),
      }
    })
  }, [superteam.activePod.members, bayesian.byTraderId, portfolio.legs])

  const topLegsFor3D = useMemo(
    () =>
      portfolio.legs.slice(0, 6).map((leg) => ({
        assetId: leg.assetId,
        symbol: leg.symbol,
        assetClass: leg.assetClass,
        weight: leg.weight,
        direction: leg.direction,
      })),
    [portfolio.legs],
  )

  // Dynamic Playbook top 3 picks matching the suggested portfolio table 1:1
  const topThreePicks = useMemo(() => portfolio.legs.slice(0, 3), [portfolio.legs])

  const targetVolPct = config.targetVolPct ?? analysis.config.targetVolPct
  const superteamSize = config.superteamSize ?? analysis.config.superteamSize
  const factorHedgeEnabled = config.factorHedgeEnabled ?? analysis.config.factorHedgeEnabled
  const invertContrarians = config.invertContrarians ?? analysis.config.invertContrarians
  const filterDomainTourists = config.filterDomainTourists ?? analysis.config.filterDomainTourists

  const handleSelect3DAsset = (assetId: number) => {
    setClassFilter('all')
    const idx = portfolio.legs.findIndex((l) => l.assetId === assetId)
    if (idx >= 6) {
      setShowAllLegs(true)
    }
    setExpandedAssetId(assetId)
    requestAnimationFrame(() => {
      const el = document.getElementById(`portfolio-row-${assetId}`)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    })
  }

  return (
    <div className="space-y-4">
      {/* Hero Split: Live 3D Cartoon Trading Desk + Mascot Today's Playbook Card */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Live 3D Cartoon Diorama */}
        <section className="toy-card flex flex-col overflow-hidden xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#182230] bg-[#FEF3C7] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#182230]" strokeWidth={2.2} />
              <h2 className="font-display text-sm font-bold text-[#182230]">
                {isPlain ? 'Live 3D Dream-Team Trading Desk' : 'Interactive 3D Superteam Diorama'}
              </h2>
            </div>
            <span className="rounded-lg border border-[#182230]/40 bg-[#FFFFFF] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#182230]">
              {superteam.activePod.podSize} TRADERS · {topLegsFor3D.length} TOP TRADES
            </span>
          </div>
          <div className="relative h-[300px] w-full bg-[#FFF9F0] sm:h-[340px]">
            <TradingDesk3D
              regime={regime.current}
              regimeLabel={formatRegimePlain(regime.current, regime.realizedVol30dPct)}
              traders={tradersFor3D}
              topLegs={topLegsFor3D}
              factorHedgeEnabled={factorHedgeEnabled}
              onSelectAsset={handleSelect3DAsset}
              onSelectTrader={onSelectTrader}
            />
          </div>
        </section>

        {/* Right: Mascot "Today's Playbook" + Live 90-Day Proof Strip */}
        <div className="flex flex-col gap-4 xl:col-span-5">
          <section className="toy-card flex flex-1 flex-col justify-between bg-[#FFFFFF] p-4 sm:p-5">
            <div className="flex items-start gap-3.5">
              <div className="h-18 w-18 shrink-0 overflow-hidden rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] shadow-[3px_3px_0_#182230]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/art/metabook-mascot.png"
                  alt="Metabook Owl Mascot"
                  width={72}
                  height={72}
                  className="h-full w-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#182230] bg-[#ECFDF5] px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase text-[#047857]">
                  TODAY&apos;S PLAYBOOK
                </div>
                <h1 className="mt-1 font-display text-lg font-bold leading-snug text-[#182230]">
                  Market mood is {formatRegimePlain(regime.current, regime.realizedVol30dPct)}.
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                  Metabook combined your{' '}
                  <strong className="text-[#182230]">
                    {superteam.activePod.podSize} most independent winning traders
                  </strong>{' '}
                  into{' '}
                  <strong className="text-[#182230]">
                    {metrics.activeAssetCount} balanced trades
                  </strong>
                  .{' '}
                  {factorHedgeEnabled
                    ? `Crash protection is ON (${fmtPct(factorDecomposition.betaReductionPct, 0)} market risk stripped).`
                    : 'Crash protection is OFF — toggle it below to neutralize index swings.'}
                </p>
              </div>
            </div>

            {/* Live 90-Day Proof Strip */}
            <div className="mt-3.5 rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#182230]">
                  <TrendingUp className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={2.4} />
                  {backtest.tradingDays}-Day Real-World Proof ({backtest.auditSummary.entryLagHours}h delay)
                </span>
                {onOpenBacktest ? (
                  <button
                    type="button"
                    onClick={onOpenBacktest}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#182230] bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-extrabold text-[#182230] transition hover:bg-[#FDE68A]"
                  >
                    See Full 90-Day Proof
                    <ArrowRight className="h-3 w-3" strokeWidth={2.4} />
                  </button>
                ) : null}
              </div>

              <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                <div className="rounded-xl border-2 border-[#182230] bg-[#ECFDF5] px-2 py-1.5">
                  <div className="text-[9px] font-bold uppercase text-[#047857]">Dream Team</div>
                  <div className="font-mono-num text-sm font-extrabold text-[#047857]">
                    {fmtSignedPct(mbBt.totalReturnPct, 1)}
                  </div>
                  <div className="font-mono-num text-[9px] font-semibold text-[#065F46]">
                    -{mbBt.maxDrawdownPct.toFixed(1)}% max drop
                  </div>
                </div>
                <div className="rounded-xl border border-[#182230]/30 bg-[#FFFFFF] px-2 py-1.5">
                  <div className="text-[9px] font-bold uppercase text-[#475569]">Top-5 Board</div>
                  <div
                    className={`font-mono-num text-sm font-extrabold ${
                      naiveBt.totalReturnPct >= 0 ? 'text-[#047857]' : 'text-[#BE123C]'
                    }`}
                  >
                    {fmtSignedPct(naiveBt.totalReturnPct, 1)}
                  </div>
                  <div className="font-mono-num text-[9px] text-[#64748B]">
                    -{naiveBt.maxDrawdownPct.toFixed(1)}% drop
                  </div>
                </div>
                <div className="rounded-xl border border-[#182230]/30 bg-[#FFFFFF] px-2 py-1.5">
                  <div className="text-[9px] font-bold uppercase text-[#475569]">Influencers</div>
                  <div
                    className={`font-mono-num text-sm font-extrabold ${
                      reachBt.totalReturnPct >= 0 ? 'text-[#047857]' : 'text-[#BE123C]'
                    }`}
                  >
                    {fmtSignedPct(reachBt.totalReturnPct, 1)}
                  </div>
                  <div className="font-mono-num text-[9px] text-[#64748B]">
                    -{reachBt.maxDrawdownPct.toFixed(1)}% drop
                  </div>
                </div>
                <div className="rounded-xl border border-[#182230]/30 bg-[#FFFFFF] px-2 py-1.5">
                  <div className="text-[9px] font-bold uppercase text-[#475569]">Bitcoin</div>
                  <div
                    className={`font-mono-num text-sm font-extrabold ${
                      btcBt.totalReturnPct >= 0 ? 'text-[#047857]' : 'text-[#BE123C]'
                    }`}
                  >
                    {fmtSignedPct(btcBt.totalReturnPct, 1)}
                  </div>
                  <div className="font-mono-num text-[9px] text-[#64748B]">
                    -{btcBt.maxDrawdownPct.toFixed(1)}% drop
                  </div>
                </div>
              </div>
            </div>

            {/* Top 3 Highlighted Action Chips */}
            <div className="mt-3 space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                Top 3 Picks Right Now (click to inspect)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {topThreePicks.map((leg) => {
                  const isLong = leg.weight >= 0
                  return (
                    <button
                      key={`pick-${leg.assetId}`}
                      type="button"
                      onClick={() => handleSelect3DAsset(leg.assetId)}
                      className={`toy-btn flex min-w-0 flex-col items-start overflow-hidden px-3 py-2 text-left ${
                        isLong
                          ? 'bg-[#ECFDF5] text-[#047857] hover:bg-[#D1FAE5]'
                          : 'bg-[#FFF1F2] text-[#BE123C] hover:bg-[#FFE4E6]'
                      }`}
                    >
                      <span className="whitespace-nowrap font-mono-num text-[10px] font-extrabold uppercase">
                        {isLong ? 'BUY' : 'SHORT'} {Math.abs(leg.weight * 100).toFixed(1)}%
                      </span>
                      <span className="w-full truncate font-display text-sm font-bold text-[#182230]">
                        {leg.symbol}
                      </span>
                      <span className="w-full truncate text-[10px] font-medium text-[#475569]">
                        {leg.name}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* KPI Strip: 4 Spacious Headline Cards in Simple English Mode | 6 Full Quant Cards in Quant Mode */}
      {isPlain ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="toy-card-sm bg-[#ECFDF5] p-4">
            <div className="flex items-center justify-between gap-1 text-xs font-bold text-[#065F46]">
              <span>Dream Team vs. Leaderboard</span>
              <InfoTip
                align="left"
                text="How much Metabook's independent Dream Team outperformed simply copying the Top-5 leaderboard over the last 90 days after fees and delays."
              />
            </div>
            <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#047857]">
              {beatLeaderboardSpread >= 0 ? '+' : ''}
              {beatLeaderboardSpread.toFixed(1)}% edge
            </div>
            <div className="mt-0.5 text-xs font-medium text-[#065F46]">
              Dream Team {fmtSignedPct(mbBt.totalReturnPct, 1)} vs. Top-5{' '}
              {fmtSignedPct(naiveBt.totalReturnPct, 1)}
            </div>
          </div>

          <div className="toy-card-sm bg-[#FFFFFF] p-4">
            <div className="flex items-center justify-between gap-1 text-xs font-bold text-[#475569]">
              <span>Independent Bets</span>
              <InfoTip text="Measures how many truly separate ideas your portfolio spans instead of piling into the same crowded coin 5 times." />
            </div>
            <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#0369A1]">
              {fmtNum(metrics.portfolioNEff, 1)}
            </div>
            <div className="mt-0.5 text-xs text-[#475569]">
              Spread across {metrics.activeAssetCount} trades ·{' '}
              <span className="font-mono-num font-bold text-[#047857]">
                {fmtPct(metrics.longExposure * 100, 0)} L
              </span>{' '}
              /{' '}
              <span className="font-mono-num font-bold text-[#BE123C]">
                {fmtPct(metrics.shortExposure * 100, 0)} S
              </span>
            </div>
          </div>

          <div className="toy-card-sm bg-[#FEF3C7]/65 p-4">
            <div className="flex items-center justify-between gap-1 text-xs font-bold text-[#92400E]">
              <span className="inline-flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5 text-[#D97706]" strokeWidth={2.2} />
                Market Crash Protection
              </span>
              <InfoTip text="Neutralizes hidden Bitcoin & S&P 500 direction bets so returns come from trader skill, not hoping the broad market rises." />
            </div>
            <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#182230]">
              {fmtPct(factorDecomposition.idiosyncraticAlphaSharePct, 1)}{' '}
              <span className="text-sm font-bold text-[#92400E]">pure skill</span>
            </div>
            <div className="mt-0.5 text-xs text-[#475569]">
              {factorHedgeEnabled
                ? `Stripped ${fmtPct(factorDecomposition.betaReductionPct, 0)} of BTC & S&P risk`
                : 'Off — toggle Hedge Market Swings below'}
            </div>
          </div>

          <div className="toy-card-sm bg-[#E0F2FE]/70 p-4">
            <div className="flex items-center justify-between gap-1 text-xs font-bold text-[#0369A1]">
              <span>Live Exchange Feeds</span>
              <InfoTip
                align="right"
                text="Real-time perp prices, funding rates, and order-book depth streamed live from Hyperliquid."
              />
            </div>
            <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#0369A1]">
              {provenance.hyperliquidLiveCoinsCount > 0
                ? provenance.hyperliquidLiveCoinsCount
                : crowding.assets.filter((a) => a.hasHyperliquidData).length}{' '}
              <span className="text-sm font-bold">Coins</span>
            </div>
            <div className="mt-0.5 text-xs text-[#334155]">
              {provenance.hyperliquidMode === 'live'
                ? 'Live Hyperliquid funding & depth'
                : 'Snapshot exchange depth'}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          <div className="toy-card-sm bg-[#FFFFFF] p-3.5">
            <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[#475569]">
              <span>Portfolio N_eff</span>
              <InfoTip
                align="left"
                text="Effective independent bets via participation ratio across active covariance."
              />
            </div>
            <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#0369A1]">
              {fmtNum(metrics.portfolioNEff, 2)}
            </div>
            <div className="mt-0.5 text-[11px] text-[#475569]">
              {metrics.activeAssetCount} legs · Pod N_eff {fmtNum(superteam.activePod.nEff, 2)}
            </div>
          </div>

          <div className="toy-card-sm bg-[#ECFDF5] p-3.5">
            <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[#475569]">
              <span>Factor Var Stripped</span>
              <InfoTip text="Raw vs hedged BTC & Equity factor variance share." />
            </div>
            <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#047857]">
              {fmtPct(factorDecomposition.rawFactorVarianceSharePct, 0)}→
              {fmtPct(factorDecomposition.hedgedFactorVarianceSharePct, 1)}
            </div>
            <div className="mt-0.5 text-[11px] text-[#475569]">
              {fmtPct(factorDecomposition.idiosyncraticAlphaSharePct, 1)} pure alpha (BTC β{' '}
              {fmtNum(factorDecomposition.hedgedCryptoBeta, 2)} / Eq β{' '}
              {fmtNum(factorDecomposition.hedgedEquityBeta, 2)})
            </div>
          </div>

          <div className="toy-card-sm bg-[#FFFFFF] p-3.5">
            <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[#475569]">
              <span>Expected Sharpe</span>
              <InfoTip text="Ex-ante Black-Litterman expected Sharpe ratio." />
            </div>
            <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#182230]">
              {fmtSharpe(metrics.expectedSharpe, 2)}
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] font-semibold text-[#047857]">
              Exp Ret {fmtSignedPct(metrics.expectedAnnualReturnPct, 1)}/yr
            </div>
          </div>

          <div className="toy-card-sm bg-[#FFFFFF] p-3.5">
            <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[#475569]">
              <span>Target / Exp Vol</span>
              <InfoTip text="Configured vol target vs realized ex-ante portfolio volatility and Ledoit-Wolf shrinkage delta." />
            </div>
            <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#182230]">
              {fmtPct(metrics.targetVolPct, 0)}
              <span className="ml-1 text-sm font-medium text-[#475569]">
                /{fmtPct(metrics.realizedExpectedVolPct, 1)}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-[#475569]">
              LW Shrinkage δ {fmtNum(portfolio.diagnostics.covarianceShrinkageDelta, 2)}
            </div>
          </div>

          <div className="toy-card-sm bg-[#FFFFFF] p-3.5">
            <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[#475569]">
              <span>Gross / Net Exp</span>
              <InfoTip text="Gross and signed net portfolio exposure." />
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 font-mono-num text-lg font-extrabold text-[#182230] sm:text-xl">
              <span className="whitespace-nowrap text-[#047857]">
                {fmtPct(metrics.longExposure * 100, 0)} L
              </span>
              <span className="text-[#94A3B8]">·</span>
              <span className="whitespace-nowrap text-[#BE123C]">
                {fmtPct(metrics.shortExposure * 100, 0)} S
              </span>
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] font-semibold text-[#475569]">
              {metrics.netExposure >= 0
                ? `${fmtWeightPct(metrics.netExposure, 0)} net bullish`
                : `${fmtWeightPct(metrics.netExposure, 0)} net bearish`}
            </div>
          </div>

          <div className="toy-card-sm bg-[#E0F2FE]/70 p-3.5">
            <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-[#475569]">
              <span>Live HL Markets</span>
              <InfoTip
                align="right"
                text="Live Hyperliquid /info perp universe, funding, and L2 order-book depth."
              />
            </div>
            <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#0369A1]">
              {provenance.hyperliquidLiveCoinsCount > 0
                ? provenance.hyperliquidLiveCoinsCount
                : crowding.assets.filter((a) => a.hasHyperliquidData).length}{' '}
              <span className="text-sm font-bold">Coins</span>
            </div>
            <div className="mt-0.5 text-[11px] text-[#475569]">
              {provenance.hyperliquidMode === 'live' ? 'Live Hyperliquid funding' : 'Snapshot depth'}
            </div>
          </div>
        </div>
      )}

      {/* Playful Tactile Control Ribbon */}
      <div className="toy-card-sm flex flex-wrap items-center justify-between gap-3 bg-[#FFFFFF] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#182230]">
            <Sliders className="h-3.5 w-3.5 text-[#0EA5E9]" strokeWidth={2.2} />
            Tune Playbook
          </span>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => onUpdateConfig({ factorHedgeEnabled: !factorHedgeEnabled })}
              className={`toy-btn px-3 py-1 text-xs ${
                factorHedgeEnabled
                  ? 'bg-[#10B981] text-[#FFFFFF]'
                  : 'bg-[#FFF9F0] text-[#475569] hover:text-[#182230]'
              }`}
            >
              {isPlain ? 'Hedge Market Swings' : 'Factor Beta Hedge'}:{' '}
              {factorHedgeEnabled ? 'ON' : 'OFF'}
            </button>
            <InfoTip text="Automatically adds small BTC/index offsets so a sudden market crash doesn't sink your good trade picks." />
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => onUpdateConfig({ invertContrarians: !invertContrarians })}
              className={`toy-btn px-3 py-1 text-xs ${
                invertContrarians
                  ? 'bg-[#F59E0B] text-[#182230]'
                  : 'bg-[#FFF9F0] text-[#475569] hover:text-[#182230]'
              }`}
            >
              {isPlain ? 'Bet Against Losers' : 'Invert Contrarians'}:{' '}
              {invertContrarians ? 'ON' : 'OFF'}
            </button>
            <InfoTip text="Flips calls from traders with long, statistically negative track records into fade signals." />
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => onUpdateConfig({ filterDomainTourists: !filterDomainTourists })}
              className={`toy-btn px-3 py-1 text-xs ${
                filterDomainTourists
                  ? 'bg-[#0EA5E9] text-[#FFFFFF]'
                  : 'bg-[#FFF9F0] text-[#475569] hover:text-[#182230]'
              }`}
            >
              {isPlain ? 'Specialists Only' : 'Filter Domain Tourists'}:{' '}
              {filterDomainTourists ? 'ON' : 'OFF'}
            </button>
            <InfoTip text="Penalizes crypto-only accounts calling stocks (or stock traders calling memecoins). Centaur found tourists underperform by -4.3%." />
          </div>

          {superteam.customPod ? (
            <button
              type="button"
              onClick={onResetCustomPod}
              className="toy-btn inline-flex items-center gap-1 bg-[#FEF3C7] px-2.5 py-1 text-xs text-[#182230]"
            >
              <RotateCcw className="h-3.5 w-3.5" strokeWidth={2.2} />
              Custom Team ({superteam.customPod.podSize}) · Reset
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-xs font-bold text-[#182230]">
            <span>{isPlain ? 'Max Risk' : 'Target Vol'}</span>
            <InfoTip text="Annual risk budget — higher % means bigger position sizes and bigger swings." />
            <input
              type="range"
              min={10}
              max={40}
              step={2}
              value={targetVolPct}
              onChange={(e) => onUpdateConfig({ targetVolPct: Number(e.target.value) })}
              className="quant-slider w-24"
              aria-label="Maximum annual risk limit"
            />
            <span className="w-10 text-right font-mono-num font-extrabold text-[#0369A1]">
              {targetVolPct}%
            </span>
          </label>

          <div className="flex items-center gap-1.5 text-xs font-bold text-[#182230]">
            <span>{isPlain ? 'Team Size' : 'Superteam K'}</span>
            <div className="inline-flex rounded-xl border-2 border-[#182230] bg-[#FFF9F0] p-0.5">
              {[3, 4, 5, 6, 7, 8].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => onUpdateConfig({ superteamSize: k, customTraderIds: undefined })}
                  className={`rounded-lg px-2 py-0.5 font-mono-num text-xs font-bold transition ${
                    superteamSize === k && !superteam.customPod
                      ? 'bg-[#182230] text-[#FFF9F0]'
                      : 'text-[#475569] hover:text-[#182230]'
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>

          {isUpdating ? (
            <span className="rounded-lg border border-[#182230] bg-[#FEF3C7] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#182230]">
              UPDATING...
            </span>
          ) : null}
        </div>
      </div>

      {/* Main Workspace Split: Today's Suggested Portfolio (Left) + Early Opportunity vs Crowded Trap (Right) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: Today's Suggested Portfolio Table */}
        <section className="toy-card flex flex-col overflow-hidden xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#182230] bg-[#FFF9F0] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Layers className="h-4 w-4 text-[#0EA5E9]" strokeWidth={2.2} />
              <h2 className="font-display text-base font-bold text-[#182230]">
                {isPlain
                  ? "Today's Suggested Portfolio"
                  : 'Optimal Target Meta-Portfolio (Black-Litterman)'}
              </h2>
              {classFilter === 'all' && !showAllLegs && filteredLegs.length > 6 ? (
                <span className="rounded-lg border border-[#182230]/25 bg-[#FFFFFF] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#475569]">
                  Showing Top 6 of {filteredLegs.length}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(['all', 'crypto', 'stocks', 'indices', 'commodities', 'fx'] as const).map((cls) => (
                <button
                  key={cls}
                  type="button"
                  onClick={() => setClassFilter(cls)}
                  className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold transition ${
                    classFilter === cls
                      ? 'border-[#182230] bg-[#182230] text-[#FFF9F0]'
                      : 'border-transparent text-[#475569] hover:border-[#182230]/30 hover:bg-[#FFFFFF] hover:text-[#182230]'
                  }`}
                >
                  {cls === 'all'
                    ? `All (${portfolio.legs.length})`
                    : isPlain
                      ? formatAssetClassPlain(cls)
                      : formatAssetClassLabel(cls)}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b-2 border-[#182230] bg-[#FEF3C7]/45 text-[11px] font-bold text-[#182230]">
                  <th className="py-2.5 pl-4 pr-2">Asset</th>
                  <th className="px-2 py-2.5">
                    <span className="inline-flex items-center gap-1">
                      {isPlain ? 'Suggested Trade' : 'Target Weight'}
                      <InfoTip text="Exact BUY or SHORT slice of your portfolio recommended by your Dream Team." />
                    </span>
                  </th>
                  <th className="px-2 py-2.5 text-right">
                    <span className="inline-flex items-center justify-end gap-1">
                      {isPlain ? (
                        'Expected Edge'
                      ) : (
                        <>
                          Post. <span className="normal-case">μ_BL</span>
                        </>
                      )}
                      <InfoTip text="Expected annual return boost from your team's signal after checking market crowding." />
                    </span>
                  </th>
                  <th className="px-2 py-2.5">
                    <span className="inline-flex items-center gap-1">
                      {isPlain ? 'Leverage Mood' : 'HL Funding / OI'}
                      <InfoTip text="Live Hyperliquid perp funding rate. Overheated funding warns that too many leveraged traders are already piled in." />
                    </span>
                  </th>
                  <th className="px-2 py-2.5 text-right">
                    <span className="inline-flex items-center justify-end gap-1">
                      {isPlain ? 'Exit If Wrong' : 'wrongIf Stop'}
                      <InfoTip text="Price level extracted from Centaur trader theses where the trade idea is proven wrong." />
                    </span>
                  </th>
                  <th className="py-2.5 pl-2 pr-4">
                    {isPlain ? 'Backed By & Posts' : 'Superteam / Evidence'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {visibleLegs.map((leg) => {
                  const expanded = expandedAssetId === leg.assetId
                  const assetMeta = assetById.get(leg.assetId)
                  const assetCrowding = crowding.byAssetId[leg.assetId]
                  const evidence = evidenceByAssetId[leg.assetId] ?? []
                  const isLong = leg.weight >= 0
                  const mood = leverageMoodBadge(
                    leg,
                    assetCrowding,
                    isPlain,
                    assetMeta?.openInterestUsd,
                  )

                  return (
                    <Fragment key={`${leg.assetId}-${leg.isFactorHedge ? 'hedge' : 'alpha'}`}>
                      <tr
                        id={`portfolio-row-${leg.assetId}`}
                        onClick={() => setExpandedAssetId(expanded ? null : leg.assetId)}
                        className={`cursor-pointer transition ${
                          expanded ? 'bg-[#E0F2FE]/45' : 'hover:bg-[#FFF9F0]'
                        }`}
                      >
                        <td className="py-2.5 pl-4 pr-2">
                          <div className="flex items-center gap-2">
                            {expanded ? (
                              <ChevronDown className="h-4 w-4 shrink-0 text-[#0EA5E9]" strokeWidth={2.4} />
                            ) : (
                              <ChevronRight className="h-4 w-4 shrink-0 text-[#64748B]" strokeWidth={2.2} />
                            )}
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono-num text-sm font-extrabold text-[#182230]">
                                  {leg.symbol}
                                </span>
                                <span
                                  className={`rounded-md border border-[#182230]/25 px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                    ASSET_CLASS_STYLE[leg.assetClass] ?? ASSET_CLASS_STYLE.other
                                  }`}
                                >
                                  {isPlain
                                    ? formatAssetClassPlain(leg.assetClass)
                                    : formatAssetClassLabel(leg.assetClass)}
                                </span>
                                {leg.isFactorHedge ? (
                                  <span className="rounded-md border border-[#182230] bg-[#FEF3C7] px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-[#92400E]">
                                    {isPlain ? 'CRASH HEDGE' : 'FACTOR HEDGE'}
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 text-[11px] text-[#475569]">
                                {leg.name} ·{' '}
                                <span className="font-mono-num font-semibold text-[#182230]">
                                  {fmtPrice(leg.currentPrice, leg.quoteSymbol)}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-2 py-2.5">
                          <span
                            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-xl border-2 border-[#182230] px-2.5 py-1 font-mono-num text-xs font-extrabold shadow-[2px_2px_0_#182230] ${
                              isLong
                                ? 'bg-[#10B981] text-[#FFFFFF]'
                                : 'bg-[#F43F5E] text-[#FFFFFF]'
                            }`}
                          >
                            {isLong ? 'BUY' : 'SHORT'} {(Math.abs(leg.weight) * 100).toFixed(1)}%
                          </span>
                        </td>

                        <td className="px-2 py-2.5 text-right">
                          <div
                            className={`font-mono-num text-xs font-extrabold ${
                              leg.posteriorReturnPct >= 0 ? 'text-[#047857]' : 'text-[#BE123C]'
                            }`}
                          >
                            {fmtSignedPct(leg.posteriorReturnPct, 1)}
                          </div>
                          <div className="text-[10px] font-medium text-[#475569]">
                            {edgeBoostLabel(leg.gammaMultiplier, isPlain)}
                          </div>
                        </td>

                        <td className="px-2 py-2.5">
                          <div
                            className={`inline-flex flex-col rounded-lg border border-[#182230]/25 px-2 py-1 font-mono-num text-[10px] font-bold ${mood.cls}`}
                          >
                            <span className="whitespace-nowrap">{mood.label}</span>
                            {mood.sub ? (
                              <span className="font-normal opacity-80">{mood.sub}</span>
                            ) : null}
                          </div>
                        </td>

                        <td className="px-2 py-2.5 text-right font-mono-num">
                          {leg.wrongIfLevel !== null ? (
                            <div>
                              <div className="font-bold text-[#182230]">
                                {fmtPrice(leg.wrongIfLevel, leg.quoteSymbol)}
                              </div>
                              <div className="text-[10px] font-bold text-[#B45309]">
                                {leg.stopDistancePct !== null
                                  ? `(-${Math.abs(leg.stopDistancePct).toFixed(1)}%)`
                                  : 'STOP SET'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[#94A3B8]">—</span>
                          )}
                        </td>

                        <td className="py-2.5 pl-2 pr-4">
                          <div className="flex flex-wrap items-center gap-1">
                            {leg.contributors.slice(0, 2).map((c) => (
                              <span
                                key={`${leg.assetId}-${c.traderId}`}
                                className="rounded-lg border border-[#182230]/30 bg-[#FFF9F0] px-1.5 py-0.5 text-[10px] font-bold text-[#182230]"
                              >
                                {c.traderName}
                                {c.inverted ? ' (Fade)' : ''}
                              </span>
                            ))}
                            {leg.contributors.length > 2 ? (
                              <span className="font-mono-num text-[10px] font-bold text-[#475569]">
                                +{leg.contributors.length - 2}
                              </span>
                            ) : null}
                            {evidence.length > 0 ? (
                              <span className="ml-auto inline-flex items-center gap-0.5 rounded-md bg-[#E0F2FE] px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-[#0369A1]">
                                <MessageSquareQuote className="h-3 w-3" strokeWidth={2.2} />
                                {evidence.length}
                              </span>
                            ) : null}
                          </div>
                        </td>
                      </tr>

                      {/* Expanded Plain-English Why-Box + Original Trader Posts */}
                      {expanded ? (
                        <tr className="bg-[#FFF9F0]">
                          <td colSpan={6} className="px-4 py-4">
                            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                              {/* Left: Why Metabook Likes This Trade */}
                              <div className="space-y-2.5 rounded-2xl border-2 border-[#182230] bg-[#FFFFFF] p-3.5 shadow-[3px_3px_0_#182230] lg:col-span-5">
                                <div className="font-display text-xs font-bold uppercase tracking-wider text-[#0369A1]">
                                  {isPlain
                                    ? 'Why Metabook Likes This Trade'
                                    : 'Black-Litterman & Factor Telemetry'}
                                </div>

                                {/* Plain-English 2-3 Bullets */}
                                <ul className="space-y-1.5 text-xs leading-relaxed text-[#334155]">
                                  <li className="flex items-start gap-2">
                                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#10B981]" />
                                    <span>
                                      {leg.isFactorHedge
                                        ? `Auto-added crash protection offsetting hidden ${leg.assetClass} index swings.`
                                        : leg.contributors.length > 0
                                          ? `Backed by ${leg.contributors
                                              .slice(0, 3)
                                              .map((c) => c.traderName)
                                              .join(', ')} (${fmtNum(leg.effectiveIndependentVoters, 1)} independent voices).`
                                          : 'Sized from smart-money positioning across your Dream Team.'}
                                    </span>
                                  </li>
                                  <li className="flex items-start gap-2">
                                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#0EA5E9]" />
                                    <span>
                                      Market crowding check:{' '}
                                      <strong className="text-[#182230]">
                                        {formatQuadrantPlain(leg.crowdingQuadrant)}
                                      </strong>{' '}
                                      ({edgeBoostLabel(leg.gammaMultiplier, true)}).
                                    </span>
                                  </li>
                                  {leg.wrongIfLevel !== null ? (
                                    <li className="flex items-start gap-2">
                                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#F59E0B]" />
                                      <span>
                                        Exit guard at{' '}
                                        <strong className="font-mono-num text-[#182230]">
                                          {fmtPrice(leg.wrongIfLevel, leg.quoteSymbol)}
                                        </strong>
                                        {leg.targetLevel !== null
                                          ? ` · Target ${fmtPrice(leg.targetLevel, leg.quoteSymbol)}`
                                          : ''}
                                        .
                                      </span>
                                    </li>
                                  ) : null}
                                </ul>

                                {leg.wrongIfSummary ? (
                                  <div className="rounded-xl border-2 border-[#182230] bg-[#FEF3C7] p-2.5 text-[11px] text-[#182230]">
                                    <span className="font-bold">Exit Rule: </span>
                                    {leg.wrongIfSummary}
                                  </div>
                                ) : null}

                                {/* Show Raw Quant Math strip in Quant Mode (or subtle footer) */}
                                {!isPlain ? (
                                  <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] p-2 font-mono-num text-[10px] text-[#475569]">
                                    <span>Prior π: {fmtSignedPct(leg.equilibriumReturnPct, 1)}</span>
                                    <span>View Q: {fmtSignedPct(leg.viewReturnPct, 1)}</span>
                                    <span>Ann Vol σ: {fmtPct(leg.annualizedVolPct, 1)}</span>
                                    <span>
                                      BTC β / Eq β: {fmtNum(leg.cryptoBeta, 2)} /{' '}
                                      {fmtNum(leg.equityBeta, 2)}
                                    </span>
                                  </div>
                                ) : null}

                                {leg.contributors.length > 0 ? (
                                  <div className="space-y-1 pt-1">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#475569]">
                                      Dream Team Backers
                                    </div>
                                    {leg.contributors.map((c) => (
                                      <div
                                        key={`${leg.assetId}-contrib-${c.traderId}`}
                                        className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#FFF9F0] px-2 py-1 text-[11px]"
                                      >
                                        <span className="font-bold text-[#182230]">
                                          {c.traderName}{' '}
                                          <span
                                            className={
                                              c.direction === 'long'
                                                ? 'font-mono-num text-[#047857]'
                                                : 'font-mono-num text-[#BE123C]'
                                            }
                                          >
                                            {c.direction === 'long' ? 'BUY' : 'SHORT'}
                                          </span>
                                        </span>
                                        <div className="flex items-center gap-1.5 font-mono-num text-[10px]">
                                          {c.betterThanTraderEntry ? (
                                            <span className="rounded bg-[#ECFDF5] px-1.5 py-0.5 font-bold text-[#047857]">
                                              BETTER ENTRY NOW
                                            </span>
                                          ) : null}
                                          {c.domainTag === 'domain_tourist' ? (
                                            <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 font-bold text-[#B45309]">
                                              OUTSIDE SPECIALTY
                                            </span>
                                          ) : null}
                                          <span className="text-[#475569]">
                                            {fmtSignedPct(c.openReturnPct, 1)}
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                ) : null}
                              </div>

                              {/* Right: Original Trader Posts */}
                              <div className="space-y-2 rounded-2xl border-2 border-[#182230] bg-[#FFFFFF] p-3.5 shadow-[3px_3px_0_#182230] lg:col-span-7">
                                <div className="flex items-center justify-between">
                                  <span className="font-display text-xs font-bold uppercase tracking-wider text-[#182230]">
                                    Original Trader Posts ({evidence.length})
                                  </span>
                                  <span className="font-mono-num text-[10px] text-[#64748B]">
                                    Unaltered Centaur X & Telegram proof
                                  </span>
                                </div>

                                {evidence.length === 0 ? (
                                  <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#FFF9F0] p-3 text-xs text-[#475569]">
                                    {leg.isFactorHedge
                                      ? 'Automatic crash-hedge position sized by Metabook to strip broad index swings.'
                                      : 'Position aggregated from structured Centaur v2 holdings in this window.'}
                                  </div>
                                ) : (
                                  <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                                    {evidence.slice(0, 4).map((ev) => {
                                      const isOpinionOnly = ev.eventType === 'view'
                                      return (
                                        <article
                                          key={ev.id}
                                          className="rounded-xl border-2 border-[#182230]/20 bg-[#FFF9F0] p-2.5"
                                        >
                                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <span className="font-bold text-[#182230]">
                                                {ev.traderName}
                                              </span>
                                              {ev.traderHandle ? (
                                                <span className="font-mono-num text-[#64748B]">
                                                  {ev.traderHandle}
                                                </span>
                                              ) : null}
                                              <span
                                                className={`rounded-md border border-[#182230]/30 px-1.5 py-0.5 font-mono-num text-[9px] font-bold uppercase ${
                                                  isOpinionOnly
                                                    ? 'bg-[#FEF3C7] text-[#92400E]'
                                                    : 'bg-[#ECFDF5] text-[#047857]'
                                                }`}
                                              >
                                                {isOpinionOnly ? 'OPINION ONLY' : 'REAL TRADE'}
                                              </span>
                                              {ev.retrospective ? (
                                                <span className="inline-flex items-center gap-0.5 rounded bg-[#FFF1F2] px-1.5 py-0.5 font-mono-num text-[9px] font-bold text-[#BE123C]">
                                                  <AlertTriangle className="h-2.5 w-2.5" strokeWidth={2.2} />
                                                  HINDSIGHT BRAG
                                                </span>
                                              ) : null}
                                            </div>
                                            <div className="flex items-center gap-2 font-mono-num text-[10px] text-[#64748B]">
                                              <span>{fmtUtcTimestamp(ev.writtenAt)}</span>
                                              {ev.url ? (
                                                <a
                                                  href={ev.url}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  onClick={(e) => e.stopPropagation()}
                                                  className="inline-flex items-center gap-0.5 font-bold text-[#0369A1] hover:underline"
                                                >
                                                  Post
                                                  <ExternalLink className="h-2.5 w-2.5" strokeWidth={2.2} />
                                                </a>
                                              ) : null}
                                            </div>
                                          </div>
                                          <p className="mt-1.5 text-xs leading-relaxed text-[#334155]">
                                            “{ev.text}”
                                          </p>
                                        </article>
                                      )
                                    })}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          {classFilter === 'all' && filteredLegs.length > 6 ? (
            <div className="flex justify-center border-t-2 border-[#182230]/15 bg-[#FFF9F0] p-3">
              <button
                type="button"
                onClick={() => setShowAllLegs((v) => !v)}
                className="toy-btn inline-flex items-center gap-1.5 bg-[#FFFFFF] px-4 py-1.5 text-xs text-[#182230] hover:bg-[#FEF3C7]"
              >
                {showAllLegs ? (
                  <>
                    Show Top 6 Trades
                    <ChevronUp className="h-3.5 w-3.5" strokeWidth={2.4} />
                  </>
                ) : (
                  <>
                    Show All {filteredLegs.length} Trades
                    <ChevronDown className="h-3.5 w-3.5" strokeWidth={2.4} />
                  </>
                )}
              </button>
            </div>
          ) : null}
        </section>

        {/* Right: Early Opportunity vs. Crowded Trap Scatter Quadrant */}
        <div className="flex flex-col gap-4 xl:col-span-5">
          <section className="toy-card p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#182230]">
                  {isPlain
                    ? 'Early Opportunity vs. Crowded Trap'
                    : '2×2 Social-vs-Derivatives Crowding Quadrant'}
                </h2>
                <p className="mt-0.5 text-xs text-[#475569]">
                  {isPlain
                    ? 'Right = Top traders bullish · Up = Market leverage overcrowded'
                    : 'Centaur Skill Conviction (X) × Live Hyperliquid Funding/OI Crowding (Y)'}
                </p>
              </div>
              <span className="rounded-lg border-2 border-[#182230] bg-[#E0F2FE] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#0369A1]">
                {crowding.assets.length} ASSETS
              </span>
            </div>

            <div className="relative mt-3 h-[350px] w-full rounded-xl border-2 border-[#182230] bg-[#FFFDF9] p-1">
              {/* Crisp Quadrant Corner Labels away from ticks */}
              <div className="pointer-events-none absolute left-14 top-5 z-10 rounded-md border border-[#182230]/20 bg-[#FEF3C7]/90 px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold uppercase text-[#92400E]">
                {isPlain ? 'Squeeze Watch · Over-Shorted' : 'Contrarian Inflection'}
              </div>
              <div className="pointer-events-none absolute right-5 top-5 z-10 rounded-md border border-[#182230]/20 bg-[#FFF1F2]/90 px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold uppercase text-[#BE123C]">
                {isPlain ? 'Trap Risk · Too Crowded' : 'Crowded Liquidation Trap'}
              </div>
              <div className="pointer-events-none absolute bottom-12 left-14 z-10 rounded-md border border-[#182230]/20 bg-[#F1F5F9]/90 px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold uppercase text-[#475569]">
                {isPlain ? 'Weak Signal · Skip' : 'Neutral Noise'}
              </div>
              <div className="pointer-events-none absolute bottom-12 right-5 z-10 rounded-md border border-[#182230]/20 bg-[#ECFDF5]/95 px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold uppercase text-[#047857]">
                {isPlain ? 'Best Setup · Early & Calm' : 'Unpriced Smart Conviction'}
              </div>

              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart margin={{ top: 24, right: 24, bottom: 24, left: 6 }}>
                  <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                  <ReferenceArea x1={0} x2={1} y1={-1} y2={0} fill="#10B981" fillOpacity={0.08} />
                  <ReferenceArea x1={0} x2={1} y1={0} y2={1} fill="#F43F5E" fillOpacity={0.07} />
                  <ReferenceArea x1={-1} x2={0} y1={0} y2={1} fill="#F59E0B" fillOpacity={0.07} />
                  <ReferenceLine x={0} stroke="#94A3B8" strokeWidth={1.5} />
                  <ReferenceLine y={0} stroke="#94A3B8" strokeWidth={1.5} />
                  <XAxis
                    type="number"
                    dataKey="socialConviction"
                    domain={[-1, 1]}
                    ticks={[-1, -0.5, 0, 0.5, 1]}
                    tick={{ fill: '#475569', fontSize: 10 }}
                    stroke="#CBD5E1"
                    tickFormatter={(v: number) => v.toFixed(1)}
                    name="Top Trader Signal"
                  />
                  <YAxis
                    type="number"
                    dataKey="derivativesCrowding"
                    domain={[-1, 1]}
                    ticks={[-1, -0.5, 0, 0.5, 1]}
                    width={36}
                    tick={{ fill: '#475569', fontSize: 10 }}
                    stroke="#CBD5E1"
                    tickFormatter={(v: number) => v.toFixed(1)}
                    name="Market Crowding"
                  />
                  <ZAxis type="number" dataKey="zSize" range={[70, 220]} />
                  <Tooltip
                    content={<CrowdingTooltip isPlain={isPlain} />}
                    cursor={{ strokeDasharray: '3 3', stroke: '#0EA5E9' }}
                  />
                  <Scatter
                    data={scatterData}
                    isAnimationActive={false}
                    shape={(props: unknown) => {
                      const p = props as { cx?: number; cy?: number; payload?: ScatterPoint }
                      return (
                        <CustomTickerDot
                          cx={p.cx}
                          cy={p.cy}
                          payload={p.payload}
                          onPick={(id) => setExpandedAssetId(id)}
                        />
                      )
                    }}
                  />
                </ScatterChart>
              </ResponsiveContainer>
            </div>

            {/* 4 Quadrant Summary Pills */}
            <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
              {(
                [
                  'unpriced_smart_conviction',
                  'crowded_liquidation_trap',
                  'contrarian_inflection',
                  'neutral_noise',
                ] as const
              ).map((q) => (
                <div
                  key={q}
                  className="flex items-center justify-between rounded-xl border-2 border-[#182230]/20 bg-[#FFF9F0] px-2.5 py-1.5"
                >
                  <span className="flex items-center gap-1.5 font-bold text-[#182230]">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-[#182230]"
                      style={{ backgroundColor: QUADRANT_COLOR[q] }}
                    />
                    <span className="truncate">
                      {isPlain ? formatQuadrantPlain(q) : formatQuadrantLabel(q)}
                    </span>
                  </span>
                  <span className="font-mono-num font-extrabold text-[#182230]">
                    {crowding.quadrantCounts[q]}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Factor Hedge Legs List (if active) */}
          {portfolio.factorHedgeLegs.length > 0 ? (
            <section className="toy-card bg-[#FEF3C7]/45 p-4">
              <div className="font-display text-xs font-bold uppercase tracking-wider text-[#182230]">
                Active Crash-Protection Offset Legs
              </div>
              <div className="mt-2 space-y-1.5">
                {portfolio.factorHedgeLegs.map((h) => (
                  <div
                    key={`${h.assetId}-${h.factor}`}
                    className="flex items-center justify-between rounded-xl border-2 border-[#182230] bg-[#FFFFFF] px-3 py-1.5 text-xs"
                  >
                    <span className="font-bold text-[#182230]">
                      {h.symbol}{' '}
                      <span className="font-normal text-[#475569]">
                        ({h.factor === 'crypto_btc' ? 'Crypto index offset' : 'Stock index offset'})
                      </span>
                    </span>
                    <span className="font-mono-num font-extrabold text-[#B45309]">
                      {fmtWeightPct(h.weight, 1)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  )
}
