import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiMessage, ApiMessageWithParts, ApiPart } from '../api/types'
import type { ToolPart } from '../types/message'
import { messageStore } from './messageStore'

function createAssistantMessage(id: string, sessionID = 'session-1'): ApiMessage {
  return {
    id,
    sessionID,
    role: 'assistant',
    parentID: 'user-1',
    modelID: 'model-1',
    providerID: 'provider-1',
    mode: 'chat',
    agent: 'build',
    path: {
      cwd: '/workspace',
      root: '/workspace',
    },
    cost: 0,
    tokens: {
      input: 0,
      output: 0,
      reasoning: 0,
      cache: { read: 0, write: 0 },
    },
    time: {
      created: 1,
      completed: 2,
    },
  }
}

function createTextPart(
  id: string,
  messageID: string,
  text: string,
  sessionID = 'session-1',
): ApiPart & { sessionID: string; messageID: string } {
  return {
    id,
    sessionID,
    messageID,
    type: 'text',
    text,
  }
}

function createMessageWithParts(id: string, text: string, sessionID = 'session-1'): ApiMessageWithParts {
  return {
    info: createAssistantMessage(id, sessionID),
    parts: [createTextPart(`part-${id}`, id, text, sessionID)],
  }
}

describe('messageStore', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    messageStore.clearAll()
  })

  it('replaces an optimistic user message when the real user part arrives', () => {
    messageStore.upsertLocalMessage({
      info: { id: 'optimistic_1', sessionID: 'session-1', role: 'user', time: { created: 1 } },
      parts: [{ id: 'local-text', type: 'text', text: 'hello', sessionID: 'session-1', messageID: 'optimistic_1' }],
      isStreaming: false,
    })

    messageStore.handleMessageUpdated({ ...createAssistantMessage('server-user'), role: 'user', time: { created: 2 } })
    messageStore.handlePartUpdated(createTextPart('server-text', 'server-user', 'hello'))

    const state = messageStore.getSessionState('session-1')
    expect(state?.messages).toHaveLength(1)
    expect(state?.messages[0].info.id).toBe('server-user')
    expect(state?.messages[0].parts[0]).toMatchObject({ id: 'server-text', text: 'hello' })
  })

  it('does not let runtime context steal an optimistic user message', () => {
    messageStore.upsertLocalMessage({
      info: { id: 'optimistic_1', sessionID: 'session-1', role: 'user', time: { created: 1 } },
      parts: [{ id: 'local-text', type: 'text', text: 'hello', sessionID: 'session-1', messageID: 'optimistic_1' }],
      isStreaming: false,
    })

    messageStore.handleMessageUpdated({
      ...createAssistantMessage('runtime-context'),
      role: 'user',
      time: { created: 2 },
    })
    messageStore.handlePartUpdated({
      ...createTextPart('runtime-part', 'runtime-context', '<system-reminder>context</system-reminder>'),
      synthetic: true,
    })

    expect(messageStore.getSessionState('session-1')?.messages[0].info.id).toBe('optimistic_1')

    messageStore.handleMessageUpdated({ ...createAssistantMessage('server-user'), role: 'user', time: { created: 3 } })
    messageStore.handlePartUpdated(createTextPart('server-text', 'server-user', 'hello'))

    const state = messageStore.getSessionState('session-1')
    expect(state?.messages.map(message => message.info.id)).toEqual(['runtime-context', 'server-user'])
    expect(state?.messages[0].parts[0]).toMatchObject({ id: 'runtime-part', synthetic: true })
    expect(state?.messages[1].parts[0]).toMatchObject({ id: 'server-text', text: 'hello' })
  })

  it('applies a part update when the message already exists', () => {
    messageStore.handleMessageUpdated(createAssistantMessage('message-1'))
    messageStore.handlePartUpdated(createTextPart('part-1', 'message-1', 'hello'))

    const state = messageStore.getSessionState('session-1')
    expect(state?.messages).toHaveLength(1)
    expect(state?.messages[0].parts).toHaveLength(1)
    expect(state?.messages[0].parts[0]).toMatchObject({ id: 'part-1', type: 'text', text: 'hello' })
  })

  it('silently drops a part update when the message does not exist yet', () => {
    // Part arrives before message — should be silently dropped (no pending queue)
    messageStore.handlePartUpdated(createTextPart('part-1', 'message-1', 'hello'))

    const state = messageStore.getSessionState('session-1')
    // session-1 doesn't exist because handlePartUpdated doesn't ensureSession
    expect(state).toBeUndefined()
  })

  it('marks cached sessions stale after reconnect and clears the flag after a fresh load', () => {
    messageStore.setMessages('session-1', [createMessageWithParts('message-1', 'hello')])

    expect(messageStore.isSessionStale('session-1')).toBe(false)

    messageStore.markAllSessionsStale()
    expect(messageStore.isSessionStale('session-1')).toBe(true)

    messageStore.setMessages('session-1', [createMessageWithParts('message-1', 'hello again')])
    expect(messageStore.isSessionStale('session-1')).toBe(false)
  })

  it('accepts exported message envelopes that use message instead of info', () => {
    messageStore.setMessages('session-1', [
      {
        message: createAssistantMessage('message-1'),
        parts: [createTextPart('part-message-1', 'message-1', 'hello')],
      } as unknown as ApiMessageWithParts,
    ])

    const state = messageStore.getSessionState('session-1')
    expect(state?.messages).toHaveLength(1)
    expect(state?.messages[0].info.id).toBe('message-1')
    expect(state?.messages[0].parts[0]).toMatchObject({ id: 'part-message-1', type: 'text', text: 'hello' })
  })

  it('truncates messages after revert point', () => {
    messageStore.setMessages('session-1', [
      createMessageWithParts('message-1', 'one'),
      createMessageWithParts('message-2', 'two'),
      createMessageWithParts('message-3', 'three'),
    ])
    messageStore.setRevertState('session-1', {
      messageId: 'message-2',
      history: [],
    })

    messageStore.truncateAfterRevert('session-1')

    const state = messageStore.getSessionState('session-1')
    expect(state?.messages).toHaveLength(1)
    expect(state?.messages[0].info.id).toBe('message-1')
    expect(state?.revertState).toBeNull()
  })

  it('removes a part from a message', () => {
    messageStore.setMessages('session-1', [createMessageWithParts('message-1', 'hello')])

    messageStore.handlePartRemoved({
      sessionID: 'session-1',
      messageID: 'message-1',
      partID: 'part-message-1',
    })

    const state = messageStore.getSessionState('session-1')
    expect(state?.messages[0].parts).toHaveLength(0)
  })

  it('deduplicates messages in prependMessages', () => {
    messageStore.setMessages('session-1', [createMessageWithParts('message-2', 'two')])

    messageStore.prependMessages(
      'session-1',
      [createMessageWithParts('message-1', 'one'), createMessageWithParts('message-2', 'duplicate')],
      true,
    )

    const state = messageStore.getSessionState('session-1')
    expect(state?.messages).toHaveLength(2)
    expect(state?.messages[0].info.id).toBe('message-1')
    expect(state?.messages[1].info.id).toBe('message-2')
  })

  it('creates a session when starting streaming', () => {
    messageStore.setStreaming('session-1', true)

    const state = messageStore.getSessionState('session-1')
    expect(state?.isStreaming).toBe(true)
    expect(state?.messages).toHaveLength(0)
    expect(state?.loadState).toBe('idle')
  })

  it('does not create a session when stopping streaming for a missing session', () => {
    messageStore.setStreaming('session-1', false)

    expect(messageStore.getSessionState('session-1')).toBeUndefined()
  })

  it('does not regress longer live part text when a shorter snapshot arrives while streaming', () => {
    messageStore.setMessages('session-1', [
      {
        info: {
          ...createAssistantMessage('message-1'),
          time: { created: 1 },
        },
        parts: [createTextPart('part-message-1', 'message-1', 'hello world')],
      },
    ])
    messageStore.setStreaming('session-1', true)
    const live = messageStore.getSessionState('session-1')?.messages[0]
    if (live) live.isStreaming = true

    messageStore.handlePartUpdated({
      ...createTextPart('part-message-1', 'message-1', 'hello'),
    })

    expect(messageStore.getSessionState('session-1')?.messages[0].parts[0]).toMatchObject({
      text: 'hello world',
    })
  })

  it('adopts a longer server snapshot when reloading messages', () => {
    messageStore.setMessages('session-1', [createMessageWithParts('message-1', 'hello')])
    messageStore.setStreaming('session-1', true)
    const live = messageStore.getSessionState('session-1')?.messages[0]
    if (live) live.isStreaming = true

    messageStore.setMessages('session-1', [createMessageWithParts('message-1', 'hello world')])

    expect(messageStore.getSessionState('session-1')?.messages[0].parts[0]).toMatchObject({
      text: 'hello world',
    })
  })

  it('keeps longer live text when setMessages receives a shorter server snapshot while streaming', () => {
    messageStore.setMessages('session-1', [
      {
        info: {
          ...createAssistantMessage('message-1'),
          time: { created: 1 },
        },
        parts: [createTextPart('part-message-1', 'message-1', 'hello world')],
      },
    ])
    messageStore.setStreaming('session-1', true)
    const live = messageStore.getSessionState('session-1')?.messages[0]
    if (live) live.isStreaming = true

    messageStore.setMessages('session-1', [
      {
        info: {
          ...createAssistantMessage('message-1'),
          time: { created: 1 },
        },
        parts: [createTextPart('part-message-1', 'message-1', 'hello')],
      },
    ])

    expect(messageStore.getSessionState('session-1')?.messages[0].parts[0]).toMatchObject({
      text: 'hello world',
    })
  })

  it('adopts completed server text even when local live text was longer', () => {
    messageStore.setMessages('session-1', [
      {
        info: {
          ...createAssistantMessage('message-1'),
          time: { created: 1 },
        },
        parts: [createTextPart('part-message-1', 'message-1', 'hello world extra')],
      },
    ])
    messageStore.setStreaming('session-1', true)
    const live = messageStore.getSessionState('session-1')?.messages[0]
    if (live) live.isStreaming = true

    // 定稿：completed 快照强制采用服务端，不再 preserve
    const completed = createMessageWithParts('message-1', 'hello world')
    if (completed.info.role === 'assistant') {
      completed.info.time = { created: 1, completed: 99 }
    }
    messageStore.setMessages('session-1', [completed])

    expect(messageStore.getSessionState('session-1')?.messages[0].parts[0]).toMatchObject({
      text: 'hello world',
    })
  })

  it('forces completed message part updates from the server', () => {
    const completed = createMessageWithParts('message-1', 'hello world extra')
    if (completed.info.role === 'assistant') {
      completed.info.time = { created: 1, completed: 10 }
    }
    messageStore.setMessages('session-1', [completed])

    messageStore.handlePartUpdated({
      ...createTextPart('part-message-1', 'message-1', 'hello world'),
    })

    expect(messageStore.getSessionState('session-1')?.messages[0].parts[0]).toMatchObject({
      text: 'hello world',
    })
  })

  it('flushes mutable part deltas for multiple sessions in the same frame', () => {
    const rafCallbacks: Array<(time: number) => void> = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      rafCallbacks.push(cb as (time: number) => void)
      return 1
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined)

    messageStore.setMessages('session-1', [createMessageWithParts('message-1', 'hello')])
    messageStore.setMessages('session-2', [createMessageWithParts('message-2', 'world', 'session-2')])

    const beforeMessage1 = messageStore.getSessionState('session-1')?.messages[0]
    const beforeMessage2 = messageStore.getSessionState('session-2')?.messages[0]

    messageStore.handlePartDelta({
      sessionID: 'session-1',
      messageID: 'message-1',
      partID: 'part-message-1',
      field: 'text',
      delta: '!',
    })
    messageStore.handlePartDelta({
      sessionID: 'session-2',
      messageID: 'message-2',
      partID: 'part-message-2',
      field: 'text',
      delta: '?',
    })

    const scheduledFrame = rafCallbacks[0]
    if (!scheduledFrame) {
      throw new Error('Expected requestAnimationFrame callback to be scheduled')
    }
    scheduledFrame(0)

    const afterMessage1 = messageStore.getSessionState('session-1')?.messages[0]
    const afterMessage2 = messageStore.getSessionState('session-2')?.messages[0]

    expect(afterMessage1?.parts[0]).toMatchObject({ text: 'hello!' })
    expect(afterMessage2?.parts[0]).toMatchObject({ text: 'world?' })
    expect(afterMessage1).not.toBe(beforeMessage1)
    expect(afterMessage2).not.toBe(beforeMessage2)
  })

  it('preserves settled part references when another part receives a delta', () => {
    const rafCallbacks: Array<(time: number) => void> = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      rafCallbacks.push(cb as (time: number) => void)
      return 1
    })

    const message = createMessageWithParts('message-1', 'settled')
    message.parts.push(createTextPart('part-live', 'message-1', 'live'))
    messageStore.setMessages('session-1', [message])

    const beforeMessage = messageStore.getSessionState('session-1')?.messages[0]
    const beforeSettledPart = beforeMessage?.parts[0]
    const beforeLivePart = beforeMessage?.parts[1]

    messageStore.handlePartDelta({
      sessionID: 'session-1',
      messageID: 'message-1',
      partID: 'part-live',
      field: 'text',
      delta: ' text',
    })
    rafCallbacks[0]?.(0)

    const afterMessage = messageStore.getSessionState('session-1')?.messages[0]
    expect(afterMessage).not.toBe(beforeMessage)
    expect(afterMessage?.parts[0]).toBe(beforeSettledPart)
    expect(afterMessage?.parts[1]).not.toBe(beforeLivePart)
    expect(afterMessage?.parts[1]).toMatchObject({ text: 'live text' })
  })

  it('notifies only subscribers for changed sessions', () => {
    const session1Subscriber = vi.fn()
    const session2Subscriber = vi.fn()
    const allSubscriber = vi.fn()
    const rafCallbacks: Array<(time: number) => void> = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      rafCallbacks.push(cb as (time: number) => void)
      return rafCallbacks.length
    })

    const unsubscribeSession1 = messageStore.subscribeSession('session-1', session1Subscriber)
    const unsubscribeSession2 = messageStore.subscribeSession('session-2', session2Subscriber)
    const unsubscribeAll = messageStore.subscribe(allSubscriber)

    messageStore.setMessages('session-2', [createMessageWithParts('message-2', 'world', 'session-2')])
    rafCallbacks.shift()?.(0)

    expect(session1Subscriber).not.toHaveBeenCalled()
    expect(session2Subscriber).toHaveBeenCalledTimes(1)
    expect(allSubscriber).toHaveBeenCalledTimes(1)

    unsubscribeSession1()
    unsubscribeSession2()
    unsubscribeAll()
  })
})

