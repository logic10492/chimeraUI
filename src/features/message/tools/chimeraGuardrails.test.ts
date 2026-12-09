import { describe, expect, it } from 'vitest'
import type { Message, ToolPart } from '../../../types/message'
import {
  deriveActiveContractSummary,
  extractChimeraGateBlock,
  extractChimeraPushSignals,
  isChimeraContractTool,
  parseAffectedEntry,
} from './chimeraGuardrails'
import { extractToolData, getToolConfig } from './registry'

function makeToolPart(overrides: Partial<ToolPart> & { state: ToolPart['state'] }): ToolPart {
  return {
    id: overrides.id ?? 'part-1',
    sessionID: overrides.sessionID ?? 'ses-1',
    messageID: overrides.messageID ?? 'msg-1',
    type: 'tool',
    callID: overrides.callID ?? 'call-1',
    tool: overrides.tool ?? 'edit',
    state: overrides.state,
  }
}

describe('chimeraGuardrails push signal & gate parsers', () => {
  it('parses symbol, file:line, and multi-hop via clauses in affected entries', () => {
    expect(parseAffectedEntry('verifyToken (src/auth/jwt.ts:88) (via src/auth/index.ts, 2 hops)')).toEqual({
      raw: 'verifyToken (src/auth/jwt.ts:88) (via src/auth/index.ts, 2 hops)',
      symbols: 'verifyToken',
      filePath: 'src/auth/jwt.ts',
      line: 88,
      via: 'src/auth/index.ts',
      hops: 2,
    })

    expect(parseAffectedEntry('src/routes/login.ts:19')).toEqual({
      raw: 'src/routes/login.ts:19',
      filePath: 'src/routes/login.ts',
      line: 19,
      via: undefined,
      hops: undefined,
    })
  })

  it('extracts predesign-required and edit-intent-claim gate blocks', () => {
    const predesignBlocked = makeToolPart({
      tool: 'edit',
      state: {
        status: 'completed',
        title: 'Chimera pre-design required',
        input: { filePath: 'src/core/schema.ts', oldString: 'a', newString: 'b' },
        output:
          'High-risk mutation intercepted. Declare your intended scope with chimera_predesign first, then retry with replay: "rpl_9f2a".',
        metadata: {
          chimeraPredesignRequired: true,
          risks: [{ target: 'src/core/schema.ts', classification: 'exported-contract', highRisk: true }],
        },
      },
    })

    const block = extractChimeraGateBlock(predesignBlocked)
    expect(block).toBeDefined()
    expect(block?.kind).toBe('predesign-required')
    expect(block?.replayKey).toBe('rpl_9f2a')
    expect(block?.files).toEqual(['src/core/schema.ts'])
    expect(block?.risks).toEqual([{ target: 'src/core/schema.ts', classification: 'exported-contract' }])

    const claimBlocked = makeToolPart({
      tool: 'write',
      state: {
        status: 'completed',
        input: { filePath: 'src/server/router.ts', content: 'export {}' },
        output: 'File is currently claimed by another active agent.',
        metadata: {
          chimeraEditIntentBlocked: true,
          conflicts: [
            {
              file: 'src/server/router.ts',
              holderSessionID: 'ses-other',
              holderAgent: 'builder-2',
              holderIntent: 'Refactor HTTP routes',
            },
          ],
        },
      },
    })

    const claim = extractChimeraGateBlock(claimBlocked)
    expect(claim?.kind).toBe('edit-intent-claim')
    expect(claim?.conflicts[0]).toMatchObject({
      file: 'src/server/router.ts',
      holderAgent: 'builder-2',
      holderIntent: 'Refactor HTTP routes',
    })
  })

  it('parses undeclared edit targets, multi-hop scope drift, and multi-line LSP propagation', () => {
    const output = [
      'Edit applied successfully.',
      'Propagation check: 2 dependent file(s) may be affected:',
      '  - mountRoutes (src/server/app.ts:44)',
      '    ↳ error TS2554: Expected 2 arguments, but got 1.',
      '  - src/cli/serve.ts:12',
      'Scope check: edit target(s) src/server/router.ts not declared in predesign_42 (declared: src/server/types.ts) — update predesign if intentional.',
      'Scope check: propagation reaches mountRoutes (src/server/app.ts:44) (via src/server/router.ts, 2 hops), src/cli/serve.ts (+3 more), outside the scope declared in predesign_42 (declared: src/server/types.ts).',
    ].join('\n')

    const signals = extractChimeraPushSignals(output)
    expect(signals).toBeDefined()
    expect(signals?.scopeDrifts).toHaveLength(2)

    const [undeclared, multiHop] = signals!.scopeDrifts
    expect(undeclared.kind).toBe('undeclared-target')
    expect(undeclared.predesignId).toBe('predesign_42')
    expect(undeclared.declaredFiles).toEqual(['src/server/types.ts'])
    expect(undeclared.entries[0]?.filePath).toBe('src/server/router.ts')

    expect(multiHop.kind).toBe('propagation-outside-scope')
    expect(multiHop.deepestHops).toBe(2)
    expect(multiHop.extraCount).toBe(3)
    expect(multiHop.entries).toHaveLength(2)
    expect(multiHop.entries[0]).toMatchObject({
      symbols: 'mountRoutes',
      filePath: 'src/server/app.ts',
      line: 44,
      via: 'src/server/router.ts',
      hops: 2,
    })

    expect(signals?.propagation?.dependentCount).toBe(2)
    expect(signals?.propagation?.entries[0]?.diagnostics).toEqual([
      'error TS2554: Expected 2 arguments, but got 1.',
    ])
  })

  it('ignores clean "no dependents found" propagation lines when no scope drift exists', () => {
    expect(extractChimeraPushSignals('Edit applied.\nPropagation check: no dependents found.')).toBeUndefined()
  })
})

