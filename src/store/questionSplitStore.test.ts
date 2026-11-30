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

import { questionSplitStore, QUESTION_SPLIT_DEFAULT_WIDTH, QUESTION_SPLIT_MIN_WIDTH } from './questionSplitStore'
import type { QuestionTab } from './questionSplitStore'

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

describe('questionSplitStore', () => {
  beforeEach(() => {
    localStorage.clear()
    questionSplitStore.reset()
  })

  it('adds a tab and opens the split', () => {
    questionSplitStore.addTab(makeTab())

    const snapshot = questionSplitStore.getSnapshot()
    expect(snapshot.open).toBe(true)
    expect(snapshot.tabs).toHaveLength(1)
    expect(snapshot.activeSessionId).toBe('ses_q1')
  })

  it('closing a tab hides it without dropping the session or count', () => {
    questionSplitStore.addTab(makeTab())
    questionSplitStore.closeTab('ses_q1')

    const snapshot = questionSplitStore.getSnapshot()
    expect(snapshot.tabs).toHaveLength(1)
    expect(snapshot.closedSessionIds).toEqual(['ses_q1'])
    expect(questionSplitStore.getVisibleTabs()).toHaveLength(0)
    expect(questionSplitStore.getTabsForParent('ses_parent')).toHaveLength(1)
  })

  it('toggle restores every closed tab', () => {
    questionSplitStore.addTab(makeTab({ sessionId: 'ses_q1' }))
    questionSplitStore.addTab(makeTab({ sessionId: 'ses_q2' }))
    questionSplitStore.closeTab('ses_q1')
    questionSplitStore.closeTab('ses_q2')
    expect(questionSplitStore.getVisibleTabs()).toHaveLength(0)

    questionSplitStore.closeSplit()
    questionSplitStore.toggleSplit()

    const snapshot = questionSplitStore.getSnapshot()
    expect(snapshot.open).toBe(true)
    expect(snapshot.closedSessionIds).toEqual([])
    expect(questionSplitStore.getVisibleTabs()).toHaveLength(2)
    expect(snapshot.activeSessionId).toBe('ses_q1')
  })

  it('removeTab drops the tab entirely', () => {
    questionSplitStore.addTab(makeTab())
    questionSplitStore.removeTab('ses_q1')

    const snapshot = questionSplitStore.getSnapshot()
    expect(snapshot.tabs).toHaveLength(0)
    expect(snapshot.activeSessionId).toBeNull()
  })

  it('clamps width to the supported range', () => {
    questionSplitStore.setWidth(10)
    expect(questionSplitStore.getSnapshot().width).toBe(QUESTION_SPLIT_MIN_WIDTH)

    questionSplitStore.setWidth(9999)
    expect(questionSplitStore.getSnapshot().width).toBe(640)
  })

  it('persists per-server and reloads on server switch', () => {
    questionSplitStore.addTab(makeTab())
    questionSplitStore.setWidth(420)

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    expect(stored.version).toBe(1)
    expect(stored.serverID).toBe('local')
    expect(stored.tabs).toHaveLength(1)
    expect(stored.width).toBe(420)

    questionSplitStore.activateServer('other-server')
    expect(questionSplitStore.getSnapshot().tabs).toHaveLength(0)
    expect(questionSplitStore.getSnapshot().width).toBe(QUESTION_SPLIT_DEFAULT_WIDTH)

    questionSplitStore.activateServer('local')
    expect(questionSplitStore.getSnapshot().tabs).toHaveLength(1)
    expect(questionSplitStore.getSnapshot().width).toBe(420)
  })

  it('ignores invalid persisted snapshots', () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ version: 1, serverID: 'local', open: true, tabs: [{ bad: true }], closedSessionIds: [] }),
    )

    questionSplitStore.activateServer('local2')
    questionSplitStore.activateServer('local')

    expect(questionSplitStore.getSnapshot().tabs).toHaveLength(0)
  })
})