import {
  CentaurApiError,
  X402_ENDPOINTS,
  loadMetabookDataset,
  sanitizeExternalUrl,
  sanitizeSourceText,
  type CentaurDataMode,
  type MetabookDataset,
} from '@metabook/centaur-client'
import {
  runMetabookAnalysis,
  type MetabookConfig,
} from '@metabook/quant-engine'
import { generateAllAdapters } from '@metabook/adapters'
import type {
  AssetBrief,
  MetabookApiResponse,
  SourceEvidenceItem,
  TraderBrief,
} from './types'

function buildEvidenceByAssetId(dataset: MetabookDataset): Record<number, SourceEvidenceItem[]> {
  const assetById = new Map(dataset.assets.map((a) => [a.id, a]))
  const traderById = new Map(dataset.traders.map((t) => [t.id, t]))
  const msgById = new Map(dataset.messages.map((m) => [m.id, m]))
  const map: Record<number, SourceEvidenceItem[]> = {}
  const seenKey = new Set<string>()

  const pushItem = (item: SourceEvidenceItem) => {
    const key = `${item.assetId}:${item.id}`
    if (seenKey.has(key)) return
    seenKey.add(key)
    if (!map[item.assetId]) map[item.assetId] = []
    if (map[item.assetId].length < 8) {
      map[item.assetId].push(item)
    }
  }

  // 1. Primary source: Feed items (unaltered source.text + exact source.url + events/views)
  for (const feedItem of dataset.feed) {
    const sanitizedText = sanitizeSourceText(feedItem.source.text)
    if (!sanitizedText) continue
    const safeUrl = sanitizeExternalUrl(feedItem.source.url)
    const trader = traderById.get(feedItem.trader.id)
    const handle = feedItem.source.identity.handle ?? trader?.source?.handle ?? null

    for (const ev of feedItem.events) {
      const asset = assetById.get(ev.assetId)
      pushItem({
        id: `${feedItem.id}-ev-${ev.id}`,
        assetId: ev.assetId,
        assetSymbol: asset?.symbol ?? ev.asset.symbol,
        traderId: feedItem.trader.id,
        traderName: feedItem.trader.name,
        traderHandle: handle,
        platform: feedItem.source.platform,
        writtenAt: feedItem.writtenAt,
        text: sanitizedText,
        url: safeUrl,
        eventType: ev.type,
        direction: ev.direction,
        retrospective: ev.retrospective,
      })
    }

    for (const view of feedItem.views) {
      const asset = assetById.get(view.assetId)
      pushItem({
        id: `${feedItem.id}-vw-${view.id}`,
        assetId: view.assetId,
        assetSymbol: asset?.symbol ?? view.asset.symbol,
        traderId: feedItem.trader.id,
        traderName: feedItem.trader.name,
        traderHandle: handle,
        platform: feedItem.source.platform,
        writtenAt: feedItem.writtenAt,
        text: sanitizedText,
        url: safeUrl,
        eventType: 'view',
        direction: view.direction,
        retrospective: false,
      })
    }
  }

  // 2. Supplement from events linked to messages
  for (const ev of dataset.events) {
    if (!ev.messageId) continue
    const msg = msgById.get(ev.messageId)
    if (!msg) continue
    const sanitizedText = sanitizeSourceText(msg.source.preview.text)
    if (!sanitizedText) continue
    const asset = assetById.get(ev.assetId)
    const trader = traderById.get(ev.traderId)
    pushItem({
      id: `${msg.id}-ev-${ev.id}`,
      assetId: ev.assetId,
      assetSymbol: asset?.symbol ?? `ASSET-${ev.assetId}`,
      traderId: ev.traderId,
      traderName: trader?.name ?? msg.source.identity.displayName ?? `Trader #${ev.traderId}`,
      traderHandle: msg.source.identity.handle ?? trader?.source?.handle ?? null,
      platform: msg.source.platform,
      writtenAt: msg.source.preview.writtenAt,
      text: sanitizedText,
      url: sanitizeExternalUrl(msg.source.preview.url),
      eventType: ev.type,
      direction: ev.direction,
      retrospective: ev.retrospective,
    })
  }

  // Sort each asset's evidence newest-first
  for (const list of Object.values(map)) {
    list.sort((a, b) => Date.parse(b.writtenAt) - Date.parse(a.writtenAt))
  }

  return map
}

export interface ComputeMetabookPayloadOptions {
  mode?: CentaurDataMode | 'auto'
  byokApiKey?: string
  config?: Partial<MetabookConfig>
  portfolioUsd?: number
  includeHyperliquid?: boolean
}

