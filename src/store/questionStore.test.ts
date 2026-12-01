import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./serverStore', () => ({
  serverStore: {
    getActiveServerId: () => 'local',
    onServerChange: () => () => {},
  },
}))

vi.mock('./notificationStore', () => ({
  notificationStore: { pushTransient: vi.fn() },
}))

import { questionStore } from './questionStore'
import type { QuestionTab } from './questionStore'

const STORAGE_KEY = 'chimera:question-split:v1:local'

function makeTab(overrides: Partial<QuestionTab> = {}): QuestionTab {
  return {
    sessionId: 'ses_q1',
    parentSessionId: 'ses_parent',
    anchorMessageId: 'msg_anchor',
    quoteText: '引用文本',
    title: '疑问：引用文本',
    sessionCreatedAt: 1000,
    ...overrides,
  }
}

describe('questionStore', () => {
  beforeEach(() => {
    localStorage.clear()
    questionStore.reset()
  })

  it('adds a tab and activates it', () => {
    questionStore.addTab(makeTab())

    const snapshot = questionStore.getSnapshot()
    expect(snapshot.tabs).toHaveLength(1)
    expect(snapshot.activeSessionId).toBe('ses_q1')
  })

  it('closing a tab hides it without dropping the session', () => {
    questionStore.addTab(makeTab())
    questionStore.closeTab('ses_q1')

    const snapshot = questionStore.getSnapshot()
    expect(snapshot.tabs).toHaveLength(1)
    expect(snapshot.closedSessionIds).toEqual(['ses_q1'])
    expect(questionStore.getVisibleTabs()).toHaveLength(0)
    expect(questionStore.getTabsForParent('ses_parent')).toHaveLength(1)
  })

  it('setActive restores a closed tab', () => {
    questionStore.addTab(makeTab({ sessionId: 'ses_q1' }))
    questionStore.addTab(makeTab({ sessionId: 'ses_q2' }))
    questionStore.closeTab('ses_q1')
    expect(questionStore.getVisibleTabs()).toHaveLength(1)

    questionStore.setActive('ses_q1')

    const snapshot = questionStore.getSnapshot()
    expect(snapshot.activeSessionId).toBe('ses_q1')
    expect(snapshot.closedSessionIds).toEqual([])
    expect(questionStore.getVisibleTabs()).toHaveLength(2)
  })

  it('removeTab drops the tab entirely', () => {
    questionStore.addTab(makeTab())
    questionStore.removeTab('ses_q1')

    const snapshot = questionStore.getSnapshot()
    expect(snapshot.tabs).toHaveLength(0)
    expect(snapshot.activeSessionId).toBeNull()
  })

  it('persists per-server and reloads on server switch', () => {
    questionStore.addTab(makeTab())

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    expect(stored.version).toBe(2)
    expect(stored.serverID).toBe('local')
    expect(stored.tabs).toHaveLength(1)
    expect(stored.open).toBeUndefined()
    expect(stored.width).toBeUndefined()

    questionStore.activateServer('other-server')
    expect(questionStore.getSnapshot().tabs).toHaveLength(0)

    questionStore.activateServer('local')
    expect(questionStore.getSnapshot().tabs).toHaveLength(1)
  })

  it('migrates a v1 snapshot that still carries open/width', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        version: 1,
        serverID: 'local',
        open: true,
        width: 420,
        tabs: [makeTab()],
        closedSessionIds: [],
        activeSessionId: 'ses_q1',
      }),
    )

    questionStore.activateServer('other-server')
    questionStore.activateServer('local')

    const snapshot = questionStore.getSnapshot()
    expect(snapshot.tabs).toHaveLength(1)
    expect(snapshot.activeSessionId).toBe('ses_q1')
  })

  it('ignores invalid persisted snapshots', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 2, serverID: 'local', tabs: [{ bad: true }], closedSessionIds: [] }),
    )

    questionStore.activateServer('local2')
    questionStore.activateServer('local')

    expect(questionStore.getSnapshot().tabs).toHaveLength(0)
  })
})
