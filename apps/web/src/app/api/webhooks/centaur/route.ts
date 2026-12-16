import { NextResponse } from 'next/server'
import {
  loadMetabookDataset,
  verifyCentaurWebhookSignature,
  type WebhookEnvelope,
  type WebhookV2EventType,
} from '@metabook/centaur-client'
import {
  computeWebhookRebalanceDeltas,
  getWebhookFeedSnapshot,
  isDuplicateWebhookEvent,
  pushWebhookFeedEntry,
  runSignedWebhookSimulation,
  type VerifiedWebhookFeedEntry,
} from '@/lib/webhook-store'

export const dynamic = 'force-dynamic'

export async function GET() {
  const snapshot = getWebhookFeedSnapshot()
  return NextResponse.json(
    {
      ...snapshot,
      serverTimeUtc: new Date().toISOString(),
    },
    { headers: { 'cache-control': 'no-store' } },
  )
}

export async function POST(req: Request) {
  const url = new URL(req.url)
  const isSimulate = url.searchParams.get('simulate') === '1'

  if (isSimulate) {
    let eventType: string | undefined = url.searchParams.get('eventType')?.trim() || undefined
    try {
      const text = await req.text()
      if (text.trim()) {
        const parsed = JSON.parse(text) as { eventType?: string }
        if (parsed.eventType) eventType = parsed.eventType
      }
    } catch {
      // ignore empty/malformed optional body in simulate mode
    }

    const entry = await runSignedWebhookSimulation(eventType)
    return NextResponse.json(
      {
        ok: true,
        verified: true,
        simulated: true,
        entry,
        feed: getWebhookFeedSnapshot().events,
      },
      { headers: { 'cache-control': 'no-store' } },
    )
  }

  // Real Centaur Webhooks v2 delivery path: read exact raw bytes BEFORE parsing JSON
  const rawBody = await req.text()
  const signatureHeader = req.headers.get('centaur-signature')
  const eventIdHeader = req.headers.get('centaur-event-id')
  const eventTypeHeader = req.headers.get('centaur-event-type')
  const sequenceHeader = req.headers.get('centaur-sequence')

  const secret = process.env.CENTAUR_WEBHOOK_SECRET?.trim() || ''
  const previousSecret = process.env.CENTAUR_WEBHOOK_PREVIOUS_SECRET?.trim() || ''

  const verification = verifyCentaurWebhookSignature({
    rawBody,
    signatureHeader,
    secret,
    previousSecret: previousSecret || undefined,
  })

  if (!verification.valid) {
    return NextResponse.json(
      {
        ok: false,
        verified: false,
        reason: verification.reason,
        message:
          verification.reason === 'missing_secrets'
            ? 'CENTAUR_WEBHOOK_SECRET is not configured on this server; webhook signature rejected. Use ?simulate=1 for signed local testing.'
            : `Centaur webhook signature verification failed (${verification.reason}).`,
      },
      { status: 401 },
    )
  }

  let envelope: WebhookEnvelope
  try {
    envelope = JSON.parse(rawBody) as WebhookEnvelope
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Webhook payload is not valid JSON.' },
      { status: 400 },
    )
  }

  const eventId = eventIdHeader?.trim() || envelope.id || `evt-${Date.now()}`
  const eventType = (eventTypeHeader?.trim() ||
    envelope.type ||
    'trade_event.created') as WebhookV2EventType
  const sequence =
    sequenceHeader && Number.isFinite(Number(sequenceHeader))
      ? Number(sequenceHeader)
      : typeof envelope.sequence === 'number'
        ? envelope.sequence
        : null

  const duplicate = isDuplicateWebhookEvent(eventId)
  if (duplicate) {
    return NextResponse.json(
      {
        ok: true,
        verified: true,
        duplicate: true,
        eventId,
        matchedSecret: verification.matchedSecret,
      },
      { headers: { 'cache-control': 'no-store' } },
    )
  }

  const dataset = await loadMetabookDataset({ mode: 'replay', includeHyperliquid: false })
  const { headline, detail, deltas } = computeWebhookRebalanceDeltas(
    dataset,
    eventType,
    envelope.data ?? {},
  )

  const sigPreview = signatureHeader
    ? `${signatureHeader.slice(0, 34)}...${signatureHeader.slice(-8)}`
    : 'verified'

  const entry: VerifiedWebhookFeedEntry = {
    eventId,
    eventType,
    sequence,
    occurredAt: envelope.occurredAt || new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    simulated: Boolean(envelope.test),
    duplicate: false,
    signatureHeaderPreview: sigPreview,
    verifiedTimestamp: verification.timestamp ?? Math.floor(Date.now() / 1000),
    matchedSecret: verification.matchedSecret ?? 'current',
    headline,
    detail,
    portfolioDeltas: deltas,
  }

  pushWebhookFeedEntry(entry)

  return NextResponse.json(
    {
      ok: true,
      verified: true,
      duplicate: false,
      entry,
    },
    { headers: { 'cache-control': 'no-store' } },
  )
}
