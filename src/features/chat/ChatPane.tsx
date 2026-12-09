/**
 * ChatPane — The single chat surface primitive.
 *
 * Single-pane and split-pane both render ChatPane. The only difference is displayMode:
 * single mode uses the full header and app viewport, split mode uses PaneHeader and a
 * compact viewport wrapper.
 */

import { memo, useRef, useEffect, useState, useCallback, useMemo, useDeferredValue } from 'react'
import { Trans, useTranslation } from 'react-i18next'

import { ChatArea, type ChatAreaHandle } from './ChatArea'
import { Header } from './Header'
import { InputBox } from './InputBox'
import { InteractionCard } from './InteractionCard'
import { type ModelSelectorHandle } from './ModelSelector'
import { OutlineIndex } from '../../components/OutlineIndex'
import { PaneHeader } from './PaneHeader'
import { PaneDropOverlay } from './PaneDropOverlay'
import { QuestionAnchorCard } from '../question/QuestionAnchorCard'
import { filterQuestionMessages, QUESTION_JUMP_EVENT } from '../question/questionMode'
import { useChatSession } from '../../hooks/useChatSession'
import { useModels } from '../../hooks/useModels'
import { useModelSelection } from '../../hooks/useModelSelection'
import { useServerStore } from '../../hooks/useServerStore'
import { useConnectionState } from '../../hooks/useConnectionState'
import { useCancelHint } from '../../hooks/useCancelHint'
import {
  findUnmatchedInlineToolRequests,
  InlineToolRequestContext,
  type InlineToolRequestContextValue,
} from './InlineToolRequestContext'
import { ChatViewportProvider, canUseSplitPane, useChatViewportMaybe } from './chatViewport'
import { useChatPageViewModel } from './useChatPageViewModel'
import { SessionNavigationContext } from '../../contexts/SessionNavigationContext'
import { paneLayoutStore } from '../../store/paneLayoutStore'
import { autoApproveStore } from '../../store/autoApproveStore'
import { messageStore } from '../../store/messageStore'
import {
  useFullAutoHint,
  useInputBoxHeight,
  useModelAgentRestore,
  usePaneControllerRegistration,
  useSessionDropZone,
  type PaneControllerActions,
} from './ChatPane.hooks'
import { useHiddenModelKeys } from '../../store/modelVisibilityStore'
import { useSessionState } from '../../store/messageStoreHooks'
import { findModelByKey, getModelKey } from '../../utils/modelUtils'
import { useTheme } from '../../hooks/useTheme'
import type { Attachment } from '../attachment/types'
import type { MessageError } from '../../types/message'
import { ErrorBoundary } from '../../components/ErrorBoundary'
import { CommandProgressIndicator } from './CommandProgressIndicator'
import { ActiveContractBar } from './ActiveContractBar'
import type { ChatPaneProps } from './ChatPane.types'
import { PANE_VIEWPORT } from './ChatPane.utils'

