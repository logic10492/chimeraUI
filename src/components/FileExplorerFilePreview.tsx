// ============================================
// File Preview - 宽屏多标签文件阅读器
// 集成：父目录同名消歧标签、预览/固定双态、面包屑 + CodeGraph 符号大纲、
// 原地 Code | Diff 切换、Git 行号槽变更标记、代码选区引用浮动工具条
// ============================================

import { diffLines } from 'diff'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CodePreview, type CodeSelectionSnapshot } from './CodePreview'
import { CodeSelectionToolbar } from './CodeSelectionToolbar'
import { DiffViewer, type ViewMode } from './DiffViewer'
import { FilePreviewBreadcrumbBar } from './FilePreviewBreadcrumbBar'
import { PreviewTabsBar, type PreviewTabsBarItem } from './PreviewTabsBar'
import type { GitLineChangeKind } from './codeMirrorReadonlyExtensions'
import { useFullscreenLayer } from '../contexts/useFullscreen'
import { detectLanguage } from '../utils/languageUtils'
import { extractContentFromUnifiedDiff } from '../utils/diffUtils'
import {
  getPreviewCategory,
  isBinaryContent,
  isTextualMedia,
  buildDataUrl,
  buildTextDataUrl,
  decodeBase64Text,
} from '../utils/mimeUtils'
import { downloadFileContent } from '../utils/downloadUtils'
import { DownloadIcon, MaximizeIcon, AlertCircleIcon, SidebarIcon } from './Icons'
import { isHtmlPreview, isMarkdownPreview } from './FileExplorer.utils'
import { MediaPreview } from './FileExplorerMediaPreview'
import { BinaryPlaceholder } from './FileExplorerBinaryPlaceholder'
import { TextMediaPreview } from './FileExplorerTextMediaPreview'
import { MarkdownFilePreview } from './FileExplorerMarkdownFilePreview'
import { HtmlFilePreview } from './FileExplorerHtmlFilePreview'
import type { FileContent, FileDiff } from '../api/types'
import type { PreviewFile } from '../store/layoutStore'
import type { FilePreviewProps } from './FileExplorer.types'

function buildDisambiguatedTabLabels(files: PreviewFile[]): Map<string, { name: string; parent?: string }> {
  const counts = new Map<string, number>()
  for (const f of files) {
    counts.set(f.name, (counts.get(f.name) ?? 0) + 1)
  }
  const result = new Map<string, { name: string; parent?: string }>()
  for (const f of files) {
    if ((counts.get(f.name) ?? 0) > 1) {
      const parts = f.path.replace(/\\/g, '/').split('/').filter(Boolean)
      const parent = parts.length >= 2 ? parts[parts.length - 2] : undefined
      result.set(f.path, { name: f.name, parent })
    } else {
      result.set(f.path, { name: f.name })
    }
  }
  return result
}

function computeLineChangesFromBeforeAfter(before: string, after: string): Map<number, GitLineChangeKind> {
  const markers = new Map<number, GitLineChangeKind>()
  if (before === after) return markers

  const changes = diffLines(before, after)
  let newLine = 1
  let pendingRemoved = false

  for (const part of changes) {
    const rawCount = part.count ?? part.value.split('\n').length - (part.value.endsWith('\n') ? 1 : 0)
    const lineCount = Math.max(0, rawCount)

    if (part.removed) {
      pendingRemoved = true
      continue
    }

    if (part.added) {
      const kind: GitLineChangeKind = pendingRemoved ? 'modified' : 'added'
      for (let i = 0; i < lineCount; i++) {
        markers.set(newLine + i, kind)
      }
      newLine += lineCount
      pendingRemoved = false
      continue
    }

    if (pendingRemoved) {
      markers.set(Math.max(1, newLine), 'deleted')
      pendingRemoved = false
    }
    newLine += lineCount
  }

  if (pendingRemoved) {
    markers.set(Math.max(1, newLine - 1), 'deleted')
  }

  return markers
}

