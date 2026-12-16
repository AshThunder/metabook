import { NextResponse } from 'next/server'
import { CentaurApiError, CentaurValidationError, type CentaurDataMode } from '@metabook/centaur-client'
import type { MetabookConfig } from '@metabook/quant-engine'
import { computeMetabookPayload } from '@/lib/metabook-service'
import type { MetabookRequestPayload } from '@/lib/types'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

function parseBoolParam(v: string | null): boolean | undefined {
  if (v === null) return undefined
  if (v === 'true' || v === '1') return true
  if (v === 'false' || v === '0') return false
  return undefined
}

function parseNumParam(v: string | null): number | undefined {
  if (v === null || !v.trim()) return undefined
  const n = Number(v)
  return Number.isFinite(n) ? n : undefined
}

function parseTraderIdsParam(v: string | null): number[] | undefined {
  if (!v || !v.trim()) return undefined
  const ids = v
    .split(',')
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n > 0)
  return ids.length > 0 ? ids : undefined
}

function handleRouteError(err: unknown, requestedMode: string) {
  // STRICT HONESTY RULE: Never silently fall back to replay when Live mode fails!
  if (err instanceof CentaurApiError) {
    return NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          status: err.status,
          requestId: err.requestId ?? null,
          mode: requestedMode,
        },
      },
      {
        status: err.status >= 400 && err.status < 600 ? err.status : 502,
        headers: { 'cache-control': 'no-store' },
      },
    )
  }

  if (err instanceof CentaurValidationError) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: err.message,
          mode: requestedMode,
        },
      },
      { status: 400, headers: { 'cache-control': 'no-store' } },
    )
  }

  return NextResponse.json(
    {
      error: {
        code: 'METABOOK_EXECUTION_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected server error.',
        mode: requestedMode,
      },
    },
    { status: 500, headers: { 'cache-control': 'no-store' } },
  )
}

export async function GET(req: Request) {
  const url = new URL(req.url)
  const sp = url.searchParams

  const rawMode = sp.get('mode')?.toLowerCase()
  const mode: CentaurDataMode | 'auto' =
    rawMode === 'live' || rawMode === 'replay' ? rawMode : 'auto'

  // Ephemeral BYOK header is read in memory only — never logged, persisted, or returned.
  const byokApiKey = req.headers.get('x-centaur-api-key')?.trim() || undefined

  const config: Partial<MetabookConfig> = {}
  const targetVolPct = parseNumParam(sp.get('targetVolPct'))
  if (targetVolPct !== undefined) config.targetVolPct = targetVolPct
  const superteamSize = parseNumParam(sp.get('superteamSize'))
  if (superteamSize !== undefined) config.superteamSize = superteamSize
  const entryLagHours = parseNumParam(sp.get('entryLagHours'))
  if (entryLagHours !== undefined) config.entryLagHours = entryLagHours
  const slippageBps = parseNumParam(sp.get('slippageBps'))
  if (slippageBps !== undefined) config.slippageBps = slippageBps
  const fundingBpsPerDay = parseNumParam(sp.get('fundingBpsPerDay'))
  if (fundingBpsPerDay !== undefined) config.fundingBpsPerDay = fundingBpsPerDay
  const factorHedgeEnabled = parseBoolParam(sp.get('factorHedgeEnabled'))
  if (factorHedgeEnabled !== undefined) config.factorHedgeEnabled = factorHedgeEnabled
  const invertContrarians = parseBoolParam(sp.get('invertContrarians'))
  if (invertContrarians !== undefined) config.invertContrarians = invertContrarians
  const filterDomainTourists = parseBoolParam(sp.get('filterDomainTourists'))
  if (filterDomainTourists !== undefined) config.filterDomainTourists = filterDomainTourists
  const excludeRetrospective = parseBoolParam(sp.get('excludeRetrospective'))
  if (excludeRetrospective !== undefined) config.excludeRetrospective = excludeRetrospective
  const customTraderIds = parseTraderIdsParam(sp.get('traders'))
  if (customTraderIds) config.customTraderIds = customTraderIds

  const portfolioUsd = parseNumParam(sp.get('portfolioUsd'))

  try {
    const payload = await computeMetabookPayload({
      mode,
      byokApiKey,
      config,
      portfolioUsd,
    })

    const isEdgeCacheable = !byokApiKey && mode !== 'live'
    return NextResponse.json(payload, {
      headers: {
        'cache-control': isEdgeCacheable
          ? 'public, s-maxage=120, stale-while-revalidate=600'
          : 'no-store, max-age=0',
      },
    })
  } catch (err: unknown) {
    return handleRouteError(err, mode)
  }
}

export async function POST(req: Request) {
  let body: MetabookRequestPayload = {}
  try {
    const raw = await req.text()
    if (raw.trim()) {
      body = JSON.parse(raw) as MetabookRequestPayload
    }
  } catch {
    return NextResponse.json(
      { error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } },
      { status: 400 },
    )
  }

  const mode: CentaurDataMode | 'auto' =
    body.mode === 'live' || body.mode === 'replay' ? body.mode : 'auto'

  // Ephemeral BYOK header ONLY (never accepted in persistent storage, never echoed back).
  const byokApiKey = req.headers.get('x-centaur-api-key')?.trim() || undefined

  try {
    const payload = await computeMetabookPayload({
      mode,
      byokApiKey,
      config: body.config,
      portfolioUsd: body.portfolioUsd,
    })

    return NextResponse.json(payload, {
      headers: { 'cache-control': 'no-store, max-age=0' },
    })
  } catch (err: unknown) {
    return handleRouteError(err, mode)
  }
}
