import { lazy, memo, Suspense, useCallback, useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { PanelContainer } from './PanelContainer'
import { layoutStore, useLayoutStore, type PanelTab } from '../store/layoutStore'
import { activeApiScope, resolveSessionApiScope } from '../api/scope'
import { useMessageStore } from '../store/messageStoreHooks'
import { ResizablePanel } from './ui/ResizablePanel'
import { normalizeToForwardSlash } from '../utils'
import { useChatViewport } from '../features/chat/chatViewport'
const SessionChangesPanel = lazy(() =>
  import('./SessionChangesPanel').then(module => ({ default: module.SessionChangesPanel })),
)
const FileExplorer = lazy(() => import('./FileExplorer').then(module => ({ default: module.FileExplorer })))
const McpPanel = lazy(() => import('./McpPanel').then(module => ({ default: module.McpPanel })))
const SkillPanel = lazy(() => import('./SkillPanel').then(module => ({ default: module.SkillPanel })))
const WorktreePanel = lazy(() => import('./WorktreePanel').then(module => ({ default: module.WorktreePanel })))
const SessionStatusPanel = lazy(() =>
  import('./SessionStatusPanel').then(module => ({ default: module.SessionStatusPanel })),
)
const GraphPanel = lazy(() => import('./GraphPanel').then(module => ({ default: module.GraphPanel })))
const OrchestratePanel = lazy(() => import('./OrchestratePanel').then(module => ({ default: module.OrchestratePanel })))

interface BottomPanelProps {
  directory?: string
}

function PanelFallback() {
  const { t } = useTranslation(['components', 'common'])
  return (
    <div className="flex items-center justify-center h-full text-text-400 text-[length:var(--fs-sm)]">
      {t('bottomPanel.loadingPanel')}
    </div>
  )
}

export const BottomPanel = memo(function BottomPanel({ directory }: BottomPanelProps) {
  const { t } = useTranslation(['components', 'common'])
  const { bottomPanelOpen, bottomPanelHeight } = useLayoutStore()
  const { sessionId } = useMessageStore()
  const { interaction, layout } = useChatViewport()

  const normalizedDirectory = directory ? normalizeToForwardSlash(directory) : undefined
  const getTerminalScope = useCallback(() => {
    const activeScope = activeApiScope(normalizedDirectory)
    return sessionId ? resolveSessionApiScope(sessionId, activeScope) : activeScope
  }, [sessionId, normalizedDirectory])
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

  // 渲染内容
  const renderContent = useCallback(
    (activeTab: PanelTab | null) => {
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
        </>
      )
    },
    [getTerminalScope, normalizedDirectory, sessionId, isPanelResizing, t],
  )

  return (
    <ResizablePanel
      position="bottom"
      isOpen={bottomPanelOpen}
      overlay={interaction.bottomPanelBehavior === 'overlay'}
      overlayBackdrop={false}
      size={bottomPanelHeight}
      maxSize={layout.bottomPanel.maxHeight}
      onSizeChange={h => layoutStore.setBottomPanelHeight(h)}
      onClose={() => layoutStore.closeBottomPanel()}
    >
      <PanelContainer position="bottom" directory={normalizedDirectory}>
        {renderContent}
      </PanelContainer>
    </ResizablePanel>
  )
})

// ============================================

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
  const fileTabs = panelTabs.filter(t => t.position === 'bottom' && t.type === 'files')

  return (
    <>
      {fileTabs.map(tab => (
        <div key={tab.id} className={tab.id === activeTab.id ? 'h-full' : 'hidden'}>
          <FileExplorer
            panelTabId={tab.id}
            directory={directory}
            previewFile={tab.previewFile ?? null}
            previewFiles={tab.previewFiles ?? []}
            position="bottom"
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
  const changeTabs = panelTabs.filter(t => t.position === 'bottom' && t.type === 'changes')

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
