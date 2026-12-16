'use client'

import { useEffect, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  Download,
  Play,
  Send,
  ShieldCheck,
  Terminal,
  Webhook,
  Zap,
} from 'lucide-react'
import type { X402EndpointSpec } from '@metabook/centaur-client'
import type { AdapterExportBundle } from '@metabook/adapters'
import type { VerifiedWebhookFeedEntry } from '@/lib/webhook-store'
import type { LanguageMode, WebhookFeedApiResponse } from '@/lib/types'
import {
  fmtBps,
  fmtCompactUsd,
  fmtNum,
  fmtPct,
  fmtPrice,
  fmtSignedPct,
  fmtUtcTimestamp,
  fmtWeightPct,
} from '@/lib/format'

interface ExecutionBridgeTabProps {
  adapters: AdapterExportBundle
  x402Catalog: readonly X402EndpointSpec[]
  portfolioUsd: number
  langMode: LanguageMode
  byokKey: string | null
  activeMode: 'live' | 'replay'
  onUpdatePortfolioUsd: (usd: number) => void
}

type ExportFormatTab =
  | 'quantconnect'
  | 'hummingbot'
  | 'tradingagents'
  | 'elizaos'
  | 'virtuals'
  | 'mcp'

interface McpToolCatalogItem {
  name: string
  title: string
  description: string
  category: string
  exampleArgs: Record<string, unknown>
}

const CAPITAL_PRESETS = [10_000, 50_000, 100_000, 250_000, 500_000, 1_000_000]

