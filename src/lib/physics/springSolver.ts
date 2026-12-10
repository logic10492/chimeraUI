/**
 * Analytical Damped Harmonic Oscillator (Spring Physics Solver)
 *
 * Solves m * x'' + c * x' + k * (x - target) = 0 in closed form across
 * underdamped (zeta < 1), critically damped (zeta = 1), and overdamped (zeta > 1)
 * regimes. Closed-form evaluation guarantees:
 *   1. Unconditional numerical stability for arbitrary frame delta dt
 *   2. Exact instantaneous velocity v(t) for seamless mid-flight retargeting
 */

export interface SpringConfig {
  /** Spring constant k (N/m). Higher = faster/stiffer. */
  stiffness: number
  /** Viscous damping coefficient c (N·s/m). Higher = less oscillation. */
  damping: number
  /** Mass m (kg). Higher = more inertia/momentum. Default: 1 */
  mass?: number
  /** Position settle threshold. Default: 0.01 */
  restDisplacementThreshold?: number
  /** Velocity settle threshold (units/sec). Default: 0.05 */
  restVelocityThreshold?: number
  /** Clamp output so it never overshoots past [initial, target] when true. Default: false */
  clamp?: boolean
}

export interface PerceptualSpringOptions {
  /** Perceptual duration / period in seconds (e.g. 0.28 for snappy UI, 0.38 for panels). */
  response: number
  /** Damping ratio zeta: 1 = critically damped (no bounce), 0.75-0.88 = crisp tactile, <0.7 = bouncy. */
  dampingRatio: number
  /** Optional mass (default 1). */
  mass?: number
  clamp?: boolean
}

export interface SpringStepState {
  value: number
  velocity: number
  settled: boolean
}

/**
 * Convert perceptual (SwiftUI-style) response & dampingRatio into physical { stiffness, damping, mass }.
 */
export function fromPerceptualSpring({
  response,
  dampingRatio,
  mass = 1,
  clamp = false,
}: PerceptualSpringOptions): SpringConfig {
  const safeResponse = Math.max(0.01, response)
  const safeDamping = Math.max(0.01, dampingRatio)
  const omega0 = (2 * Math.PI) / safeResponse
  const stiffness = omega0 * omega0 * mass
  const damping = 2 * safeDamping * omega0 * mass
  return { stiffness, damping, mass, clamp }
}

/**
 * Chimera Precision Instrument Spring Presets
 */
export const SPRING_PRESETS = {
  /** Heavy titanium drawer / panel width & split resize (zeta ~ 0.93, crisp launch, minimal overshoot) */
  panel: {
    stiffness: 380,
    damping: 36,
    mass: 1,
    restDisplacementThreshold: 0.25,
    restVelocityThreshold: 1.0,
  },
  /** Fast micro-interaction: sliding tab pills, segmented controls (zeta ~ 0.88) */
  snappy: {
    stiffness: 540,
    damping: 39,
    mass: 0.9,
    restDisplacementThreshold: 0.15,
    restVelocityThreshold: 0.8,
  },
  /** Tactile floating popover / selection toolbar / command palette entrance (zeta ~ 0.82) */
  popover: {
    stiffness: 480,
    damping: 32,
    mass: 0.85,
    restDisplacementThreshold: 0.002,
    restVelocityThreshold: 0.02,
  },
  /** Critically damped zero-overshoot spring for height collapse / opacity (zeta = 1.0) */
  collapse: {
    stiffness: 400,
    damping: 40,
    mass: 1,
    restDisplacementThreshold: 0.2,
    restVelocityThreshold: 0.8,
    clamp: true,
  },
  /** Expressive bounce for badges, pins, attention indicators (zeta ~ 0.62) */
  bouncy: {
    stiffness: 440,
    damping: 24,
    mass: 0.9,
    restDisplacementThreshold: 0.003,
    restVelocityThreshold: 0.03,
  },
  /** Calm ambient motion for large surface fades */
  gentle: {
    stiffness: 240,
    damping: 29,
    mass: 1.05,
    restDisplacementThreshold: 0.003,
    restVelocityThreshold: 0.02,
  },
} as const satisfies Record<string, SpringConfig>

