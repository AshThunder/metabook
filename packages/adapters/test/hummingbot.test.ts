import { createReplaySnapshot } from '@metabook/centaur-client'
import { runMetabookAnalysis } from '@metabook/quant-engine'
import { describe, expect, it } from 'vitest'
import { generateHummingbotBundle } from '../src/hummingbot.js'

describe('Hummingbot V2 Controller YAML Adapter', () => {
  const dataset = createReplaySnapshot()
  const analysis = runMetabookAnalysis(dataset)

  it('generates directional_trading controller YAML for mapped Hyperliquid crypto legs', () => {
    const hb = generateHummingbotBundle(dataset, analysis, {
      portfolioUsd: 100_000,
      maxLeverage: 3,
      webhookUrl: 'https://metabook.example/api/webhooks/centaur',
    })

    expect(hb.filename).toBe('metabook_v2_controllers.yml')
    expect(hb.language).toBe('yaml')
    expect(hb.controllers.length).toBeGreaterThanOrEqual(4)
    expect(hb.summary.totalControllers).toBe(hb.controllers.length)
    expect(hb.summary.totalAllocatedUsd).toBeGreaterThan(0)
    expect(hb.summary.hmacSignatureHeader).toBe('Centaur-Signature')
    expect(hb.summary.timestampToleranceSeconds).toBe(300)

    expect(hb.controllerYaml).toContain('controller_type: directional_trading')
    expect(hb.controllerYaml).toContain('connector_name: hyperliquid_perpetual')
    expect(hb.controllerYaml).toContain('triple_barrier_config:')
    expect(hb.controllerYaml).toContain('position_executor:')
    expect(hb.controllerYaml).toContain('wrong_if_stop_px:')
    expect(hb.controllerYaml).not.toContain('\t')
  })

  it('scales controller allocations proportionally with portfolioUsd and caps leverage', () => {
    const small = generateHummingbotBundle(dataset, analysis, {
      portfolioUsd: 50_000,
      maxLeverage: 2,
    })
    const large = generateHummingbotBundle(dataset, analysis, {
      portfolioUsd: 200_000,
      maxLeverage: 2,
    })

    expect(large.summary.totalAllocatedUsd).toBeCloseTo(small.summary.totalAllocatedUsd * 4, 0)
    for (const ctrl of large.controllers) {
      expect(ctrl.leverage).toBeGreaterThanOrEqual(1)
      expect(ctrl.leverage).toBeLessThanOrEqual(2)
      expect(ctrl.stopLossPct).toBeGreaterThanOrEqual(1.5)
      expect(ctrl.stopLossPct).toBeLessThanOrEqual(25)
      expect(ctrl.takeProfitPct).toBeGreaterThanOrEqual(3)
      expect(ctrl.takeProfitPct).toBeLessThanOrEqual(60)
    }
  })

  it('generates HMAC-SHA256 Centaur Webhook v2 bridge configuration with strict security guards', () => {
    const hb = generateHummingbotBundle(dataset, analysis, {
      webhookUrl: 'https://desk.metabook.io/api/webhooks/centaur',
    })

    expect(hb.webhookBridgeYaml).toContain('signature_header: "Centaur-Signature"')
    expect(hb.webhookBridgeYaml).toContain('hmac_algorithm: "sha256"')
    expect(hb.webhookBridgeYaml).toContain('use_full_whsec_prefix: true')
    expect(hb.webhookBridgeYaml).toContain('timestamp_tolerance_seconds: 300')
    expect(hb.webhookBridgeYaml).toContain('receiver_url: "https://desk.metabook.io/api/webhooks/centaur"')
    expect(hb.webhookBridgeYaml).toContain('exclude_retrospective: true')
    expect(hb.webhookBridgeYaml).toContain('exclude_auto_generated: true')
    expect(hb.webhookBridgeYaml).toContain('- "trade_event.created"')
    expect(hb.webhookBridgeYaml).toContain('- "thesis.ended"')
    expect(hb.webhookBridgeYaml).not.toContain('\t')
  })

  it('reflects thesis wrongIfLevel stop prices on controllers linked to priced-kill theses', () => {
    const hb = generateHummingbotBundle(dataset, analysis)
    const controllersWithStops = hb.controllers.filter((c) => c.wrongIfLevel !== null)
    expect(controllersWithStops.length).toBeGreaterThan(0)
    for (const ctrl of controllersWithStops) {
      expect(hb.controllerYaml).toContain(`wrong_if_stop_px: ${ctrl.wrongIfLevel}`)
    }
  })

  it('uses Math.abs(stopDistancePct) when leg.stopDistancePct is signed negative and wrongIfLevel is null', () => {
    const synthetic = structuredClone(analysis)
    const btcLeg = synthetic.portfolio.legs.find((l) => l.hlCoin === 'BTC' || l.symbol === 'BTC')
    expect(btcLeg).toBeDefined()
    btcLeg!.wrongIfLevel = null
    btcLeg!.stopDistancePct = -8.9

    const hb = generateHummingbotBundle(dataset, synthetic)
    const btcCtrl = hb.controllers.find((c) => c.coin === 'BTC')
    expect(btcCtrl).toBeDefined()
    expect(btcCtrl!.stopLossPct).toBeCloseTo(8.9, 2)
  })
})
