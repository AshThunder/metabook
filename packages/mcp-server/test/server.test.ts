import { createReplaySnapshot } from '@metabook/centaur-client'
import { runMetabookAnalysis } from '@metabook/quant-engine'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { createMetabookMcpServer } from '../src/server.js'
import {
  METABOOK_MCP_TOOLS,
  getMetabookMcpResources,
  readMetabookMcpResource,
} from '../src/tools.js'

describe('@metabook/mcp-server — MCP Resources & SDK Protocol Round-Trip', () => {
  const dataset = createReplaySnapshot()
  const analysis = runMetabookAnalysis(dataset)
  const ctx = { dataset, analysis }

  it('returns both methodology and provenance resources via getMetabookMcpResources', async () => {
    const resources = await getMetabookMcpResources(ctx)

    const methodology = resources['metabook://methodology/formulas']
    expect(methodology.mimeType).toBe('application/json')
    const parsedMethod = JSON.parse(methodology.text) as {
      formulaAudits: Array<{ id: string; formulaLatex: string }>
      attribution: string
      disclaimer: string
    }
    expect(parsedMethod.formulaAudits).toHaveLength(8)
    expect(parsedMethod.attribution).toContain('Centaur')
    expect(parsedMethod.disclaimer).toContain('Centaur')

    const provenance = resources['metabook://status/provenance']
    const parsedProv = JSON.parse(provenance.text) as {
      provenance: { centaurMode: string; hyperliquidMode: string }
      datasetCounts: { traders: number; assets: number; theses: number }
      tools: unknown[]
    }
    expect(parsedProv.provenance.centaurMode).toBe('replay')
    expect(parsedProv.datasetCounts.traders).toBeGreaterThanOrEqual(18)
    expect(parsedProv.datasetCounts.assets).toBeGreaterThanOrEqual(16)
    expect(parsedProv.tools).toHaveLength(7)
  })

  it('reads resources by URI and rejects unknown URIs cleanly', async () => {
    const res = await readMetabookMcpResource('metabook://status/provenance', ctx)
    expect(res.uri).toBe('metabook://status/provenance')
    await expect(
      readMetabookMcpResource('metabook://unknown/resource', ctx),
    ).rejects.toThrow(/Unknown Metabook MCP resource URI/)
  })

  it('serves listTools and listResources over real MCP SDK InMemoryTransport', async () => {
    const server = createMetabookMcpServer({ context: ctx })
    const client = new Client({ name: 'metabook-test-client', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])

    try {
      const toolsList = await client.listTools()
      expect(toolsList.tools.map((t) => t.name)).toEqual(
        METABOOK_MCP_TOOLS.map((t) => t.name),
      )

      const resourcesList = await client.listResources()
      expect(resourcesList.resources.map((r) => r.uri)).toEqual([
        'metabook://methodology/formulas',
        'metabook://status/provenance',
      ])
    } finally {
      await client.close()
      await server.close()
    }
  })

  it('executes every tool exampleArgs over real MCP SDK protocol cleanly', async () => {
    const server = createMetabookMcpServer({ context: ctx })
    const client = new Client({ name: 'metabook-test-client', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])

    try {
      for (const toolDef of METABOOK_MCP_TOOLS) {
        const res = await client.callTool({
          name: toolDef.name,
          arguments: toolDef.exampleArgs,
        })
        expect(res.isError).not.toBe(true)
        const content = res.content as Array<{ type: string; text: string }>
        expect(content.length).toBeGreaterThanOrEqual(1)
        const payload = JSON.parse(content[0]!.text) as {
          tool: string
          attribution: string
          disclaimer: string
          result: unknown
        }
        expect(payload.tool).toBe(toolDef.name)
        expect(payload.attribution).toContain('Centaur')
        expect(payload.disclaimer).toContain('Centaur')
        expect(payload.result).toBeDefined()
      }
    } finally {
      await client.close()
      await server.close()
    }
  })

  it('reads both MCP resources over real MCP SDK protocol', async () => {
    const server = createMetabookMcpServer({ context: ctx })
    const client = new Client({ name: 'metabook-test-client', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])

    try {
      const formulas = await client.readResource({
        uri: 'metabook://methodology/formulas',
      })
      const firstContent = formulas.contents[0] as { uri: string; text: string }
      expect(firstContent.uri).toBe('metabook://methodology/formulas')
      expect(JSON.parse(firstContent.text).formulaAudits).toHaveLength(8)

      const prov = await client.readResource({
        uri: 'metabook://status/provenance',
      })
      const provContent = prov.contents[0] as { uri: string; text: string }
      expect(provContent.uri).toBe('metabook://status/provenance')
      expect(JSON.parse(provContent.text).provenance.centaurMode).toBe('replay')
    } finally {
      await client.close()
      await server.close()
    }
  })

  it('returns MCP error on invalid tool arguments without crashing the server', async () => {
    const server = createMetabookMcpServer({ context: ctx })
    const client = new Client({ name: 'metabook-test-client', version: '1.0.0' })
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])

    try {
      const invalidRes = await client.callTool({
        name: 'build_superteam',
        arguments: { superteamSize: 50 },
      })
      expect(invalidRes.isError).toBe(true)

      // Server remains healthy for subsequent valid calls
      const validRes = await client.callTool({
        name: 'check_crowding_gate',
        arguments: { assetSymbol: 'BTC' },
      })
      expect(validRes.isError).not.toBe(true)
    } finally {
      await client.close()
      await server.close()
    }
  })
})
