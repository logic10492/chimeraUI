// ============================================
// LayoutStore - File preview slice
// 文件预览标签（打开/预览复用/固定/激活/关闭/排序）与文件树宽度控制
// ============================================
import type { PanelPosition, PanelTab, PreviewFile } from './layoutStore.types'
import { MAX_FILE_TREE_WIDTH, MIN_FILE_TREE_WIDTH, STORAGE_KEY_FILE_TREE_WIDTH } from './layoutStore.utils'
import type { LayoutStore } from './layoutStore'

export interface OpenFilePreviewOptions {
  /** true = 单击预览态（复用未固定的预览槽位）；false/缺省 = 固定常驻标签 */
  preview?: boolean
}

export interface FileSlice {
  openFilePreview(file: PreviewFile, position?: PanelPosition, options?: OpenFilePreviewOptions): void
  pinFilePreview(tabId: string, path: string): void
  activateFilePreview(tabId: string, path: string): void
  closeFilePreview(tabId: string, path?: string): void
  closeAllFilePreviews(tabId: string): void
  reorderFilePreviews(tabId: string, draggedPath: string, targetPath: string): void
  getTargetFilesTab(position?: PanelPosition): PanelTab | null
  setFileTreeWidth(width: number): void
  setFileTreeCollapsed(collapsed: boolean): void
  toggleFileTreeCollapsed(): void
}

