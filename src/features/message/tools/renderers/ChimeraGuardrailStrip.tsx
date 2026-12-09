import { memo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChimeraMarkIcon,
  LockIcon,
  ShieldAlertIcon,
} from '../../../../components/Icons'
import { layoutStore } from '../../../../store/layoutStore'
import type {
  ChimeraGateBlock,
  ChimeraPushSignals,
  ChimeraScopeDrift,
} from '../chimeraGuardrails'

function baseFileName(filePath: string): string {
  return filePath.split(/[\\/]/).filter(Boolean).at(-1) ?? filePath
}

function shortRef(ref: string | undefined): string | undefined {
  if (!ref) return undefined
  const clean = ref.replace(/^predesign[_:]/, '')
  return clean.length > 8 ? `predesign:${clean.slice(-6)}` : ref
}

function openFileChip(filePath: string) {
  if (!filePath || filePath.includes(' ')) return
  layoutStore.openFilePreview({ path: filePath, name: baseFileName(filePath) })
}

// ============================================
// 1. Chimera Gate Intercept Card (Blocked Edit)
// ============================================

export const ChimeraGateCard = memo(function ChimeraGateCard({ gate }: { gate: ChimeraGateBlock }) {
  const { t } = useTranslation('message')
  const [showRaw, setShowRaw] = useState(false)
  const isClaim = gate.kind === 'edit-intent-claim'

  return (
    <div
      data-testid="chimera-gate-card"
      className="rounded-lg border border-warning-100/40 bg-warning-bg/45 overflow-hidden text-[length:var(--fs-sm)]"
    >
      <div className="px-3 py-2 flex items-center gap-2 border-b border-warning-100/20 bg-warning-100/10">
        {isClaim ? (
          <LockIcon size={14} className="shrink-0 text-warning-100" />
        ) : (
          <ShieldAlertIcon size={14} className="shrink-0 text-warning-100" />
        )}
        <span className="font-medium text-warning-200 truncate">
          {isClaim ? t('chimera.gateClaimTitle') : t('chimera.gatePredesignTitle')}
        </span>
        {gate.replayKey && (
          <span
            className="ml-auto shrink-0 inline-flex items-center gap-1 rounded-xs bg-surface-elevated/80 border border-warning-100/30 px-1.5 py-0.5 font-mono text-[length:var(--fs-xxs)] text-warning-200"
            title={`replay: "${gate.replayKey}"`}
          >
            {t('chimera.replayStashed')}
          </span>
        )}
      </div>

      <div className="px-3 py-2.5 space-y-2">
        <p className="m-0 text-[length:var(--fs-xs)] text-text-200 leading-relaxed">
          {isClaim ? t('chimera.gateClaimDesc') : t('chimera.gatePredesignDesc')}
        </p>

        {gate.conflicts.length > 0 ? (
          <div className="space-y-1">
            {gate.conflicts.map((conflict, idx) => (
              <div
                key={`${conflict.file}:${idx}`}
                className="flex flex-wrap items-center gap-1.5 rounded-md bg-surface-elevated/70 border border-border-200/50 px-2 py-1 text-[length:var(--fs-xs)]"
              >
                <button
                  type="button"
                  onClick={() => openFileChip(conflict.file)}
                  className="font-mono font-medium text-text-100 hover:text-accent-main-100 transition-colors"
                >
                  {conflict.file}
                </button>
                {conflict.holderAgent && (
                  <span className="rounded-xs bg-bg-200 px-1.5 py-0.5 text-[length:var(--fs-xxs)] text-text-300">
                    {conflict.holderAgent}
                  </span>
                )}
                {conflict.holderIntent && (
                  <span className="text-text-400 truncate max-w-full">{conflict.holderIntent}</span>
                )}
              </div>
            ))}
          </div>
        ) : gate.files.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {gate.files.map(file => (
              <button
                key={file}
                type="button"
                onClick={() => openFileChip(file)}
                className="inline-flex items-center gap-1 rounded-xs bg-surface-elevated/80 hover:bg-surface-elevated border border-border-200/60 px-2 py-0.5 font-mono text-[length:var(--fs-xs)] text-text-200 hover:text-accent-main-100 transition-colors"
              >
                {file}
              </button>
            ))}
          </div>
        ) : null}

        {gate.rawOutput && (
          <div>
            <button
              type="button"
              onClick={() => setShowRaw(prev => !prev)}
              className="inline-flex items-center gap-1 text-[length:var(--fs-xxs)] text-text-400 hover:text-text-200 transition-colors"
            >
              {showRaw ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />}
              {t('chimera.gateDetails')}
            </button>
            {showRaw && (
              <pre className="mt-1.5 max-h-48 overflow-auto custom-scrollbar whitespace-pre-wrap break-words rounded-md bg-bg-200/60 p-2 font-mono text-[length:var(--fs-xs)] text-text-300">
                {gate.rawOutput}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  )
})

// ============================================
// 2. Chimera Push Guardrail Strip (Under Diffs)
// ============================================

export const ChimeraGuardrailStrip = memo(function ChimeraGuardrailStrip({
  signals,
}: {
  signals: ChimeraPushSignals
}) {
  const { t } = useTranslation('message')
  const { scopeDrifts, propagation } = signals

  return (
    <div data-testid="chimera-guardrail-strip" className="flex flex-col gap-1.5">
      {scopeDrifts.map((drift, idx) => (
        <ScopeDriftCard key={`${drift.kind}:${idx}`} drift={drift} />
      ))}

      {propagation && propagation.dependentCount > 0 && (
        <div className="rounded-lg border border-border-200/55 bg-surface-elevated/65 px-3 py-2 text-[length:var(--fs-xs)]">
          <div className="flex flex-wrap items-center gap-1.5">
            <ChimeraMarkIcon size={13} className="shrink-0 text-accent-main-100" />
            <span className="font-medium text-text-200">
              {t('chimera.propagationImpact', { count: propagation.dependentCount })}
            </span>
            <div className="flex flex-wrap items-center gap-1 min-w-0">
              {propagation.entries.map((entry, idx) => (
                <button
                  key={`${entry.filePath}:${entry.line ?? idx}`}
                  type="button"
                  onClick={() => openFileChip(entry.filePath)}
                  title={entry.raw}
                  className="inline-flex max-w-full items-center gap-1 rounded-xs bg-bg-200/75 hover:bg-bg-200 border border-border-200/45 px-1.5 py-0.5 font-mono text-[length:var(--fs-xxs)] text-text-200 hover:text-accent-main-100 transition-colors"
                >
                  {entry.symbols && <span className="text-accent-main-100 font-semibold truncate max-w-[140px]">{entry.symbols}</span>}
                  <span className="text-text-300 truncate max-w-[180px]">
                    {baseFileName(entry.filePath)}
                    {entry.line !== undefined ? `:${entry.line}` : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {propagation.entries.some(e => e.diagnostics.length > 0) && (
            <div className="mt-1.5 space-y-1 border-t border-border-200/35 pt-1.5">
              {propagation.entries
                .filter(e => e.diagnostics.length > 0)
                .map((entry, idx) => (
                  <div key={`${entry.filePath}:diag:${idx}`} className="font-mono text-[length:var(--fs-xxs)]">
                    <div className="text-text-300 font-medium">{entry.filePath}</div>
                    {entry.diagnostics.map((diag, dIdx) => (
                      <div key={dIdx} className="pl-2.5 text-danger-100 break-words">
                        ↳ {diag}
                      </div>
                    ))}
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
})

const ScopeDriftCard = memo(function ScopeDriftCard({ drift }: { drift: ChimeraScopeDrift }) {
  const { t } = useTranslation('message')
  const [expanded, setExpanded] = useState(false)
  const isUndeclaredTarget = drift.kind === 'undeclared-target'
  const refBadge = shortRef(drift.predesignId)

  return (
    <div
      data-testid="chimera-scope-drift"
      className="rounded-lg border border-warning-100/45 bg-warning-bg/40 px-3 py-2 text-[length:var(--fs-xs)]"
    >
      <div className="flex items-center gap-2">
        <ShieldAlertIcon size={14} className="shrink-0 text-warning-100" />
        <span className="font-medium text-warning-200 min-w-0 flex-1">
          {isUndeclaredTarget
            ? t('chimera.scopeUndeclaredTarget')
            : drift.deepestHops >= 2
              ? t('chimera.scopeDeepOmission', { hops: drift.deepestHops })
              : t('chimera.scopePropagationDrift')}
        </span>
        {refBadge && (
          <span className="shrink-0 rounded-xs bg-surface-elevated/75 border border-warning-100/25 px-1.5 py-0.5 font-mono text-[length:var(--fs-xxs)] text-text-300">
            {refBadge}
          </span>
        )}
        <button
          type="button"
          onClick={() => setExpanded(prev => !prev)}
          aria-expanded={expanded}
          className="shrink-0 p-0.5 rounded-xs text-text-400 hover:text-text-100 transition-colors"
          title={t('chimera.toggleScopeDetail')}
        >
          {expanded ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
        </button>
      </div>

      {drift.entries.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {drift.entries.map((entry, idx) => (
            <button
              key={`${entry.filePath}:${idx}`}
              type="button"
              onClick={() => openFileChip(entry.filePath)}
              title={entry.raw}
              className="inline-flex max-w-full items-center gap-1 rounded-xs bg-surface-elevated/85 hover:bg-surface-elevated border border-warning-100/35 px-1.5 py-0.5 font-mono text-[length:var(--fs-xxs)] text-text-100 hover:text-accent-main-100 transition-colors"
            >
              {entry.symbols && <span className="text-warning-200 font-semibold truncate max-w-[130px]">{entry.symbols}</span>}
              <span className="truncate max-w-[190px]">
                {entry.filePath}
                {entry.line !== undefined ? `:${entry.line}` : ''}
              </span>
              {entry.hops !== undefined && entry.hops >= 2 && (
                <span className="rounded-xs bg-warning-100/15 px-1 text-warning-100 font-sans font-medium">
                  {entry.hops}h
                </span>
              )}
            </button>
          ))}
          {drift.extraCount && drift.extraCount > 0 && (
            <span className="text-[length:var(--fs-xxs)] text-text-400 font-mono">+{drift.extraCount}</span>
          )}
        </div>
      )}

      {expanded && (
        <div className="mt-2 pt-1.5 border-t border-warning-100/20 space-y-1 text-[length:var(--fs-xxs)] text-text-300 leading-relaxed">
          {drift.declaredFiles.length > 0 && (
            <div>
              <span className="text-text-400">{t('chimera.declaredScope')}：</span>
              <span className="font-mono text-text-200">{drift.declaredFiles.join(', ')}</span>
            </div>
          )}
          <div className="whitespace-pre-wrap break-words font-mono text-text-300/90">{drift.rawText}</div>
        </div>
      )}
    </div>
  )
})