describe('registry extractToolData Chimera integration', () => {
  it('retains chimeraPush signals alongside metadata.diff on completed edits', () => {
    const part = makeToolPart({
      tool: 'edit',
      state: {
        status: 'completed',
        input: { filePath: 'src/a.ts', oldString: 'const x = 1', newString: 'const x = 2' },
        output:
          'Updated src/a.ts\nScope check: edit target(s) src/a.ts not declared in predesign_1 (declared: src/b.ts)',
        metadata: {
          filepath: 'src/a.ts',
          diff: '@@ -1 +1 @@\n-const x = 1\n+const x = 2',
          filediff: { additions: 1, deletions: 1 },
        },
      },
    })

    const extracted = extractToolData(part)
    expect(extracted.diff).toContain('+const x = 2')
    expect(extracted.chimeraPush?.scopeDrifts).toHaveLength(1)
    expect(extracted.chimeraPush?.scopeDrifts[0]?.kind).toBe('undeclared-target')
  })

  it('suppresses synthesized fake diffs when an edit or write is blocked by a Chimera gate', () => {
    const blockedEdit = makeToolPart({
      tool: 'edit',
      state: {
        status: 'completed',
        input: { filePath: 'src/a.ts', oldString: 'old', newString: 'new' },
        output: 'Blocked by predesign gate. replay: "rpl_1"',
        metadata: { chimeraPredesignRequired: true, files: ['src/a.ts'] },
      },
    })

    const extracted = extractToolData(blockedEdit)
    expect(extracted.chimeraGateBlock?.kind).toBe('predesign-required')
    expect(extracted.diff).toBeUndefined()
  })

  it('extracts multi-file metadata.filediffs for ast_edit and routes chimera contract tools', () => {
    const astPart = makeToolPart({
      tool: 'ast_edit',
      state: {
        status: 'completed',
        input: { pattern: 'foo($A)' },
        output: 'Propagation check: 1 dependent file(s) may be affected: src/consumer.ts:10.',
        metadata: {
          filediffs: [
            { file: 'src/one.ts', before: 'foo(1)', after: 'bar(1)', additions: 1, deletions: 1 },
            { file: 'src/two.ts', before: 'foo(2)', after: 'bar(2)', additions: 1, deletions: 1 },
          ],
        },
      },
    })

    const extracted = extractToolData(astPart)
    expect(extracted.files).toHaveLength(2)
    expect(extracted.files?.[0]?.filePath).toBe('src/one.ts')
    expect(extracted.chimeraPush?.propagation?.dependentCount).toBe(1)

    expect(isChimeraContractTool('chimera_predesign')).toBe(true)
    expect(isChimeraContractTool('chimera_audit_recent')).toBe(true)
    expect(getToolConfig('chimera_predesign')?.renderer).toBeDefined()
  })
})

describe('deriveActiveContractSummary', () => {
  it('derives blueprint file coverage, scope drift count, and audit closeout status', () => {
    const messages: Message[] = [
      {
        info: { id: 'msg-blueprint', sessionID: 'ses-1', role: 'assistant', time: { created: 1 } } as Message['info'],
        parts: [
          makeToolPart({
            id: 'p-1',
            messageID: 'msg-blueprint',
            tool: 'chimera_predesign',
            state: {
              status: 'completed',
              input: {
                intent: 'Unify WebUI G2 corner tokens',
                files: ['src/index.css', 'src/themes/index.ts'],
              },
              output: 'Predesign registered: predesign_77',
            },
          }),
        ],
      },
      {
        info: { id: 'msg-edit', sessionID: 'ses-1', role: 'assistant', time: { created: 2 } } as Message['info'],
        parts: [
          makeToolPart({
            id: 'p-2',
            messageID: 'msg-edit',
            tool: 'edit',
            state: {
              status: 'completed',
              input: { filePath: '/repo/src/index.css' },
              output:
                'Scope check: edit target(s) src/extra.ts not declared in predesign_77 (declared: src/index.css, src/themes/index.ts)',
              metadata: { filepath: '/repo/src/index.css', diff: '@@ -1 +1 @@' },
            },
          }),
        ],
      },
      {
        info: { id: 'msg-audit', sessionID: 'ses-1', role: 'assistant', time: { created: 3 } } as Message['info'],
        parts: [
          makeToolPart({
            id: 'p-3',
            messageID: 'msg-audit',
            tool: 'chimera_audit_recent',
            state: {
              status: 'completed',
              input: {},
              output: 'Audit clean',
              metadata: {
                obligations: [{ id: 'obl-1', status: 'resolved' }],
              },
            },
          }),
        ],
      },
    ]

    const summary = deriveActiveContractSummary(messages)
    expect(summary).toEqual({
      blueprintMessageId: 'msg-blueprint',
      latestDriftMessageId: 'msg-edit',
      auditMessageId: 'msg-audit',
      intent: 'Unify WebUI G2 corner tokens',
      declaredCount: 2,
      touchedDeclaredCount: 1,
      driftCount: 1,
      closedOut: true,
      pendingObligations: 0,
    })
  })
})