function computeLineChangesFromHunks(content: FileContent | null): {
  markers: Map<number, GitLineChangeKind>
  additions: number
  deletions: number
  beforeText: string | null
} {
  const markers = new Map<number, GitLineChangeKind>()
  const hunks = content?.patch?.hunks
  if (!content || !hunks || hunks.length === 0 || isBinaryContent(content.encoding)) {
    return { markers, additions: 0, deletions: 0, beforeText: null }
  }

  let additions = 0
  let deletions = 0
  for (const hunk of hunks) {
    let newLine = hunk.newStart
    let pendingDelete = false
    for (const rawLine of hunk.lines) {
      if (rawLine.startsWith('+')) {
        additions++
        markers.set(newLine, pendingDelete ? 'modified' : 'added')
        newLine++
      } else if (rawLine.startsWith('-')) {
        deletions++
        pendingDelete = true
      } else {
        if (pendingDelete) {
          markers.set(Math.max(1, newLine), 'deleted')
          pendingDelete = false
        }
        newLine++
      }
    }
    if (pendingDelete) {
      markers.set(Math.max(1, newLine - 1), 'deleted')
    }
  }

  // Reconstruct `before` from current file content by inverting hunks when possible
  let beforeText: string | null = null
  try {
    const afterLines = content.content.split('\n')
    const out: string[] = []
    let afterCursor = 1
    for (const hunk of hunks) {
      while (afterCursor < hunk.newStart && afterCursor <= afterLines.length) {
        out.push(afterLines[afterCursor - 1] ?? '')
        afterCursor++
      }
      for (const rawLine of hunk.lines) {
        if (rawLine.startsWith('-')) {
          out.push(rawLine.slice(1))
        } else if (rawLine.startsWith('+')) {
          afterCursor++
        } else {
          out.push(rawLine.startsWith(' ') ? rawLine.slice(1) : (afterLines[afterCursor - 1] ?? ''))
          afterCursor++
        }
      }
    }
    while (afterCursor <= afterLines.length) {
      out.push(afterLines[afterCursor - 1] ?? '')
      afterCursor++
    }
    beforeText = out.join('\n')
  } catch {
    beforeText = null
  }

  return { markers, additions, deletions, beforeText }
}

function resolveDiffPayload(fileDiff: FileDiff | null | undefined, content: FileContent | null) {
  if (fileDiff) {
    let before = fileDiff.before ?? ''
    let after = fileDiff.after ?? (!isBinaryContent(content?.encoding) ? (content?.content ?? '') : '')
    const rawPatch = (fileDiff as unknown as { patch?: string }).patch
    if (!before && !after && typeof rawPatch === 'string' && rawPatch) {
      const extracted = extractContentFromUnifiedDiff(rawPatch)
      before = extracted.before
      after = extracted.after
    }
    const markers = computeLineChangesFromBeforeAfter(before, after)
    return {
      hasDiff: true,
      before,
      after,
      stats: { additions: fileDiff.additions ?? 0, deletions: fileDiff.deletions ?? 0 },
      markers,
    }
  }

  const fromHunks = computeLineChangesFromHunks(content)
  if (fromHunks.markers.size > 0 && fromHunks.beforeText !== null && content && !isBinaryContent(content.encoding)) {
    return {
      hasDiff: true,
      before: fromHunks.beforeText,
      after: content.content,
      stats: { additions: fromHunks.additions, deletions: fromHunks.deletions },
      markers: fromHunks.markers,
    }
  }

  return {
    hasDiff: false,
    before: '',
    after: '',
    stats: null,
    markers: fromHunks.markers,
  }
}

