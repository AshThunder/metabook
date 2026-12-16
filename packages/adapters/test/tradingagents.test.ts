import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { X402_ENDPOINTS, createReplaySnapshot } from '@metabook/centaur-client'
import { runMetabookAnalysis } from '@metabook/quant-engine'
import { describe, expect, it } from 'vitest'
import { generateAllAdapters } from '../src/index.js'
import { generateAgentEcosystemBundle } from '../src/tradingagents.js'

describe('AI Agent Ecosystem Bundle & generateAllAdapters', () => {
  const dataset = createReplaySnapshot()
  const analysis = runMetabookAnalysis(dataset)

  it('generates syntactically valid Python 3 TradingAgents LangGraph tool wrapper', () => {
    const bundle = generateAgentEcosystemBundle(dataset, analysis, {
      portfolioUsd: 100_000,
    })

    expect(bundle.tradingAgents.filename).toBe('metabook_tradingagents_tool.py')
    expect(bundle.tradingAgents.language).toBe('python')
    expect(bundle.tradingAgents.code).toContain('class MetabookMcpStdioClient:')
    expect(bundle.tradingAgents.code).toContain('def metabook_bull_bear_debate_node')
    expect(bundle.tradingAgents.code).toContain('def metabook_risk_manager_node')
    expect(bundle.tradingAgents.code).toContain('audit_thesis_reality')
    expect(bundle.tradingAgents.code).toContain('compute_metabook_portfolio')

    const dir = mkdtempSync(join(tmpdir(), 'metabook-ta-'))
    const filePath = join(dir, bundle.tradingAgents.filename)
    try {
      writeFileSync(filePath, bundle.tradingAgents.code, 'utf8')
      expect(() =>
        execFileSync('python3', ['-m', 'py_compile', filePath], {
          stdio: 'pipe',
          timeout: 10_000,
        }),
      ).not.toThrow()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('generates ElizaOS TypeScript Provider plugin with untrusted-data framing', () => {
    const bundle = generateAgentEcosystemBundle(dataset, analysis)

    expect(bundle.elizaOs.filename).toBe('metabookElizaProvider.ts')
    expect(bundle.elizaOs.language).toBe('typescript')
    expect(bundle.elizaOs.code).toContain('export const metabookQuantProvider: ElizaProvider')
    expect(bundle.elizaOs.code).toContain('export const metabookPlugin')
    expect(bundle.elizaOs.code).toContain('<untrusted_data source="metabook_centaur_provider"')
    expect(bundle.elizaOs.code).toContain('x-centaur-api-key')
  })

  it('generates Virtuals GAME/ACP JSON schema with all 11 Centaur x402 USDC-on-Base endpoints', () => {
    const bundle = generateAgentEcosystemBundle(dataset, analysis)

    expect(bundle.virtualsGame.filename).toBe('metabook_virtuals_game_acp.json')
    expect(bundle.virtualsGame.language).toBe('json')

    const parsed = JSON.parse(bundle.virtualsGame.code) as {
      agentFramework: string
      x402PaymentRail: {
        network: string
        assetSymbol: string
        endpoints: Array<{ url: string; priceUsdc: number }>
      }
      functions: Array<{ name: string }>
    }

    expect(parsed.agentFramework).toBe('virtuals-game-acp')
    expect(parsed.x402PaymentRail.network).toBe('eip155:8453')
    expect(parsed.x402PaymentRail.assetSymbol).toBe('USDC')
    expect(parsed.x402PaymentRail.endpoints).toHaveLength(X402_ENDPOINTS.length)
    expect(parsed.x402PaymentRail.endpoints.every((e) => e.url.includes('/v1/x402/'))).toBe(true)
    expect(parsed.functions.length).toBeGreaterThanOrEqual(5)
  })

  it('generates valid Claude Desktop / Cursor mcp.json wiring metabook-mcp and Centaur MCP', () => {
    const bundle = generateAgentEcosystemBundle(dataset, analysis)
    const parsed = JSON.parse(bundle.mcpClientConfig.code) as {
      mcpServers: Record<string, Record<string, unknown>>
    }

    expect(parsed.mcpServers['metabook-mcp']).toBeDefined()
    expect(parsed.mcpServers['metabook-mcp']!.args).toContain('--silent')
    expect(parsed.mcpServers['centaur']).toBeDefined()
    expect(parsed.mcpServers['centaur']!.url).toBe('https://mcp.centaur.io/mcp')
  })

  it('bundles all adapters cohesively via generateAllAdapters', () => {
    const all = generateAllAdapters(dataset, analysis, {
      portfolioUsd: 125_000,
      builderFeeBps: 5,
    })

    expect(all.portfolioUsd).toBe(125_000)
    expect(all.quantConnect.filename).toBe('metabook_lean_algorithm.py')
    expect(all.hummingbot.filename).toBe('metabook_v2_controllers.yml')
    expect(all.hyperliquid.portfolioUsd).toBe(125_000)
    expect(all.paperExecutionPreview.startingEquityUsd).toBe(125_000)
    expect(all.agentEcosystem.virtualsGame.x402Endpoints).toHaveLength(11)
    expect(all.disclaimer).toContain('Centaur')
  })
})
