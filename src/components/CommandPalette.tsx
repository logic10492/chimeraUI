/**
 * CommandPalette - 命令面板 + 快速打开文件 (Quick Open)
 * 纯键盘操作的核心入口，接入物理弹簧入场/退场与滑动分段切换
 */

import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { SearchIcon } from './Icons'
import { formatKeybinding, parseKeybinding } from '../store/keybindingStore'
import { searchFiles } from '../api/file'
import { getMaterialIconUrl } from '../utils/materialIcons'
import { SpringSegmentedControl, useSpringPresence } from '../lib/physics'

// ============================================
// Types
// ============================================

export type CommandPaletteMode = 'commands' | 'files'

export interface CommandItem {
  id: string
  label: string
  description?: string
  shortcut?: string // 快捷键显示文本
  category?: string
  icon?: React.ReactNode
  action: () => void
  when?: () => boolean // 条件可见
}

interface CommandPaletteProps {
  isOpen: boolean
  onClose: () => void
  commands: CommandItem[]
  initialMode?: CommandPaletteMode
  directory?: string
  onSelectFile?: (path: string) => void
}

// ============================================
// Kbd Component - 单个按键显示
// ============================================

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd
      className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 
                    text-[length:var(--fs-xs)] font-mono font-medium leading-none
                    bg-bg-100 text-text-300 border border-border-200 rounded
                    shadow-[0_1px_0_0_var(--border-200)]"
    >
      {children}
    </kbd>
  )
}

function ShortcutDisplay({ shortcut }: { shortcut: string }) {
  const parsed = parseKeybinding(shortcut)
  const formatted = formatKeybinding(parsed)
  const parts = formatted.split(' + ')

  return (
    <div className="flex items-center gap-0.5">
      {parts.map((part, i) => (
        <Kbd key={i}>{part}</Kbd>
      ))}
    </div>
  )
}

// ============================================
// CommandPalette Component
// ============================================

