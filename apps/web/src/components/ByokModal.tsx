'use client'

import { useState } from 'react'
import { AlertTriangle, KeyRound, ShieldCheck, Unplug, X } from 'lucide-react'

interface ByokModalProps {
  open: boolean
  onClose: () => void
  hasActiveKey: boolean
  serverApiKeyConfigured: boolean
  activeMode: 'live' | 'replay'
  onConnectKey: (key: string) => Promise<string | null>
  onDisconnectKey: () => void
  onSwitchMode: (mode: 'live' | 'replay') => Promise<void>
}

export function ByokModal({
  open,
  onClose,
  hasActiveKey,
  serverApiKeyConfigured,
  activeMode,
  onConnectKey,
  onDisconnectKey,
  onSwitchMode,
}: ByokModalProps) {
  const [inputKey, setInputKey] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  if (!open) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = inputKey.trim()
    if (!trimmed) {
      setErrorMsg('Enter your Centaur v2 API key to connect live data.')
      return
    }
    setSubmitting(true)
    setErrorMsg(null)
    const err = await onConnectKey(trimmed)
    setSubmitting(false)
    if (err) {
      setErrorMsg(err)
    } else {
      setInputKey('')
      onClose()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182230]/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="byok-modal-title"
    >
      <div className="toy-card w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between border-b-2 border-[#182230] bg-[#FEF3C7] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="h-5 w-5 text-[#182230]" strokeWidth={2.2} />
            <h2 id="byok-modal-title" className="font-display text-lg font-bold text-[#182230]">
              Connect Your Centaur API Key
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border-2 border-[#182230] bg-[#FFFFFF] p-1 text-[#182230] transition hover:bg-[#FFF1F2]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </div>

        <div className="space-y-4 bg-[#FFF9F0] p-5">
          <div className="flex items-start gap-2.5 rounded-xl border-2 border-[#182230] bg-[#ECFDF5] p-3 text-xs text-[#182230]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#059669]" strokeWidth={2.2} />
            <div className="space-y-1">
              <p className="font-bold">Zero-Storage Privacy Guarantee</p>
              <p className="leading-relaxed text-[#334155]">
                Your key stays strictly in this browser tab’s memory, is sent only via the{' '}
                <code className="rounded bg-[#FFFFFF] px-1 font-mono-num font-semibold text-[#0369A1]">
                  x-centaur-api-key
                </code>{' '}
                header, and is never saved to browser storage, cookies, or logs. Refreshing the tab
                clears it completely.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl border-2 border-[#182230] bg-[#FFFFFF] p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                Active Data Mode
              </div>
              <div className="mt-1 font-mono-num text-sm font-bold text-[#182230]">
                {activeMode === 'live' ? 'LIVE CENTAUR V2' : 'DEMO + LIVE PRICES'}
              </div>
            </div>
            <div className="rounded-xl border-2 border-[#182230] bg-[#FFFFFF] p-3">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                Server Env Key
              </div>
              <div className="mt-1 font-mono-num text-sm font-bold text-[#182230]">
                {serverApiKeyConfigured ? 'READY' : 'NOT SET'}
              </div>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="centaur-byok-input"
                className="block text-xs font-bold text-[#182230]"
              >
                Centaur REST API v2 Key
              </label>
              <input
                id="centaur-byok-input"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={inputKey}
                onChange={(e) => setInputKey(e.target.value)}
                placeholder="cntr_live_..."
                className="w-full rounded-xl border-2 border-[#182230] bg-[#FFFFFF] px-3 py-2 font-mono-num text-sm text-[#182230] placeholder:text-[#94A3B8] focus:ring-2 focus:ring-[#0EA5E9] focus:outline-none"
              />
              <p className="text-[11px] text-[#475569]">
                If a live key fails, Metabook shows the exact Centaur error — we never silently fake
                live data with demo snapshots.
              </p>
            </div>

            {errorMsg ? (
              <div className="flex items-start gap-2 rounded-xl border-2 border-[#F43F5E] bg-[#FFF1F2] p-3 text-xs font-medium text-[#BE123C]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2.2} />
                <span>{errorMsg}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                {hasActiveKey ? (
                  <button
                    type="button"
                    onClick={() => {
                      onDisconnectKey()
                      onClose()
                    }}
                    className="toy-btn inline-flex items-center gap-1.5 bg-[#FFF1F2] px-3 py-1.5 text-xs text-[#BE123C]"
                  >
                    <Unplug className="h-3.5 w-3.5" strokeWidth={2.2} />
                    Disconnect Key
                  </button>
                ) : null}
                {activeMode === 'live' ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await onSwitchMode('replay')
                      onClose()
                    }}
                    className="toy-btn bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#182230] hover:bg-[#E0F2FE]"
                  >
                    Switch to Demo + Live Prices
                  </button>
                ) : serverApiKeyConfigured ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await onSwitchMode('live')
                      onClose()
                    }}
                    className="toy-btn bg-[#ECFDF5] px-3 py-1.5 text-xs text-[#047857]"
                  >
                    Use Live Server Key
                  </button>
                ) : null}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="toy-btn bg-[#10B981] px-4 py-1.5 text-xs text-[#FFFFFF] hover:bg-[#059669] disabled:opacity-50"
              >
                {submitting ? 'Verifying Live...' : 'Connect Live Session'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
