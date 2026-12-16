import { NextResponse } from 'next/server'
import {
  CentaurApiError,
  CentaurValidationError,
  DEFAULT_CENTAUR_BASE_URL,
  createCentaurClient,
  type ThesisFeedbackCategory,
  type ThesisFeedbackRating,
} from '@metabook/centaur-client'

export const dynamic = 'force-dynamic'

const VALID_RATINGS = new Set<ThesisFeedbackRating>(['up', 'down'])
const VALID_CATEGORIES = new Set<ThesisFeedbackCategory>([
  'wrong_side',
  'wrong_merge',
  'off_topic',
  'stale',
  'missing_thesis',
  'other',
])

interface FeedbackPayload {
  thesisId?: number
  assetId?: number
  rating?: string
  category?: string
  comment?: string
  mode?: 'live' | 'replay'
}

export async function POST(req: Request) {
  let body: FeedbackPayload
  try {
    body = (await req.json()) as FeedbackPayload
  } catch {
    return NextResponse.json(
      { error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } },
      { status: 400 },
    )
  }

  const rating = body.rating as ThesisFeedbackRating | undefined
  if (!rating || !VALID_RATINGS.has(rating)) {
    return NextResponse.json(
      { error: { code: 'INVALID_RATING', message: 'rating must be "up" or "down".' } },
      { status: 400 },
    )
  }

  const category =
    typeof body.category === 'string' && body.category.trim()
      ? (body.category.trim() as ThesisFeedbackCategory)
      : undefined
  if (category && !VALID_CATEGORIES.has(category)) {
    return NextResponse.json(
      { error: { code: 'INVALID_CATEGORY', message: `Unsupported feedback category: ${category}` } },
      { status: 400 },
    )
  }

  const thesisId =
    typeof body.thesisId === 'number' && Number.isInteger(body.thesisId) && body.thesisId > 0
      ? body.thesisId
      : undefined
  const assetId =
    typeof body.assetId === 'number' && Number.isInteger(body.assetId) && body.assetId > 0
      ? body.assetId
      : undefined

  if ((thesisId !== undefined) === (assetId !== undefined)) {
    return NextResponse.json(
      {
        error: {
          code: 'INVALID_TARGET',
          message: 'Provide exactly one of thesisId or assetId.',
        },
      },
      { status: 400 },
    )
  }

  const comment =
    typeof body.comment === 'string' && body.comment.trim()
      ? body.comment.trim().slice(0, 1000)
      : undefined

  // Ephemeral BYOK header is NEVER logged, stored, or echoed back.
  const byokKey = req.headers.get('x-centaur-api-key')?.trim() || ''
  const envKey = process.env.CENTAUR_API_KEY?.trim() || ''
  const activeKey = byokKey || envKey
  const requestedMode = body.mode

  const useLive =
    requestedMode === 'live' ? true : requestedMode === 'replay' ? false : Boolean(activeKey)

  if (!useLive) {
    return NextResponse.json(
      {
        recorded: true,
        simulated: true,
        mode: 'replay',
        thesisId: thesisId ?? null,
        assetId: assetId ?? null,
        rating,
        category: category ?? null,
        recordedAt: new Date().toISOString(),
        note: 'Recorded locally in Replay mode (simulated). Connect a Centaur API key to submit live feedback to POST /v2/thesis-feedback.',
      },
      { headers: { 'cache-control': 'no-store' } },
    )
  }

  if (!activeKey) {
    return NextResponse.json(
      {
        error: {
          code: 'UNAUTHORIZED',
          message:
            'Live thesis feedback requires CENTAUR_API_KEY or an ephemeral x-centaur-api-key header.',
        },
      },
      { status: 401 },
    )
  }

  try {
    const client = createCentaurClient({
      apiKey: activeKey,
      baseUrl: process.env.CENTAUR_API_BASE_URL?.trim() || DEFAULT_CENTAUR_BASE_URL,
    })
    const result = await client.giveThesisFeedback({
      thesisId,
      assetId,
      rating,
      category,
      comment,
    })

    return NextResponse.json(
      {
        recorded: result.recorded,
        simulated: false,
        mode: 'live',
        authSource: byokKey ? 'byok_ephemeral' : 'env_key',
        thesisId: result.thesisId,
        assetId: result.assetId,
        rating,
        category: category ?? null,
        recordedAt: new Date().toISOString(),
      },
      { headers: { 'cache-control': 'no-store' } },
    )
  } catch (err: unknown) {
    if (err instanceof CentaurApiError) {
      return NextResponse.json(
        {
          error: {
            code: err.code,
            message: err.message,
            status: err.status,
            requestId: err.requestId ?? null,
          },
        },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 },
      )
    }
    if (err instanceof CentaurValidationError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: err.message } },
        { status: 400 },
      )
    }
    return NextResponse.json(
      {
        error: {
          code: 'CENTAUR_FEEDBACK_FAILED',
          message: err instanceof Error ? err.message : 'Failed to reach Centaur feedback endpoint.',
        },
      },
      { status: 502 },
    )
  }
}
