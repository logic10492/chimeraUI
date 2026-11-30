// ============================================
// ChildSessionStore - 追踪子 session 关系
// ============================================
//
// 核心功能：
// 1. 追踪哪些 session 是当前 session 的子 session
// 2. 支持权限请求冒泡（子 session 的权限请求显示在父界面）
// 3. 存储子 session 的基本信息（用于显示来源）

import type { ApiSession } from '../api/types'
import { getSessionChildren } from '../api/session'
import { singleFlight, singleFlightKey } from '../api/singleFlight'
import { normalizeForComparison } from '../utils/directoryUtils'
import i18n from '../i18n'

// ============================================
// Types
// ============================================

export interface ChildSessionInfo {
  id: string
  parentID: string
  title: string
  agent?: string // 子 agent 名称
  kind?: ApiSession['kind'] // "question" 表示疑问会话（有 parentID 但不是 subagent）
  status: 'running' | 'idle' | 'error'
  createdAt: number
}

type Subscriber = () => void

// ============================================
// Store Implementation
// ============================================

class ChildSessionStore {
  // parentID -> Set of child session IDs
  private childrenByParent = new Map<string, Set<string>>()
  // sessionID -> ChildSessionInfo
  private sessionInfo = new Map<string, ChildSessionInfo>()
  private subscribers = new Set<Subscriber>()
  private version = 0

  // ============================================
  // Subscription
  // ============================================

  subscribe(fn: Subscriber): () => void {
    this.subscribers.add(fn)
    return () => this.subscribers.delete(fn)
  }

  private notify() {
    this.version++
    this.subscribers.forEach(fn => fn())
  }

  // ============================================
  // Session Tracking
  // ============================================

  /**
   * 注册一个新的子 session（从 session.created 事件调用）
   */
  registerChildSession(session: ApiSession) {
    // 疑问会话（kind="question"）带 parentID 但不是 subagent：不注册，避免权限/问题冒泡与活跃区污染
    if (!session.parentID || session.kind === 'question') return // 不是子 session

    // 添加到 parent -> children 映射
    let children = this.childrenByParent.get(session.parentID)
    if (!children) {
      children = new Set()
      this.childrenByParent.set(session.parentID, children)
    }
    children.add(session.id)

    // 存储 session 信息；重复注册（如 session.updated 触发）保留现有状态——完工后的 title
    // 更新若把 idle 重置回 running，会被活跃门的 running 补录当成「工作中」假复活
    const existing = this.sessionInfo.get(session.id)
    this.sessionInfo.set(session.id, {
      id: session.id,
      parentID: session.parentID,
      kind: session.kind,
      title: session.title || existing?.title || i18n.t('chat:permissionDialog.subtaskFallback'),
      status: existing?.status ?? 'running',
      createdAt: session.time.created,
    })

    this.notify()
  }

  /**
   * 更新子 session 状态
   */
  updateChildSession(sessionId: string, updates: Partial<Pick<ChildSessionInfo, 'status' | 'title'>>) {
    const info = this.sessionInfo.get(sessionId)
    if (!info) return

    Object.assign(info, updates)
    this.notify()
  }

  /**
   * 标记子 session 为 idle
   */
  markIdle(sessionId: string) {
    this.updateChildSession(sessionId, { status: 'idle' })
  }

  /**
   * 标记子 session 为 error
   */
  markError(sessionId: string) {
    this.updateChildSession(sessionId, { status: 'error' })
  }

  // ============================================
  // Getters
  // ============================================

  /**
   * 获取某个 session 的所有子 session IDs
   */
  getChildSessionIds(parentId: string): string[] {
    const children = this.childrenByParent.get(parentId)
    return children ? Array.from(children) : []
  }

  /**
   * 获取某个 session 的所有子 session 信息
   */
  getChildSessions(parentId: string): ChildSessionInfo[] {
    const childIds = this.getChildSessionIds(parentId)
    return childIds.map(id => this.sessionInfo.get(id)).filter((info): info is ChildSessionInfo => !!info)
  }

  /**
   * 获取所有指定状态的子 session 信息（activeSessionStore 合成活跃条目用）
   */
  getChildSessionsByStatus(status: ChildSessionInfo['status']): ChildSessionInfo[] {
    return [...this.sessionInfo.values()].filter(info => info.status === status)
  }

  /**
   * 获取子 session 信息
   */
  getSessionInfo(sessionId: string): ChildSessionInfo | undefined {
    return this.sessionInfo.get(sessionId)
  }

  getVersion = (): number => this.version

