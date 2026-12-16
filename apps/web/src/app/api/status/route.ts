import { NextResponse } from 'next/server'
import {
  DEFAULT_CENTAUR_BASE_URL,
  X402_ENDPOINTS,
  X402_NETWORK,
  createCentaurClient,
  fetchMetaAndAssetCtxs,
} from '@metabook/centaur-client'

export const dynamic = 'force-dynamic'

export async function GET() {
  const checkedAt = new Date().toISOString()
  const baseUrl = process.env.CENTAUR_API_BASE_URL?.trim() || DEFAULT_CENTAUR_BASE_URL
  const serverApiKeyConfigured = Boolean(process.env.CENTAUR_API_KEY?.trim())
  const webhookSecretConfigured = Boolean(process.env.CENTAUR_WEBHOOK_SECRET?.trim())
  const webhookPreviousSecretConfigured = Boolean(
    process.env.CENTAUR_WEBHOOK_PREVIOUS_SECRET?.trim(),
  )

  const centaurClient = createCentaurClient({ baseUrl, timeoutMs: 6_000, maxRetries: 0 })

  const [centaurHealth, hlHealth] = await Promise.all([
    (async () => {
      const t0 = performance.now()
      try {
        const res = await centaurClient.checkHealth()
        return {
          reachable: res.status === 'ok',
          status: res.status,
          latencyMs: Math.round(performance.now() - t0),
          baseUrl,
          error: null as string | null,
        }
      } catch (err: unknown) {
        return {
          reachable: false,
          status: 'unreachable',
          latencyMs: Math.round(performance.now() - t0),
          baseUrl,
          error: err instanceof Error ? err.message : String(err),
        }
      }
    })(),
    (async () => {
      const t0 = performance.now()
      try {
        const meta = await fetchMetaAndAssetCtxs({ timeoutMs: 6_000 })
        const coins = Object.keys(meta.markets)
        const btc = meta.markets['BTC']
        return {
          reachable: coins.length > 0,
          latencyMs: Math.round(performance.now() - t0),
          coinCount: coins.length,
          syncedAt: meta.syncedAt,
          btcMarkPx: btc?.markPx ?? null,
          btcFundingAnnualizedPct: btc?.fundingAnnualizedPct ?? null,
          error: null as string | null,
        }
      } catch (err: unknown) {
        return {
          reachable: false,
          latencyMs: Math.round(performance.now() - t0),
          coinCount: 0,
          syncedAt: null as string | null,
          btcMarkPx: null as number | null,
          btcFundingAnnualizedPct: null as number | null,
          error: err instanceof Error ? err.message : String(err),
        }
      }
    })(),
  ])

  return NextResponse.json(
    {
      service: 'metabook-web',
      poweredBy: 'Centaur',
      serverTimeUtc: checkedAt,
      serverApiKeyConfigured,
      centaur: centaurHealth,
      hyperliquid: hlHealth,
      x402: {
        endpointCount: X402_ENDPOINTS.length,
        network: X402_NETWORK,
      },
      webhooks: {
        secretConfigured: webhookSecretConfigured,
        previousSecretConfigured: webhookPreviousSecretConfigured,
        simulationSupported: true,
      },
    },
    {
      headers: {
        'cache-control': 'no-store, max-age=0',
      },
    },
  )
}
