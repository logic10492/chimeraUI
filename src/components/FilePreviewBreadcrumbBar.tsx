/**
 * FilePreviewBreadcrumbBar — 文件路径面包屑 + Chimera CodeGraph 符号大纲 + 原地 Code/Diff 切换栏
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CopyIcon,
  SearchIcon,
  SymbolIcon,
} from './Icons'
import { getGraphFileSymbols, getGraphStatus, type GraphSearchResult } from '../api/graph'
import { activeApiScope, apiScopeKey, resolveSessionApiScope } from '../api/scope'
import { copyTextToClipboard } from '../utils/clipboard'
import { SpringSegmentedControl, useSpringPresence } from '../lib/physics'
import type { ViewMode } from './DiffViewer.types'

interface GraphOutlineSymbol {
  id: string
  name: string
  kind?: string
  line: number
}

const graphInitCache = new Map<string, { initialized: boolean; expiresAt: number }>()
const GRAPH_CACHE_TTL_MS = 15_000
const EMPTY_SYMBOLS: GraphOutlineSymbol[] = []

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

function readStr(obj: unknown, keys: string[]): string | undefined {
  if (!isRecord(obj)) return undefined
  for (const k of keys) {
    if (typeof obj[k] === 'string' && obj[k]) return obj[k] as string
  }
  return undefined
}

function readLineNumber(obj: unknown): number | undefined {
  if (!isRecord(obj)) return undefined
  if (typeof obj.startLine === 'number') return obj.startLine
  if (typeof obj.line === 'number') return obj.line
  const range = isRecord(obj.range) ? obj.range : undefined
  const start = range && isRecord(range.start) ? range.start : undefined
  return typeof start?.line === 'number' ? start.line + 1 : undefined
}

function parseGraphSymbols(results: GraphSearchResult[]): GraphOutlineSymbol[] {
  const list: GraphOutlineSymbol[] = []
  results.forEach((item, idx) => {
    const node = isRecord(item.node) ? item.node : {}
    const proj = isRecord(item.projection) ? item.projection : {}
    const name = readStr(node, ['name', 'qualifiedName']) ?? readStr(proj, ['name', 'qualifiedName'])
    const line = readLineNumber(node) ?? readLineNumber(proj)
    if (!name || !line || line < 1) return
    const kind = readStr(node, ['kind', 'type']) ?? readStr(proj, ['kind', 'type'])
    const id = readStr(node, ['id']) ?? `${name}:${line}:${idx}`
    list.push({ id, name, kind, line })
  })
  return list.sort((a, b) => a.line - b.line)
}

function formatSymbolKindBadge(kind?: string): { tag: string; colorClass: string } {
  const lower = (kind ?? '').toLowerCase()
  if (lower.includes('func') || lower.includes('method')) {
    return { tag: 'fn', colorClass: 'text-accent-main-100 bg-accent-main-100/12' }
  }
  if (lower.includes('class') || lower.includes('struct')) {
    return { tag: 'cls', colorClass: 'text-accent-brand bg-warning-100/12' }
  }
  if (lower.includes('interface') || lower.includes('type') || lower.includes('trait')) {
    return { tag: 'typ', colorClass: 'text-info-100 bg-info-100/12' }
  }
  return { tag: 'sym', colorClass: 'text-text-300 bg-bg-200/80' }
}

export interface FilePreviewBreadcrumbBarProps {
  path: string
  directory?: string
  sessionId?: string | null
  hasDiff: boolean
  diffStats?: { additions: number; deletions: number } | null
  readerMode: 'code' | 'diff'
  onReaderModeChange: (mode: 'code' | 'diff') => void
  diffViewMode: ViewMode
  onDiffViewModeChange: (mode: ViewMode) => void
  onJumpToLine: (line: number) => void
  onRevealInTree?: (path: string) => void
}

export const FilePreviewBreadcrumbBar = memo(function FilePreviewBreadcrumbBar({
  path,
  directory,
  sessionId,
  hasDiff,
  diffStats,
  readerMode,
  onReaderModeChange,
  diffViewMode,
  onDiffViewModeChange,
  onJumpToLine,
  onRevealInTree,
}: FilePreviewBreadcrumbBarProps) {
  const { t } = useTranslation(['components', 'common'])
  const normalizedPath = path.replace(/\\/g, '/').replace(/^\.\//, '')
  const segments = useMemo(() => normalizedPath.split('/').filter(Boolean), [normalizedPath])

  const [copiedPath, setCopiedPath] = useState(false)
  const [symbolsState, setSymbolsState] = useState<{ key: string; items: GraphOutlineSymbol[] }>({
    key: '',
    items: [],
  })
  const [symbolsOpen, setSymbolsOpen] = useState(false)
  const [symbolFilter, setSymbolFilter] = useState('')
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })

  const symbolContextKey = `${directory ?? ''}\0${sessionId ?? ''}\0${normalizedPath}`
  const [prevContextKey, setPrevContextKey] = useState(symbolContextKey)
  if (prevContextKey !== symbolContextKey) {
    setPrevContextKey(symbolContextKey)
    if (symbolsOpen) setSymbolsOpen(false)
    if (symbolFilter) setSymbolFilter('')
  }

  const symbols = symbolsState.key === symbolContextKey ? symbolsState.items : EMPTY_SYMBOLS
  const symbolsReady = symbols.length > 0

  const symbolTriggerRef = useRef<HTMLButtonElement>(null)
  const filterInputRef = useRef<HTMLInputElement>(null)
  const reqIdRef = useRef(0)

  const { shouldRender: shouldRenderMenu, ref: menuRef } = useSpringPresence<HTMLDivElement>(symbolsOpen, {
    from: { opacity: 0, scale: 0.96, y: -4 },
    to: { opacity: 1, scale: 1, y: 0 },
    spring: 'popover',
  })

  // Load read-only CodeGraph symbols for the current file when directory is present
  useEffect(() => {
    if (!directory || !normalizedPath) return

    const reqId = ++reqIdRef.current
    const baseScope = activeApiScope(directory)
    const scope = sessionId ? resolveSessionApiScope(sessionId, baseScope) : baseScope
    const key = apiScopeKey(scope)

    const loadSymbols = async () => {
      try {
        const now = Date.now()
        let cached = graphInitCache.get(key)
        if (!cached || cached.expiresAt <= now) {
          const status = await getGraphStatus(scope)
          cached = { initialized: Boolean(status.initialized), expiresAt: now + GRAPH_CACHE_TTL_MS }
          graphInitCache.set(key, cached)
        }
        if (reqId !== reqIdRef.current || !cached.initialized) return

        const response = await getGraphFileSymbols({ path: normalizedPath, limit: 120 }, scope)
        if (reqId !== reqIdRef.current) return
        const parsed = parseGraphSymbols(response.results ?? [])
        setSymbolsState({ key: symbolContextKey, items: parsed })
      } catch {
        // Silent fallback when graph is unavailable or file is unindexed
      }
    }

    void loadSymbols()
  }, [directory, normalizedPath, sessionId, symbolContextKey])

  useEffect(() => {
    if (!symbolsOpen) return
    const frame = requestAnimationFrame(() => filterInputRef.current?.focus())
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (menuRef.current?.contains(target) || symbolTriggerRef.current?.contains(target)) return
      setSymbolsOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSymbolsOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuRef, symbolsOpen])

  const handleToggleSymbols = useCallback(() => {
    if (symbolsOpen) {
      setSymbolsOpen(false)
      return
    }
    const rect = symbolTriggerRef.current?.getBoundingClientRect()
    if (rect) {
      const left = Math.min(rect.left, Math.max(8, window.innerWidth - 280))
      setDropdownPos({ top: rect.bottom + 4, left })
    }
    setSymbolFilter('')
    setSymbolsOpen(true)
  }, [symbolsOpen])

  const filteredSymbols = useMemo(() => {
    const q = symbolFilter.trim().toLowerCase()
    if (!q) return symbols
    return symbols.filter(s => s.name.toLowerCase().includes(q) || (s.kind?.toLowerCase().includes(q) ?? false))
  }, [symbolFilter, symbols])

  const handleCopyPath = useCallback(() => {
    void copyTextToClipboard(normalizedPath).then(() => {
      setCopiedPath(true)
      window.setTimeout(() => setCopiedPath(false), 1200)
    })
  }, [normalizedPath])

  const readerModeOptions = useMemo(
    () => [
      { value: 'code' as const, label: t('fileExplorer.viewCode') },
      { value: 'diff' as const, label: t('fileExplorer.viewDiff') },
    ],
    [t],
  )

  const diffViewOptions = useMemo(
    () => [
      { value: 'unified' as const, label: t('sessionChanges.unified') },
      { value: 'split' as const, label: t('sessionChanges.split') },
    ],
    [t],
  )

  return (
    <div className="flex h-7 items-center justify-between gap-2 px-2.5 border-b border-border-200/35 bg-bg-100/80 shrink-0 text-[length:var(--fs-xxs)]">
      {/* Left: Path Breadcrumbs + Copy + CodeGraph Symbol Outline */}
      <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-0.5 min-w-0 font-mono text-text-400">
          {segments.map((seg, index) => {
            const isLast = index === segments.length - 1
            return (
              <span key={`${seg}:${index}`} className="inline-flex items-center gap-0.5 shrink-0">
                {index > 0 && <ChevronRightIcon size={10} className="text-text-500 shrink-0" />}
                <button
                  type="button"
                  onClick={() => onRevealInTree?.(normalizedPath)}
                  className={`rounded px-1 py-0.5 transition-colors cursor-pointer ${
                    isLast
                      ? 'text-text-100 font-medium hover:bg-bg-200/60'
                      : 'text-text-400 hover:text-text-200 hover:bg-bg-200/50'
                  }`}
                  title={normalizedPath}
                >
                  {seg}
                </button>
              </span>
            )
          })}
        </div>

        <button
          type="button"
          onClick={handleCopyPath}
          aria-label={t('fileExplorer.copyPath')}
          title={copiedPath ? t('fileExplorer.copiedPath') : t('fileExplorer.copyPath')}
          className="inline-flex h-5 w-5 items-center justify-center rounded text-text-400 hover:text-text-100 hover:bg-bg-200/60 transition-colors shrink-0"
        >
          {copiedPath ? <CheckIcon size={11} className="text-success-100" /> : <CopyIcon size={11} />}
        </button>

        {symbolsReady && (
          <>
            <span className="text-border-300 select-none mx-0.5">·</span>
            <button
              ref={symbolTriggerRef}
              type="button"
              onClick={handleToggleSymbols}
              aria-expanded={symbolsOpen}
              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono transition-colors shrink-0 cursor-pointer ${
                symbolsOpen
                  ? 'bg-accent-main-100/15 text-accent-main-100'
                  : 'text-text-300 hover:text-text-100 hover:bg-bg-200/60'
              }`}
              title={t('fileExplorer.symbols')}
            >
              <SymbolIcon size={11} className="text-accent-main-100" />
              <span>{t('fileExplorer.symbols')}</span>
              <span className="text-text-500">{symbols.length}</span>
              <ChevronDownIcon size={10} />
            </button>
          </>
        )}
      </div>

      {/* Right: Diff Stats + Code | Diff Switch + Unified | Split Switch */}
      {hasDiff && (
        <div className="flex items-center gap-1.5 shrink-0">
          {diffStats && (diffStats.additions > 0 || diffStats.deletions > 0) && (
            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[10px]">
              {diffStats.additions > 0 && <span className="text-success-100">+{diffStats.additions}</span>}
              {diffStats.deletions > 0 && <span className="text-danger-100">-{diffStats.deletions}</span>}
            </span>
          )}

          {readerMode === 'diff' && (
            <SpringSegmentedControl
              options={diffViewOptions}
              value={diffViewMode}
              onChange={onDiffViewModeChange}
            />
          )}

          <SpringSegmentedControl
            options={readerModeOptions}
            value={readerMode}
            onChange={onReaderModeChange}
          />
        </div>
      )}

      {/* CodeGraph Symbol Outline Popover */}
      {shouldRenderMenu &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: dropdownPos.top, left: dropdownPos.left }}
            className="fixed z-[220] w-[268px] max-h-[320px] flex flex-col rounded-xl border border-border-200/65 glass-alt bg-bg-100/95 shadow-xl overflow-hidden"
          >
            <div className="relative flex items-center gap-1.5 px-2.5 py-1.5 border-b border-border-200/40">
              <SearchIcon size={12} className="text-text-400 shrink-0" />
              <input
                ref={filterInputRef}
                type="text"
                value={symbolFilter}
                onChange={e => setSymbolFilter(e.target.value)}
                placeholder={t('fileExplorer.filterSymbols')}
                className="w-full bg-transparent text-[length:var(--fs-xs)] text-text-100 placeholder:text-text-400 outline-none border-none"
              />
            </div>

            <div className="flex-1 overflow-y-auto panel-scrollbar-y p-1">
              {filteredSymbols.length === 0 ? (
                <div className="px-3 py-4 text-center text-[length:var(--fs-xs)] text-text-400">
                  {t('fileExplorer.noSymbols')}
                </div>
              ) : (
                filteredSymbols.map(sym => {
                  const badge = formatSymbolKindBadge(sym.kind)
                  return (
                    <button
                      key={sym.id}
                      type="button"
                      onClick={() => {
                        setSymbolsOpen(false)
                        if (readerMode === 'diff') onReaderModeChange('code')
                        onJumpToLine(sym.line)
                      }}
                      className="w-full flex items-center justify-between gap-2 rounded-md px-2 py-1 text-left hover:bg-bg-200/65 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`shrink-0 rounded px-1 py-px font-mono text-[9px] font-semibold uppercase ${badge.colorClass}`}
                        >
                          {badge.tag}
                        </span>
                        <span className="truncate font-mono text-[length:var(--fs-xs)] text-text-100">{sym.name}</span>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] text-text-500">:{sym.line}</span>
                    </button>
                  )
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
})