function slimAnalysisForTransport(analysis: ReturnType<typeof runMetabookAnalysis>) {
  const { superteam, bayesian, alphaDecay, crowding, portfolio, backtest } = analysis

  // 1. Keep active pod, naive pod, top calibrated traders, and top contrarians (<= 45 traders)
  const keptTraderIdSet = new Set<number>([
    ...superteam.activePod.traderIds,
    ...superteam.naiveTopKPod.traderIds,
    ...superteam.optimizedPod.traderIds,
    ...(superteam.customPod?.traderIds ?? []),
    ...bayesian.traders.slice(0, 35).map((t) => t.traderId),
    ...alphaDecay.contrarianCandidates.slice(0, 6).map((t) => t.traderId),
  ])

  const slimBayesianTraders = bayesian.traders
    .filter((t) => keptTraderIdSet.has(t.traderId))
    .map((t) => ({
      ...t,
      // Omit verbose per-asset-class / per-regime nested maps unused by web UI (~300 KB saved)
      classCompetence: {} as typeof t.classCompetence,
      regimeSkills: {} as typeof t.regimeSkills,
    }))
  const slimBayesianById: typeof bayesian.byTraderId = {}
  for (const t of slimBayesianTraders) {
    slimBayesianById[t.traderId] = t
  }

  const slimAlphaTraders = alphaDecay.traders.filter((t) => keptTraderIdSet.has(t.traderId))
  const slimAlphaById: typeof alphaDecay.byTraderId = {}
  for (const t of slimAlphaTraders) {
    slimAlphaById[t.traderId] = t
  }

  // 2. Trim pairwise correlation matrix from N×N (e.g. 208×208 = 43k floats!) to top 16×16
  const cm = superteam.correlationMatrix
  const cmIdxById = new Map<number, number>()
  cm.traderIds.forEach((id, idx) => cmIdxById.set(id, idx))
  const activeSet = new Set(superteam.activePod.traderIds)
  const cmKeptIds = [
    ...superteam.activePod.traderIds,
    ...bayesian.traders.map((t) => t.traderId).filter((id) => !activeSet.has(id)),
  ]
    .filter((id) => cmIdxById.has(id))
    .slice(0, 16)
  const cmIndices = cmKeptIds.map((id) => cmIdxById.get(id)!)
  const slimCorrelationMatrix = {
    traderIds: cmKeptIds,
    traderNames: cmIndices.map((i) => cm.traderNames[i] ?? `#${cm.traderIds[i]}`),
    matrix: cmIndices.map((r) => cmIndices.map((c) => cm.matrix[r]?.[c] ?? 0)),
  }

  // 3. Keep all portfolio leg assets + top 36 highest-signal crowding assets (preserving quadrantCounts!)
  const portfolioAssetIds = new Set(portfolio.legs.map((l) => l.assetId))
  const prioritizedCrowding = [...crowding.assets].sort((a, b) => {
    const aIn = portfolioAssetIds.has(a.assetId) ? 1 : 0
    const bIn = portfolioAssetIds.has(b.assetId) ? 1 : 0
    if (aIn !== bIn) return bIn - aIn
    return (
      Math.abs(b.socialConviction) +
      Math.abs(b.derivativesCrowding) -
      (Math.abs(a.socialConviction) + Math.abs(a.derivativesCrowding))
    )
  })
  const slimCrowdingAssets = prioritizedCrowding.filter(
    (a, idx) => portfolioAssetIds.has(a.assetId) || idx < 36,
  )
  const slimCrowdingById: typeof crowding.byAssetId = {}
  for (const a of slimCrowdingAssets) {
    slimCrowdingById[a.assetId] = a
  }

  // 4. Avoid double-serializing full 91-day equityCurve in BOTH backtest.strategies and backtest.byId
  const slimStrategies = backtest.strategies.map((s) => ({
    ...s,
    equityCurve: [],
  }))

  return {
    keptTraderIdSet,
    keptAssetIdSet: new Set([
      ...portfolioAssetIds,
      ...slimCrowdingAssets.map((a) => a.assetId),
    ]),
    portfolioAssetIds,
    analysis: {
      ...analysis,
      regime: {
        ...analysis.regime,
        timeline: analysis.regime.timeline.slice(-30),
      },
      bayesian: {
        ...bayesian,
        traders: slimBayesianTraders,
        byTraderId: slimBayesianById,
        openPositionAudits: [],
      },
      alphaDecay: {
        ...alphaDecay,
        traders: slimAlphaTraders,
        byTraderId: slimAlphaById,
        openPositionTimings: [],
      },
      superteam: {
        ...superteam,
        correlationMatrix: slimCorrelationMatrix,
      },
      crowding: {
        ...crowding,
        assets: slimCrowdingAssets,
        byAssetId: slimCrowdingById,
      },
      backtest: {
        ...backtest,
        strategies: slimStrategies,
      },
    },
  }
}

