import type { MobileExtraKey, StickyModifiers } from './Terminal.types'

export const TERMINAL_FONT_FALLBACK =
  "'JetBrains Mono', 'Fira Code', 'SFMono-Regular', 'SF Mono', Menlo, 'Cascadia Code', Consolas, 'Noto Sans Mono CJK SC', 'Liberation Mono', 'Noto Sans Mono', 'Ubuntu Mono', 'WenQuanYi Micro Hei Mono', 'DejaVu Sans Mono', 'Noto Sans CJK SC', ui-monospace, monospace"

export function createStickyModifiers(): StickyModifiers {
  return { ctrl: false, alt: false }
}

export const MOBILE_EXTRA_KEY_ROWS: MobileExtraKey[][] = [
  [
    { label: 'ESC', data: '\x1b' },
    { label: '/', data: '/' },
    { label: '-', data: '-' },
    { label: 'HOME', data: '\x1b[H' },
    { label: '↑', data: '\x1b[A' },
    { label: 'END', data: '\x1b[F' },
    { label: 'PGUP', data: '\x1b[5~' },
  ],
  [
    { label: 'TAB', data: '\t' },
    { label: 'CTRL', modifier: 'ctrl' },
    { label: 'ALT', modifier: 'alt' },
    { label: '←', data: '\x1b[D' },
    { label: '↓', data: '\x1b[B' },
    { label: '→', data: '\x1b[C' },
    { label: 'PGDN', data: '\x1b[6~' },
  ],
]

export function toCtrlSequence(data: string): string {
  if (data.length !== 1) return data

  const upper = data.toUpperCase()
  if (upper >= 'A' && upper <= 'Z') {
    return String.fromCharCode(upper.charCodeAt(0) - 64)
  }

  switch (data) {
    case ' ':
    case '@':
    case '`':
      return '\x00'
    case '[':
      return '\x1b'
    case '\\':
      return '\x1c'
    case ']':
      return '\x1d'
    case '^':
      return '\x1e'
    case '_':
    case '/':
      return '\x1f'
    case '?':
      return '\x7f'
    default:
      return data
  }
}

export function hasStickyModifier(sticky: StickyModifiers): boolean {
  return sticky.ctrl || sticky.alt
}

export function isNativePasteShortcut(event: KeyboardEvent) {
  return (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'v'
}

export function applyStickyModifiers(data: string, sticky: StickyModifiers): string {
  let output = data
  if (sticky.ctrl) output = toCtrlSequence(output)
  if (sticky.alt) output = `\x1b${output}`
  return output
}

// ============================================
// 终端主题 - 动态派生自当前激活的 Chimera 主题 CSS 变量
// ============================================

export function getHSLColor(varName: string): string {
  if (typeof document === 'undefined') return ''
  const value = getComputedStyle(document.documentElement).getPropertyValue(varName).trim()
  if (!value) return ''

  const parts = value.split(/\s+/)
  if (parts.length < 3) return ''

  const h = parseFloat(parts[0])
  const s = parseFloat(parts[1]) / 100
  const l = parseFloat(parts[2]) / 100
  if (!Number.isFinite(h) || !Number.isFinite(s) || !Number.isFinite(l)) return ''

  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1)
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

export function getHSLColorWithAlpha(varName: string, alpha: number): string {
  const hex = getHSLColor(varName)
  if (!hex) return ''
  const clamped = Math.max(0, Math.min(1, alpha))
  const alphaHex = Math.round(clamped * 255)
    .toString(16)
    .padStart(2, '0')
  return `${hex}${alphaHex}`
}

export function getTerminalTheme(isDark: boolean) {
  const fgColor = getHSLColor('--text-100') || (isDark ? '#e8ecf4' : '#1b2030')
  // 背景色保持实体色值以保证 xterm 反转视频（\e[7m）前景色正常；视觉底色由外层下沉容器统一渲染。
  const bgColor = getHSLColor('--bg-100') || (isDark ? '#141720' : '#f5f3ef')
  const accentCursor = getHSLColor('--accent-brand') || getHSLColor('--accent-main-100')

  if (isDark) {
    return {
      background: bgColor,
      foreground: fgColor,
      cursor: accentCursor || '#f4b049',
      cursorAccent: bgColor,
      selectionBackground: getHSLColorWithAlpha('--accent-main-100', 0.3) || '#6982f54d',
      selectionInactiveBackground: getHSLColorWithAlpha('--accent-main-100', 0.16) || '#6982f529',
      // Chimera 冷钛金石板暗色调色板（高清晰度 ANSI 16 色）
      black: getHSLColor('--bg-300') || '#0f1219',
      red: '#f06874',
      green: '#4fcf97',
      yellow: '#f0b44c',
      blue: '#6ea8fe',
      magenta: '#c98bf8',
      cyan: '#4dd4d0',
      white: '#c6cddb',
      brightBlack: '#646e82',
      brightRed: '#ff858f',
      brightGreen: '#74e3b0',
      brightYellow: '#ffd075',
      brightBlue: '#8fc0ff',
      brightMagenta: '#dfaaff',
      brightCyan: '#75eae6',
      brightWhite: '#f4f7fc',
    }
  }

  return {
    background: bgColor,
    foreground: fgColor,
    cursor: getHSLColor('--accent-main-100') || '#2c4be0',
    cursorAccent: bgColor,
    selectionBackground: getHSLColorWithAlpha('--accent-main-100', 0.22) || '#3b5bdb38',
    selectionInactiveBackground: getHSLColorWithAlpha('--accent-main-100', 0.12) || '#3b5bdb1f',
    // 浅色模式全部 16 色对 #f5f3ef / #ffffff 背景均满足 WCAG >= 4.5:1 对比度
    black: '#24292f',
    red: '#c9242f',
    green: '#116329',
    yellow: '#4d2d00',
    blue: '#0550ae',
    magenta: '#7a3fbf',
    cyan: '#0f6b72',
    white: '#57606a',
    brightBlack: '#424a53',
    brightRed: '#a40e26',
    brightGreen: '#16692c',
    brightYellow: '#633c01',
    brightBlue: '#0757b8',
    brightMagenta: '#6639ba',
    brightCyan: '#106970',
    brightWhite: '#24292f',
  }
}

export function isDarkMode(): boolean {
  if (typeof document === 'undefined') return false
  const mode = document.documentElement.getAttribute('data-mode')
  if (mode === 'dark') return true
  if (mode === 'light') return false
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false
}
