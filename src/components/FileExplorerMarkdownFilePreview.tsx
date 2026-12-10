import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CodePreview } from './CodePreview'
import { MarkdownRenderer } from './MarkdownRenderer'
import { SpringSegmentedControl } from '../lib/physics'
import type { MarkdownFilePreviewProps } from './FileExplorer.types'

export function MarkdownFilePreview({
  text,
  isResizing = false,
  targetLine,
  targetKey,
  targetRanges,
}: MarkdownFilePreviewProps) {
  const { t } = useTranslation(['components', 'common'])
  const [mode, setMode] = useState<'preview' | 'code' | 'split'>(targetLine ? 'code' : 'preview')

  const options = useMemo(
    () => [
      { value: 'preview' as const, label: t('common:preview') },
      { value: 'code' as const, label: t('common:code') },
      { value: 'split' as const, label: t('fileExplorer.viewSplit') },
    ],
    [t],
  )

  return (
    <div className="flex flex-col h-full">
      <div className="shrink-0 flex items-center justify-between px-2.5 py-1 border-b border-border-100/30 bg-bg-100/60">
        <SpringSegmentedControl options={options} value={mode} onChange={setMode} />
      </div>

      {mode === 'preview' ? (
        <div className="flex-1 min-h-0 overflow-auto panel-scrollbar px-5 py-4">
          <MarkdownRenderer content={text} />
        </div>
      ) : mode === 'code' ? (
        <div className="flex-1 min-h-0">
          <CodePreview
            code={text}
            language="markdown"
            isResizing={isResizing}
            targetLine={targetLine}
            targetKey={targetKey}
            targetRanges={targetRanges}
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-2 divide-x divide-border-200/40 overflow-hidden">
          <div className="min-h-0 min-w-0 overflow-hidden">
            <CodePreview
              code={text}
              language="markdown"
              isResizing={isResizing}
              targetLine={targetLine}
              targetKey={targetKey}
              targetRanges={targetRanges}
            />
          </div>
          <div className="min-h-0 min-w-0 overflow-auto panel-scrollbar px-4 py-3">
            <MarkdownRenderer content={text} />
          </div>
        </div>
      )}
    </div>
  )
}
