'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  Cpu,
  Layers,
  Scale,
  Users,
} from 'lucide-react'
import type { MetabookConfig } from '@metabook/quant-engine'
import type {
  LanguageMode,
  MetabookApiErrorResponse,
  MetabookApiResponse,
  TerminalTab,
} from '@/lib/types'
import { ByokModal } from './ByokModal'
import { CommandDeckTab } from './CommandDeckTab'
import { ComplianceFooter } from './ComplianceFooter'
import { ExecutionBridgeTab } from './ExecutionBridgeTab'
import { HonestBacktesterTab } from './HonestBacktesterTab'
import { MathMethodologyDrawer } from './MathMethodologyDrawer'
import { ShareReceiptModal, type ReceiptCardType } from './ShareReceiptModal'
import { SuperteamLabTab } from './SuperteamLabTab'
import { ThesisRealityTab } from './ThesisRealityTab'
import { TopCommandBar } from './TopCommandBar'

interface TerminalAppProps {
  initialData: MetabookApiResponse
  initialConfig?: Partial<MetabookConfig>
}

const TABS: Array<{
  id: TerminalTab
  plainLabel: string
  quantLabel: string
  shortLabel: string
  keyHint: string
  icon: typeof Layers
}> = [
  {
    id: 'command',
    plainLabel: "Today's Portfolio",
    quantLabel: 'Command Deck',
    shortLabel: 'Portfolio',
    keyHint: '1',
    icon: Layers,
  },
  {
    id: 'superteam',
    plainLabel: 'Dream Team',
    quantLabel: 'Superteam Lab',
    shortLabel: 'Team',
    keyHint: '2',
    icon: Users,
  },
  {
    id: 'theses',
    plainLabel: 'Loudest vs. Smartest',
    quantLabel: 'Thesis Reality Check',
    shortLabel: 'Debates',
    keyHint: '3',
    icon: Scale,
  },
  {
    id: 'backtest',
    plainLabel: 'Real-World Test',
    quantLabel: 'Honest Backtester',
    shortLabel: 'Test',
    keyHint: '4',
    icon: BarChart3,
  },
  {
    id: 'execution',
    plainLabel: 'Trade & Bots',
    quantLabel: 'Execution & Ecosystem Bridge',
    shortLabel: 'Trade',
    keyHint: '5',
    icon: Cpu,
  },
]

