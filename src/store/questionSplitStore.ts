/**
 * questionSplitStore — 疑问分屏会话面载体状态
 *
 * 与主会话 paneLayoutStore 完全独立：疑问分屏不是主会话 split，也不是
 * RightPanel 的一个 tab，而是主聊天列与 RightPanel 之间的独立会话级分屏。
 *
 * 状态按 server 隔离持久化（localStorage），关闭标签只隐藏会话、不删除，
 * 因此顶栏疑问计数不会因为收起标签而减少。
 */

import { useCallback, useSyncExternalStore } from 'react'
import { notificationStore } from './notificationStore'
import { serverStore } from './serverStore'

const STORAGE_PREFIX = 'chimera:question-split:v1'
const STORAGE_VERSION = 1
export const QUESTION_SPLIT_DEFAULT_WIDTH = 380
export const QUESTION_SPLIT_MIN_WIDTH = 320
export const QUESTION_SPLIT_MAX_WIDTH = 640

export interface QuestionTab {
  sessionId: string
  parentSessionId: string
  anchorMessageId: string
  quoteText: string
  title: string
  /** fork 会话的 session.time.created，用于过滤 fork 拷贝的旧消息 */
  sessionCreatedAt: number
}

export interface QuestionSplitSnapshot {
  open: boolean
  tabs: QuestionTab[]
  /** 已关闭（隐藏）但会话仍保留的标签 */
  closedSessionIds: string[]
  activeSessionId: string | null
  width: number
}

interface QuestionSplitStorageSnapshot extends QuestionSplitSnapshot {
  version: number
  serverID: string
}

function emptySnapshot(): QuestionSplitSnapshot {
  return {
    open: false,
    tabs: [],
    closedSessionIds: [],
    activeSessionId: null,
    width: QUESTION_SPLIT_DEFAULT_WIDTH,
  }
}

function storageKey(serverID: string) {
  return `${STORAGE_PREFIX}:${encodeURIComponent(serverID)}`
}

function clampWidth(width: number): number {
  if (!Number.isFinite(width)) return QUESTION_SPLIT_DEFAULT_WIDTH
  return Math.max(QUESTION_SPLIT_MIN_WIDTH, Math.min(QUESTION_SPLIT_MAX_WIDTH, width))
}

function isQuestionTab(value: unknown): value is QuestionTab {
  if (!value || typeof value !== 'object') return false
  const tab = value as Partial<QuestionTab>
  return (
    typeof tab.sessionId === 'string' &&
    tab.sessionId.length > 0 &&
    typeof tab.parentSessionId === 'string' &&
    typeof tab.anchorMessageId === 'string' &&
    typeof tab.quoteText === 'string' &&
    typeof tab.title === 'string' &&
    typeof tab.sessionCreatedAt === 'number' &&
    Number.isFinite(tab.sessionCreatedAt)
  )
}

function parseSnapshot(raw: string, serverID: string): QuestionSplitSnapshot {
  const snapshot = JSON.parse(raw) as Partial<QuestionSplitStorageSnapshot>
  if (
    snapshot.version !== STORAGE_VERSION ||
    snapshot.serverID !== serverID ||
    typeof snapshot.open !== 'boolean' ||
    !Array.isArray(snapshot.tabs) ||
    !snapshot.tabs.every(isQuestionTab) ||
    !Array.isArray(snapshot.closedSessionIds) ||
    !snapshot.closedSessionIds.every(id => typeof id === 'string') ||
    (snapshot.activeSessionId !== null && typeof snapshot.activeSessionId !== 'string')
  ) {
    throw new Error('Unsupported or invalid question split snapshot')
  }
  return {
    open: snapshot.open,
    tabs: snapshot.tabs,
    closedSessionIds: snapshot.closedSessionIds,
    activeSessionId: snapshot.activeSessionId ?? null,
    width: clampWidth(snapshot.width ?? QUESTION_SPLIT_DEFAULT_WIDTH),
  }
}

class QuestionSplitStore {
  private state: QuestionSplitSnapshot = emptySnapshot()
  private activeServerID = serverStore.getActiveServerId()
  private listeners = new Set<() => void>()

  constructor() {
    this.state = this.load(this.activeServerID)
    serverStore.onServerChange(serverID => this.activateServer(serverID))
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): QuestionSplitSnapshot => this.state

  private emit() {
    this.listeners.forEach(listener => listener())
  }

  private load(serverID: string): QuestionSplitSnapshot {
    try {
      const raw = localStorage.getItem(storageKey(serverID))
      if (!raw) return emptySnapshot()
      return parseSnapshot(raw, serverID)
    } catch (error) {
      notificationStore.pushTransient(
        'error',
        '疑问分屏状态读取失败',
        error instanceof Error ? error.message : String(error),
      )
      return emptySnapshot()
    }
  }

