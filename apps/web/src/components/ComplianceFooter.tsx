import { ShieldAlert } from 'lucide-react'

interface ComplianceFooterProps {
  disclaimer?: string
  centaurMode?: 'live' | 'replay'
  hyperliquidMode?: 'live' | 'fallback'
}

const DEFAULT_DISCLAIMER =
  'Powered by Centaur public trading intelligence. Figures reflect announced public positions and trade views, not audited brokerage returns. Not financial advice; Metabook is not affiliated with any listed trader.'

export function ComplianceFooter({
  disclaimer,
  centaurMode,
  hyperliquidMode,
}: ComplianceFooterProps) {
  return (
    <footer className="mt-6 border-t-2 border-[#182230] bg-[#FFFFFF]">
      <div className="mx-auto flex max-w-[1600px] flex-col gap-2.5 px-4 py-3.5 text-xs text-[#475569] sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-start gap-2.5 sm:items-center">
          <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border-2 border-[#182230] bg-[#FEF3C7] text-[#182230] sm:mt-0">
            <ShieldAlert className="h-3.5 w-3.5" strokeWidth={2.2} />
          </span>
          <p className="leading-relaxed">
            <span className="font-bold text-[#182230]">Powered by Centaur.</span>{' '}
            {disclaimer && !disclaimer.startsWith('Powered by Centaur')
              ? disclaimer
              : DEFAULT_DISCLAIMER.replace(/^Powered by Centaur[^.]*\.\s*/, '')}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 font-mono-num text-[11px] font-bold uppercase tracking-wider">
          <span className="rounded-lg border-2 border-[#182230] bg-[#FEF3C7] px-2 py-0.5 text-[#182230]">
            METABOOK
          </span>
          {centaurMode ? (
            <span
              className={`rounded-lg border-2 border-[#182230] px-2 py-0.5 ${
                centaurMode === 'live'
                  ? 'bg-[#ECFDF5] text-[#047857]'
                  : 'bg-[#FFF9F0] text-[#B45309]'
              }`}
            >
              CENTAUR: {centaurMode.toUpperCase()}
            </span>
          ) : null}
          {hyperliquidMode ? (
            <span
              className={`rounded-lg border-2 border-[#182230] px-2 py-0.5 ${
                hyperliquidMode === 'live'
                  ? 'bg-[#E0F2FE] text-[#0369A1]'
                  : 'bg-[#F1F5F9] text-[#475569]'
              }`}
            >
              HL: {hyperliquidMode.toUpperCase()}
            </span>
          ) : null}
        </div>
      </div>
    </footer>
  )
}
