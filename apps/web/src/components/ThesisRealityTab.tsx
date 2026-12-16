'use client'

import dynamic from 'next/dynamic'
import { useState } from 'react'
import {
  CheckCircle2,
  ExternalLink,
  Scale,
  Share2,
  ShieldCheck,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react'
import type { ThesisFeedbackCategory } from '@metabook/centaur-client'
import type {
  DebateRealityAudit,
  FalsifiabilityGrade,
  MetabookAnalysis,
  ThesisRealityAudit,
} from '@metabook/quant-engine'
import type { LanguageMode } from '@/lib/types'
import { sanitizeExternalUrl, sanitizeSourceText } from '@/lib/sanitize-client'
import {
  fmtPct,
  fmtPrice,
  fmtSharpe,
  formatAssetClassLabel,
  formatAssetClassPlain,
} from '@/lib/format'
import { InfoTip } from './InfoTip'

const TugOfWar3D = dynamic(
  () => import('./three/TugOfWar3D').then((m) => m.TugOfWar3D),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#FFF9F0] text-xs font-bold text-[#475569]">
        <div className="h-8 w-8 animate-bounce rounded-xl border-2 border-[#182230] bg-[#FEF3C7]" />
        <span>Loading 3D Cartoon Tug-of-War Stadium...</span>
      </div>
    ),
  },
)

interface ThesisRealityTabProps {
  analysis: MetabookAnalysis
  langMode: LanguageMode
  byokKey: string | null
  activeMode: 'live' | 'replay'
  onShareDebate: (assetSymbol: string) => void
}

interface FeedbackReceipt {
  rating: 'up' | 'down'
  simulated: boolean
  mode: string
  category?: string | null
  error?: string
}

const FALSIFIABILITY_BADGE: Record<
  FalsifiabilityGrade,
  { plain: string; quant: string; cls: string }
> = {
  priced_kill: {
    plain: 'PRICE STOP SET',
    quant: 'PRICED KILL',
    cls: 'bg-[#ECFDF5] text-[#047857]',
  },
  time_bounded: {
    plain: 'TIME LIMIT SET',
    quant: 'TIME BOUNDED',
    cls: 'bg-[#E0F2FE] text-[#0369A1]',
  },
  qualitative_only: {
    plain: 'NO EXIT RULE',
    quant: 'QUALITATIVE',
    cls: 'bg-[#FEF3C7] text-[#92400E]',
  },
}

const FEEDBACK_CATEGORIES: Array<{ value: ThesisFeedbackCategory; label: string }> = [
  { value: 'wrong_side', label: 'Wrong side' },
  { value: 'stale', label: 'Outdated' },
  { value: 'wrong_merge', label: 'Wrong merge' },
  { value: 'off_topic', label: 'Off-topic' },
  { value: 'other', label: 'Other' },
]

