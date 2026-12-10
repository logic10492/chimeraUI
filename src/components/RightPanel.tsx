import { lazy, memo, Suspense, useCallback, useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useLayoutStore, layoutStore, type PanelTab } from '../store/layoutStore'
import { PanelContainer } from './PanelContainer'
import { createPtySession, removePtySession, listPtySessions } from '../api/pty'
import { activeApiScope, apiScopeKey, resolveSessionApiScope } from '../api/scope'
import type { TerminalTab } from '../store/layoutStore'
import { serverStore } from '../store/serverStore'
import { TerminalIcon } from './Icons'
import { ResizablePanel } from './ui/ResizablePanel'
import { logger } from '../utils/logger'
import { normalizeToForwardSlash, uiErrorHandler } from '../utils'
import { useChatViewport } from '../features/chat/chatViewport'

const SessionChangesPanel = lazy(() =>
  import('./SessionChangesPanel').then(module => ({ default: module.SessionChangesPanel })),
)
const FileExplorer = lazy(() => import('./FileExplorer').then(module => ({ default: module.FileExplorer })))
const TerminalWorkbench = lazy(() =>
  import('./TerminalWorkbench').then(module => ({ default: module.TerminalWorkbench })),
)
const McpPanel = lazy(() => import('./McpPanel').then(module => ({ default: module.McpPanel })))
const SkillPanel = lazy(() => import('./SkillPanel').then(module => ({ default: module.SkillPanel })))
const WorktreePanel = lazy(() => import('./WorktreePanel').then(module => ({ default: module.WorktreePanel })))
const SessionStatusPanel = lazy(() =>
  import('./SessionStatusPanel').then(module => ({ default: module.SessionStatusPanel })),
)
const GraphPanel = lazy(() => import('./GraphPanel').then(module => ({ default: module.GraphPanel })))
const OrchestratePanel = lazy(() =>
  import('./OrchestratePanel').then(module => ({ default: module.OrchestratePanel })),
)
const QuestionPanel = lazy(() =>
  import('../features/question/QuestionPanel').then(module => ({ default: module.QuestionPanel })),
)

function PanelFallback() {
  const { t } = useTranslation(['components', 'common'])
  return (
    <div className="flex items-center justify-center h-full text-text-400 text-[length:var(--fs-sm)]">
      {t('rightPanel.loadingPanel')}
    </div>
  )
}

interface RightPanelProps {
  directory?: string
  sessionId?: string | null
  providerId?: string
  inline?: boolean
  renderPanelContent?: boolean
}

