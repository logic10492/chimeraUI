import { describe, expect, it } from 'vitest'
import { getTerminalTheme } from './Terminal.utils'

const ANSI_KEYS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
] as const

// 亮色主题的代码 fallback 背景；测试环境拿不到 CSS 变量时 getTerminalTheme 会走它。
const FALLBACK_BG = '#f5f3ef'
// 最坏情况：纯白背景，任何亮色背景上的文字都可能落到这里。
const WHITE_BG = '#ffffff'
const MIN_CONTRAST = 4.5

function parseHex(hex: string): [number, number, number] {
  const value = hex.replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(value)) throw new Error(`not a 6-digit hex color: ${hex}`)
  return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16)) as [number, number, number]
}

function channelLuminance(channel: number): number {
  const c = channel / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex)
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b)
}

function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(foreground)
  const b = relativeLuminance(background)
  const lighter = Math.max(a, b)
  const darker = Math.min(a, b)
  return (lighter + 0.05) / (darker + 0.05)
}

describe('getTerminalTheme light palette', () => {
  const theme = getTerminalTheme(false)

  it('uses the code fallback background when CSS variables are unavailable', () => {
    expect(theme.background.toLowerCase()).toBe(FALLBACK_BG)
  })

  it.each(ANSI_KEYS)('%s is readable on light backgrounds', (key) => {
    const color = theme[key]
    expect(contrastRatio(color, FALLBACK_BG)).toBeGreaterThanOrEqual(MIN_CONTRAST)
    expect(contrastRatio(color, WHITE_BG)).toBeGreaterThanOrEqual(MIN_CONTRAST)
  })

  it('foreground is readable on light backgrounds', () => {
    expect(contrastRatio(theme.foreground, FALLBACK_BG)).toBeGreaterThanOrEqual(MIN_CONTRAST)
    expect(contrastRatio(theme.foreground, WHITE_BG)).toBeGreaterThanOrEqual(MIN_CONTRAST)
  })
})