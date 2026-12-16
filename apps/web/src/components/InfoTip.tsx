'use client'

import { HelpCircle } from 'lucide-react'

interface InfoTipProps {
  text: string
  align?: 'left' | 'center' | 'right'
}

export function InfoTip({ text, align = 'center' }: InfoTipProps) {
  const alignClass =
    align === 'left'
      ? 'left-0'
      : align === 'right'
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2'

  return (
    <span className="group relative inline-flex align-middle">
      <button
        type="button"
        aria-label={text}
        onClick={(e) => e.stopPropagation()}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#FEF3C7] text-[#182230] ring-1 ring-[#182230]/40 transition hover:bg-[#F59E0B] focus:bg-[#F59E0B] focus:outline-none"
      >
        <HelpCircle className="h-3 w-3" strokeWidth={2.2} />
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none absolute bottom-full z-50 mb-2 hidden w-60 max-w-[80vw] rounded-xl border-2 border-[#182230] bg-[#FFFFFF] px-3 py-2 text-left font-sans text-[11px] font-medium normal-case leading-snug tracking-normal text-[#182230] shadow-[3px_3px_0_#182230] group-hover:block group-focus-within:block ${alignClass}`}
      >
        {text}
      </span>
    </span>
  )
}
