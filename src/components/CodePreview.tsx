import { useMemo, useSyncExternalStore } from 'react'
import type { Extension } from '@codemirror/state'
import { CodeMirrorReadonly, type CodeSelectionSnapshot } from './CodeMirrorReadonly'
import {
  codeLineHeight,
  createGitGutterExtension,
  type GitLineChangeKind,
  type TargetLineRange,
} from './codeMirrorReadonlyExtensions'
import { useSyntaxHighlightRef } from '../hooks/useSyntaxHighlight'
import { themeStore } from '../store/themeStore'

export type { CodeSelectionSnapshot } from './CodeMirrorReadonly'

interface CodePreviewProps {
  code: string
  language: string
  maxHeight?: number
  isResizing?: boolean
  isVisible?: boolean
  wordWrap?: boolean
  targetLine?: number | null
  targetKey?: string
  targetRanges?: readonly TargetLineRange[]
  gitLineChanges?: ReadonlyMap<number, GitLineChangeKind>
  onSelectionSnapshot?: (snapshot: CodeSelectionSnapshot | null) => void
  /** 追加的 CodeMirror 扩展（如流式光标 streamingCaretExtension） */
  extraExtensions?: Extension[]
}

export function CodePreview({
  code,
  language,
  maxHeight,
  isResizing = false,
  isVisible = true,
  wordWrap,
  targetLine,
  targetKey,
  targetRanges,
  gitLineChanges,
  onSelectionSnapshot,
  extraExtensions,
}: CodePreviewProps) {
  const { codeWordWrap, codeFontScale } = useSyncExternalStore(themeStore.subscribe, themeStore.getSnapshot)
  const resolvedWordWrap = wordWrap ?? codeWordWrap
  const { tokensRef, version } = useSyntaxHighlightRef(code, {
    lang: language,
    enabled: language !== 'text',
  })

  const mergedExtensions = useMemo(() => {
    const list: Extension[] = []
    if (gitLineChanges && gitLineChanges.size > 0) {
      list.push(createGitGutterExtension(gitLineChanges))
    }
    if (extraExtensions && extraExtensions.length > 0) {
      list.push(...extraExtensions)
    }
    return list
  }, [extraExtensions, gitLineChanges])

  return (
    <CodeMirrorReadonly
      code={code}
      tokensRef={tokensRef}
      tokensVersion={version}
      wordWrap={resolvedWordWrap}
      lineHeight={codeLineHeight(codeFontScale)}
      maxHeight={maxHeight}
      isResizing={isResizing}
      isVisible={isVisible}
      targetLine={targetLine}
      targetKey={targetKey}
      targetRanges={targetRanges}
      extraExtensions={mergedExtensions}
      onSelectionSnapshot={onSelectionSnapshot}
    />
  )
}
