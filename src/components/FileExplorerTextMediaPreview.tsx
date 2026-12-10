// ============================================
// Text Media Preview - 文本型可渲染媒体（如 SVG）
// 支持 Preview / Code 两种视图切换（物理弹簧胶囊指示器）
// ============================================

import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CodePreview } from './CodePreview'
import { ImagePreview } from './FileExplorerImagePreview'
import { SpringSegmentedControl } from '../lib/physics'
import type { TextMediaPreviewProps } from './FileExplorer.types'

export function TextMediaPreview({
  dataUrl,
  text,
  language,
  fileName,
  isResizing = false,
  targetLine,
  targetKey,
  targetRanges,
}: TextMediaPreviewProps) {
  const { t } = useTranslation(['components', 'common'])
  const [mode, setMode] = useState<'preview' | 'code'>(targetLine ? 'code' : 'preview')

  const options = useMemo(
    () => [
      { value: 'preview' as const, label: t('common:preview') },
      { value: 'code' as const, label: t('common:code') },
    ],
    [t],
  )

  return (
    <div className="flex flex-col h-full">
      <div className="shrink-0 flex items-center justify-between px-2.5 py-1 border-b border-border-100/30 bg-bg-100/60">
        <SpringSegmentedControl options={options} value={mode} onChange={setMode} />
      </div>
      {mode === 'preview' ? (
        <ImagePreview dataUrl={dataUrl} fileName={fileName} />
      ) : (
        <div className="flex-1 min-h-0">
          <CodePreview
            code={text}
            language={language}
            isResizing={isResizing}
            targetLine={targetLine}
            targetKey={targetKey}
            targetRanges={targetRanges}
          />
        </div>
      )}
    </div>
  )
}
