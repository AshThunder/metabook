#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createMetabookMcpServer } from './server.js'

process.stdout.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EPIPE') {
    process.exit(0)
  }
})

async function main(): Promise<void> {
  const modeArg = process.argv.includes('--replay')
    ? ('replay' as const)
    : process.argv.includes('--live')
      ? ('live' as const)
      : ('auto' as const)

  const includeHyperliquid = !process.argv.includes('--no-hyperliquid')

  const server = createMetabookMcpServer({
    context: {
      loadOptions: {
        mode: modeArg,
        includeHyperliquid,
      },
    },
  })

  const transport = new StdioServerTransport()
  await server.connect(transport)

  // Write startup diagnostics strictly to stderr so stdout remains clean JSON-RPC 2.0
  const hasKey = Boolean(process.env.CENTAUR_API_KEY?.trim())
  process.stderr.write(
    `[metabook-mcp] Started stdio MCP server (mode=${modeArg}, centaurKey=${hasKey ? 'configured' : 'unset->replay'}, hyperliquid=${includeHyperliquid})\n`,
  )
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack || error.message : String(error)
  process.stderr.write(`[metabook-mcp] Fatal startup error: ${message}\n`)
  process.exit(1)
})
