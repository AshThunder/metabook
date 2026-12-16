import { describe, expect, it, vi } from 'vitest'
import {
  CentaurApiError,
  CentaurValidationError,
  createCentaurClient,
} from '../src/client.js'

function mockJsonResponse(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  })
}

describe('Centaur REST API v2 client', () => {
  it('calls root /healthz without x-api-key even when baseUrl includes /v2', async () => {
    const fetcher = vi.fn(async () =>
      mockJsonResponse({ success: true, data: { status: 'ok' }, requestId: 'req-1' }),
    )
    const client = createCentaurClient({
      baseUrl: 'https://api.centaur.io/v2',
      fetcher: fetcher as unknown as typeof fetch,
    })

    const health = await client.checkHealth()
    expect(health).toEqual({ status: 'ok' })
    expect(fetcher).toHaveBeenCalledTimes(1)

    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit]
    expect(url.toString()).toBe('https://api.centaur.io/healthz')
    expect((init.headers as Record<string, string>)['x-api-key']).toBeUndefined()
  })

  it('enforces strict v2 validation (no empty arrays, unknown params, or conflicting filters)', async () => {
    const fetcher = vi.fn()
    const client = createCentaurClient({
      apiKey: 'ck_test_123',
      fetcher: fetcher as unknown as typeof fetch,
    })

    await expect(client.listFeed({ assetClass: [] })).rejects.toThrow(CentaurValidationError)
    await expect(
      client.listFeed({ traderIds: [1], traderRefs: ['foo'] }),
    ).rejects.toThrow(CentaurValidationError)
    await expect(
      client.listFeed({ cursor: 'abc', since: 'def' }),
    ).rejects.toThrow(CentaurValidationError)
    await expect(
      client.listEvents({
        window: { gte: '2026-12-01T00:00:00Z', lt: '2026-12-10T00:00:00Z' },
        startTime: '2026-12-01T00:00:00Z',
      }),
    ).rejects.toThrow(CentaurValidationError)
    await expect(
      client.listFeed({ unknownParam: 'nope' } as unknown as Parameters<typeof client.listFeed>[0]),
    ).rejects.toThrow(CentaurValidationError)
    await expect(
      client.listPositions({ positionIds: Array.from({ length: 201 }, (_, i) => i + 1) }),
    ).rejects.toThrow(CentaurValidationError)
    await expect(
      client.queryPositions({
        positions: { state: 'closed' },
        measure: { id: 'current_return_pct' },
        result: { kind: 'count' },
      }),
    ).rejects.toThrow(CentaurValidationError)
    await expect(
      client.giveThesisFeedback({ thesisId: 1, assetId: 2, rating: 'up' }),
    ).rejects.toThrow(CentaurValidationError)
    await expect(
      client.giveThesisFeedback({ rating: 'up' }),
    ).rejects.toThrow(CentaurValidationError)
    await expect(
      client.giveThesisFeedback({ thesisId: 1, rating: 'down', comment: 'x'.repeat(1_001) }),
    ).rejects.toThrow(CentaurValidationError)
    await expect(
      client.getAssetPositioning({ assetIds: [101, 102] }),
    ).rejects.toThrow(CentaurValidationError)

    expect(fetcher).not.toHaveBeenCalled()
  })

  it('serializes comma-separated arrays, half-open window JSON, and POST bodies accurately', async () => {
    const calls: Array<{ url: string; method: string; body?: string; apiKey?: string }> = []
    const fetcher = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      calls.push({
        url: String(url),
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? init.body : undefined,
        apiKey: (init?.headers as Record<string, string>)?.['x-api-key'],
      })
      return mockJsonResponse({
        success: true,
        data: { results: [], meta: { hasMore: false, nextCursor: null, serverTime: '2026-12-16T12:00:00Z' } },
        requestId: 'req-ok',
      })
    })

    const client = createCentaurClient({
      apiKey: 'ck_live_secret',
      baseUrl: 'https://api.centaur.io',
      fetcher: fetcher as unknown as typeof fetch,
    })

    await client.listFeed({ assetClass: ['crypto', 'stocks'], kinds: ['trade', 'view'], limit: 25 })
    await client.listEvents({
      window: { gte: '2026-12-01T00:00:00Z', lt: '2026-12-16T00:00:00Z' },
      types: ['open', 'close'],
    })
    await client.compareTraderPerformance({
      traderIds: [201, 202],
      horizons: ['1D', '7D', '30D'],
      metrics: ['mean_return_pct', 'return_mean_over_sample_sd'],
    })

    expect(calls[0].url).toBe(
      'https://api.centaur.io/v2/feed?assetClass=crypto%2Cstocks&kinds=trade%2Cview&limit=25',
    )
    expect(calls[0].apiKey).toBe('ck_live_secret')
    expect(calls[1].url).toContain('/v2/events?')
    expect(calls[1].url).toContain('types=open%2Cclose')
    expect(calls[2].url).toBe('https://api.centaur.io/v2/trader-performance/query')
    expect(calls[2].method).toBe('POST')
    expect(JSON.parse(calls[2].body!)).toEqual({
      traderIds: [201, 202],
      horizons: ['1D', '7D', '30D'],
      metrics: ['mean_return_pct', 'return_mean_over_sample_sd'],
    })
  })

  it('exposes typed 422 AMBIGUOUS_IDENTIFIER details on CentaurApiError', async () => {
    const fetcher = vi.fn(async () =>
      mockJsonResponse(
        {
          success: false,
          error: {
            code: 'AMBIGUOUS_IDENTIFIER',
            message: 'assetRefs "SOL" matched multiple assets.',
            details: {
              entity: 'asset',
              ref: 'SOL',
              candidates: [
                { id: 103, name: 'Solana', slug: 'solana', assetClass: 'crypto' },
                { id: 999, name: 'Emeren Group', slug: 'sol-nyse', assetClass: 'stocks' },
              ],
            },
          },
          requestId: 'req-ambig',
        },
        { status: 422 },
      ),
    )

    const client = createCentaurClient({
      apiKey: 'ck_test',
      fetcher: fetcher as unknown as typeof fetch,
    })

    try {
      await client.listAssets({ assetRefs: ['SOL'] })
      expect.fail('Expected CentaurApiError')
    } catch (err) {
      expect(err).toBeInstanceOf(CentaurApiError)
      const apiErr = err as CentaurApiError
      expect(apiErr.status).toBe(422)
      expect(apiErr.code).toBe('AMBIGUOUS_IDENTIFIER')
      expect(apiErr.requestId).toBe('req-ambig')
      expect(apiErr.isAmbiguousIdentifier()).toBe(true)
      expect(apiErr.getAmbiguousDetails()?.candidates).toHaveLength(2)
    }
  })

  it('retries 429 RATE_LIMITED honoring Retry-After and succeeds cleanly', async () => {
    let attempts = 0
    const sleptMs: number[] = []
    const fetcher = vi.fn(async () => {
      attempts++
      if (attempts === 1) {
        return mockJsonResponse(
          {
            success: false,
            error: { code: 'RATE_LIMITED', message: 'Quota exceeded' },
            requestId: 'req-429',
          },
          { status: 429, headers: { 'retry-after': '2' } },
        )
      }
      return mockJsonResponse({
        success: true,
        data: { theses: [] },
        requestId: 'req-200',
      })
    })

    const client = createCentaurClient({
      apiKey: 'ck_test',
      maxRetries: 2,
      fetcher: fetcher as unknown as typeof fetch,
      sleep: async (ms) => {
        sleptMs.push(ms)
      },
    })

    const res = await client.listTheses({ state: 'live' })
    expect(res).toEqual({ theses: [] })
    expect(attempts).toBe(2)
    expect(sleptMs).toEqual([2000])
  })

  it('covers all signal, thesis, and webhook management paths cleanly', async () => {
    const visited: string[] = []
    const fetcher = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      visited.push(`${init?.method ?? 'GET'} ${new URL(String(url)).pathname}`)
      return mockJsonResponse({ success: true, data: {}, requestId: 'req-all' })
    })

    const client = createCentaurClient({
      apiKey: 'ck_partner',
      fetcher: fetcher as unknown as typeof fetch,
    })

    await client.getTrendingSignals({ windowDays: 7 })
    await client.getSpecialistIdeas()
    await client.getEarlyOpportunities({ windowDays: 7 })
    await client.getCrowdFade({ minAbsNet: 7 })
    await client.getSmartMoney()
    await client.getLeadersBook()
    await client.listAssetTheses(101)
    await client.getThesis(801, { backerLimit: 10 })
    await client.giveThesisFeedback({ thesisId: 801, rating: 'up' })
    await client.listWebhooks()
    await client.createWebhook({ url: 'https://example.com/hook', eventTypes: ['trade_event.created'] })
    await client.testWebhook('wh_123')
    await client.listWebhookDeliveries('wh_123', { status: 'SUCCEEDED' })
    await client.getWorkflowDefinitions()

    expect(visited).toEqual([
      'GET /v2/signals/trending',
      'GET /v2/signals/specialist-ideas',
      'GET /v2/signals/early-opportunities',
      'GET /v2/signals/crowd-fade',
      'GET /v2/signals/smart-money',
      'GET /v2/signals/leaders-book',
      'GET /v2/assets/101/theses',
      'GET /v2/theses/801',
      'POST /v2/thesis-feedback',
      'GET /v2/webhooks',
      'POST /v2/webhooks',
      'POST /v2/webhooks/wh_123/test',
      'GET /v2/webhooks/wh_123/deliveries',
      'GET /v2/definitions',
    ])
  })

  it('covers directory, positions, rankings, cohort, and messages endpoints with exact paths', async () => {
    const visited: string[] = []
    const fetcher = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      visited.push(`${init?.method ?? 'GET'} ${new URL(String(url)).pathname}`)
      return mockJsonResponse({ success: true, data: { results: [], rows: [] }, requestId: 'req-dir' })
    })

    const client = createCentaurClient({
      apiKey: 'ck_test',
      fetcher: fetcher as unknown as typeof fetch,
    })

    await client.listTraders({ search: 'kestrel', sourcePlatforms: ['X'] })
    await client.listAssets({ assetClass: ['crypto'] })
    await client.listInstruments({ assetRefs: ['BTC'] })
    await client.listMessages({ sourcePlatforms: ['TELEGRAM'] })
    await client.listViews({ directions: ['long'] })
    await client.listPositions({ directions: ['short'] })
    await client.listOpenPositions({ assetIds: [101] })
    await client.queryPositions({ positions: { state: 'open' }, result: { kind: 'count' } })
    await client.listTraderStats({ traderIds: [201] })
    await client.listAssetStats({ assetIds: [101] })
    await client.getAssetPositioning(101)
    await client.listTraderRankings({ metric: 'sharpe_ratio', timeBasedPerformanceWindow: '30D' })
    await client.rankTraderCohort({ metric: { id: 'win_rate_pct', horizon: '30D' }, limit: 10 })

    expect(visited).toEqual([
      'GET /v2/traders',
      'GET /v2/assets',
      'GET /v2/instruments',
      'GET /v2/messages',
      'GET /v2/views',
      'GET /v2/positions',
      'GET /v2/positions/open',
      'POST /v2/positions/query',
      'GET /v2/traders/stats',
      'GET /v2/assets/stats',
      'GET /v2/assets/positioning',
      'GET /v2/traders/rankings',
      'POST /v2/traders/rankings/query',
    ])
  })

  it('throws 401 UNAUTHORIZED when authenticated endpoint is called without an API key', async () => {
    const client = createCentaurClient({ apiKey: '' })
    await expect(client.listTraders()).rejects.toThrow(CentaurApiError)
  })

  it('exhausts 429 retry budget cleanly and surfaces CentaurApiError with isRateLimited()', async () => {
    const fetcher = vi.fn(async () =>
      mockJsonResponse(
        { success: false, error: { code: 'RATE_LIMITED', message: 'Still limited' }, requestId: 'r-lim' },
        { status: 429, headers: { 'retry-after': '0' } },
      ),
    )

    const client = createCentaurClient({
      apiKey: 'ck_test',
      maxRetries: 1,
      fetcher: fetcher as unknown as typeof fetch,
      sleep: async () => {},
    })

    try {
      await client.listAssets()
      expect.fail('Expected rate limit error')
    } catch (err) {
      expect(err).toBeInstanceOf(CentaurApiError)
      const apiErr = err as CentaurApiError
      expect(apiErr.isRateLimited()).toBe(true)
      expect(apiErr.isAuthError()).toBe(false)
      expect(fetcher).toHaveBeenCalledTimes(2)
    }
  })

  it('validates required args on listTraderStats, listAssetStats, compareTraderPerformance, and webhooks', async () => {
    const client = createCentaurClient({ apiKey: 'ck_test', fetcher: vi.fn() as unknown as typeof fetch })
    await expect(client.listTraderStats({})).rejects.toThrow(CentaurValidationError)
    await expect(client.listAssetStats({})).rejects.toThrow(CentaurValidationError)
    await expect(
      client.compareTraderPerformance({ traderIds: [], horizons: ['30D'], metrics: ['mean_return_pct'] }),
    ).rejects.toThrow(CentaurValidationError)
    await expect(
      client.createWebhook({ url: 'https://example.com/hook', eventTypes: [] }),
    ).rejects.toThrow(CentaurValidationError)
    await expect(client.listAssetTheses(0)).rejects.toThrow(CentaurValidationError)
    await expect(client.getThesis(-5)).rejects.toThrow(CentaurValidationError)
  })
})