export type SpringPresetName = keyof typeof SPRING_PRESETS

export function resolveSpringConfig(config?: SpringPresetName | Partial<SpringConfig>): SpringConfig {
  if (!config) return SPRING_PRESETS.snappy
  if (typeof config === 'string') return SPRING_PRESETS[config]
  return {
    stiffness: config.stiffness ?? SPRING_PRESETS.snappy.stiffness,
    damping: config.damping ?? SPRING_PRESETS.snappy.damping,
    mass: config.mass ?? 1,
    restDisplacementThreshold: config.restDisplacementThreshold ?? 0.01,
    restVelocityThreshold: config.restVelocityThreshold ?? 0.05,
    clamp: config.clamp ?? false,
  }
}

/**
 * Evaluate exact position and velocity after `dt` seconds from `(currentValue, currentVelocity)` toward `target`.
 */
export function stepSpring(
  currentValue: number,
  currentVelocity: number,
  target: number,
  dt: number,
  config: SpringConfig,
): SpringStepState {
  if (dt <= 0 || !Number.isFinite(dt)) {
    const settled =
      Math.abs(target - currentValue) <= (config.restDisplacementThreshold ?? 0.01) &&
      Math.abs(currentVelocity) <= (config.restVelocityThreshold ?? 0.05)
    return settled ? { value: target, velocity: 0, settled: true } : { value: currentValue, velocity: currentVelocity, settled: false }
  }

  const mass = Math.max(1e-4, config.mass ?? 1)
  const stiffness = Math.max(1e-4, config.stiffness)
  const damping = Math.max(0, config.damping)
  const restDisp = config.restDisplacementThreshold ?? 0.01
  const restVel = config.restVelocityThreshold ?? 0.05

  const x0 = currentValue - target
  const v0 = currentVelocity

  if (Math.abs(x0) <= restDisp && Math.abs(v0) <= restVel) {
    return { value: target, velocity: 0, settled: true }
  }

  const omega0 = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))

  let x: number
  let v: number

  if (zeta < 1 - 1e-5) {
    // Underdamped
    const omegaD = omega0 * Math.sqrt(1 - zeta * zeta)
    const decay = Math.exp(-zeta * omega0 * dt)
    const A = x0
    const B = (v0 + zeta * omega0 * x0) / omegaD
    const cos = Math.cos(omegaD * dt)
    const sin = Math.sin(omegaD * dt)

    x = decay * (A * cos + B * sin)
    v =
      decay *
      ((B * omegaD - A * zeta * omega0) * cos - (A * omegaD + B * zeta * omega0) * sin)
  } else if (zeta > 1 + 1e-5) {
    // Overdamped
    const root = Math.sqrt(zeta * zeta - 1)
    const r1 = -omega0 * (zeta - root)
    const r2 = -omega0 * (zeta + root)
    const B = (v0 - r1 * x0) / (r2 - r1)
    const A = x0 - B
    const e1 = Math.exp(r1 * dt)
    const e2 = Math.exp(r2 * dt)

    x = A * e1 + B * e2
    v = A * r1 * e1 + B * r2 * e2
  } else {
    // Critically damped (zeta ~= 1)
    const decay = Math.exp(-omega0 * dt)
    const A = x0
    const B = v0 + omega0 * x0

    x = decay * (A + B * dt)
    v = decay * (B - omega0 * (A + B * dt))
  }

  const nextValue = target + x
  const nextVelocity = v

  if (config.clamp && x0 !== 0) {
    const crossedTarget = (x0 < 0 && nextValue >= target) || (x0 > 0 && nextValue <= target)
    if (crossedTarget) {
      return { value: target, velocity: 0, settled: true }
    }
  }

  const isSettled = Math.abs(target - nextValue) <= restDisp && Math.abs(nextVelocity) <= restVel
  if (isSettled) {
    return { value: target, velocity: 0, settled: true }
  }

  return {
    value: nextValue,
    velocity: nextVelocity,
    settled: false,
  }
}
