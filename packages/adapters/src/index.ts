import { METABOOK_DISCLAIMER, type MetabookDataset } from '@metabook/centaur-client'
import type { MetabookAnalysis } from '@metabook/quant-engine'
import { generateHummingbotBundle } from './hummingbot.js'
import {
  buildHyperliquidRebalanceTicket,
  simulatePaperExecution,
} from './hyperliquid-ticket.js'
import { generateQuantConnectCode } from './quantconnect.js'
import { generateAgentEcosystemBundle } from './tradingagents.js'
import type { AdapterExportBundle, AdapterOptions } from './types.js'

export * from './types.js'
export * from './quantconnect.js'
export * from './hummingbot.js'
export * from './hyperliquid-ticket.js'
export * from './tradingagents.js'

/**
 * Generates the complete multi-ecosystem execution & integration export bundle
 * (QuantConnect LEAN, Hummingbot V2 YAML, Hyperliquid Builder Code ticket + paper
 * simulation, and TradingAgents / ElizaOS / Virtuals GAME / Claude-Cursor MCP configs).
 */
export function generateAllAdapters(
  dataset: MetabookDataset,
  analysis: MetabookAnalysis,
  options: AdapterOptions = {},
): AdapterExportBundle {
  const portfolioUsd =
    typeof options.portfolioUsd === 'number' &&
    Number.isFinite(options.portfolioUsd) &&
    options.portfolioUsd > 0
      ? Math.round(options.portfolioUsd * 100) / 100
      : 100_000

  const quantConnect = generateQuantConnectCode(dataset, analysis, options)
  const hummingbot = generateHummingbotBundle(dataset, analysis, options)
  const hyperliquid = buildHyperliquidRebalanceTicket(dataset, analysis, options)
  const paperExecutionPreview = simulatePaperExecution(hyperliquid)
  const agentEcosystem = generateAgentEcosystemBundle(dataset, analysis, options)

  return {
    generatedAt: analysis.computedAt,
    portfolioUsd,
    quantConnect,
    hummingbot,
    hyperliquid,
    paperExecutionPreview,
    agentEcosystem,
    disclaimer: METABOOK_DISCLAIMER,
  }
}
