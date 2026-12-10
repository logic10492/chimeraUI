// ============================================
// FileExplorer - 自适应主从文件工作台 (Master-Detail File Workbench)
// - 未打开文件时：窄右栏单列铺满文件树
// - 打开文件后：右栏自动弹簧扩宽，内部变为「左窄文件树（可调宽/折叠）+ 右宽屏文件阅读器」
// - 关闭全部文件后：自动还原为单列窄文件树
// ============================================

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFileExplorer, type FileTreeNode } from '../hooks/useFileExplorer'
import { layoutStore, useLayoutStore } from '../store/layoutStore'
import { MAX_FILE_TREE_WIDTH, MIN_FILE_TREE_WIDTH } from '../store/layoutStore.utils'
import {
  RetryIcon,
  AlertCircleIcon,
  SearchIcon,
  CloseIcon,
  LocateIcon,
  CollapseAllIcon,
  PatchIcon,
} from './Icons'
import { getMaterialIconUrl } from '../utils/materialIcons'
import { searchText, searchFiles } from '../api/file'
import type { TextSearchMatch } from '../api/types'
import type { FileExplorerProps } from './FileExplorer.types'
import { getSearchMatchRanges } from './FileExplorer.utils'
import { FilePreview } from './FileExplorerFilePreview'
import { TextSearchResults } from './FileExplorerTextSearchResults'
import { FileTreeItem } from './FileExplorerFileTreeItem'

export { DiffPreview } from './FileExplorerDiffPreview'

const COMPACT_DRAWER_BREAKPOINT = 540

