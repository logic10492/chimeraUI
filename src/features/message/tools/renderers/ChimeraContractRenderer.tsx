import { memo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChimeraMarkIcon,
  FolderIcon,
  ShieldCheckIcon,
} from '../../../../components/Icons'
import { ContentBlock } from '../../../../components/ContentBlock'
import { layoutStore } from '../../../../store/layoutStore'
import type { ToolRendererProps } from '../types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

function baseFileName(filePath: string): string {
  return filePath.split(/[\\/]/).filter(Boolean).at(-1) ?? filePath
}

function openFileChip(filePath: string) {
  if (!filePath) return
  layoutStore.openFilePreview({ path: filePath, name: baseFileName(filePath) })
}

function shortTypedRef(ref: string | undefined): string | undefined {
  if (!ref) return undefined
  const [prefix, id] = ref.split(':')
  if (!id) return ref
  return id.length > 10 ? `${prefix}:${id.slice(-7)}` : ref
}

export const ChimeraContractRenderer = memo(function ChimeraContractRenderer({
  part,
  data,
  onFullscreenChange,
}: ToolRendererProps) {
  const { t } = useTranslation('message')
  const lower = part.tool.toLowerCase()

  if (data.error) {
    return (
      <ContentBlock
        stateKey={`message:${part.messageID}:tool:${part.id}:chimera-error`}
        label={t('defaultRenderer.error')}
        content={data.error}
        variant="error"
        onFullscreenChange={onFullscreenChange}
      />
    )
  }

  if (lower === 'chimera_predesign') {
    return <PredesignBlueprintCard part={part} data={data} />
  }

  if (lower === 'chimera_audit' || lower === 'chimera_audit_recent') {
    return <AuditCloseoutCard part={part} data={data} />
  }

  return <ObligationsLedgerCard part={part} data={data} />
})

// ============================================
// 1. Predesign Blueprint Card
// ============================================