describe('messageStore tool streaming preview', () => {
  const makeToolPart = (
    state: Record<string, unknown>,
    tool = 'edit',
  ): ApiPart & { sessionID: string; messageID: string } => ({
    id: 'tool-1',
    sessionID: 'session-1',
    messageID: 'message-1',
    type: 'tool',
    callID: 'call-1',
    tool,
    state,
  })

  const sendDelta = (field: string, text: string) =>
    messageStore.handlePartDelta({
      sessionID: 'session-1',
      messageID: 'message-1',
      partID: 'tool-1',
      field,
      delta: text,
    })

  const toolState = () => (messageStore.getSessionState('session-1')!.messages[0].parts[0] as ToolPart).state

  beforeEach(() => {
    messageStore.clearAll()
    messageStore.handleMessageUpdated(createAssistantMessage('message-1'))
    messageStore.handlePartUpdated(makeToolPart({ status: 'pending', input: {} }))
  })

  it('appends raw fragments to part.state.raw', () => {
    sendDelta('raw', '{"filePath"')
    sendDelta('raw', ': "src/a.ts"}')
    expect(toolState().raw).toBe('{"filePath": "src/a.ts"}')
  })

  it('appends parsed hunks and silently skips malformed payloads', () => {
    const hunk = { index: 0, op: 'replace', filePath: 'src/a.ts', pos: '17#K2', before: 'a', after: 'b' }
    sendDelta('hunk', JSON.stringify(hunk))
    sendDelta('hunk', 'not-json{')
    sendDelta('hunk', JSON.stringify('just a string'))
    const hunks = toolState().hunks
    expect(hunks).toHaveLength(1)
    expect(hunks?.[0]).toEqual(hunk)
  })

  it('carries raw/hunks through a pending→running part update that omits them', () => {
    sendDelta('raw', '{"content":"hel')
    sendDelta('hunk', JSON.stringify({ index: 0, op: 'patch', before: '', after: 'x' }))

    messageStore.handlePartUpdated(
      makeToolPart({ status: 'running', input: { content: 'hel' }, title: 'Write src/b.ts', time: { start: 5 } }, 'write'),
    )

    const state = toolState()
    expect(state.status).toBe('running')
    expect(state.raw).toBe('{"content":"hel')
    expect(state.hunks).toHaveLength(1)
  })

  it('keeps the incoming raw/hunks when the server sends them itself', () => {
    sendDelta('raw', 'local')
    messageStore.handlePartUpdated(
      makeToolPart({ status: 'running', input: {}, raw: 'server', time: { start: 5 } }, 'write'),
    )
    expect(toolState().raw).toBe('server')
  })

  it('drops raw/hunks when the part completes', () => {
    sendDelta('raw', '{"content":"hello"}')
    sendDelta('hunk', JSON.stringify({ index: 0, op: 'patch', before: '', after: 'x' }))

    messageStore.handlePartUpdated(
      makeToolPart(
        {
          status: 'completed',
          input: { content: 'hello' },
          output: 'ok',
          title: 'Write src/b.ts',
          metadata: {},
          time: { start: 5, end: 9 },
        },
        'write',
      ),
    )

    const state = toolState()
    expect(state.raw).toBeUndefined()
    expect(state.hunks).toBeUndefined()
  })

  it('continues appending after the pending→running transition', () => {
    sendDelta('raw', '{"content"')
    messageStore.handlePartUpdated(makeToolPart({ status: 'running', input: {}, time: { start: 5 } }))
    sendDelta('raw', ': "abc"}')
    expect(toolState().raw).toBe('{"content": "abc"}')
  })

  it('stores and normalizes the server session.model (id → modelID)', () => {
    messageStore.setMessages('child-1', [], {
      sessionModel: { id: 'qwen3.8-27b', providerID: 'ali-inc', variant: 'high' },
    })

    expect(messageStore.getSessionModel('child-1')).toEqual({
      providerID: 'ali-inc',
      modelID: 'qwen3.8-27b',
      variant: 'high',
    })
  })

  it('replaces the session.model when metadata carries a new model (model switch)', () => {
    messageStore.setMessages('child-1', [], {
      sessionModel: { id: 'old-model', providerID: 'test' },
    })
    messageStore.updateSessionMetadata('child-1', {
      sessionModel: { id: 'qwen3.8-27b', providerID: 'test', variant: 'high' },
    })

    expect(messageStore.getSessionModel('child-1')).toEqual({
      providerID: 'test',
      modelID: 'qwen3.8-27b',
      variant: 'high',
    })
  })

  it('keeps the previous session.model when metadata omits it', () => {
    messageStore.setMessages('child-1', [], { sessionModel: { id: 'qwen3.8-27b', providerID: 'ali-inc' } })
    messageStore.updateSessionMetadata('child-1', { title: 'renamed' })

    expect(messageStore.getSessionModel('child-1')).toEqual({
      providerID: 'ali-inc',
      modelID: 'qwen3.8-27b',
      variant: undefined,
    })
  })

  it('reports a null session.model for a root session', () => {
    messageStore.setMessages('root-1', [])

    expect(messageStore.getSessionModel('root-1')).toBeNull()
  })
})
