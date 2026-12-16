// Strict zero-dependency Centaur REST API v2 HTTP client.
// Follows Centaur's official conventions: 12s timeout, strict param validation,
// never widens empty arrays, 429 Retry-After backoff, typed 422 AMBIGUOUS_IDENTIFIER.

import type {
  AmbiguousIdentifierDetails,
  AssetClassFilter,
  AssetDiscovery,
  AssetPositioningResponseData,
  AssetStatsResponseData,
  AssetThesesResponseData,
  CompareTraderPerformanceRequest,
  CompareTraderPerformanceResponseData,
  Event,
  EventType,
  FeedItemV2,
  FeedKind,
  HealthResponseData,
  Instrument,
  Message,
  OpenPosition,
  PageResponse,
  Position,
  PositionQueryRequest,
  PositionQueryResponseData,
  RankTraderCohortRequest,
  RankTraderCohortResponseData,
  SignalCrowdFade,
  SignalEarlyOpportunities,
  SignalLeadersBook,
  SignalSmartMoney,
  SignalSpecialistIdeas,
  SignalTrending,
  SourcePlatform,
  ThesisDetail,
  ThesisFeedbackRequest,
  ThesisFeedbackResponseData,
  ThesisListResponseData,
  ThesisSide,
  ThesisStatus,
  TimeBasedPerformanceWindow,
  TradeView,
  TraderDirection,
  TraderDirectoryEntry,
  TraderRankingMetric,
  TraderRankingsResponseData,
  TraderStatsResponseData,
  UtcHalfOpenWindow,
  WebhookDeliveriesV2ResponseData,
  WebhookDeliveryStatus,
  WebhookEndpointV2Create,
  WebhookEndpointV2WithSecret,
  WebhookEndpointsV2ResponseData,
  WebhookTestDelivery,
  WorkflowDefinitionsResponseData,
} from './types.js'

export const DEFAULT_CENTAUR_BASE_URL = 'https://api.centaur.io/v2'
export const DEFAULT_CENTAUR_TIMEOUT_MS = 15_000
const MAX_ID_ARRAY_LENGTH = 200

export class CentaurValidationError extends Error {
  override name = 'CentaurValidationError'
  readonly field?: string

  constructor(message: string, field?: string) {
    super(message)
    this.field = field
  }
}

export class CentaurApiError extends Error {
  override name = 'CentaurApiError'
  readonly status: number
  readonly code: string
  readonly requestId?: string
  readonly retryAfter?: string
  readonly details?: unknown

  constructor(
    status: number,
    code: string,
    message: string,
    requestId?: string,
    retryAfter?: string,
    details?: unknown,
  ) {
    super(message)
    this.status = status
    this.code = code
    this.requestId = requestId
    this.retryAfter = retryAfter
    this.details = details
  }

  isAmbiguousIdentifier(): boolean {
    return this.status === 422 && this.code === 'AMBIGUOUS_IDENTIFIER'
  }

  getAmbiguousDetails(): AmbiguousIdentifierDetails | null {
    if (!this.isAmbiguousIdentifier() || !this.details || typeof this.details !== 'object') {
      return null
    }
    const raw = this.details as Record<string, unknown>
    if (
      typeof raw.entity === 'string' &&
      typeof raw.ref === 'string' &&
      Array.isArray(raw.candidates)
    ) {
      return raw as unknown as AmbiguousIdentifierDetails
    }
    return null
  }

  isRateLimited(): boolean {
    return this.status === 429 || this.code === 'RATE_LIMITED' || this.code === 'REPLAY_RATE_LIMITED'
  }

  isAuthError(): boolean {
    return this.status === 401 || this.status === 403
  }
}

export interface CentaurClientOptions {
  apiKey?: string
  baseUrl?: string
  timeoutMs?: number
  maxRetries?: number
  maxRetryDelayMs?: number
  fetcher?: typeof fetch
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}

export interface ListFeedQuery {
  traderIds?: number[]
  traderRefs?: string[]
  assetIds?: number[]
  assetRefs?: string[]
  assetClass?: AssetClassFilter[]
  startTime?: string
  endTime?: string
  limit?: number
  cursor?: string
  since?: string
  kinds?: FeedKind[]
}

