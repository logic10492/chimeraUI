import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  SPRING_PRESETS,
  SpringPresence,
  SpringSegmentedControl,
  SpringValue,
  fromPerceptualSpring,
  springScheduler,
  stepSpring,
} from './index'

describe('Physics spring solver and runtime', () => {
  it('converges accurately across underdamped, critically damped, and overdamped regimes', () => {
    // Underdamped (bouncy)
    let val = 0
    let vel = 0
    let overshot = false
    for (let i = 0; i < 180; i++) {
      const next = stepSpring(val, vel, 100, 1 / 60, SPRING_PRESETS.bouncy)
      val = next.value
      vel = next.velocity
      if (val > 100.5) overshot = true
      if (next.settled) break
    }
    expect(overshot).toBe(true)
    expect(val).toBe(100)
    expect(vel).toBe(0)

    // Critically damped with clamp (zero overshoot)
    val = 0
    vel = 0
    for (let i = 0; i < 180; i++) {
      const next = stepSpring(val, vel, 100, 1 / 60, SPRING_PRESETS.collapse)
      expect(next.value).toBeLessThanOrEqual(100)
      val = next.value
      vel = next.velocity
      if (next.settled) break
    }
    expect(val).toBe(100)

    // Overdamped (zeta > 1)
    const overdamped = fromPerceptualSpring({ response: 0.3, dampingRatio: 1.4 })
    val = 0
    vel = 0
    for (let i = 0; i < 240; i++) {
      const next = stepSpring(val, vel, 50, 1 / 60, overdamped)
      expect(next.value).toBeLessThanOrEqual(50.001)
      val = next.value
      vel = next.velocity
      if (next.settled) break
    }
    expect(val).toBeCloseTo(50, 1)
  })

  it('remains unconditionally stable even on huge frame drops (e.g. 500ms dt)', () => {
    const step = stepSpring(0, 0, 880, 0.5, SPRING_PRESETS.panel)
    expect(Number.isFinite(step.value)).toBe(true)
    expect(Number.isFinite(step.velocity)).toBe(true)
    expect(Math.abs(step.value - 880)).toBeLessThan(50)
  })

  it('preserves instantaneous velocity when retargeted mid-flight', () => {
    const spring = new SpringValue(450, 'panel')
    spring.setTarget(880)

    // Advance 4 frames (~66ms) so spring builds strong positive velocity
    for (let i = 0; i < 4; i++) {
      springScheduler.stepManual(1 / 60)
    }

    const midPos = spring.get()
    const midVel = spring.getVelocity()
    expect(midPos).toBeGreaterThan(450)
    expect(midPos).toBeLessThan(880)
    expect(midVel).toBeGreaterThan(200)

    // Interrupt mid-flight back to 450 — velocity immediately before next tick is preserved!
    spring.setTarget(450)
    expect(spring.get()).toBe(midPos)
    expect(spring.getVelocity()).toBe(midVel)

    // Next frame carries forward momentum smoothly instead of discontinuous snap
    springScheduler.stepManual(1 / 120)
    expect(spring.getVelocity()).toBeLessThan(midVel)

    // Drive to rest
    for (let i = 0; i < 180 && spring.isAnimating(); i++) {
      springScheduler.stepManual(1 / 60)
    }
    expect(spring.get()).toBe(450)
    expect(spring.isAnimating()).toBe(false)
    spring.destroy()
  })

  it('mounts, animates, interrupts mid-exit, and unmounts SpringPresence cleanly', () => {
    const { rerender } = render(
      <SpringPresence show={false}>
        <div data-testid="floating-box">Hello</div>
      </SpringPresence>,
    )
    expect(screen.queryByTestId('floating-box')).not.toBeInTheDocument()

    rerender(
      <SpringPresence show={true}>
        <div data-testid="floating-box">Hello</div>
      </SpringPresence>,
    )
    expect(screen.getByTestId('floating-box')).toBeInTheDocument()

    act(() => {
      for (let i = 0; i < 30; i++) springScheduler.stepManual(1 / 60)
    })

    // Start exiting, step partway, then interrupt by reopening!
    rerender(
      <SpringPresence show={false}>
        <div data-testid="floating-box">Hello</div>
      </SpringPresence>,
    )
    act(() => {
      springScheduler.stepManual(1 / 60)
      springScheduler.stepManual(1 / 60)
    })
    expect(screen.getByTestId('floating-box')).toBeInTheDocument()

    rerender(
      <SpringPresence show={true}>
        <div data-testid="floating-box">Hello</div>
      </SpringPresence>,
    )
    act(() => {
      for (let i = 0; i < 60; i++) springScheduler.stepManual(1 / 60)
    })
    expect(screen.getByTestId('floating-box')).toBeInTheDocument()

    // Full exit unmounts once spring reaches rest at 0
    rerender(
      <SpringPresence show={false}>
        <div data-testid="floating-box">Hello</div>
      </SpringPresence>,
    )
    act(() => {
      for (let i = 0; i < 90; i++) springScheduler.stepManual(1 / 60)
    })
    expect(screen.queryByTestId('floating-box')).not.toBeInTheDocument()
  })

  it('switches options in SpringSegmentedControl', () => {
    const onChange = vi.fn()
    render(
      <SpringSegmentedControl
        options={[
          { value: 'code', label: 'Code' },
          { value: 'diff', label: 'Diff' },
        ]}
        value="code"
        onChange={onChange}
      />,
    )

    const diffBtn = screen.getByRole('button', { name: 'Diff' })
    expect(screen.getByRole('button', { name: 'Code' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(diffBtn)
    expect(onChange).toHaveBeenCalledWith('diff')
  })
})
