import { memo, useCallback, useEffect, useState, useRef, type ReactNode, type WheelEvent as ReactWheelEvent } from 'react'
import { CloseIcon } from './Icons'
import { getMaterialIconUrl } from '../utils/materialIcons'
import { getInternalDragSnapshot, startInternalDrag, subscribeInternalDrag, subscribeInternalDrop } from '../lib/internalDragCore'
import { useDragEdgeAutoScroll } from '../hooks/useDragEdgeAutoScroll'
import { useSlidingIndicator } from '../lib/physics'

export interface PreviewTabsBarItem {
  id: string
  title: string
  closeTitle: string
  iconPath?: string
  label: ReactNode
  pinned?: boolean
}

interface PreviewTabsBarProps {
  items: PreviewTabsBarItem[]
  activeId: string | null
  closeAllTitle: string
  onActivate: (id: string) => void
  onDoubleClick?: (id: string) => void
  onClose: (id: string) => void
  onCloseAll: () => void
  onReorder: (draggedId: string, targetId: string) => void
  leadingActions?: ReactNode
  rightActions?: ReactNode
  tabWidthClassName?: string
}

export const PreviewTabsBar = memo(function PreviewTabsBar({
  items,
  activeId,
  closeAllTitle,
  onActivate,
  onDoubleClick,
  onClose,
  onCloseAll,
  onReorder,
  leadingActions,
  rightActions,
  tabWidthClassName = 'w-40 max-w-40',
}: PreviewTabsBarProps) {
  const tabsScrollRef = useRef<HTMLDivElement>(null)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)

  const { containerRef: stripRef, indicatorRef } = useSlidingIndicator<HTMLDivElement, HTMLDivElement>(activeId, {
    spring: 'snappy',
    axis: 'x',
  })

  useDragEdgeAutoScroll(tabsScrollRef, {
    payloadKind: 'preview-tab',
  })

  useEffect(() => {
    return subscribeInternalDrag(() => {
      const active = getInternalDragSnapshot().active
      if (!active || active.payload.kind !== 'preview-tab') {
        setDraggedId(null)
        setDragOverId(null)
        return
      }

      setDraggedId(active.payload.id)
      const target = document.elementFromPoint(active.current.x, active.current.y)?.closest<HTMLElement>('[data-preview-tab-id]')
      const targetId = target?.dataset.previewTabId
      setDragOverId(targetId && targetId !== active.payload.id ? targetId : null)
    })
  }, [])

  useEffect(() => {
    return subscribeInternalDrop(event => {
      if (event.payload.kind !== 'preview-tab') return
      const target = document.elementFromPoint(event.point.x, event.point.y)?.closest<HTMLElement>('[data-preview-tab-id]')
      const targetId = target?.dataset.previewTabId
      if (targetId && targetId !== event.payload.id) {
        onReorder(event.payload.id, targetId)
      }
      setDraggedId(null)
      setDragOverId(null)
    })
  }, [onReorder])

  const handleTabsWheel = useCallback((event: ReactWheelEvent<HTMLDivElement>) => {
    const container = tabsScrollRef.current
    if (!container || container.scrollWidth <= container.clientWidth) return

    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY
    if (delta === 0) return

    event.preventDefault()
    container.scrollLeft += delta
  }, [])

  return (
    <div className="relative flex items-center justify-between shrink-0 bg-bg-200/60 h-[32px] border-b border-border-200/35">
      {leadingActions && (
        <div className="flex items-center gap-0.5 shrink-0 pl-1.5 pr-1 h-full border-r border-border-200/30">
          {leadingActions}
        </div>
      )}

      <div
        ref={tabsScrollRef}
        onWheel={handleTabsWheel}
        className="min-w-0 flex-1 h-full overflow-x-auto overflow-y-hidden no-scrollbar"
      >
        <div ref={stripRef} className="relative flex min-w-max items-center h-full gap-0 px-0.5">
          {/* Physics spring sliding accent indicator */}
          <div
            ref={indicatorRef}
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 h-[2px] rounded-full bg-accent-main-100 z-20 opacity-0"
          />

          {items.map(item => {
            const isActive = item.id === activeId
            const isDragOver = dragOverId === item.id && draggedId !== item.id
            const isPreviewSlot = item.pinned === false

            return (
              <div
                key={item.id}
                data-preview-tab-id={item.id}
                data-indicator-key={item.id}
                onPointerDown={event => {
                  const target = event.target as HTMLElement
                  if (target.closest('button') && target.closest('[data-close-tab]')) return
                  startInternalDrag(event, { kind: 'preview-tab', id: item.id })
                }}
                onDoubleClick={onDoubleClick ? () => onDoubleClick(item.id) : undefined}
                className={
                  isActive
                    ? `tab-active relative z-10 mx-px flex h-full ${tabWidthClassName} shrink-0 select-none items-center gap-1 bg-bg-100 text-text-100`
                    : `relative mx-px flex h-[25px] ${tabWidthClassName} shrink-0 select-none items-center gap-1 overflow-hidden rounded-md border-x-[5px] border-transparent bg-transparent text-text-400 hover:bg-bg-200/55 hover:text-text-100 transition-colors ${isDragOver ? 'bg-accent-main-100/10' : ''}`
                }
                title={item.title}
              >
                <button
                  type="button"
                  onClick={() => onActivate(item.id)}
                  className={`flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 overflow-hidden pl-2.5 pr-1 text-left ${
                    isPreviewSlot ? 'italic opacity-90' : ''
                  }`}
                >
                  {item.iconPath && (
                    <img
                      src={getMaterialIconUrl(item.iconPath, 'file')}
                      alt=""
                      width={13}
                      height={13}
                      draggable={false}
                      className="shrink-0"
                      onError={e => {
                        e.currentTarget.style.visibility = 'hidden'
                      }}
                    />
                  )}
                  {item.label}
                </button>
                <button
                  type="button"
                  data-close-tab
                  onClick={event => {
                    event.stopPropagation()
                    onClose(item.id)
                  }}
                  className="mr-1.5 shrink-0 rounded p-1 text-text-500 hover:bg-bg-300 hover:text-text-100 transition-colors"
                  title={item.closeTitle}
                >
                  <CloseIcon size={10} />
                </button>
              </div>
            )
          })}
        </div>
      </div>

      <div className="flex items-center gap-0.5 shrink-0 px-1.5 h-full border-l border-border-200/25">
        {rightActions}
        <button
          type="button"
          onClick={onCloseAll}
          className="p-1 text-text-400 hover:text-text-100 hover:bg-bg-300/50 rounded transition-colors shrink-0"
          title={closeAllTitle}
        >
          <CloseIcon size={12} />
        </button>
      </div>
    </div>
  )
})
