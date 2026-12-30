import { SeededRng } from '../../engine/prng'
import type { ResolvedFraming } from '../../engine/types'
import type { BaseTrialSpec } from '../types'
import { formatProbPct } from './logOddsScale'

export type FastBayesCategory =
  | 'base_rate_trap'
  | 'weak_evidence'
  | 'negative_rule_out'
  | 'sequential_update'

export interface EvidenceStep {
  label: string
  result: 'POSITIVE' | 'NEGATIVE'
  displayMode: 'sens_spec' | 'lr'
  sensitivity: number // P(+ | H)
  specificity: number // P(- | ~H)
  lrApplied: number // LR+ if POSITIVE, LR- if NEGATIVE
}

export interface FastBayesPayload {
  hypothesisLabel: string
  prior: number // P(H)
  steps: EvidenceStep[]
  truePosterior: number // P(H | E)
  // Exact 2x2 mosaic cells for post-trial Eikosogram
  mosaic: {
    tp: number // P(H and E)
    fp: number // P(~H and E)
    fn: number // P(H and ~E)
    tn: number // P(~H and ~E)
  }
}

export type FastBayesTrial = BaseTrialSpec<FastBayesPayload, 'fast_bayes'>

const CLINICAL_SCENARIOS = [
  { h: 'Pulmonary Embolism', t1: 'D-Dimer', t2: 'Wells / US' },
  { h: 'Bacterial Sepsis', t1: 'Procalcitonin', t2: 'Lactate > 2' },
  { h: 'CLABSI Infection', t1: 'Rapid Panel', t2: 'Culture Screen' },
  { h: 'Rare Adverse Drug Event', t1: 'Safety Alert', t2: 'Lab Marker' },
  { h: 'Bacterial Meningitis', t1: 'CSF Screen', t2: 'Gram Stain' },
]

const ABSTRACT_SCENARIOS = [
  { h: 'Hypothesis H', t1: 'Test E₁', t2: 'Test E₂' },
  { h: 'Target State H', t1: 'Signal S₁', t2: 'Signal S₂' },
  { h: 'Fault Present (H)', t1: 'Sensor A', t2: 'Sensor B' },
]

function applyStep(prior: number, step: EvidenceStep): number {
  const odds = prior / (1 - prior)
  const postOdds = odds * step.lrApplied
  return postOdds / (1 + postOdds)
}

function makeStep(
  label: string,
  result: 'POSITIVE' | 'NEGATIVE',
  sensitivity: number,
  specificity: number,
  useLrDisplay: boolean,
): EvidenceStep {
  const lrPlus = sensitivity / Math.max(0.005, 1 - specificity)
  const lrMinus = (1 - sensitivity) / Math.max(0.005, specificity)
  return {
    label,
    result,
    displayMode: useLrDisplay ? 'lr' : 'sens_spec',
    sensitivity,
    specificity,
    lrApplied: result === 'POSITIVE' ? lrPlus : lrMinus,
  }
}

export function generateFastBayesTrial(
  category: FastBayesCategory,
  theta: number,
  seed: number,
  framing: ResolvedFraming,
): FastBayesTrial {
  const rng = new SeededRng(seed)
  const scen = rng.pick(framing === 'clinical' ? CLINICAL_SCENARIOS : ABSTRACT_SCENARIOS)
  const useLr = theta >= 0.55 && rng.chance(0.45)

  let prior = 0.02
  const steps: EvidenceStep[] = []

  if (category === 'base_rate_trap') {
    prior = rng.pick([0.005, 0.01, 0.02, 0.03, 0.05])
    const sens = rng.pick([0.85, 0.9, 0.92, 0.95])
    const spec = rng.pick([0.8, 0.85, 0.9, 0.92, 0.95])
    steps.push(makeStep(scen.t1, 'POSITIVE', sens, spec, useLr))
  } else if (category === 'weak_evidence') {
    prior = rng.pick([0.2, 0.25, 0.3, 0.35, 0.4, 0.5])
    // LR+ in [1.3, 3.0]
    const sens = rng.pick([0.65, 0.7, 0.75, 0.8])
    const targetLr = rng.range(1.4, 2.8)
    const fpRate = Math.min(0.65, Math.max(0.22, sens / targetLr))
    const spec = Math.round((1 - fpRate) * 20) / 20
    steps.push(makeStep(scen.t1, 'POSITIVE', sens, spec, useLr))
  } else if (category === 'negative_rule_out') {
    prior = rng.pick([0.25, 0.35, 0.4, 0.5, 0.6])
    const sens = rng.pick([0.88, 0.9, 0.94, 0.96, 0.98])
    const spec = rng.pick([0.65, 0.75, 0.8, 0.85, 0.9])
    steps.push(makeStep(scen.t1, 'NEGATIVE', sens, spec, useLr))
  } else {
    // sequential_update: 2 conditionally independent test results
    prior = rng.pick([0.02, 0.05, 0.1, 0.2, 0.3])
    const s1 = rng.pick([0.82, 0.88, 0.9])
    const sp1 = rng.pick([0.8, 0.85, 0.9])
    const r2: 'POSITIVE' | 'NEGATIVE' = rng.chance(0.65) ? 'POSITIVE' : 'NEGATIVE'
    const s2 = rng.pick([0.8, 0.85, 0.9])
    const sp2 = rng.pick([0.78, 0.84, 0.9])
    steps.push(makeStep(scen.t1, 'POSITIVE', s1, sp1, useLr))
    steps.push(makeStep(scen.t2, r2, s2, sp2, useLr))
  }

  let truePosterior = prior
  for (const step of steps) {
    truePosterior = applyStep(truePosterior, step)
  }

  // Compute exact joint probabilities for the combined evidence event E
  const pEGivenH = steps.reduce(
    (acc, st) => acc * (st.result === 'POSITIVE' ? st.sensitivity : 1 - st.sensitivity),
    1,
  )
  const pEGivenNotH = steps.reduce(
    (acc, st) => acc * (st.result === 'POSITIVE' ? 1 - st.specificity : st.specificity),
    1,
  )

  const tp = prior * pEGivenH
  const fn = prior * (1 - pEGivenH)
  const fp = (1 - prior) * pEGivenNotH
  const tn = (1 - prior) * (1 - pEGivenNotH)

  const combinedLr = steps.reduce((acc, st) => acc * st.lrApplied, 1)

  return {
    mode: 'fast_bayes',
    category,
    seed,
    theta,
    framing,
    promptHeader: 'Estimate posterior P(H | E)',
    groundTruth: truePosterior,
    explanation: `True posterior ${formatProbPct(truePosterior)} (prior ${formatProbPct(prior)}, net LR = ${combinedLr.toFixed(2)}×).`,
    payload: {
      hypothesisLabel: scen.h,
      prior,
      steps,
      truePosterior,
      mosaic: { tp, fp, fn, tn },
    },
  }
}
