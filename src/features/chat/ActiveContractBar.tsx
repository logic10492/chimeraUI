import { memo, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckIcon, ChimeraMarkIcon, ShieldAlertIcon } from '../../components/Icons'
import type { Message } from '../../types/message'
import { deriveActiveContractSummary } from '../message/tools/chimeraGuardrails'

export const ActiveContractBar = memo(function ActiveContractBar({
  messages,
  onJumpToMessage,
}: {
  messages: Message[]
  onJumpToMessage: (messageId: string) => void
}) {
  const { t } = useTranslation('chat')
  const summary = useMemo(() => deriveActiveContractSummary(messages), [messages])

  if (!summary) return null

  return (
    <div
      data-testid="active-contract-bar"
      className="pointer-events-auto inline-flex max-w-[min(92vw,42rem)] items-center gap-1.5 px-2.5 py-1 glass border border-border-200/65 rounded-md shadow-sm text-[length:var(--fs-xs)] text-text-300"
    >
      <button
        type="button"
        onClick={() => onJumpToMessage(summary.blueprintMessageId)}
        title={summary.intent || t('contractBar.jumpToBlueprint')}
        className="inline-flex min-w-0 items-center gap-1.5 text-left hover:text-text-100 transition-colors"
      >
        <ChimeraMarkIcon size={13} className="shrink-0 text-accent-main-100" />
        <span className="font-medium text-text-200 shrink-0">{t('contractBar.blueprint')}</span>
        {summary.declaredCount > 0 && (
          <span className="font-mono tabular-nums text-text-400 shrink-0">
            {summary.touchedDeclaredCount}/{summary.declaredCount}
          </span>
        )}
        {summary.intent && (
          <span className="truncate max-w-[180px] sm:max-w-[240px] text-text-400 hidden sm:inline">
            · {summary.intent}
          </span>
        )}
      </button>

      {summary.driftCount > 0 && (
        <button
          type="button"
          onClick={() => onJumpToMessage(summary.latestDriftMessageId ?? summary.blueprintMessageId)}
          className="shrink-0 inline-flex items-center gap-1 rounded-xs bg-warning-100/15 hover:bg-warning-100/25 px-1.5 py-0.5 text-[length:var(--fs-xxs)] font-medium text-warning-200 transition-colors"
        >
          <ShieldAlertIcon size={11} className="shrink-0 text-warning-100" />
          <span>{t('contractBar.scopeDriftCount', { count: summary.driftCount })}</span>
        </button>
      )}

      {summary.closedOut && (
        <button
          type="button"
          onClick={() => onJumpToMessage(summary.auditMessageId ?? summary.blueprintMessageId)}
          className={`shrink-0 inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-[length:var(--fs-xxs)] font-medium transition-colors ${
            summary.pendingObligations === 0
              ? 'bg-accent-secondary-100/15 text-accent-secondary-100 hover:bg-accent-secondary-100/25'
              : 'bg-warning-100/15 text-warning-200 hover:bg-warning-100/25'
          }`}
        >
          <CheckIcon size={10} className="shrink-0" />
          <span>
            {summary.pendingObligations === 0
              ? t('contractBar.audited')
              : t('contractBar.pendingObligations', { count: summary.pendingObligations })}
          </span>
        </button>
      )}
    </div>
  )
})