export const FileExplorer = memo(function FileExplorer({
  panelTabId,
  directory,
  previewFile,
  previewFiles,
  position = 'right',
  isPanelResizing = false,
  sessionId,
}: FileExplorerProps) {
  const { t } = useTranslation(['components', 'common'])
  const { fileTreeWidth, fileTreeCollapsed } = useLayoutStore()
  const containerRef = useRef<HTMLDivElement>(null)
  const treeScrollRef = useRef<HTMLDivElement>(null)
  const treePaneRef = useRef<HTMLDivElement>(null)
  const searchRequestIdRef = useRef(0)

  const [containerWidth, setContainerWidth] = useState(880)
  const [isTreeResizing, setIsTreeResizing] = useState(false)
  const [modifiedOnly, setModifiedOnly] = useState(false)
  const [mobileTreeDrawerOpen, setMobileTreeDrawerOpen] = useState(false)

  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<TextSearchMatch[]>([])
  const [fileResults, setFileResults] = useState<string[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  const isAnyResizing = isPanelResizing || isTreeResizing

  // Observe FileExplorer container width for responsive compact overlay fallback
  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const rect = el.getBoundingClientRect()
    if (rect.width > 0) setContainerWidth(rect.width)

    const ro = new ResizeObserver(entries => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(entry.contentRect.width)
        }
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const {
    tree,
    isLoading,
    error,
    expandedPaths,
    toggleExpand,
    collapseAll,
    revealPath,
    previewContent,
    previewLoading,
    previewError,
    loadPreview,
    clearPreview,
    fileStatus,
    fileDiffs,
    refresh,
  } = useFileExplorer({
    directory,
    autoLoad: true,
    sessionId: sessionId || undefined,
    consumerId: `file-explorer-${panelTabId}`,
  })

  // 当 previewFile 改变时加载预览
  useEffect(() => {
    if (previewFile) {
      loadPreview(previewFile.path)
    } else {
      clearPreview()
    }
  }, [previewFile, loadPreview, clearPreview])

  const handleRefresh = useCallback(async () => {
    await refresh()
    if (previewFile) {
      await loadPreview(previewFile.path)
    }
  }, [loadPreview, previewFile, refresh])

  // 单击文件：预览态（复用斜体预览槽）；单击目录：展开/收起
  const handleFileClick = useCallback(
    (node: FileTreeNode) => {
      if (node.type === 'directory') {
        toggleExpand(node.path)
      } else {
        layoutStore.openFilePreview({ path: node.path, name: node.name }, position, { preview: true })
        setMobileTreeDrawerOpen(false)
      }
    },
    [toggleExpand, position],
  )

  // 双击文件：固定常驻标签
  const handleFileDoubleClick = useCallback(
    (node: FileTreeNode) => {
      if (node.type === 'directory') return
      layoutStore.openFilePreview({ path: node.path, name: node.name, pinned: true }, position, { preview: false })
      setMobileTreeDrawerOpen(false)
    },
    [position],
  )

  const handleClosePreview = useCallback(() => {
    layoutStore.closeAllFilePreviews(panelTabId)
    setMobileTreeDrawerOpen(false)
  }, [panelTabId])

  const handleActivatePreview = useCallback(
    (path: string) => {
      layoutStore.activateFilePreview(panelTabId, path)
    },
    [panelTabId],
  )

  const handlePinPreview = useCallback(
    (path: string) => {
      layoutStore.pinFilePreview(panelTabId, path)
    },
    [panelTabId],
  )

  const handleClosePreviewTab = useCallback(
    (path: string) => {
      layoutStore.closeFilePreview(panelTabId, path)
    },
    [panelTabId],
  )

  const handleReorderPreviewTabs = useCallback(
    (draggedPath: string, targetPath: string) => {
      layoutStore.reorderFilePreviews(panelTabId, draggedPath, targetPath)
    },
    [panelTabId],
  )

  const showPreview = Boolean(previewFile) || previewLoading || Boolean(previewError)
  const isOverlayTreeMode = showPreview && containerWidth > 0 && containerWidth < COMPACT_DRAWER_BREAKPOINT
  const isTreeVisible = !showPreview || (isOverlayTreeMode ? mobileTreeDrawerOpen : !fileTreeCollapsed)

  const handleToggleTree = useCallback(() => {
    if (isOverlayTreeMode) {
      setMobileTreeDrawerOpen(prev => !prev)
    } else {
      layoutStore.toggleFileTreeCollapsed()
    }
  }, [isOverlayTreeMode])

  const handleRevealInTree = useCallback(
    (targetPath?: string) => {
      const pathToReveal = targetPath ?? previewFile?.path
      if (!pathToReveal) return
      if (modifiedOnly) setModifiedOnly(false)
      if (isOverlayTreeMode) {
        setMobileTreeDrawerOpen(true)
      } else if (fileTreeCollapsed) {
        layoutStore.setFileTreeCollapsed(false)
      }
      revealPath(pathToReveal)
      const normalized = pathToReveal.replace(/\\/g, '/').replace(/^\.\//, '')
      window.setTimeout(() => {
        const container = treeScrollRef.current
        if (!container) return
        const escaped =
          typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(normalized)
            : normalized.replace(/"/g, '\\"')
        const item = container.querySelector<HTMLElement>(`[data-tree-path="${escaped}"]`)
        item?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }, 140)
    },
    [fileTreeCollapsed, isOverlayTreeMode, modifiedOnly, previewFile?.path, revealPath],
  )

  // Horizontal resize handle for left File Tree width
  const handleTreeResizeStart = useCallback(
    (e: React.PointerEvent) => {
      if (!e.isPrimary) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.preventDefault()

      const treePane = treePaneRef.current
      if (!treePane) return

      setIsTreeResizing(true)
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
      window.dispatchEvent(new CustomEvent('panel-resize-start'))

      const startX = e.clientX
      const startWidth = treePane.getBoundingClientRect().width || fileTreeWidth
      let currentWidth = startWidth
      let rafId = 0

      const onMove = (ev: PointerEvent) => {
        if (rafId) cancelAnimationFrame(rafId)
        rafId = requestAnimationFrame(() => {
          const maxAllowed = Math.min(MAX_FILE_TREE_WIDTH, Math.max(MIN_FILE_TREE_WIDTH, containerWidth - 280))
          currentWidth = Math.min(Math.max(startWidth + (ev.clientX - startX), MIN_FILE_TREE_WIDTH), maxAllowed)
          treePane.style.width = `${currentWidth}px`
        })
      }

      const onUp = () => {
        if (rafId) cancelAnimationFrame(rafId)
        setIsTreeResizing(false)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerup', onUp)
        document.removeEventListener('pointercancel', onUp)
        layoutStore.setFileTreeWidth(currentWidth)
        window.dispatchEvent(new CustomEvent('panel-resize-end'))
      }

      document.addEventListener('pointermove', onMove)
      document.addEventListener('pointerup', onUp)
      document.addEventListener('pointercancel', onUp)
    },
    [containerWidth, fileTreeWidth],
  )

  const trimmedSearchQuery = searchQuery.trim()
  const isSearchingText = trimmedSearchQuery.length > 0

  useEffect(() => {
    if (!directory || !trimmedSearchQuery) {
      searchRequestIdRef.current += 1
      return
    }

    const requestId = ++searchRequestIdRef.current
    const timer = window.setTimeout(() => {
      setSearchLoading(true)
      setSearchResults([])
      setFileResults([])
      setSearchError(null)

      let fileDone = false
      let textDone = false
      const maybeFinish = () => {
        if (fileDone && textDone && requestId === searchRequestIdRef.current) {
          setSearchLoading(false)
        }
      }

      searchFiles(trimmedSearchQuery, { directory, limit: 50 })
        .then(paths => {
          if (requestId !== searchRequestIdRef.current) return
          setFileResults(paths)
        })
        .catch(() => {})
        .finally(() => {
          fileDone = true
          maybeFinish()
        })

      searchText(trimmedSearchQuery, directory)
        .then(results => {
          if (requestId !== searchRequestIdRef.current) return
          setSearchResults(results)
        })
        .catch(err => {
          if (requestId !== searchRequestIdRef.current) return
          setSearchResults([])
          setSearchError(err instanceof Error ? err.message : t('fileExplorer.textSearchFailed'))
        })
        .finally(() => {
          textDone = true
          maybeFinish()
        })
    }, 220)

    return () => {
      window.clearTimeout(timer)
    }
  }, [directory, trimmedSearchQuery, t])

  const handleSearchResultClick = useCallback(
    (match: TextSearchMatch) => {
      const path = match.path.text
      const name = path.split(/[/\\]/).pop() || path
      layoutStore.openFilePreview(
        {
          path,
          name,
          pinned: true,
          targetLine: match.line_number,
          targetKey: `${path}:${match.line_number}:${match.absolute_offset}:${Date.now()}`,
          targetRanges: getSearchMatchRanges(match),
        },
        position,
      )
      setMobileTreeDrawerOpen(false)
    },
    [position],
  )

  const handleFileResultClick = useCallback(
    (path: string) => {
      const name = path.split(/[/\\]/).pop() || path
      layoutStore.openFilePreview({ path, name, pinned: true }, position)
      setMobileTreeDrawerOpen(false)
    },
    [position],
  )

  const handleSearchQueryChange = useCallback((value: string) => {
    setSearchQuery(value)
    if (!value.trim()) {
      setSearchResults([])
      setFileResults([])
      setSearchLoading(false)
      setSearchError(null)
    }
  }, [])

  // Modified files list (filters out rolled-up parent directory entries)
  const modifiedFileEntries = useMemo(() => {
    if (fileStatus.size === 0) return []
    const allPaths = Array.from(fileStatus.keys())
    const dirPrefixes = new Set<string>()
    for (const p of allPaths) {
      const parts = p.split('/')
      for (let i = 1; i < parts.length; i++) {
        dirPrefixes.add(parts.slice(0, i).join('/'))
      }
    }
    return Array.from(fileStatus.entries())
      .filter(([path]) => !dirPrefixes.has(path) || fileDiffs.has(path))
      .sort(([a], [b]) => a.localeCompare(b))
  }, [fileDiffs, fileStatus])

  const activeNormalizedPath = previewFile?.path ? previewFile.path.replace(/\\/g, '/').replace(/^\.\//, '') : null
  const activeFileDiff = activeNormalizedPath ? (fileDiffs.get(activeNormalizedPath) ?? null) : null

  if (!directory) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-text-400 text-[length:var(--fs-base)] gap-2 p-4">
        <img
          src={getMaterialIconUrl('folder', 'directory', false)}
          alt=""
          width={32}
          height={32}
          className="opacity-30"
          onError={e => {
            e.currentTarget.style.visibility = 'hidden'
          }}
        />
        <span className="text-center">{t('fileExplorer.selectProject')}</span>
      </div>
    )
  }

  const treeElement = (
    <div
      ref={treePaneRef}
      className={`flex flex-col h-full min-h-0 overflow-hidden bg-surface-panel ${
        !showPreview
          ? 'w-full flex-1'
          : isOverlayTreeMode
            ? 'absolute inset-y-0 left-0 z-30 w-[min(260px,82%)] shadow-xl border-r border-border-200/60'
            : 'shrink-0 border-r border-border-200/40'
      }`}
      style={
        showPreview && !isOverlayTreeMode
          ? {
              width: `${Math.min(fileTreeWidth, Math.max(MIN_FILE_TREE_WIDTH, containerWidth - 260))}px`,
            }
          : undefined
      }
    >
      {/* Tree Toolbar */}
      <div className="relative flex h-9 items-center gap-1 px-2 shrink-0 border-b border-border-200/35">
        <div className="relative group min-w-0 flex-1">
          <SearchIcon className="absolute left-2 top-1/2 -translate-y-1/2 text-text-400 w-3.5 h-3.5 group-focus-within:text-accent-main-100 transition-colors" />
          <input
            type="text"
            name="file-explorer-text-search"
            value={searchQuery}
            onChange={e => handleSearchQueryChange(e.target.value)}
            placeholder={t('fileExplorer.searchFiles')}
            aria-label={t('fileExplorer.searchFiles')}
            autoComplete="off"
            className="w-full bg-bg-200/45 hover:bg-bg-200/65 focus:bg-bg-000 border border-transparent focus:border-border-200 rounded-md py-1 pl-[26px] pr-6 text-[length:var(--fs-xs)] text-text-100 placeholder:text-text-400/75 outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => handleSearchQueryChange('')}
              className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-4 w-4 items-center justify-center text-text-400 hover:text-text-100 rounded transition-colors"
              aria-label={t('fileExplorer.clearSearch')}
              title={t('fileExplorer.clearSearch')}
            >
              <CloseIcon size={11} />
            </button>
          )}
        </div>

        {/* Action buttons: Modified Only, Locate Active File, Collapse All, Refresh */}
        <div className="flex items-center gap-0.5 shrink-0">
          {modifiedFileEntries.length > 0 && (
            <button
              type="button"
              onClick={() => setModifiedOnly(prev => !prev)}
              aria-pressed={modifiedOnly}
              aria-label={t('fileExplorer.modifiedOnly')}
              title={`${t('fileExplorer.modifiedOnly')} (${modifiedFileEntries.length})`}
              className={`inline-flex h-6 items-center gap-0.5 px-1.5 rounded-md text-[10px] font-mono font-medium transition-colors ${
                modifiedOnly
                  ? 'bg-accent-main-100/15 text-accent-main-100 ring-1 ring-accent-main-100/35'
                  : 'text-text-400 hover:text-text-100 hover:bg-bg-200/55'
              }`}
            >
              <PatchIcon size={11} />
              <span>{modifiedFileEntries.length}</span>
            </button>
          )}

          {previewFile && (
            <button
              type="button"
              onClick={() => handleRevealInTree()}
              aria-label={t('fileExplorer.revealActiveFile')}
              title={t('fileExplorer.revealActiveFile')}
              className="inline-flex h-6 w-6 items-center justify-center text-text-400 hover:text-text-100 hover:bg-bg-200/55 rounded-md transition-colors"
            >
              <LocateIcon size={12} />
            </button>
          )}

          {expandedPaths.size > 0 && !modifiedOnly && (
            <button
              type="button"
              onClick={collapseAll}
              aria-label={t('fileExplorer.collapseAll')}
              title={t('fileExplorer.collapseAll')}
              className="inline-flex h-6 w-6 items-center justify-center text-text-400 hover:text-text-100 hover:bg-bg-200/55 rounded-md transition-colors"
            >
              <CollapseAllIcon size={12} />
            </button>
          )}

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isLoading}
            aria-label={t('common:refresh')}
            title={t('common:refresh')}
            className="inline-flex h-6 w-6 items-center justify-center text-text-400 hover:text-text-100 hover:bg-bg-200/55 rounded-md transition-colors disabled:opacity-50"
          >
            <RetryIcon size={12} className={isLoading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Tree Content */}
      <div ref={treeScrollRef} className="flex-1 overflow-auto panel-scrollbar-y">
        {isSearchingText ? (
          <TextSearchResults
            results={searchResults}
            fileResults={fileResults}
            isLoading={searchLoading}
            error={searchError}
            onSelect={handleSearchResultClick}
            onSelectFile={handleFileResultClick}
            directory={directory}
          />
        ) : modifiedOnly ? (
          modifiedFileEntries.length === 0 ? (
            <div className="flex items-center justify-center h-20 px-3 text-center text-text-400 text-[length:var(--fs-xs)]">
              {t('fileExplorer.noModifiedFiles')}
            </div>
          ) : (
            <div className="py-1">
              {modifiedFileEntries.map(([filePath, item]) => {
                const name = filePath.split('/').pop() || filePath
                const parentDir = filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/')) : ''
                const isActive = activeNormalizedPath === filePath
                const badge = item.status === 'added' ? 'A' : item.status === 'deleted' ? 'D' : 'M'
                const badgeClass =
                  badge === 'A'
                    ? 'text-success-100 bg-success-100/12'
                    : badge === 'D'
                      ? 'text-danger-100 bg-danger-100/12'
                      : 'text-warning-100 bg-warning-100/12'
                return (
                  <button
                    key={filePath}
                    type="button"
                    onClick={() => {
                      layoutStore.openFilePreview({ path: filePath, name }, position, { preview: true })
                      setMobileTreeDrawerOpen(false)
                    }}
                    onDoubleClick={() => {
                      layoutStore.openFilePreview({ path: filePath, name, pinned: true }, position, { preview: false })
                      setMobileTreeDrawerOpen(false)
                    }}
                    className={`relative w-full flex items-center gap-1.5 px-2.5 py-1 text-left transition-colors text-[length:var(--fs-xs)] ${
                      isActive
                        ? 'bg-accent-main-100/12 text-text-100 font-medium'
                        : 'text-text-200 hover:bg-bg-200/55 hover:text-text-100'
                    }`}
                    title={filePath}
                  >
                    {isActive && (
                      <span className="pointer-events-none absolute left-0 top-1 bottom-1 w-[2.5px] rounded-r bg-accent-main-100" />
                    )}
                    <img
                      src={getMaterialIconUrl(filePath, 'file', false)}
                      alt=""
                      width={15}
                      height={15}
                      draggable={false}
                      className="shrink-0"
                      onError={e => {
                        e.currentTarget.style.visibility = 'hidden'
                      }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{name}</div>
                      {parentDir && <div className="truncate text-[10px] text-text-500 font-mono">{parentDir}</div>}
                    </div>
                    {(item.added > 0 || item.removed > 0) && (
                      <span className="shrink-0 font-mono text-[10px] tabular-nums">
                        {item.added > 0 && <span className="text-success-100 mr-1">+{item.added}</span>}
                        {item.removed > 0 && <span className="text-danger-100">-{item.removed}</span>}
                      </span>
                    )}
                    <span className={`shrink-0 rounded px-1 py-px font-mono text-[10px] font-semibold ${badgeClass}`}>
                      {badge}
                    </span>
                  </button>
                )
              })}
            </div>
          )
        ) : isLoading && tree.length === 0 ? (
          <div className="flex items-center justify-center h-20 text-text-400 text-[length:var(--fs-sm)]">
            {t('common:loading')}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center h-20 text-danger-100 text-[length:var(--fs-sm)] gap-1 px-4">
            <AlertCircleIcon size={16} />
            <span className="text-center">{error}</span>
          </div>
        ) : tree.length === 0 ? (
          <div className="flex items-center justify-center h-20 text-text-400 text-[length:var(--fs-sm)]">
            {t('fileExplorer.noFilesFound')}
          </div>
        ) : (
          <div className="py-1">
            {tree.map(node => (
              <FileTreeItem
                key={node.path}
                node={node}
                depth={0}
                expandedPaths={expandedPaths}
                fileStatus={fileStatus}
                activePath={activeNormalizedPath}
                onClick={handleFileClick}
                onDoubleClick={handleFileDoubleClick}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div ref={containerRef} className="relative flex h-full w-full min-w-0 overflow-hidden">
      {/* Left File Tree (or full width when no file preview is open) */}
      {isTreeVisible && treeElement}

      {/* Backdrop when tree is opened as an overlay drawer on narrow viewports */}
      {isOverlayTreeMode && mobileTreeDrawerOpen && (
        <div
          aria-hidden="true"
          className="absolute inset-0 z-20 bg-[hsl(var(--always-black)/0.35)]"
          onClick={() => setMobileTreeDrawerOpen(false)}
        />
      )}

      {/* Horizontal Resize Handle between Tree and FilePreview */}
      {showPreview && !isOverlayTreeMode && !fileTreeCollapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          className={`relative z-20 w-1 -ml-0.5 shrink-0 cursor-col-resize transition-colors ${
            isTreeResizing ? 'bg-accent-main-100' : 'bg-transparent hover:bg-accent-main-100/50'
          }`}
          onPointerDown={handleTreeResizeStart}
        />
      )}

      {/* Right Wide File Reader */}
      {showPreview && (
        <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full bg-bg-100">
          <FilePreview
            previewFiles={previewFiles}
            path={previewFile?.path ?? null}
            directory={directory}
            sessionId={sessionId}
            fileDiff={activeFileDiff}
            targetLine={previewFile?.targetLine}
            targetKey={previewFile?.targetKey}
            targetRanges={previewFile?.targetRanges}
            content={previewContent}
            isLoading={previewLoading}
            error={previewError}
            isTreeCollapsed={isOverlayTreeMode ? !mobileTreeDrawerOpen : fileTreeCollapsed}
            onToggleTree={handleToggleTree}
            onRevealInTree={handleRevealInTree}
            onClose={handleClosePreview}
            onActivatePreview={handleActivatePreview}
            onPinPreview={handlePinPreview}
            onClosePreview={handleClosePreviewTab}
            onReorderPreview={handleReorderPreviewTabs}
            isResizing={isAnyResizing}
          />
        </div>
      )}
    </div>
  )
})
