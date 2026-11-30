import { beforeEach, describe, expect, it, vi } from 'vitest'
import { composerDraftStore, formatQuoteInsertion, insertAtCursor } from './composerDraftStore'

describe('composerDraftStore', () => {
  beforeEach(() => {
    composerDraftStore.clear()
  })

  it('enqueues per session and notifies subscribers', () => {
    const listener = vi.fn()
    const unsubscribe = composerDraftStore.subscribe(listener)

    composerDraftStore.enqueue('ses_a', { quoteText: 'hello', messageId: 'msg_1' })

    expect(listener).toHaveBeenCalledTimes(1)
    expect(composerDraftStore.getSnapshot('ses_a')).toHaveLength(1)
    expect(composerDraftStore.getSnapshot('ses_b')).toHaveLength(0)
    expect(composerDraftStore.getSnapshot('ses_a')[0]).toMatchObject({ quoteText: 'hello', messageId: 'msg_1' })

    unsubscribe()
  })

  it('takes pending inserts atomically and clears them', () => {
    composerDraftStore.enqueue('ses_a', { quoteText: 'one', messageId: 'msg_1' })
    composerDraftStore.enqueue('ses_a', { quoteText: 'two', messageId: 'msg_2' })

    const taken = composerDraftStore.take('ses_a')

    expect(taken.map(item => item.quoteText)).toEqual(['one', 'two'])
    expect(composerDraftStore.getSnapshot('ses_a')).toHaveLength(0)
    expect(composerDraftStore.take('ses_a')).toHaveLength(0)
  })

  it('ignores a missing session id', () => {
    expect(composerDraftStore.getSnapshot(null)).toHaveLength(0)
    expect(composerDraftStore.getSnapshot(undefined)).toHaveLength(0)
  })
})

describe('formatQuoteInsertion', () => {
  it('prefixes every line with a quote marker', () => {
    expect(formatQuoteInsertion('line one\nline two')).toBe('> line one\n> line two\n')
  })

  it('normalizes CRLF and trims outer whitespace', () => {
    expect(formatQuoteInsertion('  a\r\nb  ')).toBe('> a\n> b\n')
  })
})

describe('insertAtCursor', () => {
  it('inserts at the cursor and returns the new cursor position', () => {
    const result = insertAtCursor('hello world', 5, '> quoted\n')
    expect(result.text).toBe('hello\n> quoted\n world')
    expect(result.cursor).toBe('hello\n> quoted\n'.length)
  })

  it('appends without a leading newline when the composer is empty', () => {
    const result = insertAtCursor('', 0, '> quoted\n')
    expect(result.text).toBe('> quoted\n')
    expect(result.cursor).toBe('> quoted\n'.length)
  })

  it('clamps an out-of-range cursor', () => {
    expect(insertAtCursor('abc', 99, '> x\n').text).toBe('abc\n> x\n')
    expect(insertAtCursor('abc', -1, '> x\n').text).toBe('> x\nabc')
  })
})