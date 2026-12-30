import type { ModeId, ResolvedFraming } from '../engine/types'

export interface BaseTrialSpec<TPayload = unknown, TMode extends ModeId = ModeId> {
  mode: TMode
  category: string
  seed: number
  theta: number
  framing: ResolvedFraming
  promptHeader: string
  groundTruth: string | number
  explanation: string // <= 14 words terse explanation
  payload: TPayload
}

export interface TrialEvaluation {
  correct: boolean
  groundTruth: string | number
  brierScore?: number
  logitError?: number
  explanation: string
}
