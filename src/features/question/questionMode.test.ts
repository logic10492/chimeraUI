import { describe, expect, it, vi } from 'vitest'
import type { Message } from '../../types/message'
import { filterQuestionMessages, QUESTION_JUMP_EVENT, jumpToMainMessage } from './questionMode'

function makeMessage(id: string, created: number | undefined): Message {
  return {
    info: {
      id,
      role: 'user',
      sessionID: 'ses_q',
      time: created === undefined ? {} : { created },
    },
    parts: [],
  } as unknown as Message
}

describe('filterQuestionMessages', () => {
  it('keeps only messages created at or after the fork session time', () => {
    const messages = [makeMessage('old', 900), makeMessage('anchor', 1000), makeMessage('new', 1200)]

    const filtered = filterQuestionMessages(messages, 1000)

    expect(filtered.map(message => message.info.id)).toEqual(['anchor', 'new'])
  })

  it('drops messages without a created timestamp when a bound is set', () => {
    const messages = [makeMessage('no-time', undefined), makeMessage('new', 1200)]

    expect(filterQuestionMessages(messages, 1000).map(message => message.info.id)).toEqual(['new'])
  })

  it('returns every message when no bound is provided', () => {
    const messages = [makeMessage('old', 900), makeMessage('new', 1200)]

    expect(filterQuestionMessages(messages, undefined)).toHaveLength(2)
  })
})

describe('jumpToMainMessage', () => {
  it('broadcasts the anchor message id', () => {
    const listener = vi.fn()
    window.addEventListener(QUESTION_JUMP_EVENT, listener)
    try {
      jumpToMainMessage('msg_anchor')
      expect(listener).toHaveBeenCalledTimes(1)
      expect((listener.mock.calls[0][0] as CustomEvent<{ messageId: string }>).detail.messageId).toBe('msg_anchor')
    } finally {
      window.removeEventListener(QUESTION_JUMP_EVENT, listener)
    }
  })
})