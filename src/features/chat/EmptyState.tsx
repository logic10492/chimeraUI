import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChimeraMarkIcon,
  CompassIcon,
  FolderIcon,
  GitBranchIcon,
  ShieldCheckIcon,
  UsersIcon,
} from '../../components/Icons'
import { useVcsInfo } from '../../hooks/useVcsInfo'
import { getDirectoryName } from '../../utils'

export interface EmptyStateProps {
  directory?: string
  compact?: boolean
  onSelectPrompt?: (prompt: string) => void
}

export const EmptyState = memo(function EmptyState({
  directory,
  compact = false,
  onSelectPrompt,
}: EmptyStateProps) {
  const { t } = useTranslation('chat')
  const { vcsInfo } = useVcsInfo(directory)
  const dirLabel = directory ? getDirectoryName(directory) : t('sidebar.global')
  const branch = directory ? vcsInfo?.branch : undefined

  const starters = [
    {
      id: 'blueprint',
      icon: <ShieldCheckIcon size={15} className="text-accent-brand" />,
      title: t('emptyState.cards.blueprintTitle'),
      desc: t('emptyState.cards.blueprintDesc'),
      prompt: t('emptyState.cards.blueprintPrompt'),
    },
    {
      id: 'scout',
      icon: <CompassIcon size={15} className="text-accent-main-100" />,
      title: t('emptyState.cards.scoutTitle'),
      desc: t('emptyState.cards.scoutDesc'),
      prompt: t('emptyState.cards.scoutPrompt'),
    },
    {
      id: 'swarm',
      icon: <UsersIcon size={15} className="text-accent-secondary-100" />,
      title: t('emptyState.cards.swarmTitle'),
      desc: t('emptyState.cards.swarmDesc'),
      prompt: t('emptyState.cards.swarmPrompt'),
    },
  ]

  return (
    <div className={`w-full flex flex-col items-center justify-center select-none animate-in fade-in ${compact ? 'px-3 py-6' : 'px-6 py-10'}`}>
      <div className={`w-full ${compact ? 'max-w-md' : 'max-w-2xl'} flex flex-col items-center`}>
        {/* Chimera Emblem Plinth */}
        <div className="relative mb-4">
          <div className="w-14 h-14 rounded-2xl bg-surface-elevated border border-border-200/70 shadow-md flex items-center justify-center text-accent-main-100">
            <ChimeraMarkIcon size={30} />
          </div>
        </div>

        {/* Workspace & Branch Context Pill */}
        <div
          className="mb-2.5 inline-flex max-w-full items-center gap-1.5 px-2.5 py-1 rounded-md bg-bg-200/65 border border-border-200/50 text-[length:var(--fs-xs)] text-text-300"
          title={directory || t('sidebar.allProjects')}
        >
          <FolderIcon size={12} className="shrink-0 text-text-400" />
          <span className="truncate font-mono font-medium text-text-200 max-w-[220px]">{dirLabel}</span>
          {branch && (
            <>
              <span className="text-text-500/50">·</span>
              <GitBranchIcon size={11} className="shrink-0 text-accent-secondary-100" />
              <span className="truncate font-mono text-text-300 max-w-[140px]">{branch}</span>
            </>
          )}
        </div>

        {/* Title & Subtitle */}
        <h2 className="text-[length:var(--fs-heading-1)] font-semibold tracking-tight text-text-100 text-center">
          {t('emptyState.title')}
        </h2>
        <p className="mt-1.5 text-[length:var(--fs-sm)] text-text-400 text-center max-w-md">
          {t('emptyState.description')}
        </p>

        {/* Workflow Quick Starters */}
        {onSelectPrompt && (
          <div className={`mt-7 w-full grid gap-2.5 ${compact ? 'grid-cols-1' : 'sm:grid-cols-3'}`}>
            {starters.map(card => (
              <button
                key={card.id}
                type="button"
                onClick={() => onSelectPrompt(card.prompt)}
                className="group text-left p-3.5 rounded-lg bg-surface-elevated/75 hover:bg-surface-elevated border border-border-200/55 hover:border-border-300/80 shadow-sm transition-all duration-150 active:scale-[0.985] flex flex-col gap-1.5"
              >
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-xs bg-bg-200/70 flex items-center justify-center shrink-0">
                    {card.icon}
                  </span>
                  <span className="text-[length:var(--fs-md)] font-medium text-text-100 group-hover:text-accent-main-100 transition-colors truncate">
                    {card.title}
                  </span>
                </div>
                <p className="text-[length:var(--fs-xs)] text-text-400 leading-relaxed line-clamp-2 m-0">
                  {card.desc}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
})
