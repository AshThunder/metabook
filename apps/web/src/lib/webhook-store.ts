import { randomBytes, randomUUID } from 'node:crypto'
import {
  WebhookEventDeduplicator,
  loadMetabookDataset,
  sanitizeSourceText,
  signWebhookPayload,
  verifyCentaurWebhookSignature,
  type MetabookDataset,
  type WebhookEnvelope,
  type WebhookV2EventType,
} from '@metabook/centaur-client'
import { runMetabookAnalysis } from '@metabook/quant-engine'

export interface PortfolioWeightDelta {
  symbol: string
  assetClass: string
  beforeWeight: number
  afterWeight: number
  deltaWeight: number
  directionAfter: 'long' | 'short' | 'flat'
  reason: string
}

export interface VerifiedWebhookFeedEntry {
  eventId: string
  eventType: WebhookV2EventType
  sequence: number | null
  occurredAt: string
  receivedAt: string
  simulated: boolean
  duplicate: boolean
  signatureHeaderPreview: string
  verifiedTimestamp: number
  matchedSecret: 'current' | 'previous' | 'demo_ephemeral'
  headline: string
  detail: string
  portfolioDeltas: PortfolioWeightDelta[]
}

const MAX_RING_ENTRIES = 30
const deduplicator = new WebhookEventDeduplicator({ maxEntries: 5_000 })
const eventRing: VerifiedWebhookFeedEntry[] = []

// Ephemeral per-process demo secret strictly for `?simulate=1` self-signed verification.
const EPHEMERAL_DEMO_SECRET = `whsec_metabook_sim_${randomBytes(18).toString('hex')}`
let simSequenceCounter = 4100

export function getWebhookFeedSnapshot(): {
  events: VerifiedWebhookFeedEntry[]
  deduplicatorSize: number
  secretConfigured: boolean
  previousSecretConfigured: boolean
} {
  return {
    events: [...eventRing],
    deduplicatorSize: deduplicator.size,
    secretConfigured: Boolean(process.env.CENTAUR_WEBHOOK_SECRET?.trim()),
    previousSecretConfigured: Boolean(process.env.CENTAUR_WEBHOOK_PREVIOUS_SECRET?.trim()),
  }
}

export function pushWebhookFeedEntry(entry: VerifiedWebhookFeedEntry): void {
  eventRing.unshift(entry)
  if (eventRing.length > MAX_RING_ENTRIES) {
    eventRing.length = MAX_RING_ENTRIES
  }
}

export function isDuplicateWebhookEvent(eventId: string): boolean {
  return deduplicator.isDuplicateAndRecord(eventId)
}

export function getDemoSimulationSecret(): string {
  return EPHEMERAL_DEMO_SECRET
}

