// Complete catalog of Centaur's 11 keyless x402 USDC-on-Base endpoints
// plus live 402 PAYMENT-REQUIRED Bazaar JSON Schema & pricing probe.

import type { X402EndpointSpec, X402PaymentAccept, X402ProbeResult } from './types.js'

export const X402_BASE_ORIGIN = 'https://api.centaur.io'
export const X402_NETWORK = 'eip155:8453'
export const X402_USDC_BASE_CONTRACT = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
export const X402_CENTAUR_RECEIVER = '0x14Cc251BC62239056D3e0ae23be0cefA4b260dD0'
export const X402_SKILL_URL = 'https://api.centaur.io/v1/x402/SKILL.md'

export const X402_ENDPOINTS: readonly X402EndpointSpec[] = [
  {
    id: 'messages',
    path: '/v1/x402/messages',
    method: 'GET',
    title: 'Messages',
    priceUsdc: 0.02,
    pricingUnit: 'per request (default 50, max 200)',
    description: 'Trader posts from X and Telegram (~90d history), newest first.',
    requiredParams: [],
    optionalParams: ['ids', 'sourcePlatforms', 'startTime', 'endTime', 'limit', 'cursor', 'traders'],
    notes: 'Flat $0.02 per page, even if empty.',
  },
  {
    id: 'events',
    path: '/v1/x402/events',
    method: 'GET',
    title: 'Trading Events',
    priceUsdc: 0.05,
    pricingUnit: 'per requested event (default limit 10)',
    description: 'Announced open/increase/decrease/close actions (~90d history) with trader & asset embedded.',
    requiredParams: [],
    optionalParams: ['directions', 'startTime', 'endTime', 'window', 'limit', 'cursor', 'positionIds', 'types', 'traders', 'assets'],
    notes: 'Billed on requested limit even if fewer results are returned.',
  },
  {
    id: 'feed',
    path: '/v1/x402/feed',
    method: 'GET',
    title: 'Trading Feed',
    priceUsdc: 0.05,
    pricingUnit: 'per requested feed item (default limit 10, max 100)',
    description: 'Last 7 days of trade-announcing posts grouped with their events.',
    requiredParams: [],
    optionalParams: ['startTime', 'endTime', 'limit', 'cursor', 'traders', 'assets'],
    notes: 'Trade events only (no trade views); billed on requested limit.',
  },
  {
    id: 'positions',
    path: '/v1/x402/positions',
    method: 'GET',
    title: 'Position History',
    priceUsdc: 0.05,
    pricingUnit: 'per requested position (default limit 10, max 200)',
    description: 'Positions opened over ~90d with 1D, 7D, and 30D post-entry returns.',
    requiredParams: [],
    optionalParams: ['directions', 'startTime', 'endTime', 'limit', 'cursor', 'traders', 'assets'],
    notes: 'Billed on requested limit; returns measure post-entry price moves, not realized PnL.',
  },
  {
    id: 'positions_open',
    path: '/v1/x402/positions/open',
    method: 'GET',
    title: 'Open Positions',
    priceUsdc: 0.1,
    pricingUnit: 'per distinct requested asset or trader per page',
    description: 'Currently open positions with entry price, indicative mark price, and open return.',
    requiredParams: ['assets OR traders (mutually exclusive)'],
    optionalParams: ['directions', 'limit', 'cursor'],
    notes: 'Requires either assets or traders (up to 20); each distinct selector billed per page.',
  },
  {
    id: 'assets_stats',
    path: '/v1/x402/assets/stats',
    method: 'GET',
    title: 'Asset Statistics',
    priceUsdc: 0.1,
    pricingUnit: 'per distinct requested asset',
    description: 'Long/short positioning split and top traders per side (includes closed positions in window).',
    requiredParams: ['assets'],
    optionalParams: ['direction', 'startTime', 'endTime', 'traders'],
    notes: 'Accepts tickers, slugs, names, or IDs (up to 20).',
  },
  {
    id: 'traders_stats',
    path: '/v1/x402/traders/stats',
    method: 'GET',
    title: 'Trader Statistics',
    priceUsdc: 0.1,
    pricingUnit: 'per distinct requested trader',
    description: '1D/7D/30D mean, median, win rate, Sharpe ratio, asset focus, direction bias, and tags.',
    requiredParams: ['traders'],
    optionalParams: ['sourcePlatforms', 'direction', 'startTime', 'endTime', 'assets'],
    notes: 'Accepts handles, slugs, names, profile URLs, or IDs (up to 20).',
  },
  {
    id: 'traders_rankings',
    path: '/v1/x402/traders/rankings',
    method: 'GET',
    title: 'Trader Rankings',
    priceUsdc: 0.2,
    pricingUnit: 'per ranking response (up to 50 traders)',
    description: 'Rank traders by event_count, position_count, win_rate, avg_return, median_return, or sharpe_ratio.',
    requiredParams: [],
    optionalParams: ['metric', 'direction', 'timeBasedPerformanceWindow', 'minPositions', 'startTime', 'endTime', 'limit', 'assets'],
    notes: 'Single flat fee covers up to 50 ranked traders.',
  },
  {
    id: 'theses',
    path: '/v1/x402/theses',
    method: 'GET',
    title: 'Top Theses',
    priceUsdc: 0.1,
    pricingUnit: 'per list response (up to 50 theses)',
    description: 'Live falsifiable theses ranked by importance, or ended theses from the last 30 days.',
    requiredParams: [],
    optionalParams: ['limit', 'state', 'assetClass', 'side', 'status'],
    notes: 'Excludes technical theses unless side includes both.',
  },
  {
    id: 'assets_theses',
    path: '/v1/x402/assets/theses',
    method: 'GET',
    title: 'Asset Theses',
    priceUsdc: 0.1,
    pricingUnit: 'per list response (up to 50 theses)',
    description: 'All live or 30d ended theses for one asset plus daily generation metadata.',
    requiredParams: ['asset'],
    optionalParams: ['limit', 'state'],
    notes: 'Includes technical thesis when present.',
  },
  {
    id: 'thesis',
    path: '/v1/x402/thesis',
    method: 'GET',
    title: 'Thesis Detail',
    priceUsdc: 0.05,
    pricingUnit: 'per thesis page (up to 50 backers + 100 links)',
    description: 'Full thesis detail: backers with reach/boost/decay weights, reasons, links, and contextNote.',
    requiredParams: ['thesisId'],
    optionalParams: ['limit', 'cursor', 'backerLimit'],
    notes: 'Merged thesis IDs resolve to canonical thesis; 404 is not charged.',
  },
] as const

