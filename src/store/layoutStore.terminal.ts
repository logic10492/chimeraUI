// ============================================
// LayoutStore - Terminal slice
// 终端标签管理 + 按目录的终端布局同步
// ============================================
import type { PanelPosition, PanelTab, TerminalTab } from './layoutStore.types'
import {
  buildTerminalPanelTab,
  getResolvedTerminalTitle,
  getTerminalIdentity,
  getTerminalStorageKey,
} from './layoutStore.utils'
import type { LayoutStore } from './layoutStore'

export interface TerminalSlice {
  findTerminalTab(id: string, scopeKey?: string): PanelTab | undefined
  setCurrentTerminalDirectory(directory?: string, scopeKey?: string): void
  syncTerminalSessions(
    directory: string | undefined,
    sessions: TerminalTab[],
    scopeKey?: string,
    preferredPosition?: PanelPosition,
  ): void
  addTerminalTab(tab: TerminalTab, openPanel?: boolean, position?: PanelPosition): void
  removeTerminalTab(id: string, scopeKey?: string): void
  setActiveTerminal(id: string, scopeKey?: string): void
  updateTerminalTab(id: string, updates: Partial<Omit<TerminalTab, 'id'>>, scopeKey?: string): void
  updateTerminalShellTitle(id: string, shellTitle: string, manualMode: boolean, scopeKey?: string): void
  updateTerminalCustomTitle(id: string, customTitle: string, scopeKey?: string): void
  updateTerminalSnapshot(
    id: string,
    snapshot: Pick<PanelTab, 'buffer' | 'scrollY' | 'cursor' | 'rows' | 'cols'>,
    scopeKey?: string,
  ): void
  syncTerminalTitleMode(manualMode: boolean): void
  reorderTerminalTabs(draggedId: string, targetId: string): void
  getTerminalTabs(position?: PanelPosition): TerminalTab[]
  readonly activeTerminalId: string | null
}

