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

export async function computeMetabookPayload(
  options: ComputeMetabookPayloadOptions = {},
): Promise<MetabookApiResponse> {
  const dataset = await loadMetabookDataset({
    mode: options.mode ?? 'auto',
    byokApiKey: options.byokApiKey,
    includeHyperliquid: options.includeHyperliquid ?? true,
  })

  const analysis = runMetabookAnalysis(dataset, options.config)
  const portfolioUsd =
    typeof options.portfolioUsd === 'number' &&
    Number.isFinite(options.portfolioUsd) &&
    options.portfolioUsd >= 1_000
      ? Math.min(10_000_000, Math.round(options.portfolioUsd))
      : 100_000

  const adapters = generateAllAdapters(dataset, analysis, {
    portfolioUsd,
    builderAddress: process.env.HYPERLIQUID_BUILDER_ADDRESS,
    builderFeeBps: process.env.HYPERLIQUID_BUILDER_FEE_BPS
      ? Number(process.env.HYPERLIQUID_BUILDER_FEE_BPS)
      : undefined,
  })

  const assets: AssetBrief[] = dataset.assets.map((asset) => {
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

  const traders: TraderBrief[] = dataset.traders.map((t) => ({
    id: t.id,
    name: t.name,
    slug: t.slug,
    handle: t.source?.handle ?? null,
    platform: t.source?.platform ?? null,
    profileUrl: sanitizeExternalUrl(t.source?.profileUrl),
    audienceCount: t.source?.audienceCount ?? null,
  }))

  return {
    provenance: dataset.provenance,
    analysis,
    assets,
    traders,
    evidenceByAssetId: buildEvidenceByAssetId(dataset),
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
