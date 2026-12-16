import { computeAutoResilientMetabookPayload } from '@/lib/metabook-service'
import { TerminalApp } from '@/components/TerminalApp'

export const revalidate = 120
export const maxDuration = 60

export default async function HomePage() {
  // ISR Edge-cached server render (revalidates every 120s, served in <150ms from Vercel Edge).
  // Loads Live Centaur when CENTAUR_API_KEY is set, and transparently degrades to Demo + Live Prices on 429/5xx.
  const initialData = await computeAutoResilientMetabookPayload({
    includeHyperliquid: true,
  })

  return <TerminalApp initialData={initialData} />
}
