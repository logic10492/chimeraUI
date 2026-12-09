import type { Message, ToolPart } from '../../../types/message'

// ============================================
// Chimera Push-Driven Guardrail & Contract Types
// ============================================

export interface ChimeraGateConflict {
  file: string
  holderSessionID?: string
  holderAgent?: string
  holderIntent?: string
}

export interface ChimeraGateRisk {
  target: string
  classification: string
}

export interface ChimeraGateBlock {
  kind: 'predesign-required' | 'edit-intent-claim'
  files: string[]
  risks: ChimeraGateRisk[]
  conflicts: ChimeraGateConflict[]
  replayKey?: string
  summary?: string
  rawOutput?: string
}

export interface ChimeraScopeEntry {
  raw: string
  filePath: string
  line?: number
  symbols?: string
  via?: string
  hops?: number
}

export interface ChimeraScopeDrift {
  kind: 'undeclared-target' | 'propagation-outside-scope'
  predesignId?: string
  declaredFiles: string[]
  entries: ChimeraScopeEntry[]
  extraCount?: number
  deepestHops: number
  rawText: string
}

export interface ChimeraPropagationEntry {
  raw: string
  filePath: string
  line?: number
  symbols?: string
  diagnostics: string[]
}

export interface ChimeraPropagationSignal {
  dependentCount: number
  entries: ChimeraPropagationEntry[]
  rawText: string
}

export interface ChimeraPushSignals {
  scopeDrifts: ChimeraScopeDrift[]
  propagation?: ChimeraPropagationSignal
}

// ============================================
// Parsing Helpers
// ============================================

const REPLAY_KEY_RE = /replay:\s*"([^"]+)"/
const SYMBOL_ENTRY_RE = /^(.+?)\s+\(([^():\s]+):(\d+)\)$/
const VIA_CLAUSE_RE = /^(.*?)\s+\(via\s+([^,)]+)(?:,\s*(\d+)\s+hops?)?\)$/

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
}

export function parseAffectedEntry(rawItem: string): ChimeraScopeEntry {
  const trimmed = rawItem.trim().replace(/\.$/, '')
  let core = trimmed
  let via: string | undefined
  let hops: number | undefined

  const viaMatch = core.match(VIA_CLAUSE_RE)
  if (viaMatch) {
    core = viaMatch[1].trim()
    via = viaMatch[2].trim()
    hops = viaMatch[3] ? Number(viaMatch[3]) : 2
  }

  const symMatch = core.match(SYMBOL_ENTRY_RE)
  if (symMatch) {
    return {
      raw: trimmed,
      symbols: symMatch[1].trim(),
      filePath: symMatch[2].trim(),
      line: Number(symMatch[3]),
      via,
      hops,
    }
  }

  const colonMatch = core.match(/^([^:\s]+):(\d+)$/)
  if (colonMatch) {
    return {
      raw: trimmed,
      filePath: colonMatch[1].trim(),
      line: Number(colonMatch[2]),
      via,
      hops,
    }
  }

  return {
    raw: trimmed,
    filePath: core,
    via,
    hops,
  }
}

/**
 * Split comma-separated entries while respecting `(via a, 2 hops)` parentheses.
 */
function splitTopLevelComma(input: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (ch === '(') depth += 1
    else if (ch === ')' && depth > 0) depth -= 1
    else if (ch === ',' && depth === 0) {
      const piece = input.slice(start, i).trim()
      if (piece) parts.push(piece)
      start = i + 1
    }
  }
  const tail = input.slice(start).trim()
  if (tail) parts.push(tail)
  return parts
}

/**
 * Detect whether a mutation tool (`edit` / `write` / `apply_patch` / `ast_edit`)
 * was intercepted by Chimera's predesign gate or cross-session edit-intent claim gate.
 */