export const RightPanel = memo(function RightPanel({
  directory,
  sessionId,
  providerId,
  inline = false,
  renderPanelContent = true,
}: RightPanelProps) {
  const { t } = useTranslation(['components', 'common'])
  const { rightPanelOpen, effectiveRightPanelWidth } = useLayoutStore()
  const { interaction, layout } = useChatViewport()
  const normalizedDirectory = directory ? normalizeToForwardSlash(directory) : undefined
  const getTerminalScope = useCallback(() => {
    const activeScope = activeApiScope(normalizedDirectory)
    return sessionId ? resolveSessionApiScope(sessionId, activeScope) : activeScope
  }, [sessionId, normalizedDirectory])

  const [isRestoring, setIsRestoring] = useState(false)
  const prevScopeKeyRef = useRef<string | undefined>(undefined)
  const hasRestoredScopeRef = useRef(false)
  const restoreRequestIdRef = useRef(0)
  useEffect(() => {
    const scopeKey = apiScopeKey(getTerminalScope())
    if (hasRestoredScopeRef.current && prevScopeKeyRef.current === scopeKey) return
    hasRestoredScopeRef.current = true
    prevScopeKeyRef.current = scopeKey

    const restoreSessions = async (requestId: number) => {
      const scope = getTerminalScope()
      const scopeKey = apiScopeKey(scope)
      try {
        setIsRestoring(true)
        const sessions = await listPtySessions(scope)
        if (restoreRequestIdRef.current !== requestId) return
        logger.log('[RightPanel] PTY sessions for scope', scopeKey, ':', sessions)
        layoutStore.syncTerminalSessions(
          normalizedDirectory,
          sessions.map(pty => ({
            id: pty.id,
            scopeKey,
            title: pty.title || 'Terminal',
            status: pty.status === 'running' ? 'connecting' : 'exited',
          })),
          scopeKey,
          'right',
        )
      } catch (error) {
        uiErrorHandler('restore terminal sessions', error)
      } finally {
        if (restoreRequestIdRef.current === requestId) {
          setIsRestoring(false)
        }
      }
    }

    void restoreSessions(++restoreRequestIdRef.current)
    return serverStore.onServerChange(() => {
      prevScopeKeyRef.current = apiScopeKey(getTerminalScope())
      void restoreSessions(++restoreRequestIdRef.current)
    })
  }, [getTerminalScope, normalizedDirectory])

  // 追踪面板 resize 状态
  const [isPanelResizing, setIsPanelResizing] = useState(false)
  useEffect(() => {
    const onStart = () => setIsPanelResizing(true)
    const onEnd = () => setIsPanelResizing(false)
    window.addEventListener('panel-resize-start', onStart)
    window.addEventListener('panel-resize-end', onEnd)
    return () => {
      window.removeEventListener('panel-resize-start', onStart)
      window.removeEventListener('panel-resize-end', onEnd)
    }
  }, [])

  // 关闭终端时清理 PTY 会话
  const handleCloseTerminal = useCallback(
    async (ptyId: string) => {
      try {
        await removePtySession(ptyId, getTerminalScope())
      } catch {
        // ignore cleanup errors
      }
    },
    [getTerminalScope],
  )

  // 创建新终端
  const handleNewTerminal = useCallback(async () => {
    try {
      const scope = getTerminalScope()
      logger.log('[RightPanel] Creating PTY session for scope:', apiScopeKey(scope))
      const pty = await createPtySession({ cwd: normalizedDirectory }, scope)
      logger.log('[RightPanel] PTY created:', pty)
      const tab: TerminalTab = {
        id: pty.id,
        scopeKey: apiScopeKey(scope),
        title: pty.title || 'Terminal',
        status: 'connecting',
      }
      layoutStore.addTerminalTab(tab, true, 'right')
    } catch (error) {
      uiErrorHandler('create terminal', error)
    }
  }, [getTerminalScope, normalizedDirectory])

  // 渲染内容
  const renderContent = useCallback(
    (activeTab: PanelTab | null) => {
      if (isRestoring && (!activeTab || activeTab.type === 'terminal')) {
        return (
          <div className="flex flex-col items-center justify-center h-full text-text-400 text-[length:var(--fs-base)] gap-2">
            <TerminalIcon size={24} className="opacity-30 animate-pulse" />
            <span>{t('terminal.restoringSessions')}</span>
          </div>
        )
      }

      if (!activeTab) {
        return (
          <div className="flex items-center justify-center h-full text-text-400 text-[length:var(--fs-sm)]">
            {t('common:noContent')}
          </div>
        )
      }

      return (
        <>
          {activeTab.type === 'status' ? (
            <Suspense fallback={<PanelFallback />}>
              <SessionStatusPanel
                sessionId={sessionId}
                directory={normalizedDirectory}
                providerId={providerId}
                active={activeTab.type === 'status'}
              />
            </Suspense>
          ) : null}

          {/* Keep files mounted so expanded folders and previews survive tab switches. */}
          <div className={activeTab.type === 'files' ? 'h-full' : 'hidden'}>
            <Suspense fallback={<PanelFallback />}>
              <FilesContent
                activeTab={activeTab}
                directory={normalizedDirectory}
                isPanelResizing={isPanelResizing}
                sessionId={sessionId}
              />
            </Suspense>
          </div>

          {activeTab.type === 'changes' ? (
            sessionId ? (
              <Suspense fallback={<PanelFallback />}>
                <ChangesContent
                  activeTab={activeTab}
                  directory={normalizedDirectory}
                  sessionId={sessionId}
                  isPanelResizing={isPanelResizing}
                />
              </Suspense>
            ) : (
              <div className="flex items-center justify-center h-full text-text-400 text-[length:var(--fs-sm)]">
                {t('rightPanel.noActiveSession')}
              </div>
            )
          ) : null}

          {activeTab.type === 'terminal' ? (
            <Suspense fallback={<PanelFallback />}>
              <TerminalWorkbench
                activeTab={activeTab}
                apiScope={getTerminalScope()}
                directory={normalizedDirectory}
                onNewTerminal={handleNewTerminal}
                onCloseTerminal={handleCloseTerminal}
              />
            </Suspense>
          ) : null}

          {activeTab.type === 'mcp' ? (
            <Suspense fallback={<PanelFallback />}>
              <McpPanel isResizing={isPanelResizing} />
            </Suspense>
          ) : null}

          {activeTab.type === 'skill' ? (
            <Suspense fallback={<PanelFallback />}>
              <SkillPanel isResizing={isPanelResizing} />
            </Suspense>
          ) : null}

          {activeTab.type === 'worktree' ? (
            <Suspense fallback={<PanelFallback />}>
              <WorktreePanel isResizing={isPanelResizing} />
            </Suspense>
          ) : null}

          {activeTab.type === 'graph' ? (
            <Suspense fallback={<PanelFallback />}>
              <GraphPanel apiScope={getTerminalScope()} isResizing={isPanelResizing} />
            </Suspense>
          ) : null}

          {activeTab.type === 'orchestrate' ? (
            <Suspense fallback={<PanelFallback />}>
              <OrchestratePanel
                sessionId={sessionId}
                directory={normalizedDirectory}
                active={activeTab.type === 'orchestrate'}
              />
            </Suspense>
          ) : null}

          <div className={activeTab.type === 'question' ? 'h-full' : 'hidden'}>
            <Suspense fallback={<PanelFallback />}>
              <QuestionPanel />
            </Suspense>
          </div>
        </>
      )
    },
    [
      isRestoring,
      getTerminalScope,
      normalizedDirectory,
      sessionId,
      providerId,
      isPanelResizing,
      handleNewTerminal,
      handleCloseTerminal,
      t,
    ],
  )

  if (inline) {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden bg-surface-panel [contain:layout_paint]">
        {renderPanelContent ? (
          <PanelContainer
            position="right"
            directory={normalizedDirectory}
            terminalApiScope={getTerminalScope()}
            onNewTerminal={handleNewTerminal}
            onCloseTerminal={handleCloseTerminal}
            forceOpen
          >
            {renderContent}
          </PanelContainer>
        ) : null}
      </div>
    )
  }

  return (
    <ResizablePanel
      position="right"
      isOpen={rightPanelOpen}
      overlay={interaction.rightPanelBehavior === 'overlay'}
      size={layout.rightPanel.dockedWidth || effectiveRightPanelWidth}
      minSize={layout.rightPanel.hardMinWidth}
      maxSize={layout.rightPanel.resizeMaxWidth}
      onSizeChange={w => layoutStore.setActiveRightPanelWidth(w)}
      onClose={() => layoutStore.closeRightPanel()}
    >
      <PanelContainer
        position="right"
        directory={normalizedDirectory}
        terminalApiScope={getTerminalScope()}
        onNewTerminal={handleNewTerminal}
        onCloseTerminal={handleCloseTerminal}
      >
        {renderContent}
      </PanelContainer>
    </ResizablePanel>
  )
})

