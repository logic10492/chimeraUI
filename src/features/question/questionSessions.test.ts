import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ModelInfo } from '../../types/ui'

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  forkSession: vi.fn(),
  getModelsSnapshot: vi.fn(),
  addTab: vi.fn(),
  removeTab: vi.fn(),
}))

vi.mock('../../api/session', () => ({
  getSession: mocks.getSession,
  forkSession: mocks.forkSession,
  deleteSession: vi.fn(),
}))

vi.mock('../../hooks/useModels', () => ({
  getModelsSnapshot: mocks.getModelsSnapshot,
}))

vi.mock('../../utils/modelUtils', () => ({
  findModelByKey: (models: ModelInfo[], key: string) => models.find(m => `${m.providerId}:${m.id}` === key),
  highestNonUltraVariant: (model: ModelInfo | undefined) => {
    if (!model) return undefined
    return model.variants.filter(variant => variant.toLowerCase() !== 'ultra').at(-1)
  },
}))

vi.mock('../../utils/paneView', () => ({ focusPaneInput: vi.fn() }))

vi.mock('../../store/questionStore', () => ({
  questionStore: { addTab: mocks.addTab, removeTab: mocks.removeTab },
}))

import { openQuestion } from './questionSessions'

const reasoner: ModelInfo = {
  id: 'reasoner',
  name: 'Reasoner',
  providerId: 'openai',
  providerName: 'OpenAI',
  family: 'gpt',
  contextLimit: 128000,
  outputLimit: 32000,
  supportsReasoning: true,
  supportsImages: false,
  supportsPdf: false,
  supportsAudio: false,
  supportsVideo: false,
  supportsToolcall: true,
  variants: ['low', 'high', 'ultra'],
}

function parentWithVariant(variant: string | undefined) {
  return {
    id: 'parent-1',
    agent: 'build',
    model: { providerID: 'openai', id: 'reasoner', variant },
    time: { created: 1, updated: 1 },
  }
}

describe('openQuestion', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getModelsSnapshot.mockReturnValue([reasoner])
    mocks.forkSession.mockResolvedValue({ id: 'question-1', title: '疑问：引用', time: { created: 2 } })
  })

  it('forks with the highest non-ultra variant when the parent uses ultra', async () => {
    mocks.getSession.mockResolvedValue(parentWithVariant('ultra'))

    await openQuestion({ parentSessionId: 'parent-1', anchorMessageId: 'msg-1', quoteText: '引用' })

    expect(mocks.forkSession).toHaveBeenCalledWith(
      'parent-1',
      'msg-1',
      undefined,
      expect.objectContaining({
        kind: 'question',
        model: expect.objectContaining({ providerID: 'openai', modelID: 'reasoner', variant: 'high' }),
      }),
    )
  })

  it('keeps a non-ultra parent variant', async () => {
    mocks.getSession.mockResolvedValue(parentWithVariant('low'))

    await openQuestion({ parentSessionId: 'parent-1', anchorMessageId: 'msg-1', quoteText: '引用' })

    expect(mocks.forkSession).toHaveBeenCalledWith(
      'parent-1',
      'msg-1',
      undefined,
      expect.objectContaining({
        kind: 'question',
        model: expect.objectContaining({ variant: 'low' }),
      }),
    )
  })
})
