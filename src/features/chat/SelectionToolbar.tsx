/**
 * SelectionToolbar — 聊天区 assistant 消息划词浮动工具条
 *
 * 单点挂载在 ChatArea 根部，通过 document 级监听避免给每条消息绑定事件。
 * 只对落在同一 assistant 消息内、且非空的选区生效；点击「引用」把引用块
 * 投递到对应会话的 InputBox，点击「疑问」打开疑问分屏。
 */

import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { composerDraftStore } from '../../store/composerDraftStore'
import { openQuestion } from '../question/questionSessions'
import { resolveAssistantSelection, type AssistantSelectionQuote } from './selectionQuote'

const TOOLBAR_HEIGHT = 34
const TOOLBAR_GAP = 8
const VIEWPORT_MARGIN = 8

function elementOf(node: Node | null): Element | null {
  if (!node) return null
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
}

interface SelectionToolbarProps {
  sessionId?: string | null
}

export function SelectionToolbar({ sessionId }: SelectionToolbarProps) {
  const { t } = useTranslation('chat')
  const [target, setTarget] = useState<AssistantSelectionQuote | null>(null)

  const hide = useCallback(() => setTarget(null), [])

  useEffect(() => {
    if (!sessionId) {
      setTarget(null)
      return
    }

    const syncSelection = () => {
      setTarget(resolveAssistantSelection(window.getSelection()))
    }

    const handleMouseUp = () => {
      // 等浏览器完成本次选区更新后再读取
      requestAnimationFrame(syncSelection)
    }

    const handleSelectionChange = () => {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed) setTarget(null)
    }

    const handlePointerDown = (event: PointerEvent) => {
      const node = event.target as Node | null
      if (node && elementOf(node)?.closest('[data-selection-toolbar]')) return
      setTarget(null)
    }

    document.addEventListener('mouseup', handleMouseUp)
    document.addEventListener('selectionchange', handleSelectionChange)
    document.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)

    return () => {
      document.removeEventListener('mouseup', handleMouseUp)
      document.removeEventListener('selectionchange', handleSelectionChange)
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [hide, sessionId])

  const handleQuote = () => {
    const current = target
    hide()
    if (!current || !sessionId) return
    composerDraftStore.enqueue(sessionId, {
      quoteText: current.quoteText,
      messageId: current.messageId,
    })
  }

  const handleQuestion = () => {
    const current = target
    hide()
    if (!current || !sessionId) return
    void openQuestion({
      parentSessionId: sessionId,
      anchorMessageId: current.messageId,
      quoteText: current.quoteText,
    }).catch(error => {
      console.warn('[SelectionToolbar] Failed to open question session:', error)
    })
  }

  if (!target || !sessionId) return null

  const rect = target.rect
  const placeBelow = rect.top < TOOLBAR_HEIGHT + TOOLBAR_GAP + VIEWPORT_MARGIN
  const top = placeBelow ? rect.bottom + TOOLBAR_GAP : rect.top - TOOLBAR_HEIGHT - TOOLBAR_GAP
  const half = 96
  const centerX = Math.max(
    half + VIEWPORT_MARGIN,
    Math.min(rect.left + rect.width / 2, window.innerWidth - half - VIEWPORT_MARGIN),
  )

  return createPortal(
    <div
      data-selection-toolbar
      role="toolbar"
      aria-label={t('selectionToolbar.ariaLabel')}
      onMouseDown={event => event.preventDefault()}
      className="fixed z-[120] flex items-center gap-0.5 rounded-lg border border-border-200/60 bg-bg-100 p-0.5 shadow-lg"
      style={{ top, left: centerX, transform: 'translateX(-50%)' }}
    >
      <button
        type="button"
        onClick={handleQuote}
        className="flex items-center rounded-md px-2.5 py-1.5 text-[length:var(--fs-sm)] text-text-200 transition-colors hover:bg-bg-200 hover:text-text-100"
      >
        {t('selectionToolbar.quote')}
      </button>
      <button
        type="button"
        onClick={handleQuestion}
        className="flex items-center rounded-md px-2.5 py-1.5 text-[length:var(--fs-sm)] text-text-200 transition-colors hover:bg-bg-200 hover:text-text-100"
      >
        {t('selectionToolbar.question')}
      </button>
    </div>,
    document.body,
  )
}