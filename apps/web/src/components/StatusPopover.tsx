'use client'

import { useEffect, useRef, useState } from 'react'
import { Activity, CheckCircle2, RefreshCw, Server, XCircle } from 'lucide-react'
import type { StatusApiResponse } from '@/lib/types'
import { fmtPrice, fmtSignedPct, fmtUtcTimestamp } from '@/lib/format'

interface StatusPopoverProps {
  open: boolean
  onClose: () => void
}

export function StatusPopover({ open, onClose }: StatusPopoverProps) {
  const [status, setStatus] = useState<StatusApiResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const fetchStatus = async () => {
    setLoading(true)
    setErr(null)
    try {
      const res = await fetch('/api/status', { cache: 'no-store' })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = (await res.json()) as StatusApiResponse
      setStatus(data)
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Status check failed')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (open) {
      void fetchStatus()
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    const onClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClickOutside)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClickOutside)
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      ref={panelRef}
      className="toy-card absolute right-0 top-full z-40 mt-2 w-[340px] max-w-[92vw] p-4"
    >
      <div className="flex items-center justify-between border-b-2 border-[#182230]/15 pb-2.5">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-[#0EA5E9]" strokeWidth={2.2} />
          <span className="font-display text-sm font-bold text-[#182230]">
            Live Connection Proof
          </span>
        </div>
        <button
          type="button"
          onClick={() => void fetchStatus()}
          disabled={loading}
          className="inline-flex items-center gap-1 rounded-lg border-2 border-[#182230] bg-[#FEF3C7] px-2 py-0.5 text-[11px] font-bold text-[#182230] hover:bg-[#FDE68A]"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} strokeWidth={2.2} />
          Ping
        </button>
      </div>

      {err ? (
        <div className="mt-3 rounded-xl border-2 border-[#F43F5E] bg-[#FFF1F2] p-2.5 text-xs font-medium text-[#BE123C]">
          {err}
        </div>
      ) : null}

      {loading && !status ? (
        <div className="mt-3 space-y-2">
          <div className="h-12 animate-pulse rounded-xl bg-[#FEF3C7]/60" />
          <div className="h-12 animate-pulse rounded-xl bg-[#E0F2FE]/60" />
          <div className="h-10 animate-pulse rounded-xl bg-[#ECFDF5]/60" />
        </div>
      ) : status ? (
        <div className="mt-3 space-y-2.5 text-xs">
          {/* Centaur /healthz */}
          <div className="rounded-xl border-2 border-[#182230] bg-[#FFF9F0] p-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#182230]">Centaur API (/healthz)</span>
              <span className="inline-flex items-center gap-1 font-mono-num text-[11px] font-bold">
                {status.centaur.reachable ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#10B981]" strokeWidth={2.2} />
                    <span className="text-[#047857]">{status.centaur.latencyMs}ms</span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-3.5 w-3.5 text-[#F43F5E]" strokeWidth={2.2} />
                    <span className="text-[#BE123C]">OFFLINE</span>
                  </>
                )}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-[#475569]">
              <span>Server API Key</span>
              <span className="font-mono-num font-bold text-[#182230]">
                {status.serverApiKeyConfigured ? 'LIVE CONFIGURED' : 'KEY / DEMO MODE'}
              </span>
            </div>
          </div>

          {/* Hyperliquid /info */}
          <div className="rounded-xl border-2 border-[#182230] bg-[#E0F2FE]/45 p-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[#182230]">Hyperliquid Exchange (Live)</span>
              <span className="inline-flex items-center gap-1 font-mono-num text-[11px] font-bold">
                {status.hyperliquid.reachable ? (
                  <>
                    <Activity className="h-3.5 w-3.5 text-[#0EA5E9]" strokeWidth={2.2} />
                    <span className="text-[#0369A1]">{status.hyperliquid.latencyMs}ms</span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-3.5 w-3.5 text-[#F59E0B]" strokeWidth={2.2} />
                    <span className="text-[#B45309]">FALLBACK</span>
                  </>
                )}
              </span>
            </div>
            <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-[#475569]">
              <span>Live Perp Markets</span>
              <span className="text-right font-mono-num font-bold text-[#182230]">
                {status.hyperliquid.coinCount} coins
              </span>
              <span>BTC Price / Funding</span>
              <span className="text-right font-mono-num font-bold text-[#182230]">
                {fmtPrice(status.hyperliquid.btcMarkPx)} ·{' '}
                {fmtSignedPct(status.hyperliquid.btcFundingAnnualizedPct)}
              </span>
            </div>
          </div>

          {/* x402 + Webhooks */}
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl border-2 border-[#182230] bg-[#FFFFFF] p-2">
              <div className="text-[#475569]">x402 Pay-Per-Call</div>
              <div className="mt-0.5 font-mono-num font-bold text-[#182230]">
                {status.x402.endpointCount} endpoints
              </div>
            </div>
            <div className="rounded-xl border-2 border-[#182230] bg-[#FFFFFF] p-2">
              <div className="text-[#475569]">Webhook Alerts</div>
              <div className="mt-0.5 font-mono-num font-bold text-[#182230]">
                {status.webhooks.secretConfigured ? 'LIVE SECRET' : 'SIM READY'}
              </div>
            </div>
          </div>

          <div className="border-t border-[#E2E8F0] pt-2 font-mono-num text-[10px] text-[#64748B]">
            Checked: {fmtUtcTimestamp(status.serverTimeUtc)}
          </div>
        </div>
      ) : null}
    </div>
  )
}
