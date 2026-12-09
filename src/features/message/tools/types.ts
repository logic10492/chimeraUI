import type { ReactNode, ComponentType } from 'react'
import type { ToolPart } from '../../../types/message'
import type { ChimeraGateBlock, ChimeraPushSignals } from './chimeraGuardrails'

// ============================================
// Tool Registry Types
// ============================================

/**
 * 提取后的标准化工具数据
 */
export interface ExtractedToolData {
  // Input
  input?: string
  inputLang?: string

  // Output
  output?: string
  outputLang?: string

  // Error
  error?: string

  // Diff (文件编辑)
  diff?: { before: string; after: string } | string
  diffStats?: { additions: number; deletions: number }
  files?: FileDiff[]

  // Meta
  filePath?: string
  cwd?: string
  exitCode?: number

  // LSP 诊断
  diagnostics?: DiagnosticInfo[]

  // 流式预览（live-only）：参数仍在流式生成时增长中的文本（write content / bash command / edit op lines / patch）
  streamingPreview?: { filePath?: string; text: string; language?: string }

  // Chimera 推送式门禁拦截（未做 Predesign 或跨会话文件认领冲突）
  chimeraGateBlock?: ChimeraGateBlock

  // Chimera 编辑尾注推送（Scope check 范围遗漏 & Propagation check 下游波及）
  chimeraPush?: ChimeraPushSignals
}

export interface DiagnosticInfo {
  file: string
  severity: 'error' | 'warning' | 'info' | 'hint'
  message: string
  line: number
  column: number
}

export interface FileDiff {
  filePath: string
  diff?: string
  patch?: string
  before?: string
  after?: string
  additions?: number
  deletions?: number
}

/**
 * 工具渲染器 Props
 */
export interface ToolRendererProps {
  part: ToolPart
  data: ExtractedToolData
  /** 子组件全屏状态变化时回调，用于阻止父级自动收起 */
  onFullscreenChange?: (isFullscreen: boolean) => void
}

/**
 * 工具配置
 */
export interface ToolConfig {
  /** 匹配函数：判断工具名是否匹配此配置 */
  match: (toolName: string) => boolean

  /** 图标组件 */
  icon: ReactNode

  /**
   * 自定义渲染器（可选）
   * 如果不提供，使用默认的 Input/Output 渲染
   */
  renderer?: ComponentType<ToolRendererProps>

  /**
   * 数据提取器（可选）
   * 用于从 ToolPart 提取 input/output 等数据
   * 如果不提供，使用默认提取逻辑
   */
  extractData?: (part: ToolPart) => Partial<ExtractedToolData>
}

/**
 * 工具注册表
 */
export type ToolRegistry = ToolConfig[]
