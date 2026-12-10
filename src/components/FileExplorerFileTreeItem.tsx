import { memo, useCallback, useMemo, type PointerEvent } from 'react'
import { ChevronRightIcon, ChevronDownIcon } from './Icons'
import { getMaterialIconUrl } from '../utils/materialIcons'
import { startInternalDrag } from '../lib/internalDragCore'
import type { FileTreeNode } from '../hooks/useFileExplorer'
import type { FileTreeItemProps } from './FileExplorer.types'

/**
 * Resolve compact single-child directory chains (e.g. `src/server/routes`) when expanded.
 * Stops at the deepest expanded single-child directory so its children render cleanly below.
 */
function resolveCompactDirectoryChain(
  rootNode: FileTreeNode,
  expandedPaths: Set<string>,
): { segments: Array<{ name: string; node: FileTreeNode }>; tailNode: FileTreeNode } {
  const segments: Array<{ name: string; node: FileTreeNode }> = [{ name: rootNode.name, node: rootNode }]
  let current = rootNode

  while (
    current.type === 'directory' &&
    expandedPaths.has(current.path) &&
    current.children &&
    current.children.length === 1 &&
    current.children[0].type === 'directory'
  ) {
    const onlyChild = current.children[0]
    segments.push({ name: onlyChild.name, node: onlyChild })
    current = onlyChild
    if (!expandedPaths.has(onlyChild.path)) {
      break
    }
  }

  return { segments, tailNode: current }
}

export const FileTreeItem = memo(function FileTreeItem({
  node,
  depth,
  expandedPaths,
  fileStatus,
  activePath,
  onClick,
  onDoubleClick,
}: FileTreeItemProps) {
  const isDirectory = node.type === 'directory'
  const { segments, tailNode } = useMemo(
    () => (isDirectory ? resolveCompactDirectoryChain(node, expandedPaths) : { segments: [{ name: node.name, node }], tailNode: node }),
    [isDirectory, node, expandedPaths],
  )

  const effectiveNode = isDirectory ? tailNode : node
  const isExpanded = isDirectory && expandedPaths.has(effectiveNode.path)
  const normalizedPath = effectiveNode.path.replace(/\\/g, '/')
  const isActive = !isDirectory && Boolean(activePath) && activePath?.replace(/\\/g, '/') === normalizedPath
  const status = fileStatus.get(effectiveNode.path) || fileStatus.get(normalizedPath)

  const statusMeta = useMemo(() => {
    if (!status) return null
    switch (status.status) {
      case 'added':
        return { textClass: 'text-success-100', badge: 'A', badgeClass: 'text-success-100 bg-success-100/12' }
      case 'modified':
        return { textClass: 'text-warning-100', badge: 'M', badgeClass: 'text-warning-100 bg-warning-100/12' }
      case 'deleted':
        return { textClass: 'text-danger-100', badge: 'D', badgeClass: 'text-danger-100 bg-danger-100/12' }
      default:
        return null
    }
  }, [status])

  const handlePointerDragStart = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      const fileData = {
        type: (isDirectory ? 'folder' : 'file') as 'file' | 'folder',
        path: effectiveNode.path,
        absolute: effectiveNode.absolute,
        name: effectiveNode.name,
      }
      startInternalDrag(e, { kind: 'file-mention', file: fileData })
    },
    [effectiveNode.path, effectiveNode.absolute, effectiveNode.name, isDirectory],
  )

  const indentGuides = useMemo(() => {
    if (depth <= 0) return null
    return Array.from({ length: depth }, (_, level) => (
      <span
        key={level}
        aria-hidden="true"
        className="pointer-events-none absolute top-0 bottom-0 w-px bg-border-200/35"
        style={{ left: `${level * 12 + 15}px` }}
      />
    ))
  }, [depth])

  return (
    <div>
      <button
        type="button"
        data-tree-path={normalizedPath}
        onPointerDown={handlePointerDragStart}
        onClick={() => onClick(effectiveNode)}
        onDoubleClick={onDoubleClick && !isDirectory ? () => onDoubleClick(effectiveNode) : undefined}
        className={`
          group relative w-full flex items-center gap-1.5 pr-2 py-[3px] text-left cursor-pointer
          select-none transition-colors duration-100 text-[length:var(--fs-xs)]
          ${
            isActive
              ? 'bg-accent-main-100/12 text-text-100 font-medium'
              : 'text-text-300 hover:bg-bg-200/55 hover:text-text-100'
          }
          ${effectiveNode.ignored ? 'opacity-50' : ''}
        `}
        style={{ paddingLeft: `${depth * 12 + 8}px` }}
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-1 bottom-1 w-[2.5px] rounded-r bg-accent-main-100"
          />
        )}
        {indentGuides}

        {/* Expand/Collapse Icon */}
        {isDirectory ? (
          <span className="w-3.5 h-3.5 flex items-center justify-center text-text-400 group-hover:text-text-200 shrink-0 transition-transform duration-150">
            {isExpanded ? <ChevronDownIcon size={11} /> : <ChevronRightIcon size={11} />}
          </span>
        ) : (
          <span className="w-3.5 shrink-0" />
        )}

        {/* File/Folder Icon */}
        <img
          src={getMaterialIconUrl(effectiveNode.path, isDirectory ? 'directory' : 'file', isExpanded)}
          alt=""
          width={15}
          height={15}
          draggable={false}
          className="shrink-0"
          loading="lazy"
          decoding="async"
          onError={e => {
            e.currentTarget.style.visibility = 'hidden'
          }}
        />

        {/* Name (supports compact folder chain `a / b / c`) */}
        <span className={`truncate flex-1 ${statusMeta?.textClass || ''}`}>
          {segments.length > 1
            ? segments.map((seg, i) => (
                <span key={seg.node.path}>
                  {i > 0 && <span className="mx-0.5 text-text-500">/</span>}
                  <span>{seg.name}</span>
                </span>
              ))
            : effectiveNode.name}
        </span>

        {/* Loading Indicator */}
        {effectiveNode.isLoading ? (
          <span className="w-3 h-3 border border-text-400 border-t-transparent rounded-full animate-spin shrink-0" />
        ) : !isDirectory && statusMeta ? (
          <span
            className={`shrink-0 rounded px-1 py-px font-mono text-[10px] leading-tight font-semibold ${statusMeta.badgeClass}`}
          >
            {statusMeta.badge}
          </span>
        ) : isDirectory && statusMeta ? (
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusMeta.badge === 'A' ? 'bg-success-100' : statusMeta.badge === 'D' ? 'bg-danger-100' : 'bg-warning-100'}`} />
        ) : null}
      </button>

      {/* Children */}
      {isDirectory && isExpanded && effectiveNode.children && (
        <div>
          {effectiveNode.children.map(child => (
            <FileTreeItem
              key={child.path}
              node={child}
              depth={depth + 1}
              expandedPaths={expandedPaths}
              fileStatus={fileStatus}
              activePath={activePath}
              onClick={onClick}
              onDoubleClick={onDoubleClick}
            />
          ))}
        </div>
      )}
    </div>
  )
})
