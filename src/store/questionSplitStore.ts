/**
 * questionSplitStore — 疑问会话载体状态
 *
 * 疑问会话现在挂在 RightPanel 的「疑问」tab 下：store 只维护 inner tab 列表
 * （每个疑问会话一个）、可见/关闭状态与激活会话。面板开合/宽度交给 layoutStore，
 * 因此这里不再持有 open/width。
 *
 * 状态按 server 隔离持久化（localStorage），关闭 inner tab 只隐藏会话、不删除，
 * 因此顶栏疑问计数不会因为收起标签而减少。
 */

import { useSyncExternalStore } from 'react'
import { notificationStore } from './notificationStore'
import { serverStore } from './serverStore'
import { layoutStore } from './layoutStore'

const STORAGE_PREFIX = 'chimera:question-split:v1'
const STORAGE_VERSION = 2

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
  tabs: QuestionTab[]
  /** 已关闭（隐藏）但会话仍保留的标签 */
  closedSessionIds: string[]
  activeSessionId: string | null
}

interface QuestionSplitStorageSnapshot extends QuestionSplitSnapshot {
  version: number
  serverID: string
}

function emptySnapshot(): QuestionSplitSnapshot {
  return {
    tabs: [],
    closedSessionIds: [],
    activeSessionId: null,
  }
}

function storageKey(serverID: string) {
  return `${STORAGE_PREFIX}:${encodeURIComponent(serverID)}`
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
  // v1 存过 open/width；升级到 v2 时忽略这些字段，只保留会话数据。
  if (
    (snapshot.version !== 1 && snapshot.version !== STORAGE_VERSION) ||
    snapshot.serverID !== serverID ||
    !Array.isArray(snapshot.tabs) ||
    !snapshot.tabs.every(isQuestionTab) ||
    !Array.isArray(snapshot.closedSessionIds) ||
    !snapshot.closedSessionIds.every(id => typeof id === 'string') ||
    (snapshot.activeSessionId !== null && typeof snapshot.activeSessionId !== 'string')
  ) {
    throw new Error('Unsupported or invalid question split snapshot')
  }
  return {
    tabs: snapshot.tabs,
    closedSessionIds: snapshot.closedSessionIds,
    activeSessionId: snapshot.activeSessionId ?? null,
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
        '疑问会话状态读取失败',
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
        '疑问会话状态保存失败',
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

  addTab(tab: QuestionTab) {
    const existingIndex = this.state.tabs.findIndex(item => item.sessionId === tab.sessionId)
    const tabs =
      existingIndex >= 0
        ? this.state.tabs.map(item => (item.sessionId === tab.sessionId ? { ...item, ...tab } : item))
        : [...this.state.tabs, tab]
    this.setState({
      tabs,
      closedSessionIds: this.state.closedSessionIds.filter(id => id !== tab.sessionId),
      activeSessionId: tab.sessionId,
    })
    // 确保右面板「疑问」tab 存在并激活、面板打开。
    layoutStore.addQuestionTab('right')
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