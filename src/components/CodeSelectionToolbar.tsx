/**
 * CodeSelectionToolbar — 代码阅读器选区浮动工具条
 *
 * 在 CodePreview 中选中代码段时通过物理弹簧弹出：
 * - 引用到对话：把 `@path#Lstart-Lend` + 围栏代码块投递到当前会话输入框并聚焦
 * - 疑问（当当前会话已有历史消息可作锚点时）：开启右栏 Question 侧问
 * - 复制引用：复制 `path:Lstart-Lend` 及选中代码
 */

import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { CodeSelectionSnapshot } from './CodeMirrorReadonly'
import { CheckIcon, CopyIcon, QuestionIcon, QuoteIcon } from './Icons'
import { NEW_SESSION_DRAFT_KEY, composerDraftStore } from '../store/composerDraftStore'
import { messageStore } from '../store/messageStore'
import { paneLayoutStore } from '../store/paneLayoutStore'
import { focusPaneInput } from '../utils/paneView'
import { copyTextToClipboard } from '../utils/clipboard'
import { openQuestion } from '../features/question/questionSessions'
import { useSpringPresence } from '../lib/physics'

const TOOLBAR_HEIGHT = 34
const TOOLBAR_GAP = 8
const VIEWPORT_MARGIN = 10

interface CodeSelectionToolbarProps {
  selection: CodeSelectionSnapshot | null
  filePath: string
  language: string
  sessionId?: string | null
  onDismiss: () => void
}

function formatLineRef(path: string, startLine: number, endLine: number): string {
  return startLine === endLine ? `${path}#L${startLine}` : `${path}#L${startLine}-L${endLine}`
}

function buildCodeQuoteBlock(path: string, language: string, startLine: number, endLine: number, text: string): string {
  const ref = formatLineRef(path, startLine, endLine)
  const fence = text.includes('```') ? '````' : '```'
  const langTag = language && language !== 'text' ? language : ''
  const trimmed = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')
  return `@${ref}\n${fence}${langTag}\n${trimmed}\n${fence}\n`
}