export interface ListEventsQuery {
  traderIds?: number[]
  traderRefs?: string[]
  assetIds?: number[]
  assetRefs?: string[]
  directions?: TraderDirection[]
  types?: EventType[]
  positionIds?: number[]
  startTime?: string
  endTime?: string
  window?: UtcHalfOpenWindow | string
  limit?: number
  cursor?: string
}

export interface ListViewsQuery {
  traderIds?: number[]
  traderRefs?: string[]
  assetIds?: number[]
  assetRefs?: string[]
  directions?: TraderDirection[]
  startTime?: string
  endTime?: string
  limit?: number
  cursor?: string
}

export interface ListMessagesQuery {
  traderIds?: number[]
  traderRefs?: string[]
  ids?: string[]
  sourcePlatforms?: SourcePlatform[]
  startTime?: string
  endTime?: string
  limit?: number
  cursor?: string
}

export interface ListPositionsQuery {
  traderIds?: number[]
  traderRefs?: string[]
  assetIds?: number[]
  assetRefs?: string[]
  directions?: TraderDirection[]
  positionIds?: number[]
  startTime?: string
  endTime?: string
  limit?: number
  cursor?: string
}

export interface ListOpenPositionsQuery {
  traderIds?: number[]
  traderRefs?: string[]
  assetIds?: number[]
  assetRefs?: string[]
  directions?: TraderDirection[]
  limit?: number
  cursor?: string
}

export interface ListTradersQuery {
  search?: string
  traderIds?: number[]
  traderRefs?: string[]
  sourcePlatforms?: SourcePlatform[]
  limit?: number
  cursor?: string
}

export interface ListAssetsQuery {
  assetClass?: AssetClassFilter[]
  search?: string
  assetIds?: number[]
  assetRefs?: string[]
  traderIds?: number[]
  traderRefs?: string[]
  limit?: number
  cursor?: string
}

export interface ListInstrumentsQuery {
  search?: string
  instrumentIds?: number[]
  instrumentRefs?: string[]
  assetIds?: number[]
  assetRefs?: string[]
  assetClass?: AssetClassFilter[]
  limit?: number
  cursor?: string
}

export interface ListTraderStatsQuery {
  traderIds?: number[]
  traderRefs?: string[]
  assetIds?: number[]
  assetRefs?: string[]
  sourcePlatforms?: SourcePlatform[]
  direction?: TraderDirection
  startTime?: string
  endTime?: string
}

export interface ListAssetStatsQuery {
  assetIds?: number[]
  assetRefs?: string[]
  traderIds?: number[]
  traderRefs?: string[]
  direction?: TraderDirection
  startTime?: string
  endTime?: string
}

export interface GetAssetPositioningQuery {
  assetIds?: number[]
  assetRefs?: string[]
}

export interface ListTraderRankingsQuery {
  metric?: TraderRankingMetric
  assetIds?: number[]
  assetRefs?: string[]
  direction?: TraderDirection
  timeBasedPerformanceWindow?: TimeBasedPerformanceWindow
  minPositions?: number
  startTime?: string
  endTime?: string
  limit?: number
}

export interface GetTrendingSignalsQuery {
  windowDays?: 1 | 7 | 30
  limit?: number
}

export interface GetSpecialistIdeasQuery {
  minEvaluations?: number
  minWinRatePercent?: number
  minSpecialists?: number
  limit?: number
}

export interface GetEarlyOpportunitiesQuery {
  windowDays?: 1 | 7 | 30
  minTraders?: number
  maxTraders?: number
  movementThresholdPercent?: number
  limit?: number
}

export interface GetCrowdFadeQuery {
  minAbsNet?: number
  limit?: number
}

export interface GetSmartMoneyQuery {
  minEvaluations?: number
  minWinRatePercent?: number
  minLeaderEvaluations?: number
  limit?: number
}

export interface ListThesesQuery {
  limit?: number
  state?: 'live' | 'ended'
  assetClass?: AssetClassFilter[]
  side?: ThesisSide[]
  status?: ThesisStatus[]
}

export interface ListAssetThesesQuery {
  limit?: number
  state?: 'live' | 'ended'
}

export interface GetThesisQuery {
  limit?: number
  cursor?: string
  backerLimit?: number
}