export function findX402EndpointSpec(pathOrId: string): X402EndpointSpec | undefined {
  const normalized = pathOrId.trim().toLowerCase()
  return X402_ENDPOINTS.find(
    (ep) => ep.id === normalized || ep.path.toLowerCase() === normalized,
  )
}

export interface DecodedPaymentRequired {
  x402Version?: number
  accepts: X402PaymentAccept[]
  network?: string
  assetContract?: string
  payTo?: string
  amountAtomic?: string
  priceUsdc?: number
  bazaarOutputSchema?: unknown
  bazaarSampleOutput?: unknown
  raw: Record<string, unknown>
}

/**
 * Decodes a base64 / base64url `PAYMENT-REQUIRED` HTTP 402 header produced by
 * Centaur's x402 v2 endpoints into structured pricing + Bazaar schema metadata.
 */
export function decodePaymentRequiredHeader(headerValue: string): DecodedPaymentRequired {
  const trimmed = headerValue.trim()
  if (!trimmed) {
    throw new Error('PAYMENT-REQUIRED header is empty.')
  }

  let jsonText: string
  if (trimmed.startsWith('{')) {
    jsonText = trimmed
  } else {
    const normalized = trimmed.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    jsonText = Buffer.from(padded, 'base64').toString('utf8')
  }

  const parsed: unknown = JSON.parse(jsonText)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Decoded PAYMENT-REQUIRED payload is not a JSON object.')
  }

  const raw = parsed as Record<string, unknown>
  const acceptsRaw = Array.isArray(raw.accepts) ? raw.accepts : []
  const accepts: X402PaymentAccept[] = acceptsRaw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => ({
      scheme: String(entry.scheme ?? 'exact'),
      network: String(entry.network ?? ''),
      asset: String(entry.asset ?? ''),
      payTo: String(entry.payTo ?? ''),
      amount: typeof entry.amount === 'string' ? entry.amount : undefined,
      maxAmountRequired:
        typeof entry.maxAmountRequired === 'string' ? entry.maxAmountRequired : undefined,
      maxTimeoutSeconds:
        typeof entry.maxTimeoutSeconds === 'number' ? entry.maxTimeoutSeconds : undefined,
      extra:
        entry.extra && typeof entry.extra === 'object'
          ? (entry.extra as Record<string, unknown>)
          : undefined,
    }))

  const primary = accepts[0]
  const amountAtomic = primary?.amount ?? primary?.maxAmountRequired
  const parsedAtomic = amountAtomic !== undefined ? Number(amountAtomic) : Number.NaN
  const priceUsdc = Number.isFinite(parsedAtomic) ? parsedAtomic / 1_000_000 : undefined

  // Locate Bazaar schema/example inside top-level `extensions.bazaar` or `accepts[0].extra`
  const extensions =
    raw.extensions && typeof raw.extensions === 'object'
      ? (raw.extensions as Record<string, unknown>)
      : undefined
  const bazaar =
    extensions?.bazaar && typeof extensions.bazaar === 'object'
      ? (extensions.bazaar as Record<string, unknown>)
      : undefined
  const bazaarInfo =
    bazaar?.info && typeof bazaar.info === 'object'
      ? (bazaar.info as Record<string, unknown>)
      : undefined
  const bazaarOutput =
    bazaarInfo?.output && typeof bazaarInfo.output === 'object'
      ? (bazaarInfo.output as Record<string, unknown>)
      : undefined
  const bazaarSchemaRoot =
    bazaar?.schema && typeof bazaar.schema === 'object'
      ? (bazaar.schema as Record<string, unknown>)
      : undefined

  return {
    x402Version: typeof raw.x402Version === 'number' ? raw.x402Version : undefined,
    accepts,
    network: primary?.network || undefined,
    assetContract: primary?.asset || undefined,
    payTo: primary?.payTo || undefined,
    amountAtomic,
    priceUsdc,
    bazaarOutputSchema: bazaarOutput?.schema ?? bazaarSchemaRoot ?? undefined,
    bazaarSampleOutput: bazaarOutput?.example ?? undefined,
    raw,
  }
}

