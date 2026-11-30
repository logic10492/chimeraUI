import { beforeEach, describe, expect, it, vi } from 'vitest'

import { clearSingleFlight } from './singleFlight'

const {
  activeApiScopeMock,
  apiScopeQueryMock,
  getSDKClientMock,
  forkMock,
  listMock,
  rememberSessionApiScopeMock,
  rememberSessionApiScopesMock,
  resolveApiScopeMock,
  resolveSessionApiScopeMock,
  updateMock,
} = vi.hoisted(() => ({
  activeApiScopeMock: vi.fn(),
  apiScopeQueryMock: vi.fn((scope: { directory?: string; workspace?: string }) =>
    scope.workspace ? { workspace: scope.workspace } : { directory: scope.directory },
  ),
  getSDKClientMock: vi.fn(),
  forkMock: vi.fn(),
  listMock: vi.fn(),
  rememberSessionApiScopeMock: vi.fn(),
  rememberSessionApiScopesMock: vi.fn(),
  resolveApiScopeMock: vi.fn((scope: unknown) => scope),
  resolveSessionApiScopeMock: vi.fn(),
  updateMock: vi.fn(),
}))

vi.mock('./sdk', () => ({
  getSDKClient: getSDKClientMock,
  unwrap: <T>(result: { data?: T; error?: unknown }) => {
    if (result.error) throw result.error
    return result.data as T
  },
}))

vi.mock('./scope', () => ({
  activeApiScope: activeApiScopeMock,
  apiScopeQuery: apiScopeQueryMock,
  rememberSessionApiScope: rememberSessionApiScopeMock,
  rememberSessionApiScopes: rememberSessionApiScopesMock,
  resolveApiScope: resolveApiScopeMock,
  resolveSessionApiScope: resolveSessionApiScopeMock,
}))

import { forkSession, getSessions, getSessionsPage, listQuestionSessions, updateSession } from './session'

describe('session ApiScope routing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearSingleFlight()
    getSDKClientMock.mockReturnValue({ session: { fork: forkMock, list: listMock, update: updateMock } })
  })

  it('routes remote workspace lists with workspace ID instead of directory', async () => {
    const scope = { serverID: 'server-a', workspace: 'workspace-a' }
    const sessions = [{ id: 'session-1', title: 'Session', directory: '/remote', workspaceID: 'workspace-a' }]
    activeApiScopeMock.mockReturnValue(scope)
    listMock.mockResolvedValue({ data: sessions })

    await expect(getSessions({ workspace: 'workspace-a', roots: true })).resolves.toBe(sessions)

    expect(activeApiScopeMock).toHaveBeenCalledWith(undefined, 'workspace-a')
    expect(getSDKClientMock).toHaveBeenCalledWith(scope)
    expect(listMock).toHaveBeenCalledWith({ workspace: 'workspace-a', roots: true })
    expect(rememberSessionApiScopesMock).toHaveBeenCalledWith(sessions, scope)
  })

  it('passes archived selection through the generated session list contract', async () => {
    const scope = { serverID: 'server-a', directory: '/remote' }
    activeApiScopeMock.mockReturnValue(scope)
    listMock.mockResolvedValue({ data: [] })

    await getSessions({ directory: '/remote', roots: true, archived: true })

    expect(listMock).toHaveBeenCalledWith({ directory: '/remote', roots: true, archived: true })
  })

  it('returns the opaque next cursor for fixed-size session pages', async () => {
    const scope = { serverID: 'server-a', directory: '/remote' }
    const sessions = [{ id: 'session-1', title: 'Session', directory: '/remote' }]
    activeApiScopeMock.mockReturnValue(scope)
    listMock.mockResolvedValue({
      data: sessions,
      response: { headers: new Headers({ 'x-next-cursor': 'cursor-2' }) },
    })

    await expect(
      getSessionsPage({ directory: '/remote', roots: true, limit: 20, cursor: 'cursor-1' }),
    ).resolves.toEqual({ items: sessions, nextCursor: 'cursor-2' })
    expect(listMock).toHaveBeenCalledWith({
      directory: '/remote',
      roots: true,
      limit: 20,
      cursor: 'cursor-1',
    })
  })

  it('shares one in-flight page request between concurrent subscribers', async () => {
    const scope = { serverID: 'server-a', directory: '/remote' }
    const sessions = [{ id: 'session-1', title: 'Session', directory: '/remote' }]
    activeApiScopeMock.mockReturnValue(scope)
    let resolveList!: (value: unknown) => void
    listMock.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveList = resolve
        }),
    )

    const first = getSessionsPage({ directory: '/remote', roots: true, limit: 20 })
    const second = getSessionsPage({ directory: '/remote', roots: true, limit: 20 })

    // 同目录同参数的并发订阅者共享同一次 SDK 调用（W2① 按目录单飞）
    expect(listMock).toHaveBeenCalledTimes(1)

    resolveList({ data: sessions, response: { headers: new Headers({ 'x-next-cursor': 'cursor-9' }) } })

    await expect(first).resolves.toEqual({ items: sessions, nextCursor: 'cursor-9' })
    await expect(second).resolves.toEqual({ items: sessions, nextCursor: 'cursor-9' })
  })

  it('does not share in-flight page requests with different query params', async () => {
    // scope 解析跟随 directory，和真实 activeApiScope 行为一致
    activeApiScopeMock.mockImplementation((directory?: string) => ({ serverID: 'server-a', directory }))
    listMock.mockResolvedValue({ data: [] })

    await Promise.all([
      getSessionsPage({ directory: '/remote', roots: true, limit: 20 }),
      getSessionsPage({ directory: '/remote', roots: true, limit: 5 }),
      getSessionsPage({ directory: '/other', roots: true, limit: 20 }),
    ])

    expect(listMock).toHaveBeenCalledTimes(3)
  })

  it('sends null explicitly when restoring a session', async () => {
    const scope = { serverID: 'server-a', directory: '/remote' }
    const session = { id: 'session-1', title: 'Restored', directory: '/remote' }
    resolveSessionApiScopeMock.mockReturnValue(scope)
    updateMock.mockResolvedValue({ data: session })

    await updateSession('session-1', { time: { archived: null } }, '/remote')

    expect(updateMock).toHaveBeenCalledWith({
      sessionID: 'session-1',
      directory: '/remote',
      time: { archived: null },
    })
  })

  it('uses target session metadata for mutations instead of the caller directory', async () => {
    const scope = { serverID: 'server-a', workspace: 'workspace-a' }
    const session = { id: 'session-1', title: 'Renamed', directory: '/remote', workspaceID: 'workspace-a' }
    resolveSessionApiScopeMock.mockReturnValue(scope)
    updateMock.mockResolvedValue({ data: session })

    await expect(updateSession('session-1', { title: 'Renamed' }, '/current-page')).resolves.toBe(session)

    expect(resolveSessionApiScopeMock).toHaveBeenCalledWith('session-1', '/current-page')
    expect(getSDKClientMock).toHaveBeenCalledWith(scope)
    expect(updateMock).toHaveBeenCalledWith({
      sessionID: 'session-1',
      workspace: 'workspace-a',
      title: 'Renamed',
    })
    expect(rememberSessionApiScopeMock).toHaveBeenCalledWith(session, scope)
  })
})

