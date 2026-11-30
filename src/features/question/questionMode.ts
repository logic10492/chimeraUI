import type { Message } from '../../types/message'

/** 主会话点击「跳转」时广播的事件，主聊天 ChatPane 监听并滚动到 data-message-id */
export const QUESTION_JUMP_EVENT = 'chimera:question-jump-to-message'

export interface QuestionJumpDetail {
  messageId: string
}

/**
 * 疑问会话只展示 fork 之后的问答。
 *
 * fork(inclusive) 会把锚点及其之前的消息拷贝进新会话，但这些消息保留原始旧
 * 时间戳；因此用 fork 会话的 session.time.created 作为下界过滤即可。
 */
export function filterQuestionMessages(messages: Message[], sessionCreatedAt: number | undefined): Message[] {
  if (!sessionCreatedAt || !Number.isFinite(sessionCreatedAt)) return messages
  return messages.filter(message => (message.info.time?.created ?? 0) >= sessionCreatedAt)
}

/** 合成疑问 pane 的 DOM id（不属于主会话 paneLayout） */
export function questionPaneId(sessionId: string): string {
  return `question:${sessionId}`
}

/** 滚动主聊天到锚点消息（由疑问分屏的锚点卡片调用） */
export function jumpToMainMessage(messageId: string) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<QuestionJumpDetail>(QUESTION_JUMP_EVENT, { detail: { messageId } }),
  )
}