/**
 * React Hooks for Chimera Physics Animation System
 *
 * Designed for high-frequency streaming UIs:
 * - `useSpringRef` / `useSpringStyle` / `useSlidingIndicator` mutate DOM styles
 *   imperatively inside rAF so animations run at 60-120fps with ZERO React re-renders.
 * - `useSpringPresence` handles interruptible mount/unmount with velocity conservation:
 *   reopening an exiting element mid-flight smoothly reverses direction instead of snapping.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import { SpringValue } from './springLoop'
import type { SpringConfig, SpringPresetName } from './springSolver'

/**
 * Imperative SpringValue bound to component lifecycle (zero React re-renders).
 */
export function useSpringRef(
  initialValue: number,
  config: SpringPresetName | Partial<SpringConfig> = 'snappy',
): SpringValue {
  const [spring] = useState(() => new SpringValue(initialValue, config))

  useEffect(() => {
    return () => {
      spring.destroy()
    }
  }, [spring])

  return spring
}

/**
 * Reactive spring value (triggers React state updates; use for SVG gauges, counters, etc.).
 */
export function useSpringValue(
  target: number,
  config: SpringPresetName | Partial<SpringConfig> = 'snappy',
): number {
  const spring = useSpringRef(target, config)
  const subscribe = useCallback((onStoreChange: () => void) => spring.subscribe(() => onStoreChange()), [spring])
  const getSnapshot = useCallback(() => spring.get(), [spring])
  const value = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

  useLayoutEffect(() => {
    spring.setTarget(target, config)
  }, [spring, target, config])

  return value
}

export interface SpringTransformChannels {
  opacity?: number
  x?: number
  y?: number
  scale?: number
  scaleX?: number
  scaleY?: number
}

function applyTransformChannels(el: HTMLElement, channels: SpringTransformChannels) {
  if (channels.opacity !== undefined) {
    el.style.opacity = `${Math.max(0, Math.min(1, channels.opacity)).toFixed(4)}`
  }
  const transforms: string[] = []
  if (channels.x !== undefined || channels.y !== undefined) {
    const x = (channels.x ?? 0).toFixed(2)
    const y = (channels.y ?? 0).toFixed(2)
    transforms.push(`translate3d(${x}px, ${y}px, 0)`)
  }
  if (channels.scale !== undefined) {
    transforms.push(`scale(${Math.max(0.001, channels.scale).toFixed(4)})`)
  } else {
    if (channels.scaleX !== undefined) transforms.push(`scaleX(${Math.max(0.001, channels.scaleX).toFixed(4)})`)
    if (channels.scaleY !== undefined) transforms.push(`scaleY(${Math.max(0.001, channels.scaleY).toFixed(4)})`)
  }
  if (transforms.length > 0) {
    el.style.transform = transforms.join(' ')
  }
}

export interface UseSpringPresenceOptions {
  /** Initial / exit visual channels (default: { opacity: 0, scale: 0.96, y: 4 }) */
  from?: SpringTransformChannels
  /** Active visual channels (default: { opacity: 1, scale: 1, y: 0 }) */
  to?: SpringTransformChannels
  /** Physics preset or custom config (default: 'popover') */
  spring?: SpringPresetName | Partial<SpringConfig>
}

function interpolateChannel(a: number | undefined, b: number | undefined, progress: number): number | undefined {
  if (a === undefined && b === undefined) return undefined
  const start = a ?? 1
  const end = b ?? 1
  return start + (end - start) * progress
}

/**
 * Interruptible physics-driven mount/unmount presence hook.
 *
 * Drives a single scalar progress spring `p` between 0 (exited) and 1 (entered)
 * and interpolates transform/opacity channels directly onto `ref.current.style`.
 * Unmounts cleanly only when `!show` AND the spring reaches rest at 0.
 */
export function useSpringPresence<T extends HTMLElement = HTMLDivElement>(
  show: boolean,
  options: UseSpringPresenceOptions = {},
) {
  const {
    from = { opacity: 0, scale: 0.96, y: 4 },
    to = { opacity: 1, scale: 1, y: 0 },
    spring: springConfig = 'popover',
  } = options

  const [mounted, setMounted] = useState(show)
  const ref = useRef<T>(null)
  const showRef = useRef(show)
  const channelsRef = useRef({ from, to })

  // Mount synchronously during render when `show` turns true
  if (show && !mounted) {
    setMounted(true)
  }

  const progressSpring = useSpringRef(show ? 1 : 0, springConfig)

  useLayoutEffect(() => {
    showRef.current = show
    channelsRef.current = { from, to }
  }, [from, show, to])

  const syncDom = useCallback(
    (progress: number) => {
      const el = ref.current
      if (!el) return
      const { from: f, to: t } = channelsRef.current
      applyTransformChannels(el, {
        opacity: interpolateChannel(f.opacity, t.opacity, progress),
        x: interpolateChannel(f.x, t.x, progress),
        y: interpolateChannel(f.y, t.y, progress),
        scale: interpolateChannel(f.scale, t.scale, progress),
        scaleX: interpolateChannel(f.scaleX, t.scaleX, progress),
        scaleY: interpolateChannel(f.scaleY, t.scaleY, progress),
      })
    },
    [],
  )

  useLayoutEffect(() => {
    const unsubscribeUpdate = progressSpring.subscribe(p => {
      syncDom(p)
    })
    const unsubscribeRest = progressSpring.onRest(finalValue => {
      syncDom(finalValue)
      if (!showRef.current && finalValue <= 0.01) {
        setMounted(false)
      }
    })
    return () => {
      unsubscribeUpdate()
      unsubscribeRest()
    }
  }, [progressSpring, syncDom])

  useLayoutEffect(() => {
    if (!mounted) return
    if (show) {
      // If freshly mounted from closed state, ensure initial DOM matches current progress (0)
      if (progressSpring.get() <= 0.01 && !progressSpring.isAnimating()) {
        syncDom(0)
      }
      progressSpring.setTarget(1, springConfig)
    } else {
      progressSpring.setTarget(0, springConfig)
      if (!progressSpring.isAnimating() && progressSpring.get() <= 0.01) {
        setMounted(false)
      }
    }
  }, [show, mounted, progressSpring, springConfig, syncDom])

  return {
    shouldRender: show || mounted,
    ref,
    spring: progressSpring,
  }
}

