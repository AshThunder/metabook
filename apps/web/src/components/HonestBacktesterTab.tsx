'use client'

import { useMemo } from 'react'
import { BarChart3, Clock, Share2, ShieldCheck } from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type {
  BacktestStrategyId,
  MetabookAnalysis,
  MetabookConfig,
} from '@metabook/quant-engine'
import type { LanguageMode } from '@/lib/types'
import {
  fmtNum,
  fmtPct,
  fmtSharpe,
  fmtSignedPct,
  formatStrategyNamePlain,
} from '@/lib/format'
import { InfoTip } from './InfoTip'

interface HonestBacktesterTabProps {
  analysis: MetabookAnalysis
  config: Partial<MetabookConfig>
  langMode: LanguageMode
  isUpdating: boolean
  onUpdateConfig: (patch: Partial<MetabookConfig>) => void
  onShareBacktest: () => void
}

const LAG_PRESETS = [
  { label: '0h', hours: 0 },
  { label: '15m', hours: 0.25 },
  { label: '1h', hours: 1 },
  { label: '6h', hours: 6 },
  { label: '24h', hours: 24 },
]

const STRATEGY_COLORS: Record<BacktestStrategyId, string> = {
  metabook_superteam: '#0EA5E9',
  naive_top5_leaderboard: '#F59E0B',
  reach_weighted_kols: '#F43F5E',
  single_kol_copy: '#64748B',
  btc_buy_hold: '#10B981',
}

const STRATEGY_PLAIN_DESC: Record<BacktestStrategyId, string> = {
  metabook_superteam:
    'Your 5 independent winning traders with crash protection and hindsight brags removed.',
  naive_top5_leaderboard:
    'Blindly copying the top 5 traders on the public leaderboard (high overlap).',
  reach_weighted_kols: 'Following the loudest accounts ranked by follower count alone.',
  single_kol_copy: 'Putting everything behind just 1 top-ranked trader.',
  btc_buy_hold: 'Simply buying and holding Bitcoin over the exact same period.',
}

