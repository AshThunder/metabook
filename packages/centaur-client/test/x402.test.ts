import { describe, expect, it, vi } from 'vitest'
import {
  X402_CENTAUR_RECEIVER,
  X402_ENDPOINTS,
  X402_NETWORK,
  X402_USDC_BASE_CONTRACT,
  decodePaymentRequiredHeader,
  findX402EndpointSpec,
  probeX402Endpoint,
} from '../src/x402.js'

describe('Centaur x402 catalog & Bazaar PAYMENT-REQUIRED parser', () => {
  it('catalogs all 11 Centaur x402 USDC-on-Base endpoints with accurate pricing', () => {
    expect(X402_ENDPOINTS).toHaveLength(11)
    expect(X402_NETWORK).toBe('eip155:8453')
    expect(X402_USDC_BASE_CONTRACT).toBe('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
    expect(X402_CENTAUR_RECEIVER).toBe('0x14Cc251BC62239056D3e0ae23be0cefA4b260dD0')

    expect(findX402EndpointSpec('/v1/x402/messages')?.priceUsdc).toBe(0.02)
    expect(findX402EndpointSpec('traders_rankings')?.priceUsdc).toBe(0.2)
    expect(findX402EndpointSpec('/v1/x402/theses')?.priceUsdc).toBe(0.1)
    expect(findX402EndpointSpec('/v1/x402/thesis')?.priceUsdc).toBe(0.05)
  })

  it('decodes base64 PAYMENT-REQUIRED header with Bazaar schema & sample output', () => {
    const samplePayload = {
      x402Version: 2,
      accepts: [
        {
          scheme: 'exact',
          network: X402_NETWORK,
          asset: X402_USDC_BASE_CONTRACT,
          payTo: X402_CENTAUR_RECEIVER,
          amount: '100000', // $0.10 USDC (6 decimals)
        },
      ],
      extensions: {
        bazaar: {
          info: {
            output: {
              schema: { type: 'object', properties: { theses: { type: 'array' } } },
              example: { success: true, data: { theses: [{ id: 1, title: 'Sample' }] } },
            },
          },
        },
      },
    }

    const encoded = Buffer.from(JSON.stringify(samplePayload), 'utf8').toString('base64')
    const decoded = decodePaymentRequiredHeader(encoded)

    expect(decoded.x402Version).toBe(2)
    expect(decoded.network).toBe('eip155:8453')
    expect(decoded.assetContract).toBe(X402_USDC_BASE_CONTRACT)
    expect(decoded.payTo).toBe(X402_CENTAUR_RECEIVER)
    expect(decoded.priceUsdc).toBeCloseTo(0.1, 6)
    expect(decoded.bazaarOutputSchema).toEqual({
      type: 'object',
      properties: { theses: { type: 'array' } },
    })
    expect(decoded.bazaarSampleOutput).toEqual({
      success: true,
      data: { theses: [{ id: 1, title: 'Sample' }] },
    })
  })

  it('probes an x402 route without auth headers and decodes HTTP 402 metadata', async () => {
    const samplePayload = {
      x402Version: 2,
      accepts: [
        {
          scheme: 'exact',
          network: X402_NETWORK,
          asset: X402_USDC_BASE_CONTRACT,
          payTo: X402_CENTAUR_RECEIVER,
          amount: '200000',
        },
      ],
    }
    const header = Buffer.from(JSON.stringify(samplePayload), 'utf8').toString('base64')

    const fetcher = vi.fn(async (_url: URL | RequestInfo, init?: RequestInit) => {
      const hdrs = init?.headers as Record<string, string>
      expect(hdrs['x-api-key']).toBeUndefined()
      expect(hdrs['authorization']).toBeUndefined()
      return new Response(JSON.stringify({ success: false, error: { code: 'PAYMENT_REQUIRED' } }), {
        status: 402,
        headers: { 'payment-required': header },
      })
    })

    const result = await probeX402Endpoint('/v1/x402/traders/rankings', {
      query: { limit: 10 },
      fetcher: fetcher as unknown as typeof fetch,
    })

    expect(result.httpStatus).toBe(402)
    expect(result.priceUsdc).toBeCloseTo(0.2, 6)
    expect(result.network).toBe('eip155:8453')
    expect(result.error).toBeUndefined()
  })

  it('handles base64url headers, raw JSON headers, and malformed PAYMENT-REQUIRED gracefully', () => {
    const raw = JSON.stringify({
      x402Version: 2,
      accepts: [{ scheme: 'exact', network: X402_NETWORK, asset: X402_USDC_BASE_CONTRACT, payTo: X402_CENTAUR_RECEIVER, maxAmountRequired: '50000' }],
    })
    const b64url = Buffer.from(raw, 'utf8').toString('base64url')
    expect(decodePaymentRequiredHeader(b64url).priceUsdc).toBeCloseTo(0.05, 6)
    expect(decodePaymentRequiredHeader(raw).priceUsdc).toBeCloseTo(0.05, 6)
    expect(() => decodePaymentRequiredHeader('')).toThrow()
    expect(() => decodePaymentRequiredHeader('[]')).toThrow()
  })

  it('reports probe error cleanly when response lacks PAYMENT-REQUIRED or fetch fails', async () => {
    const okFetcher = vi.fn(async () => new Response('{}', { status: 200 }))
    const res1 = await probeX402Endpoint('/v1/x402/messages', {
      fetcher: okFetcher as unknown as typeof fetch,
    })
    expect(res1.httpStatus).toBe(200)
    expect(res1.error).toContain('Expected HTTP 402')

    const errFetcher = vi.fn(async () => {
      throw new Error('timeout')
    })
    const res2 = await probeX402Endpoint('v1/x402/messages', {
      fetcher: errFetcher as unknown as typeof fetch,
    })
    expect(res2.httpStatus).toBe(0)
    expect(res2.error).toContain('timeout')
  })
})
