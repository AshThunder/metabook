'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ExternalLink,
  RotateCcw,
  Share2,
  Sparkles,
  Users,
} from 'lucide-react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { MetabookAnalysis, TraderArchetype } from '@metabook/quant-engine'
import type { LanguageMode } from '@/lib/types'
import {
  fmtNum,
  fmtPct,
  fmtSharpe,
  fmtSignedPct,
  formatArchetypeLabel,
  formatArchetypePlain,
  formatAssetClassLabel,
  formatAssetClassPlain,
} from '@/lib/format'
import { InfoTip } from './InfoTip'

interface SuperteamLabTabProps {
  analysis: MetabookAnalysis
  langMode: LanguageMode
  highlightTraderId?: number | null
  onSetCustomTraders: (traderIds: number[] | undefined) => void
  onShareSuperteam: () => void
}

type SortKey = 'calibratedRank' | 'rankDelta' | 'originality' | 'retro' | 'talkRatio'

const ARCHETYPE_BADGE: Record<TraderArchetype, string> = {
  slow_drift_compounder: 'bg-[#ECFDF5] text-[#047857]',
  fast_decay_momentum: 'bg-[#FEF3C7] text-[#B45309]',
  structural_contrarian: 'bg-[#FFF1F2] text-[#BE123C]',
  consistent_alpha: 'bg-[#E0F2FE] text-[#0369A1]',
  insufficient_sample: 'bg-[#F1F5F9] text-[#475569]',
}

function archetypeArtPath(archetype: TraderArchetype, hasTourists: boolean): string {
  if (hasTourists) return '/art/archetype-tourist.png'
  switch (archetype) {
    case 'slow_drift_compounder':
    case 'consistent_alpha':
      return '/art/archetype-patient.png'
    case 'fast_decay_momentum':
      return '/art/archetype-rocket.png'
    case 'structural_contrarian':
      return '/art/archetype-fade.png'
    default:
      return '/art/metabook-mascot.png'
  }
}

function corrCellStyle(val: number, isDiag: boolean): { bg: string; color: string } {
  if (isDiag) return { bg: '#E0F2FE', color: '#0369A1' }
  if (val >= 0.45) return { bg: '#FECDD3', color: '#9F1239' }
  if (val >= 0.25) return { bg: '#FDE68A', color: '#92400E' }
  if (val >= 0.1) return { bg: '#F1F5F9', color: '#334155' }
  return { bg: '#A7F3D0', color: '#065F46' }
}

const FOUR_STYLES = [
  {
    img: '/art/archetype-patient.png',
    title: 'Patient Winner',
    quantName: 'Slow-Drift Compounder',
    blurb: 'Calls keep paying off over 30 days. Easy to follow without rushing.',
    bg: 'bg-[#ECFDF5]',
  },
  {
    img: '/art/archetype-rocket.png',
    title: 'Quick Momentum',
    quantName: 'Fast-Decay Momentum',
    blurb: 'Big Day-1 pop that fades fast. Only worth taking in the first hours.',
    bg: 'bg-[#FEF3C7]',
  },
  {
    img: '/art/archetype-fade.png',
    title: 'Fade Candidate',
    quantName: 'Structural Contrarian',
    blurb: 'Consistently wrong across many calls — strong contrarian fade signal.',
    bg: 'bg-[#FFF1F2]',
  },
  {
    img: '/art/archetype-tourist.png',
    title: 'Outside Specialty',
    quantName: 'Domain Tourist',
    blurb: 'Pitching assets outside their home market (historically -4.3% worse).',
    bg: 'bg-[#E0F2FE]',
  },
]