export function HonestBacktesterTab({
  analysis,
  config,
  langMode,
  isUpdating,
  onUpdateConfig,
  onShareBacktest,
}: HonestBacktesterTabProps) {
  const isPlain = langMode === 'plain'
  const { backtest } = analysis
  const entryLagHours = config.entryLagHours ?? analysis.config.entryLagHours
  const slippageBps = config.slippageBps ?? analysis.config.slippageBps
  const fundingBpsPerDay = config.fundingBpsPerDay ?? analysis.config.fundingBpsPerDay
  const excludeRetrospective = config.excludeRetrospective ?? analysis.config.excludeRetrospective
  const filterDomainTourists = config.filterDomainTourists ?? analysis.config.filterDomainTourists
  const factorHedgeEnabled = config.factorHedgeEnabled ?? analysis.config.factorHedgeEnabled
  const invertContrarians = config.invertContrarians ?? analysis.config.invertContrarians

  const chartSeries = useMemo(() => {
    const mb = backtest.byId.metabook_superteam.equityCurve
    const naive = backtest.byId.naive_top5_leaderboard.equityCurve
    const reach = backtest.byId.reach_weighted_kols.equityCurve
    const single = backtest.byId.single_kol_copy.equityCurve
    const btc = backtest.byId.btc_buy_hold.equityCurve

    return mb.map((pt, idx) => ({
      date: pt.date.slice(5),
      fullDate: pt.date,
      metabook: Number(pt.equity.toFixed(2)),
      naive: Number((naive[idx]?.equity ?? 100).toFixed(2)),
      reach: Number((reach[idx]?.equity ?? 100).toFixed(2)),
      single: Number((single[idx]?.equity ?? 100).toFixed(2)),
      btc: Number((btc[idx]?.equity ?? 100).toFixed(2)),
      ddMetabook: Number(pt.drawdownPct.toFixed(2)),
      ddNaive: Number((naive[idx]?.drawdownPct ?? 0).toFixed(2)),
      ddReach: Number((reach[idx]?.drawdownPct ?? 0).toFixed(2)),
    }))
  }, [backtest])

  const lagChartData = useMemo(
    () =>
      backtest.lagSensitivityCurve.map((pt) => ({
        lagLabel: pt.lagHours === 0.25 ? '15m' : `${pt.lagHours}h`,
        metabookSharpe: Number(pt.metabookSharpe.toFixed(2)),
        naiveSharpe: Number(pt.naiveSharpe.toFixed(2)),
        reachSharpe: Number(pt.reachSharpe.toFixed(2)),
        metabookRet: Number(pt.metabookReturnPct.toFixed(1)),
      })),
    [backtest.lagSensitivityCurve],
  )

  return (
    <div className="space-y-4">
      {/* Parameter Deck */}
      <section className="toy-card bg-[#FFFFFF] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-[#0EA5E9]" strokeWidth={2.2} />
              <h2 className="font-display text-lg font-bold text-[#182230]">
                {isPlain
                  ? 'Real-World Copy Test (Delays & Fees Included)'
                  : 'Honest Walk-Forward Entry-Lag & Alpha-Decay Backtester'}
              </h2>
              {isUpdating ? (
                <span className="rounded-lg border border-[#182230] bg-[#FEF3C7] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#182230]">
                  SIMULATING...
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#475569]">
              {isPlain ? (
                <>
                  Test what would actually have happened if you copied these calls after a
                  real-world delay (1h, 6h, 24h) — with fees included and{' '}
                  <strong className="text-[#182230]">hindsight brags removed</strong> (
                  {backtest.auditSummary.autoGeneratedAlwaysExcluded} auto-generated rows excluded).
                </>
              ) : (
                <>
                  Execution anchored strictly to{' '}
                  <code className="font-mono-num font-bold text-[#182230]">
                    writtenAt + entryLag
                  </code>
                  {'. '}
                  <code className="font-mono-num font-bold text-[#182230]">autoGenerated</code>{' '}
                  events are permanently excluded ({backtest.auditSummary.autoGeneratedAlwaysExcluded}{' '}
                  removed).
                </>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onShareBacktest}
            className="toy-btn inline-flex items-center gap-1.5 bg-[#F59E0B] px-3 py-1.5 text-xs text-[#182230] hover:bg-[#FBBF24]"
          >
            <Share2 className="h-3.5 w-3.5" strokeWidth={2.2} />
            Share Test Card
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Copy Delay Presets */}
          <div className="space-y-1.5 lg:col-span-4">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#475569]">
              <Clock className="h-3.5 w-3.5 text-[#0EA5E9]" strokeWidth={2.2} />
              <span>{isPlain ? 'Copy Delay After Post' : 'Entry Latency After Post'}</span>
              <InfoTip
                align="left"
                text="How long after a trader posts before you actually place the trade."
              />
            </div>
            <div className="grid grid-cols-5 gap-1 rounded-xl border-2 border-[#182230] bg-[#FFF9F0] p-1">
              {LAG_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => onUpdateConfig({ entryLagHours: p.hours })}
                  className={`rounded-lg py-1.5 font-mono-num text-xs font-extrabold transition ${
                    entryLagHours === p.hours
                      ? 'bg-[#182230] text-[#FFF9F0]'
                      : 'text-[#475569] hover:bg-[#FEF3C7] hover:text-[#182230]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Trading Fees & Funding Cost */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-4">
            <label className="flex flex-col justify-between rounded-xl border-2 border-[#182230] bg-[#FFF9F0] px-3 py-2 text-xs">
              <div className="flex items-center justify-between font-bold text-[#182230]">
                <span>{isPlain ? 'Trading Fees' : 'Slippage (one-way)'}</span>
                <span className="font-mono-num text-[#0369A1]">{slippageBps} bps</span>
              </div>
              <input
                type="range"
                min={0}
                max={50}
                step={2}
                value={slippageBps}
                onChange={(e) => onUpdateConfig({ slippageBps: Number(e.target.value) })}
                className="quant-slider mt-2 w-full"
                aria-label="Trading fees and slippage in basis points"
              />
            </label>

            <label className="flex flex-col justify-between rounded-xl border-2 border-[#182230] bg-[#FFF9F0] px-3 py-2 text-xs">
              <div className="flex items-center justify-between font-bold text-[#182230]">
                <span>{isPlain ? 'Funding Cost' : 'Perp Funding Drag'}</span>
                <span className="font-mono-num text-[#0369A1]">{fundingBpsPerDay} bps/d</span>
              </div>
              <input
                type="range"
                min={0}
                max={15}
                step={1}
                value={fundingBpsPerDay}
                onChange={(e) => onUpdateConfig({ fundingBpsPerDay: Number(e.target.value) })}
                className="quant-slider mt-2 w-full"
                aria-label="Daily funding drag in basis points"
              />
            </label>
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap items-center gap-2 lg:col-span-4">
            <button
              type="button"
              onClick={() => onUpdateConfig({ excludeRetrospective: !excludeRetrospective })}
              className={`toy-btn px-2.5 py-1.5 text-xs ${
                excludeRetrospective
                  ? 'bg-[#10B981] text-[#FFFFFF]'
                  : 'bg-[#FFF1F2] text-[#BE123C]'
              }`}
            >
              {isPlain ? 'Hide Hindsight Brags' : 'Exclude Retro'}:{' '}
              {excludeRetrospective ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => onUpdateConfig({ filterDomainTourists: !filterDomainTourists })}
              className={`toy-btn px-2.5 py-1.5 text-xs ${
                filterDomainTourists
                  ? 'bg-[#0EA5E9] text-[#FFFFFF]'
                  : 'bg-[#FFF9F0] text-[#475569]'
              }`}
            >
              {isPlain ? 'Specialists Only' : 'Filter Tourists'}:{' '}
              {filterDomainTourists ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => onUpdateConfig({ factorHedgeEnabled: !factorHedgeEnabled })}
              className={`toy-btn px-2.5 py-1.5 text-xs ${
                factorHedgeEnabled
                  ? 'bg-[#10B981] text-[#FFFFFF]'
                  : 'bg-[#FFF9F0] text-[#475569]'
              }`}
            >
              {isPlain ? 'Hedge Market Swings' : 'Factor Hedge'}:{' '}
              {factorHedgeEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => onUpdateConfig({ invertContrarians: !invertContrarians })}
              className={`toy-btn px-2.5 py-1.5 text-xs ${
                invertContrarians
                  ? 'bg-[#F59E0B] text-[#182230]'
                  : 'bg-[#FFF9F0] text-[#475569]'
              }`}
            >
              {isPlain ? 'Bet Against Losers' : 'Invert Contrarians'}:{' '}
              {invertContrarians ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>
      </section>

      {/* 5-Strategy Equity Curve */}
      <section className="toy-card bg-[#FFFFFF] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-bold text-[#182230]">
              {isPlain
                ? 'How $100 Grew Across 5 Strategies'
                : '5-Strategy Walk-Forward Equity Curve (Indexed = 100)'}
            </h3>
            <p className="text-xs text-[#475569]">
              {backtest.startDate} → {backtest.endDate} ({backtest.tradingDays} days) ·{' '}
              {backtest.auditSummary.retrospectiveExcluded} hindsight brags &{' '}
              {backtest.auditSummary.domainTouristsFiltered} out-of-specialty calls filtered
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-xl border-2 border-[#182230] bg-[#ECFDF5] px-2.5 py-1 font-mono-num text-[11px] font-bold text-[#047857]">
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2.2} />
            NO HINDSIGHT CHEATING
          </div>
        </div>

        <div className="mt-3 h-[300px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartSeries} margin={{ top: 8, right: 16, bottom: 4, left: 0 }}>
              <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
              <XAxis dataKey="date" stroke="#CBD5E1" tick={{ fill: '#475569', fontSize: 10 }} />
              <YAxis
                stroke="#CBD5E1"
                tick={{ fill: '#475569', fontSize: 10 }}
                domain={['auto', 'auto']}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '2px solid #182230',
                  borderRadius: '12px',
                  boxShadow: '3px 3px 0 #182230',
                  fontSize: '11px',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Line
                type="monotone"
                dataKey="metabook"
                name={isPlain ? 'Metabook Dream Team' : 'MetaBook Superteam (BL Hedged)'}
                stroke={STRATEGY_COLORS.metabook_superteam}
                strokeWidth={3}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="naive"
                name={isPlain ? 'Top-5 Leaderboard' : 'Naive Top-5 Trailing'}
                stroke={STRATEGY_COLORS.naive_top5_leaderboard}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="reach"
                name={isPlain ? 'Most Followed Influencers' : 'Reach-Weighted (Loudest KOLs)'}
                stroke={STRATEGY_COLORS.reach_weighted_kols}
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="single"
                name={isPlain ? 'Copy 1 Top Trader' : 'Single-KOL Copy'}
                stroke={STRATEGY_COLORS.single_kol_copy}
                strokeWidth={1.75}
                strokeDasharray="4 3"
                dot={false}
                isAnimationActive={false}
              />
              <Line
                type="monotone"
                dataKey="btc"
                name={isPlain ? 'Buy & Hold Bitcoin' : 'BTC Buy & Hold'}
                stroke={STRATEGY_COLORS.btc_buy_hold}
                strokeWidth={1.75}
                strokeDasharray="2 2"
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Bottom 2 Charts: Worst Dips + Delay Impact */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="toy-card bg-[#FFFFFF] p-4">
          <h3 className="font-display text-sm font-bold text-[#182230]">
            {isPlain ? 'Worst Peak-to-Bottom Drops (%)' : 'Underwater Drawdown Profile (%)'}
          </h3>
          <p className="mt-0.5 text-xs text-[#475569]">
            Independent traders + crash hedging keep dips dramatically smaller than blindly chasing
            influencers.
          </p>
          <div className="mt-3 h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartSeries} margin={{ top: 8, right: 12, bottom: 4, left: -8 }}>
                <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                <XAxis dataKey="date" stroke="#CBD5E1" tick={{ fill: '#475569', fontSize: 10 }} />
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
                  formatter={(v: unknown) => (typeof v === 'number' ? `${v.toFixed(2)}%` : '—')}
                />
                <Legend wrapperStyle={{ fontSize: '10px' }} />
                <Area
                  type="monotone"
                  dataKey="ddReach"
                  name={isPlain ? 'Most Followed Dip' : 'Reach-Weighted DD'}
                  stroke="#F43F5E"
                  fill="#F43F5E"
                  fillOpacity={0.16}
                  strokeWidth={1.75}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="ddNaive"
                  name={isPlain ? 'Top-5 Leaderboard Dip' : 'Naive Top-5 DD'}
                  stroke="#F59E0B"
                  fill="#F59E0B"
                  fillOpacity={0.16}
                  strokeWidth={1.75}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="ddMetabook"
                  name={isPlain ? 'Metabook Dream Team Dip' : 'MetaBook Superteam DD'}
                  stroke="#0EA5E9"
                  fill="#0EA5E9"
                  fillOpacity={0.25}
                  strokeWidth={2.5}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="toy-card bg-[#FFFFFF] p-4">
          <h3 className="font-display text-sm font-bold text-[#182230]">
            {isPlain
              ? 'Does Copying Late Ruin Returns? (0h → 24h Delay)'
              : 'Alpha-Decay Latency Cliff (0h → 24h Entry Lag Sharpe)'}
          </h3>
          <p className="mt-0.5 text-xs text-[#475569]">
            Patient Dream-Team winners hold their edge even if you enter hours after the post.
          </p>
          <div className="mt-3 h-[230px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={lagChartData} margin={{ top: 8, right: 12, bottom: 4, left: -10 }}>
                <CartesianGrid stroke="#E2E8F0" strokeDasharray="3 3" />
                <XAxis
                  dataKey="lagLabel"
                  stroke="#CBD5E1"
                  tick={{ fill: '#475569', fontSize: 10 }}
                />
                <YAxis stroke="#CBD5E1" tick={{ fill: '#475569', fontSize: 10 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '2px solid #182230',
                    borderRadius: '12px',
                    boxShadow: '3px 3px 0 #182230',
                    fontSize: '11px',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '10px' }} />
                <Bar
                  dataKey="metabookSharpe"
                  name={isPlain ? 'Metabook Score' : 'MetaBook Sharpe'}
                  fill="#0EA5E9"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="naiveSharpe"
                  name={isPlain ? 'Top-5 Score' : 'Naive Top-5 Sharpe'}
                  fill="#F59E0B"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="reachSharpe"
                  name={isPlain ? 'Influencers Score' : 'Reach-Weighted Sharpe'}
                  fill="#F43F5E"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Strategy Scoreboard Table */}
      <section className="toy-card overflow-hidden">
        <div className="border-b-2 border-[#182230] bg-[#FFF9F0] px-4 py-3">
          <h3 className="font-display text-base font-bold text-[#182230]">
            {isPlain ? 'Strategy Results Scoreboard' : 'Institutional Performance & Risk Audit Table'}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b-2 border-[#182230] bg-[#FEF3C7]/45 text-[11px] font-bold text-[#182230]">
                <th className="py-2.5 pl-4 pr-2">Strategy</th>
                <th className="px-2 py-2.5 text-right">Total Return</th>
                <th className="px-2 py-2.5 text-right">{isPlain ? 'Swings/yr' : 'Ann. Vol'}</th>
                <th className="px-2 py-2.5 text-right">
                  {isPlain ? 'Reward/Risk' : 'Sharpe'}
                </th>
                <th className="px-2 py-2.5 text-right">{isPlain ? 'Downside Score' : 'Sortino'}</th>
                <th className="px-2 py-2.5 text-right">{isPlain ? 'Worst Drop' : 'Max DD'}</th>
                <th className="px-2 py-2.5 text-right">{isPlain ? 'Return / Drop' : 'Calmar'}</th>
                <th className="px-2 py-2.5 text-right">Win Weeks</th>
                <th className="py-2.5 pl-2 pr-4 text-right">Daily Churn</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] font-mono-num">
              {backtest.strategies.map((s) => {
                const isMetabook = s.id === 'metabook_superteam'
                return (
                  <tr
                    key={s.id}
                    className={isMetabook ? 'bg-[#E0F2FE]/55' : 'hover:bg-[#FFF9F0]'}
                  >
                    <td className="py-2.5 pl-4 pr-2 font-sans">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3 w-3 shrink-0 rounded-sm border border-[#182230]"
                          style={{ backgroundColor: STRATEGY_COLORS[s.id] }}
                        />
                        <div>
                          <div className="font-bold text-[#182230]">
                            {isPlain ? formatStrategyNamePlain(s.id) : s.name}
                          </div>
                          <div className="text-[11px] text-[#475569]">
                            {isPlain ? STRATEGY_PLAIN_DESC[s.id] : s.description}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td
                      className={`px-2 py-2.5 text-right font-extrabold ${
                        s.totalReturnPct >= 0 ? 'text-[#047857]' : 'text-[#BE123C]'
                      }`}
                    >
                      {fmtSignedPct(s.totalReturnPct, 2)}
                    </td>
                    <td className="px-2 py-2.5 text-right text-[#334155]">
                      {fmtPct(s.annualizedVolPct, 1)}
                    </td>
                    <td
                      className={`px-2 py-2.5 text-right font-extrabold ${
                        s.sharpeRatio >= 1.5
                          ? 'text-[#047857]'
                          : s.sharpeRatio < 0
                            ? 'text-[#BE123C]'
                            : 'text-[#182230]'
                      }`}
                    >
                      {fmtSharpe(s.sharpeRatio, 2)}
                    </td>
                    <td className="px-2 py-2.5 text-right text-[#334155]">
                      {fmtSharpe(s.sortinoRatio, 2)}
                    </td>
                    <td className="px-2 py-2.5 text-right font-bold text-[#BE123C]">
                      -{fmtPct(s.maxDrawdownPct, 2)}
                    </td>
                    <td className="px-2 py-2.5 text-right text-[#334155]">
                      {fmtNum(s.calmarRatio, 2)}
                    </td>
                    <td className="px-2 py-2.5 text-right font-bold text-[#0369A1]">
                      {fmtPct(s.winWeekPct, 1)}
                    </td>
                    <td className="py-2.5 pl-2 pr-4 text-right text-[#64748B]">
                      {fmtPct(s.avgDailyTurnoverPct, 1)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