export interface ListWebhooksQuery {
  limit?: number
  cursor?: string
}

export interface ListWebhookDeliveriesQuery {
  status?: WebhookDeliveryStatus
  limit?: number
  cursor?: string
}

const MAX_200_FIELDS = new Set([
  'traderIds',
  'traderRefs',
  'assetIds',
  'assetRefs',
  'positionIds',
  'instrumentIds',
  'instrumentRefs',
])

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new Error('Aborted'))
      return
    }
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      cleanup()
      reject(signal?.reason ?? new Error('Aborted'))
    }
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function parseRetryAfterMs(
  headerValue: string | null,
  attempt: number,
  maxDelayMs: number,
): number | null {
  if (headerValue) {
    const trimmed = headerValue.trim()
    const seconds = Number(trimmed)
    if (Number.isFinite(seconds) && seconds >= 0) {
      const requestedMs = Math.round(seconds * 1_000)
      if (requestedMs > maxDelayMs) return null
      return Math.max(50, requestedMs)
    }
    const dateMs = Date.parse(trimmed)
    if (Number.isFinite(dateMs)) {
      const diff = dateMs - Date.now()
      if (diff > maxDelayMs) return null
      return Math.max(50, diff)
    }
  }
  const exponential = 400 * 2 ** attempt
  return Math.min(exponential, maxDelayMs)
}

function normalizeV2BaseUrl(rawBaseUrl: string): { origin: string; v2Prefix: string } {
  const parsed = new URL(rawBaseUrl)
  const cleanPath = parsed.pathname.replace(/\/+$/, '')
  const v2Prefix =
    cleanPath === '' || cleanPath === '/'
      ? '/v2'
      : cleanPath.endsWith('/v2')
        ? cleanPath
        : `${cleanPath}/v2`
  return { origin: parsed.origin, v2Prefix }
}

function validateAndSerializeQuery(
  params: Record<string, unknown>,
  allowedKeys: ReadonlySet<string>,
): URLSearchParams {
  const searchParams = new URLSearchParams()

  if (params.traderIds !== undefined && params.traderRefs !== undefined) {
    throw new CentaurValidationError('Cannot specify both traderIds and traderRefs.', 'traderIds')
  }
  if (params.assetIds !== undefined && params.assetRefs !== undefined) {
    throw new CentaurValidationError('Cannot specify both assetIds and assetRefs.', 'assetIds')
  }
  if (params.instrumentIds !== undefined && params.instrumentRefs !== undefined) {
    throw new CentaurValidationError(
      'Cannot specify both instrumentIds and instrumentRefs.',
      'instrumentIds',
    )
  }
  if (params.cursor !== undefined && params.since !== undefined) {
    throw new CentaurValidationError('Cannot combine cursor and since.', 'cursor')
  }
  if (
    params.window !== undefined &&
    (params.startTime !== undefined || params.endTime !== undefined)
  ) {
    throw new CentaurValidationError(
      'Cannot combine window with startTime or endTime.',
      'window',
    )
  }

  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue
    if (!allowedKeys.has(key)) {
      throw new CentaurValidationError(`Unknown Centaur v2 query parameter: ${key}`, key)
    }
    if (Array.isArray(value)) {
      if (value.length === 0) {
        throw new CentaurValidationError(`${key} must not be empty.`, key)
      }
      if (MAX_200_FIELDS.has(key) && value.length > MAX_ID_ARRAY_LENGTH) {
        throw new CentaurValidationError(
          `${key} exceeds maximum length of ${MAX_ID_ARRAY_LENGTH} items.`,
          key,
        )
      }
      searchParams.set(key, value.map((item) => String(item)).join(','))
    } else if (key === 'window' && typeof value === 'object' && value !== null) {
      searchParams.set(key, JSON.stringify(value))
    } else {
      searchParams.set(key, String(value))
    }
  }

  return searchParams
}

function assertPositiveInt(value: number, label: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new CentaurValidationError(`${label} must be a positive integer.`, label)
  }
}