export function extractChimeraGateBlock(part: ToolPart): ChimeraGateBlock | undefined {
  const metadata = isRecord(part.state.metadata) ? part.state.metadata : undefined
  const rawOutput = typeof part.state.output === 'string' ? part.state.output : undefined
  const title = typeof part.state.title === 'string' ? part.state.title : ''

  const isPredesignGate =
    metadata?.chimeraPredesignRequired === true || title === 'Chimera pre-design required'
  const isClaimGate =
    metadata?.chimeraEditIntentBlocked === true || title === 'Chimera edit-intent claim conflict'

  if (!isPredesignGate && !isClaimGate) return undefined

  const replayFromMeta = typeof metadata?.replay === 'string' ? metadata.replay : undefined
  const replayFromText = rawOutput?.match(REPLAY_KEY_RE)?.[1]
  const replayKey = replayFromMeta || replayFromText

  const risks: ChimeraGateRisk[] = Array.isArray(metadata?.risks)
    ? metadata.risks
        .filter(isRecord)
        .filter(item => item.highRisk !== false && typeof item.target === 'string')
        .map(item => ({
          target: String(item.target),
          classification: typeof item.classification === 'string' ? item.classification : 'shared-contract',
        }))
    : []

  const conflicts: ChimeraGateConflict[] = Array.isArray(metadata?.conflicts)
    ? metadata.conflicts
        .filter(isRecord)
        .filter(item => typeof item.file === 'string')
        .map(item => ({
          file: String(item.file),
          holderSessionID: typeof item.holderSessionID === 'string' ? item.holderSessionID : undefined,
          holderAgent: typeof item.holderAgent === 'string' ? item.holderAgent : undefined,
          holderIntent: typeof item.holderIntent === 'string' ? item.holderIntent : undefined,
        }))
    : []

  const filesFromMeta = asStringArray(metadata?.files)
  const files =
    filesFromMeta.length > 0
      ? filesFromMeta
      : conflicts.length > 0
        ? conflicts.map(c => c.file)
        : risks.map(r => r.target)

  const firstParagraph = rawOutput
    ?.split(/\n\s*\n/)[0]
    ?.replace(/\s+/g, ' ')
    .trim()

  return {
    kind: isClaimGate ? 'edit-intent-claim' : 'predesign-required',
    files,
    risks,
    conflicts,
    replayKey,
    summary: firstParagraph,
    rawOutput,
  }
}

function parseDeclaredList(rawDeclared: string | undefined): string[] {
  if (!rawDeclared) return []
  return rawDeclared
    .split(',')
    .map(item => item.trim())
    .filter(item => item.length > 0 && item !== '...')
}

function parseScopeCheckLine(line: string): ChimeraScopeDrift | undefined {
  const trimmed = line.trim()
  if (!trimmed.startsWith('Scope check:')) return undefined

  // Pattern 1: Scope check: edit target(s) A, B not declared in predesign_xxx (declared: C, D) — ...
  const targetMatch = trimmed.match(
    /^Scope check:\s*edit target\(s\)\s+(.+?)\s+not declared in\s+([^\s(]+)\s*\(declared:\s*([^)]*)\)/i,
  )
  if (targetMatch) {
    const entries = splitTopLevelComma(targetMatch[1]).map(parseAffectedEntry)
    return {
      kind: 'undeclared-target',
      predesignId: targetMatch[2],
      declaredFiles: parseDeclaredList(targetMatch[3]),
      entries,
      deepestHops: 0,
      rawText: trimmed,
    }
  }

  // Pattern 2: Scope check: propagation reaches A (via B, 2 hops), C (+2 more), outside the scope declared in predesign_xxx (declared: D)...
  const propMatch = trimmed.match(
    /^Scope check:\s*propagation reaches\s+(.+?),\s*outside the scope declared in\s+([^\s(]+)\s*\(declared:\s*([^)]*)\)/i,
  )
  if (propMatch) {
    let rawTargets = propMatch[1].trim()
    let extraCount: number | undefined
    const extraMatch = rawTargets.match(/\s*\(\+(\d+)\s+more\)\s*$/)
    if (extraMatch) {
      extraCount = Number(extraMatch[1])
      rawTargets = rawTargets.slice(0, rawTargets.length - extraMatch[0].length).trim()
    }
    const entries = splitTopLevelComma(rawTargets).map(parseAffectedEntry)
    const deepestHops = entries.reduce((max, entry) => Math.max(max, entry.hops ?? (entry.via ? 2 : 1)), 1)
    return {
      kind: 'propagation-outside-scope',
      predesignId: propMatch[2],
      declaredFiles: parseDeclaredList(propMatch[3]),
      entries,
      extraCount,
      deepestHops,
      rawText: trimmed,
    }
  }

  return {
    kind: 'propagation-outside-scope',
    declaredFiles: [],
    entries: [],
    deepestHops: 1,
    rawText: trimmed,
  }
}

/**
 * Parse inline Chimera push signals (`Propagation check:` and `Scope check:`)
 * from a mutation tool's `output` string.
 */
