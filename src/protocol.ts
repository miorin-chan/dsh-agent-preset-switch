export const PATH = '/api/dsh-agent-preset-switch'

export interface Impact {
  removed: string[]
  disabled: string[]
  added: string[]
}

export function lossy(impact: Impact): boolean {
  return impact.removed.length > 0 || impact.disabled.length > 0
}

export interface Preset {
  id: string
  name?: string
  description?: string
  impact: Impact
}

export interface SwitchRequest {
  sessionId: string
  from: string
  target?: string
  confirmed?: Impact
}

export type SwitchResult =
  | { kind: 'ready'; presets: Preset[] }
  | { kind: 'done' }
  | { kind: 'error'; code: 'busy' | 'compacting' | 'stale' | 'unavailable' | 'invalid' | 'failed' }