  /**
   * 检查 sessionId 是否是 parentId 的子 session（或子孙 session）
   */
  isChildOf(sessionId: string, parentId: string, recursive = true): boolean {
    const info = this.sessionInfo.get(sessionId)
    if (!info) return false

    if (info.parentID === parentId) return true

    if (recursive) {
      // 递归检查
      return this.isChildOf(info.parentID, parentId, true)
    }

    return false
  }

  /**
   * 获取 session 及其所有子孙 session 的 ID 列表
   */
  getSessionAndDescendants(sessionId: string): string[] {
    const result = [sessionId]
    const children = this.getChildSessionIds(sessionId)

    for (const childId of children) {
      result.push(...this.getSessionAndDescendants(childId))
    }

    return result
  }

  /**
   * 检查某个 sessionId 是否属于当前 session 或其子 session
   */
  belongsToSession(sessionId: string, rootSessionId: string): boolean {
    if (sessionId === rootSessionId) return true
    return this.isChildOf(sessionId, rootSessionId, true)
  }

  // ============================================
  // Cleanup
  // ============================================

/**
* 清空所有数据（服务器切换时调用）
*/
clearAll() {
this.childrenByParent.clear()
    this.sessionInfo.clear()
    this.fetchedChildren.clear()
    this.fetchedKeysByParent.clear()
this.notify()
}

  /**
   * 清理某个父 session 的所有子 session 记录
   */
  clearChildren(parentId: string) {
    const children = this.childrenByParent.get(parentId)
    if (children) {
      for (const childId of children) {
        this.sessionInfo.delete(childId)
        // 递归清理子 session 的子 session
        this.clearChildren(childId)
      }
      this.childrenByParent.delete(parentId)
      this.notify()
    }
  }

  removeSession(sessionId: string) {
    const idsToRemove = this.getSessionAndDescendants(sessionId)
    let changed = false

    for (const id of idsToRemove) {
      const info = this.sessionInfo.get(id)
      if (info) {
        const siblings = this.childrenByParent.get(info.parentID)
        if (siblings?.delete(id)) {
          if (siblings.size === 0) this.childrenByParent.delete(info.parentID)
          changed = true
        }
      }

      if (this.childrenByParent.delete(id)) changed = true
      if (this.sessionInfo.delete(id)) changed = true
      // session.deleted 属于缓存失效事件：同步清理已拉取的 children 列表（W3①）
      this.removeCachedChildSession(id)
    }

    if (changed) this.notify()
  }

  // ============================================
  // Fetched children 缓存（W3①：directory+parentID 键 + hydrated 标记）
  // ============================================
  //
  // 侧边栏（SessionChildrenSlot）与消息区（useChatSession 恢复路径）共享：
  // 冷切 1 次 /children，热切（缓存命中）0 请求，切回秒开。
  // 失效/修补：session.created 追加、session.updated 原位修补、
  // session.deleted（removeSession）移除；服务器切换时 clearAll() 全清。

  /** key: `${normalizedDirectory}\n${parentID}`；存在即 hydrated */
  private fetchedChildren = new Map<string, ApiSession[]>()
  /** parentID -> 缓存 key 集合（失效/修补时无需知道 directory） */
  private fetchedKeysByParent = new Map<string, Set<string>>()

  private fetchedKey(directory: string | undefined, parentId: string): string {
    return `${normalizeForComparison(directory)}\n${parentId}`
  }

  private trackFetchedKey(parentId: string, key: string) {
    let keys = this.fetchedKeysByParent.get(parentId)
    if (!keys) {
      keys = new Set()
      this.fetchedKeysByParent.set(parentId, keys)
    }
    keys.add(key)
  }

  hasCachedChildSessions(parentId: string, directory?: string): boolean {
    return this.fetchedChildren.has(this.fetchedKey(directory, parentId))
  }

  /** 返回已 hydrated 的缓存列表（视为不可变，调用方勿直接修改） */
  getCachedChildSessions(parentId: string, directory?: string): ApiSession[] | undefined {
    return this.fetchedChildren.get(this.fetchedKey(directory, parentId))
  }

  setCachedChildSessions(parentId: string, directory: string | undefined, sessions: ApiSession[]) {
    const key = this.fetchedKey(directory, parentId)
    this.fetchedChildren.set(key, sessions)
    this.trackFetchedKey(parentId, key)
  }

  /** 共享加载器：缓存命中直接返回（0 请求）；并发调用共享一次 /children 拉取 */
  async loadChildren(parentId: string, directory?: string, options?: { force?: boolean }): Promise<ApiSession[]> {
    const key = this.fetchedKey(directory, parentId)
    if (!options?.force) {
      const cached = this.fetchedChildren.get(key)
      if (cached) return cached
    }
    return singleFlight(singleFlightKey('child-sessions', key), async () => {
      const sessions = await getSessionChildren(parentId, directory)
      this.fetchedChildren.set(key, sessions)
      this.trackFetchedKey(parentId, key)
      return sessions
    })
  }

