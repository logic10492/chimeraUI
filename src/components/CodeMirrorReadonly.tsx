import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { EditorState, type Extension } from '@codemirror/state'
import { openSearchPanel } from '@codemirror/search'
import { EditorView } from '@codemirror/view'
import type { HighlightTokens } from '../hooks/useSyntaxHighlight'
import {
  clearTargetLine,
  createReadonlyCodeMirrorExtensions,
  dispatchShikiTokens,
  dispatchTargetLine,
  type TargetLineRange,
} from './codeMirrorReadonlyExtensions'
import { getLineCount, getLineNumberColumnWidth } from '../utils/lineNumberUtils'

export interface CodeSelectionSnapshot {
  startLine: number
  endLine: number
  selectedText: string
  anchorRect: { top: number; bottom: number; left: number; right: number; width: number }
}

interface CodeMirrorReadonlyProps {
  code: string
  tokensRef: React.RefObject<HighlightTokens | null>
  tokensVersion: number
  wordWrap: boolean
  lineHeight: number
  maxHeight?: number
  isResizing?: boolean
  isVisible?: boolean
  showLineNumbers?: boolean
  className?: string
  extraExtensions?: Extension[]
  targetLine?: number | null
  targetKey?: string
  targetRanges?: readonly TargetLineRange[]
  onSelectionSnapshot?: (snapshot: CodeSelectionSnapshot | null) => void
}

