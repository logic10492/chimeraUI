import { memo, useState, useCallback, useRef, useLayoutEffect, useEffect } from 'react'
import { useInputCapabilities } from '../../hooks/useInputCapabilities'
import { useSpringRef } from '../../lib/physics'

const ANIMATION_EASE = 'ease-[cubic-bezier(0.25,1,0.5,1)]'
const ANIMATION_DURATION = 'duration-300'

interface ResizablePanelProps {
  position: 'right'
  isOpen: boolean
  overlay?: boolean
  overlayBackdrop?: boolean
  size: number
  minSize?: number
  maxSize?: number
  onSizeChange: (size: number) => void
  onClose: () => void
  children: React.ReactNode
  className?: string
}

export const ResizablePanel = memo(function ResizablePanel({
  isOpen,
  overlay = false,
  overlayBackdrop = true,
  size,
  minSize = 300,
  maxSize = 800,
  onSizeChange,
  onClose,
  children,
  className = '',
}: ResizablePanelProps) {
  const { preferTouchUi, hasCoarsePointer, hasTouch } = useInputCapabilities()
  const touchCapable = preferTouchUi || hasCoarsePointer || hasTouch
  const [isResizing, setIsResizing] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const rafRef = useRef<number>(0)
  const effectiveSize = Math.min(Math.max(size, minSize), maxSize)
  const targetWidth = isOpen ? effectiveSize : 0
  const currentSizeRef = useRef(targetWidth)
  const isResizingRef = useRef(isResizing)
  const firstMountRef = useRef(true)
  const springDispatchedResizeRef = useRef(false)

  // Imperative spring drives docked panel width (narrow <-> expanded <-> closed) with velocity conservation
  const widthSpring = useSpringRef(targetWidth, 'panel')

  const pointerHandlersRef = useRef<{
    move: ((e: PointerEvent) => void) | null
    up: (() => void) | null
  }>({ move: null, up: null })

  useEffect(() => {
    isResizingRef.current = isResizing
  }, [isResizing])

  useLayoutEffect(() => {
    if (overlay) return
    const unsubUpdate = widthSpring.subscribe(w => {
      const panel = panelRef.current
      if (!panel || isResizingRef.current) return
      const clamped = Math.max(0, w)
      panel.style.width = `${clamped.toFixed(1)}px`
      currentSizeRef.current = clamped
    })
    const unsubRest = widthSpring.onRest(finalW => {
      const panel = panelRef.current
      if (panel && !isResizingRef.current) {
        const rounded = Math.max(0, Math.round(finalW))
        panel.style.width = `${rounded}px`
        currentSizeRef.current = rounded
      }
      if (springDispatchedResizeRef.current) {
        springDispatchedResizeRef.current = false
        window.dispatchEvent(new CustomEvent('panel-resize-end'))
      }
    })
    return () => {
      unsubUpdate()
      unsubRest()
    }
  }, [overlay, widthSpring])

  useLayoutEffect(() => {
    if (overlay || !panelRef.current) return
    if (isResizingRef.current) return

    if (firstMountRef.current) {
      firstMountRef.current = false
      widthSpring.jump(targetWidth)
      panelRef.current.style.width = `${targetWidth}px`
      currentSizeRef.current = targetWidth
      return
    }

    const delta = Math.abs(currentSizeRef.current - targetWidth)
    if (delta > 1 && !springDispatchedResizeRef.current) {
      springDispatchedResizeRef.current = true
      window.dispatchEvent(new CustomEvent('panel-resize-start'))
    }
    widthSpring.setTarget(targetWidth, 'panel')
    if (!widthSpring.isAnimating()) {
      panelRef.current.style.width = `${targetWidth}px`
      currentSizeRef.current = targetWidth
      if (springDispatchedResizeRef.current) {
        springDispatchedResizeRef.current = false
        window.dispatchEvent(new CustomEvent('panel-resize-end'))
      }
    }
  }, [targetWidth, overlay, widthSpring])

  const startResizing = useCallback(
    (e: React.PointerEvent) => {
      if (!e.isPrimary) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.preventDefault()

      const panel = panelRef.current
      const content = contentRef.current
      if (!panel || !content) return

      widthSpring.stop()
      springDispatchedResizeRef.current = false
      setIsResizing(true)
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'

      window.dispatchEvent(new CustomEvent('panel-resize-start'))

      const startX = e.clientX
      const startSize = currentSizeRef.current || effectiveSize

      const handlePointerMove = (moveEvent: PointerEvent) => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current)

        rafRef.current = requestAnimationFrame(() => {
          const delta = startX - moveEvent.clientX
          const nextSize = Math.min(Math.max(startSize + delta, minSize), maxSize)

          panel.style.width = `${nextSize}px`
          currentSizeRef.current = nextSize
          widthSpring.jump(nextSize)
        })
      }

      const handlePointerUp = () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current)

        if (content) {
          window.dispatchEvent(new CustomEvent('panel-resize-end'))
        }

        setIsResizing(false)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
        document.removeEventListener('pointermove', handlePointerMove)
        document.removeEventListener('pointerup', handlePointerUp)
        document.removeEventListener('pointercancel', handlePointerUp)
        pointerHandlersRef.current = { move: null, up: null }

        onSizeChange(Math.round(currentSizeRef.current))
      }

      pointerHandlersRef.current = { move: handlePointerMove, up: handlePointerUp }

      document.addEventListener('pointermove', handlePointerMove)
      document.addEventListener('pointerup', handlePointerUp)
      document.addEventListener('pointercancel', handlePointerUp)
    },
    [effectiveSize, minSize, maxSize, onSizeChange, widthSpring],
  )

  useEffect(() => {
    return () => {
      const { move: pointerMove, up: pointerUp } = pointerHandlersRef.current
      if (pointerMove) document.removeEventListener('pointermove', pointerMove)
      if (pointerUp) {
        document.removeEventListener('pointerup', pointerUp)
        document.removeEventListener('pointercancel', pointerUp)
      }

      if (rafRef.current) cancelAnimationFrame(rafRef.current)

      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [])

  const containerClass = `flex flex-col bg-surface-panel overflow-hidden min-w-0 ${className}`

  if (overlay) {
    return (
      <>
        {overlayBackdrop && (
          <div
            className={`
              fixed left-0 right-0 bg-[hsl(var(--always-black)/0.5)] z-[99]
              transition-opacity ${ANIMATION_DURATION} ease-out
              ${isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}
            `}
            style={{ top: 'calc(var(--safe-area-inset-top, 0px) + var(--desktop-titlebar-height, 0px))', left: 0, right: 0, bottom: 0 }}
            onClick={onClose}
          />
        )}

        <div
          ref={panelRef}
          className={`
            ${containerClass} fixed left-0 right-0 z-[100] w-full bg-surface-panel
            transition-transform ${ANIMATION_DURATION} ${ANIMATION_EASE}
            ${isOpen ? 'translate-x-0' : 'translate-x-full'}
          `}
          style={
            {
              top: 'calc(var(--safe-area-inset-top, 0px) + var(--desktop-titlebar-height, 0px))',
              height: 'calc(100% - var(--safe-area-inset-top, 0px) - var(--desktop-titlebar-height, 0px))',
            } as React.CSSProperties
          }
        >
          <div ref={contentRef} className="flex-1 flex flex-col min-h-0 min-w-0 w-full h-full relative bg-surface-panel pb-[var(--safe-area-inset-bottom)]">
            {children}
          </div>
        </div>
      </>
    )
  }

  const desktopLayoutClass = `relative h-full min-w-0 shrink-0 ${isOpen ? 'border-l border-border-200/45' : ''}`

  return (
    <div
      ref={panelRef}
      className={`${containerClass} ${desktopLayoutClass}`}
    >
      <div
        className={`absolute top-0 left-0 bottom-0 ${touchCapable ? 'w-4 touch-none' : 'w-1.5'} cursor-col-resize z-50 bg-transparent`}
        onPointerDown={startResizing}
      >
        <div
          aria-hidden="true"
          className={`absolute top-0 bottom-0 left-0 transition-colors ${touchCapable ? 'w-1 rounded-full' : 'w-full'} ${
            isResizing ? 'bg-accent-main-100' : 'bg-transparent hover:bg-accent-main-100/50'
          }`}
        />
      </div>

      {isResizing && <div className="absolute inset-0 z-40 bg-transparent pointer-events-auto" />}

      <div ref={contentRef} className="absolute inset-0 flex flex-col min-h-0 min-w-0 w-full h-full pb-[var(--safe-area-inset-bottom)]">
        {children}
      </div>
    </div>
  )
})