  /** session.created（带 parentID）：追加进缓存列表，保持热数据新鲜 */
  appendCachedChildSession(session: ApiSession) {
    if (!session.parentID) return
    const keys = this.fetchedKeysByParent.get(session.parentID)
    if (!keys) return
    for (const key of keys) {
      const cached = this.fetchedChildren.get(key)
      if (!cached || cached.some(item => item.id === session.id)) continue
      this.fetchedChildren.set(key, [...cached, session])
    }
  }

  /** session.updated：原位修补缓存条目（title 等展示字段），不整体失效 */
  patchCachedChildSession(session: ApiSession) {
    if (!session.parentID) return
    const keys = this.fetchedKeysByParent.get(session.parentID)
    if (!keys) return
    for (const key of keys) {
      const cached = this.fetchedChildren.get(key)
      if (!cached) continue
      const index = cached.findIndex(item => item.id === session.id)
      if (index === -1) continue
      const next = [...cached]
      next[index] = { ...cached[index], ...session }
      this.fetchedChildren.set(key, next)
    }
  }

  /** session.deleted / 本地移除：从所有缓存列表中移除；它作为父的列表一并删除 */
  removeCachedChildSession(sessionId: string) {
    for (const [key, cached] of this.fetchedChildren) {
      const parentId = key.slice(key.indexOf('\n') + 1)
      if (parentId === sessionId) {
        this.fetchedChildren.delete(key)
        continue
      }
      if (cached.some(item => item.id === sessionId)) {
        this.fetchedChildren.set(key, cached.filter(item => item.id !== sessionId))
      }
    }
    for (const [parentId, keys] of this.fetchedKeysByParent) {
      for (const key of keys) {
        if (!this.fetchedChildren.has(key)) keys.delete(key)
      }
      if (parentId === sessionId || keys.size === 0) this.fetchedKeysByParent.delete(parentId)
    }
  }
}

// ============================================
// Singleton Export
// ============================================

export const childSessionStore = new ChildSessionStore()

// ============================================
// Snapshot Cache (避免 useSyncExternalStore 无限循环)
// ============================================

// 缓存：parentId -> ChildSessionInfo[]
const childSessionsCache = new Map<string | null, ChildSessionInfo[]>()
// 缓存：sessionId -> string[] (session family)
const sessionFamilyCache = new Map<string | null, string[]>()

// 订阅 store 变化时清除缓存
childSessionStore.subscribe(() => {
  childSessionsCache.clear()
  sessionFamilyCache.clear()
})

function getChildSessionsSnapshot(parentId: string | null): ChildSessionInfo[] {
  if (!parentId) {
    // 返回稳定的空数组引用
    if (!childSessionsCache.has(null)) {
      childSessionsCache.set(null, [])
    }
    return childSessionsCache.get(null)!
  }

  if (!childSessionsCache.has(parentId)) {
    childSessionsCache.set(parentId, childSessionStore.getChildSessions(parentId))
  }
  return childSessionsCache.get(parentId)!
}

function getSessionFamilySnapshot(sessionId: string | null): string[] {
  if (!sessionId) {
    if (!sessionFamilyCache.has(null)) {
      sessionFamilyCache.set(null, [])
    }
    return sessionFamilyCache.get(null)!
  }

  if (!sessionFamilyCache.has(sessionId)) {
    sessionFamilyCache.set(sessionId, childSessionStore.getSessionAndDescendants(sessionId))
  }
  return sessionFamilyCache.get(sessionId)!
}

// ============================================
// React Hook
// ============================================

import { useSyncExternalStore } from 'react'

/**
 * 获取某个 session 的子 session 列表
 */
export function useChildSessions(parentId: string | null): ChildSessionInfo[] {
  return useSyncExternalStore(
    onStoreChange => childSessionStore.subscribe(onStoreChange),
    () => getChildSessionsSnapshot(parentId),
    () => getChildSessionsSnapshot(parentId),
  )
}

/**
 * 获取 session 及其所有子孙的 ID 列表
 */
export function useSessionFamily(sessionId: string | null): string[] {
  return useSyncExternalStore(
    onStoreChange => childSessionStore.subscribe(onStoreChange),
    () => getSessionFamilySnapshot(sessionId),
    () => getSessionFamilySnapshot(sessionId),
  )
}