describe('question session api', () => {
  const scope = { serverID: 'server-a', directory: '/remote' }

  beforeEach(() => {
    vi.clearAllMocks()
    clearSingleFlight()
    resolveSessionApiScopeMock.mockReturnValue(scope)
    getSDKClientMock.mockReturnValue({ session: { fork: forkMock, list: listMock, update: updateMock } })
  })

  it('lists question sessions by parent with the kind filter', async () => {
    const questions = [
      { id: 'question-1', title: 'Question', directory: '/remote', parentID: 'parent-1', kind: 'question' },
    ]
    listMock.mockResolvedValue({ data: questions })

    await expect(listQuestionSessions('parent-1', '/remote')).resolves.toBe(questions)

    expect(resolveSessionApiScopeMock).toHaveBeenCalledWith('parent-1', '/remote')
    expect(listMock).toHaveBeenCalledWith({
      directory: '/remote',
      kind: 'question',
      parentID: 'parent-1',
    })
    expect(rememberSessionApiScopesMock).toHaveBeenCalledWith(questions, scope)
  })

  it('passes the optional fork body through while keeping the positional messageID contract', async () => {
    const forked = { id: 'fork-1', title: 'Fork', directory: '/remote' }
    forkMock.mockResolvedValue({ data: forked })

    await forkSession('session-1', 'message-1', '/remote', {
      parentID: 'parent-1',
      kind: 'question',
      title: 'Question fork',
      inclusive: true,
    })

    expect(forkMock).toHaveBeenCalledWith({
      sessionID: 'session-1',
      directory: '/remote',
      parentID: 'parent-1',
      kind: 'question',
      title: 'Question fork',
      inclusive: true,
      messageID: 'message-1',
    })
  })

  it('keeps legacy fork calls working without a fork body', async () => {
    const forked = { id: 'fork-1', title: 'Fork', directory: '/remote' }
    forkMock.mockResolvedValue({ data: forked })

    await forkSession('session-1', 'message-1', '/remote')

    expect(forkMock).toHaveBeenCalledWith({
      sessionID: 'session-1',
      directory: '/remote',
      messageID: 'message-1',
    })
  })
})
