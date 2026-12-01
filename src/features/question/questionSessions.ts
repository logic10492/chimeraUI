import { deleteSession, forkSession, getSession } from '../../api/session'
import type { ApiSession } from '../../api/types'
import { questionStore } from '../../store/questionStore'
import { getModelsSnapshot } from '../../hooks/useModels'
import { findModelByKey, highestNonUltraVariant } from '../../utils/modelUtils'
import { focusPaneInput } from '../../utils/paneView'
import { questionPaneId } from './questionMode'
export interface OpenQuestionParams {
  parentSessionId: string
  anchorMessageId: string
  quoteText: string
  /** 可选覆盖；缺省时从主会话读取 */
  agent?: string
  model?: { providerID: string; modelID: string; variant?: string }
  title?: string
}

function buildQuestionTitle(quoteText: string): string {
  const clipped = quoteText.replace(/\s+/g, ' ').trim().slice(0, 20)
  return clipped ? `疑问：${clipped}` : '疑问'
}

function focusQuestionComposer(sessionId: string) {
  const paneId = questionPaneId(sessionId)
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      focusPaneInput(paneId)
    })
  })
}

/**
 * 打开一个疑问会话：fork 主会话到锚点消息（inclusive），新增标签并展开分屏。
 *
 * 供 Phase3 划词工具条调用，保持稳定签名；agent/model 缺省时从主会话读取。
 */
export async function openQuestion(params: OpenQuestionParams): Promise<ApiSession> {
  let agent = params.agent
  let model = params.model

  if (!agent || !model) {
    const parent = await getSession(params.parentSessionId)
    agent ??= parent.agent
    if (!model && parent.model) {
      model = {
        providerID: parent.model.providerID,
        modelID: parent.model.id,
        variant: parent.model.variant,
      }
    }
  }

  // 疑问会话不继承 ultra（编排档）：父会话是 ultra 时改用该模型最高非 ultra 档位；
  // 父会话无档位时同样补一个非 ultra 默认档，避免下游回退到全局 ultra 偏好。
  if (model) {
    const parentVariant = model.variant
    const isUltra = parentVariant?.toLowerCase() === 'ultra'
    if (!parentVariant || isUltra) {
      const catalogModel = findModelByKey(getModelsSnapshot(), `${model.providerID}:${model.modelID}`)
      model = { ...model, variant: highestNonUltraVariant(catalogModel) }
    }
  }

  const title = params.title ?? buildQuestionTitle(params.quoteText)
  const forked = await forkSession(params.parentSessionId, params.anchorMessageId, undefined, {
    inclusive: true,
    parentID: params.parentSessionId,
    workbrief: true,
    kind: 'question',
    agent,
    model,
    title,
  })

  questionStore.addTab({
    sessionId: forked.id,
    parentSessionId: params.parentSessionId,
    anchorMessageId: params.anchorMessageId,
    quoteText: params.quoteText,
    title: forked.title || title,
    sessionCreatedAt: forked.time.created,
  })
  focusQuestionComposer(forked.id)

  return forked
}

/** 删除疑问会话（标签右键/菜单删除） */
export async function removeQuestionSession(sessionId: string): Promise<void> {
  await deleteSession(sessionId)
  questionStore.removeTab(sessionId)
}