export function extractChimeraPushSignals(output: string | undefined): ChimeraPushSignals | undefined {
  if (!output || (!output.includes('Scope check:') && !output.includes('Propagation check:'))) {
    return undefined
  }

  const lines = output.split(/\r?\n/)
  const scopeDrifts: ChimeraScopeDrift[] = []
  let propagation: ChimeraPropagationSignal | undefined

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue

    if (line.startsWith('Scope check:')) {
      const drift = parseScopeCheckLine(line)
      if (drift) scopeDrifts.push(drift)
      continue
    }

    if (line.startsWith('Propagation check:')) {
      if (line.includes('no dependents found')) {
        continue
      }

      // Single-line format: Propagation check: N dependent file(s) may be affected: a, b.
      const singleMatch = line.match(
        /^Propagation check:\s*(\d+)\s+dependent file\(s\)\s+may be affected:\s*(.+?)\.?$/i,
      )
      if (singleMatch) {
        const count = Number(singleMatch[1])
        const entries = splitTopLevelComma(singleMatch[2]).map(raw => {
          const parsed = parseAffectedEntry(raw)
          return {
            raw: parsed.raw,
            filePath: parsed.filePath,
            line: parsed.line,
            symbols: parsed.symbols,
            diagnostics: [],
          }
        })
        propagation = {
          dependentCount: count,
          entries,
          rawText: line,
        }
        continue
      }

      // Multi-line detailed format with bullet items and `↳` fresh LSP diagnostics
      const multiMatch = line.match(/^Propagation check:\s*(\d+)\s+dependent file\(s\)\s+may be affected:\s*$/i)
      if (multiMatch) {
        const count = Number(multiMatch[1])
        const entries: ChimeraPropagationEntry[] = []
        const rawBlockLines = [line]

        while (i + 1 < lines.length) {
          const nextRaw = lines[i + 1]
          const nextTrimmed = nextRaw.trim()
          if (nextTrimmed.startsWith('- ')) {
            i += 1
            rawBlockLines.push(nextRaw)
            const parsed = parseAffectedEntry(nextTrimmed.slice(2))
            entries.push({
              raw: parsed.raw,
              filePath: parsed.filePath,
              line: parsed.line,
              symbols: parsed.symbols,
              diagnostics: [],
            })
          } else if ((nextTrimmed.startsWith('↳') || nextTrimmed.startsWith('\u2937')) && entries.length > 0) {
            i += 1
            rawBlockLines.push(nextRaw)
            entries[entries.length - 1].diagnostics.push(nextTrimmed.replace(/^[\u2937↳]\s*/, ''))
          } else {
            break
          }
        }

        propagation = {
          dependentCount: count,
          entries,
          rawText: rawBlockLines.join('\n'),
        }
      }
    }
  }

  if (scopeDrifts.length === 0 && !propagation) return undefined
  return { scopeDrifts, propagation }
}

export function isChimeraContractTool(toolName: string): boolean {
  const lower = toolName.toLowerCase()
  return (
    lower === 'chimera_predesign' ||
    lower === 'chimera_audit' ||
    lower === 'chimera_audit_recent' ||
    lower === 'chimera_obligations_list' ||
    lower === 'chimera_obligations_sync' ||
    lower === 'chimera_obligation_claim' ||
    lower === 'chimera_obligation_resolve' ||
    lower === 'chimera_obligation_ignore'
  )
}

export interface ActiveContractSummary {
  blueprintMessageId: string
  latestDriftMessageId?: string
  auditMessageId?: string
  intent: string
  declaredCount: number
  touchedDeclaredCount: number
  driftCount: number
  closedOut: boolean
  pendingObligations: number
}

function normalizeTail(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '')
}

function matchesDeclared(declared: string[], candidate: string | undefined): string | undefined {
  if (!candidate) return undefined
  const normCandidate = normalizeTail(candidate)
  return declared.find(d => {
    const normD = normalizeTail(d)
    return normCandidate === normD || normCandidate.endsWith(`/${normD}`) || normD.endsWith(`/${normCandidate}`)
  })
}

const MUTATION_TOOLS = new Set(['edit', 'write', 'apply_patch', 'ast_edit'])

