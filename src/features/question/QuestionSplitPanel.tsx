import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChatPane } from '../chat/ChatPane'
import { ResizablePanel } from '../../components/ui/ResizablePanel'
import { IconButton } from '../../components/ui'
import { ChevronRightIcon, CloseIcon, QuestionIcon, TrashIcon } from '../../components/Icons'
import {
  QUESTION_SPLIT_MAX_WIDTH,
  QUESTION_SPLIT_MIN_WIDTH,
  questionSplitStore,
  useQuestionSplit,
} from '../../store/questionSplitStore'
import { jumpToMainMessage, questionPaneId } from './questionMode'
import { removeQuestionSession } from './questionSessions'

interface QuestionSplitPanelProps {
  /** 移动端用 overlay 形态；桌面端为独立列 */
  overlay?: boolean
}

interface TabMenuState {
  sessionId: string
  x: number
  y: number
}

export function QuestionSplitPanel({ overlay = false }: QuestionSplitPanelProps) {
  const { t } = useTranslation('chat')
  const split = useQuestionSplit()
  const [menu, setMenu] = useState<TabMenuState | null>(null)

  const visibleTabs = useMemo(() => {
    if (split.closedSessionIds.length === 0) return split.tabs
    const closed = new Set(split.closedSessionIds)
    return split.tabs.filter(tab => !closed.has(tab.sessionId))
  }, [split.tabs, split.closedSessionIds])

  const activeTab =
    visibleTabs.find(tab => tab.sessionId === split.activeSessionId) ?? visibleTabs[0] ?? null

  const questionMode = useMemo(
    () =>
      activeTab
        ? {
            anchorMessageId: activeTab.anchorMessageId,
            quoteText: activeTab.quoteText,
            parentSessionId: activeTab.parentSessionId,
            sessionCreatedAt: activeTab.sessionCreatedAt,
          }
        : undefined,
    [activeTab],
  )

  const handleJump = useCallback(() => {
    if (activeTab) jumpToMainMessage(activeTab.anchorMessageId)
  }, [activeTab])

  // 疑问 pane 的导航保持在分屏内：不改变主会话路由/pane
  const noopNavigate = useCallback(() => {}, [])
  const noopHome = useCallback(() => {}, [])

  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(null)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenu(null)
    }
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [menu])

  const handleDelete = useCallback(async () => {
    const sessionId = menu?.sessionId
    setMenu(null)
    if (!sessionId) return
    try {
      await removeQuestionSession(sessionId)
    } catch {
      // removeQuestionSession 失败时保留标签；错误已由 API 层上报
    }
  }, [menu])

  return (
    <ResizablePanel
      position="right"
      isOpen={split.open}
      overlay={overlay}
      size={split.width}
      minSize={QUESTION_SPLIT_MIN_WIDTH}
      maxSize={QUESTION_SPLIT_MAX_WIDTH}
      onSizeChange={width => questionSplitStore.setWidth(width)}
      onClose={() => questionSplitStore.closeSplit()}
    >
      <div className="flex h-full min-h-0 flex-col bg-bg-100">
        <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border-200/50 px-2">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" role="tablist">
            {visibleTabs.map(tab => {
              const active = tab.sessionId === activeTab?.sessionId
              return (
                <div
                  key={tab.sessionId}
                  role="tab"
                  aria-selected={active}
                  title={tab.title}
                  onClick={() => questionSplitStore.setActive(tab.sessionId)}
                  onContextMenu={event => {
                    event.preventDefault()
                    questionSplitStore.setActive(tab.sessionId)
                    setMenu({ sessionId: tab.sessionId, x: event.clientX, y: event.clientY })
                  }}
                  className={`group flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-md px-2 text-[length:var(--fs-xs)] transition-colors ${
                    active
                      ? 'bg-bg-200/70 text-text-100'
                      : 'text-text-400 hover:bg-bg-200/40 hover:text-text-200'
                  }`}
                >
                  <QuestionIcon size={11} />
                  <span className="max-w-[120px] truncate">{tab.title}</span>
                  <button
                    type="button"
                    aria-label={t('questionSplit.closeTab')}
                    title={t('questionSplit.closeTab')}
                    onClick={event => {
                      event.stopPropagation()
                      questionSplitStore.closeTab(tab.sessionId)
                    }}
                    className="ml-0.5 rounded p-0.5 text-text-400 opacity-0 transition-opacity hover:bg-bg-300/60 hover:text-text-100 group-hover:opacity-100"
                  >
                    <CloseIcon size={10} />
                  </button>
                </div>
              )
            })}
          </div>
          <IconButton
            aria-label={t('questionSplit.collapse')}
            title={t('questionSplit.collapse')}
            onClick={() => questionSplitStore.closeSplit()}
            className="shrink-0 text-text-400 hover:bg-bg-200/50 hover:text-text-100"
          >
            <ChevronRightIcon size={16} />
          </IconButton>
        </div>

        <div className="relative min-h-0 flex-1">
          {activeTab && questionMode ? (
            <div
              key={activeTab.sessionId}
              data-pane-id={questionPaneId(activeTab.sessionId)}
              className="h-full min-h-0"
            >
              <ChatPane
                paneId={questionPaneId(activeTab.sessionId)}
                sessionId={activeTab.sessionId}
                isFocused
                paneCount={1}
                displayMode="single"
                questionMode={questionMode}
                onJumpToAnchor={handleJump}
                navigatePaneToSession={noopNavigate}
                navigatePaneHome={noopHome}
              />
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
              <QuestionIcon size={22} />
              <p className="text-[length:var(--fs-sm)] font-medium text-text-200">
                {t('questionSplit.emptyTitle')}
              </p>
              <p className="text-[length:var(--fs-xs)] leading-relaxed text-text-400">
                {t('questionSplit.emptyBody')}
              </p>
            </div>
          )}
        </div>
      </div>

      {menu && (
        <div
          className="fixed z-[120] min-w-[160px] rounded-lg border border-border-200 bg-bg-100 py-1 shadow-xl"
          style={{ left: menu.x, top: menu.y }}
          onPointerDown={event => event.stopPropagation()}
        >
          <button
            type="button"
            onClick={handleDelete}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[length:var(--fs-sm)] text-red-400 transition-colors hover:bg-bg-200/60"
          >
            <TrashIcon size={13} />
            {t('questionSplit.deleteTab')}
          </button>
        </div>
      )}
    </ResizablePanel>
  )
}