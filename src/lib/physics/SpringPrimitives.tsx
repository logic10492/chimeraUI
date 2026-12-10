/**
 * Reusable Physics Motion UI Primitives
 *
 * - `<SpringPresence>` — drop-in interruptible enter/exit wrapper
 * - `<SpringCollapse>` — critically damped zero-overshoot height & opacity disclosure
 * - `<SpringSegmentedControl>` — precision segmented toggle with spring-driven sliding pill
 */

import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useSlidingIndicator, useSpringPresence, useSpringRef, type SpringTransformChannels } from './useSpring'
import type { SpringConfig, SpringPresetName } from './springSolver'

export interface SpringPresenceProps {
  show: boolean
  children: ReactNode
  className?: string
  from?: SpringTransformChannels
  to?: SpringTransformChannels
  spring?: SpringPresetName | Partial<SpringConfig>
}

export function SpringPresence({
  show,
  children,
  className = '',
  from,
  to,
  spring = 'popover',
}: SpringPresenceProps) {
  const { shouldRender, ref } = useSpringPresence<HTMLDivElement>(show, { from, to, spring })
  if (!shouldRender) return null
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  )
}

export interface SpringCollapseProps {
  open: boolean
  children: ReactNode
  className?: string
  spring?: SpringPresetName | Partial<SpringConfig>
  /** Unmount children after collapse settles (default: true) */
  unmountOnExit?: boolean
}

export function SpringCollapse({
  open,
  children,
  className = '',
  spring = 'collapse',
  unmountOnExit = true,
}: SpringCollapseProps) {
  const [mounted, setMounted] = useState(open)
  const outerRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const openRef = useRef(open)
  const firstMountRef = useRef(true)

  useLayoutEffect(() => {
    openRef.current = open
  }, [open])

  if (open && !mounted) {
    setMounted(true)
  }

  const heightSpring = useSpringRef(0, spring)

  useLayoutEffect(() => {
    const u1 = heightSpring.subscribe(h => {
      const outer = outerRef.current
      const inner = innerRef.current
      if (!outer) return
      const clamped = Math.max(0, h)
      outer.style.height = `${clamped.toFixed(1)}px`
      const targetH = inner?.offsetHeight || 1
      outer.style.opacity = `${Math.max(0, Math.min(1, clamped / Math.max(1, targetH))).toFixed(3)}`
    })
    const u2 = heightSpring.onRest(finalH => {
      const outer = outerRef.current
      if (openRef.current) {
        if (outer) {
          outer.style.height = 'auto'
          outer.style.opacity = '1'
          outer.style.overflow = ''
        }
      } else if (finalH <= 0.5) {
        if (outer) {
          outer.style.height = '0px'
          outer.style.opacity = '0'
        }
        if (unmountOnExit) {
          setMounted(false)
        }
      }
    })
    return () => {
      u1()
      u2()
    }
  }, [heightSpring, unmountOnExit])

  useLayoutEffect(() => {
    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return

    if (firstMountRef.current) {
      firstMountRef.current = false
      if (open) {
        outer.style.height = 'auto'
        outer.style.opacity = '1'
        heightSpring.jump(inner.offsetHeight)
      } else {
        outer.style.height = '0px'
        outer.style.opacity = '0'
        outer.style.overflow = 'hidden'
        heightSpring.jump(0)
      }
      return
    }

    const measuredHeight = inner.offsetHeight
    outer.style.overflow = 'hidden'

    if (open) {
      if (!heightSpring.isAnimating() && outer.offsetHeight === 0) {
        heightSpring.jump(0)
      }
      heightSpring.setTarget(measuredHeight, spring)
      if (!heightSpring.isAnimating()) {
        outer.style.height = 'auto'
        outer.style.opacity = '1'
        outer.style.overflow = ''
      }
    } else {
      if (!heightSpring.isAnimating()) {
        heightSpring.jump(outer.offsetHeight || measuredHeight)
      }
      heightSpring.setTarget(0, spring)
      if (!heightSpring.isAnimating() && unmountOnExit) {
        setMounted(false)
      }
    }
  }, [open, mounted, heightSpring, spring, unmountOnExit])

  if (unmountOnExit && !open && !mounted) return null

  return (
    <div ref={outerRef} className={className}>
      <div ref={innerRef}>{children}</div>
    </div>
  )
}

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
  title?: string
  disabled?: boolean
}

export interface SpringSegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (next: T) => void
  size?: 'xs' | 'sm'
  className?: string
  ariaLabel?: string
  itemRole?: 'button' | 'tab'
}

export const SpringSegmentedControl = memo(function SpringSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'xs',
  className = '',
  ariaLabel,
  itemRole = 'button',
}: SpringSegmentedControlProps<T>) {
  const { containerRef, indicatorRef } = useSlidingIndicator<HTMLDivElement, HTMLDivElement>(value, {
    spring: 'snappy',
    axis: 'x',
  })

  const heightClass = size === 'sm' ? 'h-7 text-[length:var(--fs-xs)]' : 'h-[22px] text-[length:var(--fs-xxs)]'
  const itemPadClass = size === 'sm' ? 'px-2.5' : 'px-2'

  return (
    <div
      ref={containerRef}
      role={itemRole === 'tab' ? 'tablist' : 'group'}
      aria-label={ariaLabel}
      className={`relative inline-flex items-center rounded-md bg-bg-200/70 p-0.5 border border-border-200/45 select-none shrink-0 ${heightClass} ${className}`}
    >
      <div
        ref={indicatorRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-[5px] bg-bg-000 shadow-xs border border-border-200/40 opacity-0"
      />
      {options.map(option => {
        const isActive = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role={itemRole === 'tab' ? 'tab' : undefined}
            data-indicator-key={option.value}
            aria-selected={itemRole === 'tab' ? isActive : undefined}
            aria-pressed={itemRole === 'button' ? isActive : undefined}
            disabled={option.disabled}
            title={option.title}
            onClick={() => {
              if (!option.disabled && option.value !== value) {
                onChange(option.value)
              }
            }}
            className={`relative z-10 inline-flex h-full items-center justify-center gap-1 rounded-[5px] font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${itemPadClass} ${
              isActive ? 'text-text-100' : 'text-text-400 hover:text-text-200'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}) as <T extends string>(props: SpringSegmentedControlProps<T>) => React.JSX.Element
