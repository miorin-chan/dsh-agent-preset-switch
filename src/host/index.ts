import { isDeepStrictEqual } from 'node:util'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-compaction/types'
import type { Session, SessionId, SessionSeq } from '@deepseek-ai/dsh-session'
import { PATH, lossy, type Impact, type SwitchRequest, type SwitchResult } from '../protocol.js'

export const name = 'agent-preset-switch'
export const inject = ['connection', 'sessionController', 'agents', 'agentPresets']

type Composition = Awaited<ReturnType<Context['agentPresets']['compositionInventory']>>[number]
type Failure = Extract<SwitchResult, { kind: 'error' }>
// Confirmation stays untrusted until it matches the fresh comparison in full.
type Input = Omit<SwitchRequest, 'confirmed'> & { confirmed?: unknown }

function failure(code: Failure['code']): Failure {
  return { kind: 'error', code }
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !/\s/u.test(value)
}

async function parse(request: Request): Promise<Input | undefined> {
  const body = await request.text()
  if (body.length > 65536) return
  let input: Partial<Record<keyof SwitchRequest, unknown>>
  try { input = JSON.parse(body) } catch { return }
  const { sessionId, from, target, confirmed } = input ?? {}
  if (!validId(sessionId) || !validId(from) || (target !== undefined && !validId(target))) return
  if (target === undefined && confirmed !== undefined) return
  return { sessionId, from, target, confirmed }
}

function rowsOf(preset: Composition) {
  return preset.rows.map(({ entryId, moduleName, enabled }) => {
    // Cordis assigns eight random hex digits to anonymous rows at each mount.
    const id = entryId && !/^[0-9a-f]{8}$/.test(entryId) ? entryId : undefined
    const short = moduleName.replace(/^@deepseek-ai\/dsh-/, '')
    const label = id && id !== short ? `${id} (${short})` : short
    return { id, moduleName, enabled, label }
  })
}

function impactOf(current: Composition, target: Composition): Impact {
  const remaining = rowsOf(target)
  const removed: string[] = []
  const disabled: string[] = []
  // Consume matches individually, preferring active copies of an anonymous module.
  for (const row of rowsOf(current)) {
    if (!row.enabled) continue
    const same = (other: typeof row) => row.id === other.id && row.moduleName === other.moduleName
    let index = remaining.findIndex(other => other.enabled && same(other))
    if (index < 0) index = remaining.findIndex(same)
    if (index < 0) {
      removed.push(row.label)
      continue
    }
    const [match] = remaining.splice(index, 1)
    if (!match.enabled) disabled.push(row.label)
  }
  return { removed, disabled, added: remaining.filter(row => row.enabled).map(row => row.label) }
}

/** The most recent bracket in this lifecycle decides whether compaction is active. */
function compactionActive(session: Session): boolean {
  for (let seq = session.seq - 1; seq >= 0; seq--) {
    const type = session.eventAt(seq as SessionSeq)?.type
    if (type === 'compaction/start') return true
    if (type === 'compaction/end' || type === 'session/end-seed') break
  }
  return false
}

function checkSession(ctx: Context, agent: Agent, input: Input): Failure | undefined {
  const { session } = agent
  if (agent.id !== input.sessionId || session.id !== agent.id || ctx.agents.get(agent.id) !== agent
    || session.header.origin === 'subagent') return failure('unavailable')
  if (ctx.agentPresets.composedPreset(agent.ctx) !== input.from
    || ctx.agentPresets.presetForSession(session) !== input.from) return failure('stale')
  if (agent.status !== 'idle' || agent.inbox.nextTurn.length || agent.inbox.nextStep.length
    || ctx.agents.turnBoundaryOf(session).openTurnStartSeq !== null) return failure('busy')
  if (compactionActive(session)) return failure('compacting')
}

function commit(ctx: Context, agent: Agent, target: string): Promise<SwitchResult> | Failure {
  try {
    // Claim true idle synchronously. A later prompt waits for both the rebind and its log entry.
    return agent.runMaintenance<SwitchResult>(async () => {
      const preset = await ctx.agentPresets.recompose(agent.ctx, target)
      agent.session.append('agent-preset/selected', { agentPreset: preset.id })
      return { kind: 'done' }
    })
  } catch {
    // A different maintenance operation may hold the Agent while its status still reads idle.
    return failure('busy')
  }
}

export function apply(ctx: Context): void {
  const switching = new Set<SessionId>()
  let closed = false

  async function handle(input: Input, signal: AbortSignal): Promise<SwitchResult> {
    const sessionId = input.sessionId as SessionId
    const { from, target, confirmed } = input
    if (closed || signal.aborted) return failure('unavailable')
    if (switching.has(sessionId)) return failure('busy')
    if (target !== undefined) switching.add(sessionId)
    try {
      const resolved = await ctx.sessionController.resolveAgent(sessionId)
      if (closed || signal.aborted || !('agent' in resolved)) return failure('unavailable')
      const { agent } = resolved
      const rejected = checkSession(ctx, agent, input)
      if (rejected) return rejected

      const inventory = await ctx.agentPresets.compositionInventory()
      if (closed || signal.aborted) return failure('unavailable')
      const changed = checkSession(ctx, agent, input)
      if (changed) return changed
      const available = inventory.filter(p => p.broken === undefined && p.rows.every(row => row.enabled !== 'conditional'))
      const current = available.find(p => p.id === from)
      if (!current) return failure('unavailable')
      // A live Agent can retain an older revision after its declaration changes.
      const [live] = ctx.agentPresets.inspectCompositions(agent.ctx)
      const modules = current.rows.filter(row => row.enabled).map(row => row.moduleName)
      if (live?.id !== from || !isDeepStrictEqual(live.modules.map(m => m.moduleName), modules)) return failure('stale')

      if (target === undefined) {
        const presets = available.map(p => ({
          id: p.id, name: p.name,
          // rc.4 returns the display description but omits it from the inventory type.
          description: 'description' in p && typeof p.description === 'string' ? p.description : undefined,
          impact: impactOf(current, p),
        }))
        return { kind: 'ready', presets }
      }
      const next = available.find(p => p.id === target)
      if (!next) return failure('unavailable')
      const impact = impactOf(current, next)
      if ((lossy(impact) || confirmed !== undefined) && !isDeepStrictEqual(confirmed, impact)) return failure('stale')
      if (target === from) return { kind: 'done' }
      return await commit(ctx, agent, target)
    } catch (error) {
      ctx.logger.warn('agent-preset-switch: %s', error)
      return failure('failed')
    } finally {
      if (target !== undefined) switching.delete(sessionId)
    }
  }

  ctx.effect(() => {
    // Connection rejects non-owner peers before dispatching an exact Fetch route.
    const unregister = ctx.connection.fetch.register({
      path: PATH, methods: ['POST'], requestBody: 'buffered',
      async fetch(request) {
        const input = await parse(request)
        const result = input ? await handle(input, request.signal) : failure('invalid')
        return Response.json(result, { headers: { 'cache-control': 'no-store' } })
      },
    })
    return () => {
      closed = true
      return unregister()
    }
  }, 'agent-preset-switch: owner route')
}