export interface SlidingIndicatorRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Shared-layout sliding pill / underline indicator driven by dual springs (x + width).
 *
 * Attach `containerRef` to a `position: relative` tablist / segmented bar, mark items
 * with `data-indicator-key="<key>"`, and bind `indicatorRef` to the floating indicator div.
 */
export function useSlidingIndicator<
  TContainer extends HTMLElement = HTMLDivElement,
  TIndicator extends HTMLElement = HTMLDivElement,
>(
  activeKey: string | null | undefined,
  options: {
    spring?: SpringPresetName | Partial<SpringConfig>
    axis?: 'x' | 'both'
  } = {},
): {
  containerRef: RefObject<TContainer | null>
  indicatorRef: RefObject<TIndicator | null>
  remeasure: () => void
} {
  const { spring: springConfig = 'snappy', axis = 'x' } = options
  const containerRef = useRef<TContainer>(null)
  const indicatorRef = useRef<TIndicator>(null)
  const hasMeasuredOnceRef = useRef(false)

  const xSpring = useSpringRef(0, springConfig)
  const ySpring = useSpringRef(0, springConfig)
  const wSpring = useSpringRef(0, springConfig)
  const hSpring = useSpringRef(0, springConfig)

  const writeStyle = useCallback(() => {
    const el = indicatorRef.current
    if (!el) return
    const x = xSpring.get()
    const y = axis === 'both' ? ySpring.get() : 0
    const w = Math.max(0, wSpring.get())
    el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`
    el.style.width = `${w.toFixed(2)}px`
    if (axis === 'both') {
      el.style.height = `${Math.max(0, hSpring.get()).toFixed(2)}px`
    }
  }, [axis, hSpring, wSpring, xSpring, ySpring])

  useLayoutEffect(() => {
    const u1 = xSpring.subscribe(writeStyle)
    const u2 = wSpring.subscribe(writeStyle)
    const u3 = axis === 'both' ? ySpring.subscribe(writeStyle) : () => {}
    const u4 = axis === 'both' ? hSpring.subscribe(writeStyle) : () => {}
    return () => {
      u1()
      u2()
      u3()
      u4()
    }
  }, [axis, hSpring, wSpring, writeStyle, xSpring, ySpring])

  const measure = useCallback(
    (animateTransition: boolean) => {
      const container = containerRef.current
      const indicator = indicatorRef.current
      if (!container || !indicator) return

      if (!activeKey) {
        indicator.style.opacity = '0'
        hasMeasuredOnceRef.current = false
        return
      }

      const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(activeKey) : activeKey.replace(/"/g, '\\"')
      const target = container.querySelector<HTMLElement>(`[data-indicator-key="${escaped}"]`)
      if (!target) {
        indicator.style.opacity = '0'
        return
      }

      // Use offsetLeft/offsetWidth relative to container when offsetParent matches, else bounding rects + scrollLeft
      const containerRect = container.getBoundingClientRect()
      const targetRect = target.getBoundingClientRect()
      if (targetRect.width <= 0 && target.offsetWidth <= 0) {
        indicator.style.opacity = '0'
        return
      }

      const x = targetRect.left - containerRect.left + container.scrollLeft
      const y = targetRect.top - containerRect.top + container.scrollTop
      const w = targetRect.width || target.offsetWidth
      const h = targetRect.height || target.offsetHeight

      indicator.style.opacity = '1'

      if (!hasMeasuredOnceRef.current || !animateTransition) {
        hasMeasuredOnceRef.current = true
        xSpring.jump(x)
        ySpring.jump(y)
        wSpring.jump(w)
        hSpring.jump(h)
        writeStyle()
      } else {
        xSpring.setTarget(x, springConfig)
        wSpring.setTarget(w, springConfig)
        if (axis === 'both') {
          ySpring.setTarget(y, springConfig)
          hSpring.setTarget(h, springConfig)
        }
      }
    },
    [activeKey, axis, hSpring, springConfig, wSpring, writeStyle, xSpring, ySpring],
  )

  useLayoutEffect(() => {
    measure(true)
  }, [measure])

  useEffect(() => {
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measure(false))
    ro.observe(container)
    return () => ro.disconnect()
  }, [measure])

  const remeasure = useCallback(() => measure(false), [measure])

  return { containerRef, indicatorRef, remeasure }
}