export function FilePreview({
  previewFiles,
  path,
  directory,
  sessionId,
  fileDiff,
  targetLine,
  targetKey,
  targetRanges,
  content,
  isLoading,
  error,
  isTreeCollapsed = false,
  onToggleTree,
  onRevealInTree,
  onClose,
  onActivatePreview,
  onPinPreview,
  onClosePreview,
  onReorderPreview,
  isResizing = false,
}: FilePreviewProps) {
  const { t } = useTranslation(['components', 'common'])
  const scrollRef = useRef<HTMLDivElement>(null)

  const [readerMode, setReaderMode] = useState<'code' | 'diff'>('code')
  const [diffViewMode, setDiffViewMode] = useState<ViewMode>('unified')
  const [manualJump, setManualJump] = useState<{ path: string; line: number; key: string } | null>(null)
  const [codeSelection, setCodeSelection] = useState<CodeSelectionSnapshot | null>(null)
  const resetIdentity = `${path ?? ''}\0${targetKey ?? ''}\0${targetLine ?? ''}`
  const [prevResetIdentity, setPrevResetIdentity] = useState(resetIdentity)

  // Switching files or receiving a new external targetLine resets readerMode back to code
  if (prevResetIdentity !== resetIdentity) {
    setPrevResetIdentity(resetIdentity)
    if (readerMode !== 'code') setReaderMode('code')
    if (codeSelection !== null) setCodeSelection(null)
  }

  const effectiveTargetLine = manualJump && manualJump.path === path ? manualJump.line : targetLine
  const effectiveTargetKey = manualJump && manualJump.path === path ? manualJump.key : targetKey
  const effectiveTargetRanges = manualJump && manualJump.path === path ? undefined : targetRanges

  const handleJumpToLine = useCallback(
    (line: number) => {
      if (!path) return
      setManualJump({ path, line, key: `${path}:sym:${line}:${Date.now()}` })
    },
    [path],
  )

  const fileName = path?.split(/[/\\]/).pop() || 'Untitled'
  const language = path ? detectLanguage(path) : 'text'

  const handleDownload = useCallback(() => {
    if (content) {
      downloadFileContent(content, fileName)
    }
  }, [content, fileName])

  const disambiguated = useMemo(() => buildDisambiguatedTabLabels(previewFiles), [previewFiles])

  const previewTabItems = useMemo<PreviewTabsBarItem[]>(
    () =>
      previewFiles.map(file => {
        const labelMeta = disambiguated.get(file.path) ?? { name: file.name }
        const isUnpinned = file.pinned === false
        return {
          id: file.path,
          title: isUnpinned ? `${file.path} (${t('fileExplorer.pinTab')})` : file.path,
          closeTitle: `${t('common:close')} ${file.name}`,
          iconPath: file.path,
          pinned: file.pinned,
          label: (
            <span className="inline-flex items-baseline gap-1 whitespace-nowrap text-[length:var(--fs-xs)] font-mono">
              {labelMeta.parent && <span className="text-text-500 text-[10px]">{labelMeta.parent}/</span>}
              <span>{labelMeta.name}</span>
            </span>
          ),
        }
      }),
    [disambiguated, previewFiles, t],
  )

  const diffPayload = useMemo(() => resolveDiffPayload(fileDiff, content), [content, fileDiff])

  // 处理内容类型分发
  const displayContent = useMemo(() => {
    if (!content) return null

    const category = getPreviewCategory(content.mimeType)

    if (isMarkdownPreview(language, content.mimeType)) {
      const text = isBinaryContent(content.encoding) ? decodeBase64Text(content.content) : content.content
      return {
        type: 'markdown' as const,
        text,
      }
    }

    if (isHtmlPreview(language, content.mimeType)) {
      const text = isBinaryContent(content.encoding) ? decodeBase64Text(content.content) : content.content
      return {
        type: 'html' as const,
        text,
      }
    }

    if (isTextualMedia(content.mimeType)) {
      const isBase64 = isBinaryContent(content.encoding)
      const text = isBase64 ? decodeBase64Text(content.content) : content.content
      const dataUrl = isBase64
        ? buildDataUrl(content.mimeType!, content.content)
        : buildTextDataUrl(content.mimeType!, content.content)
      return {
        type: 'textMedia' as const,
        text,
        dataUrl,
        category: category!,
        mimeType: content.mimeType!,
      }
    }

    if (isBinaryContent(content.encoding) && category) {
      return {
        type: 'media' as const,
        category,
        dataUrl: buildDataUrl(content.mimeType!, content.content),
        mimeType: content.mimeType!,
      }
    }

    if (isBinaryContent(content.encoding)) {
      return {
        type: 'binary' as const,
        mimeType: content.mimeType || 'application/octet-stream',
      }
    }

    return {
      type: 'text' as const,
      text: content.content,
    }
  }, [content, language])

  // 全屏内容
  const fullscreenContent = useMemo((): ReactNode => {
    if (!displayContent) return null
    if (readerMode === 'diff' && diffPayload.hasDiff) {
      return (
        <DiffViewer
          before={diffPayload.before}
          after={diffPayload.after}
          language={language || 'text'}
          viewMode={diffViewMode}
          stateKey={`file-diff-fs:${path ?? fileName}`}
        />
      )
    }
    switch (displayContent.type) {
      case 'media':
        return (
          <MediaPreview
            category={displayContent.category}
            dataUrl={displayContent.dataUrl}
            mimeType={displayContent.mimeType}
            fileName={fileName}
          />
        )
      case 'binary':
        return <BinaryPlaceholder mimeType={displayContent.mimeType} fileName={fileName} onDownload={handleDownload} />
      case 'textMedia':
        return (
          <TextMediaPreview
            key={effectiveTargetKey ?? path ?? fileName}
            dataUrl={displayContent.dataUrl}
            text={displayContent.text}
            language={language || 'xml'}
            fileName={fileName}
            isResizing={false}
            targetLine={effectiveTargetLine}
            targetKey={effectiveTargetKey}
            targetRanges={effectiveTargetRanges}
          />
        )
      case 'markdown':
        return (
          <MarkdownFilePreview
            key={effectiveTargetKey ?? path ?? fileName}
            text={displayContent.text}
            isResizing={false}
            targetLine={effectiveTargetLine}
            targetKey={effectiveTargetKey}
            targetRanges={effectiveTargetRanges}
          />
        )
      case 'html':
        return (
          <HtmlFilePreview
            key={effectiveTargetKey ?? path ?? fileName}
            text={displayContent.text}
            isResizing={false}
            targetLine={effectiveTargetLine}
            targetKey={effectiveTargetKey}
            targetRanges={effectiveTargetRanges}
          />
        )
      case 'text':
        return (
          <CodePreview
            code={displayContent.text}
            language={language || 'text'}
            targetLine={effectiveTargetLine}
            targetKey={effectiveTargetKey}
            targetRanges={effectiveTargetRanges}
            gitLineChanges={diffPayload.markers}
          />
        )
      default:
        return null
    }
  }, [
    diffPayload,
    diffViewMode,
    displayContent,
    effectiveTargetKey,
    effectiveTargetLine,
    effectiveTargetRanges,
    fileName,
    handleDownload,
    language,
    path,
    readerMode,
  ])

  const fullscreenHeaderRight = useMemo(
    () =>
      content ? (
        <button
          onClick={handleDownload}
          className="p-1.5 text-text-400 hover:text-text-100 hover:bg-bg-200/60 rounded-lg transition-colors"
          title={`${t('common:save')} ${fileName}`}
        >
          <DownloadIcon size={14} />
        </button>
      ) : null,
    [content, fileName, handleDownload, t],
  )

  const fullscreenLayer = useMemo(
    () =>
      fullscreenContent
        ? {
            id: `file-preview:${path || fileName}`,
            title: fileName,
            headerRight: fullscreenHeaderRight,
            content: fullscreenContent,
          }
        : null,
    [fileName, fullscreenContent, fullscreenHeaderRight, path],
  )
  const { open: openFullscreen } = useFullscreenLayer(fullscreenLayer)

  const canShowInlineDiff = diffPayload.hasDiff && displayContent?.type !== 'media' && displayContent?.type !== 'binary'

  return (
    <div className="flex flex-col h-full min-w-0 relative">
      <PreviewTabsBar
        items={previewTabItems}
        activeId={path}
        closeAllTitle={t('common:closeAllTabs')}
        onActivate={onActivatePreview}
        onDoubleClick={onPinPreview}
        onClose={onClosePreview}
        onCloseAll={onClose}
        onReorder={onReorderPreview}
        tabWidthClassName="w-auto max-w-none min-w-max"
        leadingActions={
          onToggleTree ? (
            <button
              type="button"
              onClick={onToggleTree}
              aria-pressed={!isTreeCollapsed}
              aria-label={t('fileExplorer.toggleFileTree')}
              title={t('fileExplorer.toggleFileTree')}
              className={`p-1 rounded transition-colors cursor-pointer ${
                !isTreeCollapsed
                  ? 'text-accent-main-100 bg-accent-main-100/12 hover:bg-accent-main-100/20'
                  : 'text-text-400 hover:text-text-100 hover:bg-bg-300/50'
              }`}
            >
              <SidebarIcon size={13} />
            </button>
          ) : null
        }
        rightActions={
          content ? (
            <>
              <button
                type="button"
                onClick={openFullscreen}
                className="p-1 text-text-400 hover:text-text-100 hover:bg-bg-300/50 rounded transition-colors"
                title={t('contentBlock.fullscreen')}
              >
                <MaximizeIcon size={12} />
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="p-1 text-text-400 hover:text-text-100 hover:bg-bg-300/50 rounded transition-colors"
                title={`${t('common:save')} ${fileName}`}
              >
                <DownloadIcon size={12} />
              </button>
            </>
          ) : null
        }
      />

      {path && (
        <FilePreviewBreadcrumbBar
          path={path}
          directory={directory}
          sessionId={sessionId}
          hasDiff={canShowInlineDiff}
          diffStats={diffPayload.stats}
          readerMode={readerMode}
          onReaderModeChange={setReaderMode}
          diffViewMode={diffViewMode}
          onDiffViewModeChange={setDiffViewMode}
          onJumpToLine={handleJumpToLine}
          onRevealInTree={onRevealInTree}
        />
      )}

      {/* Preview Content */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-auto panel-scrollbar">
        {isLoading ? (
          <div className="flex items-center justify-center h-full text-text-400 text-[length:var(--fs-sm)]">
            {t('common:loading')}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center h-full text-danger-100 text-[length:var(--fs-sm)] gap-1 px-4">
            <AlertCircleIcon size={16} />
            <span className="text-center">{error}</span>
          </div>
        ) : readerMode === 'diff' && canShowInlineDiff ? (
          <DiffViewer
            before={diffPayload.before}
            after={diffPayload.after}
            language={language || 'text'}
            viewMode={diffViewMode}
            isResizing={isResizing}
            stateKey={`file-diff:${path ?? fileName}`}
          />
        ) : displayContent?.type === 'media' ? (
          <MediaPreview
            category={displayContent.category}
            dataUrl={displayContent.dataUrl}
            mimeType={displayContent.mimeType}
            fileName={fileName}
          />
        ) : displayContent?.type === 'binary' ? (
          <BinaryPlaceholder mimeType={displayContent.mimeType} fileName={fileName} onDownload={handleDownload} />
        ) : displayContent?.type === 'textMedia' ? (
          <TextMediaPreview
            key={effectiveTargetKey ?? path ?? fileName}
            dataUrl={displayContent.dataUrl}
            text={displayContent.text}
            language={language || 'xml'}
            fileName={fileName}
            isResizing={isResizing}
            targetLine={effectiveTargetLine}
            targetKey={effectiveTargetKey}
            targetRanges={effectiveTargetRanges}
          />
        ) : displayContent?.type === 'markdown' ? (
          <MarkdownFilePreview
            key={effectiveTargetKey ?? path ?? fileName}
            text={displayContent.text}
            isResizing={isResizing}
            targetLine={effectiveTargetLine}
            targetKey={effectiveTargetKey}
            targetRanges={effectiveTargetRanges}
          />
        ) : displayContent?.type === 'html' ? (
          <HtmlFilePreview
            key={effectiveTargetKey ?? path ?? fileName}
            text={displayContent.text}
            isResizing={isResizing}
            targetLine={effectiveTargetLine}
            targetKey={effectiveTargetKey}
            targetRanges={effectiveTargetRanges}
          />
        ) : displayContent?.type === 'text' ? (
          <CodePreview
            code={displayContent.text}
            language={language || 'text'}
            isResizing={isResizing}
            targetLine={effectiveTargetLine}
            targetKey={effectiveTargetKey}
            targetRanges={effectiveTargetRanges}
            gitLineChanges={diffPayload.markers}
            onSelectionSnapshot={setCodeSelection}
          />
        ) : (
          <div className="flex items-center justify-center h-full text-text-400 text-[length:var(--fs-sm)]">
            {t('common:noContent')}
          </div>
        )}
      </div>

      {/* Floating selection toolbar -> Quote to chat / Ask Question / Copy Reference */}
      {path && (
        <CodeSelectionToolbar
          selection={codeSelection}
          filePath={path}
          language={language || 'text'}
          sessionId={sessionId}
          onDismiss={() => setCodeSelection(null)}
        />
      )}
    </div>
  )
}
