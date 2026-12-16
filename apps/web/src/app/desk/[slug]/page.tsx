import Link from 'next/link'
import type { Metadata } from 'next'
import { ArrowLeft, ExternalLink, Layers, Share2, Shield, Users } from 'lucide-react'
import { decodeSuperteamSlug } from '@metabook/quant-engine'
import { computeAutoResilientMetabookPayload } from '@/lib/metabook-service'
import {
  fmtNum,
  fmtPct,
  fmtPrice,
  fmtSharpe,
  fmtSignedPct,
  formatArchetypePlain,
  formatAssetClassPlain,
  formatRegimePlain,
} from '@/lib/format'
import { ComplianceFooter } from '@/components/ComplianceFooter'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

interface DeskPageProps {
  params: Promise<{ slug: string }>
}

function memberArt(archetype: string): string {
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

export async function generateMetadata({ params }: DeskPageProps): Promise<Metadata> {
  const { slug } = await params
  const decoded = decodeSuperteamSlug(slug)
  const ogUrl = `/api/og/receipt?type=desk&slug=${encodeURIComponent(slug)}`
  const title = decoded
    ? `Metabook Dream Team Desk (${slug}) — Powered by Centaur`
    : 'Metabook Dream Team Desk — Powered by Centaur'

  return {
    title,
    description:
      'Shareable Metabook Dream Team Desk with independent winning traders and a balanced portfolio. Powered by Centaur.',
    openGraph: {
      title,
      description: 'Independent Dream Team & Market-Hedged Playbook powered by Centaur.',
      images: [{ url: ogUrl, width: 1200, height: 630 }],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: 'Inspect this Metabook Dream Team Desk powered by Centaur.',
      images: [ogUrl],
    },
  }
}

export default async function SuperteamDeskPage({ params }: DeskPageProps) {
  const { slug } = await params
  const decoded = decodeSuperteamSlug(slug)

  const payload = await computeAutoResilientMetabookPayload({
    config: decoded
      ? {
          customTraderIds: decoded.traderIds,
          factorHedgeEnabled: decoded.factorHedge ?? true,
        }
      : undefined,
    includeHyperliquid: true,
  })

  const { analysis, provenance } = payload
  const pod = analysis.superteam.activePod
  const naive = analysis.superteam.naiveTopKPod
  const factor = analysis.portfolio.factorDecomposition

  const terminalHref = `/?traders=${pod.traderIds.join(',')}&factorHedge=${
    analysis.config.factorHedgeEnabled ? '1' : '0'
  }`
  const ogImageUrl = `/api/og/receipt?type=desk&slug=${encodeURIComponent(pod.slug)}`
  const xShareText = `Check out this Metabook Dream Team (${pod.slug}): ${pod.nEff.toFixed(1)} independent bets, ${factor.idiosyncraticAlphaSharePct.toFixed(0)}% pure skill edge! Powered by @centaur_io`
  const xIntentHref = `https://x.com/intent/tweet?text=${encodeURIComponent(xShareText)}`

  return (
    <div className="flex min-h-[100dvh] flex-col text-[#182230]">
      {/* Top Bar */}
      <header className="border-b-2 border-[#182230] bg-[#FFF9F0]">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="toy-btn inline-flex items-center gap-1.5 bg-[#FFFFFF] px-3 py-1 text-xs text-[#182230] hover:bg-[#FEF3C7]"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.2} />
              Back to Playbook
            </Link>
            <div className="flex items-center gap-2">
              <div className="h-9 w-9 overflow-hidden rounded-xl border-2 border-[#182230] bg-[#FFF9F0]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/art/metabook-mascot.png"
                  alt="Metabook Mascot"
                  width={36}
                  height={36}
                  className="h-full w-full object-cover"
                />
              </div>
              <span className="font-display text-base font-bold tracking-wide text-[#182230]">
                METABOOK
              </span>
              <span className="rounded-lg border border-[#182230]/30 bg-[#FEF3C7] px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase text-[#182230]">
                POWERED BY CENTAUR
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={xIntentHref}
              target="_blank"
              rel="noopener noreferrer"
              className="toy-btn inline-flex items-center gap-1.5 bg-[#FEF3C7] px-3 py-1.5 text-xs text-[#182230] hover:bg-[#FDE68A]"
            >
              <Share2 className="h-3.5 w-3.5" strokeWidth={2.2} />
              Share on X (@centaur_io)
            </a>
            <Link
              href={terminalHref}
              className="toy-btn inline-flex items-center gap-1.5 bg-[#10B981] px-3.5 py-1.5 text-xs text-[#FFFFFF] hover:bg-[#059669]"
            >
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={2.2} />
              Open This Team Live
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-5 px-4 py-6 sm:px-6">
        {payload.notice ? (
          <div className="toy-card-sm bg-[#FEF3C7] p-3 text-xs font-semibold text-[#92400E]">
            {payload.notice}
          </div>
        ) : null}
        {!decoded ? (
          <div className="toy-card-sm bg-[#FEF3C7] p-3 text-xs font-medium text-[#182230]">
            Unrecognized desk link <code className="font-mono-num font-bold">{slug}</code> — showing
            the current optimal Dream Team (<code className="font-mono-num font-bold">{pod.slug}</code>
            ) instead.
          </div>
        ) : null}

        {/* Desk Summary Header */}
        <section className="toy-card bg-[#FFFFFF] p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="inline-flex rounded-lg border border-[#182230] bg-[#E0F2FE] px-2 py-0.5 font-mono-num text-[11px] font-bold uppercase text-[#0369A1]">
                SHAREABLE DREAM TEAM DESK · {pod.slug}
              </div>
              <h1 className="mt-2 font-display text-2xl font-bold text-[#182230] sm:text-3xl">
                {pod.podSize}-Trader Independent Dream Team ({fmtNum(pod.nEff, 1)} Independent Bets)
              </h1>
              <p className="mt-1 text-sm text-[#475569]">
                Market Mood:{' '}
                <strong className="text-[#182230]">
                  {formatRegimePlain(analysis.regime.current, analysis.regime.realizedVol30dPct)}
                </strong>{' '}
                · Crash Protection:{' '}
                <strong className="text-[#047857]">
                  {analysis.config.factorHedgeEnabled ? 'ON' : 'OFF'}
                </strong>
              </p>
            </div>

            <a
              href={ogImageUrl}
              download={`metabook-${pod.slug}.png`}
              className="toy-btn bg-[#FEF3C7] px-3.5 py-2 text-xs text-[#182230] hover:bg-[#FDE68A]"
            >
              Download 1200×630 Share Card
            </a>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border-2 border-[#182230] bg-[#E0F2FE]/55 p-3.5">
              <div className="text-[11px] font-bold text-[#475569]">True Independent Bets</div>
              <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#0369A1]">
                {fmtNum(pod.nEff, 2)}
              </div>
              <div className="font-mono-num text-[11px] font-bold text-[#047857]">
                vs {fmtNum(naive.nEff, 2)} Top-{pod.podSize} Leaderboard
              </div>
            </div>
            <div className="rounded-2xl border-2 border-[#182230] bg-[#ECFDF5]/60 p-3.5">
              <div className="text-[11px] font-bold text-[#475569]">Same-Bet Overlap</div>
              <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#047857]">
                {Math.round(pod.avgPairwiseCorrelation * 100)}%
              </div>
              <div className="font-mono-num text-[11px] text-[#475569]">
                vs {Math.round(naive.avgPairwiseCorrelation * 100)}% Top-{pod.podSize}
              </div>
            </div>
            <div className="rounded-2xl border-2 border-[#182230] bg-[#FEF3C7]/60 p-3.5">
              <div className="text-[11px] font-bold text-[#475569]">Pure Skill Edge</div>
              <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#B45309]">
                {fmtPct(factor.idiosyncraticAlphaSharePct, 0)}
              </div>
              <div className="font-mono-num text-[11px] text-[#475569]">
                {fmtPct(factor.betaReductionPct, 0)} market risk hedged
              </div>
            </div>
            <div className="rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] p-3.5">
              <div className="text-[11px] font-bold text-[#475569]">Reward vs. Risk</div>
              <div className="mt-1 font-mono-num text-2xl font-extrabold text-[#182230]">
                {fmtSharpe(analysis.portfolio.metrics.expectedSharpe, 2)}
              </div>
              <div className="font-mono-num text-[11px] text-[#475569]">
                {analysis.portfolio.metrics.activeAssetCount} suggested trades
              </div>
            </div>
          </div>
        </section>

        {/* Dream Team Members */}
        <section className="toy-card bg-[#FFFFFF] p-5">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-[#0EA5E9]" strokeWidth={2.2} />
            <h2 className="font-display text-base font-bold text-[#182230]">
              Dream Team Squad Members
            </h2>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {pod.members.map((m) => (
              <div
                key={m.traderId}
                className="rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] p-3.5 text-xs shadow-[3px_3px_0_#182230]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border-2 border-[#182230] bg-[#FFFFFF]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={memberArt(m.archetype)}
                        alt={formatArchetypePlain(m.archetype)}
                        width={48}
                        height={48}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <div>
                      <div className="font-display text-sm font-bold text-[#182230]">{m.name}</div>
                      <div className="font-mono-num text-[10px] text-[#64748B]">
                        {m.handle ?? `#${m.traderId}`} · {formatAssetClassPlain(m.primaryAssetClass)}
                      </div>
                    </div>
                  </div>
                  <span className="rounded-lg border border-[#182230] bg-[#E0F2FE] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#0369A1]">
                    #{m.rawRank} → #{m.calibratedRank}
                  </span>
                </div>

                <div className="mt-2.5 inline-flex rounded-lg border border-[#182230]/25 bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-bold text-[#047857]">
                  {formatArchetypePlain(m.archetype)}
                </div>

                <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#182230]/15 pt-2.5 font-mono-num text-[11px]">
                  <div>
                    <div className="text-[10px] text-[#64748B]">Skill Score</div>
                    <div className="font-extrabold text-[#182230]">{fmtSharpe(m.shrunkSharpe, 2)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#64748B]">First-Caller</div>
                    <div className="font-extrabold text-[#0369A1]">
                      {fmtPct(m.originalityScore * 100, 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#64748B]">Team Overlap</div>
                    <div className="font-extrabold text-[#047857]">
                      {Math.round(m.avgCorrelationToPod * 100)}%
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Active Target Trades + Live Share Card Preview */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="toy-card bg-[#FFFFFF] p-5 lg:col-span-7">
            <div className="flex items-center gap-2">
              <Layers className="h-5 w-5 text-[#10B981]" strokeWidth={2.2} />
              <h2 className="font-display text-base font-bold text-[#182230]">
                Suggested Portfolio Trades ({analysis.portfolio.legs.length})
              </h2>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b-2 border-[#182230] font-mono-num text-[10px] font-bold uppercase text-[#475569]">
                    <th className="py-2 pr-2">Asset</th>
                    <th className="px-2 py-2">Market</th>
                    <th className="px-2 py-2 text-right">Suggested Trade</th>
                    <th className="px-2 py-2 text-right">Expected Edge</th>
                    <th className="py-2 pl-2 text-right">Exit If Wrong</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] font-mono-num">
                  {analysis.portfolio.legs.slice(0, 10).map((leg) => (
                    <tr key={`${leg.assetId}-${leg.isFactorHedge ? 'h' : 'a'}`}>
                      <td className="py-2 pr-2 font-extrabold text-[#182230]">
                        {leg.symbol}
                        {leg.isFactorHedge ? (
                          <span className="ml-1.5 rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[9px] font-bold text-[#92400E]">
                            HEDGE
                          </span>
                        ) : null}
                      </td>
                      <td className="px-2 py-2 font-sans text-[11px] font-medium text-[#475569]">
                        {formatAssetClassPlain(leg.assetClass)}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <span
                          className={`inline-block rounded-lg border border-[#182230] px-2 py-0.5 text-[10px] font-extrabold text-[#FFFFFF] ${
                            leg.weight >= 0 ? 'bg-[#10B981]' : 'bg-[#F43F5E]'
                          }`}
                        >
                          {leg.weight >= 0 ? 'BUY' : 'SHORT'}{' '}
                          {(Math.abs(leg.weight) * 100).toFixed(1)}%
                        </span>
                      </td>
                      <td className="px-2 py-2 text-right font-bold text-[#334155]">
                        {fmtSignedPct(leg.posteriorReturnPct, 1)}
                      </td>
                      <td className="py-2 pl-2 text-right font-bold text-[#B45309]">
                        {fmtPrice(leg.wrongIfLevel, leg.quoteSymbol)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="toy-card bg-[#FFFFFF] p-5 lg:col-span-5">
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-[#0EA5E9]" strokeWidth={2.2} />
              <h2 className="font-display text-base font-bold text-[#182230]">
                Live X / Social Share Card Preview
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#475569]">
              Automatically attached as the link preview image when you share this Dream Team desk on
              X!
            </p>
            <div className="mt-3 overflow-hidden rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] shadow-[3px_3px_0_#182230]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={ogImageUrl}
                alt={`Metabook Dream Team Desk ${pod.slug} share card`}
                width={1200}
                height={630}
                className="aspect-[1200/630] w-full object-contain"
              />
            </div>
          </section>
        </div>
      </main>

      <ComplianceFooter
        disclaimer={provenance.disclaimer}
        centaurMode={provenance.centaurMode}
        hyperliquidMode={provenance.hyperliquidMode}
      />
    </div>
  )
}
