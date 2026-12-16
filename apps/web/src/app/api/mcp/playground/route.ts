import { NextResponse } from 'next/server'
import { CentaurApiError, type CentaurDataMode } from '@metabook/centaur-client'
import {
  METABOOK_MCP_RESOURCE_SPECS,
  METABOOK_MCP_TOOLS,
  MetabookMcpUnknownToolError,
  MetabookMcpValidationError,
  executeMetabookMcpTool,
} from '@metabook/mcp-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET() {
  return NextResponse.json(
    {
      server: 'metabook-mcp',
      poweredBy: 'Centaur',
      tools: METABOOK_MCP_TOOLS,
      resources: METABOOK_MCP_RESOURCE_SPECS,
      serverTimeUtc: new Date().toISOString(),
    },
    { headers: { 'cache-control': 'no-store' } },
  )
}

interface PlaygroundPostBody {
  tool?: string
  args?: Record<string, unknown>
  mode?: CentaurDataMode | 'auto'
}

export async function POST(req: Request) {
  let body: PlaygroundPostBody
  try {
    body = (await req.json()) as PlaygroundPostBody
  } catch {
    return NextResponse.json(
      { error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } },
      { status: 400 },
    )
  }

  const toolName = typeof body.tool === 'string' ? body.tool.trim() : ''
  if (!toolName) {
    return NextResponse.json(
      { error: { code: 'MISSING_TOOL', message: 'Provide a valid MCP tool name.' } },
      { status: 400 },
    )
  }

  const byokApiKey = req.headers.get('x-centaur-api-key')?.trim() || undefined
  const mode: CentaurDataMode | 'auto' =
    body.mode === 'live' || body.mode === 'replay' ? body.mode : 'auto'

  const t0 = performance.now()
  try {
    const response = await executeMetabookMcpTool(toolName, body.args ?? {}, {
      loadOptions: {
        mode,
        byokApiKey,
        includeHyperliquid: true,
      },
    })

    return NextResponse.json(
      {
        ok: true,
        latencyMs: Math.round(performance.now() - t0),
        response,
      },
      { headers: { 'cache-control': 'no-store' } },
    )
  } catch (err: unknown) {
    if (err instanceof MetabookMcpUnknownToolError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message } },
        { status: 404 },
      )
    }
    if (err instanceof MetabookMcpValidationError) {
      return NextResponse.json(
        { error: { code: err.code, message: err.message, issues: err.issues } },
        { status: 400 },
      )
    }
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
    return NextResponse.json(
      {
        error: {
          code: 'MCP_EXECUTION_ERROR',
          message: err instanceof Error ? err.message : 'Failed to execute MCP tool.',
        },
      },
      { status: 500 },
    )
  }
}
