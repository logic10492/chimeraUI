import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LayoutStore } from './layoutStore'

const STORAGE_KEY_PANEL_LAYOUT = 'opencode-panel-layout'
const STORAGE_KEY_TERMINAL_LAYOUT = 'opencode-terminal-layout'
const SCOPE_A = '["server-a","workspace","workspace-a"]'
const SCOPE_B = '["server-b","workspace","workspace-b"]'
const terminalStorageKey = (scopeKey: string, ptyId: string) => `${scopeKey}\u0000${ptyId}`

describe('LayoutStore panel and terminal layout', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('persists global panel layout without persisting terminal tabs', () => {
    const store = new LayoutStore()

    store.addMcpTab('right')
    store.addGraphTab('right')
    store.addTerminalTab({ id: 'term-1', title: 'Terminal 1', status: 'connected' }, true, 'right')
    store.openRightPanel('changes')

    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY_PANEL_LAYOUT) ?? 'null')

    expect(persisted).toMatchObject({
      version: 1,
      rightPanelOpen: true,
    })
    expect(persisted.bottomPanelOpen).toBeUndefined()
    expect(persisted.panelTabs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'files', type: 'files', position: 'right' }),
        expect.objectContaining({ id: 'changes', type: 'changes', position: 'right' }),
        expect.objectContaining({ id: 'mcp', type: 'mcp', position: 'right' }),
        expect.objectContaining({ id: 'graph', type: 'graph', position: 'right' }),
      ]),
    )
    expect(persisted.panelTabs.some((tab: { id: string }) => tab.id === 'term-1')).toBe(false)

    const restored = new LayoutStore().getState()
    expect(restored.rightPanelOpen).toBe(true)
    expect(restored.panelTabs.some(tab => tab.id === 'mcp' && tab.position === 'right')).toBe(true)
    expect(restored.panelTabs.some(tab => tab.id === 'term-1')).toBe(false)
  })

  it('persists one graph tab instead of duplicating it', () => {
    const store = new LayoutStore()

    expect(store.addGraphTab('right')).toBe('graph')
    expect(store.addGraphTab('right')).toBe('graph')

    const graphTabs = store.getState().panelTabs.filter(tab => tab.type === 'graph')
    expect(graphTabs).toEqual([expect.objectContaining({ id: 'graph', position: 'right' })])
    expect(store.getState().activeTabId.right).toBe('graph')

    const restored = new LayoutStore().getState()
    expect(restored.panelTabs.filter(tab => tab.type === 'graph')).toEqual([
      expect.objectContaining({ id: 'graph', position: 'right' }),
    ])
  })

  it('re-adding Graph activates it and reopens a collapsed panel without duplication', () => {
    const store = new LayoutStore()

    store.addGraphTab('right')
    store.addStatusTab('right')
    store.closeRightPanel()

    expect(store.addGraphTab('right')).toBe('graph')

    const state = store.getState()
    expect(state.panelTabs.filter(tab => tab.type === 'graph')).toEqual([
      expect.objectContaining({ id: 'graph', position: 'right' }),
    ])
    expect(state.activeTabId.right).toBe('graph')
    expect(state.rightPanelOpen).toBe(true)
  })

  it('persists one orchestrate tab instead of duplicating it', () => {
    const store = new LayoutStore()

    expect(store.addOrchestrateTab('right')).toBe('orchestrate')
    expect(store.addOrchestrateTab('right')).toBe('orchestrate')

    const orchestrateTabs = store.getState().panelTabs.filter(tab => tab.type === 'orchestrate')
    expect(orchestrateTabs).toEqual([expect.objectContaining({ id: 'orchestrate', position: 'right' })])
    expect(store.getState().activeTabId.right).toBe('orchestrate')

    const restored = new LayoutStore().getState()
    expect(restored.panelTabs.filter(tab => tab.type === 'orchestrate')).toEqual([
      expect.objectContaining({ id: 'orchestrate', position: 'right' }),
    ])
  })

  it('adds a singleton question tab, activates it, and restores it', () => {
    const store = new LayoutStore()

    expect(store.addQuestionTab('right')).toBe('question')
    store.addStatusTab('right')
    expect(store.addQuestionTab('right')).toBe('question')

    const state = store.getState()
    expect(state.panelTabs.filter(tab => tab.type === 'question')).toEqual([
      expect.objectContaining({ id: 'question', position: 'right' }),
    ])
    expect(state.activeTabId.right).toBe('question')
    expect(state.rightPanelOpen).toBe(true)

    const restored = new LayoutStore().getState()
    expect(restored.panelTabs.filter(tab => tab.type === 'question')).toEqual([
      expect.objectContaining({ id: 'question', position: 'right' }),
    ])
  })

  it('migrates legacy bottom tabs onto the right panel and keeps orchestrate tabs', () => {
    localStorage.setItem('opencode-bottom-panel-height', '300')
    localStorage.setItem(
      STORAGE_KEY_PANEL_LAYOUT,
      JSON.stringify({
        version: 1,
        panelTabs: [
          { id: 'status', type: 'status', position: 'right' },
          { id: 'orchestrate', type: 'orchestrate', position: 'right' },
          { id: 'mcp', type: 'mcp', position: 'bottom' },
          { id: 'files', type: 'files', position: 'right' },
          { id: 'files', type: 'files', position: 'bottom' },
        ],
        activeTabId: { right: 'orchestrate', bottom: 'ghost' },
        rightPanelOpen: true,
        bottomPanelOpen: true,
      }),
    )

    const state = new LayoutStore().getState()
    expect(state.panelTabs.every(tab => tab.position === 'right')).toBe(true)
    expect(state.panelTabs.filter(tab => tab.id === 'files')).toHaveLength(1)
    expect(state.panelTabs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'mcp', position: 'right' }),
        expect.objectContaining({ id: 'orchestrate', position: 'right' }),
      ]),
    )
    expect(state.activeTabId.right).toBe('orchestrate')
    expect(state.rightPanelOpen).toBe(true)
  })

  it('does not let automatic status focus steal the right panel from an orchestrate tab', () => {
    const store = new LayoutStore()

    store.addOrchestrateTab('right')

    expect(store.openStatusPanel({ automatic: true })).toBe(false)
    expect(store.getActiveTab('right')?.type).toBe('orchestrate')
    expect(store.getState().activeTabId.right).toBe('orchestrate')

    // Explicit user action still switches to status.
    expect(store.openStatusPanel()).toBe(true)
    expect(store.getActiveTab('right')?.type).toBe('status')
  })

  it('keeps the right panel open when syncing a directory with no terminal sessions', () => {
    const store = new LayoutStore()

    store.openRightPanel('files')
    store.syncTerminalSessions('dir-a', [])

    expect(store.getState().rightPanelOpen).toBe(true)
    expect(store.getTerminalTabs('right')).toEqual([])
  })

  it('restores terminal tabs for each directory when switching between projects', () => {
    const store = new LayoutStore()

    store.syncTerminalSessions('dir-a', [
      { id: 'term-a1', title: 'A1', status: 'connected' },
      { id: 'term-a2', title: 'A2', status: 'connected' },
    ])

    store.syncTerminalSessions('dir-b', [{ id: 'term-b1', title: 'B1', status: 'connected' }])
    store.syncTerminalSessions('dir-a', [
      { id: 'term-a1', title: 'A1', status: 'connected' },
      { id: 'term-a2', title: 'A2', status: 'connected' },
    ])

    expect(store.getTerminalTabs('right').map(tab => tab.id)).toEqual(['term-a1', 'term-a2'])
  })

  it('migrates legacy bottom terminal order onto the right panel', () => {
    localStorage.setItem(
      STORAGE_KEY_TERMINAL_LAYOUT,
      JSON.stringify({
        version: 1,
        directories: {
          'dir-a': {
            order: { bottom: ['term-a1'], right: [] },
            activeTabId: { bottom: 'term-a1', right: null },
          },
        },
      }),
    )

    const store = new LayoutStore()
    store.syncTerminalSessions('dir-a', [{ id: 'term-a1', title: 'A1', status: 'connected' }])

    const terminal = store.getState().panelTabs.find(tab => tab.id === 'term-a1')
    expect(terminal).toMatchObject({ position: 'right' })
    expect(store.getTerminalTabs('right').map(tab => tab.id)).toEqual(['term-a1'])
    // Legacy bottom ordering is prepended during migration.
    expect(store.getState().panelTabs[0]?.id).toBe('term-a1')
  })

  it('removes project terminal tabs when syncing global terminal sessions', () => {
    const store = new LayoutStore()

    store.syncTerminalSessions('dir-a', [{ id: 'term-a1', title: 'A1', status: 'connected' }])
    store.syncTerminalSessions(undefined, [])

    expect(store.getTerminalTabs('right')).toEqual([])
    expect(store.getState().panelTabs.some(tab => tab.id === 'term-a1')).toBe(false)
  })

  it('does not notify when a terminal snapshot is unchanged', () => {
    const store = new LayoutStore()
    store.syncTerminalSessions('dir-a', [{ id: 'term-a1', title: 'A1', status: 'connected' }])
    const snapshot = { buffer: 'pwd\r\n/workspace\r\n', scrollY: 2, cursor: 18, rows: 24, cols: 80 }

    store.updateTerminalSnapshot('term-a1', snapshot)
    let notifications = 0
    const unsubscribe = store.subscribe(() => {
      notifications += 1
    })

    store.updateTerminalSnapshot('term-a1', snapshot)

    unsubscribe()
    expect(notifications).toBe(0)
  })

  it('falls back to status when a stale terminal active id disappears after sync', () => {
    const store = new LayoutStore()

    store.syncTerminalSessions('dir-a', [{ id: 'term-a1', title: 'A1', status: 'connected' }])
    store.setActiveTab('right', 'term-a1')

    store.syncTerminalSessions('dir-b', [])

    expect(store.getState().activeTabId.right).toBe('status')
  })

  it('persists terminal snapshots and restores them on the next sync', () => {
    const store = new LayoutStore()

    store.syncTerminalSessions('dir-a', [{ id: 'term-a1', title: 'A1', status: 'connected' }])
    store.updateTerminalSnapshot('term-a1', {
      buffer: 'pwd\r\n/workspace\r\n',
      scrollY: 2,
      cursor: 18,
      rows: 24,
      cols: 80,
    })

    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY_TERMINAL_LAYOUT) ?? 'null')
    expect(persisted.directories['dir-a'].sessions['term-a1']).toMatchObject({
      buffer: 'pwd\r\n/workspace\r\n',
      scrollY: 2,
      cursor: 18,
      rows: 24,
      cols: 80,
    })

    const restored = new LayoutStore()
    restored.syncTerminalSessions('dir-a', [{ id: 'term-a1', title: 'A1', status: 'connected' }])

    expect(restored.getState().panelTabs.find(tab => tab.id === 'term-a1')).toMatchObject({
      buffer: 'pwd\r\n/workspace\r\n',
      scrollY: 2,
      cursor: 18,
      rows: 24,
      cols: 80,
    })
  })

  it('isolates terminal layout and snapshots when PTY IDs collide across scopes', () => {
    const store = new LayoutStore()
    const snapshotA = { buffer: 'scope-a', scrollY: 1, cursor: 7, rows: 24, cols: 80 }
    const snapshotB = { buffer: 'scope-b', scrollY: 2, cursor: 8, rows: 30, cols: 100 }

    store.syncTerminalSessions('/same', [{ id: 'shared', scopeKey: SCOPE_A, title: 'A', status: 'connected' }], SCOPE_A)
    store.updateTerminalSnapshot('shared', snapshotA, SCOPE_A)

    store.syncTerminalSessions('/same', [{ id: 'shared', scopeKey: SCOPE_B, title: 'B', status: 'connected' }], SCOPE_B)
    expect(store.getTerminalTabs('right')).toEqual([expect.objectContaining({ id: 'shared', scopeKey: SCOPE_B })])
    expect(store.getState().panelTabs.find(tab => tab.type === 'terminal')?.buffer).toBeUndefined()

    store.updateTerminalSnapshot('shared', snapshotA, SCOPE_A)
    expect(store.getState().panelTabs.find(tab => tab.type === 'terminal')?.buffer).toBeUndefined()
    store.updateTerminalSnapshot('shared', snapshotB, SCOPE_B)

    store.syncTerminalSessions('/same', [{ id: 'shared', scopeKey: SCOPE_A, title: 'A', status: 'connected' }], SCOPE_A)
    expect(store.getTerminalTabs('right')).toEqual([expect.objectContaining({ id: 'shared', scopeKey: SCOPE_A })])
    expect(store.getState().panelTabs.find(tab => tab.type === 'terminal')).toMatchObject(snapshotA)

    store.syncTerminalSessions('/same', [{ id: 'shared', scopeKey: SCOPE_B, title: 'B', status: 'connected' }], SCOPE_B)
    expect(store.getState().panelTabs.find(tab => tab.type === 'terminal')).toMatchObject(snapshotB)

    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY_TERMINAL_LAYOUT) ?? 'null')
    expect(persisted.directories[SCOPE_A].sessions[terminalStorageKey(SCOPE_A, 'shared')]).toMatchObject(snapshotA)
    expect(persisted.directories[SCOPE_B].sessions[terminalStorageKey(SCOPE_B, 'shared')]).toMatchObject(snapshotB)
  })

  it('replaces a colliding PTY from another scope without retaining transient state', () => {
    const store = new LayoutStore()

    store.addTerminalTab({ id: 'shared', scopeKey: SCOPE_A, title: 'A', status: 'connected' })
    store.updateTerminalSnapshot('shared', { buffer: 'scope-a', scrollY: 1, cursor: 7, rows: 24, cols: 80 }, SCOPE_A)
    store.updateTerminalCustomTitle('shared', 'Renamed A', SCOPE_A)

    store.addTerminalTab({ id: 'shared', scopeKey: SCOPE_B, title: 'B', status: 'connecting' })

    const terminals = store.getState().panelTabs.filter(tab => tab.type === 'terminal')
    expect(terminals).toHaveLength(1)
    expect(terminals[0]).toMatchObject({
      id: 'shared',
      ptyId: 'shared',
      scopeKey: SCOPE_B,
      title: 'B',
      status: 'connecting',
    })
    expect(terminals[0].buffer).toBeUndefined()
    expect(terminals[0].customTitle).toBeUndefined()
  })

  it('persists terminal clipboard interaction preferences', () => {
    const store = new LayoutStore()

    store.setTerminalCopyOnSelect(true)
    store.setTerminalRightClickPaste(true)

    expect(localStorage.getItem('opencode-terminal-copy-on-select')).toBe('true')
    expect(localStorage.getItem('opencode-terminal-right-click-paste')).toBe('true')

    const restored = new LayoutStore().getState()
    expect(restored.terminalCopyOnSelect).toBe(true)
    expect(restored.terminalRightClickPaste).toBe(true)
  })

  it('auto-expands right panel width when a file is open and restores narrow width when closed', () => {
    const store = new LayoutStore()
    store.setRightPanelWidth(420)
    store.setRightPanelExpandedWidth(860)

    expect(store.isRightPanelExpanded).toBe(false)
    expect(store.effectiveRightPanelWidth).toBe(420)

    // Opening a file switches active tab to files and triggers expanded width
    store.openFilePreview({ path: 'src/App.tsx', name: 'App.tsx' }, 'right', { preview: true })
    expect(store.isRightPanelExpanded).toBe(true)
    expect(store.effectiveRightPanelWidth).toBe(860)

    // Resizing while expanded updates expanded width without overwriting narrow width
    store.setActiveRightPanelWidth(920)
    expect(store.getState().rightPanelExpandedWidth).toBe(920)
    expect(store.getState().rightPanelWidth).toBe(420)

    // Switching to status restores narrow width; switching back to files re-expands
    store.setActiveTab('right', 'status')
    expect(store.isRightPanelExpanded).toBe(false)
    expect(store.effectiveRightPanelWidth).toBe(420)

    store.setActiveTab('right', 'files')
    expect(store.isRightPanelExpanded).toBe(true)
    expect(store.effectiveRightPanelWidth).toBe(920)

    // Closing the last file automatically restores narrow width
    store.closeFilePreview('files', 'src/App.tsx')
    expect(store.isRightPanelExpanded).toBe(false)
    expect(store.effectiveRightPanelWidth).toBe(420)
  })

  it('reuses a single unpinned preview tab on single-click and pins on pinFilePreview', () => {
    const store = new LayoutStore()

    store.openFilePreview({ path: 'src/a.ts', name: 'a.ts' }, 'right', { preview: true })
    store.openFilePreview({ path: 'src/b.ts', name: 'b.ts' }, 'right', { preview: true })

    let filesTab = store.getTargetFilesTab('right')
    expect(filesTab?.previewFiles?.map(f => ({ path: f.path, pinned: f.pinned }))).toEqual([
      { path: 'src/b.ts', pinned: false },
    ])

    // Pin b.ts, then preview c.ts -> b.ts stays and c.ts opens as the new preview slot
    store.pinFilePreview('files', 'src/b.ts')
    store.openFilePreview({ path: 'src/c.ts', name: 'c.ts' }, 'right', { preview: true })

    filesTab = store.getTargetFilesTab('right')
    expect(filesTab?.previewFiles?.map(f => ({ path: f.path, pinned: f.pinned }))).toEqual([
      { path: 'src/b.ts', pinned: true },
      { path: 'src/c.ts', pinned: false },
    ])
  })
})