import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveAssistantSelection } from './selectionQuote'

const RECT = {
  x: 0,
  y: 10,
  width: 120,
  height: 20,
  top: 10,
  right: 120,
  bottom: 30,
  left: 0,
  toJSON: () => ({}),
} as DOMRect

function setupDom() {
  document.body.innerHTML = `
    <div data-message-id="msg_assistant" data-message-role="assistant">
      <p id="assistant-text">hello assistant world</p>
    </div>
    <div data-message-id="msg_user" data-message-role="user">
      <p id="user-text">hello user world</p>
    </div>
    <p id="outside">outside text</p>
  `
}

function selectContents(start: Node, end: Node = start) {
  const range = document.createRange()
  range.setStart(start, 0)
  range.setEnd(end, end.textContent?.length ?? 0)
  const selection = window.getSelection()
  if (!selection) throw new Error('Selection API unavailable')
  selection.removeAllRanges()
  selection.addRange(range)
  return selection
}

describe('resolveAssistantSelection', () => {
  afterEach(() => {
    window.getSelection()?.removeAllRanges()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
  })

  it('returns the assistant message id and trimmed quote', () => {
    setupDom()
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(RECT)
    const text = document.getElementById('assistant-text')!.firstChild!

    const result = resolveAssistantSelection(selectContents(text))

    expect(result).toMatchObject({ messageId: 'msg_assistant', quoteText: 'hello assistant world' })
    expect(result?.rect).toBe(RECT)
  })

  it('rejects selections in user messages', () => {
    setupDom()
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(RECT)
    const text = document.getElementById('user-text')!.firstChild!

    expect(resolveAssistantSelection(selectContents(text))).toBeNull()
  })

  it('rejects selections spanning two messages', () => {
    setupDom()
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(RECT)
    const start = document.getElementById('assistant-text')!.firstChild!
    const end = document.getElementById('user-text')!.firstChild!

    expect(resolveAssistantSelection(selectContents(start, end))).toBeNull()
  })

  it('rejects selections outside any message container', () => {
    setupDom()
    vi.spyOn(Range.prototype, 'getBoundingClientRect').mockReturnValue(RECT)
    const text = document.getElementById('outside')!.firstChild!

    expect(resolveAssistantSelection(selectContents(text))).toBeNull()
  })

  it('rejects collapsed selections', () => {
    setupDom()
    const selection = window.getSelection()
    selection?.removeAllRanges()

    expect(resolveAssistantSelection(selection ?? null)).toBeNull()
    expect(resolveAssistantSelection(null)).toBeNull()
  })
})