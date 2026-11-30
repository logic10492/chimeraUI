export interface ChatPaneQuestionMode {
  /** 主会话中作为疑问锚点的消息 id */
  anchorMessageId: string
  /** 锚点引用文本 */
  quoteText: string
  /** 疑问会话所属主会话 */
  parentSessionId: string
  /** fork 会话的 session.time.created，用于过滤 fork 拷贝的旧消息 */
  sessionCreatedAt?: number
}

export interface ChatPaneProps {
  paneId: string
  sessionId: string | null
  isFocused: boolean
  paneCount: number
  displayMode: 'single' | 'split'
  isPaneFullscreen?: boolean
  onOpenSidebar?: () => void
  onToggleRightPanel?: () => void
  onOpenSettings?: () => void
  showSidebarButton?: boolean
  onSplitPane?: () => void
  onTogglePaneFullscreen?: () => void
  navigatePaneToSession: (paneId: string, sessionId: string, directory?: string) => void
  navigatePaneHome: (paneId: string) => void
  /** 疑问分屏模式：只渲染 fork 之后的问答，并显示锚点卡片 */
  questionMode?: ChatPaneQuestionMode
  /** 锚点卡片「跳转」回调（由父级滚动主聊天到 data-message-id） */
  onJumpToAnchor?: (messageId: string) => void
  /** 嵌入模式（如疑问分屏）：点击不抢主 pane 焦点，也不写 paneLayoutStore */
  embedded?: boolean
}