export function createCentaurClient(options: CentaurClientOptions = {}) {
  const {
    apiKey,
    baseUrl = DEFAULT_CENTAUR_BASE_URL,
    timeoutMs = DEFAULT_CENTAUR_TIMEOUT_MS,
    maxRetries = 2,
    maxRetryDelayMs = 5_000,
    fetcher = fetch,
    sleep = defaultSleep,
  } = options

  const { origin, v2Prefix } = normalizeV2BaseUrl(baseUrl)

  function requireApiKey(): string {
    if (!apiKey || !apiKey.trim()) {
      throw new CentaurApiError(
        401,
        'UNAUTHORIZED',
        'Centaur API key is required for authenticated v2 endpoints.',
      )
    }
    return apiKey.trim()
  }

  async function request<T>(opts: {
    method: 'GET' | 'POST'
    path: string
    query?: Record<string, unknown>
    allowedQueryKeys?: ReadonlySet<string>
    body?: unknown
    auth?: boolean
    rootPath?: boolean
    signal?: AbortSignal
  }): Promise<T> {
    const {
      method,
      path,
      query,
      allowedQueryKeys,
      body,
      auth = true,
      rootPath = false,
      signal,
    } = opts

    const headers: Record<string, string> = {
      accept: 'application/json',
    }
    if (auth) {
      headers['x-api-key'] = requireApiKey()
    }
    if (body !== undefined) {
      headers['content-type'] = 'application/json'
    }

    const fullPath = rootPath
      ? path.startsWith('/')
        ? path
        : `/${path}`
      : `${v2Prefix}${path.startsWith('/') ? path : `/${path}`}`

    const url = new URL(fullPath, origin)
    if (query && allowedQueryKeys) {
      const sp = validateAndSerializeQuery(query, allowedQueryKeys)
      url.search = sp.toString()
    }

    const encodedBody = body !== undefined ? JSON.stringify(body) : undefined

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const timeout = AbortSignal.timeout(timeoutMs)
      const combinedSignal = signal ? AbortSignal.any([signal, timeout]) : timeout

      const response = await fetcher(url, {
        method,
        headers,
        body: encodedBody,
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
        signal: combinedSignal,
      })

      const parsed = await response.json().catch((err: unknown) => {
        if (err instanceof SyntaxError) return null
        throw err
      })

      const retryAfterHeader = response.headers.get('retry-after') ?? undefined

      if (response.status === 429 && attempt < maxRetries) {
        const delayMs = parseRetryAfterMs(retryAfterHeader ?? null, attempt, maxRetryDelayMs)
        if (delayMs !== null) {
          await sleep(delayMs, signal)
          continue
        }
      }

      if (!response.ok || parsed?.success !== true) {
        const code: string = parsed?.error?.code ?? `HTTP_${response.status}`
        const message: string =
          parsed?.error?.message ?? `Centaur returned HTTP ${response.status}.`
        const requestId: string | undefined =
          typeof parsed?.requestId === 'string' ? parsed.requestId : undefined
        const details: unknown = parsed?.error?.details
        throw new CentaurApiError(response.status, code, message, requestId, retryAfterHeader, details)
      }

      return parsed.data as T
    }

    throw new CentaurApiError(429, 'RATE_LIMITED', 'Centaur rate limit retry budget exhausted.')
  }

  return {
    baseUrl: `${origin}${v2Prefix}`,

    /** Public unauthenticated health check (`GET https://api.centaur.io/healthz`). */
    checkHealth: (signal?: AbortSignal) =>
      request<HealthResponseData>({
        method: 'GET',
        path: '/healthz',
        auth: false,
        rootPath: true,
        signal,
      }),

    listFeed: (query: ListFeedQuery = {}, signal?: AbortSignal) =>
      request<PageResponse<FeedItemV2>>({
        method: 'GET',
        path: '/feed',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'traderIds',
          'traderRefs',
          'assetIds',
          'assetRefs',
          'assetClass',
          'startTime',
          'endTime',
          'limit',
          'cursor',
          'since',
          'kinds',
        ]),
        signal,
      }),

    listEvents: (query: ListEventsQuery = {}, signal?: AbortSignal) =>
      request<PageResponse<Event>>({
        method: 'GET',
        path: '/events',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'traderIds',
          'traderRefs',
          'assetIds',
          'assetRefs',
          'directions',
          'types',
          'positionIds',
          'startTime',
          'endTime',
          'window',
          'limit',
          'cursor',
        ]),
        signal,
      }),

    listViews: (query: ListViewsQuery = {}, signal?: AbortSignal) =>
      request<PageResponse<TradeView>>({
        method: 'GET',
        path: '/views',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'traderIds',
          'traderRefs',
          'assetIds',
          'assetRefs',
          'directions',
          'startTime',
          'endTime',
          'limit',
          'cursor',
        ]),
        signal,
      }),

    listMessages: (query: ListMessagesQuery = {}, signal?: AbortSignal) =>
      request<PageResponse<Message>>({
        method: 'GET',
        path: '/messages',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'traderIds',
          'traderRefs',
          'ids',
          'sourcePlatforms',
          'startTime',
          'endTime',
          'limit',
          'cursor',
        ]),
        signal,
      }),

    listPositions: (query: ListPositionsQuery = {}, signal?: AbortSignal) =>
      request<PageResponse<Position>>({
        method: 'GET',
        path: '/positions',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'traderIds',
          'traderRefs',
          'assetIds',
          'assetRefs',
          'directions',
          'positionIds',
          'startTime',
          'endTime',
          'limit',
          'cursor',
        ]),
        signal,
      }),

    listOpenPositions: (query: ListOpenPositionsQuery = {}, signal?: AbortSignal) =>
      request<PageResponse<OpenPosition>>({
        method: 'GET',
        path: '/positions/open',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'traderIds',
          'traderRefs',
          'assetIds',
          'assetRefs',
          'directions',
          'limit',
          'cursor',
        ]),
        signal,
      }),

    queryPositions: async (body: PositionQueryRequest, signal?: AbortSignal) => {
      if (body.cohort?.traderIds && body.cohort.traderIds.length === 0) {
        throw new CentaurValidationError('cohort.traderIds must not be empty.', 'cohort.traderIds')
      }
      if (body.positions.assetIds && body.positions.assetIds.length === 0) {
        throw new CentaurValidationError('positions.assetIds must not be empty.', 'positions.assetIds')
      }
      if (body.positions.positionIds && body.positions.positionIds.length === 0) {
        throw new CentaurValidationError(
          'positions.positionIds must not be empty.',
          'positions.positionIds',
        )
      }
      if (body.measure?.id === 'current_return_pct' && body.positions.state !== 'open') {
        throw new CentaurValidationError(
          'current_return_pct measure requires positions.state to be "open".',
          'measure',
        )
      }
      return request<PositionQueryResponseData>({
        method: 'POST',
        path: '/positions/query',
        body,
        signal,
      })
    },

    listTraders: (query: ListTradersQuery = {}, signal?: AbortSignal) =>
      request<PageResponse<TraderDirectoryEntry>>({
        method: 'GET',
        path: '/traders',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'search',
          'traderIds',
          'traderRefs',
          'sourcePlatforms',
          'limit',
          'cursor',
        ]),
        signal,
      }),

    listAssets: (query: ListAssetsQuery = {}, signal?: AbortSignal) =>
      request<PageResponse<AssetDiscovery>>({
        method: 'GET',
        path: '/assets',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'assetClass',
          'search',
          'assetIds',
          'assetRefs',
          'traderIds',
          'traderRefs',
          'limit',
          'cursor',
        ]),
        signal,
      }),

    listInstruments: (query: ListInstrumentsQuery = {}, signal?: AbortSignal) =>
      request<PageResponse<Instrument>>({
        method: 'GET',
        path: '/instruments',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'search',
          'instrumentIds',
          'instrumentRefs',
          'assetIds',
          'assetRefs',
          'assetClass',
          'limit',
          'cursor',
        ]),
        signal,
      }),

    listTraderStats: async (query: ListTraderStatsQuery, signal?: AbortSignal) => {
      if (!query.traderIds && !query.traderRefs) {
        throw new CentaurValidationError(
          'listTraderStats requires traderIds or traderRefs.',
          'traderIds',
        )
      }
      return request<TraderStatsResponseData>({
        method: 'GET',
        path: '/traders/stats',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'traderIds',
          'traderRefs',
          'assetIds',
          'assetRefs',
          'sourcePlatforms',
          'direction',
          'startTime',
          'endTime',
        ]),
        signal,
      })
    },

    listAssetStats: async (query: ListAssetStatsQuery, signal?: AbortSignal) => {
      if (!query.assetIds && !query.assetRefs) {
        throw new CentaurValidationError(
          'listAssetStats requires assetIds or assetRefs.',
          'assetIds',
        )
      }
      return request<AssetStatsResponseData>({
        method: 'GET',
        path: '/assets/stats',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'assetIds',
          'assetRefs',
          'traderIds',
          'traderRefs',
          'direction',
          'startTime',
          'endTime',
        ]),
        signal,
      })
    },

    getAssetPositioning: async (query: GetAssetPositioningQuery | number, signal?: AbortSignal) => {
      const normalized: GetAssetPositioningQuery =
        typeof query === 'number' ? { assetIds: [query] } : query
      const count =
        (normalized.assetIds?.length ?? 0) + (normalized.assetRefs?.length ?? 0)
      if (count !== 1) {
        throw new CentaurValidationError(
          'getAssetPositioning requires exactly 1 assetId or assetRef.',
          'assetIds',
        )
      }
      return request<AssetPositioningResponseData>({
        method: 'GET',
        path: '/assets/positioning',
        query: normalized as Record<string, unknown>,
        allowedQueryKeys: new Set(['assetIds', 'assetRefs']),
        signal,
      })
    },

    listTraderRankings: (query: ListTraderRankingsQuery = {}, signal?: AbortSignal) =>
      request<TraderRankingsResponseData>({
        method: 'GET',
        path: '/traders/rankings',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'metric',
          'assetIds',
          'assetRefs',
          'direction',
          'timeBasedPerformanceWindow',
          'minPositions',
          'startTime',
          'endTime',
          'limit',
        ]),
        signal,
      }),

    rankTraderCohort: async (body: RankTraderCohortRequest, signal?: AbortSignal) => {
      if (body.cohort?.traderIds && body.cohort.traderIds.length === 0) {
        throw new CentaurValidationError('cohort.traderIds must not be empty.', 'cohort.traderIds')
      }
      return request<RankTraderCohortResponseData>({
        method: 'POST',
        path: '/traders/rankings/query',
        body,
        signal,
      })
    },

    compareTraderPerformance: async (body: CompareTraderPerformanceRequest, signal?: AbortSignal) => {
      if (!body.traderIds || body.traderIds.length === 0) {
        throw new CentaurValidationError('traderIds must contain 1-200 trader IDs.', 'traderIds')
      }
      if (body.traderIds.length > MAX_ID_ARRAY_LENGTH) {
        throw new CentaurValidationError(
          `traderIds exceeds max ${MAX_ID_ARRAY_LENGTH} items.`,
          'traderIds',
        )
      }
      if (!body.horizons || body.horizons.length === 0) {
        throw new CentaurValidationError('horizons must not be empty.', 'horizons')
      }
      if (!body.metrics || body.metrics.length === 0) {
        throw new CentaurValidationError('metrics must not be empty.', 'metrics')
      }
      return request<CompareTraderPerformanceResponseData>({
        method: 'POST',
        path: '/trader-performance/query',
        body,
        signal,
      })
    },

    getWorkflowDefinitions: (signal?: AbortSignal) =>
      request<WorkflowDefinitionsResponseData>({
        method: 'GET',
        path: '/definitions',
        signal,
      }),

    getTrendingSignals: (query: GetTrendingSignalsQuery = {}, signal?: AbortSignal) =>
      request<SignalTrending>({
        method: 'GET',
        path: '/signals/trending',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set(['windowDays', 'limit']),
        signal,
      }),

    getSpecialistIdeas: (query: GetSpecialistIdeasQuery = {}, signal?: AbortSignal) =>
      request<SignalSpecialistIdeas>({
        method: 'GET',
        path: '/signals/specialist-ideas',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'minEvaluations',
          'minWinRatePercent',
          'minSpecialists',
          'limit',
        ]),
        signal,
      }),

    getEarlyOpportunities: (query: GetEarlyOpportunitiesQuery = {}, signal?: AbortSignal) =>
      request<SignalEarlyOpportunities>({
        method: 'GET',
        path: '/signals/early-opportunities',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'windowDays',
          'minTraders',
          'maxTraders',
          'movementThresholdPercent',
          'limit',
        ]),
        signal,
      }),

    getCrowdFade: (query: GetCrowdFadeQuery = {}, signal?: AbortSignal) =>
      request<SignalCrowdFade>({
        method: 'GET',
        path: '/signals/crowd-fade',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set(['minAbsNet', 'limit']),
        signal,
      }),

    getSmartMoney: (query: GetSmartMoneyQuery = {}, signal?: AbortSignal) =>
      request<SignalSmartMoney>({
        method: 'GET',
        path: '/signals/smart-money',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set([
          'minEvaluations',
          'minWinRatePercent',
          'minLeaderEvaluations',
          'limit',
        ]),
        signal,
      }),

    getLeadersBook: (signal?: AbortSignal) =>
      request<SignalLeadersBook>({
        method: 'GET',
        path: '/signals/leaders-book',
        signal,
      }),

    listTheses: (query: ListThesesQuery = {}, signal?: AbortSignal) =>
      request<ThesisListResponseData>({
        method: 'GET',
        path: '/theses',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set(['limit', 'state', 'assetClass', 'side', 'status']),
        signal,
      }),

    listAssetTheses: async (
      assetId: number,
      query: ListAssetThesesQuery = {},
      signal?: AbortSignal,
    ) => {
      assertPositiveInt(assetId, 'assetId')
      return request<AssetThesesResponseData>({
        method: 'GET',
        path: `/assets/${assetId}/theses`,
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set(['limit', 'state']),
        signal,
      })
    },

    getThesis: async (thesisId: number, query: GetThesisQuery = {}, signal?: AbortSignal) => {
      assertPositiveInt(thesisId, 'thesisId')
      return request<ThesisDetail>({
        method: 'GET',
        path: `/theses/${thesisId}`,
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set(['limit', 'cursor', 'backerLimit']),
        signal,
      })
    },

    giveThesisFeedback: async (body: ThesisFeedbackRequest, signal?: AbortSignal) => {
      const hasThesis = body.thesisId !== undefined
      const hasAsset = body.assetId !== undefined
      if (hasThesis === hasAsset) {
        throw new CentaurValidationError(
          'giveThesisFeedback requires exactly one of thesisId or assetId (not both or neither).',
          'thesisId',
        )
      }
      if (body.comment && body.comment.length > 1_000) {
        throw new CentaurValidationError(
          'Thesis feedback comment must be at most 1,000 characters.',
          'comment',
        )
      }
      return request<ThesisFeedbackResponseData>({
        method: 'POST',
        path: '/thesis-feedback',
        body,
        signal,
      })
    },

    listWebhooks: (query: ListWebhooksQuery = {}, signal?: AbortSignal) =>
      request<WebhookEndpointsV2ResponseData>({
        method: 'GET',
        path: '/webhooks',
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set(['limit', 'cursor']),
        signal,
      }),

    createWebhook: async (body: WebhookEndpointV2Create, signal?: AbortSignal) => {
      if (!body.eventTypes || body.eventTypes.length === 0) {
        throw new CentaurValidationError(
          'createWebhook requires at least one eventType.',
          'eventTypes',
        )
      }
      return request<WebhookEndpointV2WithSecret>({
        method: 'POST',
        path: '/webhooks',
        body,
        signal,
      })
    },

    testWebhook: async (webhookId: string, signal?: AbortSignal) => {
      if (!webhookId.trim()) {
        throw new CentaurValidationError('webhookId is required.', 'webhookId')
      }
      return request<WebhookTestDelivery>({
        method: 'POST',
        path: `/webhooks/${encodeURIComponent(webhookId)}/test`,
        signal,
      })
    },

    listWebhookDeliveries: async (
      webhookId: string,
      query: ListWebhookDeliveriesQuery = {},
      signal?: AbortSignal,
    ) => {
      if (!webhookId.trim()) {
        throw new CentaurValidationError('webhookId is required.', 'webhookId')
      }
      return request<WebhookDeliveriesV2ResponseData>({
        method: 'GET',
        path: `/webhooks/${encodeURIComponent(webhookId)}/deliveries`,
        query: query as Record<string, unknown>,
        allowedQueryKeys: new Set(['status', 'limit', 'cursor']),
        signal,
      })
    },
  }
}

export type CentaurClient = ReturnType<typeof createCentaurClient>