interface FilesContentProps {
  activeTab: PanelTab
  directory?: string
  isPanelResizing?: boolean
  sessionId?: string | null
}

const FilesContent = memo(function FilesContent({
  activeTab,
  directory,
  isPanelResizing = false,
  sessionId,
}: FilesContentProps) {
  const { panelTabs } = useLayoutStore()
  const fileTabs = panelTabs.filter(t => t.position === 'right' && t.type === 'files')

  return (
    <>
      {fileTabs.map(tab => (
        <div key={tab.id} className={tab.id === activeTab.id ? 'h-full' : 'hidden'}>
          <FileExplorer
            panelTabId={tab.id}
            directory={directory}
            previewFile={tab.previewFile ?? null}
            previewFiles={tab.previewFiles ?? []}
            position="right"
            isPanelResizing={isPanelResizing}
            sessionId={sessionId}
          />
        </div>
      ))}
    </>
  )
})

interface ChangesContentProps {
  activeTab: PanelTab
  directory?: string
  sessionId: string
  isPanelResizing?: boolean
}

const ChangesContent = memo(function ChangesContent({
  activeTab,
  directory,
  sessionId,
  isPanelResizing = false,
}: ChangesContentProps) {
  const { panelTabs } = useLayoutStore()
  const changeTabs = panelTabs.filter(t => t.position === 'right' && t.type === 'changes')

  return (
    <>
      {changeTabs.map(tab => (
        <div key={tab.id} className={tab.id === activeTab.id ? 'h-full' : 'hidden'}>
          <SessionChangesPanel sessionId={sessionId} directory={directory} isResizing={isPanelResizing} />
        </div>
      ))}
    </>
  )
})