export function CommandPalette({
  isOpen,
  onClose,
  commands,
  initialMode = 'commands',
  directory,
  onSelectFile,
}: CommandPaletteProps) {
  const { t } = useTranslation(['components', 'common'])
  const canSearchFiles = Boolean(directory && onSelectFile)
  const [mode, setMode] = useState<CommandPaletteMode>(canSearchFiles && initialMode === 'files' ? 'files' : 'commands')
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [fileResults, setFileResults] = useState<string[]>([])
  const [filesLoading, setFilesLoading] = useState(false)
  const fileReqIdRef = useRef(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const { shouldRender, ref: cardRef } = useSpringPresence<HTMLDivElement>(isOpen, {
    from: { opacity: 0, scale: 0.975, y: -10 },
    to: { opacity: 1, scale: 1, y: 0 },
    spring: 'popover',
  })

  // Reset query & mode on open
  useEffect(() => {
    let frameId: number | null = null

    if (isOpen) {
      const nextMode: CommandPaletteMode = canSearchFiles && initialMode === 'files' ? 'files' : 'commands'
      frameId = requestAnimationFrame(() => {
        setMode(nextMode)
        setQuery('')
        setSelectedIndex(0)
        inputRef.current?.focus()
      })
    }

    return () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
      }
    }
  }, [isOpen, initialMode, canSearchFiles])

  // File search effect when in 'files' mode
  useEffect(() => {
    if (!isOpen || mode !== 'files' || !directory) {
      fileReqIdRef.current += 1
      return
    }

    const reqId = ++fileReqIdRef.current
    const trimmed = query.trim()
    const delay = trimmed ? 100 : 0
    const timer = window.setTimeout(() => {
      setFilesLoading(true)
      searchFiles(trimmed, { directory, type: 'file', limit: 60 })
        .then(paths => {
          if (reqId !== fileReqIdRef.current) return
          setFileResults(paths)
        })
        .catch(() => {
          if (reqId !== fileReqIdRef.current) return
          setFileResults([])
        })
        .finally(() => {
          if (reqId === fileReqIdRef.current) {
            setFilesLoading(false)
          }
        })
    }, delay)

    return () => window.clearTimeout(timer)
  }, [directory, isOpen, mode, query])

  // Filter commands
  const filteredCommands = useMemo(() => {
    const visible = commands.filter(cmd => !cmd.when || cmd.when())

    if (!query.trim()) return visible

    const q = query.toLowerCase()
    return visible
      .filter(
        cmd =>
          cmd.label.toLowerCase().includes(q) ||
          cmd.description?.toLowerCase().includes(q) ||
          cmd.category?.toLowerCase().includes(q) ||
          cmd.id.toLowerCase().includes(q),
      )
      .sort((a, b) => {
        const aStart = a.label.toLowerCase().startsWith(q) ? 0 : 1
        const bStart = b.label.toLowerCase().startsWith(q) ? 0 : 1
        return aStart - bStart
      })
  }, [commands, query])

  const itemCount = mode === 'files' ? fileResults.length : filteredCommands.length
  const activeIndex = itemCount === 0 ? 0 : Math.min(selectedIndex, itemCount - 1)

  const executeCommand = useCallback(
    (cmd: CommandItem) => {
      onClose()
      requestAnimationFrame(() => cmd.action())
    },
    [onClose],
  )

  const executeFileSelect = useCallback(
    (path: string) => {
      if (!onSelectFile) return
      onClose()
      requestAnimationFrame(() => onSelectFile(path))
    },
    [onClose, onSelectFile],
  )

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (e: KeyboardEvent) => {
      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault()
          setSelectedIndex(prev => (itemCount === 0 ? 0 : prev < itemCount - 1 ? prev + 1 : 0))
          break
        case 'ArrowUp':
          e.preventDefault()
          setSelectedIndex(prev => (itemCount === 0 ? 0 : prev > 0 ? prev - 1 : itemCount - 1))
          break
        case 'Enter':
          e.preventDefault()
          if (mode === 'files') {
            if (fileResults[activeIndex]) {
              executeFileSelect(fileResults[activeIndex])
            }
          } else if (filteredCommands[activeIndex]) {
            executeCommand(filteredCommands[activeIndex])
          }
          break
        case 'Escape':
          e.preventDefault()
          e.stopPropagation()
          onClose()
          break
      }
    }

    document.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => document.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [isOpen, mode, itemCount, fileResults, filteredCommands, activeIndex, executeCommand, executeFileSelect, onClose])

  // Scroll selected item into view
  useEffect(() => {
    if (!listRef.current) return
    const el = listRef.current.querySelector(`[data-index="${activeIndex}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex])

  const modeOptions = useMemo(
    () => [
      { value: 'commands' as const, label: t('commandPalette.commandsMode') },
      { value: 'files' as const, label: t('commandPalette.filesMode') },
    ],
    [t],
  )

  const handleQueryChange = useCallback(
    (value: string) => {
      if (mode === 'files' && value.startsWith('>')) {
        setMode('commands')
        setQuery(value.slice(1).trimStart())
        setSelectedIndex(0)
        return
      }
      setQuery(value)
      setSelectedIndex(0)
    },
    [mode],
  )

  if (!shouldRender) return null

  return createPortal(
    <div
      className="command-palette-safe-top fixed inset-0 z-[300] flex items-start justify-center px-3"
      style={{
        backgroundColor: isOpen ? 'hsl(var(--always-black) / 0.22)' : 'hsl(var(--always-black) / 0)',
        transition: 'background-color 160ms ease-out',
      }}
      onPointerDown={(e: React.PointerEvent) => {
        if (e.pointerType === 'touch') return
        if (e.target === e.currentTarget) {
          ;(e.currentTarget as HTMLElement).dataset.backdropDown = '1'
        }
      }}
      onClick={e => {
        if (e.target === e.currentTarget && (e.currentTarget as HTMLElement).dataset.backdropDown === '1') {
          onClose()
        }
        delete (e.currentTarget as HTMLElement).dataset.backdropDown
      }}
    >
      <div
        ref={cardRef}
        className="w-full max-w-[min(760px,calc(100vw-24px))] sm:max-w-[min(720px,calc(100vw-32px))] lg:max-w-[760px] glass-alt border border-border-200/60 rounded-xl shadow-lg overflow-hidden flex flex-col"
        style={{ maxHeight: '60vh' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="relative flex items-center gap-3 px-4">
          <SearchIcon size={16} className="text-text-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={e => handleQueryChange(e.target.value)}
            placeholder={mode === 'files' ? t('commandPalette.filePlaceholder') : t('commandPalette.placeholder')}
            className="flex-1 py-3.5 text-[length:var(--fs-base)] bg-transparent text-text-100 placeholder:text-text-400 
                       outline-none border-none"
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setSelectedIndex(0)
                inputRef.current?.focus()
              }}
              className="text-text-400 hover:text-text-200 text-[length:var(--fs-sm)] shrink-0"
            >
              {t('common:clear')}
            </button>
          )}
          {canSearchFiles && (
            <SpringSegmentedControl
              options={modeOptions}
              value={mode}
              onChange={nextMode => {
                setMode(nextMode)
                setSelectedIndex(0)
                inputRef.current?.focus()
              }}
            />
          )}
          <div className="pointer-events-none absolute inset-x-3 bottom-0 h-px bg-border-200/30" />
        </div>

        {/* List */}
        <div ref={listRef} className="overflow-y-auto custom-scrollbar flex-1 p-1">
          {mode === 'files' ? (
            filesLoading && fileResults.length === 0 ? (
              <div className="px-4 py-8 text-center text-text-400 text-[length:var(--fs-sm)]">
                {t('commandPalette.searchingFiles')}
              </div>
            ) : fileResults.length === 0 ? (
              <div className="px-4 py-8 text-center text-text-400 text-[length:var(--fs-base)]">
                {t('commandPalette.noFilesFound')}
              </div>
            ) : (
              fileResults.map((path, index) => {
                const slashIdx = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
                const name = slashIdx >= 0 ? path.slice(slashIdx + 1) : path
                const dir = slashIdx >= 0 ? path.slice(0, slashIdx) : ''
                return (
                  <button
                    key={path}
                    type="button"
                    data-index={index}
                    onClick={() => executeFileSelect(path)}
                    onMouseEnter={() => setSelectedIndex(index)}
                    className={`w-full flex items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors duration-100 ${
                      index === activeIndex
                        ? 'bg-bg-200/65 text-text-100'
                        : 'text-text-300 hover:bg-bg-200/45 hover:text-text-100'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={getMaterialIconUrl(path, 'file', false)}
                        alt=""
                        width={16}
                        height={16}
                        draggable={false}
                        className="shrink-0"
                        onError={e => {
                          e.currentTarget.style.visibility = 'hidden'
                        }}
                      />
                      <span className="text-[length:var(--fs-sm)] font-mono font-medium truncate">{name}</span>
                      {dir && <span className="text-[length:var(--fs-xs)] font-mono text-text-400 truncate">{dir}</span>}
                    </div>
                  </button>
                )
              })
            )
          ) : filteredCommands.length === 0 ? (
            <div className="px-4 py-8 text-center text-text-400 text-[length:var(--fs-base)]">
              {t('commandPalette.noCommandsFound')}
            </div>
          ) : (
            filteredCommands.map((cmd, index) => (
              <button
                key={cmd.id}
                type="button"
                data-index={index}
                onClick={() => executeCommand(cmd)}
                onMouseEnter={() => setSelectedIndex(index)}
                className={`
                  w-full flex items-center justify-between rounded-md px-2 py-2 text-left
                  transition-colors duration-100
                  ${index === activeIndex ? 'bg-bg-200/60 text-text-100' : 'text-text-300 hover:bg-bg-200/50 hover:text-text-100'}
                `}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {cmd.icon && <span className="text-text-400 shrink-0">{cmd.icon}</span>}
                  <div className="min-w-0">
                    <div className="text-[length:var(--fs-base)] truncate">{cmd.label}</div>
                    {cmd.description && (
                      <div className="text-[length:var(--fs-sm)] text-text-400 truncate">{cmd.description}</div>
                    )}
                  </div>
                </div>
                {cmd.shortcut && (
                  <div className="shrink-0 ml-4">
                    <ShortcutDisplay shortcut={cmd.shortcut} />
                  </div>
                )}
              </button>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="relative flex items-center gap-4 px-4 py-2 text-[length:var(--fs-xs)] text-text-400">
          <div className="pointer-events-none absolute inset-x-3 top-0 h-px bg-border-200/30" />
          <span className="flex items-center gap-1">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> {t('common:navigate')}
          </span>
          <span className="flex items-center gap-1">
            <Kbd>↵</Kbd> {t('common:run')}
          </span>
          <span className="flex items-center gap-1">
            <Kbd>Esc</Kbd> {t('common:close')}
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
