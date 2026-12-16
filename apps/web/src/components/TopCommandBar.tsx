'use client'

import { useState } from 'react'
import {
  Activity,
  FlaskConical,
  KeyRound,
  Radio,
  Share2,
  SlidersHorizontal,
} from 'lucide-react'
import type { DataProvenance } from '@metabook/centaur-client'
import type { MarketRegimeSnapshot } from '@metabook/quant-engine'
import type { LanguageMode } from '@/lib/types'
import { fmtPct, fmtSignedPct, formatRegimePlain } from '@/lib/format'
import { StatusPopover } from './StatusPopover'

interface TopCommandBarProps {
  provenance: DataProvenance
  regime: MarketRegimeSnapshot
  hasByokKey: boolean
  isRefreshing: boolean
  langMode: LanguageMode
  onChangeLangMode: (mode: LanguageMode) => void
  onOpenByok: () => void
  onOpenMath: () => void
  onOpenShare: () => void
}

const REGIME_STYLES: Record<MarketRegimeSnapshot['current'], string> = {
  trending_bull: 'bg-[#ECFDF5] text-[#047857]',
  trending_bear: 'bg-[#FFF1F2] text-[#BE123C]',
  high_vol_chop: 'bg-[#FEF3C7] text-[#B45309]',
  low_vol_range: 'bg-[#E0F2FE] text-[#0369A1]',
}

