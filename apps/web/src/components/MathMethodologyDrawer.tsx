'use client'

import { BookOpen, FlaskConical, X } from 'lucide-react'
import type { FormulaAuditEntry } from '@metabook/quant-engine'
import type { LanguageMode } from '@/lib/types'

interface MathMethodologyDrawerProps {
  open: boolean
  onClose: () => void
  formulaAudits: FormulaAuditEntry[]
  langMode?: LanguageMode
}

const MODULE_ACCENTS: Record<FormulaAuditEntry['module'], string> = {
  bayesian: 'bg-[#E0F2FE] text-[#0369A1]',
  alpha_decay: 'bg-[#FEF3C7] text-[#B45309]',
  superteam: 'bg-[#ECFDF5] text-[#047857]',
  crowding: 'bg-[#E0F2FE] text-[#0369A1]',
  black_litterman: 'bg-[#ECFDF5] text-[#047857]',
  thesis_audit: 'bg-[#FEF3C7] text-[#B45309]',
  backtester: 'bg-[#FFF1F2] text-[#BE123C]',
}

const PLAIN_TITLES: Record<string, { heading: string; oneLiner: string }> = {
  'bayesian-win-rate-sharpe': {
    heading: 'Filter Out Lucky Hot Streaks',
    oneLiner:
      'A trader who goes 3-for-3 got lucky — Metabook discounts tiny track records until a trader proves real skill across many calls.',
  },
  'forensic-integrity-domain-gate': {
    heading: 'Catch Hindsight Brags & Tourists',
    oneLiner:
      'Penalizes accounts that brag after moves happen, talk without opening real trades, or pitch assets outside their specialty.',
  },
  'alpha-decay-originality': {
    heading: 'Reward Original Callers & Patient Winners',
    oneLiner:
      'Separates traders whose ideas keep working for 30 days from quick-fade hype, and rewards whoever called the move first.',
  },
  'tetlock-superteam-neff': {
    heading: 'Build an Independent Dream Team',
    oneLiner:
      'Instead of copying 5 leaderboard traders who all bet the exact same way, Metabook picks 5 winners with different ideas so losses stay tiny.',
  },
  'crowding-quadrant-gate': {
    heading: 'Boost Calm Setups, Trim Crowded Traps',
    oneLiner:
      'Checks live Hyperliquid leverage and funding rates to size up early uncrowded setups and shrink trades where everyone is already piled in.',
  },
  'black-litterman-factor-hedge': {
    heading: 'Turn Trader Ideas Into a Balanced Portfolio',
    oneLiner:
      'Combines your Dream Team into exact buy/short sizes, caps risk, hedges out broad BTC/S&P market crashes, and attaches exit-if-wrong price stops.',
  },
  'thesis-reach-vs-skill': {
    heading: 'Separate Loudest Influencers from Smartest Traders',
    oneLiner:
      'Re-scores every bull-vs-bear debate by proven track record and real open positions instead of follower count.',
  },
  'walk-forward-lag-backtester': {
    heading: 'Honest Real-World Copy Test',
    oneLiner:
      'Simulates copying calls only AFTER posts went live (1h–24h delay) with real trading fees, funding drag, and zero hindsight brags.',
  },
}

export function MathMethodologyDrawer({
  open,
  onClose,
  formulaAudits,
  langMode = 'plain',
}: MathMethodologyDrawerProps) {
  if (!open) return null
  const isPlain = langMode === 'plain'

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#182230]/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="math-drawer-title"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l-2 border-[#182230] bg-[#FFF9F0] shadow-2xl">
        <div className="flex items-center justify-between border-b-2 border-[#182230] bg-[#FEF3C7] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FlaskConical className="h-5 w-5 text-[#182230]" strokeWidth={2.2} />
            <div>
              <h2 id="math-drawer-title" className="font-display text-lg font-bold text-[#182230]">
                {isPlain
                  ? `How Metabook Works (${formulaAudits.length} Clear Steps)`
                  : `Math & Methodology Audit (${formulaAudits.length} Engines)`}
              </h2>
              <p className="text-xs font-medium text-[#475569]">
                Plain-English logic on top, 100% deterministic quant math in{' '}
                <code className="font-mono-num font-bold text-[#182230]">@metabook/quant-engine</code>{' '}
                underneath.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border-2 border-[#182230] bg-[#FFFFFF] p-1.5 text-[#182230] hover:bg-[#FFF1F2]"
            aria-label="Close methodology drawer"
          >
            <X className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {formulaAudits.map((entry, idx) => {
            const plainMeta = PLAIN_TITLES[entry.id]
            return (
              <section key={entry.id} className="toy-card-sm p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg border-2 border-[#182230] bg-[#FEF3C7] font-mono-num text-[11px] font-bold text-[#182230]">
                      {idx + 1}
                    </span>
                    <h3 className="font-display text-base font-bold text-[#182230]">
                      {isPlain && plainMeta ? plainMeta.heading : entry.title}
                    </h3>
                  </div>
                  <span
                    className={`rounded-lg border-2 border-[#182230] px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase ${MODULE_ACCENTS[entry.module]}`}
                  >
                    {entry.module.replace('_', ' ')}
                  </span>
                </div>

                {/* Plain-English explanation ALWAYS first */}
                <div className="mt-3 rounded-xl border-2 border-[#182230] bg-[#E0F2FE]/55 px-3 py-2 text-xs leading-relaxed text-[#182230]">
                  <span className="font-bold text-[#0369A1]">In plain English: </span>
                  {plainMeta?.oneLiner ?? entry.plainEnglish}
                </div>

                <div className="mt-2.5 overflow-x-auto rounded-xl border-2 border-[#182230] bg-[#182230] px-3 py-2 font-mono-num text-xs text-[#38BDF8]">
                  {entry.formulaLatex}
                </div>

                <p className="mt-2 text-[11px] leading-relaxed text-[#475569]">
                  {entry.plainEnglish}
                </p>

                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {Object.entries(entry.parameters).map(([k, v]) => (
                    <span
                      key={k}
                      className="rounded-lg border border-[#182230]/30 bg-[#FFF9F0] px-2 py-0.5 font-mono-num text-[10px] text-[#475569]"
                    >
                      {k}=<span className="font-bold text-[#182230]">{String(v)}</span>
                    </span>
                  ))}
                </div>

                <div className="mt-2.5 rounded-xl border-2 border-[#182230] bg-[#ECFDF5] px-3 py-2 text-xs text-[#065F46]">
                  <span className="font-bold">Live Result: </span>
                  {entry.liveResultSummary}
                </div>

                <div className="mt-2 flex items-center gap-1.5 text-[11px] text-[#475569]">
                  <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#64748B]" strokeWidth={2} />
                  <span>{entry.centaurResearchRef}</span>
                </div>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
