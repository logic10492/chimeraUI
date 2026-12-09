import { memo, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChimeraMarkIcon, FolderIcon, GitBranchIcon } from '../../components/Icons'
import { useVcsInfo } from '../../hooks/useVcsInfo'
import { getDirectoryName } from '../../utils'

export interface EmptyStateProps {
  directory?: string
  compact?: boolean
}

let lastGreetingIndex = -1

function pickNextGreetingIndex(length: number, current = lastGreetingIndex): number {
  if (length <= 1) return 0
  const raw = Math.floor(Math.random() * (length - (current >= 0 && current < length ? 1 : 0)))
  const next = current >= 0 && current < length && raw >= current ? raw + 1 : raw
  lastGreetingIndex = next
  return next
}

export const EmptyState = memo(function EmptyState({ directory, compact = false }: EmptyStateProps) {
  const { t } = useTranslation('chat')
  const { vcsInfo } = useVcsInfo(directory)
  const dirLabel = directory ? getDirectoryName(directory) : t('sidebar.global')
  const branch = directory ? vcsInfo?.branch : undefined

  const rawGreetings = t('emptyState.greetings', { returnObjects: true })
  const greetings =
    Array.isArray(rawGreetings) && rawGreetings.length > 0
      ? rawGreetings.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [t('emptyState.title')]

  const [greetingIndex, setGreetingIndex] = useState(() => pickNextGreetingIndex(greetings.length))
  const activeGreeting = greetings[greetingIndex % greetings.length] ?? t('emptyState.title')

  const handleCycleGreeting = useCallback(() => {
    if (greetings.length <= 1) return
    setGreetingIndex(prev => {
      const next = (prev + 1) % greetings.length
      lastGreetingIndex = next
      return next
    })
  }, [greetings.length])

  return (
    <div
      className={`w-full flex flex-col items-center justify-center select-none animate-in fade-in ${
        compact ? 'px-4 py-6' : 'px-6 py-10'
      }`}
    >
      <div className="flex flex-col items-center max-w-lg">
        {/* Chimera Emblem Plinth (click to cycle greeting) */}
        <button
          type="button"
          onClick={handleCycleGreeting}
          aria-label="Chimera"
          className="mb-4 w-13 h-13 rounded-2xl bg-surface-elevated border border-border-200/70 shadow-sm flex items-center justify-center text-accent-main-100 transition-transform duration-150 hover:scale-[1.04] active:scale-[0.96] cursor-pointer"
        >
          <ChimeraMarkIcon size={28} />
        </button>

        {/* Minimal Hero Greeting */}
        <h2 className="text-[length:var(--fs-heading-1)] font-semibold tracking-tight text-text-100 text-center">
          {activeGreeting}
        </h2>

        {/* Quiet Workspace & Branch Pill */}
        <div
          className="mt-3 inline-flex max-w-full items-center gap-1.5 px-2.5 py-1 rounded-md bg-bg-200/55 border border-border-200/45 text-[length:var(--fs-xs)] text-text-400"
          title={directory || t('sidebar.allProjects')}
        >
          <FolderIcon size={12} className="shrink-0 text-text-400" />
          <span className="truncate font-mono text-text-300 max-w-[220px]">{dirLabel}</span>
          {branch && (
            <>
              <span className="text-text-500/45">·</span>
              <GitBranchIcon size={11} className="shrink-0 text-accent-secondary-100" />
              <span className="truncate font-mono text-text-300 max-w-[160px]">{branch}</span>
            </>
          )}
        </div>
      </div>
    </div>
  )
})