function ThesisSideCard({
  thesis,
  sideLabel,
  accent,
  isPlain,
  feedback,
  submittingId,
  selectedCategory,
  onCategoryChange,
  onSubmitFeedback,
}: {
  thesis: ThesisRealityAudit
  sideLabel: 'BULL CASE' | 'BEAR CASE'
  accent: 'emerald' | 'crimson'
  isPlain: boolean
  feedback?: FeedbackReceipt
  submittingId: number | null
  selectedCategory: ThesisFeedbackCategory
  onCategoryChange: (cat: ThesisFeedbackCategory) => void
  onSubmitFeedback: (thesisId: number, rating: 'up' | 'down', category?: ThesisFeedbackCategory) => void
}) {
  const isBull = accent === 'emerald'
  const cleanTitle = sanitizeSourceText(thesis.title)
  const cleanStatement = sanitizeSourceText(thesis.statement)
  const cleanMustBeTrue = thesis.mustBeTrue ? sanitizeSourceText(thesis.mustBeTrue) : null
  const cleanWrongIf = thesis.wrongIf ? sanitizeSourceText(thesis.wrongIf) : null
  const cleanContext = thesis.contextNoteText ? sanitizeSourceText(thesis.contextNoteText) : null
  const grade = FALSIFIABILITY_BADGE[thesis.falsifiabilityGrade]

  return (
    <div
      className={`flex flex-col justify-between rounded-2xl border-2 border-[#182230] p-4 shadow-[3px_3px_0_#182230] ${
        isBull ? 'bg-[#ECFDF5]/40' : 'bg-[#FFF1F2]/40'
      }`}
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className={`rounded-lg border-2 border-[#182230] px-2 py-0.5 font-mono-num text-[10px] font-extrabold uppercase text-[#FFFFFF] ${
                isBull ? 'bg-[#10B981]' : 'bg-[#F43F5E]'
              }`}
            >
              {sideLabel}
            </span>
            <span className="font-mono-num text-[10px] font-bold text-[#64748B]">
              #{thesis.thesisId} · {thesis.category}
            </span>
          </div>

          <span
            className={`rounded-lg border border-[#182230]/35 px-2 py-0.5 font-mono-num text-[9px] font-bold ${grade.cls}`}
          >
            {isPlain ? grade.plain : grade.quant}
          </span>
        </div>

        <h4 className="font-display text-sm font-bold leading-snug text-[#182230]">{cleanTitle}</h4>
        <p className="text-xs leading-relaxed text-[#334155]">{cleanStatement}</p>

        {/* What Must Happen / What Proves It Wrong */}
        <div className="space-y-1.5 rounded-xl border-2 border-[#182230]/20 bg-[#FFFFFF] p-3 text-[11px]">
          {cleanMustBeTrue ? (
            <div>
              <span className="font-bold text-[#047857]">
                {isPlain ? 'What Must Happen: ' : 'Must Be True: '}
              </span>
              <span className="text-[#334155]">{cleanMustBeTrue}</span>
            </div>
          ) : null}
          {cleanWrongIf ? (
            <div>
              <span className="font-bold text-[#BE123C]">
                {isPlain ? 'What Proves It Wrong: ' : 'Wrong If: '}
              </span>
              <span className="text-[#334155]">{cleanWrongIf}</span>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-3 pt-1 font-mono-num text-[11px]">
            <span>
              <span className="text-[#64748B]">{isPlain ? 'Exit Stop: ' : 'wrongIf Level: '}</span>
              <span className="font-bold text-[#B45309]">{fmtPrice(thesis.wrongIfLevel)}</span>
            </span>
            <span>
              <span className="text-[#64748B]">Target: </span>
              <span className="font-bold text-[#047857]">{fmtPrice(thesis.targetLevel)}</span>
            </span>
            <span>
              <span className="text-[#64748B]">{isPlain ? 'Backer Score: ' : 'Avg SR: '}</span>
              <span className="font-bold text-[#182230]">
                {fmtSharpe(thesis.avgBackerShrunkSharpe)}
              </span>
            </span>
          </div>
        </div>

        {/* Web-Checked Context Note */}
        {cleanContext ? (
          <div className="rounded-xl border-2 border-[#182230]/25 bg-[#E0F2FE]/55 p-2.5 text-[11px]">
            <div className="font-mono-num text-[10px] font-bold uppercase tracking-wider text-[#0369A1]">
              Web Fact-Check Note
            </div>
            <p className="mt-1 leading-relaxed text-[#182230]">{cleanContext}</p>
            {thesis.citations.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {thesis.citations.map((c, idx) => {
                  const safeUrl = sanitizeExternalUrl(c.url)
                  const safeTitle = sanitizeSourceText(c.title) || 'Source'
                  if (!safeUrl) return null
                  return (
                    <a
                      key={`${thesis.thesisId}-cit-${idx}`}
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-[#182230]/35 bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-bold text-[#0369A1] hover:bg-[#FEF3C7]"
                    >
                      <span className="max-w-[180px] truncate">{safeTitle}</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" strokeWidth={2.2} />
                    </a>
                  )
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Backers Breakdown */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#475569]">
            <span>
              Backers ({thesis.backerCount}) ·{' '}
              {isPlain ? 'Real Money In' : 'Skin-in-the-Game'} {fmtPct(thesis.skinInTheGamePct, 0)}
            </span>
            {!isPlain ? (
              <span className="font-mono-num">
                Reach {thesis.reachImportance.toFixed(1)} → Skill {thesis.skillImportance.toFixed(1)}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {thesis.backers.slice(0, 8).map((bk) => (
              <span
                key={`${thesis.thesisId}-bk-${bk.traderId}`}
                className={`inline-flex items-center gap-1 rounded-lg border border-[#182230]/30 px-2 py-0.5 text-[10px] font-bold ${
                  bk.hasSkinInTheGame
                    ? 'bg-[#ECFDF5] text-[#047857]'
                    : 'bg-[#FFFFFF] text-[#475569]'
                }`}
                title={`Track Record Score ${fmtSharpe(bk.shrunkSharpe)} · ${bk.hasSkinInTheGame ? 'Has a live open trade' : 'Opinion only (no open trade)'}`}
              >
                <span>{bk.traderName}</span>
                <span className="rounded bg-[#182230]/10 px-1 font-mono-num text-[9px]">
                  {bk.hasSkinInTheGame
                    ? isPlain
                      ? 'REAL MONEY IN'
                      : 'OPEN POS'
                    : isPlain
                      ? 'OPINION ONLY'
                      : 'TALK ONLY'}
                </span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* 1-Click Feedback */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#182230]/15 pt-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={submittingId === thesis.thesisId}
            onClick={() => onSubmitFeedback(thesis.thesisId, 'up')}
            className="toy-btn inline-flex items-center gap-1 bg-[#FFFFFF] px-2.5 py-1 text-[11px] text-[#182230] hover:bg-[#ECFDF5] hover:text-[#047857] disabled:opacity-50"
          >
            <ThumbsUp className="h-3 w-3" strokeWidth={2.2} />
            Verify
          </button>

          <select
            value={selectedCategory}
            onChange={(e) => onCategoryChange(e.target.value as ThesisFeedbackCategory)}
            aria-label="Downvote feedback category"
            className="rounded-lg border-2 border-[#182230] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#182230] focus:outline-none"
          >
            {FEEDBACK_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={submittingId === thesis.thesisId}
            onClick={() => onSubmitFeedback(thesis.thesisId, 'down', selectedCategory)}
            className="toy-btn inline-flex items-center gap-1 bg-[#FFFFFF] px-2.5 py-1 text-[11px] text-[#182230] hover:bg-[#FFF1F2] hover:text-[#BE123C] disabled:opacity-50"
          >
            <ThumbsDown className="h-3 w-3" strokeWidth={2.2} />
            Flag
          </button>
        </div>

        {feedback ? (
          feedback.error ? (
            <span className="font-mono-num text-[10px] font-bold text-[#BE123C]">
              {feedback.error}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-mono-num text-[10px] font-bold text-[#047857]">
              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2.2} />
              {feedback.rating.toUpperCase()} saved ({feedback.simulated ? 'DEMO SIM' : 'LIVE CENTAUR'})
            </span>
          )
        ) : (
          <span className="font-mono-num text-[10px] text-[#64748B]">Centaur Feedback</span>
        )}
      </div>
    </div>
  )
}

export function ThesisRealityTab({
  analysis,
  langMode,
  byokKey,
  activeMode,
  onShareDebate,
}: ThesisRealityTabProps) {
  const isPlain = langMode === 'plain'
  const [feedbackByThesisId, setFeedbackByThesisId] = useState<Record<number, FeedbackReceipt>>({})
  const [categoryByThesisId, setCategoryByThesisId] = useState<
    Record<number, ThesisFeedbackCategory>
  >({})
  const [submittingId, setSubmittingId] = useState<number | null>(null)
  const [onlyFlipped, setOnlyFlipped] = useState(false)
  const [selectedDebateId, setSelectedDebateId] = useState<number | null>(
    analysis.thesisAudit.debates[0]?.debateId ?? null,
  )
  const [showAllDebates, setShowAllDebates] = useState(false)

  const { thesisAudit } = analysis
  const debates = onlyFlipped
    ? thesisAudit.debates.filter((d) => d.verdictFlipped)
    : thesisAudit.debates

  const topGapDebate = thesisAudit.debates[0] ?? null
  const avgBullSkinPct =
    thesisAudit.debates.length > 0
      ? thesisAudit.debates.reduce((acc, d) => acc + d.bullSkinInTheGamePct, 0) /
        thesisAudit.debates.length
      : 0
  const avgBearSkinPct =
    thesisAudit.debates.length > 0
      ? thesisAudit.debates.reduce((acc, d) => acc + d.bearSkinInTheGamePct, 0) /
        thesisAudit.debates.length
      : 0
  const hasRealMoneySplit = Math.abs(avgBullSkinPct - avgBearSkinPct) >= 10

  const activeDebate =
    debates.find((d) => d.debateId === selectedDebateId) ?? debates[0] ?? null

  // Pick up to 6 distinct-ticker debates first for the 3D Tug-of-War selector pills
  // (and disambiguate with #2 if fewer than 6 unique tickers exist)
  const switcherDebates = (() => {
    const seen = new Set<string>()
    const uniqueFirst: DebateRealityAudit[] = []
    const extras: DebateRealityAudit[] = []
    for (const d of debates) {
      if (!seen.has(d.assetSymbol)) {
        seen.add(d.assetSymbol)
        uniqueFirst.push(d)
      } else {
        extras.push(d)
      }
    }
    const picked = [...uniqueFirst, ...extras].slice(0, 6)
    const totals = new Map<string, number>()
    for (const d of picked) {
      totals.set(d.assetSymbol, (totals.get(d.assetSymbol) ?? 0) + 1)
    }
    const running = new Map<string, number>()
    return picked.map((d) => {
      const count = (running.get(d.assetSymbol) ?? 0) + 1
      running.set(d.assetSymbol, count)
      const label = (totals.get(d.assetSymbol) ?? 0) > 1 ? `${d.assetSymbol} #${count}` : d.assetSymbol
      return { debate: d, label }
    })
  })()

  const visibleDebates = showAllDebates ? debates : debates.slice(0, 6)

  const handleSubmitFeedback = async (
    thesisId: number,
    rating: 'up' | 'down',
    category?: ThesisFeedbackCategory,
  ) => {
    setSubmittingId(thesisId)
    try {
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      if (byokKey) headers['x-centaur-api-key'] = byokKey

      const res = await fetch('/api/theses/feedback', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          thesisId,
          rating,
          category: rating === 'down' ? category : undefined,
          mode: activeMode,
        }),
      })
      const json = (await res.json()) as {
        recorded?: boolean
        simulated?: boolean
        mode?: string
        category?: string | null
        error?: { message?: string }
      }
      if (!res.ok) {
        setFeedbackByThesisId((prev) => ({
          ...prev,
          [thesisId]: {
            rating,
            simulated: false,
            mode: activeMode,
            error: json.error?.message ?? `HTTP ${res.status}`,
          },
        }))
      } else {
        setFeedbackByThesisId((prev) => ({
          ...prev,
          [thesisId]: {
            rating,
            simulated: Boolean(json.simulated),
            mode: json.mode ?? activeMode,
            category: json.category ?? null,
          },
        }))
      }
    } catch (e: unknown) {
      setFeedbackByThesisId((prev) => ({
        ...prev,
        [thesisId]: {
          rating,
          simulated: false,
          mode: activeMode,
          error: e instanceof Error ? e.message : 'Network error',
        },
      }))
    } finally {
      setSubmittingId(null)
    }
  }

  return (
    <div className="space-y-4">
      {/* Header Summary Strip */}
      <section className="toy-card bg-[#FFFFFF] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Scale className="h-5 w-5 text-[#F59E0B]" strokeWidth={2.2} />
              <h2 className="font-display text-lg font-bold text-[#182230]">
                {isPlain
                  ? 'Loudest vs. Smartest — Follower Hype vs. Proven Winners'
                  : 'Thesis Reality Check — Follower Reach vs. Bayesian Skill Arena'}
              </h2>
            </div>
            <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#475569]">
              Big influencer accounts dominate social feeds by follower count — even when traders
              with winning track records and real open money are betting the opposite way.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setOnlyFlipped((v) => !v)}
            className={`toy-btn px-3 py-1.5 text-xs ${
              onlyFlipped
                ? 'bg-[#F59E0B] text-[#182230]'
                : 'bg-[#FFF9F0] text-[#182230] hover:bg-[#FEF3C7]'
            }`}
          >
            {onlyFlipped
              ? `Showing Flipped Verdicts Only (${debates.length})`
              : `Filter: Flipped Verdicts (${thesisAudit.summary.flippedDebatesCount})`}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] p-3">
            <div className="text-[11px] font-bold text-[#475569]">Active Debates</div>
            <div className="mt-1 font-mono-num text-xl font-extrabold text-[#182230]">
              {thesisAudit.summary.totalDebates}{' '}
              <span className="text-xs font-semibold text-[#64748B]">
                ({thesisAudit.summary.totalTheses} ideas)
              </span>
            </div>
          </div>
          <div className="rounded-2xl border-2 border-[#182230] bg-[#FEF3C7]/60 p-3">
            {thesisAudit.summary.flippedDebatesCount > 0 ? (
              <>
                <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
                  <span>Verdicts Flipped</span>
                  <InfoTip text="Debates where the smartest traders disagree with the biggest follower accounts." />
                </div>
                <div className="mt-1 font-mono-num text-xl font-extrabold text-[#B45309]">
                  {thesisAudit.summary.flippedDebatesCount} / {thesisAudit.summary.totalDebates}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
                  <span>Biggest Hype vs. Skill Gap</span>
                  <InfoTip text="Largest spread between follower-count sentiment and proven-winner conviction across active debates." />
                </div>
                <div className="mt-1 font-mono-num text-xl font-extrabold text-[#B45309]">
                  +{topGapDebate ? topGapDebate.divergencePp.toFixed(1) : '0.0'} pts
                  {topGapDebate ? (
                    <span className="ml-1.5 text-xs font-bold text-[#92400E]">
                      ({topGapDebate.assetSymbol})
                    </span>
                  ) : null}
                </div>
              </>
            )}
          </div>
          <div className="rounded-2xl border-2 border-[#182230] bg-[#ECFDF5]/60 p-3">
            <div className="text-[11px] font-bold text-[#475569]">
              {isPlain ? 'Clear Exit Stops' : 'Priced-Kill Stops'}
            </div>
            <div className="mt-1 font-mono-num text-xl font-extrabold text-[#047857]">
              {thesisAudit.summary.pricedKillCount}
            </div>
          </div>
          <div className="rounded-2xl border-2 border-[#182230] bg-[#E0F2FE]/60 p-3">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#475569]">
              <span>{isPlain ? 'Real Trades vs. Talkers' : 'Avg Skin-in-the-Game'}</span>
              <InfoTip
                align="right"
                text="Share of Bull vs. Bear backers who actually hold a live open trade instead of just posting opinions."
              />
            </div>
            <div className="mt-1 font-mono-num text-lg font-extrabold text-[#0369A1]">
              {hasRealMoneySplit && isPlain ? (
                <>
                  <span className="text-[#047857]">{avgBullSkinPct.toFixed(0)}% Bull</span>
                  <span className="mx-1 text-[#94A3B8]">vs</span>
                  <span className="text-[#BE123C]">{avgBearSkinPct.toFixed(0)}% Bear</span>
                </>
              ) : (
                fmtPct(thesisAudit.summary.avgSkinInTheGamePct, 0)
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Live 3D Cartoon Tug-of-War Stadium */}
      {activeDebate ? (
        <section className="toy-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#182230] bg-[#FEF3C7] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#182230]" strokeWidth={2.2} />
              <h3 className="font-display text-sm font-bold text-[#182230]">
                Live 3D Cartoon Tug-of-War — {activeDebate.assetSymbol} Debate
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {switcherDebates.map(({ debate: d, label }) => (
                <button
                  key={`pick-debate-${d.debateId}`}
                  type="button"
                  onClick={() => setSelectedDebateId(d.debateId)}
                  className={`rounded-lg border-2 border-[#182230] px-2.5 py-0.5 font-mono-num text-[11px] font-bold transition ${
                    activeDebate.debateId === d.debateId
                      ? 'bg-[#182230] text-[#FFF9F0]'
                      : 'bg-[#FFFFFF] text-[#182230] hover:bg-[#ECFDF5]'
                  }`}
                >
                  {label} {d.verdictFlipped ? '⚡' : ''}
                </button>
              ))}
            </div>
          </div>

          <div className="relative h-[310px] w-full bg-[#FFF9F0] sm:h-[340px]">
            <TugOfWar3D
              assetSymbol={activeDebate.assetSymbol}
              crux={sanitizeSourceText(activeDebate.crux)}
              reachBullShare={activeDebate.reachBullShare / 100}
              skillBullShare={activeDebate.skillBullShare / 100}
              verdictFlipped={activeDebate.verdictFlipped}
              divergencePp={activeDebate.divergencePp}
            />
          </div>
        </section>
      ) : null}

      {/* Debate Cards OR Friendly Mascot Empty State */}
      {debates.length === 0 ? (
        <div className="toy-card flex flex-col items-center justify-center gap-3 bg-[#FFFFFF] p-8 text-center">
          <div className="h-24 w-24 overflow-hidden rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] shadow-[3px_3px_0_#182230]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/art/metabook-mascot.png"
              alt="Metabook Owl Mascot"
              width={96}
              height={96}
              className="h-full w-full object-cover"
            />
          </div>
          <h3 className="font-display text-lg font-bold text-[#182230]">
            No paired Bull-vs-Bear debates right now
          </h3>
          <p className="max-w-md text-xs text-[#475569]">
            {onlyFlipped
              ? 'None of the current live debates had a verdict flip — click the filter button above to view all debates.'
              : 'Live Centaur has no opposing two-sided debates active in this window. Check back shortly or switch to Demo + Live Prices to explore sample debates.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleDebates.map((debate: DebateRealityAudit) => {
            const grade = FALSIFIABILITY_BADGE[debate.falsifiabilityGrade]
            const reachBear = Math.max(0, 100 - debate.reachBullShare)
            const skillBear = Math.max(0, 100 - debate.skillBullShare)
            const cleanCrux = sanitizeSourceText(debate.crux)
            const primaryBull = debate.bullTheses[0]
            const primaryBear = debate.bearTheses[0]

            return (
              <article key={debate.debateId} className="toy-card bg-[#FFFFFF] p-4 sm:p-5">
                {/* Debate Top Bar */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-num text-base font-extrabold text-[#182230]">
                        {debate.assetSymbol}
                      </span>
                      <span className="text-xs font-medium text-[#475569]">{debate.assetName}</span>
                      <span className="rounded-lg border border-[#182230]/25 bg-[#FFF9F0] px-2 py-0.5 text-[10px] font-bold text-[#475569]">
                        {isPlain
                          ? formatAssetClassPlain(debate.assetClass)
                          : formatAssetClassLabel(debate.assetClass)}
                      </span>
                      <span
                        className={`rounded-lg border border-[#182230]/30 px-2 py-0.5 font-mono-num text-[10px] font-bold ${grade.cls}`}
                      >
                        {isPlain ? grade.plain : grade.quant}
                      </span>
                      {debate.verdictFlipped ? (
                        <span className="inline-flex items-center gap-1 rounded-lg border-2 border-[#182230] bg-[#FEF3C7] px-2 py-0.5 font-mono-num text-[10px] font-extrabold uppercase text-[#92400E]">
                          <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2.2} />
                          VERDICT FLIPPED · {debate.divergencePp.toFixed(1)}pt GAP
                        </span>
                      ) : (
                        <span className="rounded-lg border border-[#182230]/30 bg-[#ECFDF5] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#047857]">
                          {debate.divergencePp.toFixed(1)}pt GAP
                        </span>
                      )}
                      <span className="rounded-lg border border-[#182230]/30 bg-[#E0F2FE] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#0369A1]">
                        Real Money: {debate.bullSkinInTheGamePct.toFixed(0)}% Bulls ·{' '}
                        {debate.bearSkinInTheGamePct.toFixed(0)}% Bears
                      </span>
                    </div>
                    <h3 className="font-display text-base font-bold text-[#182230]">
                      {isPlain ? 'Key Disagreement: ' : 'Crux: '}“{cleanCrux}”
                    </h3>
                    <p className="text-xs text-[#475569]">
                      {isPlain
                        ? debate.verdictFlipped
                          ? `Big follower accounts favor ${debate.reachWinner.toUpperCase()} (${debate.reachBullShare.toFixed(0)}% bull), but proven winning traders favor ${debate.skillWinner.toUpperCase()} (${debate.skillBullShare.toFixed(0)}% bull) — a ${debate.divergencePp.toFixed(0)}-point flip!`
                          : `Both big follower accounts (${debate.reachBullShare.toFixed(0)}% bull) and proven winning traders (${debate.skillBullShare.toFixed(0)}% bull) agree on the ${debate.skillWinner.toUpperCase()} side.`
                        : debate.headlineInsight}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onShareDebate(debate.assetSymbol)}
                    className="toy-btn inline-flex shrink-0 items-center gap-1.5 bg-[#FEF3C7] px-3 py-1.5 text-xs text-[#182230] hover:bg-[#FDE68A]"
                  >
                    <Share2 className="h-3.5 w-3.5" strokeWidth={2.2} />
                    Share Debate Card
                  </button>
                </div>

                {/* Dramatic Dual Tug-of-War Bars */}
                <div className="mt-4 grid grid-cols-1 gap-3 rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] p-3.5 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#475569]">
                        {isPlain ? 'By Follower Count (Loudest)' : 'Centaur Follower-Reach Weight'}
                      </span>
                      <span className="font-mono-num text-[11px] font-bold">
                        <span className="text-[#047857]">
                          BULL {debate.reachBullShare.toFixed(1)}%
                        </span>
                        <span className="mx-1.5 text-[#94A3B8]">vs</span>
                        <span className="text-[#BE123C]">BEAR {reachBear.toFixed(1)}%</span>
                      </span>
                    </div>
                    <div className="flex h-3.5 w-full overflow-hidden rounded-full border-2 border-[#182230] bg-[#FFFFFF]">
                      <div
                        className="bg-[#10B981]/65 transition-all"
                        style={{ width: `${debate.reachBullShare}%` }}
                      />
                      <div
                        className="bg-[#F43F5E]/65 transition-all"
                        style={{ width: `${reachBear}%` }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-extrabold text-[#182230]">
                        {isPlain
                          ? 'By Proven Track Record (Smartest)'
                          : 'Metabook Bayesian Skill + Skin-in-the-Game'}
                      </span>
                      <span className="font-mono-num text-[11px] font-extrabold">
                        <span className="text-[#047857]">
                          BULL {debate.skillBullShare.toFixed(1)}%
                        </span>
                        <span className="mx-1.5 text-[#94A3B8]">vs</span>
                        <span className="text-[#BE123C]">BEAR {skillBear.toFixed(1)}%</span>
                      </span>
                    </div>
                    <div className="flex h-3.5 w-full overflow-hidden rounded-full border-2 border-[#182230] bg-[#FFFFFF]">
                      <div
                        className="bg-[#10B981] transition-all"
                        style={{ width: `${debate.skillBullShare}%` }}
                      />
                      <div
                        className="bg-[#F43F5E] transition-all"
                        style={{ width: `${skillBear}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Bull vs Bear Side-by-Side */}
                <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {primaryBull ? (
                    <ThesisSideCard
                      thesis={primaryBull}
                      sideLabel="BULL CASE"
                      accent="emerald"
                      isPlain={isPlain}
                      feedback={feedbackByThesisId[primaryBull.thesisId]}
                      submittingId={submittingId}
                      selectedCategory={categoryByThesisId[primaryBull.thesisId] ?? 'wrong_side'}
                      onCategoryChange={(cat) =>
                        setCategoryByThesisId((prev) => ({ ...prev, [primaryBull.thesisId]: cat }))
                      }
                      onSubmitFeedback={(id, r, c) => void handleSubmitFeedback(id, r, c)}
                    />
                  ) : null}

                  {primaryBear ? (
                    <ThesisSideCard
                      thesis={primaryBear}
                      sideLabel="BEAR CASE"
                      accent="crimson"
                      isPlain={isPlain}
                      feedback={feedbackByThesisId[primaryBear.thesisId]}
                      submittingId={submittingId}
                      selectedCategory={categoryByThesisId[primaryBear.thesisId] ?? 'wrong_side'}
                      onCategoryChange={(cat) =>
                        setCategoryByThesisId((prev) => ({ ...prev, [primaryBear.thesisId]: cat }))
                      }
                      onSubmitFeedback={(id, r, c) => void handleSubmitFeedback(id, r, c)}
                    />
                  ) : null}
                </div>
              </article>
            )
          })}

          {debates.length > 6 ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setShowAllDebates((v) => !v)}
                className="toy-btn bg-[#FFFFFF] px-4 py-2 text-xs text-[#182230] hover:bg-[#FEF3C7]"
              >
                {showAllDebates
                  ? 'Show Top 6 Debates'
                  : `Show All ${debates.length} Live Debates`}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  )
}