export const terminalMethods: TerminalSlice & ThisType<LayoutStore> = {
  findTerminalTab(id, scopeKey) {
    return this.state.panelTabs.find(
      tab =>
        tab.type === 'terminal' &&
        (tab.ptyId ?? tab.id) === id &&
        (scopeKey === undefined || tab.scopeKey === scopeKey),
    )
  },

  setCurrentTerminalDirectory(directory, scopeKey) {
    this.currentTerminalLayoutKey = scopeKey ?? directory ?? null
  },

  syncTerminalSessions(directory, sessions, scopeKey, preferredPosition) {
    const layoutKey = scopeKey ?? directory ?? null
    const scopeChanged = this.currentTerminalLayoutKey !== layoutKey
    const previousActiveWasTerminal = this.state.panelTabs.some(
      tab => tab.id === this.state.activeTabId.right && tab.position === 'right' && tab.type === 'terminal',
    )
    const layoutMap = this.readTerminalLayoutMap()
    const savedLayout = layoutKey ? layoutMap.directories[layoutKey] : undefined
    const scopedSessions = sessions.map(session => ({
      ...session,
      scopeKey: session.scopeKey ?? scopeKey,
    }))
    const existingTerminalByIdentity = new Map(
      this.state.panelTabs
        .filter((tab): tab is PanelTab & { type: 'terminal' } => tab.type === 'terminal')
        .map(tab => [getTerminalIdentity({ id: tab.ptyId ?? tab.id, scopeKey: tab.scopeKey }), tab]),
    )
    const sessionByStorageKey = new Map(
      scopedSessions.map(session => {
        const storageKey = getTerminalStorageKey(session)
        return [
          storageKey,
          buildTerminalPanelTab(
            {
              ...session,
              ...savedLayout?.sessions?.[storageKey],
            },
            preferredPosition ?? 'right',
            existingTerminalByIdentity.get(getTerminalIdentity(session)),
          ),
        ]
      }),
    )

    const nonTerminalTabs = this.state.panelTabs.filter(tab => tab.type !== 'terminal')
    const nonTerminalById = new Map(nonTerminalTabs.map(tab => [tab.id, tab]))

    const order = savedLayout?.order.right ? [...savedLayout.order.right] : []
    for (const id of nonTerminalTabs.map(tab => tab.id)) {
      if (!order.includes(id)) {
        order.push(id)
      }
    }

    const assignedTerminalKeys = new Set<string>()
    const tabs: PanelTab[] = []

    for (const id of order) {
      const nonTerminalTab = nonTerminalById.get(id)
      if (nonTerminalTab) {
        tabs.push(nonTerminalTab)
        continue
      }

      const terminalTab = sessionByStorageKey.get(id)
      if (terminalTab && !assignedTerminalKeys.has(id)) {
        tabs.push({ ...terminalTab, position: 'right' })
        assignedTerminalKeys.add(id)
      }
    }

    for (const session of scopedSessions) {
      const storageKey = getTerminalStorageKey(session)
      if (assignedTerminalKeys.has(storageKey)) continue
      const terminalTab = sessionByStorageKey.get(storageKey)
      if (!terminalTab) continue
      tabs.push(terminalTab)
      assignedTerminalKeys.add(storageKey)
    }

    this.state.panelTabs = tabs
    this.currentTerminalLayoutKey = layoutKey

    const currentActiveId = this.state.activeTabId.right
    const hasCurrentActive =
      (!scopeChanged || !previousActiveWasTerminal) &&
      (currentActiveId
        ? this.state.panelTabs.some(tab => tab.id === currentActiveId && tab.position === 'right')
        : false)

    if (!hasCurrentActive) {
      const savedActiveKey = savedLayout?.activeTabId.right
      const savedActiveId = savedActiveKey ? (sessionByStorageKey.get(savedActiveKey)?.id ?? savedActiveKey) : null
      const hasSavedActive = savedActiveId
        ? this.state.panelTabs.some(tab => tab.id === savedActiveId && tab.position === 'right')
        : false

      this.state.activeTabId.right = hasSavedActive
        ? savedActiveId
        : (this.getTabsForPosition('right')[0]?.id ?? null)
    }

    this.notify()
  },

  addTerminalTab(tab, openPanel = true, position = 'right') {
    if (tab.scopeKey) {
      this.currentTerminalLayoutKey = tab.scopeKey
      this.state.panelTabs = this.state.panelTabs.filter(
        existing => existing.type !== 'terminal' || existing.scopeKey === tab.scopeKey,
      )
      const activeId = this.state.activeTabId.right
      if (
        activeId &&
        !this.state.panelTabs.some(existing => existing.id === activeId && existing.position === 'right')
      ) {
        this.state.activeTabId.right = this.getTabsForPosition('right')[0]?.id ?? null
      }
    }

    const existing = this.findTerminalTab(tab.id, tab.scopeKey)
    if (existing) {
      Object.assign(existing, buildTerminalPanelTab(tab, existing.position, existing))
      this.state.activeTabId[existing.position] = existing.id
      if (openPanel) {
        this.setPanelOpen(existing.position, true)
      }
      this.notify()
      return
    }

    this.addTab(buildTerminalPanelTab(tab, position), openPanel)
  },

  removeTerminalTab(id, scopeKey) {
    const tab = this.findTerminalTab(id, scopeKey)
    if (tab) this.removeTab(tab.id)
  },

  setActiveTerminal(id, scopeKey) {
    const tab = this.findTerminalTab(id, scopeKey)
    if (tab) this.setActiveTab(tab.position, tab.id)
  },

  updateTerminalTab(id, updates, scopeKey) {
    const tab = this.findTerminalTab(id, scopeKey)
    if (!tab) return
    Object.assign(tab, updates)
    this.notify()
  },

  updateTerminalShellTitle(id, shellTitle, manualMode, scopeKey) {
    const tab = this.findTerminalTab(id, scopeKey)
    if (!tab) return
    tab.shellTitle = shellTitle
    if (!manualMode) {
      tab.title = shellTitle
    }
    this.notify()
  },

  updateTerminalCustomTitle(id, customTitle, scopeKey) {
    const tab = this.findTerminalTab(id, scopeKey)
    if (!tab) return
    tab.customTitle = customTitle
    tab.title = customTitle
    this.notify()
  },

  updateTerminalSnapshot(id, snapshot, scopeKey) {
    const tab = this.findTerminalTab(id, scopeKey)
    if (!tab) return
    if (
      tab.buffer === snapshot.buffer &&
      tab.scrollY === snapshot.scrollY &&
      tab.cursor === snapshot.cursor &&
      tab.rows === snapshot.rows &&
      tab.cols === snapshot.cols
    ) {
      return
    }
    tab.buffer = snapshot.buffer
    tab.scrollY = snapshot.scrollY
    tab.cursor = snapshot.cursor
    tab.rows = snapshot.rows
    tab.cols = snapshot.cols
    this.notify()
  },

  syncTerminalTitleMode(manualMode) {
    let changed = false
    for (const tab of this.state.panelTabs) {
      if (tab.type !== 'terminal') continue
      const nextTitle = manualMode ? getResolvedTerminalTitle(tab) : (tab.shellTitle ?? tab.title ?? 'Terminal')
      if (tab.title !== nextTitle) {
        tab.title = nextTitle
        changed = true
      }
    }
    if (changed) {
      this.notify()
    }
  },

  reorderTerminalTabs(draggedId, targetId) {
    this.reorderTabs('right', draggedId, targetId)
  },

  getTerminalTabs(position = 'right') {
    return this.getTabsForPosition(position)
      .filter(t => t.type === 'terminal')
      .map(t => ({
        id: t.ptyId ?? t.id,
        title: t.title ?? 'Terminal',
        status: t.status ?? 'connecting',
        scopeKey: t.scopeKey,
      }))
  },

  // 获取当前活动的终端 ID
  get activeTerminalId() {
    const activeTab = this.getActiveTab('right')
    if (activeTab?.type === 'terminal') {
      return activeTab.ptyId ?? activeTab.id
    }
    return null
  },
}