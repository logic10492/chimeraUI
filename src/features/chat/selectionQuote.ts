/**
 * selectionQuote — 聊天区划词选区的解析与校验（纯函数，便于测试）
 */

export interface AssistantSelectionQuote {
  messageId: string
  quoteText: string
  rect: DOMRect
}

function elementOf(node: Node | null): Element | null {
  if (!node) return null
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement
}

function messageElementOf(node: Node | null): HTMLElement | null {
  return elementOf(node)?.closest<HTMLElement>('[data-message-id]') ?? null
}

/**
 * 解析当前选区：必须非空、起止都落在同一个 assistant 消息内。
 */
export function resolveAssistantSelection(selection: Selection | null): AssistantSelectionQuote | null {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null
  const quoteText = selection.toString().trim()
  if (!quoteText) return null

  const range = selection.getRangeAt(0)
  const startMessage = messageElementOf(range.startContainer)
  const endMessage = messageElementOf(range.endContainer)
  if (!startMessage || startMessage !== endMessage) return null
  if (startMessage.getAttribute('data-message-role') !== 'assistant') return null

  const messageId = startMessage.getAttribute('data-message-id')
  if (!messageId) return null

  const rect = range.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) return null

  return { messageId, quoteText, rect }
}