export function CodeMirrorReadonly({
  code,
  tokensRef,
  tokensVersion,
  wordWrap,
  lineHeight,
  maxHeight,
  isResizing = false,
  isVisible = true,
  showLineNumbers = true,
  className = '',
  extraExtensions = [],
  targetLine,
  targetKey,
  targetRanges = [],
  onSelectionSnapshot,
}: CodeMirrorReadonlyProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onSelectionRef = useRef(onSelectionSnapshot)
  const constrainedHeight = maxHeight !== undefined
  const lineNumberWidth = useMemo(() => getLineNumberColumnWidth(getLineCount(code)), [code])

  useLayoutEffect(() => {
    onSelectionRef.current = onSelectionSnapshot
  }, [onSelectionSnapshot])

  const emitSelectionSnapshot = useCallback(() => {
    const cb = onSelectionRef.current
    if (!cb) return
    const view = viewRef.current
    if (!view || !view.dom.isConnected) {
      cb(null)
      return
    }
    const range = view.state.selection.main
    if (range.empty) {
      cb(null)
      return
    }
    const selectedText = view.state.sliceDoc(range.from, range.to)
    if (!selectedText.trim()) {
      cb(null)
      return
    }
    const startLine = view.state.doc.lineAt(range.from).number
    const endPos = range.to > range.from && view.state.doc.sliceString(range.to - 1, range.to) === '\n' ? range.to - 1 : range.to
    const endLine = view.state.doc.lineAt(Math.max(range.from, endPos)).number
    const startCoords = view.coordsAtPos(range.from)
    const endCoords = view.coordsAtPos(range.to)
    const hostRect = view.dom.getBoundingClientRect()

    const anchorRect =
      startCoords && endCoords
        ? {
            top: Math.min(startCoords.top, endCoords.top),
            bottom: Math.max(startCoords.bottom, endCoords.bottom),
            left: Math.max(hostRect.left + 24, Math.min(startCoords.left, endCoords.left)),
            right: Math.min(hostRect.right - 12, Math.max(startCoords.right, endCoords.right)),
            width: Math.max(24, Math.abs(endCoords.right - startCoords.left)),
          }
        : {
            top: hostRect.top + 16,
            bottom: hostRect.top + 40,
            left: hostRect.left + 48,
            right: hostRect.left + 180,
            width: 132,
          }

    cb({
      startLine,
      endLine,
      selectedText,
      anchorRect,
    })
  }, [])

  const selectionWatcherExt = useMemo(
    () =>
      onSelectionSnapshot
        ? EditorView.updateListener.of(update => {
            if (update.selectionSet && update.state.selection.main.empty) {
              onSelectionSnapshot(null)
            }
          })
        : [],
    [onSelectionSnapshot],
  )

  const combinedExtraExtensions = useMemo(
    () => [...extraExtensions, selectionWatcherExt],
    [extraExtensions, selectionWatcherExt],
  )

  const extensions = useMemo(
    () =>
      createReadonlyCodeMirrorExtensions({
        wordWrap,
        lineHeight,
        showLineNumbers,
        maxHeight,
        editable: !constrainedHeight,
        lineNumberWidth,
        extraExtensions: combinedExtraExtensions,
      }),
    [wordWrap, lineHeight, showLineNumbers, maxHeight, constrainedHeight, lineNumberWidth, combinedExtraExtensions],
  )

  useLayoutEffect(() => {
    const host = hostRef.current
    if (!host) return

    const view = new EditorView({
      parent: host,
      state: EditorState.create({ doc: code, extensions }),
    })

    viewRef.current = view
    dispatchShikiTokens(view, tokensRef.current)

    const onScroll = () => onSelectionRef.current?.(null)
    view.scrollDOM.addEventListener('scroll', onScroll, { passive: true })

    return () => {
      view.scrollDOM.removeEventListener('scroll', onScroll)
      onSelectionRef.current?.(null)
      view.destroy()
      if (viewRef.current === view) viewRef.current = null
    }
  }, [code, extensions, tokensRef])

  useLayoutEffect(() => {
    const view = viewRef.current
    if (!view || !isVisible || !targetLine) return

    let disposed = false
    let frameId: number | null = null
    let clearTimerId: number | null = null

    frameId = requestAnimationFrame(() => {
      if (disposed || !view.dom.isConnected) return

      dispatchTargetLine(view, targetLine, targetRanges)
      clearTimerId = window.setTimeout(() => {
        if (!disposed) clearTargetLine(view)
      }, 1600)
    })

    return () => {
      disposed = true
      if (frameId !== null) cancelAnimationFrame(frameId)
      if (clearTimerId !== null) clearTimeout(clearTimerId)
      if (viewRef.current === view) clearTargetLine(view)
    }
  }, [code, isVisible, targetKey, targetLine, targetRanges])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    dispatchShikiTokens(view, tokensRef.current)
  }, [tokensRef, tokensVersion])

  useEffect(() => {
    const view = viewRef.current
    if (!view || !isVisible) return

    let secondFrameId: number | null = null
    const firstFrameId = requestAnimationFrame(() => {
      view.requestMeasure()
      secondFrameId = requestAnimationFrame(() => view.requestMeasure())
    })
    const transitionTimerId = window.setTimeout(() => view.requestMeasure(), 320)

    return () => {
      cancelAnimationFrame(firstFrameId)
      if (secondFrameId !== null) cancelAnimationFrame(secondFrameId)
      clearTimeout(transitionTimerId)
    }
  }, [isVisible])

  const handleKeyDownCapture = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      const view = viewRef.current
      if (!view) return
      event.preventDefault()
      openSearchPanel(view)
    }
  }, [])

  const handleMouseUp = useCallback(() => {
    if (!onSelectionRef.current) return
    requestAnimationFrame(emitSelectionSnapshot)
  }, [emitSelectionSnapshot])

  const handleKeyUp = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!onSelectionRef.current) return
      if (event.shiftKey || event.key === 'Escape') {
        requestAnimationFrame(emitSelectionSnapshot)
      }
    },
    [emitSelectionSnapshot],
  )

  return (
    <div
      className={`${constrainedHeight ? 'w-full overflow-hidden' : 'h-full min-h-0 w-full overflow-hidden'} font-mono text-[length:var(--fs-code)] ${className}`}
      data-resizing={isResizing ? 'true' : undefined}
      onKeyDownCapture={handleKeyDownCapture}
      onMouseUp={handleMouseUp}
      onKeyUp={handleKeyUp}
    >
      <div ref={hostRef} className={constrainedHeight ? '' : 'h-full min-h-0'} />
    </div>
  )
}
