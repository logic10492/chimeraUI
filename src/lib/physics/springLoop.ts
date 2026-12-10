/**
 * Shared RequestAnimationFrame Spring Scheduler & Imperative SpringValue
 *
 * Drives all active springs from a single rAF loop with zero React render
 * overhead during flight, automatic idle sleep when all springs settle,
 * and automatic prefers-reduced-motion / theme-switch instant snap.
 */

import {
  resolveSpringConfig,
  stepSpring,
  type SpringConfig,
  type SpringPresetName,
} from './springSolver'

const MAX_FRAME_DT_SECONDS = 0.064

type Tickable = {
  tick(dtSeconds: number): boolean
}

let reducedMotionQuery: MediaQueryList | null = null
let reducedMotionCached = false
let reducedMotionInitialized = false

function initReducedMotionListener() {
  if (reducedMotionInitialized || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return
  }
  reducedMotionInitialized = true
  try {
    reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotionCached = reducedMotionQuery.matches
    const onChange = (event: MediaQueryListEvent) => {
      reducedMotionCached = event.matches
    }
    if (typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', onChange)
    }
  } catch {
    reducedMotionCached = false
  }
}

export function shouldSkipPhysicsAnimation(): boolean {
  initReducedMotionListener()
  if (reducedMotionCached) return true
  if (typeof document !== 'undefined') {
    if (document.documentElement.classList.contains('disable-transitions')) return true
  }
  return false
}

class SpringScheduler {
  private active = new Set<Tickable>()
  private rafId: number | null = null
  private lastTimeMs: number | null = null

  add(item: Tickable) {
    this.active.add(item)
    this.ensureRunning()
  }

  remove(item: Tickable) {
    this.active.delete(item)
    if (this.active.size === 0 && this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
      this.lastTimeMs = null
    }
  }

  get activeCount(): number {
    return this.active.size
  }

  private ensureRunning() {
    if (this.rafId !== null) return
    if (typeof requestAnimationFrame !== 'function') {
      // Fallback for non-browser environments: step immediately to completion
      this.flushSync()
      return
    }
    this.lastTimeMs = null
    this.rafId = requestAnimationFrame(this.onFrame)
  }

  private onFrame = (nowMs: number) => {
    this.rafId = null
    const rawDt = this.lastTimeMs === null ? 1 / 60 : (nowMs - this.lastTimeMs) / 1000
    this.lastTimeMs = nowMs
    const dt = rawDt <= 0 ? 1 / 60 : Math.min(Math.max(rawDt, 1 / 240), MAX_FRAME_DT_SECONDS)

    const snapshot = Array.from(this.active)
    for (const item of snapshot) {
      if (!this.active.has(item)) continue
      const keepAlive = item.tick(dt)
      if (!keepAlive) {
        this.active.delete(item)
      }
    }

    if (this.active.size > 0) {
      this.rafId = requestAnimationFrame(this.onFrame)
    } else {
      this.lastTimeMs = null
    }
  }

  /** Test / SSR helper: advance all active springs by `dtSeconds` */
  stepManual(dtSeconds: number) {
    const snapshot = Array.from(this.active)
    for (const item of snapshot) {
      if (!this.active.has(item)) continue
      const keepAlive = item.tick(dtSeconds)
      if (!keepAlive) {
        this.active.delete(item)
      }
    }
  }

  private flushSync() {
    let guard = 0
    while (this.active.size > 0 && guard++ < 600) {
      this.stepManual(1 / 60)
    }
  }
}

export const springScheduler = new SpringScheduler()

export type SpringSubscriber = (value: number, velocity: number) => void
export type SpringRestCallback = (finalValue: number) => void

export class SpringValue implements Tickable {
  private value: number
  private velocity = 0
  private target: number
  private config: SpringConfig
  private animating = false
  private subscribers = new Set<SpringSubscriber>()
  private restListeners = new Set<SpringRestCallback>()