export const fileMethods: FileSlice & ThisType<LayoutStore> = {
  openFilePreview(file, position, options) {
    const targetTab = this.getTargetFilesTab(position)
    if (!targetTab) return

    const isPreviewMode = options?.preview === true && file.pinned !== true && file.targetLine == null
    const previewFiles = targetTab.previewFiles ?? []
    const existingIndex = previewFiles.findIndex(item => item.path === file.path)

    let resolvedFile: PreviewFile
    let nextPreviewFiles: PreviewFile[]

    if (existingIndex !== -1) {
      const existing = previewFiles[existingIndex]
      const nextPinned = isPreviewMode ? existing.pinned !== false : true
      resolvedFile = { ...file, pinned: nextPinned }
      nextPreviewFiles = previewFiles.map((item, idx) => (idx === existingIndex ? resolvedFile : item))
    } else if (isPreviewMode) {
      resolvedFile = { ...file, pinned: false }
      const unpinnedIndex = previewFiles.findIndex(item => item.pinned === false)
      if (unpinnedIndex !== -1) {
        nextPreviewFiles = previewFiles.map((item, idx) => (idx === unpinnedIndex ? resolvedFile : item))
      } else {
        nextPreviewFiles = [...previewFiles, resolvedFile]
      }
    } else {
      resolvedFile = { ...file, pinned: file.pinned ?? true }
      nextPreviewFiles = [...previewFiles, resolvedFile]
    }

    targetTab.previewFiles = nextPreviewFiles
    targetTab.previewFile = resolvedFile
    this.state.activeTabId[targetTab.position] = targetTab.id
    this.setPanelOpen(targetTab.position, true)
    this.notify()
  },

  pinFilePreview(tabId, path) {
    const tab = this.state.panelTabs.find(item => item.id === tabId && item.type === 'files')
    const previewFiles = tab?.previewFiles
    if (!tab || !previewFiles) return

    const idx = previewFiles.findIndex(item => item.path === path)
    if (idx === -1 || previewFiles[idx]?.pinned !== false) return

    const pinnedFile: PreviewFile = { ...previewFiles[idx], pinned: true }
    tab.previewFiles = previewFiles.map((item, i) => (i === idx ? pinnedFile : item))
    if (tab.previewFile?.path === path) {
      tab.previewFile = pinnedFile
    }
    this.notify()
  },

  activateFilePreview(tabId, path) {
    const tab = this.state.panelTabs.find(item => item.id === tabId && item.type === 'files')
    const file = tab?.previewFiles?.find(item => item.path === path)
    if (!tab || !file) return
    tab.previewFile = file
    this.notify()
  },

  closeFilePreview(tabId, path) {
    const tab = this.state.panelTabs.find(item => item.id === tabId && item.type === 'files')
    const previewFiles = tab?.previewFiles
    const targetPath = path ?? tab?.previewFile?.path
    if (!tab || !previewFiles || !targetPath) return

    const index = previewFiles.findIndex(item => item.path === targetPath)
    if (index === -1) return

    const isActive = tab.previewFile?.path === targetPath
    const nextPreviewFiles = previewFiles.filter(item => item.path !== targetPath)

    tab.previewFiles = nextPreviewFiles

    if (nextPreviewFiles.length === 0) {
      tab.previewFile = null
      this.state.fileTreeCollapsed = false
    } else if (isActive) {
      const nextIndex = Math.min(index, nextPreviewFiles.length - 1)
      tab.previewFile = nextPreviewFiles[nextIndex] ?? null
    }

    this.notify()
  },

  closeAllFilePreviews(tabId) {
    const tab = this.state.panelTabs.find(item => item.id === tabId && item.type === 'files')
    if (!tab) return
    tab.previewFile = null
    tab.previewFiles = []
    this.state.fileTreeCollapsed = false
    this.notify()
  },

  reorderFilePreviews(tabId, draggedPath, targetPath) {
    const tab = this.state.panelTabs.find(item => item.id === tabId && item.type === 'files')
    const previewFiles = tab?.previewFiles
    if (!tab || !previewFiles) return

    const draggedIndex = previewFiles.findIndex(item => item.path === draggedPath)
    const targetIndex = previewFiles.findIndex(item => item.path === targetPath)

    if (draggedIndex === -1 || targetIndex === -1 || draggedIndex === targetIndex) return

    const nextPreviewFiles = [...previewFiles]
    const [dragged] = nextPreviewFiles.splice(draggedIndex, 1)
    const pinnedDragged: PreviewFile = dragged.pinned === false ? { ...dragged, pinned: true } : dragged
    nextPreviewFiles.splice(targetIndex, 0, pinnedDragged)
    tab.previewFiles = nextPreviewFiles
    if (tab.previewFile?.path === draggedPath) {
      tab.previewFile = pinnedDragged
    }
    this.notify()
  },

  getTargetFilesTab(position) {
    if (position) {
      const activeId = this.state.activeTabId[position]
      const activeFilesTab = this.state.panelTabs.find(
        t => t.id === activeId && t.type === 'files' && t.position === position,
      )
      if (activeFilesTab) return activeFilesTab

      const filesTab = this.state.panelTabs.find(t => t.type === 'files' && t.position === position)
      if (filesTab) return filesTab

      const id = this.addFilesTab(position)
      return this.state.panelTabs.find(t => t.id === id) ?? null
    }

    const activeFilesTab = this.state.panelTabs.find(
      t => t.id === this.state.activeTabId.right && t.type === 'files' && t.position === 'right',
    )
    if (activeFilesTab) return activeFilesTab

    const filesTab = this.state.panelTabs.find(t => t.type === 'files' && t.position === 'right')
    if (filesTab) return filesTab

    return this.state.panelTabs.find(t => t.type === 'files') ?? null
  },

  setFileTreeWidth(width) {
    const clamped = Math.min(Math.max(Math.round(width), MIN_FILE_TREE_WIDTH), MAX_FILE_TREE_WIDTH)
    if (this.state.fileTreeWidth === clamped) return
    this.state.fileTreeWidth = clamped
    try {
      localStorage.setItem(STORAGE_KEY_FILE_TREE_WIDTH, String(clamped))
    } catch {
      // ignore
    }
    this.notify()
  },

  setFileTreeCollapsed(collapsed) {
    if (this.state.fileTreeCollapsed === collapsed) return
    this.state.fileTreeCollapsed = collapsed
    this.notify()
  },

  toggleFileTreeCollapsed() {
    this.state.fileTreeCollapsed = !this.state.fileTreeCollapsed
    this.notify()
  },
}