export function TopCommandBar({
  provenance,
  regime,
  hasByokKey,
  isRefreshing,
  langMode,
  onChangeLangMode,
  onOpenByok,
  onOpenMath,
  onOpenShare,
}: TopCommandBarProps) {
  const [statusOpen, setStatusOpen] = useState(false)
  const isPlain = langMode === 'plain'

  const dataModeLabel =
    provenance.centaurMode === 'live'
      ? hasByokKey || provenance.centaurAuthSource === 'byok_ephemeral'
        ? isPlain
          ? 'LIVE CENTAUR (KEY)'
          : 'BYOK LIVE'
        : isPlain
          ? 'LIVE CENTAUR DATA'
          : 'LIVE CENTAUR'
      : provenance.hyperliquidMode === 'live'
        ? isPlain
          ? 'DEMO + LIVE PRICES'
          : 'REPLAY + LIVE HL'
        : isPlain
          ? 'DEMO SNAPSHOT'
          : 'REPLAY SNAPSHOT'

  const dataModeTone =
    provenance.centaurMode === 'live'
      ? 'bg-[#10B981] text-[#FFFFFF]'
      : provenance.hyperliquidMode === 'live'
        ? 'bg-[#E0F2FE] text-[#182230]'
        : 'bg-[#FEF3C7] text-[#182230]'

  const regimeTooltip = `30D BTC Vol ${fmtPct(regime.realizedVol30dPct, 1)} · 20D Trend ${fmtSignedPct(regime.trend20dPct, 1)} — ${regime.rationale}`

  return (
    <header className="sticky top-0 z-30 border-b-2 border-[#182230] bg-[#FFF9F0]/95 backdrop-blur-xs">
      <div className="mx-auto flex min-h-16 max-w-[1600px] flex-wrap items-center justify-between gap-2.5 px-4 py-2 sm:px-6">
        {/* Left: Mascot Avatar + Brand + Centaur Pill + Market Mood */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border-2 border-[#182230] bg-[#FFF9F0] shadow-[2px_2px_0_#182230]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/art/metabook-mascot.png"
                alt="Metabook 3D cartoon owl mascot"
                width={40}
                height={40}
                className="h-full w-full object-cover"
              />
              {isRefreshing ? (
                <span className="absolute right-0.5 top-0.5 h-2.5 w-2.5 animate-ping rounded-full bg-[#F59E0B]" />
              ) : null}
            </div>
            <div className="flex flex-col leading-none">
              <span className="font-display text-lg font-bold tracking-tight text-[#182230]">
                METABOOK
              </span>
              <span className="mt-0.5 inline-flex w-fit items-center rounded-md border border-[#182230]/25 bg-[#FEF3C7] px-1.5 py-0.5 font-mono-num text-[9px] font-bold uppercase tracking-wider text-[#182230]">
                POWERED BY CENTAUR
              </span>
            </div>
          </div>

          <div
            className={`hidden items-center gap-1.5 rounded-xl border-2 border-[#182230] px-3 py-1 text-xs font-bold shadow-[2px_2px_0_#182230] xl:inline-flex ${REGIME_STYLES[regime.current]}`}
            title={regimeTooltip}
          >
            <Activity className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
            {isPlain ? (
              <span>Market: {formatRegimePlain(regime.current, regime.realizedVol30dPct)}</span>
            ) : (
              <>
                <span>{regime.label}</span>
                <span className="font-mono-num text-[11px] opacity-85">
                  30D Vol {fmtPct(regime.realizedVol30dPct, 1)} · 20D{' '}
                  {fmtSignedPct(regime.trend20dPct, 1)}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Right: Simple English | Quant Mode + Live Pill + Action Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Simple English / Quant Mode Switch */}
          <div
            className="inline-flex items-center rounded-xl border-2 border-[#182230] bg-[#FFFFFF] p-0.5 text-xs shadow-[2px_2px_0_#182230]"
            role="group"
            aria-label="Language complexity mode"
          >
            <button
              type="button"
              onClick={() => onChangeLangMode('plain')}
              aria-pressed={isPlain}
              className={`rounded-lg px-2.5 py-1 font-bold whitespace-nowrap ${
                isPlain
                  ? 'bg-[#182230] text-white'
                  : 'bg-white text-[#475569] hover:text-[#182230]'
              }`}
            >
              Simple English
            </button>
            <button
              type="button"
              onClick={() => onChangeLangMode('quant')}
              aria-pressed={!isPlain}
              className={`rounded-lg px-2.5 py-1 font-bold whitespace-nowrap ${
                !isPlain
                  ? 'bg-[#0EA5E9] text-white'
                  : 'bg-white text-[#475569] hover:text-[#182230]'
              }`}
            >
              Quant Mode
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenByok}
            className={`toy-btn inline-flex items-center gap-1.5 px-2.5 py-1 font-mono-num text-[11px] tracking-wide whitespace-nowrap ${dataModeTone}`}
            title="Switch between Live Centaur Data, API Key, or Demo Data + Live Prices"
          >
            <Radio className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} />
            <span>{dataModeLabel}</span>
          </button>

          <button
            type="button"
            onClick={onOpenByok}
            className="toy-btn inline-flex items-center gap-1.5 bg-[#FFFFFF] px-2.5 py-1 text-xs whitespace-nowrap text-[#182230] hover:bg-[#FEF3C7]"
          >
            <KeyRound className="h-3.5 w-3.5 text-[#0EA5E9]" strokeWidth={2.2} />
            <span className="hidden sm:inline">
              {hasByokKey ? 'Key Connected' : isPlain ? 'API Key' : 'BYOK Key'}
            </span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setStatusOpen((v) => !v)}
              className="toy-btn inline-flex items-center gap-1.5 bg-[#FFFFFF] px-2.5 py-1 text-xs whitespace-nowrap text-[#182230] hover:bg-[#ECFDF5]"
              aria-expanded={statusOpen}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={2.2} />
              <span className="hidden md:inline">{isPlain ? 'Live Status' : 'Live Proof'}</span>
            </button>
            <StatusPopover open={statusOpen} onClose={() => setStatusOpen(false)} />
          </div>

          <button
            type="button"
            onClick={onOpenMath}
            className="toy-btn inline-flex items-center gap-1.5 bg-[#FFFFFF] px-2.5 py-1 text-xs whitespace-nowrap text-[#182230] hover:bg-[#FEF3C7]"
          >
            <FlaskConical className="h-3.5 w-3.5 text-[#F59E0B]" strokeWidth={2.2} />
            <span className="hidden md:inline">{isPlain ? 'How It Works' : 'Methodology'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenShare}
            className="toy-btn inline-flex items-center gap-1.5 bg-[#F59E0B] px-3 py-1 text-xs whitespace-nowrap text-[#182230] hover:bg-[#FBBF24]"
          >
            <Share2 className="h-3.5 w-3.5" strokeWidth={2.2} />
            <span>{isPlain ? 'Share Card' : 'Share Receipt'}</span>
          </button>
        </div>
      </div>
    </header>
  )
}
