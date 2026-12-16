import { createReplaySnapshot } from '@metabook/centaur-client'
import { runMetabookAnalysis } from '@metabook/quant-engine'
import { describe, expect, it } from 'vitest'
import {
  buildHyperliquidRebalanceTicket,
  simulatePaperExecution,
} from '../src/hyperliquid-ticket.js'

describe('Hyperliquid Rebalance Ticket, Builder Code & Paper Execution', () => {
  const dataset = createReplaySnapshot()
  const analysis = runMetabookAnalysis(dataset)

  it('maps Hyperliquid crypto/commodity legs and separates TradFi unmapped legs cleanly', () => {
    const ticket = buildHyperliquidRebalanceTicket(dataset, analysis, {
      portfolioUsd: 100_000,
      builderAddress: '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01',
      builderFeeBps: 5,
    })

    expect(ticket.portfolioUsd).toBe(100_000)
    expect(ticket.legs.length).toBeGreaterThanOrEqual(4)
    expect(ticket.unmappedTradFiLegs.length).toBeGreaterThan(0)
    expect(ticket.totalMappedNotionalUsd).toBeGreaterThan(0)

    // Mapped legs must only contain Hyperliquid-listed coins
    const mappedCoins = ticket.legs.map((l) => l.coin)
    expect(mappedCoins).not.toContain('NVDA')
    expect(mappedCoins).not.toContain('SPY')

    // Unmapped TradFi legs should include stocks/indices/fx
    const unmappedSymbols = ticket.unmappedTradFiLegs.map((u) => u.symbol)
    expect(unmappedSymbols.some((s) => ['NVDA', 'MSFT', 'SPY', 'QQQ', 'PLTR'].includes(s))).toBe(true)
  })

  it('runs live estimateOrderBookSlippage against dataset.hyperliquid.orderBooks when available', () => {
    const ticket = buildHyperliquidRebalanceTicket(dataset, analysis, {
      portfolioUsd: 100_000,
    })

    const liveBookLegs = ticket.legs.filter((l) => l.slippageSource === 'live_l2_book')
    expect(liveBookLegs.length).toBeGreaterThan(0)
    for (const leg of liveBookLegs) {
      expect(leg.levelsConsumed).toBeGreaterThanOrEqual(1)
      expect(leg.estimatedSlippageBps).toBeGreaterThanOrEqual(0)
      expect(leg.estimatedExecutionPx).toBeGreaterThan(0)
    }
  })

  it('falls back cleanly when L2 order books are missing', () => {
    const noBooksDataset = structuredClone(dataset)
    noBooksDataset.hyperliquid.orderBooks = {}

    const ticket = buildHyperliquidRebalanceTicket(noBooksDataset, analysis, {
      portfolioUsd: 100_000,
    })

    expect(ticket.legs.length).toBeGreaterThan(0)
    for (const leg of ticket.legs) {
      expect(leg.slippageSource).toBe('fallback_estimate')
      expect(leg.estimatedSlippageBps).toBeGreaterThan(0)
      expect(leg.estimatedExecutionPx).toBeGreaterThan(0)
      expect(Number.isFinite(leg.quantity)).toBe(true)
      expect(leg.quantity).toBeGreaterThan(0)
    }
  })

  it('scales USD notional and coin quantities proportionally with portfolioUsd', () => {
    const t50k = buildHyperliquidRebalanceTicket(dataset, analysis, { portfolioUsd: 50_000 })
    const t200k = buildHyperliquidRebalanceTicket(dataset, analysis, { portfolioUsd: 200_000 })

    expect(t200k.totalMappedNotionalUsd).toBeCloseTo(t50k.totalMappedNotionalUsd * 4, 0)
    expect(t200k.legs.length).toBe(t50k.legs.length)

    for (let i = 0; i < t50k.legs.length; i++) {
      expect(t200k.legs[i]!.notionalUsd).toBeCloseTo(t50k.legs[i]!.notionalUsd * 4, 0)
    }
  })

  it('builds exact Hyperliquid Builder Code approveBuilderFee and order payloads', () => {
    const customBuilder = '0x1234567890AbCdEf1234567890aBcDeF12345678'
    const ticket = buildHyperliquidRebalanceTicket(dataset, analysis, {
      portfolioUsd: 100_000,
      builderAddress: customBuilder,
      builderFeeBps: 7.5,
    })

    expect(ticket.builderAddress).toBe(customBuilder.toLowerCase())
    expect(ticket.builderFeeBps).toBe(7.5)
    expect(ticket.builderFeeTenthsBps).toBe(75)

    // approveBuilderFee payload
    expect(ticket.approveBuilderFeePayload.type).toBe('approveBuilderFee')
    expect(ticket.approveBuilderFeePayload.hyperliquidChain).toBe('Mainnet')
    expect(ticket.approveBuilderFeePayload.builder).toBe(customBuilder.toLowerCase())
    expect(ticket.approveBuilderFeePayload.maxFeeRate).toBe('0.0750%')

    // order action payload
    expect(ticket.orderActionPayload.type).toBe('order')
    expect(ticket.orderActionPayload.builder).toEqual({
      b: customBuilder.toLowerCase(),
      f: 75,
    })
    expect(ticket.orderActionPayload.orders.length).toBe(ticket.legs.length)
    for (const order of ticket.orderActionPayload.orders) {
      expect(Number.isInteger(order.a)).toBe(true)
      expect(order.a).toBeGreaterThanOrEqual(0)
      expect(typeof order.b).toBe('boolean')
      expect(Number(order.p)).toBeGreaterThan(0)
      expect(Number(order.s)).toBeGreaterThan(0)
      expect(order.r).toBe(false)
      expect(order.c).toMatch(/^0x[0-9a-f]{32}$/)
    }
  })

  it('attaches directional wrongIfLevel stop-loss and targetLevel take-profit bracket orders', () => {
    const ticket = buildHyperliquidRebalanceTicket(dataset, analysis, {
      portfolioUsd: 100_000,
    })

    const legsWithStops = ticket.legs.filter((l) => l.stopLossPx !== null)
    expect(legsWithStops.length).toBeGreaterThan(0)
    for (const leg of legsWithStops) {
      if (leg.direction === 'long') {
        expect(leg.stopLossPx!).toBeLessThan(leg.markPx)
      } else {
        expect(leg.stopLossPx!).toBeGreaterThan(leg.markPx)
      }
    }

    expect(ticket.bracketOrdersPayload).not.toBeNull()
    expect(ticket.bracketOrdersPayload!.grouping).toBe('positionTpsl')
    for (const order of ticket.bracketOrdersPayload!.orders) {
      expect(order.r).toBe(true)
      expect('trigger' in order.t).toBe(true)
    }
  })

  it('simulates paper execution with exact ledger accounting invariants', () => {
    const ticket = buildHyperliquidRebalanceTicket(dataset, analysis, {
      portfolioUsd: 150_000,
      builderFeeBps: 5,
    })
    const paper = simulatePaperExecution(ticket)

    expect(paper.mode).toBe('paper_simulated')
    expect(paper.ticketId).toBe(ticket.ticketId)
    expect(paper.startingEquityUsd).toBe(150_000)
    expect(paper.fills.length).toBe(ticket.legs.length)
    expect(paper.totalNotionalFilledUsd).toBeCloseTo(ticket.totalMappedNotionalUsd, 1)
    expect(paper.totalExecutionCostUsd).toBeCloseTo(
      paper.totalSlippageCostUsd + paper.totalBuilderFeeUsd,
      1,
    )
    expect(paper.endingEquityUsd).toBeCloseTo(
      paper.startingEquityUsd - paper.totalExecutionCostUsd,
      1,
    )
    expect(paper.grossLeverage).toBeCloseTo(
      paper.totalNotionalFilledUsd / paper.startingEquityUsd,
      2,
    )
    expect(paper.activeStopsCount).toBe(
      ticket.legs.filter((l) => l.stopLossPx !== null).length,
    )
    expect(paper.fills.every((f) => f.status === 'filled')).toBe(true)
  })

  it('normalizes malformed builder addresses safely and respects factorHedgeEnabled toggle', () => {
    const unhedgedAnalysis = runMetabookAnalysis(dataset, { factorHedgeEnabled: false })
    const ticket = buildHyperliquidRebalanceTicket(dataset, unhedgedAnalysis, {
      builderAddress: 'invalid-address',
      builderFeeBps: 250, // clamps to max 100 bps
    })

    expect(ticket.builderAddress).toMatch(/^0x[0-9a-f]{40}$/)
    expect(ticket.builderFeeBps).toBe(100)
    expect(ticket.builderFeeTenthsBps).toBe(1000)
    expect(ticket.legs.every((l) => !l.isFactorHedge)).toBe(true)
  })
})
