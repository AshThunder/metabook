import type { MetabookConfig } from '@metabook/quant-engine'
import { computeAutoResilientMetabookPayload } from '@/lib/metabook-service'
import { TerminalApp } from '@/components/TerminalApp'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

interface HomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const sp = await searchParams
  const initialConfig: Partial<MetabookConfig> = {}

  const rawTraders = typeof sp.traders === 'string' ? sp.traders : undefined
  if (rawTraders) {
    const ids = rawTraders
      .split(',')
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isInteger(n) && n > 0)
    if (ids.length > 0) {
      initialConfig.customTraderIds = ids
    }
  }

  const rawHedge = typeof sp.factorHedge === 'string' ? sp.factorHedge : undefined
  if (rawHedge === '1' || rawHedge === 'true') initialConfig.factorHedgeEnabled = true
  if (rawHedge === '0' || rawHedge === 'false') initialConfig.factorHedgeEnabled = false

  // Resilient auto server render: loads Live Centaur when CENTAUR_API_KEY is set,
  // and transparently degrades to Demo + Live Prices with an explicit notice on upstream 429/5xx.
  const initialData = await computeAutoResilientMetabookPayload({
    config: initialConfig,
    includeHyperliquid: true,
  })

  return <TerminalApp initialData={initialData} initialConfig={initialConfig} />
}