export function computeWebhookRebalanceDeltas(
  dataset: MetabookDataset,
  eventType: WebhookV2EventType,
  eventData: Record<string, unknown>,
): { headline: string; detail: string; deltas: PortfolioWeightDelta[] } {
  const baseline = runMetabookAnalysis(dataset)
  const mutated: MetabookDataset = structuredClone(dataset)

  const superteamFirst = baseline.superteam.activePod.members[0]
  const superteamSecond = baseline.superteam.activePod.members[1]
  const anchorTime = new Date().toISOString()

  let headline = `Processed ${eventType}`
  let detail = 'Verified HMAC-SHA256 delivery and recomputed Black-Litterman target weights.'
  let deltaReason = `Triggered by ${eventType}`

  if (eventType === 'trade_event.created') {
    const requestedSymbol =
      typeof eventData.assetSymbol === 'string' ? eventData.assetSymbol.toUpperCase() : 'SOL'
    const targetAsset =
      mutated.assets.find((a) => a.symbol.toUpperCase() === requestedSymbol) ??
      mutated.assets.find((a) => a.symbol === 'SOL') ??
      mutated.assets[0]
    const traderId =
      typeof eventData.traderId === 'number'
        ? eventData.traderId
        : (superteamFirst?.traderId ?? mutated.traders[0]?.id ?? 201)
    const traderName =
      mutated.traders.find((t) => t.id === traderId)?.name ??
      superteamFirst?.name ??
      'Superteam Lead'
    const direction = eventData.direction === 'short' ? 'short' : 'long'
    const price =
      typeof eventData.price === 'number'
        ? eventData.price
        : (mutated.hyperliquid.markets[targetAsset?.symbol ?? '']?.markPx ??
          mutated.priceSeries[targetAsset?.id ?? 0]?.points.at(-1)?.close ??
          185)

    if (targetAsset) {
      const nextPosId = 900_000 + simSequenceCounter
      mutated.openPositions.push({
        id: nextPosId,
        direction,
        openAt: anchorTime,
        openPrice: price,
        openPriceStatus: 'final',
        openPriceQuotedAt: anchorTime,
        openPriceInstrumentId: targetAsset.matchedInstrumentId,
        quoteSymbol: 'USDC',
        currentPrice: price,
        currentReturnPercentage: 0,
        traderId,
        assetId: targetAsset.id,
      })
      if (superteamSecond) {
        mutated.openPositions.push({
          id: nextPosId + 1,
          direction,
          openAt: anchorTime,
          openPrice: price,
          openPriceStatus: 'final',
          openPriceQuotedAt: anchorTime,
          openPriceInstrumentId: targetAsset.matchedInstrumentId,
          quoteSymbol: 'USDC',
          currentPrice: price,
          currentReturnPercentage: 0,
          traderId: superteamSecond.traderId,
          assetId: targetAsset.id,
        })
      }
      headline = `${traderName} opened ${direction.toUpperCase()} ${targetAsset.symbol} @ $${price.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
      detail = `Live Centaur trade_event.created ingested -> recalculated Superteam Black-Litterman posterior & factor hedge.`
      deltaReason = `New Superteam ${direction.toUpperCase()} signal on ${targetAsset.symbol}`
    }
  } else if (eventType === 'thesis.ended') {
    const targetThesis =
      mutated.theses.find((t) => t.status === 'active' && t.side === 'long') ?? mutated.theses[0]
    const targetAsset = targetThesis
      ? mutated.assets.find((a) => a.id === targetThesis.assetId)
      : mutated.assets[0]
    const reason = typeof eventData.reason === 'string' ? eventData.reason : 'invalidated'

    if (targetThesis && targetAsset) {
      targetThesis.status = 'invalidated'
      // Remove open positions aligned with the invalidated thesis side to reflect stop-out
      mutated.openPositions = mutated.openPositions.filter(
        (p) => !(p.assetId === targetAsset.id && p.direction === targetThesis.side),
      )
      headline = `Thesis #${targetThesis.id} (${targetAsset.symbol}) ${reason.toUpperCase()}: wrongIf trigger breached`
      detail = `Sanitized trigger "${sanitizeSourceText(targetThesis.wrongIf ?? targetThesis.title).slice(0, 110)}" — auto-flattening exposed thesis weight and rebalancing factor hedge.`
      deltaReason = `Thesis #${targetThesis.id} ${reason} stop-out`
    }
  } else if (eventType === 'positioning.smart_money.updated') {
    const targetRow = mutated.signals.smartMoney.results[0]
    const targetAsset = targetRow
      ? mutated.assets.find((a) => a.id === targetRow.assetId)
      : mutated.assets.find((a) => a.symbol === 'ETH') ?? mutated.assets[0]

    if (targetRow && targetAsset) {
      const nextDir = targetRow.smart.direction === 'long' ? 'short' : 'long'
      targetRow.smart.direction = nextDir
      targetRow.gap = Math.min(95, (targetRow.gap ?? 42) + 24)
      // Shift smart-money crowding profile by adding opposing conviction from Superteam
      for (const member of baseline.superteam.activePod.members.slice(0, 2)) {
        mutated.openPositions.push({
          id: 950_000 + simSequenceCounter + member.traderId,
          direction: nextDir,
          openAt: anchorTime,
          openPrice:
            mutated.priceSeries[targetAsset.id]?.points.at(-1)?.close ?? 3200,
          openPriceStatus: 'final',
          openPriceQuotedAt: anchorTime,
          openPriceInstrumentId: targetAsset.matchedInstrumentId,
          quoteSymbol: 'USDC',
          currentPrice:
            mutated.priceSeries[targetAsset.id]?.points.at(-1)?.close ?? 3200,
          currentReturnPercentage: 0,
          traderId: member.traderId,
          assetId: targetAsset.id,
        })
      }
      headline = `Smart-Money Divergence Spike on ${targetAsset.symbol} (${targetRow.gap.toFixed(0)}pp gap -> ${nextDir.toUpperCase()})`
      detail = `Centaur positioning.smart_money.updated shifted crowding gate gamma & Black-Litterman target weights.`
      deltaReason = `Smart-money divergence update (${targetAsset.symbol})`
    }
  }

  const updated = runMetabookAnalysis(mutated)

  const beforeMap = new Map<string, { weight: number; assetClass: string }>()
  for (const leg of baseline.portfolio.legs) {
    beforeMap.set(leg.symbol, { weight: leg.weight, assetClass: leg.assetClass })
  }
  const afterMap = new Map<string, { weight: number; assetClass: string }>()
  for (const leg of updated.portfolio.legs) {
    afterMap.set(leg.symbol, { weight: leg.weight, assetClass: leg.assetClass })
  }

  const allSymbols = new Set([...beforeMap.keys(), ...afterMap.keys()])
  const deltas: PortfolioWeightDelta[] = []
  for (const symbol of allSymbols) {
    const b = beforeMap.get(symbol)
    const a = afterMap.get(symbol)
    const beforeWeight = b?.weight ?? 0
    const afterWeight = a?.weight ?? 0
    const deltaWeight = Number((afterWeight - beforeWeight).toFixed(4))
    if (Math.abs(deltaWeight) >= 0.0025) {
      deltas.push({
        symbol,
        assetClass: a?.assetClass ?? b?.assetClass ?? 'crypto',
        beforeWeight,
        afterWeight,
        deltaWeight,
        directionAfter: afterWeight > 0.001 ? 'long' : afterWeight < -0.001 ? 'short' : 'flat',
        reason: deltaReason,
      })
    }
  }

  deltas.sort((x, y) => Math.abs(y.deltaWeight) - Math.abs(x.deltaWeight))

  return {
    headline,
    detail,
    deltas: deltas.slice(0, 6),
  }
}