export interface ProbeX402Options {
  origin?: string
  query?: Record<string, string | number | undefined>
  timeoutMs?: number
  fetcher?: typeof fetch
  signal?: AbortSignal
}

/**
 * Probes any Centaur `/v1/x402/*` endpoint without credentials to inspect its live
 * HTTP 402 `PAYMENT-REQUIRED` pricing quote and Bazaar JSON Schema (costs $0).
 */
export async function probeX402Endpoint(
  path: string,
  options: ProbeX402Options = {},
): Promise<X402ProbeResult> {
  const {
    origin = X402_BASE_ORIGIN,
    query = {},
    timeoutMs = 10_000,
    fetcher = fetch,
    signal,
  } = options

  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const url = new URL(normalizedPath, origin)
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined) url.searchParams.set(k, String(v))
  }

  const probedAt = new Date().toISOString()

  try {
    const timeout = AbortSignal.timeout(timeoutMs)
    const response = await fetcher(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      redirect: 'error',
      cache: 'no-store',
      credentials: 'omit',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })

    const paymentHeader =
      response.headers.get('payment-required') ?? response.headers.get('x-payment-required')

    if (!paymentHeader) {
      return {
        path: normalizedPath,
        url: url.toString(),
        httpStatus: response.status,
        probedAt,
        accepts: [],
        error:
          response.status === 402
            ? 'HTTP 402 response did not contain a PAYMENT-REQUIRED header.'
            : `Expected HTTP 402 Payment Required, received HTTP ${response.status}.`,
      }
    }

    const decoded = decodePaymentRequiredHeader(paymentHeader)
    return {
      path: normalizedPath,
      url: url.toString(),
      httpStatus: response.status,
      probedAt,
      x402Version: decoded.x402Version,
      accepts: decoded.accepts,
      network: decoded.network,
      assetContract: decoded.assetContract,
      payTo: decoded.payTo,
      amountAtomic: decoded.amountAtomic,
      priceUsdc: decoded.priceUsdc,
      bazaarOutputSchema: decoded.bazaarOutputSchema,
      bazaarSampleOutput: decoded.bazaarSampleOutput,
      rawDecodedHeader: decoded.raw,
    }
  } catch (error: unknown) {
    return {
      path: normalizedPath,
      url: url.toString(),
      httpStatus: 0,
      probedAt,
      accepts: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }
}
