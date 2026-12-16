import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  METABOOK_MCP_RESOURCE_SPECS,
  METABOOK_MCP_TOOLS,
  TOOL_INPUT_SCHEMAS,
  executeMetabookMcpTool,
  readMetabookMcpResource,
  type MetabookMcpExecutionContext,
} from './tools.js'

export interface CreateMetabookMcpServerOptions {
  name?: string
  version?: string
  context?: MetabookMcpExecutionContext
}

/**
 * Instantiates a configured MCP SDK `McpServer` registering all 7 calibrated
 * Metabook quant tools and both methodology/provenance MCP resources.
 */
export function createMetabookMcpServer(
  options: CreateMetabookMcpServerOptions = {},
): McpServer {
  const server = new McpServer(
    {
      name: options.name ?? 'metabook-mcp',
      version: options.version ?? '1.0.0',
    },
    {
      capabilities: {
        tools: {},
        resources: {},
      },
    },
  )

  for (const toolDef of METABOOK_MCP_TOOLS) {
    const zodSchema = TOOL_INPUT_SCHEMAS[toolDef.name]
    server.registerTool(
      toolDef.name,
      {
        title: toolDef.title,
        description: toolDef.description,
        inputSchema: zodSchema.shape,
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
      },
      async (args: Record<string, unknown>) => {
        try {
          const response = await executeMetabookMcpTool(
            toolDef.name,
            args ?? {},
            options.context,
          )
          return {
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify(response, null, 2),
              },
            ],
          }
        } catch (error: unknown) {
          const message =
            error instanceof Error ? error.message : 'Unexpected tool execution failure.'
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify(
                  {
                    error: message,
                    tool: toolDef.name,
                  },
                  null,
                  2,
                ),
              },
            ],
          }
        }
      },
    )
  }

  for (const spec of METABOOK_MCP_RESOURCE_SPECS) {
    server.registerResource(
      spec.name,
      spec.uri,
      {
        description: spec.description,
        mimeType: spec.mimeType,
      },
      async (uri) => {
        const content = await readMetabookMcpResource(uri.href, options.context)
        return {
          contents: [
            {
              uri: content.uri,
              mimeType: content.mimeType,
              text: content.text,
            },
          ],
        }
      },
    )
  }

  return server
}