export async function runSignedWebhookSimulation(
  requestedEventType?: string,
): Promise<VerifiedWebhookFeedEntry> {
  const allowed: WebhookV2EventType[] = [
    'trade_event.created',
    'thesis.ended',
    'positioning.smart_money.updated',
  ]
  const eventType: WebhookV2EventType = allowed.includes(requestedEventType as WebhookV2EventType)
    ? (requestedEventType as WebhookV2EventType)
    : 'trade_event.created'

  const dataset = await loadMetabookDataset({ mode: 'replay', includeHyperliquid: false })
  const analysis = runMetabookAnalysis(dataset)

  simSequenceCounter += 1
  const eventId = `019b-${randomUUID().slice(0, 23)}`
  const occurredAt = new Date().toISOString()

  let data: Record<string, unknown>
  if (eventType === 'trade_event.created') {
    const lead = analysis.superteam.activePod.members[0]
    const asset = dataset.assets.find((a) => a.symbol === 'SOL') ?? dataset.assets[0]
    const px = dataset.priceSeries[asset?.id ?? 0]?.points.at(-1)?.close ?? 188.5
    data = {
      eventId: 88000 + simSequenceCounter,
      type: 'open',
      direction: 'long',
      traderId: lead?.traderId ?? 201,
      traderName: lead?.name ?? 'Kestrel Macro',
      assetId: asset?.id ?? 103,
      assetSymbol: asset?.symbol ?? 'SOL',
      price: px,
      retrospective: false,
      autoGenerated: false,
    }
  } else if (eventType === 'thesis.ended') {
    const thesis = dataset.theses.find((t) => t.status === 'active') ?? dataset.theses[0]
    const asset = dataset.assets.find((a) => a.id === thesis?.assetId)
    data = {
      thesisId: thesis?.id ?? 501,
      assetId: thesis?.assetId ?? 101,
      assetSymbol: asset?.symbol ?? 'BTC',
      reason: 'invalidated',
      wrongIf: thesis?.wrongIf ?? 'Invalidation trigger reached',
    }
  } else {
    const sm = dataset.signals.smartMoney.results[0]
    const asset = dataset.assets.find((a) => a.id === sm?.assetId) ?? dataset.assets[0]
    data = {
      assetId: asset?.id ?? 102,
      assetSymbol: asset?.symbol ?? 'ETH',
      previousGap: sm?.gap ?? 42,
      updatedGap: Math.min(95, (sm?.gap ?? 42) + 24),
      smartDirection: sm?.smart.direction === 'long' ? 'short' : 'long',
    }
  }

  const envelope: WebhookEnvelope = {
    id: eventId,
    type: eventType,
    occurredAt,
    sequence: simSequenceCounter,
    schemaVersion: 2,
    test: true,
    data,
  }

  const rawBody = JSON.stringify(envelope)
  const nowSec = Math.floor(Date.now() / 1000)
  const signatureHeader = signWebhookPayload(rawBody, EPHEMERAL_DEMO_SECRET, nowSec)

  // Verify through the EXACT same production HMAC-SHA256 verification path
  const verification = verifyCentaurWebhookSignature({
    rawBody,
    signatureHeader,
    secret: EPHEMERAL_DEMO_SECRET,
    nowSeconds: nowSec,
  })

  if (!verification.valid) {
    throw new Error(`Simulation HMAC verification unexpectedly failed: ${verification.reason}`)
  }

  const duplicate = isDuplicateWebhookEvent(eventId)
  const { headline, detail, deltas } = computeWebhookRebalanceDeltas(dataset, eventType, data)

  const entry: VerifiedWebhookFeedEntry = {
    eventId,
    eventType,
    sequence: simSequenceCounter,
    occurredAt,
    receivedAt: new Date().toISOString(),
    simulated: true,
    duplicate,
    signatureHeaderPreview: `${signatureHeader.slice(0, 34)}...${signatureHeader.slice(-8)}`,
    verifiedTimestamp: verification.timestamp ?? nowSec,
    matchedSecret: 'demo_ephemeral',
    headline,
    detail,
    portfolioDeltas: deltas,
  }

  pushWebhookFeedEntry(entry)
  return entry
}
