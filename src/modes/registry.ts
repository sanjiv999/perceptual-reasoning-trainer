import type { FramingMode, ModeId, ResolvedFraming } from '../engine/types'
import { SeededRng } from '../engine/prng'
import { generateCausalTrapTrial, type CausalTrapTrial } from './causalTrap/generator'
import type { CausalCategory } from '../engine/causal/dsep'
import { generateFastBayesTrial, type FastBayesCategory, type FastBayesTrial } from './fastBayes/generator'
import { generateMultiRepTrial, type MultiRepCategory, type MultiRepTrial } from './multiRep/generator'
import { generateSignalNullTrial, type SignalNullCategory, type SignalNullTrial } from './signalNull/generator'
import { generateStudyBiasTrial, type StudyBiasCategory, type StudyBiasTrial } from './studyBias/generator'

export type AnyTrialSpec =
  | SignalNullTrial
  | MultiRepTrial
  | CausalTrapTrial
  | FastBayesTrial
  | StudyBiasTrial

export function resolveFraming(framingMode: FramingMode, seed: number): ResolvedFraming {
  if (framingMode === 'clinical') return 'clinical'
  if (framingMode === 'abstract') return 'abstract'
  // Mixed: 60% clinical/safety, 40% abstract for high variety & direct work relevance
  const rng = new SeededRng(seed ^ 0x9e3779b9)
  return rng.chance(0.6) ? 'clinical' : 'abstract'
}

export function generateTrial(
  mode: ModeId,
  category: string,
  theta: number,
  seed: number,
  framing: ResolvedFraming = 'clinical',
): AnyTrialSpec {
  switch (mode) {
    case 'signal_null':
      return generateSignalNullTrial(category as SignalNullCategory, theta, seed, framing)
    case 'multi_rep':
      return generateMultiRepTrial(category as MultiRepCategory, theta, seed, framing)
    case 'causal_trap':
      return generateCausalTrapTrial(category as CausalCategory, theta, seed, framing)
    case 'fast_bayes':
      return generateFastBayesTrial(category as FastBayesCategory, theta, seed, framing)
    case 'study_bias':
      return generateStudyBiasTrial(category as StudyBiasCategory, theta, seed, framing)
  }
}
