import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FileTreeItem } from './FileExplorerFileTreeItem'
import { FilePreview } from './FileExplorerFilePreview'
import { CodeSelectionToolbar } from './CodeSelectionToolbar'
import { TerminalWorkbench } from './TerminalWorkbench'
import { PanelContainer } from './PanelContainer'
import { layoutStore } from '../store/layoutStore'
import { NEW_SESSION_DRAFT_KEY, composerDraftStore } from '../store/composerDraftStore'
import type { FileTreeNode } from '../hooks/useFileExplorer'
import type { FileContent } from '../api/types'

vi.mock('./Terminal', () => ({
  Terminal: ({ ptyId, isActive }: { ptyId: string; isActive: boolean }) => (
    <div data-testid={`mock-terminal-${ptyId}`} data-active={String(isActive)} />
  ),
}))

vi.mock('../contexts/useFullscreen', () => ({
  useFullscreenLayer: () => ({ open: () => {} }),
}))

describe('File and Terminal Workbench redesign', () => {
  beforeEach(() => {
    localStorage.clear()
    composerDraftStore.clear()
  })

  it('merges compact single-child directory chains onto one row and highlights active file', () => {
    const deepFile: FileTreeNode = {
      name: 'file.ts',
      path: 'src/server/routes/file.ts',
      absolute: '/repo/src/server/routes/file.ts',
      type: 'file',
      ignored: false,
    }
    const routesDir: FileTreeNode = {
      name: 'routes',
      path: 'src/server/routes',
      absolute: '/repo/src/server/routes',
      type: 'directory',
      ignored: false,
      children: [deepFile],
    }
    const serverDir: FileTreeNode = {
      name: 'server',
      path: 'src/server',
      absolute: '/repo/src/server',
      type: 'directory',
      ignored: false,
      children: [routesDir],
    }
    const srcDir: FileTreeNode = {
      name: 'src',
      path: 'src',
      absolute: '/repo/src',
      type: 'directory',
      ignored: false,
      children: [serverDir],
    }

    const expanded = new Set(['src', 'src/server', 'src/server/routes'])
    const statusMap = new Map([['src/server/routes/file.ts', { status: 'modified', added: 4, removed: 1 }]])
    const onClick = vi.fn()
    const onDoubleClick = vi.fn()

    render(
      <FileTreeItem
        node={srcDir}
        depth={0}
        expandedPaths={expanded}
        fileStatus={statusMap}
        activePath="src/server/routes/file.ts"
        onClick={onClick}
        onDoubleClick={onDoubleClick}
      />,
    )

    // Compact folder segments appear on the merged directory button
    const folderBtn = document.querySelector('[data-tree-path="src/server/routes"]')
    expect(folderBtn).not.toBeNull()
    expect(folderBtn?.textContent).toContain('src/server/routes')

    // Child file renders modified badge 'M' and handles single + double click
    const fileBtn = document.querySelector('[data-tree-path="src/server/routes/file.ts"]') as HTMLElement
    expect(fileBtn).not.toBeNull()
    expect(fileBtn.textContent).toContain('file.ts')
    expect(fileBtn.textContent).toContain('M')

    fireEvent.click(fileBtn)
    expect(onClick).toHaveBeenCalledWith(deepFile)

    fireEvent.doubleClick(fileBtn)
    expect(onDoubleClick).toHaveBeenCalledWith(deepFile)
  })

  it('disambiguates duplicate tab filenames and toggles inline Code | Diff view', () => {
    const content = {
      content: 'const x = 2\n',
      encoding: 'utf8',
    } as unknown as FileContent

    render(
      <FilePreview
        previewFiles={[
          { path: 'src/chat/Header.tsx', name: 'Header.tsx', pinned: true },
          { path: 'src/panel/Header.tsx', name: 'Header.tsx', pinned: false },
        ]}
        path="src/chat/Header.tsx"
        fileDiff={{
          file: 'src/chat/Header.tsx',
          before: 'const x = 1\n',
          after: 'const x = 2\n',
          additions: 1,
          deletions: 1,
        }}
        content={content}
        isLoading={false}
        error={null}
        onClose={() => {}}
        onActivatePreview={() => {}}
        onClosePreview={() => {}}
        onReorderPreview={() => {}}
      />,
    )

    // Disambiguated parent folder prefixes
    expect(screen.getByText('chat/')).toBeInTheDocument()
    expect(screen.getByText('panel/')).toBeInTheDocument()

    // Inline diff stats and Code | Diff switch
    expect(screen.getByText('+1')).toBeInTheDocument()
    expect(screen.getByText('-1')).toBeInTheDocument()

    const diffToggle = screen.getByRole('button', { name: 'Diff' })
    fireEvent.click(diffToggle)
    expect(diffToggle).toHaveAttribute('aria-pressed', 'true')
  })

  it('enqueues @path#Lstart-Lend fenced quote into composerDraftStore from CodeSelectionToolbar', () => {
    const onDismiss = vi.fn()
    render(
      <CodeSelectionToolbar
        selection={{
          startLine: 12,
          endLine: 15,
          selectedText: 'function greet() {\n  return 42\n}',
          anchorRect: { top: 120, bottom: 160, left: 200, right: 360, width: 160 },
        }}
        filePath="src/utils/greet.ts"
        language="typescript"
        sessionId={null}
        onDismiss={onDismiss}
      />,
    )

    expect(screen.getByText('L12-15')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Quote to chat'))

    const queued = composerDraftStore.take(NEW_SESSION_DRAFT_KEY)
    expect(queued).toHaveLength(1)
    expect(queued[0]?.rawText).toContain('@src/utils/greet.ts#L12-L15')
    expect(queued[0]?.rawText).toContain('```typescript\nfunction greet() {\n  return 42\n}\n```')
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('groups multiple PTY tabs into a single top-level Terminal tab and supports top/bottom split in TerminalWorkbench', () => {
    const scope = { serverID: 'local', directory: '/repo', workspace: undefined }
    const scopeKey = '["local","directory","/repo"]'

    layoutStore.syncTerminalSessions(
      '/repo',
      [
        { id: 'pty-1', scopeKey, title: 'dev-server', status: 'connected' },
        { id: 'pty-2', scopeKey, title: 'test-watch', status: 'connected' },
      ],
      scopeKey,
      'right',
    )
    layoutStore.setActiveTab('right', 'pty-1')
    layoutStore.openRightPanel()

    render(
      <PanelContainer position="right" forceOpen>
        {activeTab =>
          activeTab?.type === 'terminal' ? (
            <TerminalWorkbench
              activeTab={activeTab}
              apiScope={scope}
              directory="/repo"
              onNewTerminal={() => {}}
              onCloseTerminal={() => {}}
            />
          ) : null
        }
      </PanelContainer>,
    )

    // Only ONE top-level Terminal tab in PanelContainer with count badge "2"
    const topTerminalTab = document.querySelector('[data-indicator-key="group:terminal"]')
    expect(topTerminalTab).not.toBeNull()
    expect(topTerminalTab?.textContent).toContain('2')

    // Both inner session pills exist inside TerminalWorkbench
    expect(screen.getByText('dev-server')).toBeInTheDocument()
    expect(screen.getByText('test-watch')).toBeInTheDocument()

    // Initially only pty-1 is active
    expect(screen.getByTestId('mock-terminal-pty-1')).toHaveAttribute('data-active', 'true')
    expect(screen.getByTestId('mock-terminal-pty-2')).toHaveAttribute('data-active', 'false')

    // Click top/bottom vertical split button -> both terminals become active simultaneously
    fireEvent.click(screen.getByRole('button', { name: 'Split top/bottom' }))
    expect(screen.getByTestId('mock-terminal-pty-1')).toHaveAttribute('data-active', 'true')
    expect(screen.getByTestId('mock-terminal-pty-2')).toHaveAttribute('data-active', 'true')
  })
})