export function SuperteamLabTab({
  analysis,
  langMode,
  highlightTraderId,
  onSetCustomTraders,
  onShareSuperteam,
}: SuperteamLabTabProps) {
  const isPlain = langMode === 'plain'
  const [sortBy, setSortBy] = useState<SortKey>('calibratedRank')
  const [showAllTraders, setShowAllTraders] = useState(false)
  const [selectedTraderId, setSelectedTraderId] = useState<number | null>(
    highlightTraderId ?? analysis.superteam.activePod.traderIds[0] ?? null,
  )

  useEffect(() => {
    if (typeof highlightTraderId === 'number') {
      setSelectedTraderId(highlightTraderId)
    }
  }, [highlightTraderId])

  const { superteam, bayesian, alphaDecay } = analysis
  const activePod = superteam.activePod
  const naivePod = superteam.naiveTopKPod
  const activeSet = useMemo(() => new Set(activePod.traderIds), [activePod.traderIds])

  const betterEntryTraderIds = useMemo(
    () => new Set(alphaDecay.betterThanEntryOpportunities.map((op) => op.traderId)),
    [alphaDecay.betterThanEntryOpportunities],
  )

  const matrixSlice = useMemo(() => {
    const cm = superteam.correlationMatrix
    const idxById = new Map<number, number>()
    cm.traderIds.forEach((id, i) => idxById.set(id, i))

    const orderedIds = [
      ...activePod.traderIds,
      ...bayesian.traders.map((t) => t.traderId).filter((id) => !activeSet.has(id)),
    ]
      .filter((id) => idxById.has(id))
      .slice(0, 10)

    const indices = orderedIds.map((id) => idxById.get(id)!)
    return {
      traderIds: orderedIds,
      names: indices.map((i) => cm.traderNames[i] ?? `#${cm.traderIds[i]}`),
      rows: indices.map((r) => indices.map((c) => cm.matrix[r]?.[c] ?? 0)),
    }
  }, [superteam.correlationMatrix, activePod.traderIds, bayesian.traders, activeSet])

  const termStructureData = useMemo(() => {
    const avgFor = (arch: TraderArchetype, field: 'return1dPct' | 'return7dPct' | 'return30dPct') => {
      const vals = alphaDecay.traders
        .filter((t) => t.archetype === arch)
        .map((t) => t[field])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
      if (vals.length === 0) return null
      return Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2))
    }

    const picked = selectedTraderId ? alphaDecay.byTraderId[selectedTraderId] : null

    return [
      {
        horizon: 'Day 1',
        slowDrift: avgFor('slow_drift_compounder', 'return1dPct'),
        fastDecay: avgFor('fast_decay_momentum', 'return1dPct'),
        contrarian: avgFor('structural_contrarian', 'return1dPct'),
        selected: picked?.return1dPct ?? null,
      },
      {
        horizon: 'Day 7',
        slowDrift: avgFor('slow_drift_compounder', 'return7dPct'),
        fastDecay: avgFor('fast_decay_momentum', 'return7dPct'),
        contrarian: avgFor('structural_contrarian', 'return7dPct'),
        selected: picked?.return7dPct ?? null,
      },
      {
        horizon: 'Day 30',
        slowDrift: avgFor('slow_drift_compounder', 'return30dPct'),
        fastDecay: avgFor('fast_decay_momentum', 'return30dPct'),
        contrarian: avgFor('structural_contrarian', 'return30dPct'),
        selected: picked?.return30dPct ?? null,
      },
    ]
  }, [alphaDecay, selectedTraderId])

  const selectedTraderName =
    (selectedTraderId ? bayesian.byTraderId[selectedTraderId]?.name : null) ?? 'Selected Trader'

  const sortedRows = useMemo(() => {
    const rows = bayesian.traders.map((b) => ({
      b,
      d: alphaDecay.byTraderId[b.traderId],
    }))
    rows.sort((x, y) => {
      switch (sortBy) {
        case 'rankDelta':
          return y.b.rankDelta - x.b.rankDelta
        case 'originality':
          return (y.d?.originalityScore ?? 0) - (x.d?.originalityScore ?? 0)
        case 'retro':
          return y.b.retrospectiveRatio - x.b.retrospectiveRatio
        case 'talkRatio':
          return y.b.talkToActionRatio - x.b.talkToActionRatio
        default:
          return x.b.calibratedRank - y.b.calibratedRank
      }
    })
    return rows
  }, [bayesian.traders, alphaDecay.byTraderId, sortBy])

  const handleToggleTraderInPod = (traderId: number) => {
    const next = new Set(activePod.traderIds)
    if (next.has(traderId)) {
      if (next.size <= 3) return
      next.delete(traderId)
    } else {
      if (next.size >= 10) return
      next.add(traderId)
    }
    onSetCustomTraders(Array.from(next))
  }

  const handleApplySwap = (removeId: number, addId: number) => {
    const next = activePod.traderIds.filter((id) => id !== removeId)
    if (!next.includes(addId)) next.push(addId)
    onSetCustomTraders(next)
  }

  return (
    <div className="space-y-4">
      {/* Head-to-Head Banner: Dream Team vs Top-5 Leaderboard */}
      <section className="toy-card bg-[#FFFFFF] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Users className="h-5 w-5 text-[#0EA5E9]" strokeWidth={2.2} />
              <h2 className="font-display text-lg font-bold text-[#182230]">
                {isPlain
                  ? `Dream Team vs. Top-${activePod.podSize} Leaderboard`
                  : `Tetlock Superteam Optimizer vs. Naive Top-${activePod.podSize} Leaderboard`}
              </h2>
              {superteam.customPod ? (
                <span className="rounded-lg border-2 border-[#182230] bg-[#FEF3C7] px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase text-[#92400E]">
                  CUSTOM TEAM
                </span>
              ) : (
                <span className="rounded-lg border-2 border-[#182230] bg-[#ECFDF5] px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase text-[#047857]">
                  BEST INDEPENDENT TEAM
                </span>
              )}
            </div>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#475569]">
              Copying the Top-5 leaderboard fails because they all make the exact same bets. Picking{' '}
              <strong className="text-[#182230]">{activePod.podSize} independent winners</strong>{' '}
              cuts max losses dramatically while keeping high returns.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {superteam.customPod ? (
              <button
                type="button"
                onClick={() => onSetCustomTraders(undefined)}
                className="toy-btn inline-flex items-center gap-1.5 bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#182230] hover:bg-[#FEF3C7]"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={2.2} />
                Restore Best Team
              </button>
            ) : null}

            <Link
              href={`/desk/${encodeURIComponent(activePod.slug)}`}
              className="toy-btn inline-flex items-center gap-1.5 bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#182230] hover:bg-[#E0F2FE]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#0EA5E9]" strokeWidth={2.2} />
              Open Permalink Desk
            </Link>

            <button
              type="button"
              onClick={onShareSuperteam}
              className="toy-btn inline-flex items-center gap-1.5 bg-[#F59E0B] px-3 py-1.5 text-xs text-[#182230] hover:bg-[#FBBF24]"
            >
              <Share2 className="h-3.5 w-3.5" strokeWidth={2.2} />
              Share Team Card
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border-2 border-[#182230] bg-[#E0F2FE]/55 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
              <span>{isPlain ? 'True Independent Bets' : 'Effective Bets (N_eff)'}</span>
              <InfoTip
                align="left"
                text="How many genuinely distinct trader opinions you get from this squad (closer to team size = less copying)."
              />
            </div>
            <div className="mt-1 flex items-baseline gap-2 font-mono-num">
              <span className="text-2xl font-extrabold text-[#0369A1]">
                {fmtNum(activePod.nEff, 2)}
              </span>
              <span className="text-xs font-semibold text-[#475569]">
                vs {fmtNum(naivePod.nEff, 2)} Top-{activePod.podSize}
              </span>
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] font-bold text-[#047857]">
              {(activePod.nEff / Math.max(0.01, naivePod.nEff)).toFixed(2)}× more independent
            </div>
          </div>

          <div className="rounded-2xl border-2 border-[#182230] bg-[#ECFDF5]/60 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
              <span>
                {isPlain ? (
                  'Same-Bet Overlap'
                ) : (
                  <>
                    Avg Pairwise Corr (<span className="normal-case">ρ</span>)
                  </>
                )}
              </span>
              <InfoTip text="Lower overlap means your traders win from different ideas instead of piling into the same coin." />
            </div>
            <div className="mt-1 flex items-baseline gap-2 font-mono-num">
              <span className="text-2xl font-extrabold text-[#047857]">
                {isPlain
                  ? `${Math.round(activePod.avgPairwiseCorrelation * 100)}%`
                  : fmtNum(activePod.avgPairwiseCorrelation, 2)}
              </span>
              <span className="text-xs font-semibold text-[#475569]">
                vs{' '}
                {isPlain
                  ? `${Math.round(naivePod.avgPairwiseCorrelation * 100)}%`
                  : fmtNum(naivePod.avgPairwiseCorrelation, 2)}{' '}
                Top-{activePod.podSize}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-[#475569]">Lower = safer diversification</div>
          </div>

          <div className="rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
              <span>{isPlain ? 'Team Reward / Risk' : 'Expected Pod Sharpe'}</span>
              <InfoTip text="Combined track-record score of your selected squad adjusted for sample size and overlap." />
            </div>
            <div className="mt-1 flex items-baseline gap-2 font-mono-num">
              <span className="text-2xl font-extrabold text-[#182230]">
                {fmtSharpe(activePod.expectedPodSharpe, 2)}
              </span>
              <span className="text-xs font-semibold text-[#475569]">
                vs {fmtSharpe(naivePod.expectedPodSharpe, 2)}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] font-semibold text-[#047857]">
              Spans {activePod.distinctAssetClasses.length} market types
            </div>
          </div>

          <div className="rounded-2xl border-2 border-[#182230] bg-[#FEF3C7]/45 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
              <span>{isPlain ? 'Clean Record / Original' : 'Integrity / Originality'}</span>
              <InfoTip
                align="right"
                text="Clean Record penalizes hindsight bragging; Original rewards being the first trader to call a move."
              />
            </div>
            <div className="mt-1 flex items-baseline gap-2 font-mono-num">
              <span className="text-2xl font-extrabold text-[#182230]">
                {fmtPct(activePod.avgIntegrity * 100, 0)}
              </span>
              <span className="text-sm font-bold text-[#0369A1]">
                / {fmtPct(activePod.avgOriginality * 100, 0)}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-[#475569]">
              Outside specialty: {fmtPct(activePod.domainTouristExposurePct, 1)}
            </div>
          </div>
        </div>
      </section>

      {/* Meet the 4 Trader Styles — Custom 3D Cartoon Figurines Strip */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {FOUR_STYLES.map((style) => (
          <div
            key={style.title}
            className={`toy-card-sm flex items-center gap-3 p-3 ${style.bg}`}
          >
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border-2 border-[#182230] bg-[#FFF9F0] shadow-[2px_2px_0_#182230]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={style.img}
                alt={style.title}
                width={64}
                height={64}
                className="h-full w-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold text-[#182230]">
                {isPlain ? style.title : style.quantName}
              </div>
              <p className="mt-0.5 text-[11px] leading-snug text-[#334155]">{style.blurb}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Mid Grid: Do These Traders Copy Each Other? (Left) + Swaps & Term Structure (Right) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className="toy-card p-4 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-[#182230]">
                {isPlain
                  ? 'Do These Traders Copy Each Other?'
                  : 'Pairwise Bet-Overlap Correlation Matrix (ρ_ij)'}
              </h3>
              <p className="mt-0.5 text-xs text-[#475569]">
                Green = independent ideas · Red = same crowded trades. Click any trader name to add
                or remove them from your Dream Team.
              </p>
            </div>
            <div className="flex items-center gap-2 font-mono-num text-[10px] font-bold text-[#182230]">
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded border border-[#182230] bg-[#A7F3D0]" /> Independent
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded border border-[#182230] bg-[#FDE68A]" /> Overlap
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-3 w-3 rounded border border-[#182230] bg-[#FECDD3]" /> Same Bets
              </span>
            </div>
          </div>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] border-separate border-spacing-1 text-[11px]">
              <thead>
                <tr>
                  <th className="w-36 px-1 py-1 text-left font-mono-num text-[10px] font-bold text-[#475569]">
                    TRADER
                  </th>
                  {matrixSlice.names.map((name, cIdx) => {
                    const id = matrixSlice.traderIds[cIdx]!
                    return (
                      <th
                        key={`col-${id}`}
                        className="px-1 py-1 text-center font-mono-num text-[10px] font-bold text-[#475569]"
                        title={name}
                      >
                        {name.slice(0, 6)}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {matrixSlice.traderIds.map((id, rIdx) => {
                  const name = matrixSlice.names[rIdx]!
                  const inPod = activeSet.has(id)
                  return (
                    <tr key={`row-${id}`}>
                      <td className="pr-1">
                        <button
                          type="button"
                          onClick={() => handleToggleTraderInPod(id)}
                          className={`flex w-full items-center gap-1.5 rounded-lg border-2 px-2 py-1 text-left text-[11px] font-bold transition ${
                            inPod
                              ? 'border-[#182230] bg-[#E0F2FE] text-[#182230]'
                              : 'border-transparent bg-[#FFF9F0] text-[#475569] hover:border-[#182230]/30 hover:text-[#182230]'
                          }`}
                        >
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full border border-[#182230] ${
                              inPod ? 'bg-[#10B981]' : 'bg-[#CBD5E1]'
                            }`}
                          />
                          <span className="truncate">{name}</span>
                        </button>
                      </td>
                      {matrixSlice.rows[rIdx]!.map((val, cIdx) => {
                        const isDiag = rIdx === cIdx
                        const st = corrCellStyle(val, isDiag)
                        return (
                          <td
                            key={`cell-${id}-${matrixSlice.traderIds[cIdx]}`}
                            className="rounded-md px-1 py-1.5 text-center font-mono-num text-[10px] font-bold"
                            style={{ backgroundColor: st.bg, color: st.color }}
                            title={`${name} × ${matrixSlice.names[cIdx]}: overlap ${Math.round(val * 100)}%`}
                          >
                            {isPlain ? `${Math.round(val * 100)}%` : val.toFixed(2)}
                          </td>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right: 1-Click Team Swaps + How Calls Hold Up Over Time */}
        <div className="flex flex-col gap-4 xl:col-span-5">
          <section className="toy-card p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-[#182230]">
                {isPlain ? '1-Click Team Upgrade Ideas' : 'Pod Swap Recommendations'}
              </h3>
              <span className="rounded-lg border border-[#182230]/30 bg-[#FFF9F0] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#475569]">
                {superteam.swapRecommendations.length} IDEAS
              </span>
            </div>

            {superteam.swapRecommendations.length === 0 ? (
              <p className="mt-2.5 text-xs text-[#475569]">
                Your current Dream Team is already at the best independence balance. Click any
                trader in the table below to try manual swaps!
              </p>
            ) : (
              <div className="mt-3 space-y-2">
                {superteam.swapRecommendations.slice(0, 3).map((swap) => (
                  <div
                    key={`${swap.removeTraderId}-${swap.addTraderId}`}
                    className="rounded-xl border-2 border-[#182230]/20 bg-[#FFF9F0] p-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-bold">
                        <span className="text-[#BE123C]">{swap.removeTraderName}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-[#475569]" strokeWidth={2.2} />
                        <span className="text-[#047857]">{swap.addTraderName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleApplySwap(swap.removeTraderId, swap.addTraderId)}
                        className="toy-btn bg-[#E0F2FE] px-2.5 py-0.5 text-[10px] text-[#0369A1] hover:bg-[#BAE6FD]"
                      >
                        Apply Swap
                      </button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-3 font-mono-num text-[11px] font-bold">
                      <span className={swap.deltaNEff >= 0 ? 'text-[#047857]' : 'text-[#BE123C]'}>
                        {isPlain ? 'Indep. Bets' : 'ΔN_eff'} {swap.deltaNEff >= 0 ? '+' : ''}
                        {swap.deltaNEff.toFixed(2)}
                      </span>
                      <span
                        className={swap.deltaExpectedSharpe >= 0 ? 'text-[#047857]' : 'text-[#BE123C]'}
                      >
                        {isPlain ? 'Score' : 'ΔSharpe'} {swap.deltaExpectedSharpe >= 0 ? '+' : ''}
                        {swap.deltaExpectedSharpe.toFixed(2)}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#475569]">{swap.rationale}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="toy-card p-4">
            <h3 className="font-display text-sm font-bold text-[#182230]">
              {isPlain
                ? 'How Calls Hold Up (Day 1 → Day 7 → Day 30)'
                : 'Alpha-Decay Term Structure (1D → 7D → 30D)'}
            </h3>
            <p className="mt-0.5 text-xs text-[#475569]">
              Patient Winners keep climbing over 30 days; Quick Momentum peaks early and fades.
            </p>

            <div className="mt-3 h-[210px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={termStructureData}
                  margin={{ top: 8, right: 12, bottom: 4, left: -10 }}
                >
                  <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="horizon"
                    stroke="#CBD5E1"
                    tick={{ fill: '#475569', fontSize: 11 }}
                  />
                  <YAxis
                    stroke="#CBD5E1"
                    tick={{ fill: '#475569', fontSize: 10 }}
                    tickFormatter={(v: number) => `${v}%`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '2px solid #182230',
                      borderRadius: '12px',
                      boxShadow: '3px 3px 0 #182230',
                      fontSize: '11px',
                    }}
                    formatter={(val: unknown) =>
                      typeof val === 'number' ? `${val > 0 ? '+' : ''}${val.toFixed(2)}%` : '—'
                    }
                  />
                  <Legend wrapperStyle={{ fontSize: '10px' }} />
                  <Line
                    type="monotone"
                    dataKey="slowDrift"
                    name={isPlain ? 'Patient Winners' : 'Slow-Drift Compounders'}
                    stroke="#10B981"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                    isAnimationActive={false}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="fastDecay"
                    name={isPlain ? 'Quick Momentum' : 'Fast-Decay Momentum'}
                    stroke="#F59E0B"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                    isAnimationActive={false}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="contrarian"
                    name={isPlain ? 'Fade Candidates' : 'Structural Contrarians'}
                    stroke="#F43F5E"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                    isAnimationActive={false}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="selected"
                    name={selectedTraderName}
                    stroke="#0EA5E9"
                    strokeWidth={3}
                    strokeDasharray="4 2"
                    dot={{ r: 4.5 }}
                    isAnimationActive={false}
                    connectNulls
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>
      </div>

      {/* Trader Forensics Scorecard Table */}
      <section className="toy-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#182230] bg-[#FFF9F0] px-4 py-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#182230]">
              {isPlain
                ? `Trader Scorecard & Trading Styles (${sortedRows.length} Traders)`
                : `Forensic Integrity & Alpha-Decay X-Ray (${sortedRows.length} Traders)`}
            </h3>
            <p className="text-xs text-[#475569]">
              Missing Centaur returns show cleanly as{' '}
              <span className="font-mono-num font-bold text-[#182230]">—</span> (never faked as 0%).
              Click a trader to inspect their 30-day curve above.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            <span className="mr-1 font-bold text-[#475569]">Sort:</span>
            {(
              [
                { id: 'calibratedRank', label: isPlain ? 'Smart Rank' : 'Calib Rank' },
                { id: 'rankDelta', label: 'Rank Jump' },
                { id: 'originality', label: isPlain ? 'First to Call' : 'Originality' },
                { id: 'retro', label: isPlain ? 'Hindsight Brags' : 'Retro %' },
                { id: 'talkRatio', label: isPlain ? 'All Talk' : 'Talk/Action' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSortBy(opt.id)}
                className={`rounded-lg border px-2 py-1 text-[10px] font-bold transition ${
                  sortBy === opt.id
                    ? 'border-[#182230] bg-[#182230] text-[#FFF9F0]'
                    : 'border-transparent text-[#475569] hover:border-[#182230]/30 hover:bg-[#FFFFFF]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b-2 border-[#182230] bg-[#FEF3C7]/45 text-[11px] font-bold text-[#182230]">
                <th className="py-2.5 pl-4 pr-2">Team</th>
                <th className="px-2 py-2.5">Trader</th>
                <th className="px-2 py-2.5">
                  {isPlain ? 'Leaderboard → Smart Rank' : 'Raw → Calib'}
                </th>
                <th className="px-2 py-2.5">{isPlain ? 'Trading Style' : 'Archetype & Entry'}</th>
                <th className="px-2 py-2.5 text-right">1D / 7D / 30D</th>
                <th className="px-2 py-2.5 text-right">
                  {isPlain ? 'Skill Score' : 'Shrunk SR'}
                </th>
                <th className="px-2 py-2.5 text-right">
                  {isPlain ? 'First to Call' : 'Originality'}
                </th>
                <th className="px-2 py-2.5 text-right">
                  {isPlain ? 'Hindsight Brags' : 'Retro %'}
                </th>
                <th className="px-2 py-2.5 text-right">
                  {isPlain ? 'All Talk vs. Trades' : 'Talk/Act'}
                </th>
                <th className="py-2.5 pl-2 pr-4">
                  {isPlain ? 'Specialty Check' : 'Domain Audit'}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {sortedRows.slice(0, showAllTraders ? sortedRows.length : 25).map(({ b, d }) => {
                const inPod = activeSet.has(b.traderId)
                const isSelected = selectedTraderId === b.traderId
                const hasBetterEntry = betterEntryTraderIds.has(b.traderId)
                const arch = d?.archetype ?? 'insufficient_sample'
                const artImg = archetypeArtPath(arch, b.domainTouristOpenPositions > 0)

                return (
                  <tr
                    key={b.traderId}
                    onClick={() => setSelectedTraderId(b.traderId)}
                    className={`cursor-pointer transition ${
                      isSelected ? 'bg-[#E0F2FE]/45' : 'hover:bg-[#FFF9F0]'
                    }`}
                  >
                    <td className="py-2.5 pl-4 pr-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleToggleTraderInPod(b.traderId)
                        }}
                        className={`rounded-lg border-2 border-[#182230] px-2 py-0.5 font-mono-num text-[10px] font-bold transition ${
                          inPod
                            ? 'bg-[#10B981] text-[#FFFFFF]'
                            : 'bg-[#FFFFFF] text-[#475569] hover:bg-[#FEF3C7] hover:text-[#182230]'
                        }`}
                      >
                        {inPod ? 'ON TEAM' : '+ PICK'}
                      </button>
                    </td>

                    <td className="px-2 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg border-2 border-[#182230] bg-[#FFF9F0]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={artImg}
                            alt=""
                            width={32}
                            height={32}
                            className="h-full w-full object-cover"
                          />
                        </div>
                        <div>
                          <div className="font-bold text-[#182230]">{b.name}</div>
                          <div className="font-mono-num text-[10px] text-[#64748B]">
                            {b.handle ?? `#${b.traderId}`} ·{' '}
                            {isPlain
                              ? formatAssetClassPlain(b.primaryAssetClass)
                              : formatAssetClassLabel(b.primaryAssetClass)}
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-2 py-2.5 font-mono-num">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[#64748B]">#{b.rawRank}</span>
                        <span className="text-[#94A3B8]">→</span>
                        <span className="font-extrabold text-[#182230]">#{b.calibratedRank}</span>
                        {b.rankDelta !== 0 ? (
                          <span
                            className={`inline-flex items-center rounded-md px-1 py-0.5 text-[10px] font-bold ${
                              b.rankDelta > 0
                                ? 'bg-[#ECFDF5] text-[#047857]'
                                : 'bg-[#FFF1F2] text-[#BE123C]'
                            }`}
                          >
                            {b.rankDelta > 0 ? (
                              <ArrowUpRight className="h-3 w-3" strokeWidth={2.4} />
                            ) : (
                              <ArrowDownRight className="h-3 w-3" strokeWidth={2.4} />
                            )}
                            {Math.abs(b.rankDelta)}
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="px-2 py-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`rounded-lg border border-[#182230]/25 px-2 py-0.5 text-[10px] font-bold ${ARCHETYPE_BADGE[arch]}`}
                        >
                          {isPlain ? formatArchetypePlain(arch) : formatArchetypeLabel(arch)}
                        </span>
                        {hasBetterEntry ? (
                          <span className="inline-flex items-center gap-0.5 rounded-lg border-2 border-[#182230] bg-[#FEF3C7] px-1.5 py-0.5 font-mono-num text-[9px] font-extrabold text-[#182230]">
                            <Sparkles className="h-2.5 w-2.5 text-[#D97706]" strokeWidth={2.2} />
                            {isPlain ? 'Better Entry Now!' : 'Better-Than-Trader Entry'}
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="px-2 py-2.5 text-right font-mono-num text-[11px]">
                      <span className="text-[#64748B]">{fmtSignedPct(d?.return1dPct, 1)}</span>
                      <span className="mx-1 text-[#CBD5E1]">/</span>
                      <span className="text-[#334155]">{fmtSignedPct(d?.return7dPct, 1)}</span>
                      <span className="mx-1 text-[#CBD5E1]">/</span>
                      <span
                        className={
                          (d?.return30dPct ?? 0) > 0
                            ? 'font-bold text-[#047857]'
                            : (d?.return30dPct ?? 0) < 0
                              ? 'font-bold text-[#BE123C]'
                              : 'text-[#64748B]'
                        }
                      >
                        {fmtSignedPct(d?.return30dPct, 1)}
                      </span>
                    </td>

                    <td className="px-2 py-2.5 text-right font-mono-num">
                      <div
                        className={
                          b.shrunkSharpe >= 0.4
                            ? 'font-extrabold text-[#047857]'
                            : b.shrunkSharpe < 0
                              ? 'font-extrabold text-[#BE123C]'
                              : 'font-bold text-[#182230]'
                        }
                      >
                        {fmtSharpe(b.shrunkSharpe, 2)}
                      </div>
                      <div className="text-[10px] text-[#64748B]">{b.scored30d} trades</div>
                    </td>

                    <td className="px-2 py-2.5 text-right font-mono-num">
                      <span
                        className={
                          (d?.originalityScore ?? 0) >= 0.65
                            ? 'font-bold text-[#0369A1]'
                            : 'text-[#475569]'
                        }
                      >
                        {d ? fmtPct(d.originalityScore * 100, 0) : '—'}
                      </span>
                    </td>

                    <td className="px-2 py-2.5 text-right font-mono-num">
                      <span
                        className={
                          b.retrospectiveRatio >= 0.25
                            ? 'font-bold text-[#BE123C]'
                            : b.retrospectiveRatio > 0.1
                              ? 'font-bold text-[#B45309]'
                              : 'text-[#475569]'
                        }
                      >
                        {fmtPct(b.retrospectiveRatio * 100, 0)}
                      </span>
                    </td>

                    <td className="px-2 py-2.5 text-right font-mono-num">
                      <span
                        className={
                          b.talkToActionRatio >= 1.5
                            ? 'font-bold text-[#B45309]'
                            : 'text-[#475569]'
                        }
                      >
                        {fmtNum(b.talkToActionRatio, 2)}×
                      </span>
                    </td>

                    <td className="py-2.5 pl-2 pr-4">
                      {b.domainTouristOpenPositions > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#182230]/40 bg-[#FEF3C7] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#92400E]">
                          <AlertTriangle className="h-3 w-3" strokeWidth={2.2} />
                          {b.domainTouristOpenPositions}{' '}
                          {isPlain ? 'OUTSIDE' : 'TOURIST'}
                        </span>
                      ) : (
                        <span className="font-mono-num text-[10px] font-bold text-[#047857]">
                          {isPlain ? 'SPECIALIST' : 'IN-DOMAIN'}
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {sortedRows.length > 25 ? (
          <div className="flex justify-center border-t-2 border-[#182230]/15 bg-[#FFF9F0] p-3">
            <button
              type="button"
              onClick={() => setShowAllTraders((v) => !v)}
              className="toy-btn bg-[#FFFFFF] px-4 py-1.5 text-xs text-[#182230] hover:bg-[#FEF3C7]"
            >
              {showAllTraders
                ? 'Show Top 25 Traders'
                : `Show All ${sortedRows.length} Tracked Traders`}
            </button>
          </div>
        ) : null}
      </section>
    </div>
  )
}