export function ExecutionBridgeTab({
  adapters,
  x402Catalog,
  portfolioUsd,
  langMode,
  byokKey,
  activeMode,
  onUpdatePortfolioUsd,
}: ExecutionBridgeTabProps) {
  const isPlain = langMode === 'plain'
  const { hyperliquid, paperExecutionPreview, quantConnect, hummingbot, agentEcosystem } = adapters

  const [paperExecutedId, setPaperExecutedId] = useState<string | null>(null)
  const [showBuilderJson, setShowBuilderJson] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const [webhookFeed, setWebhookFeed] = useState<VerifiedWebhookFeedEntry[]>([])
  const [webhookMeta, setWebhookMeta] = useState<{
    secretConfigured: boolean
    deduplicatorSize: number
  }>({ secretConfigured: false, deduplicatorSize: 0 })
  const [firingEvent, setFiringEvent] = useState<string | null>(null)
  const [webhookError, setWebhookError] = useState<string | null>(null)

  const [exportTab, setExportTab] = useState<ExportFormatTab>('quantconnect')

  const [mcpTools, setMcpTools] = useState<McpToolCatalogItem[]>([])
  const [selectedTool, setSelectedTool] = useState<string>('build_superteam')
  const [mcpArgsText, setMcpArgsText] = useState<string>(
    JSON.stringify({ superteamSize: 5, corrPenaltyLambda: 0.45 }, null, 2),
  )
  const [mcpRunning, setMcpRunning] = useState(false)
  const [mcpOutput, setMcpOutput] = useState<string | null>(null)
  const [mcpLatencyMs, setMcpLatencyMs] = useState<number | null>(null)
  const [mcpError, setMcpError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const loadInitial = async () => {
      try {
        const [whRes, mcpRes] = await Promise.all([
          fetch('/api/webhooks/centaur', { cache: 'no-store' }),
          fetch('/api/mcp/playground', { cache: 'no-store' }),
        ])
        if (active && whRes.ok) {
          const whData = (await whRes.json()) as WebhookFeedApiResponse
          setWebhookFeed(whData.events)
          setWebhookMeta({
            secretConfigured: whData.secretConfigured,
            deduplicatorSize: whData.deduplicatorSize,
          })
        }
        if (active && mcpRes.ok) {
          const mcpData = (await mcpRes.json()) as { tools: McpToolCatalogItem[] }
          if (Array.isArray(mcpData.tools) && mcpData.tools.length > 0) {
            setMcpTools(mcpData.tools)
            const first = mcpData.tools[0]!
            setSelectedTool(first.name)
            setMcpArgsText(JSON.stringify(first.exampleArgs ?? {}, null, 2))
          }
        }
      } catch {
        // non-blocking
      }
    }
    void loadInitial()
    return () => {
      active = false
    }
  }, [])

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(null), 1600)
    } catch {
      // clipboard blocked
    }
  }

  const downloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const fireSignedWebhook = async (
    eventType: 'trade_event.created' | 'thesis.ended' | 'positioning.smart_money.updated',
  ) => {
    setFiringEvent(eventType)
    setWebhookError(null)
    try {
      const res = await fetch('/api/webhooks/centaur?simulate=1', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ eventType }),
      })
      const json = (await res.json()) as {
        ok?: boolean
        feed?: VerifiedWebhookFeedEntry[]
        message?: string
      }
      if (!res.ok || !json.ok) {
        setWebhookError(json.message ?? `HTTP ${res.status}`)
      } else if (Array.isArray(json.feed)) {
        setWebhookFeed(json.feed)
        setWebhookMeta((m) => ({ ...m, deduplicatorSize: m.deduplicatorSize + 1 }))
      }
    } catch (e: unknown) {
      setWebhookError(e instanceof Error ? e.message : 'Failed to fire simulated webhook.')
    } finally {
      setFiringEvent(null)
    }
  }

  const invokeMcpTool = async () => {
    setMcpRunning(true)
    setMcpError(null)
    let parsedArgs: Record<string, unknown> = {}
    try {
      parsedArgs = mcpArgsText.trim() ? (JSON.parse(mcpArgsText) as Record<string, unknown>) : {}
    } catch {
      setMcpError('Arguments must be valid JSON.')
      setMcpRunning(false)
      return
    }

    try {
      const headers: Record<string, string> = { 'content-type': 'application/json' }
      if (byokKey) headers['x-centaur-api-key'] = byokKey

      const res = await fetch('/api/mcp/playground', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tool: selectedTool,
          args: parsedArgs,
          mode: activeMode,
        }),
      })
      const json = (await res.json()) as {
        ok?: boolean
        latencyMs?: number
        response?: unknown
        error?: { message?: string }
      }
      if (!res.ok || !json.ok) {
        setMcpError(json.error?.message ?? `HTTP ${res.status}`)
      } else {
        setMcpLatencyMs(json.latencyMs ?? null)
        setMcpOutput(JSON.stringify(json.response, null, 2))
      }
    } catch (e: unknown) {
      setMcpError(e instanceof Error ? e.message : 'Failed to execute MCP tool.')
    } finally {
      setMcpRunning(false)
    }
  }

  const activeExportSnippet = (() => {
    switch (exportTab) {
      case 'quantconnect':
        return {
          filename: quantConnect.filename,
          subtitle: `Lookahead-safe QuantConnect LEAN Python algorithm (${quantConnect.summary.activeLegs} legs)`,
          code: quantConnect.code,
        }
      case 'hummingbot':
        return {
          filename: hummingbot.filename,
          subtitle: `${hummingbot.summary.totalControllers} Hummingbot V2 Hyperliquid controllers + HMAC webhook bridge`,
          code: `${hummingbot.controllerYaml}\n\n# --- Centaur Webhook v2 Bridge Config ---\n${hummingbot.webhookBridgeYaml}`,
        }
      case 'tradingagents':
        return {
          filename: agentEcosystem.tradingAgents.filename,
          subtitle: agentEcosystem.tradingAgents.description,
          code: agentEcosystem.tradingAgents.code,
        }
      case 'elizaos':
        return {
          filename: agentEcosystem.elizaOs.filename,
          subtitle: agentEcosystem.elizaOs.description,
          code: agentEcosystem.elizaOs.code,
        }
      case 'virtuals':
        return {
          filename: agentEcosystem.virtualsGame.filename,
          subtitle: `${agentEcosystem.virtualsGame.description} (${x402Catalog.length} USDC-on-Base x402 endpoints)`,
          code: agentEcosystem.virtualsGame.code,
        }
      case 'mcp':
        return {
          filename: agentEcosystem.mcpClientConfig.filename,
          subtitle: agentEcosystem.mcpClientConfig.description,
          code: agentEcosystem.mcpClientConfig.code,
        }
    }
  })()

  const builderJson = JSON.stringify(
    {
      approveBuilderFee: hyperliquid.approveBuilderFeePayload,
      order: hyperliquid.orderActionPayload,
      bracketStops: hyperliquid.bracketOrdersPayload,
    },
    null,
    2,
  )

  return (
    <div className="space-y-4">
      {/* Section 1: 1-Click Trade Preview (Hyperliquid) */}
      <section className="toy-card bg-[#FFFFFF] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Zap className="h-5 w-5 text-[#0EA5E9]" strokeWidth={2.2} />
              <h2 className="font-display text-lg font-bold text-[#182230]">
                {isPlain
                  ? '1-Click Trade Preview (Hyperliquid)'
                  : 'Hyperliquid Perpetual Rebalance Ticket & Builder Code Payload'}
              </h2>
              <span className="rounded-lg border-2 border-[#182230] bg-[#E0F2FE] px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase text-[#0369A1]">
                {hyperliquid.hyperliquidMode === 'live' ? 'LIVE ORDER BOOK' : 'SNAPSHOT DEPTH'}
              </span>
            </div>
            <p className="mt-1 text-xs text-[#475569]">
              Pick your portfolio size to preview exact Hyperliquid crypto trades, live order-book
              slippage, automatic exit-if-wrong stops, and Builder Code order JSON.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-[#182230]">Portfolio Size:</span>
            <div className="inline-flex rounded-xl border-2 border-[#182230] bg-[#FFF9F0] p-0.5">
              {CAPITAL_PRESETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => onUpdatePortfolioUsd(amt)}
                  className={`rounded-lg px-2 py-1 font-mono-num text-[11px] font-bold transition ${
                    portfolioUsd === amt
                      ? 'bg-[#182230] text-[#FFF9F0]'
                      : 'text-[#475569] hover:text-[#182230]'
                  }`}
                >
                  {fmtCompactUsd(amt)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Ticket Summary KPI Row */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-xl border-2 border-[#182230] bg-[#FFF9F0] p-2.5">
            <div className="text-[10px] font-bold uppercase text-[#475569]">Crypto Order Size</div>
            <div className="mt-0.5 font-mono-num text-base font-extrabold text-[#182230]">
              {fmtCompactUsd(hyperliquid.totalMappedNotionalUsd)}
            </div>
            <div className="font-mono-num text-[10px] text-[#475569]">
              {hyperliquid.legs.length} Hyperliquid trades
            </div>
          </div>
          <div className="rounded-xl border-2 border-[#182230] bg-[#FFF9F0] p-2.5">
            <div className="text-[10px] font-bold uppercase text-[#475569]">Gross / Net</div>
            <div className="mt-0.5 font-mono-num text-base font-extrabold text-[#182230]">
              {fmtPct(hyperliquid.mappedGrossExposurePct, 0)}{' '}
              <span className="text-xs text-[#0369A1]">
                ({fmtSignedPct(hyperliquid.mappedNetExposurePct, 0)})
              </span>
            </div>
          </div>
          <div className="rounded-xl border-2 border-[#182230] bg-[#FFF9F0] p-2.5">
            <div className="text-[10px] font-bold uppercase text-[#475569]">Est. Slippage</div>
            <div className="mt-0.5 font-mono-num text-base font-extrabold text-[#B45309]">
              {fmtBps(hyperliquid.estimatedWeightedSlippageBps, 2)}
            </div>
            <div className="font-mono-num text-[10px] text-[#475569]">
              ${hyperliquid.estimatedTotalSlippageUsd.toFixed(2)} est.
            </div>
          </div>
          <div className="rounded-xl border-2 border-[#182230] bg-[#FFF9F0] p-2.5">
            <div className="text-[10px] font-bold uppercase text-[#475569]">Builder Fee</div>
            <div className="mt-0.5 font-mono-num text-base font-extrabold text-[#182230]">
              {hyperliquid.builderFeeBps} bps
            </div>
            <div className="font-mono-num text-[10px] text-[#475569]">
              ${hyperliquid.estimatedBuilderFeeUsd.toFixed(2)} est.
            </div>
          </div>
          <div className="flex flex-col justify-between rounded-xl border-2 border-[#182230] bg-[#ECFDF5] p-2.5">
            <button
              type="button"
              onClick={() => setPaperExecutedId(paperExecutionPreview.executionId)}
              className="toy-btn inline-flex w-full items-center justify-center gap-1.5 bg-[#10B981] px-3 py-1.5 text-xs text-[#FFFFFF] hover:bg-[#059669]"
            >
              <Play className="h-3.5 w-3.5" strokeWidth={2.2} />
              Execute Paper Rebalance
            </button>
            <button
              type="button"
              onClick={() => setShowBuilderJson((v) => !v)}
              className="mt-1.5 text-center font-mono-num text-[10px] font-bold text-[#0369A1] hover:underline"
            >
              {showBuilderJson ? 'Hide Order JSON' : 'Inspect Builder JSON'}
            </button>
          </div>
        </div>

        {/* Mapped Perp Legs Table */}
        <div className="mt-4 overflow-x-auto rounded-2xl border-2 border-[#182230]">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b-2 border-[#182230] bg-[#FEF3C7]/45 font-mono-num text-[10px] font-bold uppercase text-[#182230]">
                <th className="py-2 pl-3 pr-2">Hyperliquid Perp</th>
                <th className="px-2 py-2">Action</th>
                <th className="px-2 py-2 text-right">Slice</th>
                <th className="px-2 py-2 text-right">Order USD</th>
                <th className="px-2 py-2 text-right">Coins</th>
                <th className="px-2 py-2 text-right">Mark Price</th>
                <th className="px-2 py-2 text-right">Book Slippage</th>
                <th className="px-2 py-2 text-right">Exit Stop</th>
                <th className="py-2 pl-2 pr-3 text-right">Take Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] font-mono-num">
              {hyperliquid.legs.map((leg) => (
                <tr key={`${leg.coin}-${leg.isFactorHedge ? 'h' : 'a'}`} className="hover:bg-[#FFF9F0]">
                  <td className="py-2 pl-3 pr-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-extrabold text-[#182230]">{leg.coin}-PERP</span>
                      {leg.isFactorHedge ? (
                        <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[9px] font-bold text-[#92400E]">
                          HEDGE
                        </span>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <span
                      className={`rounded-lg border border-[#182230] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[#FFFFFF] ${
                        leg.side === 'buy' ? 'bg-[#10B981]' : 'bg-[#F43F5E]'
                      }`}
                    >
                      {leg.side}
                    </span>
                  </td>
                  <td className="px-2 py-2 text-right font-bold text-[#182230]">
                    {fmtWeightPct(leg.targetWeight, 1)}
                  </td>
                  <td className="px-2 py-2 text-right font-bold text-[#182230]">
                    {fmtCompactUsd(leg.notionalUsd)}
                  </td>
                  <td className="px-2 py-2 text-right text-[#334155]">
                    {leg.quantity.toFixed(Math.min(4, leg.szDecimals))}
                  </td>
                  <td className="px-2 py-2 text-right text-[#334155]">{fmtPrice(leg.markPx)}</td>
                  <td className="px-2 py-2 text-right">
                    <span className="font-bold text-[#0369A1]">
                      {leg.estimatedSlippageBps.toFixed(2)} bps
                    </span>
                    <span className="ml-1 text-[9px] text-[#64748B]">
                      ({leg.slippageSource === 'live_l2_book' ? 'L2' : 'est'})
                    </span>
                  </td>
                  <td className="px-2 py-2 text-right font-bold text-[#B45309]">
                    {fmtPrice(leg.stopLossPx)}
                  </td>
                  <td className="py-2 pl-2 pr-3 text-right font-bold text-[#047857]">
                    {fmtPrice(leg.takeProfitPx)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Unmapped TradFi Note */}
        {hyperliquid.unmappedTradFiLegs.length > 0 ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#475569]">
            <span className="font-bold text-[#182230]">
              Stocks / Macro Legs (exported to QuantConnect):
            </span>
            {hyperliquid.unmappedTradFiLegs.slice(0, 12).map((u) => (
              <span
                key={u.assetId}
                className="rounded-lg border border-[#182230]/25 bg-[#FFF9F0] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#182230]"
              >
                {u.symbol} {fmtWeightPct(u.weight, 1)} ({fmtCompactUsd(u.notionalUsd)})
              </span>
            ))}
            {hyperliquid.unmappedTradFiLegs.length > 12 ? (
              <span className="font-mono-num text-[10px] font-bold text-[#475569]">
                +{hyperliquid.unmappedTradFiLegs.length - 12} more
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Builder Code JSON Viewer (dark readable code pane inside comic frame) */}
        {showBuilderJson ? (
          <div className="mt-3 overflow-hidden rounded-2xl border-2 border-[#182230] bg-[#182230] p-3 text-[#F1F5F9]">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-mono-num text-[11px] font-bold text-[#38BDF8]">
                Hyperliquid Builder Code Payloads (approveBuilderFee + order + bracketStops)
              </span>
              <button
                type="button"
                onClick={() => void copyText('builder-json', builderJson)}
                className="inline-flex items-center gap-1 rounded-lg border border-[#334155] bg-[#0F172A] px-2.5 py-1 text-[11px] font-bold text-[#F1F5F9] hover:border-[#38BDF8]"
              >
                {copiedKey === 'builder-json' ? (
                  <Check className="h-3 w-3 text-[#10B981]" strokeWidth={2.2} />
                ) : (
                  <Copy className="h-3 w-3" strokeWidth={2.2} />
                )}
                Copy JSON
              </button>
            </div>
            <pre className="max-h-64 overflow-auto font-mono-num text-[11px] leading-relaxed text-[#E2E8F0]">
              {builderJson}
            </pre>
          </div>
        ) : null}

        {/* Interactive Paper Execution Blotter */}
        {paperExecutedId ? (
          <div className="mt-3 rounded-2xl border-2 border-[#182230] bg-[#ECFDF5] p-3.5 shadow-[3px_3px_0_#182230]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-[#059669]" strokeWidth={2.2} />
                <span className="font-display text-sm font-bold text-[#182230]">
                  Paper Rebalance Filled — Receipt {paperExecutionPreview.executionId}
                </span>
              </div>
              <span className="rounded-lg border border-[#182230] bg-[#FFFFFF] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#047857]">
                {paperExecutionPreview.fills.length} FILLS · {paperExecutionPreview.activeStopsCount}{' '}
                STOPS ARMED
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono-num text-xs sm:grid-cols-4">
              <div className="rounded-xl border-2 border-[#182230]/20 bg-[#FFFFFF] p-2">
                <div className="text-[10px] font-bold text-[#475569]">Filled Volume</div>
                <div className="font-extrabold text-[#182230]">
                  {fmtCompactUsd(paperExecutionPreview.totalNotionalFilledUsd)}
                </div>
              </div>
              <div className="rounded-xl border-2 border-[#182230]/20 bg-[#FFFFFF] p-2">
                <div className="text-[10px] font-bold text-[#475569]">Est. Exec Cost</div>
                <div className="font-extrabold text-[#B45309]">
                  ${paperExecutionPreview.totalExecutionCostUsd.toFixed(2)}
                </div>
              </div>
              <div className="rounded-xl border-2 border-[#182230]/20 bg-[#FFFFFF] p-2">
                <div className="text-[10px] font-bold text-[#475569]">Paper Equity</div>
                <div className="font-extrabold text-[#047857]">
                  $
                  {paperExecutionPreview.endingEquityUsd.toLocaleString('en-US', {
                    minimumFractionDigits: 2,
                  })}
                </div>
              </div>
              <div className="rounded-xl border-2 border-[#182230]/20 bg-[#FFFFFF] p-2">
                <div className="text-[10px] font-bold text-[#475569]">Leverage / Free Margin</div>
                <div className="font-extrabold text-[#0369A1]">
                  {fmtNum(paperExecutionPreview.grossLeverage, 2)}× ·{' '}
                  {fmtCompactUsd(paperExecutionPreview.freeMarginEstimateUsd)}
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {/* Section 2: Live Auto-Rebalance Alerts (Webhooks) */}
      <section className="toy-card bg-[#FFFFFF] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Webhook className="h-5 w-5 text-[#10B981]" strokeWidth={2.2} />
              <h2 className="font-display text-lg font-bold text-[#182230]">
                {isPlain
                  ? 'Live Auto-Rebalance Alerts (Webhooks)'
                  : 'Live Centaur Webhook v2 Auto-Rebalancer (/api/webhooks/centaur)'}
              </h2>
              <span className="rounded-lg border-2 border-[#182230] bg-[#ECFDF5] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#047857]">
                HMAC-SHA256 VERIFIED · DEDUPE ({webhookMeta.deduplicatorSize})
              </span>
            </div>
            <p className="mt-1 text-xs text-[#475569]">
              When a Dream-Team trader opens a position or an exit stop hits, Centaur pushes a
              cryptographically signed alert and Metabook recalculates your exact weight changes in
              real time.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                { type: 'trade_event.created', label: 'Simulate New Trade Alert' },
                { type: 'thesis.ended', label: 'Simulate Exit-Stop Alert' },
                {
                  type: 'positioning.smart_money.updated',
                  label: 'Simulate Smart-Money Shift',
                },
              ] as const
            ).map((btn) => (
              <button
                key={btn.type}
                type="button"
                disabled={firingEvent !== null}
                onClick={() => void fireSignedWebhook(btn.type)}
                className="toy-btn inline-flex items-center gap-1.5 bg-[#FFF9F0] px-2.5 py-1.5 text-xs text-[#182230] hover:bg-[#ECFDF5] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={2.2} />
                {firingEvent === btn.type
                  ? 'Verifying...'
                  : isPlain
                    ? btn.label
                    : `Fire ${btn.type}`}
              </button>
            ))}
          </div>
        </div>

        {webhookError ? (
          <div className="mt-3 rounded-xl border-2 border-[#F43F5E] bg-[#FFF1F2] p-2.5 text-xs font-bold text-[#BE123C]">
            {webhookError}
          </div>
        ) : null}

        {webhookFeed.length === 0 ? (
          <div className="mt-3 rounded-2xl border-2 border-dashed border-[#CBD5E1] bg-[#FFF9F0] p-5 text-center text-xs text-[#475569]">
            No alerts received yet. Click any{' '}
            <strong className="text-[#182230]">Simulate Alert</strong> button above to test live
            HMAC-SHA256 signature verification and see instant portfolio weight changes!
          </div>
        ) : (
          <div className="mt-3 space-y-2.5">
            {webhookFeed.slice(0, 5).map((ev) => (
              <div
                key={`${ev.eventId}-${ev.receivedAt}`}
                className="rounded-2xl border-2 border-[#182230] bg-[#FFF9F0] p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-lg border border-[#182230] bg-[#10B981] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#FFFFFF]">
                      <ShieldCheck className="h-3 w-3" strokeWidth={2.2} />
                      HMAC VERIFIED
                    </span>
                    <span className="font-mono-num font-bold text-[#0369A1]">{ev.eventType}</span>
                    <span className="font-mono-num text-[10px] text-[#64748B]">
                      id={ev.eventId} · seq={ev.sequence ?? '—'}
                    </span>
                  </div>
                  <span className="font-mono-num text-[10px] text-[#64748B]">
                    {fmtUtcTimestamp(ev.receivedAt)}
                  </span>
                </div>

                <div className="mt-1.5 font-bold text-[#182230]">{ev.headline}</div>
                <div className="mt-0.5 text-[11px] text-[#475569]">{ev.detail}</div>

                {ev.portfolioDeltas.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {ev.portfolioDeltas.map((d) => (
                      <div
                        key={`${ev.eventId}-${d.symbol}`}
                        className="rounded-xl border-2 border-[#182230]/25 bg-[#FFFFFF] px-2.5 py-1 font-mono-num text-[11px]"
                      >
                        <span className="font-extrabold text-[#182230]">{d.symbol}</span>{' '}
                        <span className="text-[#64748B]">
                          {fmtWeightPct(d.beforeWeight, 1)} → {fmtWeightPct(d.afterWeight, 1)}
                        </span>{' '}
                        <span
                          className={
                            d.deltaWeight >= 0
                              ? 'font-extrabold text-[#047857]'
                              : 'font-extrabold text-[#BE123C]'
                          }
                        >
                          ({fmtWeightPct(d.deltaWeight, 1)})
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Export to Trading Bots & AI Agents + Live AI Tool Tester (MCP) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className="toy-card flex flex-col bg-[#FFFFFF] p-4 xl:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Code2 className="h-5 w-5 text-[#0EA5E9]" strokeWidth={2.2} />
              <h3 className="font-display text-base font-bold text-[#182230]">
                {isPlain
                  ? 'Export to Trading Bots & AI Agents'
                  : '1-Click Production Ecosystem Exports'}
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void copyText(exportTab, activeExportSnippet.code)}
                className="toy-btn inline-flex items-center gap-1 bg-[#FFFFFF] px-2.5 py-1 text-xs text-[#182230] hover:bg-[#E0F2FE]"
              >
                {copiedKey === exportTab ? (
                  <Check className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={2.2} />
                ) : (
                  <Copy className="h-3.5 w-3.5" strokeWidth={2.2} />
                )}
                Copy
              </button>
              <button
                type="button"
                onClick={() => downloadFile(activeExportSnippet.filename, activeExportSnippet.code)}
                className="toy-btn inline-flex items-center gap-1 bg-[#FEF3C7] px-2.5 py-1 text-xs text-[#182230] hover:bg-[#FDE68A]"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={2.2} />
                Download
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {(
              [
                { id: 'quantconnect', label: 'QuantConnect LEAN' },
                { id: 'hummingbot', label: 'Hummingbot V2' },
                { id: 'tradingagents', label: 'TradingAgents' },
                { id: 'elizaos', label: 'ElizaOS' },
                { id: 'virtuals', label: 'Virtuals / x402' },
                { id: 'mcp', label: 'Claude / Cursor mcp.json' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setExportTab(t.id)}
                className={`rounded-xl border-2 px-2.5 py-1 font-mono-num text-[11px] font-bold transition ${
                  exportTab === t.id
                    ? 'border-[#182230] bg-[#182230] text-[#FFF9F0]'
                    : 'border-[#182230]/20 bg-[#FFF9F0] text-[#475569] hover:border-[#182230] hover:text-[#182230]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="mt-2.5 flex items-center justify-between text-[11px] text-[#475569]">
            <span>{activeExportSnippet.subtitle}</span>
            <span className="font-mono-num font-bold text-[#0369A1]">
              {activeExportSnippet.filename}
            </span>
          </div>

          <pre className="mt-2.5 max-h-[420px] flex-1 overflow-auto rounded-2xl border-2 border-[#182230] bg-[#182230] p-3.5 font-mono-num text-[11px] leading-relaxed text-[#E2E8F0]">
            {activeExportSnippet.code}
          </pre>
        </section>

        {/* Live AI Tool Tester (MCP) */}
        <section className="toy-card flex flex-col bg-[#FFFFFF] p-4 xl:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-[#F59E0B]" strokeWidth={2.2} />
              <h3 className="font-display text-base font-bold text-[#182230]">
                {isPlain ? 'Live AI Tool Tester (MCP)' : 'Live Meta-MCP Tool Playground (7 Tools)'}
              </h3>
            </div>
            <span className="rounded-lg border-2 border-[#182230] bg-[#FEF3C7] px-2 py-0.5 font-mono-num text-[10px] font-bold text-[#182230]">
              7 TOOLS
            </span>
          </div>
          <p className="mt-1 text-xs text-[#475569]">
            Test the exact 7 tools Claude, Cursor, and AI trading agents call on{' '}
            <code className="font-mono-num font-bold text-[#182230]">metabook-mcp</code> — live
            right here in your browser!
          </p>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {(mcpTools.length > 0
              ? mcpTools
              : [
                  { name: 'build_superteam', title: 'Build Superteam', description: '', category: 'superteam', exampleArgs: { superteamSize: 5 } },
                  { name: 'compute_metabook_portfolio', title: 'Compute Portfolio', description: '', category: 'portfolio', exampleArgs: { targetVolPct: 20 } },
                  { name: 'audit_thesis_reality', title: 'Audit Theses', description: '', category: 'theses', exampleArgs: { onlyFlipped: true } },
                  { name: 'check_crowding_gate', title: 'Check Crowding', description: '', category: 'crowding', exampleArgs: { onlyHyperliquidMapped: true } },
                  { name: 'analyze_trader_forensics', title: 'Trader Forensics', description: '', category: 'forensics', exampleArgs: { limit: 6 } },
                  { name: 'run_lag_backtest', title: 'Lag Backtest', description: '', category: 'backtest', exampleArgs: { entryLagHours: 1 } },
                  { name: 'export_strategy_adapter', title: 'Export Adapter', description: '', category: 'adapters', exampleArgs: { format: 'hyperliquid' } },
                ]
            ).map((tool) => (
              <button
                key={tool.name}
                type="button"
                onClick={() => {
                  setSelectedTool(tool.name)
                  setMcpArgsText(JSON.stringify(tool.exampleArgs ?? {}, null, 2))
                  setMcpError(null)
                }}
                className={`rounded-lg border-2 px-2 py-1 font-mono-num text-[10px] font-bold transition ${
                  selectedTool === tool.name
                    ? 'border-[#182230] bg-[#F59E0B] text-[#182230]'
                    : 'border-[#182230]/20 bg-[#FFF9F0] text-[#475569] hover:border-[#182230]'
                }`}
              >
                {tool.name}
              </button>
            ))}
          </div>

          <div className="mt-3 space-y-2">
            <label
              htmlFor="mcp-args-json"
              className="flex items-center justify-between text-[11px] font-bold text-[#182230]"
            >
              <span>Tool Arguments (JSON)</span>
              <span className="font-mono-num text-[10px] text-[#64748B]">
                POST /api/mcp/playground
              </span>
            </label>
            <textarea
              id="mcp-args-json"
              rows={4}
              value={mcpArgsText}
              onChange={(e) => setMcpArgsText(e.target.value)}
              spellCheck={false}
              className="w-full rounded-xl border-2 border-[#182230] bg-[#182230] p-2.5 font-mono-num text-xs text-[#E2E8F0] focus:ring-2 focus:ring-[#F59E0B] focus:outline-none"
            />

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={mcpRunning}
                onClick={() => void invokeMcpTool()}
                className="toy-btn inline-flex items-center gap-1.5 bg-[#F59E0B] px-3.5 py-1.5 text-xs text-[#182230] hover:bg-[#FBBF24] disabled:opacity-50"
              >
                <Terminal className="h-3.5 w-3.5" strokeWidth={2.2} />
                {mcpRunning ? 'Running Tool...' : `Run ${selectedTool}`}
              </button>

              {mcpLatencyMs !== null ? (
                <span className="rounded-lg border border-[#182230] bg-[#ECFDF5] px-2 py-0.5 font-mono-num text-[11px] font-bold text-[#047857]">
                  200 OK · {mcpLatencyMs}ms
                </span>
              ) : null}
            </div>
          </div>

          {mcpError ? (
            <div className="mt-2.5 rounded-xl border-2 border-[#F43F5E] bg-[#FFF1F2] p-2.5 text-xs font-bold text-[#BE123C]">
              {mcpError}
            </div>
          ) : null}

          <pre className="mt-3 max-h-[260px] flex-1 overflow-auto rounded-2xl border-2 border-[#182230] bg-[#182230] p-3 font-mono-num text-[11px] leading-relaxed text-[#E2E8F0]">
            {mcpOutput ??
              '// Click "Run" above to execute the live @metabook/mcp-server tool and inspect its sanitized JSON response.'}
          </pre>
        </section>
      </div>
    </div>
  )
}
