import { readFileSync } from 'node:fs'
import path from 'node:path'
import { ImageResponse } from 'next/og'
import {
  CentaurApiError,
  loadMetabookDataset,
  sanitizeSourceText,
} from '@metabook/centaur-client'
import {
  decodeSuperteamSlug,
  runMetabookAnalysis,
  type MetabookAnalysis,
} from '@metabook/quant-engine'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const W = 1200
const H = 630

let cachedMascotDataUri: string | null | undefined

function loadMascotDataUri(): string | null {
  if (cachedMascotDataUri !== undefined) return cachedMascotDataUri
  const candidates = [
    path.join(process.cwd(), 'public', 'art', 'metabook-mascot.png'),
    path.join(process.cwd(), 'apps', 'web', 'public', 'art', 'metabook-mascot.png'),
  ]
  for (const filePath of candidates) {
    try {
      const buf = readFileSync(/*turbopackIgnore: true*/ filePath)
      if (buf.length > 100) {
        cachedMascotDataUri = `data:image/png;base64,${buf.toString('base64')}`
        return cachedMascotDataUri
      }
    } catch {
      // try next path
    }
  }
  cachedMascotDataUri = null
  return null
}

function signedPct(v: number | null | undefined, digits = 1): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—'
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}%`
}

function numStr(v: number | null | undefined, digits = 2): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—'
  return v.toFixed(digits)
}

function truncateWords(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean
  const slice = clean.slice(0, maxLen - 1)
  const lastSpace = slice.lastIndexOf(' ')
  const cut = lastSpace >= Math.floor(maxLen * 0.55) ? slice.slice(0, lastSpace) : slice
  return `${cut.replace(/[\s,;:\-]+$/, '')}…`
}

function renderCardShell(params: {
  eyebrow: string
  title: string
  subtitle: string
  modeBadge: string
  accentBg: string
  accentText: string
  mascotUri: string | null
  kpis: Array<{ label: string; value: string; delta?: string; bg?: string; color?: string }>
  rows: Array<{ left: string; mid: string; right: string; badgeBg?: string; badgeColor?: string }>
  footerNote: string
}) {
  return (
    <div
      style={{
        width: `${W}px`,
        height: `${H}px`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        backgroundColor: '#FFF9F0',
        color: '#182230',
        padding: '34px 44px',
        fontFamily: 'ui-sans-serif, system-ui, -apple-system, sans-serif',
        border: '6px solid #182230',
        position: 'relative',
      }}
    >
      {/* Top Header Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '3px solid #182230',
          paddingBottom: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {params.mascotUri ? (
            <img
              src={params.mascotUri}
              alt="Metabook Mascot"
              width={52}
              height={52}
              style={{
                borderRadius: '14px',
                border: '3px solid #182230',
                backgroundColor: '#FFF9F0',
              }}
            />
          ) : (
            <div
              style={{
                width: '44px',
                height: '44px',
                borderRadius: '12px',
                border: '3px solid #182230',
                backgroundColor: '#10B981',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '22px',
                fontWeight: 800,
                color: '#FFFFFF',
              }}
            >
              M
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <div
              style={{
                fontSize: '26px',
                fontWeight: 800,
                letterSpacing: '0.06em',
                color: '#182230',
                display: 'flex',
              }}
            >
              METABOOK
            </div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 700,
                letterSpacing: '0.1em',
                color: '#182230',
                backgroundColor: '#FEF3C7',
                border: '2px solid #182230',
                padding: '2px 8px',
                borderRadius: '6px',
                display: 'flex',
              }}
            >
              POWERED BY CENTAUR
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div
            style={{
              fontSize: '13px',
              fontWeight: 800,
              letterSpacing: '0.06em',
              color: params.accentText,
              backgroundColor: params.accentBg,
              border: '3px solid #182230',
              padding: '7px 14px',
              borderRadius: '12px',
              display: 'flex',
            }}
          >
            {params.eyebrow}
          </div>
          <div
            style={{
              fontSize: '12px',
              fontWeight: 800,
              color: '#182230',
              backgroundColor: '#FFFFFF',
              border: '2px solid #182230',
              padding: '7px 12px',
              borderRadius: '12px',
              display: 'flex',
            }}
          >
            {params.modeBadge}
          </div>
        </div>
      </div>

      {/* Big Friendly Punchline Headline */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '14px' }}>
        <div
          style={{
            fontSize: '34px',
            fontWeight: 800,
            color: '#182230',
            lineHeight: 1.15,
            display: 'flex',
          }}
        >
          {params.title}
        </div>
        <div
          style={{
            fontSize: '17px',
            fontWeight: 600,
            color: '#475569',
            lineHeight: 1.3,
            display: 'flex',
          }}
        >
          {params.subtitle}
        </div>
      </div>

      {/* 4 Tactile Toy-Box KPI Cards */}
      <div style={{ display: 'flex', gap: '14px', marginTop: '16px' }}>
        {params.kpis.map((kpi, idx) => (
          <div
            key={idx}
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              backgroundColor: kpi.bg ?? '#FFFFFF',
              border: '3px solid #182230',
              borderRadius: '16px',
              boxShadow: '4px 4px 0 #182230',
              padding: '14px 16px',
              gap: '4px',
            }}
          >
            <div
              style={{
                fontSize: '12px',
                fontWeight: 700,
                letterSpacing: '0.04em',
                color: '#475569',
                textTransform: 'uppercase',
                display: 'flex',
              }}
            >
              {kpi.label}
            </div>
            <div
              style={{
                fontSize: '28px',
                fontWeight: 800,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                color: kpi.color ?? '#182230',
                display: 'flex',
              }}
            >
              {kpi.value}
            </div>
            {kpi.delta ? (
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 700,
                  color: '#475569',
                  display: 'flex',
                }}
              >
                {kpi.delta}
              </div>
            ) : null}
          </div>
        ))}
      </div>

      {/* Structured Rows Card */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#FFFFFF',
          border: '3px solid #182230',
          borderRadius: '16px',
          boxShadow: '4px 4px 0 #182230',
          marginTop: '16px',
          padding: '12px 18px',
          gap: '8px',
        }}
      >
        {params.rows.map((row, idx) => (
          <div
            key={idx}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderTop: idx > 0 ? '2px solid #E2E8F0' : 'none',
              paddingTop: idx > 0 ? '8px' : '0px',
            }}
          >
            <div
              style={{
                fontSize: '15px',
                fontWeight: 800,
                color: '#182230',
                display: 'flex',
                width: '440px',
                overflow: 'hidden',
              }}
            >
              {row.left}
            </div>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 600,
                color: '#475569',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                display: 'flex',
                flex: 1,
                justifyContent: 'flex-start',
                paddingLeft: '16px',
              }}
            >
              {row.mid}
            </div>
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                color: row.badgeColor ?? '#FFFFFF',
                backgroundColor: row.badgeBg ?? '#10B981',
                border: '2px solid #182230',
                borderRadius: '10px',
                padding: '3px 10px',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                display: 'flex',
              }}
            >
              {row.right}
            </div>
          </div>
        ))}
      </div>

      {/* Footer Watermark */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginTop: '14px',
        }}
      >
        <div style={{ fontSize: '12px', fontWeight: 600, color: '#475569', display: 'flex' }}>
          {params.footerNote}
        </div>
        <div
          style={{
            fontSize: '13px',
            fontWeight: 800,
            letterSpacing: '0.08em',
            color: '#182230',
            backgroundColor: '#E0F2FE',
            border: '2px solid #182230',
            borderRadius: '8px',
            padding: '3px 10px',
            display: 'flex',
          }}
        >
          METABOOK · POWERED BY CENTAUR
        </div>
      </div>
    </div>
  )
}

function buildAnalysisCard(
  type: string,
  analysis: MetabookAnalysis,
  slug: string | null,
  assetParam: string | null,
  mascotUri: string | null,
) {
  const modeBadge =
    analysis.provenance.centaurMode === 'live'
      ? 'LIVE CENTAUR DATA'
      : analysis.provenance.hyperliquidMode === 'live'
        ? 'DEMO + LIVE PRICES'
        : 'DEMO SNAPSHOT'

  if (type === 'debate') {
    const debates = analysis.thesisAudit.debates
    const target =
      (assetParam
        ? debates.find((d) => d.assetSymbol.toUpperCase() === assetParam.toUpperCase())
        : null) ?? debates[0]

    const reachBull = target?.reachBullShare ?? 50
    const skillBull = target?.skillBullShare ?? 50
    const divPp = target?.divergencePp ?? 0
    const crux = truncateWords(
      sanitizeSourceText(target?.crux ?? 'Follower hype vs. proven track records'),
      94,
    )

    const bullSkin = target?.bullSkinInTheGamePct ?? 0
    const bearSkin = target?.bearSkinInTheGamePct ?? 0
    const skinGap = Math.abs(bullSkin - bearSkin)

    const debateTitle = target
      ? target.verdictFlipped
        ? `${target.assetSymbol} Debate: VERDICT FLIPPED!`
        : skinGap >= 20
          ? `${target.assetSymbol}: ${bullSkin.toFixed(0)}% Bulls in Real Trades vs ${bearSkin.toFixed(0)}% Bears`
          : `${target.assetSymbol} Debate: Proven Winners ${skillBull.toFixed(0)}% Bull`
      : 'Loudest vs. Smartest Reality Check'

    return renderCardShell({
      eyebrow: 'LOUDEST VS. SMARTEST',
      title: debateTitle,
      subtitle: crux,
      modeBadge,
      accentBg: '#FEF3C7',
      accentText: '#92400E',
      mascotUri,
      kpis: [
        {
          label: 'By Follower Count',
          value: `${reachBull.toFixed(0)}% Bull`,
          delta: `Loudest say: ${(target?.reachWinner ?? 'tied').toUpperCase()}`,
          bg: '#FFF1F2',
          color: '#BE123C',
        },
        {
          label: 'By Proven Winners',
          value: `${skillBull.toFixed(0)}% Bull`,
          delta: `Smartest say: ${(target?.skillWinner ?? 'tied').toUpperCase()}`,
          bg: '#ECFDF5',
          color: '#047857',
        },
        {
          label: 'Hype vs. Skill Gap',
          value: `${divPp.toFixed(1)} pts`,
          delta: target?.verdictFlipped ? 'Loudest != Smartest' : 'Crowd aligned',
          bg: '#FEF3C7',
          color: '#B45309',
        },
        {
          label: 'Real Money In',
          value: `${(target?.bullSkinInTheGamePct ?? 0).toFixed(0)}% / ${(target?.bearSkinInTheGamePct ?? 0).toFixed(0)}%`,
          delta: 'Bull / Bear Open Trades',
          bg: '#E0F2FE',
          color: '#0369A1',
        },
      ],
      rows: debates.slice(0, 3).map((d) => ({
        left: `${d.assetSymbol} — ${truncateWords(sanitizeSourceText(d.crux), 46)}`,
        mid: `Followers ${d.reachBullShare.toFixed(0)}% vs Winners ${d.skillBullShare.toFixed(0)}%`,
        right: `${d.divergencePp.toFixed(0)}pt ${d.verdictFlipped ? 'FLIP' : 'MATCH'}`,
        badgeBg: d.verdictFlipped ? '#F59E0B' : '#10B981',
        badgeColor: d.verdictFlipped ? '#182230' : '#FFFFFF',
      })),
      footerNote:
        'Public positions & debates via Centaur — not audited brokerage returns, not financial advice.',
    })
  }

  if (type === 'backtest') {
    const mb = analysis.backtest.byId.metabook_superteam
    const naive = analysis.backtest.byId.naive_top5_leaderboard
    const reach = analysis.backtest.byId.reach_weighted_kols
    const btc = analysis.backtest.byId.btc_buy_hold

    return renderCardShell({
      eyebrow: 'REAL-WORLD COPY TEST',
      title: `Dream Team ${signedPct(mb.totalReturnPct)} vs. Influencers ${signedPct(reach.totalReturnPct)}`,
      subtitle: `${analysis.backtest.auditSummary.entryLagHours}h copy delay · fees & funding included · hindsight brags removed`,
      modeBadge,
      accentBg: '#ECFDF5',
      accentText: '#047857',
      mascotUri,
      kpis: [
        {
          label: 'Dream Team Return',
          value: signedPct(mb.totalReturnPct),
          delta: `Swings: ${mb.annualizedVolPct.toFixed(1)}%/yr`,
          bg: '#ECFDF5',
          color: mb.totalReturnPct >= 0 ? '#047857' : '#BE123C',
        },
        {
          label: 'Reward vs. Risk',
          value: numStr(mb.sharpeRatio),
          delta: `Top-5 Leaderboard: ${numStr(naive.sharpeRatio)}`,
          bg: '#E0F2FE',
          color: '#0369A1',
        },
        {
          label: 'Worst Drop',
          value: `-${mb.maxDrawdownPct.toFixed(1)}%`,
          delta: `Top-5 Drop: -${naive.maxDrawdownPct.toFixed(1)}%`,
          bg: '#FFFFFF',
          color: '#047857',
        },
        {
          label: 'Winning Weeks',
          value: `${mb.winWeekPct.toFixed(0)}%`,
          delta: `Influencers: ${reach.winWeekPct.toFixed(0)}%`,
          bg: '#FEF3C7',
          color: '#B45309',
        },
      ],
      rows: [
        { s: mb, label: 'Metabook Dream Team' },
        { s: naive, label: 'Top-5 Leaderboard' },
        { s: reach, label: 'Most Followed Influencers' },
        { s: btc, label: 'Buy & Hold Bitcoin' },
      ]
        .slice(0, 3)
        .map(({ s, label }) => ({
          left: label,
          mid: `Score ${numStr(s.sharpeRatio)} · Worst Drop -${s.maxDrawdownPct.toFixed(1)}% · ${s.winWeekPct.toFixed(0)}% Win Wks`,
          right: signedPct(s.totalReturnPct),
          badgeBg: s.totalReturnPct >= 0 ? '#10B981' : '#F43F5E',
          badgeColor: '#FFFFFF',
        })),
      footerNote: `Honest delayed copy test (${analysis.backtest.startDate} to ${analysis.backtest.endDate}) — not financial advice.`,
    })
  }

  // Default: 'superteam' or 'desk'
  const pod = analysis.superteam.activePod
  const naive = analysis.superteam.naiveTopKPod
  const factor = analysis.portfolio.factorDecomposition
  const mbBt = analysis.backtest.byId.metabook_superteam
  const naiveBt = analysis.backtest.byId.naive_top5_leaderboard
  const isDesk = type === 'desk'

  return renderCardShell({
    eyebrow: isDesk ? `DREAM TEAM DESK · ${slug ?? pod.slug}` : 'METABOOK DREAM TEAM',
    title: `Dream Team ${signedPct(mbBt.totalReturnPct)} vs. Top-${pod.podSize} Leaderboard ${signedPct(naiveBt.totalReturnPct)}`,
    subtitle: truncateWords(
      `5 Independent Winners: ${pod.members.map((m) => m.name).join(' · ')}`,
      94,
    ),
    modeBadge,
    accentBg: '#E0F2FE',
    accentText: '#0369A1',
    mascotUri,
    kpis: [
      {
        label: '90D Dream Team',
        value: signedPct(mbBt.totalReturnPct),
        delta: `vs Top-${pod.podSize}: ${signedPct(naiveBt.totalReturnPct)} · -${mbBt.maxDrawdownPct.toFixed(1)}% drop`,
        bg: '#ECFDF5',
        color: mbBt.totalReturnPct >= 0 ? '#047857' : '#BE123C',
      },
      {
        label: 'Independent Bets',
        value: pod.nEff.toFixed(1),
        delta: `vs Top-${pod.podSize}: ${naive.nEff.toFixed(1)} · ${Math.round(pod.avgPairwiseCorrelation * 100)}% overlap`,
        bg: '#E0F2FE',
        color: '#0369A1',
      },
      {
        label: 'Pure Skill Edge',
        value: `${factor.idiosyncraticAlphaSharePct.toFixed(0)}%`,
        delta: `${factor.betaReductionPct.toFixed(0)}% market risk cut`,
        bg: '#FEF3C7',
        color: '#B45309',
      },
      {
        label: 'Reward vs. Risk',
        value: numStr(analysis.portfolio.metrics.expectedSharpe),
        delta: `${analysis.portfolio.metrics.activeAssetCount} balanced trades`,
        bg: '#FFFFFF',
        color: '#182230',
      },
    ],
    rows: analysis.portfolio.legs.slice(0, 3).map((leg) => ({
      left: truncateWords(
        `${leg.symbol} (${leg.name})${leg.isFactorHedge ? ' [CRASH HEDGE]' : ''}`,
        42,
      ),
      mid:
        leg.stopDistancePct !== null
          ? `Edge ${signedPct(leg.posteriorReturnPct)} · Exit -${Math.abs(leg.stopDistancePct).toFixed(1)}%`
          : `Edge ${signedPct(leg.posteriorReturnPct)}`,
      right: `${leg.direction === 'long' ? 'BUY' : 'SHORT'} ${(Math.abs(leg.weight) * 100).toFixed(1)}%`,
      badgeBg: leg.direction === 'long' ? '#10B981' : '#F43F5E',
      badgeColor: '#FFFFFF',
    })),
    footerNote:
      'Public trader positions via Centaur + live Hyperliquid feeds — not financial advice.',
  })
}

export async function GET(req: Request) {
  const url = new URL(req.url)
  const type = (url.searchParams.get('type') || 'superteam').toLowerCase()
  const slug = url.searchParams.get('slug')
  const assetParam = url.searchParams.get('asset')

  const decoded = slug ? decodeSuperteamSlug(slug) : null
  const hasServerKey = Boolean(process.env.CENTAUR_API_KEY?.trim())
  let dataset
  try {
    // Match the exact `includeHyperliquid: true` cache key used by `/`, `/api/metabook`,
    // and `/desk/[slug]` so OG cards reuse the warm `globalThis` live cache (<300ms, 1:1 parity).
    dataset = await loadMetabookDataset({
      mode: hasServerKey ? 'auto' : 'replay',
      includeHyperliquid: true,
    })
  } catch (err: unknown) {
    const isRecoverable =
      !(err instanceof CentaurApiError) || err.status === 429 || err.status >= 500
    if (isRecoverable) {
      dataset = await loadMetabookDataset({
        mode: 'replay',
        includeHyperliquid: false,
      })
    } else {
      throw err
    }
  }
  const analysis = runMetabookAnalysis(dataset, {
    customTraderIds: decoded?.traderIds,
    factorHedgeEnabled: decoded?.factorHedge ?? true,
  })

  const mascotUri = loadMascotDataUri()
  const element = buildAnalysisCard(type, analysis, slug, assetParam, mascotUri)

  return new ImageResponse(element, {
    width: W,
    height: H,
    headers: {
      'cache-control': 'public, s-maxage=300, stale-while-revalidate=900',
    },
  })
}
