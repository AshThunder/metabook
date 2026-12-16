'use client'

import { useEffect, useState } from 'react'
import { Check, Copy, Download, ExternalLink, Share2, X } from 'lucide-react'
import type { MetabookAnalysis } from '@metabook/quant-engine'

export type ReceiptCardType = 'superteam' | 'debate' | 'backtest' | 'desk'

interface ShareReceiptModalProps {
  open: boolean
  onClose: () => void
  initialType?: ReceiptCardType
  initialAsset?: string
  analysis: MetabookAnalysis
}

export function ShareReceiptModal({
  open,
  onClose,
  initialType = 'superteam',
  initialAsset,
  analysis,
}: ShareReceiptModalProps) {
  const [cardType, setCardType] = useState<ReceiptCardType>(initialType)
  const [copied, setCopied] = useState(false)
  const [imgLoaded, setImgLoaded] = useState(false)

  useEffect(() => {
    if (open) {
      setCardType(initialType)
      setImgLoaded(false)
    }
  }, [open, initialType])

  if (!open) return null

  const slug = analysis.superteam.activePod.slug
  const topDebate =
    (initialAsset
      ? analysis.thesisAudit.debates.find(
          (d) => d.assetSymbol.toUpperCase() === initialAsset.toUpperCase(),
        )
      : null) ?? analysis.thesisAudit.debates[0]

  const query = new URLSearchParams({ type: cardType })
  if (cardType === 'desk' || cardType === 'superteam') {
    query.set('slug', slug)
  }
  if (cardType === 'debate' && topDebate) {
    query.set('asset', topDebate.assetSymbol)
  }

  const imagePath = `/api/og/receipt?${query.toString()}`
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  const shareUrl =
    cardType === 'desk'
      ? `${origin}/desk/${encodeURIComponent(slug)}`
      : `${origin}${imagePath}`

  const pod = analysis.superteam.activePod
  const factor = analysis.portfolio.factorDecomposition
  const mb = analysis.backtest.byId.metabook_superteam

  let tweetText = ''
  if (cardType === 'debate' && topDebate) {
    tweetText = `Loudest vs. Smartest on ${topDebate.assetSymbol}: Big accounts are ${topDebate.reachBullShare.toFixed(0)}% bullish, while proven winners are ${topDebate.skillBullShare.toFixed(0)}% bullish (${topDebate.divergencePp.toFixed(1)}pt flip!). Built on Metabook · Powered by @centaur_io`
  } else if (cardType === 'backtest') {
    tweetText = `Metabook Real-World Copy Test (1h delay, fees included, hindsight brags removed): ${mb.totalReturnPct >= 0 ? '+' : ''}${mb.totalReturnPct.toFixed(1)}% return with only -${mb.maxDrawdownPct.toFixed(1)}% max drop vs Most Followed Influencers. Powered by @centaur_io`
  } else {
    tweetText = `My Metabook Dream Team (${slug}): ${pod.nEff.toFixed(1)} independent bets, ${factor.idiosyncraticAlphaSharePct.toFixed(0)}% pure skill edge (${factor.betaReductionPct.toFixed(0)}% market crash risk hedged). Powered by @centaur_io`
  }

  const xIntentUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(tweetText)}&url=${encodeURIComponent(shareUrl)}`

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      // clipboard blocked
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182230]/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-receipt-title"
    >
      <div className="toy-card w-full max-w-3xl overflow-hidden">
        <div className="flex items-center justify-between border-b-2 border-[#182230] bg-[#FEF3C7] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Share2 className="h-5 w-5 text-[#182230]" strokeWidth={2.2} />
            <h2 id="share-receipt-title" className="font-display text-lg font-bold text-[#182230]">
              Share Metabook Card (1200×630 PNG)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border-2 border-[#182230] bg-[#FFFFFF] p-1 text-[#182230] hover:bg-[#FFF1F2]"
            aria-label="Close share modal"
          >
            <X className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </div>

        <div className="space-y-4 bg-[#FFF9F0] p-5">
          {/* Card Variant Switcher */}
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'superteam', label: 'Dream Team Card' },
                { id: 'debate', label: 'Loudest vs. Smartest' },
                { id: 'backtest', label: 'Real-World Test' },
                { id: 'desk', label: `Permalink Desk (${slug})` },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (cardType !== item.id) {
                    setImgLoaded(false)
                    setCardType(item.id)
                  }
                }}
                className={`toy-btn px-3 py-1.5 text-xs ${
                  cardType === item.id
                    ? 'bg-[#182230] text-[#FFF9F0]'
                    : 'bg-[#FFFFFF] text-[#182230] hover:bg-[#FEF3C7]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Live PNG Preview with crisp loading state */}
          <div className="relative overflow-hidden rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] shadow-[3px_3px_0_#182230]">
            {!imgLoaded ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#FFF9F0]">
                <div className="h-9 w-9 animate-bounce rounded-xl border-2 border-[#182230] bg-[#FEF3C7]" />
                <span className="font-display text-xs font-bold text-[#182230]">
                  Rendering Live 1200×630 Share Card...
                </span>
              </div>
            ) : null}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={imagePath}
              src={imagePath}
              alt={`Metabook ${cardType} share card 1200x630 PNG`}
              width={1200}
              height={630}
              onLoad={() => setImgLoaded(true)}
              onError={() => setImgLoaded(true)}
              className={`aspect-[1200/630] w-full object-contain transition-opacity duration-200 ${
                imgLoaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1 truncate rounded-xl border-2 border-[#182230] bg-[#FFFFFF] px-3 py-2 font-mono-num text-xs text-[#475569]">
              {shareUrl}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="toy-btn inline-flex items-center gap-1.5 bg-[#FFFFFF] px-3 py-2 text-xs text-[#182230] hover:bg-[#E0F2FE]"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={2.2} />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" strokeWidth={2.2} />
                    Copy URL
                  </>
                )}
              </button>

              <a
                href={imagePath}
                download={`metabook-${cardType}-card.png`}
                className="toy-btn inline-flex items-center gap-1.5 bg-[#FFFFFF] px-3 py-2 text-xs text-[#182230] hover:bg-[#FEF3C7]"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={2.2} />
                Download PNG
              </a>

              <a
                href={xIntentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="toy-btn inline-flex items-center gap-1.5 bg-[#10B981] px-3.5 py-2 text-xs text-[#FFFFFF] hover:bg-[#059669]"
              >
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={2.2} />
                Post on X (@centaur_io)
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