const PredesignBlueprintCard = memo(function PredesignBlueprintCard({ part, data }: ToolRendererProps) {
  const { t } = useTranslation('message')
  const [showRaw, setShowRaw] = useState(false)
  const meta = isRecord(part.state.metadata) ? part.state.metadata : undefined
  const input = isRecord(part.state.input) ? part.state.input : undefined

  const intent =
    (typeof meta?.intent === 'string' && meta.intent.trim()) ||
    (typeof input?.intent === 'string' && input.intent.trim()) ||
    ''
  const files = asStringArray(meta?.files).length > 0 ? asStringArray(meta?.files) : asStringArray(input?.files)
  const symbols = asStringArray(input?.symbols)
  const fileDependents = asStringArray(meta?.fileDependents)
  const seedCount = Array.isArray(meta?.seeds) ? meta.seeds.length : symbols.length
  const impactedCount = Array.isArray(meta?.impacted) ? meta.impacted.length : 0
  const ref = typeof meta?.ref === 'string' ? shortTypedRef(meta.ref) : undefined
  const rawOutput = typeof part.state.output === 'string' ? part.state.output : data.output
  const hasConflict = rawOutput?.includes('CONFLICT:') ?? false

  return (
    <div
      data-testid="chimera-blueprint-card"
      className="rounded-lg border border-accent-brand/35 bg-surface-elevated/80 overflow-hidden text-[length:var(--fs-sm)] shadow-sm"
    >
      <div className="px-3 py-2 flex items-center gap-2 border-b border-border-200/45 bg-accent-brand/8">
        <ChimeraMarkIcon size={15} className="shrink-0 text-accent-main-100" />
        <span className="font-medium text-text-100">{t('chimera.blueprintTitle')}</span>
        {hasConflict && (
          <span className="rounded-xs bg-warning-100/15 px-1.5 py-0.5 text-[length:var(--fs-xxs)] font-medium text-warning-100">
            {t('chimera.claimQueued')}
          </span>
        )}
        {ref && (
          <span className="ml-auto shrink-0 rounded-xs bg-bg-200/70 px-1.5 py-0.5 font-mono text-[length:var(--fs-xxs)] text-text-400">
            {ref}
          </span>
        )}
      </div>

      <div className="px-3 py-2.5 space-y-2.5">
        {intent && <p className="m-0 text-[length:var(--fs-sm)] text-text-100 leading-relaxed">{intent}</p>}

        {files.length > 0 && (
          <div className="space-y-1">
            <div className="text-[length:var(--fs-xxs)] font-medium uppercase tracking-wider text-text-400">
              {t('chimera.declaredFiles', { count: files.length })}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {files.map(file => (
                <button
                  key={file}
                  type="button"
                  onClick={() => openFileChip(file)}
                  title={file}
                  className="inline-flex items-center gap-1 rounded-xs bg-bg-200/70 hover:bg-bg-200 border border-border-200/55 px-2 py-0.5 font-mono text-[length:var(--fs-xs)] text-text-200 hover:text-accent-main-100 transition-colors"
                >
                  <FolderIcon size={11} className="shrink-0 text-accent-brand" />
                  <span className="truncate max-w-[240px]">{file}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {(seedCount > 0 || fileDependents.length > 0 || impactedCount > 0) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[length:var(--fs-xs)] text-text-400">
            {seedCount > 0 && (
              <span className="rounded-xs bg-bg-200/55 px-1.5 py-0.5 font-mono tabular-nums">
                {t('chimera.seedsCount', { count: seedCount })}
              </span>
            )}
            {fileDependents.length > 0 && (
              <span className="rounded-xs bg-bg-200/55 px-1.5 py-0.5 font-mono tabular-nums">
                {t('chimera.dependentsCount', { count: fileDependents.length })}
              </span>
            )}
            {impactedCount > 0 && (
              <span className="rounded-xs bg-bg-200/55 px-1.5 py-0.5 font-mono tabular-nums">
                {t('chimera.impactedSymbolsCount', { count: impactedCount })}
              </span>
            )}
          </div>
        )}

        {rawOutput && (
          <div>
            <button
              type="button"
              onClick={() => setShowRaw(prev => !prev)}
              className="inline-flex items-center gap-1 text-[length:var(--fs-xxs)] text-text-400 hover:text-text-200 transition-colors"
            >
              {showRaw ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />}
              {t('chimera.rawEvidence')}
            </button>
            {showRaw && (
              <pre className="mt-1.5 max-h-52 overflow-auto custom-scrollbar whitespace-pre-wrap break-words rounded-md bg-bg-200/55 p-2 font-mono text-[length:var(--fs-xs)] text-text-300">
                {rawOutput}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  )
})

// ============================================
// 2. Audit Closeout Card
// ============================================

const AuditCloseoutCard = memo(function AuditCloseoutCard({ part, data }: ToolRendererProps) {
  const { t } = useTranslation('message')
  const [showRaw, setShowRaw] = useState(false)
  const meta = isRecord(part.state.metadata) ? part.state.metadata : undefined
  const changedFiles = asStringArray(meta?.changedFiles)
  const fileDependents = asStringArray(meta?.fileDependents)
  const obligations = Array.isArray(meta?.obligations) ? meta.obligations.filter(isRecord) : []
  const pendingCount = obligations.filter(item => item.status === 'pending' || item.status === 'claimed').length
  const ref = typeof meta?.ref === 'string' ? shortTypedRef(meta.ref) : undefined
  const rawOutput = typeof part.state.output === 'string' ? part.state.output : data.output
  const releasedMatch = rawOutput?.match(/Released\s+(\d+)\s+edit-intent claim\(s\)/i)
  const releasedCount = releasedMatch ? Number(releasedMatch[1]) : 0
  const isClean = pendingCount === 0

  return (
    <div
      data-testid="chimera-audit-card"
      className={`rounded-lg border overflow-hidden text-[length:var(--fs-sm)] ${
        isClean
          ? 'border-accent-secondary-100/35 bg-surface-elevated/75'
          : 'border-warning-100/40 bg-warning-bg/35'
      }`}
    >
      <div
        className={`px-3 py-2 flex items-center gap-2 border-b ${
          isClean
            ? 'border-border-200/45 bg-accent-secondary-100/10'
            : 'border-warning-100/20 bg-warning-100/10'
        }`}
      >
        <ShieldCheckIcon
          size={14}
          className={`shrink-0 ${isClean ? 'text-accent-secondary-100' : 'text-warning-100'}`}
        />
        <span className="font-medium text-text-100">
          {part.tool.toLowerCase() === 'chimera_audit_recent' ? t('chimera.auditCloseoutTitle') : t('chimera.auditTitle')}
        </span>
        <span
          className={`rounded-xs px-1.5 py-0.5 text-[length:var(--fs-xxs)] font-medium ${
            isClean
              ? 'bg-accent-secondary-100/15 text-accent-secondary-100'
              : 'bg-warning-100/20 text-warning-200'
          }`}
        >
          {isClean ? t('chimera.auditClean') : t('chimera.auditPendingObligations', { count: pendingCount })}
        </span>
        {releasedCount > 0 && (
          <span className="rounded-xs bg-bg-200/70 px-1.5 py-0.5 text-[length:var(--fs-xxs)] text-text-300">
            {t('chimera.claimsReleased', { count: releasedCount })}
          </span>
        )}
        {ref && (
          <span className="ml-auto shrink-0 rounded-xs bg-bg-200/70 px-1.5 py-0.5 font-mono text-[length:var(--fs-xxs)] text-text-400">
            {ref}
          </span>
        )}
      </div>

      <div className="px-3 py-2 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[length:var(--fs-xs)] text-text-300">
          {changedFiles.length > 0 && (
            <span className="rounded-xs bg-bg-200/60 px-1.5 py-0.5 font-mono tabular-nums">
              {t('chimera.changedFilesCount', { count: changedFiles.length })}
            </span>
          )}
          {fileDependents.length > 0 && (
            <span className="rounded-xs bg-bg-200/60 px-1.5 py-0.5 font-mono tabular-nums">
              {t('chimera.dependentsCount', { count: fileDependents.length })}
            </span>
          )}
          {changedFiles.slice(0, 4).map(file => (
            <button
              key={file}
              type="button"
              onClick={() => openFileChip(file)}
              className="rounded-xs bg-bg-200/45 hover:bg-bg-200 px-1.5 py-0.5 font-mono text-[length:var(--fs-xxs)] text-text-300 hover:text-accent-main-100 transition-colors"
            >
              {baseFileName(file)}
            </button>
          ))}
        </div>

        {rawOutput && (
          <div>
            <button
              type="button"
              onClick={() => setShowRaw(prev => !prev)}
              className="inline-flex items-center gap-1 text-[length:var(--fs-xxs)] text-text-400 hover:text-text-200 transition-colors"
            >
              {showRaw ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />}
              {t('chimera.rawEvidence')}
            </button>
            {showRaw && (
              <pre className="mt-1.5 max-h-52 overflow-auto custom-scrollbar whitespace-pre-wrap break-words rounded-md bg-bg-200/55 p-2 font-mono text-[length:var(--fs-xs)] text-text-300">
                {rawOutput}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  )
})

// ============================================
// 3. Obligations Ledger Card
// ============================================

const ObligationsLedgerCard = memo(function ObligationsLedgerCard({ part, data }: ToolRendererProps) {
  const { t } = useTranslation('message')
  const [showRaw, setShowRaw] = useState(false)
  const meta = isRecord(part.state.metadata) ? part.state.metadata : undefined
  const counts = isRecord(meta?.counts) ? meta.counts : undefined
  const obligations = Array.isArray(meta?.obligations) ? meta.obligations.filter(isRecord) : []
  const rawOutput = typeof part.state.output === 'string' ? part.state.output : data.output

  const pending = typeof counts?.pending === 'number' ? counts.pending : 0
  const claimed = typeof counts?.claimed === 'number' ? counts.claimed : 0
  const resolved = typeof counts?.resolved === 'number' ? counts.resolved : 0
  const ignored = typeof counts?.ignored === 'number' ? counts.ignored : 0

  return (
    <div
      data-testid="chimera-obligations-card"
      className="rounded-lg border border-border-200/55 bg-surface-elevated/75 overflow-hidden text-[length:var(--fs-sm)]"
    >
      <div className="px-3 py-2 flex flex-wrap items-center gap-2 border-b border-border-200/40 bg-bg-200/35">
        <ChimeraMarkIcon size={14} className="shrink-0 text-accent-main-100" />
        <span className="font-medium text-text-100">{t('chimera.obligationsTitle')}</span>
        {counts && (
          <div className="ml-auto flex items-center gap-1.5 font-mono text-[length:var(--fs-xxs)] tabular-nums">
            {pending > 0 && (
              <span className="rounded-xs bg-warning-100/15 px-1.5 py-0.5 text-warning-100">
                {t('chimera.obPending', { count: pending })}
              </span>
            )}
            {claimed > 0 && (
              <span className="rounded-xs bg-accent-main-100/15 px-1.5 py-0.5 text-accent-main-100">
                {t('chimera.obClaimed', { count: claimed })}
              </span>
            )}
            {resolved > 0 && (
              <span className="rounded-xs bg-accent-secondary-100/15 px-1.5 py-0.5 text-accent-secondary-100">
                <CheckIcon size={10} className="inline mr-0.5" />
                {resolved}
              </span>
            )}
            {ignored > 0 && <span className="text-text-400">−{ignored}</span>}
            {pending === 0 && claimed === 0 && resolved === 0 && (
              <span className="text-accent-secondary-100">{t('chimera.auditClean')}</span>
            )}
          </div>
        )}
      </div>

      <div className="px-3 py-2 space-y-1.5">
        {obligations.slice(0, 6).map((item, idx) => {
          const status = typeof item.status === 'string' ? item.status : 'pending'
          const filePath =
            typeof item.filePath === 'string'
              ? item.filePath
              : typeof item.targetFile === 'string'
                ? item.targetFile
                : undefined
          const summary =
            typeof item.summary === 'string'
              ? item.summary
              : typeof item.reason === 'string'
                ? item.reason
                : typeof item.rule === 'string'
                  ? item.rule
                  : typeof item.id === 'string'
                    ? item.id
                    : `#${idx + 1}`

          return (
            <div
              key={typeof item.id === 'string' ? item.id : idx}
              className="flex items-center gap-2 rounded-md bg-bg-200/40 px-2 py-1 text-[length:var(--fs-xs)]"
            >
              <span
                className={`shrink-0 rounded-xs px-1.5 py-0.5 font-mono text-[length:var(--fs-xxs)] ${
                  status === 'resolved'
                    ? 'bg-accent-secondary-100/15 text-accent-secondary-100'
                    : status === 'claimed'
                      ? 'bg-accent-main-100/15 text-accent-main-100'
                      : status === 'ignored' || status === 'stale'
                        ? 'bg-bg-300 text-text-400'
                        : 'bg-warning-100/15 text-warning-100'
                }`}
              >
                {status}
              </span>
              {filePath && (
                <button
                  type="button"
                  onClick={() => openFileChip(filePath)}
                  className="shrink-0 font-mono text-text-200 hover:text-accent-main-100 transition-colors"
                >
                  {baseFileName(filePath)}
                </button>
              )}
              <span className="min-w-0 flex-1 truncate text-text-300">{summary}</span>
            </div>
          )
        })}

        {rawOutput && (
          <div>
            <button
              type="button"
              onClick={() => setShowRaw(prev => !prev)}
              className="inline-flex items-center gap-1 text-[length:var(--fs-xxs)] text-text-400 hover:text-text-200 transition-colors"
            >
              {showRaw ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />}
              {t('chimera.rawEvidence')}
            </button>
            {showRaw && (
              <pre className="mt-1.5 max-h-48 overflow-auto custom-scrollbar whitespace-pre-wrap break-words rounded-md bg-bg-200/55 p-2 font-mono text-[length:var(--fs-xs)] text-text-300">
                {rawOutput}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  )
})