export function deriveActiveContractSummary(messages: Message[]): ActiveContractSummary | null {
  let latestPredesign: {
    msgIndex: number
    partIndex: number
    messageId: string
    intent: string
    declaredFiles: string[]
  } | null = null

  for (let mIdx = 0; mIdx < messages.length; mIdx++) {
    const msg = messages[mIdx]
    for (let pIdx = 0; pIdx < msg.parts.length; pIdx++) {
      const part = msg.parts[pIdx]
      if (part.type !== 'tool') continue
      const toolPart = part as ToolPart
      if (toolPart.tool.toLowerCase() !== 'chimera_predesign') continue
      if (toolPart.state.status === 'error') continue

      const meta = isRecord(toolPart.state.metadata) ? toolPart.state.metadata : undefined
      const input = isRecord(toolPart.state.input) ? toolPart.state.input : undefined
      const rawFiles = Array.isArray(meta?.files)
        ? meta.files
        : Array.isArray(input?.files)
          ? input.files
          : []
      const declaredFiles = rawFiles.filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      const intent =
        (typeof meta?.intent === 'string' && meta.intent.trim()) ||
        (typeof input?.intent === 'string' && input.intent.trim()) ||
        ''

      latestPredesign = {
        msgIndex: mIdx,
        partIndex: pIdx,
        messageId: msg.info.id,
        intent,
        declaredFiles,
      }
    }
  }

  if (!latestPredesign) return null

  const touchedDeclared = new Set<string>()
  let driftCount = 0
  let latestDriftMessageId: string | undefined
  let closedOut = false
  let pendingObligations = 0
  let auditMessageId: string | undefined

  for (let mIdx = latestPredesign.msgIndex; mIdx < messages.length; mIdx++) {
    const msg = messages[mIdx]
    const startPart = mIdx === latestPredesign.msgIndex ? latestPredesign.partIndex + 1 : 0
    for (let pIdx = startPart; pIdx < msg.parts.length; pIdx++) {
      const part = msg.parts[pIdx]
      if (part.type !== 'tool') continue
      const toolPart = part as ToolPart
      const lower = toolPart.tool.toLowerCase()

      if (MUTATION_TOOLS.has(lower) && toolPart.state.status === 'completed') {
        if (extractChimeraGateBlock(toolPart)) continue
        closedOut = false

        const meta = isRecord(toolPart.state.metadata) ? toolPart.state.metadata : undefined
        const input = isRecord(toolPart.state.input) ? toolPart.state.input : undefined
        const candidatePaths: string[] = []
        if (typeof meta?.filepath === 'string') candidatePaths.push(meta.filepath)
        if (typeof meta?.filePath === 'string') candidatePaths.push(meta.filePath)
        if (typeof input?.filePath === 'string') candidatePaths.push(input.filePath)
        if (Array.isArray(meta?.files)) {
          for (const item of meta.files) {
            if (isRecord(item) && typeof (item.filePath ?? item.file) === 'string') {
              candidatePaths.push(String(item.filePath ?? item.file))
            }
          }
        }
        if (Array.isArray(meta?.filediffs)) {
          for (const item of meta.filediffs) {
            if (isRecord(item) && typeof (item.filePath ?? item.file) === 'string') {
              candidatePaths.push(String(item.filePath ?? item.file))
            }
          }
        }
        for (const candidate of candidatePaths) {
          const matched = matchesDeclared(latestPredesign.declaredFiles, candidate)
          if (matched) touchedDeclared.add(matched)
        }

        const output = typeof toolPart.state.output === 'string' ? toolPart.state.output : undefined
        const push = extractChimeraPushSignals(output)
        if (push && push.scopeDrifts.length > 0) {
          driftCount += push.scopeDrifts.length
          latestDriftMessageId = msg.info.id
        }
      }

      if ((lower === 'chimera_audit_recent' || lower === 'chimera_audit') && toolPart.state.status === 'completed') {
        const meta = isRecord(toolPart.state.metadata) ? toolPart.state.metadata : undefined
        const obligations = Array.isArray(meta?.obligations) ? meta.obligations.filter(isRecord) : []
        pendingObligations = obligations.filter(
          item => item.status === 'pending' || item.status === 'claimed',
        ).length
        closedOut = true
        auditMessageId = msg.info.id
      }
    }
  }

  return {
    blueprintMessageId: latestPredesign.messageId,
    latestDriftMessageId,
    auditMessageId,
    intent: latestPredesign.intent,
    declaredCount: latestPredesign.declaredFiles.length,
    touchedDeclaredCount: touchedDeclared.size,
    driftCount,
    closedOut,
    pendingObligations,
  }
}
