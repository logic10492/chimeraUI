/**
 * composerDraftStore — 跨组件向输入框投递待插入内容的轻量队列
 *
 * 场景：聊天区划词工具条点击「引用」后，需要把引用块插入到对应会话的
 * InputBox 光标处。工具条与 InputBox 不在同一组件树分支，因此用一个
 * 按 sessionId 隔离的内存队列传递；InputBox 消费后立即清空。
 *
 * 不持久化：待插入内容只对当前页面会话有意义，刷新后丢弃即可。
 */

import { useSyncExternalStore } from 'react'

export const NEW_SESSION_DRAFT_KEY = '__new_session__'

export interface ComposerQuoteInsert {
  id: string
  quoteText: string
  messageId: string
  /** Optional pre-formatted insertion block (e.g. file path + fenced code snippet). When set, bypasses `> ` blockquote wrapping. */
  rawText?: string
}

const EMPTY_INSERTS: readonly ComposerQuoteInsert[] = []

class ComposerDraftStore {
  private pending = new Map<string, ComposerQuoteInsert[]>()
  private listeners = new Set<() => void>()

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (sessionId: string | null | undefined): readonly ComposerQuoteInsert[] => {
    if (!sessionId) return EMPTY_INSERTS
    return this.pending.get(sessionId) ?? EMPTY_INSERTS
  }

  enqueue(sessionId: string, insert: Omit<ComposerQuoteInsert, 'id'>): void {
    const next = [...(this.pending.get(sessionId) ?? []), { ...insert, id: crypto.randomUUID() }]
    this.pending.set(sessionId, next)
    this.emit()
  }

  /** 原子取走并清空某个会话的待插入内容 */
  take(sessionId: string): readonly ComposerQuoteInsert[] {
    const pending = this.pending.get(sessionId)
    if (!pending || pending.length === 0) return EMPTY_INSERTS
    this.pending.delete(sessionId)
    this.emit()
    return pending
  }

  clear(): void {
    if (this.pending.size === 0) return
    this.pending.clear()
    this.emit()
  }

  private emit() {
    this.listeners.forEach(listener => listener())
  }
}

export const composerDraftStore = new ComposerDraftStore()

export function useComposerDraftInserts(sessionId: string | null | undefined): readonly ComposerQuoteInsert[] {
  return useSyncExternalStore(composerDraftStore.subscribe, () => composerDraftStore.getSnapshot(sessionId))
}

/** 将选中文字格式化为 Markdown 引用块（多行逐行加 `> `） */
export function formatQuoteInsertion(quoteText: string): string {
  const lines = quoteText.replace(/\r\n?/g, '\n').trim().split('\n')
  return `${lines.map(line => `> ${line}`).join('\n')}\n`
}

/** 在指定光标位置插入文本块，并返回新光标位置 */
export function insertAtCursor(text: string, cursor: number, insertion: string): { text: string; cursor: number } {
  const safeCursor = Math.max(0, Math.min(cursor, text.length))
  const before = text.slice(0, safeCursor)
  const after = text.slice(safeCursor)
  const prefix = before.length > 0 && !before.endsWith('\n') ? '\n' : ''
  const suffix = after.length > 0 && !insertion.endsWith('\n') ? '\n' : ''
  const block = `${prefix}${insertion}${suffix}`
  return {
    text: before + block + after,
    cursor: safeCursor + block.length,
  }
}