export function TerminalApp({ initialData, initialConfig = {} }: TerminalAppProps) {
  const [data, setData] = useState<MetabookApiResponse>(initialData)
  const [activeTab, setActiveTab] = useState<TerminalTab>('command')
  const [langMode, setLangMode] = useState<LanguageMode>('plain')
  const [highlightTraderId, setHighlightTraderId] = useState<number | null>(null)
  const [config, setConfig] = useState<Partial<MetabookConfig>>(initialConfig)
  const [portfolioUsd, setPortfolioUsd] = useState<number>(
    initialData.adapters.portfolioUsd || 100_000,
  )

  // STRICT SECURITY INVARIANT: BYOK key stays strictly in React memory state!
  const [byokKey, setByokKey] = useState<string | null>(null)
  const [preferredMode, setPreferredMode] = useState<'live' | 'replay' | 'auto'>(
    initialData.provenance.centaurMode,
  )

  const [isUpdating, setIsUpdating] = useState(false)
  const [liveError, setLiveError] = useState<string | null>(null)
  const [noticeDismissed, setNoticeDismissed] = useState(false)

  const [byokOpen, setByokOpen] = useState(false)
  const [mathOpen, setMathOpen] = useState(false)
  const [shareModal, setShareModal] = useState<{
    open: boolean
    type: ReceiptCardType
    asset?: string
  }>({ open: false, type: 'superteam' })

  const abortRef = useRef<AbortController | null>(null)

  const fetchMetabook = useCallback(
    async (opts: {
      nextConfig: Partial<MetabookConfig>
      nextMode: 'live' | 'replay' | 'auto'
      nextByokKey: string | null
      nextPortfolioUsd: number
    }): Promise<string | null> => {
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setIsUpdating(true)
      setLiveError(null)

      try {
        const headers: Record<string, string> = { 'content-type': 'application/json' }
        if (opts.nextByokKey) {
          headers['x-centaur-api-key'] = opts.nextByokKey
        }

        const res = await fetch('/api/metabook', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            mode: opts.nextMode,
            config: opts.nextConfig,
            portfolioUsd: opts.nextPortfolioUsd,
          }),
          signal: controller.signal,
          cache: 'no-store',
        })

        if (!res.ok) {
          const errJson = (await res.json().catch(() => null)) as MetabookApiErrorResponse | null
          const detail = errJson?.error
            ? `Centaur Live Error (${errJson.error.status ?? res.status} ${errJson.error.code}): ${errJson.error.message}`
            : `Metabook API returned HTTP ${res.status}`
          setLiveError(detail)
          return detail
        }

        const nextData = (await res.json()) as MetabookApiResponse
        setData(nextData)
        setPreferredMode(nextData.provenance.centaurMode)
        setNoticeDismissed(false)
        return null
      } catch (e: unknown) {
        if ((e as { name?: string })?.name === 'AbortError') return null
        const msg = e instanceof Error ? e.message : 'Network error communicating with /api/metabook.'
        setLiveError(msg)
        return msg
      } finally {
        if (abortRef.current === controller) {
          setIsUpdating(false)
        }
      }
    },
    [],
  )

  const handleUpdateConfig = useCallback(
    (patch: Partial<MetabookConfig>) => {
      const merged = { ...config, ...patch }
      setConfig(merged)
      void fetchMetabook({
        nextConfig: merged,
        nextMode: preferredMode,
        nextByokKey: byokKey,
        nextPortfolioUsd: portfolioUsd,
      })
    },
    [config, preferredMode, byokKey, portfolioUsd, fetchMetabook],
  )

  const handleSetCustomTraders = useCallback(
    (traderIds: number[] | undefined) => {
      const merged: Partial<MetabookConfig> = { ...config, customTraderIds: traderIds }
      if (!traderIds) delete merged.customTraderIds
      setConfig(merged)
      void fetchMetabook({
        nextConfig: merged,
        nextMode: preferredMode,
        nextByokKey: byokKey,
        nextPortfolioUsd: portfolioUsd,
      })
    },
    [config, preferredMode, byokKey, portfolioUsd, fetchMetabook],
  )

  const handleUpdatePortfolioUsd = useCallback(
    (usd: number) => {
      setPortfolioUsd(usd)
      void fetchMetabook({
        nextConfig: config,
        nextMode: preferredMode,
        nextByokKey: byokKey,
        nextPortfolioUsd: usd,
      })
    },
    [config, preferredMode, byokKey, fetchMetabook],
  )

  const handleConnectByok = useCallback(
    async (key: string): Promise<string | null> => {
      const err = await fetchMetabook({
        nextConfig: config,
        nextMode: 'live',
        nextByokKey: key,
        nextPortfolioUsd: portfolioUsd,
      })
      if (!err) {
        setByokKey(key)
        setPreferredMode('live')
      }
      return err
    },
    [config, portfolioUsd, fetchMetabook],
  )

  const handleDisconnectByok = useCallback(() => {
    setByokKey(null)
    const fallbackMode = data.serverApiKeyConfigured ? 'live' : 'replay'
    setPreferredMode(fallbackMode)
    void fetchMetabook({
      nextConfig: config,
      nextMode: fallbackMode,
      nextByokKey: null,
      nextPortfolioUsd: portfolioUsd,
    })
  }, [config, portfolioUsd, data.serverApiKeyConfigured, fetchMetabook])

  const handleSwitchMode = useCallback(
    async (mode: 'live' | 'replay') => {
      setPreferredMode(mode)
      await fetchMetabook({
        nextConfig: config,
        nextMode: mode,
        nextByokKey: mode === 'live' ? byokKey : null,
        nextPortfolioUsd: portfolioUsd,
      })
    },
    [config, byokKey, portfolioUsd, fetchMetabook],
  )

  const handleInspectTraderFrom3D = useCallback((traderId: number) => {
    setHighlightTraderId(traderId)
    setActiveTab('superteam')
  }, [])

  // Support /desk/[slug] -> /?traders=...&factorHedge=... handoff purely client-side
  // so `/` stays 100% ISR Edge-cacheable (`revalidate = 120`) with zero cold SSR opt-out!
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location.search) return
    const sp = new URLSearchParams(window.location.search)
    const patch: Partial<MetabookConfig> = {}
    const rawTraders = sp.get('traders')
    if (rawTraders) {
      const ids = rawTraders
        .split(',')
        .map((s) => Number.parseInt(s.trim(), 10))
        .filter((n) => Number.isInteger(n) && n > 0)
      if (ids.length > 0) patch.customTraderIds = ids
    }
    const rawHedge = sp.get('factorHedge')
    if (rawHedge === '1' || rawHedge === 'true') patch.factorHedgeEnabled = true
    if (rawHedge === '0' || rawHedge === 'false') patch.factorHedgeEnabled = false
    if (Object.keys(patch).length > 0) {
      setConfig((prev) => ({ ...prev, ...patch }))
      void fetchMetabook({
        nextConfig: patch,
        nextMode: initialData.provenance.centaurMode,
        nextByokKey: null,
        nextPortfolioUsd: initialData.adapters.portfolioUsd || 100_000,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keyboard shortcuts 1..5 to switch workspaces cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const tab = TABS.find((t) => t.keyHint === e.key)
      if (tab) {
        setActiveTab(tab.id)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className="flex min-h-[100dvh] flex-col text-[#182230]">
      <TopCommandBar
        provenance={data.provenance}
        regime={data.analysis.regime}
        hasByokKey={Boolean(byokKey)}
        isRefreshing={isUpdating}
        langMode={langMode}
        onChangeLangMode={setLangMode}
        onOpenByok={() => setByokOpen(true)}
        onOpenMath={() => setMathOpen(true)}
        onOpenShare={() => setShareModal({ open: true, type: 'superteam' })}
      />

      {/* 5 Chunky Joyful Workspace Tabs */}
      <nav
        aria-label="Metabook Workspaces"
        className="border-b-2 border-[#182230] bg-[#FFFFFF]/90"
      >
        <div className="mx-auto flex max-w-[1600px] items-center gap-2 overflow-x-auto px-4 py-2.5 sm:px-6">
          {TABS.map((tab) => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            const label = langMode === 'plain' ? tab.plainLabel : tab.quantLabel
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`toy-btn flex shrink-0 items-center gap-2 px-3.5 py-2 text-xs whitespace-nowrap ${
                  isActive
                    ? 'bg-[#182230] text-white'
                    : 'bg-white text-[#182230] hover:bg-[#FEF3C7]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#FBBF24]' : 'text-[#0EA5E9]'}`}
                  strokeWidth={2.2}
                />
                <span className={`hidden sm:inline ${isActive ? 'text-white' : 'text-[#182230]'}`}>
                  {label}
                </span>
                <span className={`sm:hidden ${isActive ? 'text-white' : 'text-[#182230]'}`}>
                  {tab.shortLabel}
                </span>
                <span
                  className={`hidden rounded px-1 py-0.2 font-mono-num text-[9px] lg:inline ${
                    isActive
                      ? 'bg-white/20 text-[#FEF3C7]'
                      : 'bg-[#182230]/10 text-[#475569]'
                  }`}
                >
                  {tab.keyHint}
                </span>
              </button>
            )
          })}
        </div>
      </nav>

      {/* Transparent Amber Notice Bar (e.g. Centaur 429 rate-limit fallback or stale-cache notice) */}
      {(() => {
        const activeNotice =
          data.notice ??
          (Array.isArray(data.provenance.warnings) && data.provenance.warnings.length > 0
            ? data.provenance.warnings[0]
            : null)
        if (!activeNotice || noticeDismissed) return null
        return (
          <div className="border-b-2 border-[#182230] bg-[#FEF3C7]">
            <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs font-semibold text-[#92400E] sm:px-6">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" strokeWidth={2.2} />
                <span>{activeNotice}</span>
              </div>
              <div className="flex items-center gap-2">
                {data.serverApiKeyConfigured || byokKey ? (
                  <button
                    type="button"
                    onClick={() => void handleSwitchMode('live')}
                    className="toy-btn bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] text-[#182230] hover:bg-[#ECFDF5]"
                  >
                    Retry Live
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setNoticeDismissed(true)}
                  className="text-[11px] font-bold text-[#92400E] hover:text-[#182230]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Honest Live Error Banner (Never Silently Masks Centaur Errors!) */}
      {liveError ? (
        <div className="border-b-2 border-[#182230] bg-[#FFF1F2]">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium text-[#BE123C] sm:px-6">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#F43F5E]" strokeWidth={2.2} />
              <span>{liveError}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSwitchMode('replay')}
                className="toy-btn bg-[#FFFFFF] px-2.5 py-1 text-[11px] text-[#182230] hover:bg-[#FEF3C7]"
              >
                Switch to Demo + Live Prices
              </button>
              <button
                type="button"
                onClick={() => setLiveError(null)}
                className="text-[11px] font-bold text-[#475569] hover:text-[#182230]"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Active Workspace Main Canvas */}
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-5 sm:px-6">
        {activeTab === 'command' ? (
          <CommandDeckTab
            analysis={data.analysis}
            assets={data.assets}
            evidenceByAssetId={data.evidenceByAssetId}
            config={config}
            langMode={langMode}
            isUpdating={isUpdating}
            onUpdateConfig={handleUpdateConfig}
            onResetCustomPod={() => handleSetCustomTraders(undefined)}
            onSelectTrader={handleInspectTraderFrom3D}
            onOpenBacktest={() => setActiveTab('backtest')}
          />
        ) : null}

        {activeTab === 'superteam' ? (
          <SuperteamLabTab
            analysis={data.analysis}
            langMode={langMode}
            highlightTraderId={highlightTraderId}
            onSetCustomTraders={handleSetCustomTraders}
            onShareSuperteam={() => setShareModal({ open: true, type: 'superteam' })}
          />
        ) : null}

        {activeTab === 'theses' ? (
          <ThesisRealityTab
            analysis={data.analysis}
            langMode={langMode}
            byokKey={byokKey}
            activeMode={data.provenance.centaurMode}
            onShareDebate={(asset) => setShareModal({ open: true, type: 'debate', asset })}
          />
        ) : null}

        {activeTab === 'backtest' ? (
          <HonestBacktesterTab
            analysis={data.analysis}
            config={config}
            langMode={langMode}
            isUpdating={isUpdating}
            onUpdateConfig={handleUpdateConfig}
            onShareBacktest={() => setShareModal({ open: true, type: 'backtest' })}
          />
        ) : null}

        {activeTab === 'execution' ? (
          <ExecutionBridgeTab
            adapters={data.adapters}
            x402Catalog={data.x402Catalog}
            portfolioUsd={portfolioUsd}
            langMode={langMode}
            byokKey={byokKey}
            activeMode={data.provenance.centaurMode}
            onUpdatePortfolioUsd={handleUpdatePortfolioUsd}
          />
        ) : null}
      </main>

      <ComplianceFooter
        disclaimer={data.provenance.disclaimer}
        centaurMode={data.provenance.centaurMode}
        hyperliquidMode={data.provenance.hyperliquidMode}
      />

      {/* Global Modals & Drawers */}
      <ByokModal
        open={byokOpen}
        onClose={() => setByokOpen(false)}
        hasActiveKey={Boolean(byokKey)}
        serverApiKeyConfigured={data.serverApiKeyConfigured}
        activeMode={data.provenance.centaurMode}
        onConnectKey={handleConnectByok}
        onDisconnectKey={handleDisconnectByok}
        onSwitchMode={handleSwitchMode}
      />

      <MathMethodologyDrawer
        open={mathOpen}
        onClose={() => setMathOpen(false)}
        formulaAudits={data.analysis.formulaAudits}
        langMode={langMode}
      />

      <ShareReceiptModal
        open={shareModal.open}
        onClose={() => setShareModal((s) => ({ ...s, open: false }))}
        initialType={shareModal.type}
        initialAsset={shareModal.asset}
        analysis={data.analysis}
      />
    </div>
  )
}
