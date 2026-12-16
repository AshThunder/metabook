import {
  METABOOK_DISCLAIMER,
  mapCentaurAssetToHyperliquidCoin,
  sanitizeSourceText,
  type AssetDiscovery,
  type MetabookDataset,
} from '@metabook/centaur-client'
import type { MetabookAnalysis } from '@metabook/quant-engine'
import type {
  AdapterOptions,
  HummingbotBundle,
  HummingbotControllerSpec,
} from './types.js'

const DEFAULT_PORTFOLIO_USD = 100_000
const DEFAULT_MAX_LEVERAGE = 3
const DEFAULT_WEBHOOK_URL = 'http://localhost:3000/api/webhooks/centaur'

const FALLBACK_CRYPTO_COINS = [
  'BTC',
  'ETH',
  'SOL',
  'HYPE',
  'AAVE',
  'PAXG',
  'DOGE',
  'SUI',
  'LINK',
  'ARB',
  'AVAX',
  'XRP',
  'kPEPE',
]

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000
}

function yamlQuote(value: string): string {
  const safe = sanitizeSourceText(value).replace(/\r?\n/g, ' ').replace(/"/g, '\\"')
  return `"${safe}"`
}

/**
 * Generates real Hummingbot V2 Controller YAML (`directional_trading` +
 * `position_executor` triple-barrier configs per crypto/Hyperliquid leg)
 * alongside a live Centaur Webhooks v2 HMAC-SHA256 bridge configuration.
 */
export function generateHummingbotBundle(
  dataset: MetabookDataset,
  analysis: MetabookAnalysis,
  options: Pick<AdapterOptions, 'portfolioUsd' | 'maxLeverage' | 'webhookUrl'> = {},
): HummingbotBundle {
  const portfolioUsd =
    typeof options.portfolioUsd === 'number' &&
    Number.isFinite(options.portfolioUsd) &&
    options.portfolioUsd > 0
      ? round2(options.portfolioUsd)
      : DEFAULT_PORTFOLIO_USD
  const maxLeverage = Math.min(
    10,
    Math.max(1, Math.round(options.maxLeverage ?? DEFAULT_MAX_LEVERAGE)),
  )
  const webhookUrl = (options.webhookUrl ?? DEFAULT_WEBHOOK_URL).trim() || DEFAULT_WEBHOOK_URL

  const assetById = new Map<number, AssetDiscovery>()
  for (const asset of dataset.assets) {
    assetById.set(asset.id, asset)
  }

  const hlMarketKeys = Object.keys(dataset.hyperliquid.markets)
  const hlUniverse =
    hlMarketKeys.length > 0
      ? hlMarketKeys
      : Array.from(
          new Set([
            ...Object.values(dataset.hyperliquid.assetIdToCoin),
            ...FALLBACK_CRYPTO_COINS,
          ]),
        )

  const controllers: HummingbotControllerSpec[] = []

  for (const leg of analysis.portfolio.legs) {
    if (!Number.isFinite(leg.weight) || Math.abs(leg.weight) < 1e-4) continue
    const asset = assetById.get(leg.assetId)
    const coin =
      (asset ? mapCentaurAssetToHyperliquidCoin(asset, hlUniverse) : null) ??
      dataset.hyperliquid.assetIdToCoin[leg.assetId] ??
      leg.hlCoin

    if (!coin) continue

    const market = dataset.hyperliquid.markets[coin]
    const markPx = market?.markPx ?? leg.currentPrice ?? 0
    const weightPct = round2(Math.abs(leg.weight) * 100)
    const allocatedUsd = round2(Math.abs(leg.weight) * portfolioUsd)
    const tradingPair = `${coin}-USD`

    // Vol-scaled default stop/target when thesis wrongIfLevel/targetLevel isn't set
    const dailyVolPct = Math.max(1.5, leg.annualizedVolPct / Math.sqrt(365))
    const rawStopPct =
      leg.wrongIfLevel !== null && markPx > 0
        ? (Math.abs(markPx - leg.wrongIfLevel) / markPx) * 100
        : leg.stopDistancePct !== null && Math.abs(leg.stopDistancePct) > 0
          ? Math.abs(leg.stopDistancePct)
          : dailyVolPct * 2.2
    const stopLossPct = round2(Math.min(25, Math.max(1.5, rawStopPct)))

    const rawTakeProfitPct =
      leg.targetLevel !== null && markPx > 0
        ? (Math.abs(leg.targetLevel - markPx) / markPx) * 100
        : leg.targetUpsidePct !== null && leg.targetUpsidePct > 0
          ? leg.targetUpsidePct
          : stopLossPct * 2.0
    const takeProfitPct = round2(Math.min(60, Math.max(3, rawTakeProfitPct)))

    // Conservative vol-aware leverage capped by user maxLeverage & venue cap
    const venueMaxLev = market?.maxLeverage ?? maxLeverage
    const leverage = Math.min(
      maxLeverage,
      venueMaxLev,
      leg.annualizedVolPct > 75 ? 1 : leg.annualizedVolPct > 45 ? 2 : maxLeverage,
    )

    const suffix = leg.isFactorHedge ? 'factor_hedge' : leg.direction
    const controllerId = `metabook_${coin.toLowerCase()}_${suffix}`

    controllers.push({
      controllerId,
      controllerType: 'directional_trading',
      connectorName: 'hyperliquid_perpetual',
      tradingPair,
      coin,
      assetId: leg.assetId,
      symbol: leg.symbol,
      direction: leg.direction,
      weight: round4(leg.weight),
      weightPct,
      allocatedUsd,
      leverage,
      stopLossPct,
      takeProfitPct,
      timeLimitSeconds: leg.isFactorHedge ? 7 * 86_400 : 14 * 86_400,
      wrongIfLevel: leg.wrongIfLevel,
      targetLevel: leg.targetLevel,
      crowdingQuadrant: leg.crowdingQuadrant,
      isFactorHedge: leg.isFactorHedge,
    })
  }

  controllers.sort((a, b) => {
    if (a.isFactorHedge !== b.isFactorHedge) return a.isFactorHedge ? 1 : -1
    return b.allocatedUsd - a.allocatedUsd || a.coin.localeCompare(b.coin)
  })

  const totalAllocatedUsd = round2(
    controllers.reduce((sum, c) => sum + c.allocatedUsd, 0),
  )
  const cryptoGrossPct = round2((totalAllocatedUsd / portfolioUsd) * 100)

  const controllerDocs = controllers.map((c) => {
    const slDecimal = round4(c.stopLossPct / 100)
    const tpDecimal = round4(c.takeProfitPct / 100)
    const trailingActivate = round4(Math.max(0.015, tpDecimal * 0.45))
    const trailingDelta = round4(Math.max(0.008, slDecimal * 0.35))
    const sideCode = c.direction === 'long' ? 1 : -1

    return [
      `id: ${c.controllerId}`,
      `controller_name: metabook_directional_v2`,
      `controller_type: ${c.controllerType}`,
      `connector_name: ${c.connectorName}`,
      `trading_pair: ${c.tradingPair}`,
      `total_amount_quote: ${c.allocatedUsd.toFixed(2)}`,
      `leverage: ${c.leverage}`,
      `position_mode: ONEWAY`,
      `max_executors_per_side: 1`,
      `cooldown_time: 1800`,
      `signal_direction: ${sideCode} # ${c.direction.toUpperCase()} (${c.isFactorHedge ? 'Factor-Beta Hedge' : 'Superteam Alpha'})`,
      `target_weight: ${c.weight}`,
      `crowding_quadrant: ${c.crowdingQuadrant}`,
      `triple_barrier_config:`,
      `  stop_loss: ${slDecimal}`,
      `  take_profit: ${tpDecimal}`,
      `  time_limit: ${c.timeLimitSeconds}`,
      `  open_order_type: LIMIT`,
      `  take_profit_order_type: LIMIT`,
      `  stop_loss_order_type: MARKET`,
      `  time_limit_order_type: MARKET`,
      `  trailing_stop:`,
      `    activation_price: ${trailingActivate}`,
      `    trailing_delta: ${trailingDelta}`,
      `position_executor:`,
      `  side: ${c.direction === 'long' ? 'BUY' : 'SELL'}`,
      `  amount_quote: ${c.allocatedUsd.toFixed(2)}`,
      `  wrong_if_stop_px: ${c.wrongIfLevel === null ? 'null' : c.wrongIfLevel}`,
      `  thesis_target_px: ${c.targetLevel === null ? 'null' : c.targetLevel}`,
      `  is_factor_hedge: ${c.isFactorHedge}`,
    ].join('\n')
  })

  const headerComment = [
    `# Metabook Hummingbot V2 Directional Controllers (Powered by Centaur)`,
    `# Generated: ${analysis.computedAt}`,
    `# Superteam Pod: ${analysis.superteam.activePod.slug} (N_eff=${analysis.superteam.activePod.nEff.toFixed(2)})`,
    `# Active Regime: ${analysis.regime.label} | Target Vol: ${analysis.config.targetVolPct}% | Factor Hedge: ${analysis.config.factorHedgeEnabled}`,
    `# Disclosure: ${sanitizeSourceText(METABOOK_DISCLAIMER)}`,
  ].join('\n')

  const controllerYaml =
    controllerDocs.length > 0
      ? `${headerComment}\n---\n${controllerDocs.join('\n---\n')}\n`
      : `${headerComment}\n---\n# No Hyperliquid-mapped crypto legs active in current portfolio.\ncontrollers: []\n`

  const webhookBridgeYaml = [
    `# Metabook <-> Centaur Webhooks v2 HMAC-SHA256 Live Rebalance Bridge`,
    `bridge:`,
    `  name: metabook_centaur_webhook_bridge`,
    `  centaur_mode: ${dataset.provenance.centaurMode}`,
    `  receiver_url: ${yamlQuote(webhookUrl)}`,
    `  hummingbot_api_url: "http://localhost:8000"`,
    `  superteam_slug: ${yamlQuote(analysis.superteam.activePod.slug)}`,
    `  portfolio_usd: ${portfolioUsd.toFixed(2)}`,
    `  rebalance_threshold_bps: 75`,
    `security:`,
    `  signature_header: "Centaur-Signature"`,
    `  event_id_header: "Centaur-Event-Id"`,
    `  hmac_algorithm: "sha256"`,
    `  signing_secret_env: "CENTAUR_WEBHOOK_SECRET"`,
    `  previous_secret_env: "CENTAUR_WEBHOOK_PREVIOUS_SECRET"`,
    `  use_full_whsec_prefix: true`,
    `  timestamp_tolerance_seconds: 300`,
    `  idempotency_dedupe_ttl_hours: 168`,
    `subscribed_events:`,
    `  - "trade_event.created"`,
    `  - "trade_event.deleted"`,
    `  - "trade_event.price_finalized"`,
    `  - "thesis.ended"`,
    `  - "positioning.smart_money.updated"`,
    `  - "positioning.crowd_fade.updated"`,
    `  - "positioning.leaders_book.updated"`,
    `risk_guards:`,
    `  exclude_retrospective: true`,
    `  exclude_auto_generated: true`,
    `  filter_domain_tourists: ${analysis.config.filterDomainTourists}`,
    `  factor_hedge_enabled: ${analysis.config.factorHedgeEnabled}`,
    `  max_single_asset_weight: ${analysis.config.maxAssetWeight}`,
    `  kill_switch_on_thesis_invalidated: true`,
    `active_controllers:`,
    ...(controllers.length > 0
      ? controllers.map((c) => `  - ${c.controllerId}`)
      : ['  []']),
    '',
  ].join('\n')

  return {
    filename: 'metabook_v2_controllers.yml',
    language: 'yaml',
    controllerYaml,
    webhookBridgeYaml,
    controllers,
    summary: {
      totalControllers: controllers.length,
      totalAllocatedUsd,
      cryptoGrossPct,
      maxLeverage,
      webhookUrl,
      hmacSignatureHeader: 'Centaur-Signature',
      timestampToleranceSeconds: 300,
    },
    metadata: {
      generatedAt: analysis.computedAt,
      centaurMode: dataset.provenance.centaurMode,
      hyperliquidMode: dataset.provenance.hyperliquidMode,
      disclaimer: METABOOK_DISCLAIMER,
    },
  }
}