  constructor(initialValue: number, config?: SpringPresetName | Partial<SpringConfig>) {
    this.value = initialValue
    this.target = initialValue
    this.config = resolveSpringConfig(config)
  }

  get(): number {
    return this.value
  }

  getVelocity(): number {
    return this.velocity
  }

  getTarget(): number {
    return this.target
  }

  isAnimating(): boolean {
    return this.animating
  }

  setConfig(config: SpringPresetName | Partial<SpringConfig>) {
    this.config = resolveSpringConfig(config)
  }

  /**
   * Update target while preserving instantaneous velocity (interruptible motion).
   */
  setTarget(nextTarget: number, configOverride?: SpringPresetName | Partial<SpringConfig>) {
    if (!Number.isFinite(nextTarget)) return
    if (configOverride) {
      this.config = resolveSpringConfig(configOverride)
    }
    this.target = nextTarget

    if (shouldSkipPhysicsAnimation()) {
      this.jump(nextTarget)
      return
    }

    const restDisp = this.config.restDisplacementThreshold ?? 0.01
    const restVel = this.config.restVelocityThreshold ?? 0.05
    if (Math.abs(this.target - this.value) <= restDisp && Math.abs(this.velocity) <= restVel) {
      const changed = this.value !== nextTarget || this.velocity !== 0 || this.animating
      this.value = nextTarget
      this.velocity = 0
      this.animating = false
      springScheduler.remove(this)
      if (changed) {
        this.emitUpdate()
        this.emitRest()
      }
      return
    }

    this.animating = true
    springScheduler.add(this)
  }

  /**
   * Teleport immediately to `nextValue` and zero out velocity (e.g. during active pointer drag).
   */
  jump(nextValue: number) {
    if (!Number.isFinite(nextValue)) return
    const wasAnimating = this.animating
    const changed = this.value !== nextValue || this.velocity !== 0
    this.value = nextValue
    this.target = nextValue
    this.velocity = 0
    this.animating = false
    springScheduler.remove(this)
    if (changed) {
      this.emitUpdate()
    }
    if (wasAnimating) {
      this.emitRest()
    }
  }

  /**
   * Inject an instantaneous velocity impulse (units/sec), e.g. from drag release or tactile bump.
   */
  impulse(velocityDelta: number) {
    if (!Number.isFinite(velocityDelta) || velocityDelta === 0) return
    if (shouldSkipPhysicsAnimation()) return
    this.velocity += velocityDelta
    this.animating = true
    springScheduler.add(this)
  }

  stop() {
    if (!this.animating) return
    this.target = this.value
    this.velocity = 0
    this.animating = false
    springScheduler.remove(this)
    this.emitRest()
  }

  destroy() {
    springScheduler.remove(this)
    this.animating = false
    this.subscribers.clear()
    this.restListeners.clear()
  }

  subscribe(fn: SpringSubscriber): () => void {
    this.subscribers.add(fn)
    return () => this.subscribers.delete(fn)
  }

  onRest(fn: SpringRestCallback): () => void {
    this.restListeners.add(fn)
    return () => this.restListeners.delete(fn)
  }

  tick(dtSeconds: number): boolean {
    if (shouldSkipPhysicsAnimation()) {
      this.value = this.target
      this.velocity = 0
      this.animating = false
      this.emitUpdate()
      this.emitRest()
      return false
    }

    const next = stepSpring(this.value, this.velocity, this.target, dtSeconds, this.config)
    this.value = next.value
    this.velocity = next.velocity
    this.emitUpdate()

    if (next.settled) {
      this.animating = false
      this.emitRest()
      return false
    }
    return true
  }

  private emitUpdate() {
    for (const fn of this.subscribers) {
      fn(this.value, this.velocity)
    }
  }

  private emitRest() {
    for (const fn of this.restListeners) {
      fn(this.value)
    }
  }
}