export async function computeMetabookPayload(
  options: ComputeMetabookPayloadOptions = {},
): Promise<MetabookApiResponse> {
  const dataset = await loadMetabookDataset({
    mode: options.mode ?? 'auto',
    byokApiKey: options.byokApiKey,
    includeHyperliquid: options.includeHyperliquid ?? true,
  })

  const fullAnalysis = runMetabookAnalysis(dataset, options.config)
  const portfolioUsd =
    typeof options.portfolioUsd === 'number' &&
    Number.isFinite(options.portfolioUsd) &&
    options.portfolioUsd >= 1_000
      ? Math.min(10_000_000, Math.round(options.portfolioUsd))
      : 100_000

  const adapters = generateAllAdapters(dataset, fullAnalysis, {
    portfolioUsd,
    builderAddress: process.env.HYPERLIQUID_BUILDER_ADDRESS,
    builderFeeBps: process.env.HYPERLIQUID_BUILDER_FEE_BPS
      ? Number(process.env.HYPERLIQUID_BUILDER_FEE_BPS)
      : undefined,
  })

  const { analysis, keptAssetIdSet, keptTraderIdSet, portfolioAssetIds } =
    slimAnalysisForTransport(fullAnalysis)

  const assets: AssetBrief[] = dataset.assets
    .filter((asset) => keptAssetIdSet.has(asset.id))
    .map((asset) => {
      const hlCoin = dataset.hyperliquid.assetIdToCoin[asset.id] ?? null
      const hlMarket = hlCoin ? dataset.hyperliquid.markets[hlCoin] : undefined
      const latestSeriesPx = dataset.priceSeries[asset.id]?.points.at(-1)?.close ?? null
      return {
        id: asset.id,
        symbol: asset.symbol,
        name: asset.name,
        assetClass: asset.resolvedAssetClass,
        hlCoin,
        currentPrice: hlMarket?.markPx ?? latestSeriesPx,
        fundingAnnualizedPct: hlMarket?.fundingAnnualizedPct ?? null,
        openInterestUsd: hlMarket?.openInterestUsd ?? null,
      }
    })

  const traders: TraderBrief[] = dataset.traders
    .filter((t) => keptTraderIdSet.has(t.id))
    .map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      handle: t.source?.handle ?? null,
      platform: t.source?.platform ?? null,
      profileUrl: sanitizeExternalUrl(t.source?.profileUrl),
      audienceCount: t.source?.audienceCount ?? null,
    }))

  const fullEvidence = buildEvidenceByAssetId(dataset)
  const evidenceByAssetId: Record<number, SourceEvidenceItem[]> = {}
  for (const assetId of portfolioAssetIds) {
    const items = fullEvidence[assetId]
    if (items && items.length > 0) {
      evidenceByAssetId[assetId] = items.slice(0, 5).map((item) => ({
        ...item,
        text: item.text.length > 420 ? `${item.text.slice(0, 419)}…` : item.text,
      }))
    }
  }

  return {
    provenance: dataset.provenance,
    analysis,
    assets,
    traders,
    evidenceByAssetId,
    adapters,
    x402Catalog: X402_ENDPOINTS,
    serverApiKeyConfigured: Boolean(process.env.CENTAUR_API_KEY?.trim()),
    notice: null,
  }
}

/**
 * Resilient server-render loader strictly for `mode: 'auto'` pages (`/`, `/desk/[slug]`).
 * If Centaur's server-env key temporarily hits HTTP 429 (rate limit) or 5xx, transparently
 * falls back to `mode: 'replay'` (honestly badged `DEMO + LIVE PRICES`) with an explicit
 * user-facing notice — NEVER pretending replay data is live, and NEVER used for explicit
 * `mode: 'live'` or BYOK API calls on `/api/metabook`!
 */
export async function computeAutoResilientMetabookPayload(
  options: Omit<ComputeMetabookPayloadOptions, 'mode' | 'byokApiKey'> = {},
): Promise<MetabookApiResponse> {
  try {
    return await computeMetabookPayload({
      ...options,
      mode: 'auto',
    })
  } catch (err: unknown) {
    const isRateLimitOrServer =
      err instanceof CentaurApiError && (err.status === 429 || err.status >= 500)
    const isTransientNetwork = !(err instanceof CentaurApiError)

    if (isRateLimitOrServer || isTransientNetwork) {
      let notice: string
      if (err instanceof CentaurApiError && err.status === 429) {
        const retryHint = err.retryAfter ? ` (retry after ${err.retryAfter}s)` : ''
        notice = `Centaur API rate limit reached (HTTP 429${retryHint}) — transparently showing Demo Snapshot + Live Hyperliquid prices until quota resets.`
      } else if (err instanceof CentaurApiError) {
        notice = `Centaur API temporarily unavailable (HTTP ${err.status}) — transparently showing Demo Snapshot + Live Hyperliquid prices.`
      } else {
        notice =
          'Centaur API momentarily unreachable (network/timeout) — transparently showing Demo Snapshot + Live Hyperliquid prices.'
      }

      const replay = await computeMetabookPayload({
        ...options,
        mode: 'replay',
      })
      const existingWarnings = Array.isArray(replay.provenance.warnings)
        ? replay.provenance.warnings
        : []
      return {
        ...replay,
        provenance: {
          ...replay.provenance,
          warnings: [notice, ...existingWarnings],
        },
        notice,
      }
    }
    throw err
  }
}