export function CodeSelectionToolbar({
  selection,
  filePath,
  language,
  sessionId,
  onDismiss,
}: CodeSelectionToolbarProps) {
  const { t } = useTranslation(['components', 'common'])
  const [lastSelection, setLastSelection] = useState<CodeSelectionSnapshot | null>(selection)
  const [copied, setCopied] = useState(false)
  const selectionIdentity = selection ? `${selection.startLine}:${selection.endLine}:${selection.selectedText}` : ''
  const [prevSelectionIdentity, setPrevSelectionIdentity] = useState(selectionIdentity)

  if (selection && selection !== lastSelection) {
    setLastSelection(selection)
  }
  if (selectionIdentity !== prevSelectionIdentity) {
    setPrevSelectionIdentity(selectionIdentity)
    if (copied) setCopied(false)
  }

  const { shouldRender, ref } = useSpringPresence<HTMLDivElement>(Boolean(selection), {
    from: { opacity: 0, scale: 0.94, y: 5 },
    to: { opacity: 1, scale: 1, y: 0 },
    spring: 'popover',
  })

  useEffect(() => {
    if (!selection) return
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null
      if (target?.closest('[data-code-selection-toolbar]')) return
      if (target?.closest('.cm-editor')) return
      onDismiss()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [onDismiss, selection])

  const active = selection ?? lastSelection

  const anchorMessageId = (() => {
    if (!sessionId) return null
    const sessionState = messageStore.getSessionState(sessionId)
    const messages = sessionState?.messages
    if (!messages || messages.length === 0) return null
    return messages[messages.length - 1]?.info?.id ?? null
  })()

  const handleQuoteToChat = useCallback(() => {
    if (!active) return
    const block = buildCodeQuoteBlock(filePath, language, active.startLine, active.endLine, active.selectedText)
    const targetKey = sessionId ?? paneLayoutStore.getFocusedSessionId() ?? NEW_SESSION_DRAFT_KEY
    composerDraftStore.enqueue(targetKey, {
      quoteText: active.selectedText,
      rawText: block,
      messageId: '',
    })
    onDismiss()
    requestAnimationFrame(() => {
      focusPaneInput(paneLayoutStore.getFocusedPaneId())
    })
  }, [active, filePath, language, onDismiss, sessionId])

  const handleAskQuestion = useCallback(() => {
    if (!active || !sessionId || !anchorMessageId) return
    const quoteText = `${formatLineRef(filePath, active.startLine, active.endLine)}\n${active.selectedText}`
    onDismiss()
    void openQuestion({
      parentSessionId: sessionId,
      anchorMessageId,
      quoteText,
      title: `${filePath.split('/').pop() ?? filePath}:L${active.startLine}`,
    }).catch(err => {
      console.warn('[CodeSelectionToolbar] Failed to open question session:', err)
    })
  }, [active, anchorMessageId, filePath, onDismiss, sessionId])

  const handleCopyReference = useCallback(() => {
    if (!active) return
    const refText = `${formatLineRef(filePath, active.startLine, active.endLine)}\n${active.selectedText}`
    void copyTextToClipboard(refText).then(() => {
      setCopied(true)
      window.setTimeout(() => {
        onDismiss()
      }, 450)
    })
  }, [active, filePath, onDismiss])

  if (!shouldRender || !active) return null

  const rect = active.anchorRect
  const placeBelow = rect.top < TOOLBAR_HEIGHT + TOOLBAR_GAP + VIEWPORT_MARGIN
  const top = placeBelow ? rect.bottom + TOOLBAR_GAP : rect.top - TOOLBAR_HEIGHT - TOOLBAR_GAP
  const half = 130
  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1280
  const centerX = Math.max(
    half + VIEWPORT_MARGIN,
    Math.min(rect.left + Math.min(rect.width, 220) / 2, viewportW - half - VIEWPORT_MARGIN),
  )
  const lineBadge =
    active.startLine === active.endLine ? `L${active.startLine}` : `L${active.startLine}-${active.endLine}`

  return createPortal(
    <div
      ref={ref}
      data-code-selection-toolbar
      role="toolbar"
      aria-label={t('fileExplorer.quoteToChat')}
      onMouseDown={e => e.preventDefault()}
      style={{ top, left: centerX - half }}
      className="fixed z-[140] inline-flex items-center gap-0.5 rounded-lg border border-border-200/65 glass-alt bg-bg-100/95 px-1 py-0.5 shadow-lg"
    >
      <span className="px-1.5 font-mono text-[10px] text-accent-main-100 font-semibold select-none">
        {lineBadge}
      </span>
      <span className="w-px h-3.5 bg-border-200/50 mx-0.5" />

      <button
        type="button"
        onClick={handleQuoteToChat}
        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[length:var(--fs-xs)] font-medium text-text-100 hover:bg-bg-200/75 transition-colors cursor-pointer"
      >
        <QuoteIcon size={12} className="text-accent-main-100" />
        <span>{t('fileExplorer.quoteToChat')}</span>
      </button>

      {sessionId && anchorMessageId && (
        <button
          type="button"
          onClick={handleAskQuestion}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[length:var(--fs-xs)] text-text-200 hover:bg-bg-200/75 hover:text-text-100 transition-colors cursor-pointer"
        >
          <QuestionIcon size={12} />
          <span>{t('fileExplorer.askQuestion')}</span>
        </button>
      )}

      <button
        type="button"
        onClick={handleCopyReference}
        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[length:var(--fs-xs)] text-text-300 hover:bg-bg-200/75 hover:text-text-100 transition-colors cursor-pointer"
        title={t('fileExplorer.copyReference')}
      >
        {copied ? <CheckIcon size={12} className="text-success-100" /> : <CopyIcon size={12} />}
        <span>{t('fileExplorer.copyReference')}</span>
      </button>
    </div>,
    document.body,
  )
}
