/**
 * TerminalWorkbench — 右栏专属精密终端工作台
 *
 * 将多个 PTY 会话收拢在单一 Terminal 视图内部管理：
 * - 顶部专属会话胶囊条（物理弹簧滑动高亮、运行状态呼吸点、双击改名、新建、关闭）
 * - 支持利用右栏纵向空间「上下分屏」同时并排两个终端（可拖拽比例分割条）
 * - 工具条：当前目录徽标、清屏、滚到底部、一键切换宽屏终端模式
 * - 下沉式容器层次 + 断开/退出状态提示条
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Terminal } from './Terminal'
import {
  ArrowDownIcon,
  CloseIcon,
  EraserIcon,
  FolderIcon,
  PlusIcon,
  SplitVerticalIcon,
  TerminalIcon,
  WidePanelIcon,
} from './Icons'
import { updatePtySession } from '../api/pty'
import { apiScopeKey, type ApiScope } from '../api/scope'
import { layoutStore, useLayoutStore, type PanelTab } from '../store/layoutStore'
import { useTheme } from '../hooks/useTheme'
import { useSlidingIndicator } from '../lib/physics'
import { uiErrorHandler } from '../utils'

interface TerminalWorkbenchProps {
  activeTab: PanelTab
  apiScope: ApiScope
  directory?: string
  onNewTerminal: () => void
  onCloseTerminal: (ptyId: string) => void
}

function dispatchTerminalAction(ptyId: string, action: 'clear' | 'scrollToBottom' | 'focus') {
  window.dispatchEvent(new CustomEvent('chimera:terminal-action', { detail: { ptyId, action } }))
}

function formatShortDirectory(dir?: string): string | null {
  if (!dir) return null
  const normalized = dir.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  if (parts.length <= 2) return normalized
  return `…/${parts.slice(-2).join('/')}`
}

function statusDotClass(status?: PanelTab['status']): string {
  switch (status) {
    case 'connected':
      return 'bg-success-100 shadow-[0_0_6px_hsl(var(--success-100)/0.55)]'
    case 'connecting':
      return 'bg-warning-100 animate-pulse'
    case 'exited':
      return 'bg-danger-100'
    default:
      return 'bg-text-500'
  }
}

export const TerminalWorkbench = memo(function TerminalWorkbench({
  activeTab,
  apiScope,
  directory,
  onNewTerminal,
  onCloseTerminal,
}: TerminalWorkbenchProps) {
  const { t } = useTranslation(['components', 'common'])
  const { manualTerminalTitles } = useTheme()
  const { panelTabs, terminalWideMode, terminalSplitPtyId } = useLayoutStore()
  const scopeKey = apiScopeKey(apiScope)

  const terminalTabs = useMemo(
    () => panelTabs.filter(tab => tab.position === 'right' && tab.type === 'terminal' && tab.scopeKey === scopeKey),
    [panelTabs, scopeKey],
  )

  const primaryTab = useMemo(
    () => terminalTabs.find(tab => tab.id === activeTab.id) ?? terminalTabs[0] ?? null,
    [activeTab.id, terminalTabs],
  )

  const secondaryTab = useMemo(() => {
    if (!terminalSplitPtyId || !primaryTab) return null
    if (terminalSplitPtyId === primaryTab.id) return null
    return terminalTabs.find(tab => tab.id === terminalSplitPtyId) ?? null
  }, [primaryTab, terminalSplitPtyId, terminalTabs])

  const isSplitActive = Boolean(primaryTab && secondaryTab)
  const [focusedSplitSlot, setFocusedSplitSlot] = useState<'primary' | 'secondary'>('primary')
  const [splitRatio, setSplitRatio] = useState(0.5)
  const [isSplitResizing, setIsSplitResizing] = useState(false)
  const splitContainerRef = useRef<HTMLDivElement>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const editInputRef = useRef<HTMLInputElement>(null)

  const { containerRef: pillsRef, indicatorRef: pillIndicatorRef } = useSlidingIndicator<HTMLDivElement, HTMLDivElement>(
    primaryTab?.id ?? null,
    { spring: 'snappy', axis: 'x' },
  )

  useEffect(() => {
    if (editingId) {
      editInputRef.current?.focus()
      editInputRef.current?.select()
    }
  }, [editingId])

  // Auto-clean stale split target if closed or switched to same as primary
  useEffect(() => {
    if (!terminalSplitPtyId) return
    const exists = terminalTabs.some(tab => tab.id === terminalSplitPtyId)
    if (!exists) {
      layoutStore.setTerminalSplitPtyId(null)
    } else if (primaryTab && terminalSplitPtyId === primaryTab.id) {
      const fallbackOther = terminalTabs.find(tab => tab.id !== primaryTab.id)
      layoutStore.setTerminalSplitPtyId(fallbackOther?.id ?? null)
    }
  }, [primaryTab, terminalSplitPtyId, terminalTabs])

  const targetActionPtyId =
    isSplitActive && focusedSplitSlot === 'secondary' && secondaryTab ? secondaryTab.id : (primaryTab?.id ?? null)

  const handleToggleSplit = useCallback(() => {
    if (!primaryTab) return
    if (isSplitActive) {
      layoutStore.setTerminalSplitPtyId(null)
      setFocusedSplitSlot('primary')
      return
    }
    const sibling = terminalTabs.find(tab => tab.id !== primaryTab.id)
    if (sibling) {
      layoutStore.setTerminalSplitPtyId(sibling.id)
      setFocusedSplitSlot('secondary')
    } else {
      // Only 1 terminal exists: create a second one and auto-split once it appears
      onNewTerminal()
      const prevPrimaryId = primaryTab.id
      const unsub = layoutStore.subscribe(() => {
        const currentTerminals = layoutStore
          .getState()
          .panelTabs.filter(tab => tab.position === 'right' && tab.type === 'terminal' && tab.scopeKey === scopeKey)
        const newest = currentTerminals.find(tab => tab.id !== prevPrimaryId)
        if (newest) {
          unsub()
          layoutStore.setActiveTab('right', prevPrimaryId)
          layoutStore.setTerminalSplitPtyId(newest.id)
          setFocusedSplitSlot('secondary')
        }
      })
      window.setTimeout(unsub, 4000)
    }
  }, [isSplitActive, onNewTerminal, primaryTab, scopeKey, terminalTabs])

  const handleCloseSession = useCallback(
    (tab: PanelTab, e?: React.MouseEvent) => {
      e?.stopPropagation()
      const ptyId = tab.ptyId ?? tab.id
      if (terminalSplitPtyId === tab.id) {
        layoutStore.setTerminalSplitPtyId(null)
      }
      onCloseTerminal(ptyId)
      layoutStore.removeTab(tab.id)
    },
    [onCloseTerminal, terminalSplitPtyId],
  )

  const startRename = useCallback(
    (tab: PanelTab) => {
      if (!manualTerminalTitles) return
      setEditingId(tab.id)
      setEditingValue(tab.customTitle ?? tab.title ?? '')
    },
    [manualTerminalTitles],
  )

  const submitRename = useCallback(
    async (tab: PanelTab) => {
      const next = editingValue.trim()
      setEditingId(null)
      if (!next || next === (tab.customTitle ?? tab.title ?? '')) return
      try {
        const ptyId = tab.ptyId ?? tab.id
        await updatePtySession(ptyId, { title: next }, apiScope)
        layoutStore.updateTerminalCustomTitle(ptyId, next, tab.scopeKey)
      } catch (err) {
        uiErrorHandler('rename terminal', err)
      }
    },
    [apiScope, editingValue],
  )

  const handleSplitDividerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!e.isPrimary) return
      e.preventDefault()
      const container = splitContainerRef.current
      if (!container) return

      setIsSplitResizing(true)
      document.body.style.cursor = 'row-resize'
      document.body.style.userSelect = 'none'
      window.dispatchEvent(new CustomEvent('panel-resize-start'))

      const rect = container.getBoundingClientRect()
      let latest = splitRatio
      let raf = 0

      const onMove = (ev: PointerEvent) => {
        if (raf) cancelAnimationFrame(raf)
        raf = requestAnimationFrame(() => {
          latest = Math.min(0.8, Math.max(0.2, (ev.clientY - rect.top) / Math.max(1, rect.height)))
          setSplitRatio(latest)
        })
      }

      const onUp = () => {
        if (raf) cancelAnimationFrame(raf)
        setIsSplitResizing(false)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerup', onUp)
        document.removeEventListener('pointercancel', onUp)
        window.dispatchEvent(new CustomEvent('panel-resize-end'))
      }

      document.addEventListener('pointermove', onMove)
      document.addEventListener('pointerup', onUp)
      document.addEventListener('pointercancel', onUp)
    },
    [splitRatio],
  )

  const shortDir = useMemo(() => formatShortDirectory(directory), [directory])

  if (terminalTabs.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center bg-bg-100">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-bg-200/70 border border-border-200/50 text-text-300">
          <TerminalIcon size={20} />
        </div>
        <div className="text-[length:var(--fs-sm)] text-text-400">{t('terminal.noTerminals')}</div>
        <button
          type="button"
          onClick={onNewTerminal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent-main-100 px-3 py-1.5 text-[length:var(--fs-xs)] font-medium text-white hover:opacity-90 transition-opacity cursor-pointer"
        >
          <PlusIcon size={13} />
          <span>{t('terminal.createTerminal')}</span>
        </button>
      </div>
    )
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-bg-100">
      {/* Precision Terminal Header Bar */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-1.5 border-b border-border-200/45 bg-surface-panel px-2">
        {/* Left: Session Pills + Add Button */}
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar">
          <div ref={pillsRef} className="relative flex items-center gap-0.5 py-0.5">
            <div
              ref={pillIndicatorRef}
              aria-hidden="true"
              className="pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-md bg-bg-100 shadow-xs border border-border-200/55 opacity-0"
            />
            {terminalTabs.map((tab, idx) => {
              const isPrimary = tab.id === primaryTab?.id
              const isSecondary = isSplitActive && tab.id === secondaryTab?.id
              const label = tab.title || `${t('terminal.terminal')} ${idx + 1}`

              return (
                <div
                  key={tab.id}
                  data-indicator-key={tab.id}
                  onClick={() => {
                    if (isSecondary && primaryTab) {
                      setFocusedSplitSlot('secondary')
                      dispatchTerminalAction(tab.id, 'focus')
                      return
                    }
                    layoutStore.setActiveTab('right', tab.id)
                    setFocusedSplitSlot('primary')
                  }}
                  onDoubleClick={() => startRename(tab)}
                  title={label}
                  className={`group relative z-10 flex h-6.5 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-md pl-2 pr-1 text-[length:var(--fs-xs)] transition-colors ${
                    isPrimary
                      ? 'text-text-100 font-medium'
                      : isSecondary
                        ? 'text-accent-main-100 bg-accent-main-100/8 ring-1 ring-inset ring-accent-main-100/30'
                        : 'text-text-400 hover:text-text-200 hover:bg-bg-200/45'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${statusDotClass(tab.status)}`} />

                  {editingId === tab.id ? (
                    <input
                      ref={editInputRef}
                      type="text"
                      value={editingValue}
                      onChange={e => setEditingValue(e.target.value)}
                      onBlur={() => void submitRename(tab)}
                      onClick={e => e.stopPropagation()}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void submitRename(tab)
                        } else if (e.key === 'Escape') {
                          e.preventDefault()
                          setEditingId(null)
                        }
                      }}
                      className="w-24 bg-transparent font-mono text-[length:var(--fs-xs)] text-text-100 outline-none border-none"
                    />
                  ) : (
                    <span className="max-w-[112px] truncate font-mono">{label}</span>
                  )}

                  <button
                    type="button"
                    onClick={e => handleCloseSession(tab, e)}
                    aria-label={t('terminal.closeTerminal')}
                    title={t('terminal.closeTerminal')}
                    className={`rounded p-0.5 text-text-400 hover:bg-danger-100/15 hover:text-danger-100 transition-opacity ${
                      isPrimary || isSecondary ? 'opacity-80 hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <CloseIcon size={10} />
                  </button>
                </div>
              )
            })}
          </div>

          <button
            type="button"
            onClick={onNewTerminal}
            aria-label={t('terminal.newTerminal')}
            title={t('terminal.newTerminal')}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-text-400 hover:bg-bg-200/60 hover:text-text-100 transition-colors cursor-pointer"
          >
            <PlusIcon size={13} />
          </button>
        </div>

        {/* Right: CWD Badge + Split + Clear + ScrollBottom + Wide Mode */}
        <div className="flex shrink-0 items-center gap-0.5">
          {shortDir && (
            <span
              title={directory}
              className="hidden sm:inline-flex items-center gap-1 rounded bg-bg-200/55 px-1.5 py-0.5 font-mono text-[10px] text-text-400 max-w-[130px] truncate mr-1"
            >
              <FolderIcon size={10} className="shrink-0 opacity-70" />
              <span className="truncate">{shortDir}</span>
            </span>
          )}

          <button
            type="button"
            onClick={handleToggleSplit}
            aria-pressed={isSplitActive}
            aria-label={isSplitActive ? t('terminal.exitSplit') : t('terminal.splitVertical')}
            title={isSplitActive ? t('terminal.exitSplit') : t('terminal.splitVertical')}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
              isSplitActive
                ? 'bg-accent-main-100/15 text-accent-main-100'
                : 'text-text-400 hover:bg-bg-200/60 hover:text-text-100'
            }`}
          >
            <SplitVerticalIcon size={13} />
          </button>

          {targetActionPtyId && (
            <>
              <button
                type="button"
                onClick={() => dispatchTerminalAction(targetActionPtyId, 'clear')}
                aria-label={t('terminal.clearTerminal')}
                title={t('terminal.clearTerminal')}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-text-400 hover:bg-bg-200/60 hover:text-text-100 transition-colors cursor-pointer"
              >
                <EraserIcon size={12} />
              </button>

              <button
                type="button"
                onClick={() => dispatchTerminalAction(targetActionPtyId, 'scrollToBottom')}
                aria-label={t('terminal.scrollToBottom')}
                title={t('terminal.scrollToBottom')}
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-text-400 hover:bg-bg-200/60 hover:text-text-100 transition-colors cursor-pointer"
              >
                <ArrowDownIcon size={12} />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => layoutStore.toggleTerminalWideMode()}
            aria-pressed={terminalWideMode}
            aria-label={terminalWideMode ? t('terminal.compactMode') : t('terminal.wideMode')}
            title={terminalWideMode ? t('terminal.compactMode') : t('terminal.wideMode')}
            className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
              terminalWideMode
                ? 'bg-accent-main-100/15 text-accent-main-100'
                : 'text-text-400 hover:bg-bg-200/60 hover:text-text-100'
            }`}
          >
            <WidePanelIcon size={13} />
          </button>
        </div>
      </div>

      {/* Recessed Terminal Viewport (Single or Vertical Top/Bottom Split) */}
      <div ref={splitContainerRef} className="relative flex-1 min-h-0 w-full flex flex-col p-2 gap-1.5 bg-bg-100">
        {isSplitActive && primaryTab && secondaryTab ? (
          <>
            {/* Top Pane (Primary) */}
            <div
              onMouseDown={() => setFocusedSplitSlot('primary')}
              style={{ height: `calc(${(splitRatio * 100).toFixed(2)}% - 4px)` }}
              className={`relative min-h-0 w-full rounded-lg overflow-hidden border transition-colors ${
                focusedSplitSlot === 'primary'
                  ? 'border-accent-main-100/45 shadow-xs'
                  : 'border-border-200/50'
              }`}
            >
              <Terminal
                key={`${scopeKey}:${primaryTab.id}`}
                ptyId={primaryTab.id}
                apiScope={apiScope}
                isActive={true}
                autoFocus={focusedSplitSlot === 'primary'}
              />
            </div>

            {/* Vertical Split Handle */}
            <div
              role="separator"
              aria-orientation="horizontal"
              onPointerDown={handleSplitDividerDown}
              className={`h-1.5 w-full shrink-0 rounded-full cursor-row-resize transition-colors ${
                isSplitResizing ? 'bg-accent-main-100' : 'bg-border-200/40 hover:bg-accent-main-100/50'
              }`}
            />

            {/* Bottom Pane (Secondary) */}
            <div
              onMouseDown={() => setFocusedSplitSlot('secondary')}
              className={`relative flex-1 min-h-0 w-full rounded-lg overflow-hidden border transition-colors ${
                focusedSplitSlot === 'secondary'
                  ? 'border-accent-main-100/45 shadow-xs'
                  : 'border-border-200/50'
              }`}
            >
              <Terminal
                key={`${scopeKey}:${secondaryTab.id}`}
                ptyId={secondaryTab.id}
                apiScope={apiScope}
                isActive={true}
                autoFocus={focusedSplitSlot === 'secondary'}
              />
            </div>

            {/* Keep inactive extra sessions mounted & hidden so buffers/WS persist cleanly */}
            {terminalTabs
              .filter(tab => tab.id !== primaryTab.id && tab.id !== secondaryTab.id)
              .map(tab => (
                <Terminal
                  key={`${scopeKey}:${tab.id}`}
                  ptyId={tab.id}
                  apiScope={apiScope}
                  isActive={false}
                  autoFocus={false}
                />
              ))}
          </>
        ) : (
          <div className="relative flex-1 min-h-0 w-full rounded-lg overflow-hidden border border-border-200/50 shadow-2xs">
            {terminalTabs.map(tab => (
              <Terminal
                key={`${scopeKey}:${tab.id}`}
                ptyId={tab.id}
                apiScope={apiScope}
                isActive={tab.id === primaryTab?.id}
              />
            ))}

            {primaryTab?.status === 'exited' && (
              <div className="absolute inset-x-3 bottom-3 z-20 flex items-center justify-between gap-2 rounded-lg border border-border-200/60 glass-alt bg-bg-100/90 px-3 py-1.5 text-[length:var(--fs-xs)] shadow-md">
                <span className="text-text-300">{t('terminal.sessionExited')}</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onNewTerminal}
                    className="rounded-md bg-accent-main-100 px-2 py-0.5 text-white font-medium hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    {t('terminal.newTerminal')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCloseSession(primaryTab)}
                    className="rounded-md bg-bg-200 px-2 py-0.5 text-text-200 hover:bg-bg-300 transition-colors cursor-pointer"
                  >
                    {t('common:close')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
})
