import { useEffect, useState } from 'react'
import { deleteSession, forkSession, getSession, listQuestionSessions } from '../../api/session'
import type { ApiSession } from '../../api/types'
import { questionSplitStore, useQuestionSplit } from '../../store/questionSplitStore'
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

  // 疑问会话不应继承 ultra（编排档），与后端 fork 剥离逻辑保持一致
  if (model) {
    model = {
      ...model,
      variant: model.variant?.toLowerCase() === 'ultra' ? undefined : model.variant,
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

  questionSplitStore.addTab({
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
  questionSplitStore.removeTab(sessionId)
}

/** 当前主会话的疑问会话数（服务端列表 + 本地标签兜底） */
export function useQuestionSessionCount(parentSessionId: string | null): number {
  const split = useQuestionSplit()
  const [serverCount, setServerCount] = useState(0)
  const localCount = parentSessionId
    ? split.tabs.filter(tab => tab.parentSessionId === parentSessionId).length
    : 0

  useEffect(() => {
    if (!parentSessionId) {
      setServerCount(0)
      return
    }
    let cancelled = false
    listQuestionSessions(parentSessionId)
      .then(sessions => {
        if (!cancelled) setServerCount(sessions.length)
      })
      .catch(() => {
        if (!cancelled) setServerCount(0)
      })
    return () => {
      cancelled = true
    }
  }, [parentSessionId, split.tabs.length])

  return Math.max(serverCount, localCount)
}