import type {
  AssetDiscovery,
  DataProvenance,
  SourcePlatform,
  TraderDirectoryEntry,
  X402EndpointSpec,
} from '@metabook/centaur-client'
import type { MetabookAnalysis, MetabookConfig } from '@metabook/quant-engine'
import type { AdapterExportBundle } from '@metabook/adapters'
import type { VerifiedWebhookFeedEntry } from './webhook-store'

export type TerminalTab = 'command' | 'superteam' | 'theses' | 'backtest' | 'execution'
export type LanguageMode = 'plain' | 'quant'

export interface SourceEvidenceItem {
  id: string
  assetId: number
  assetSymbol: string
  traderId: number
  traderName: string
  traderHandle: string | null
  platform: SourcePlatform
  writtenAt: string
  /** Already sanitized via sanitizeSourceText — render as plain text node only! */
  text: string
  /** Already validated via sanitizeExternalUrl — http/https only or null */
  url: string | null
  eventType: string | null
  direction: 'long' | 'short' | null
  retrospective: boolean
}

export interface AssetBrief {
  id: number
  symbol: string
  name: string
  assetClass: AssetDiscovery['resolvedAssetClass']
  hlCoin: string | null
  currentPrice: number | null
  fundingAnnualizedPct: number | null
  openInterestUsd: number | null
}

export interface TraderBrief {
  id: number
  name: string
  slug: string | null
  handle: string | null
  platform: SourcePlatform | null
  profileUrl: string | null
  audienceCount: number | null
}

export interface MetabookApiResponse {
  provenance: DataProvenance & { warnings?: string[] }
  analysis: MetabookAnalysis
  assets: AssetBrief[]
  traders: TraderBrief[]
  evidenceByAssetId: Record<number, SourceEvidenceItem[]>
  adapters: AdapterExportBundle
  x402Catalog: readonly X402EndpointSpec[]
  serverApiKeyConfigured: boolean
  notice?: string | null
}

export interface MetabookApiErrorResponse {
  error: {
    code: string
    message: string
    status?: number
    requestId?: string | null
    mode?: 'live' | 'replay'
  }
}

export interface StatusApiResponse {
  service: string
  poweredBy: string
  serverTimeUtc: string
  serverApiKeyConfigured: boolean
  centaur: {
    reachable: boolean
    status: string
    latencyMs: number
    baseUrl: string
    error: string | null
  }
  hyperliquid: {
    reachable: boolean
    latencyMs: number
    coinCount: number
    syncedAt: string | null
    btcMarkPx: number | null
    btcFundingAnnualizedPct: number | null
    error: string | null
  }
  x402: {
    endpointCount: number
    network: string
  }
  webhooks: {
    secretConfigured: boolean
    previousSecretConfigured: boolean
    simulationSupported: boolean
  }
}

export interface WebhookFeedApiResponse {
  events: VerifiedWebhookFeedEntry[]
  deduplicatorSize: number
  secretConfigured: boolean
  previousSecretConfigured: boolean
  serverTimeUtc: string
}

export interface McpToolMetadataItem {
  name: string
  title: string
  description: string
  defaultArgs: Record<string, unknown>
  inputSummary: string
}

export interface MetabookRequestPayload {
  mode?: 'live' | 'replay' | 'auto'
  config?: Partial<MetabookConfig>
  portfolioUsd?: number
}

export type TraderDirectoryItem = TraderDirectoryEntry
