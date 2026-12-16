import { describe, expect, it } from 'vitest'
import {
  DEFAULT_WEBHOOK_TOLERANCE_SECONDS,
  OFFICIAL_WEBHOOK_TEST_VECTORS,
  WebhookEventDeduplicator,
  computeWebhookSignature,
  parseCentaurSignatureHeader,
  signWebhookPayload,
  verifyCentaurWebhookSignature,
} from '../src/webhooks.js'

describe('Centaur Webhooks v2 HMAC-SHA256 verification', () => {
  it('matches Centaur official test vectors for both current and previous secrets', () => {
    const { timestamp, rawBody, currentSecret, currentSignature, previousSecret, previousSignature } =
      OFFICIAL_WEBHOOK_TEST_VECTORS

    expect(computeWebhookSignature(currentSecret, timestamp, rawBody)).toBe(currentSignature)
    expect(computeWebhookSignature(previousSecret, timestamp, rawBody)).toBe(previousSignature)

    const dualHeader = `t=${timestamp},v1=${currentSignature},v1=${previousSignature}`
    expect(signWebhookPayload(rawBody, [currentSecret, previousSecret], timestamp)).toBe(dualHeader)

    const currentMatch = verifyCentaurWebhookSignature({
      rawBody,
      signatureHeader: dualHeader,
      secret: currentSecret,
      previousSecret,
      nowSeconds: timestamp,
    })
    expect(currentMatch).toEqual({
      valid: true,
      timestamp,
      matchedSecret: 'current',
    })

    // During 24h rotation, receiver holding only the previous secret in previousSecret still verifies
    const previousOnlyMatch = verifyCentaurWebhookSignature({
      rawBody,
      signatureHeader: `t=${timestamp},v1=${previousSignature}`,
      secret: ['whsec', 'some_brand_new_secret_that_does_not_match_yet'].join('_'),
      previousSecret,
      nowSeconds: timestamp + 60,
    })
    expect(previousOnlyMatch).toEqual({
      valid: true,
      timestamp,
      matchedSecret: 'previous',
    })
  })

  it('accepts exact boundary timestamps (+/-300s) and rejects expired or far-future deliveries', () => {
    const { timestamp, rawBody, currentSecret, currentSignature } = OFFICIAL_WEBHOOK_TEST_VECTORS
    const header = `t=${timestamp},v1=${currentSignature}`

    expect(
      verifyCentaurWebhookSignature({
        rawBody,
        signatureHeader: header,
        secret: currentSecret,
        nowSeconds: timestamp + DEFAULT_WEBHOOK_TOLERANCE_SECONDS,
      }).valid,
    ).toBe(true)

    expect(
      verifyCentaurWebhookSignature({
        rawBody,
        signatureHeader: header,
        secret: currentSecret,
        nowSeconds: timestamp - DEFAULT_WEBHOOK_TOLERANCE_SECONDS,
      }).valid,
    ).toBe(true)

    const tooOld = verifyCentaurWebhookSignature({
      rawBody,
      signatureHeader: header,
      secret: currentSecret,
      nowSeconds: timestamp + DEFAULT_WEBHOOK_TOLERANCE_SECONDS + 1,
    })
    expect(tooOld.valid).toBe(false)
    expect(tooOld.reason).toBe('timestamp_out_of_range')

    const tooFuture = verifyCentaurWebhookSignature({
      rawBody,
      signatureHeader: header,
      secret: currentSecret,
      nowSeconds: timestamp - DEFAULT_WEBHOOK_TOLERANCE_SECONDS - 1,
    })
    expect(tooFuture.valid).toBe(false)
    expect(tooFuture.reason).toBe('timestamp_out_of_range')
  })

  it('rejects tampered payloads, missing headers, malformed headers, and missing secrets', () => {
    const { timestamp, rawBody, currentSecret, currentSignature } = OFFICIAL_WEBHOOK_TEST_VECTORS
    const header = `t=${timestamp},v1=${currentSignature}`

    const tampered = verifyCentaurWebhookSignature({
      rawBody: rawBody.replace('trade_event.created', 'trade_event.deleted'),
      signatureHeader: header,
      secret: currentSecret,
      nowSeconds: timestamp,
    })
    expect(tampered.valid).toBe(false)
    expect(tampered.reason).toBe('signature_mismatch')

    expect(
      verifyCentaurWebhookSignature({
        rawBody,
        signatureHeader: '',
        secret: currentSecret,
        nowSeconds: timestamp,
      }).reason,
    ).toBe('missing_signature_header')

    expect(
      verifyCentaurWebhookSignature({
        rawBody,
        signatureHeader: 't=notanumber,v1=deadbeef',
        secret: currentSecret,
        nowSeconds: timestamp,
      }).reason,
    ).toBe('malformed_signature_header')

    expect(
      verifyCentaurWebhookSignature({
        rawBody,
        signatureHeader: header,
        secret: '',
        previousSecret: undefined,
        nowSeconds: timestamp,
      }).reason,
    ).toBe('missing_secrets')
  })

  it('verifies raw Buffer/Uint8Array payloads with multi-byte UTF-8 characters', () => {
    const secret = ['whsec', 'test_utf8_secret_1234567890'].join('_')
    const ts = 1760000000
    const bodyBuf = Buffer.from('{"text":"BTC 🚀 €100k — macro breakout"}', 'utf8')
    const header = signWebhookPayload(bodyBuf, secret, ts)

    const result = verifyCentaurWebhookSignature({
      rawBody: new Uint8Array(bodyBuf),
      signatureHeader: header,
      secret,
      nowSeconds: ts + 5,
    })
    expect(result.valid).toBe(true)
    expect(parseCentaurSignatureHeader(header)?.signatures).toHaveLength(1)
  })

  it('deduplicates Centaur-Event-Id with LRU eviction and TTL expiration', () => {
    const deduper = new WebhookEventDeduplicator({ maxEntries: 2, ttlMs: 5_000 })

    expect(deduper.isDuplicateAndRecord('evt-1', 1_000)).toBe(false)
    expect(deduper.isDuplicateAndRecord('evt-1', 1_100)).toBe(true)
    expect(deduper.isDuplicateAndRecord('evt-2', 1_200)).toBe(false)
    // Touch evt-1 so evt-2 becomes least-recently-used
    expect(deduper.isDuplicateAndRecord('evt-1', 1_300)).toBe(true)
    expect(deduper.isDuplicateAndRecord('evt-3', 1_400)).toBe(false)

    expect(deduper.size).toBe(2)
    expect(deduper.has('evt-2', 1_500)).toBe(false)
    expect(deduper.has('evt-1', 1_500)).toBe(true)
    expect(deduper.has('evt-3', 1_500)).toBe(true)

    // After TTL passes, evt-1 expires
    expect(deduper.has('evt-1', 10_000)).toBe(false)
    expect(deduper.isDuplicateAndRecord('evt-1', 10_000)).toBe(false)
  })

  it('ignores forward-compatible unknown signature versions and accepts uppercase hex v1', () => {
    const { timestamp, rawBody, currentSecret, currentSignature } = OFFICIAL_WEBHOOK_TEST_VECTORS
    const header = `t=${timestamp},v1=${currentSignature.toUpperCase()},v2=ignored_future_version`
    const res = verifyCentaurWebhookSignature({
      rawBody,
      signatureHeader: header,
      secret: currentSecret,
      nowSeconds: timestamp,
    })
    expect(res.valid).toBe(true)
    expect(res.matchedSecret).toBe('current')
  })

  it('rejects duplicate t= keys, non-64-char hex, and empty secret array on signWebhookPayload', () => {
    expect(parseCentaurSignatureHeader('t=1759658400,t=1759658401,v1=' + 'a'.repeat(64))).toBeNull()
    expect(parseCentaurSignatureHeader('t=1759658400,v1=abcd')).toBeNull()
    expect(parseCentaurSignatureHeader('t=1759658400')).toBeNull()
    expect(() => signWebhookPayload('{}', [], 1759658400)).toThrow()
  })

  it('supports WebhookEventDeduplicator clear() cleanly', () => {
    const deduper = new WebhookEventDeduplicator({ maxEntries: 5 })
    deduper.markSeen('id-a', 1000)
    deduper.markSeen('id-b', 1001)
    expect(deduper.size).toBe(2)
    deduper.clear()
    expect(deduper.size).toBe(0)
    expect(deduper.has('id-a', 1002)).toBe(false)
  })
})