  private persist() {
    try {
      localStorage.setItem(
        storageKey(this.activeServerID),
        JSON.stringify({
          version: STORAGE_VERSION,
          serverID: this.activeServerID,
          ...this.state,
        } satisfies QuestionSplitStorageSnapshot),
      )
    } catch (error) {
      notificationStore.pushTransient(
        'error',
        '疑问分屏状态保存失败',
        error instanceof Error ? error.message : String(error),
      )
    }
  }

  private setState(next: QuestionSplitSnapshot) {
    this.state = next
    this.persist()
    this.emit()
  }

  activateServer(serverID: string) {
    if (this.activeServerID === serverID) return
    this.activeServerID = serverID
    this.state = this.load(serverID)
    this.emit()
  }

  /** 当前可见标签（排除已关闭但保留的标签） */
  getVisibleTabs(): QuestionTab[] {
    if (this.state.closedSessionIds.length === 0) return this.state.tabs
    const closed = new Set(this.state.closedSessionIds)
    return this.state.tabs.filter(tab => !closed.has(tab.sessionId))
  }

  getTabsForParent(parentSessionId: string): QuestionTab[] {
    return this.state.tabs.filter(tab => tab.parentSessionId === parentSessionId)
  }

  setWidth(width: number) {
    const next = clampWidth(width)
    if (next === this.state.width) return
    this.setState({ ...this.state, width: next })
  }

  addTab(tab: QuestionTab) {
    const existingIndex = this.state.tabs.findIndex(item => item.sessionId === tab.sessionId)
    const tabs =
      existingIndex >= 0
        ? this.state.tabs.map(item => (item.sessionId === tab.sessionId ? { ...item, ...tab } : item))
        : [...this.state.tabs, tab]
    this.setState({
      ...this.state,
      open: true,
      tabs,
      closedSessionIds: this.state.closedSessionIds.filter(id => id !== tab.sessionId),
      activeSessionId: tab.sessionId,
    })
  }

  setActive(sessionId: string) {
    if (this.state.activeSessionId === sessionId) return
    if (!this.state.tabs.some(tab => tab.sessionId === sessionId)) return
    this.setState({
      ...this.state,
      activeSessionId: sessionId,
      closedSessionIds: this.state.closedSessionIds.filter(id => id !== sessionId),
    })
  }

  openSplit() {
    if (this.state.open && this.state.closedSessionIds.length === 0) return
    // 恢复全部标签：以完整 tabs 为准，忽略 closedSessionIds
    const activeSessionId =
      this.state.activeSessionId && this.state.tabs.some(tab => tab.sessionId === this.state.activeSessionId)
        ? this.state.activeSessionId
        : (this.state.tabs[0]?.sessionId ?? null)
    this.setState({
      ...this.state,
      open: true,
      closedSessionIds: [],
      activeSessionId,
    })
  }

  closeSplit() {
    if (!this.state.open) return
    this.setState({ ...this.state, open: false })
  }

  toggleSplit() {
    if (this.state.open) this.closeSplit()
    else this.openSplit()
  }

  /** 关闭标签：仅隐藏，保留会话；计数不变 */
  closeTab(sessionId: string) {
    if (!this.state.tabs.some(tab => tab.sessionId === sessionId)) return
    if (this.state.closedSessionIds.includes(sessionId)) return
    const closedSessionIds = [...this.state.closedSessionIds, sessionId]
    const closed = new Set(closedSessionIds)
    const visible = this.state.tabs.filter(tab => !closed.has(tab.sessionId))
    const activeSessionId =
      this.state.activeSessionId === sessionId ? (visible[0]?.sessionId ?? null) : this.state.activeSessionId
    this.setState({ ...this.state, closedSessionIds, activeSessionId })
  }

  /** 删除标签：移除并配合调用方 session.remove */
  removeTab(sessionId: string) {
    const tabs = this.state.tabs.filter(tab => tab.sessionId !== sessionId)
    if (tabs.length === this.state.tabs.length) return
    const activeSessionId =
      this.state.activeSessionId === sessionId ? (tabs[0]?.sessionId ?? null) : this.state.activeSessionId
    this.setState({
      ...this.state,
      tabs,
      closedSessionIds: this.state.closedSessionIds.filter(id => id !== sessionId),
      activeSessionId,
    })
  }

  reset() {
    this.setState(emptySnapshot())
  }
}

export const questionSplitStore = new QuestionSplitStore()

export function useQuestionSplit(): QuestionSplitSnapshot {
  return useSyncExternalStore(questionSplitStore.subscribe, questionSplitStore.getSnapshot)
}

export function useQuestionSplitOpen(): boolean {
  return useSyncExternalStore(questionSplitStore.subscribe, () => questionSplitStore.getSnapshot().open)
}

export function useToggleQuestionSplit(): () => void {
  return useCallback(() => questionSplitStore.toggleSplit(), [])
}