export const ChatPane = memo(function ChatPane({
  paneId,
  sessionId,
  isFocused,
  paneCount,
  displayMode,
  isPaneFullscreen = false,
  onOpenSidebar,
  onToggleRightPanel,
  onOpenSettings,
  showSidebarButton = false,
  onSplitPane,
  onTogglePaneFullscreen,
  navigatePaneToSession,
  navigatePaneHome,
  questionMode,
  onJumpToAnchor,
  embedded = false,
}: ChatPaneProps) {
  const { t } = useTranslation(['chat', 'common'])
  const showCompactShell = displayMode === 'split' && !isPaneFullscreen

  // Read the outer (App-level) viewport BEFORE this component's own Provider shadows it.
  // When fullscreen we pass this through so children keep the real desktop viewport;
  // in normal split mode we use the static PANE_VIEWPORT instead.
  const outerViewport = useChatViewportMaybe()
  const splitPaneEnabled = canUseSplitPane(outerViewport ?? PANE_VIEWPORT)

  // ============================================
  // Refs
  // ============================================
  const chatAreaRef = useRef<ChatAreaHandle>(null)
  const modelSelectorRef = useRef<ModelSelectorHandle>(null)

  // ============================================
  // Models
  // ============================================
  const { models, isLoading: modelsLoading, error: modelsError, refetch: refetchModels } = useModels()
  const { activeServer, getHealth } = useServerStore()
  const activeServerHealth = activeServer ? getHealth(activeServer.id) : null
  const sseConnectionState = useConnectionState()
  const hiddenModelKeys = useHiddenModelKeys()
  const visibleModels = useMemo(
    () => models.filter(model => !hiddenModelKeys.includes(getModelKey(model))),
    [models, hiddenModelKeys],
  )
  // 会话自身默认模型（服务端 session.model）；子会话头部应显示它而不是全局最近使用的模型
  const sessionState = useSessionState(sessionId)
  const sessionModel = sessionState?.sessionModel ?? null
  const {
    selectedModelKey,
    selectedVariant,
    currentModel,
    handleModelChange,
    handleVariantChange,
    restoreFromMessage,
  } = useModelSelection({
    models: visibleModels,
    sessionId,
    sessionModel,
    sessionKind: questionMode ? 'question' : undefined,
  })

  // ============================================
  // Full Auto Hint
  // ============================================
  const fullAutoHint = useFullAutoHint(paneId, t)

  // ============================================
  // Pane-local navigation
  // ============================================
  const navigateToSession = useCallback(
    (sid: string, directory?: string) => {
      navigatePaneToSession(paneId, sid, directory)
    },
    [paneId, navigatePaneToSession],
  )

  const navigateHome = useCallback(() => {
    navigatePaneHome(paneId)
  }, [paneId, navigatePaneHome])

  // ============================================
  // Visible Message IDs (for outline index)
  // ============================================
  const [visibleMessageIds, setVisibleMessageIds] = useState<string[]>([])
  const [externalPrompt, setExternalPrompt] = useState<{ nonce: number; text: string } | null>(null)
  const handleSelectStarterPrompt = useCallback((text: string) => {
    setExternalPrompt(prev => ({ nonce: (prev?.nonce ?? 0) + 1, text }))
  }, [])
  const visibleMessageIdsRef = useRef<string[]>([])
  const setVisibleMessageIdsStable = useCallback((ids: string[]) => {
    const prev = visibleMessageIdsRef.current
    if (prev.length === ids.length && prev.every((id, i) => id === ids[i])) return
    visibleMessageIdsRef.current = ids
    setVisibleMessageIds(ids)
  }, [])
  const [isAtBottom, setIsAtBottom] = useState(true)

  const handleOutlineScrollToMessage = useCallback((messageId: string) => {
    chatAreaRef.current?.scrollToMessageId(messageId)
  }, [])

  // ============================================
  // Input Box Height
  // ============================================
  const { inputBoxHeight, inputBoxWrapperRef } = useInputBoxHeight()

  // ============================================
  // Chat Session
  // ============================================
  const {
    messages,
    isStreaming,
    canUndo,
    canRedo,
    redoSteps,
    revertedContent,
    restoredContent,
    agents,
    selectedAgent,
    setSelectedAgent,
    routeSessionId,
    loadState,
    loadError,
    hasMoreHistory,
    retryStatus,
    effectiveDirectory,

    pendingPermissionRequests,
    pendingQuestionRequests,
    handlePermissionReply,
    handleQuestionReply,
    handleQuestionReject,
    isReplying,

    loadMoreHistory,
    handleRedoAll,
    clearRevert,

    registerMessage,
    registerInputBox,

    handleSend,
    handleAbort,
    handleCommand,
    handleUndoWithAnimation,
    handleRedoWithAnimation,
    handleForkMessage,
    handleNewSession,
    handleVisibleMessageIdsChange,
    handleArchiveSession,
    handlePreviousSession,
    handleNextSession,
    handleCopyLastResponse,
    restoreAgentFromMessage,
  } = useChatSession({
    paneId,
    chatAreaRef,
    currentModel,
    refetchModels,
    sessionId,
    navigateToSession,
    navigateHome,
  })

  // 疑问分屏：只渲染 fork 之后的问答（fork 拷贝的消息保留原始旧时间戳）
  const questionMessages = useMemo(
    () => (questionMode ? filterQuestionMessages(messages, questionMode.sessionCreatedAt) : messages),
    [messages, questionMode],
  )

  const messageView = useMemo(
    () => ({ sessionId: routeSessionId, messages: questionMessages }),
    [routeSessionId, questionMessages],
  )
  const deferredMessageView = useDeferredValue(messageView)
  const shouldDeferMessages = displayMode === 'split' && !isStreaming && questionMessages.length > 20
  const renderedMessagesView = shouldDeferMessages ? deferredMessageView : messageView
  const renderedMessages = renderedMessagesView.sessionId === routeSessionId ? renderedMessagesView.messages : []
  const isRenderingDeferredMessages = renderedMessages !== questionMessages
  const renderedLoadState = loadState === 'loaded' && isRenderingDeferredMessages ? 'loading' : loadState
  const inputDisabled = !!routeSessionId && loadState === 'error' && messages.length === 0
  const chatPageViewModel = useChatPageViewModel(renderedMessages)

  const connectionError = useMemo<MessageError | undefined>(() => {
    if (!activeServer) {
      return {
        name: 'APIError',
        data: {
          message: 'No active Chimera server is selected',
          isRetryable: false,
        },
      }
    }

    // SSE event stream is live: the server is demonstrably reachable, so a failed
    // health probe is a transient false positive — don't show the blocking banner.
    if (sseConnectionState === 'connected') return undefined

    if (!activeServerHealth || activeServerHealth.status === 'checking' || activeServerHealth.status === 'online') {
      return undefined
    }

    const lines = [
      `Server: ${activeServer.name}`,
      `URL: ${activeServer.url}`,
      `Status: ${activeServerHealth.status}`,
      activeServerHealth.error ? `Error: ${activeServerHealth.error}` : '',
      activeServerHealth.status === 'error' || activeServerHealth.status === 'offline'
        ? 'Expected /global/health to return Chimera health JSON.'
        : '',
    ].filter(Boolean)

    const responseBody = [
      lines.join('\n'),
      activeServerHealth.details ? `Raw diagnostics:\n${activeServerHealth.details}` : '',
    ]
      .filter(Boolean)
      .join('\n\n')

    return {
      name: 'APIError',
      data: {
        message: activeServerHealth.error || `Unable to connect to ${activeServer.name}`,
        statusCode: activeServerHealth.status === 'unauthorized' ? 401 : undefined,
        isRetryable: activeServerHealth.status !== 'unauthorized',
        responseBody,
      },
    }
  }, [activeServer, activeServerHealth, sseConnectionState])

  const navigationCtx = useMemo(
    () => ({ navigateToSession, currentSessionId: routeSessionId, currentDirectory: effectiveDirectory }),
    [navigateToSession, routeSessionId, effectiveDirectory],
  )

  // ============================================
  // Protect session from eviction while this pane is viewing it
  // ============================================
  useEffect(() => {
    if (routeSessionId) {
      messageStore.protectSession(routeSessionId)
    }
    return () => {
      if (routeSessionId) {
        messageStore.unprotectSession(routeSessionId)
      }
    }
  }, [routeSessionId])

  // ============================================
  // 疑问分屏「跳转」：主聊天滚动到锚点消息
  // ============================================
  useEffect(() => {
    if (questionMode) return
    const handler = (event: Event) => {
      const messageId = (event as CustomEvent<{ messageId?: string }>).detail?.messageId
      if (messageId) chatAreaRef.current?.scrollToMessageId(messageId)
    }
    window.addEventListener(QUESTION_JUMP_EVENT, handler)
    return () => window.removeEventListener(QUESTION_JUMP_EVENT, handler)
  }, [questionMode])

  // ============================================
  // Cancel Hint
  // ============================================
  const { showCancelHint, handleCancelMessage } = useCancelHint(isStreaming, handleAbort)

  // ============================================
  // Visible IDs bridge
  // ============================================
  const handleVisibleMessageIdsChangeRef = useRef<((ids: string[]) => void) | null>(null)
  useEffect(() => {
    handleVisibleMessageIdsChangeRef.current = handleVisibleMessageIdsChange
  }, [handleVisibleMessageIdsChange])

  const handleVisibleIdsChange = useCallback(
    (ids: string[]) => {
      handleVisibleMessageIdsChangeRef.current?.(ids)
      setVisibleMessageIdsStable(ids)
    },
    [setVisibleMessageIdsStable],
  )

  // ============================================
  // Agent Change with Model Sync
  // ============================================
  const syncModelForAgent = useCallback(
    (agentName: string) => {
      const agent = agents.find(a => a.name === agentName)
      if (agent?.model) {
        const modelKey = `${agent.model.providerID}:${agent.model.modelID}`
        const model = findModelByKey(visibleModels, modelKey)
        if (model) {
          handleModelChange(modelKey, model)
        }
      }
    },
    [agents, visibleModels, handleModelChange],
  )

  const handleAgentChange = useCallback(
    (agentName: string) => {
      setSelectedAgent(agentName)
      syncModelForAgent(agentName)
    },
    [setSelectedAgent, syncModelForAgent],
  )

  const handleToggleAgentWithSync = useCallback(() => {
    const primaryAgents = agents.filter(a => a.mode !== 'subagent' && !a.hidden)
    if (primaryAgents.length <= 1) return
    const currentIndex = primaryAgents.findIndex(a => a.name === selectedAgent)
    const nextIndex = (currentIndex + 1) % primaryAgents.length
    handleAgentChange(primaryAgents[nextIndex].name)
  }, [agents, selectedAgent, handleAgentChange])

  // ============================================
  // Model / Agent Restoration
  // --
  // 恢复逻辑集中在 useModelAgentRestore（ChatPane.hooks.ts）：
  // session 切换或 revert/undo 恢复时同步模型与 agent 选择。
  // ============================================
  const inputRestoreContent = revertedContent ?? restoredContent
  useModelAgentRestore({
    inputRestoreContent,
    visibleModels,
    restoreFromMessage,
    routeSessionId,
    messages,
    sessionModel,
    restoreAgentFromMessage,
  })

  // ============================================
  // Focus handling
  // ============================================
  const handlePaneFocus = useCallback(() => {
    if (embedded) return
    paneLayoutStore.focusPane(paneId)
  }, [paneId, embedded])

  // ============================================
  // Drag & Drop — receive a session dragged from the sidebar list
  // ============================================
  const { overlayRef, paneRootRef } = useSessionDropZone({
    paneId,
    routeSessionId,
    splitPaneEnabled,
    navigatePaneToSession,
  })

  const handleToggleFullAuto = useCallback(() => {
    autoApproveStore.cyclePaneFullAutoMode(paneId)
  }, [paneId])

  const openModelSelector = useCallback(() => {
    modelSelectorRef.current?.openMenu()
  }, [])

  const contextLimit = currentModel?.contextLimit
  const currentProviderId = currentModel?.providerId
  const currentModelId = currentModel?.id

  const controllerActions = useMemo<PaneControllerActions>(
    () => ({
      newSession: handleNewSession,
      archiveSession: handleArchiveSession,
      previousSession: handlePreviousSession,
      nextSession: handleNextSession,
      toggleAgent: handleToggleAgentWithSync,
      copyLastResponse: handleCopyLastResponse,
      cancelMessage: handleCancelMessage,
      openModelSelector,
      toggleFullAuto: handleToggleFullAuto,
    }),
    [
      handleNewSession,
      handleArchiveSession,
      handlePreviousSession,
      handleNextSession,
      handleToggleAgentWithSync,
      handleCopyLastResponse,
      handleCancelMessage,
      openModelSelector,
      handleToggleFullAuto,
    ],
  )

  usePaneControllerRegistration({
    paneId,
    routeSessionId,
    effectiveDirectory,
    contextLimit,
    currentProviderId,
    currentModelId,
    isStreaming,
    actions: controllerActions,
  })

  // ============================================
  // Dialog Collapsed State
  // ============================================
  const [permissionCollapsed, setPermissionCollapsed] = useState(false)
  const [questionCollapsed, setQuestionCollapsed] = useState(false)

  const permissionRequestId = pendingPermissionRequests[0]?.id
  const questionRequestId = pendingQuestionRequests[0]?.id
  useEffect(() => {
    if (permissionRequestId) setPermissionCollapsed(false)
  }, [permissionRequestId])
  useEffect(() => {
    if (questionRequestId) setQuestionCollapsed(false)
  }, [questionRequestId])

  const { inlineToolRequests, outlineCurrentHighlight } = useTheme()
  const unmatchedInlineRequests = findUnmatchedInlineToolRequests(
    renderedMessages,
    pendingPermissionRequests,
    pendingQuestionRequests,
  )
  const dialogPermissionRequests = inlineToolRequests ? unmatchedInlineRequests.permissions : pendingPermissionRequests
  const dialogQuestionRequests = inlineToolRequests ? unmatchedInlineRequests.questions : pendingQuestionRequests

  const inlineToolRequestCtx = useMemo<InlineToolRequestContextValue>(
    () => ({
      pendingPermissions: pendingPermissionRequests,
      pendingQuestions: pendingQuestionRequests,
      onPermissionReply: (requestId, reply) => {
        const request = pendingPermissionRequests.find(r => r.id === requestId)
        return handlePermissionReply(requestId, reply, effectiveDirectory, request?.sessionID)
      },
      onQuestionReply: (requestId, answers) => handleQuestionReply(requestId, answers, effectiveDirectory),
      onQuestionReject: requestId => handleQuestionReject(requestId, effectiveDirectory),
      isReplying,
    }),
    [
      pendingPermissionRequests,
      pendingQuestionRequests,
      handlePermissionReply,
      handleQuestionReply,
      handleQuestionReject,
      isReplying,
      effectiveDirectory,
    ],
  )

  const revertedMessage = inputRestoreContent
    ? {
        text: inputRestoreContent.text,
        attachments: inputRestoreContent.attachments as Attachment[],
      }
    : undefined

  // ============================================
  // Render
  // ============================================
  const chatContent = (
    <div className="flex-1 relative overflow-hidden flex flex-col min-h-0">
      {displayMode === 'single' && !questionMode && (
        <div className="absolute top-0 left-0 right-0 z-20 pointer-events-none">
          <div className="pointer-events-auto">
            <Header
              models={visibleModels}
              modelsLoading={modelsLoading}
              modelsError={modelsError}
              onModelsRetry={refetchModels}
              selectedModelKey={selectedModelKey}
              onModelChange={handleModelChange}
              onOpenSidebar={onOpenSidebar}
              onToggleRightPanel={onToggleRightPanel}
              onSplitPane={onSplitPane}
              isPaneFullscreen={isPaneFullscreen}
              onTogglePaneFullscreen={onTogglePaneFullscreen}
              modelSelectorRef={modelSelectorRef}
            />
          </div>
        </div>
      )}

      {questionMode && (
        <QuestionAnchorCard
          quoteText={questionMode.quoteText}
          onJump={() => onJumpToAnchor?.(questionMode.anchorMessageId)}
        />
      )}

      <div className={questionMode ? 'relative flex-1 min-h-0' : 'absolute inset-0'}>
        <InlineToolRequestContext.Provider value={inlineToolRequestCtx}>
          <ErrorBoundary onOpenSettings={onOpenSettings}>
            <ChatArea
              ref={chatAreaRef}
              messages={renderedMessages}
              pageRecords={chatPageViewModel.pageRecords}
              visibleMessages={chatPageViewModel.visibleMessages}
              forkTargetIdMap={chatPageViewModel.forkTargetIdMap}
              turnDurationMap={chatPageViewModel.turnDurationMap}
              sessionId={routeSessionId}
              isStreaming={isStreaming}
              allowStreamingLayoutAnimation={false}
              loadState={renderedLoadState}
              loadError={loadError}
              connectionError={connectionError}
              onOpenSettings={onOpenSettings}
              hasMoreHistory={hasMoreHistory}
              onLoadMore={loadMoreHistory}
              onUndo={handleUndoWithAnimation}
              onFork={handleForkMessage}
              canUndo={canUndo}
              registerMessage={registerMessage}
              retryStatus={retryStatus}
              bottomPadding={inputBoxHeight}
              directory={effectiveDirectory}
              onSelectStarterPrompt={questionMode ? undefined : handleSelectStarterPrompt}
              onVisibleMessageIdsChange={handleVisibleIdsChange}
              onAtBottomChange={setIsAtBottom}
            />
          </ErrorBoundary>
        </InlineToolRequestContext.Provider>
      </div>

      <OutlineIndex
        sourceEntries={chatPageViewModel.outlineSourceEntries}
        ownerByMessageId={chatPageViewModel.outlineOwnerByMessageId}
        visibleMessageIds={visibleMessageIds}
        currentHighlightEnabled={outlineCurrentHighlight}
        onScrollToMessageId={handleOutlineScrollToMessage}
      />

      <div ref={inputBoxWrapperRef} className="absolute bottom-0 left-0 right-0 z-10 pointer-events-none">
        {!questionMode && isAtBottom && (
          <div className="flex justify-center pb-1.5 px-4 pointer-events-none">
            <ActiveContractBar messages={renderedMessages} onJumpToMessage={handleOutlineScrollToMessage} />
          </div>
        )}
        <div className="absolute bottom-full inset-x-0 flex justify-center pb-2 pointer-events-none z-20">
          <CommandProgressIndicator sessionId={routeSessionId} />
        </div>
        {(showCancelHint || (fullAutoHint && !showCancelHint)) && (
          <div className="absolute bottom-full inset-x-0 flex justify-center pb-2 pointer-events-none z-20">
            <div className="px-3 py-1.5 glass border border-border-200/60 rounded-lg shadow-lg text-[length:var(--fs-sm)] text-text-300 animate-in fade-in slide-in-from-bottom-2 duration-150">
              {showCancelHint ? (
                <Trans
                  i18nKey="chat:hints.pressEscAgain"
                  components={{
                    1: (
                      <kbd className="mx-0.5 px-1.5 py-0.5 bg-bg-200 border border-border-200 rounded text-[length:var(--fs-xs)] font-mono font-medium text-text-200" />
                    ),
                  }}
                />
              ) : (
                fullAutoHint
              )}
            </div>
          </div>
        )}
        <InputBox
          paneId={paneId}
          onSend={handleSend}
          onAbort={handleAbort}
          onCommand={handleCommand}
          onNewChat={handleNewSession}
          disabled={inputDisabled}
          isStreaming={isStreaming}
          agents={agents}
          selectedAgent={selectedAgent}
          onAgentChange={handleAgentChange}
          variants={currentModel?.variants ?? []}
          selectedVariant={selectedVariant}
          onVariantChange={handleVariantChange}
          fileCapabilities={
            currentModel
              ? {
                  image: currentModel.supportsImages,
                  pdf: currentModel.supportsPdf,
                  audio: currentModel.supportsAudio,
                  video: currentModel.supportsVideo,
                }
              : undefined
          }
          models={visibleModels}
          selectedModelKey={selectedModelKey}
          onModelChange={handleModelChange}
          modelsLoading={modelsLoading}
          modelsError={modelsError}
          onModelsRetry={refetchModels}
          modelSelectorRef={modelSelectorRef}
          rootPath={effectiveDirectory}
          sessionId={routeSessionId}
          revertedText={revertedMessage?.text}
          revertedAttachments={revertedMessage?.attachments}
          revertedMessageId={revertedContent?.messageId}
          canRedo={canRedo}
          revertSteps={redoSteps}
          onRedo={handleRedoWithAnimation}
          onRedoAll={handleRedoAll}
          onClearRevert={clearRevert}
          registerInputBox={registerInputBox}
          isAtBottom={isAtBottom}
          showScrollToBottom={!isAtBottom}
          onScrollToBottom={() => chatAreaRef.current?.scrollToBottom()}
          collapsedPermission={
            dialogPermissionRequests.length > 0 && permissionCollapsed
              ? {
                  label: t('chat:permissionDialog.permission', {
                    permission: dialogPermissionRequests[0].permission,
                  }),
                  queueLength: dialogPermissionRequests.length,
                  onExpand: () => setPermissionCollapsed(false),
                }
              : undefined
          }
          collapsedQuestion={
            dialogPermissionRequests.length === 0 && dialogQuestionRequests.length > 0 && questionCollapsed
              ? {
                  label: t('chat:questionDialog.title'),
                  queueLength: dialogQuestionRequests.length,
                  onExpand: () => setQuestionCollapsed(false),
                }
              : undefined
          }
          externalPrompt={externalPrompt}
        />
      </div>

      {dialogPermissionRequests.length > 0 && (
        <InteractionCard
          variant="stack"
          permission={dialogPermissionRequests[0]}
          onPermissionReply={(requestId, reply) => {
            const request = dialogPermissionRequests.find(r => r.id === requestId) ?? dialogPermissionRequests[0]
            return handlePermissionReply(requestId, reply, effectiveDirectory, request.sessionID)
          }}
          onQuestionReply={(requestId, answers) => handleQuestionReply(requestId, answers, effectiveDirectory)}
          onQuestionReject={requestId => handleQuestionReject(requestId, effectiveDirectory)}
          isReplying={isReplying}
          queueLength={dialogPermissionRequests.length}
          currentSessionId={routeSessionId}
          collapsed={permissionCollapsed}
          onCollapsedChange={setPermissionCollapsed}
        />
      )}

      {dialogPermissionRequests.length === 0 && dialogQuestionRequests.length > 0 && (
        <InteractionCard
          variant="stack"
          question={dialogQuestionRequests[0]}
          onPermissionReply={(requestId, reply) => handlePermissionReply(requestId, reply, effectiveDirectory)}
          onQuestionReply={(requestId, answers) => handleQuestionReply(requestId, answers, effectiveDirectory)}
          onQuestionReject={requestId => handleQuestionReject(requestId, effectiveDirectory)}
          isReplying={isReplying}
          queueLength={dialogQuestionRequests.length}
          collapsed={questionCollapsed}
          onCollapsedChange={setQuestionCollapsed}
        />
      )}
    </div>
  )

  const content = (
    <SessionNavigationContext.Provider value={navigationCtx}>
      <div
        ref={paneRootRef}
        data-chat-pane-root="true"
        className={
          showCompactShell
            ? `relative h-full flex flex-col overflow-hidden rounded-lg transition-colors duration-200 ${
                isFocused
                  ? 'ring-1 ring-accent-main-100/60 bg-bg-100'
                  : 'ring-1 ring-border-200/30 bg-bg-100 hover:ring-border-200/50'
              }`
            : 'relative h-full flex flex-col overflow-hidden bg-bg-100'
        }
        onClick={handlePaneFocus}
      >
        {showCompactShell && (
          <PaneHeader
            paneId={paneId}
            sessionId={routeSessionId}
            isFocused={isFocused}
            paneCount={paneCount}
            showSidebarButton={showSidebarButton}
            onOpenSidebar={onOpenSidebar}
            onToggleRightPanel={onToggleRightPanel}
            canSplitPane={splitPaneEnabled}
            isPaneFullscreen={isPaneFullscreen}
            onTogglePaneFullscreen={onTogglePaneFullscreen}
            onFocus={handlePaneFocus}
          />
        )}
        {chatContent}
        <PaneDropOverlay ref={overlayRef} />
      </div>
    </SessionNavigationContext.Provider>
  )

  // Always wrap with ChatViewportProvider to keep the React tree structure stable
  // across fullscreen toggles. Only the value changes — compact pane vs full viewport.
  const viewportValue = showCompactShell ? PANE_VIEWPORT : (outerViewport ?? PANE_VIEWPORT)

  return <ChatViewportProvider value={viewportValue}>{content}</ChatViewportProvider>
})
