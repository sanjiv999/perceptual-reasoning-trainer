/**
 * Adaptive Response-Time-based Sequencing (ARTS) + Signal Detection Theory (SDT)
 * Mettler, Massey, & Kellman (2011; 2016) + Kellman et al. (2023)
 */

import { SeededRng } from './prng'
import { INITIAL_THETA, updateDifficultyStaircase } from './staircase'
import {
  ALL_CATEGORIES,
  MODE_CATALOG,
  STABILITY_INTERVAL_DAYS,
  type CategoryState,
  type ModeId,
} from './types'

export interface ArtsParams {
  a: number // default 0.1
  b: number // default 1.1
  W: number // error priority weight, default 20
  D: number // base enforced minimum spacing delay, default 3
  dJitter: number // +/- 0.5
  initialPriority: number // P_0 = 1.0
  decayReactivationPriority: number // P_0 = 1.5
  retirementWindow: number // k = 8 non-recurrence trials
  dPrimeThreshold: number // 2.0
  accuracyThreshold: number // 0.875 (7/8)
  thetaFloor: number // 0.6
}

export const DEFAULT_ARTS_PARAMS: ArtsParams = {
  a: 0.1,
  b: 1.1,
  W: 20,
  D: 3,
  dJitter: 0.5,
  initialPriority: 1.0,
  decayReactivationPriority: 1.5,
  retirementWindow: 8,
  dPrimeThreshold: 2.0,
  accuracyThreshold: 0.875,
  thetaFloor: 0.6,
}

const MS_PER_DAY = 86_400_000

/**
 * Peter John Acklam's rational approximation for inverse standard normal CDF.
 * Accurate to ~1e-9 across (0, 1).
 */
export function inverseNormalCdf(p: number): number {
  const clamped = Math.min(1 - 1e-12, Math.max(1e-12, p))
  const a1 = -3.969683028665376e1
  const a2 = 2.209460984245205e2
  const a3 = -2.759285104469687e2
  const a4 = 1.383577518672690e2
  const a5 = -3.066479806614716e1
  const a6 = 2.506628277459239e0

  const b1 = -5.447609879822406e1
  const b2 = 1.615858368580409e2
  const b3 = -1.556989798598866e2
  const b4 = 6.680131188771972e1
  const b5 = -1.328068155288572e1

  const c1 = -7.784894002430293e-3
  const c2 = -3.223964580411365e-1
  const c3 = -2.400758277161838e0
  const c4 = -2.549732539343734e0
  const c5 = 4.374664141464968e0
  const c6 = 2.938163982698783e0

  const d1 = 7.784695709041462e-3
  const d2 = 3.224671290700398e-1
  const d3 = 2.445134137142996e0
  const d4 = 3.754408661907416e0

  const pLow = 0.02425
  const pHigh = 1 - pLow

  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped))
    return (
      (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
      ((((d1 * q + d2) * q + d3) * q + d4) * q + 1)
    )
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5
    const r = q * q
    return (
      ((((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q) /
      (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1)
    )
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped))
  return (
    -(((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6) /
    ((((d1 * q + d2) * q + d3) * q + d4) * q + 1)
  )
}

/**
 * Compute Hautus (1995) log-linear corrected d' for a categorical class.
 */
export function computeHautusDPrime(
  hits: number,
  misses: number,
  falseAlarms: number,
  correctRejections: number,
): number {
  const hitRate = (hits + 0.5) / (hits + misses + 1)
  const faRate = (falseAlarms + 0.5) / (falseAlarms + correctRejections + 1)
  return inverseNormalCdf(hitRate) - inverseNormalCdf(faRate)
}

export function computeMedian(values: readonly number[]): number {
  if (values.length === 0) return Infinity
  const sorted = [...values].sort((x, y) => x - y)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid]!
  return (sorted[mid - 1]! + sorted[mid]!) / 2
}

export function createInitialCategoryStates(): CategoryState[] {
  return ALL_CATEGORIES.map((meta) => ({
    id: meta.id,
    mode: meta.mode,
    category: meta.category,
    status: 'unseen',
    theta: INITIAL_THETA,
    priority: DEFAULT_ARTS_PARAMS.initialPriority,
    trialsSinceSeen: DEFAULT_ARTS_PARAMS.D + 1,
    enforcedDelay: DEFAULT_ARTS_PARAMS.D,
    lastCorrect: null,
    lastRtSec: null,
    consecutiveFluent: 0,
    stabilityStep: 0,
    retiredAt: null,
    reactivatedFromDecay: false,
    falseAlarmCountdown: null,
    recentWindow: [],
    noiseWindow: [],
  }))
}

/**
 * Compute ARTS priority P_i for a single category.
 * P_i = a * (N_i - D) * [ b * (1 - alpha_i) * log10(max(RT_i, r * 1.05) / r) + alpha_i * W ]
 */
export function computeCategoryPriority(
  state: CategoryState,
  params: ArtsParams = DEFAULT_ARTS_PARAMS,
): number {
  if (state.status === 'unseen') {
    return params.initialPriority
  }
  if (state.status === 'retired') {
    return -Infinity
  }
  if (state.lastCorrect === null || state.lastRtSec === null) {
    return state.reactivatedFromDecay ? params.decayReactivationPriority : params.initialPriority
  }

  const modeMeta = MODE_CATALOG[state.mode]
  const r = modeMeta.rtFloorSec
  const alpha = state.lastCorrect ? 0 : 1
  const clampedRt = Math.max(state.lastRtSec, r * 1.05)
  const logTerm = Math.log10(clampedRt / r)
  const spacing = state.trialsSinceSeen - state.enforcedDelay

  const basePriority = params.a * spacing * (params.b * (1 - alpha) * logTerm + alpha * params.W)
  return basePriority
}

/**
 * Check retired categories whose cross-session stability interval has elapsed,
 * returning them to active with P_0 = 1.5.
 */
export function applyCrossSessionDecay(
  states: readonly CategoryState[],
  nowMs: number,
  params: ArtsParams = DEFAULT_ARTS_PARAMS,
): { states: CategoryState[]; reactivatedIds: string[] } {
  const reactivatedIds: string[] = []
  const nextStates = states.map((s) => {
    if (s.status !== 'retired' || s.retiredAt === null) {
      return s
    }
    const stepIdx = Math.max(0, Math.min(STABILITY_INTERVAL_DAYS.length - 1, s.stabilityStep))
    const intervalMs = STABILITY_INTERVAL_DAYS[stepIdx]! * MS_PER_DAY
    if (nowMs - s.retiredAt >= intervalMs) {
      reactivatedIds.push(s.id)
      return {
        ...s,
        status: 'active' as const,
        priority: params.decayReactivationPriority,
        trialsSinceSeen: Math.max(s.trialsSinceSeen, Math.ceil(s.enforcedDelay)),
        lastCorrect: null,
        lastRtSec: null,
        retiredAt: null,
        reactivatedFromDecay: true,
        recentWindow: [],
      }
    }
    return s
  })
  return { states: nextStates, reactivatedIds }
}

/**
 * Evaluate whether an active category satisfies all 3 fluency-gated retirement criteria:
 * 1. Discrimination: d' >= 2.0 (categorical SDT modes) OR accuracy >= 87.5% (Modes 2 & 4)
 * 2. Fluency: Median RT <= T_fluent over last k = 8 non-recurrence trials
 * 3. Difficulty floor: theta_i >= 0.6
 */
export function evaluateRetirement(
  state: CategoryState,
  params: ArtsParams = DEFAULT_ARTS_PARAMS,
): {
  eligible: boolean
  dPrime: number | null
  accuracy: number
  medianRtSec: number
  nonRecurrenceCount: number
} {
  const nonRecurrence = state.recentWindow
    .filter((entry) => !entry.isFalseAlarmProbe)
    .slice(-params.retirementWindow)

  const count = nonRecurrence.length
  if (count === 0) {
    return {
      eligible: false,
      dPrime: null,
      accuracy: 0,
      medianRtSec: Infinity,
      nonRecurrenceCount: 0,
    }
  }

  const hits = nonRecurrence.filter((e) => e.correct).length
  const misses = count - hits
  const accuracy = hits / count
  const medianRtSec = computeMedian(nonRecurrence.map((e) => e.rtSec))
  const modeMeta = MODE_CATALOG[state.mode]

  let dPrime: number | null = null
  let discriminationOk = false

  if (modeMeta.usesSdt) {
    const noiseSlice = state.noiseWindow.slice(-24)
    const falseAlarms = noiseSlice.filter(Boolean).length
    const correctRejections = Math.max(noiseSlice.length - falseAlarms, count)
    dPrime = computeHautusDPrime(hits, misses, falseAlarms, correctRejections)
    discriminationOk = dPrime >= params.dPrimeThreshold
  } else {
    discriminationOk = accuracy >= params.accuracyThreshold
  }

  const eligible =
    count >= params.retirementWindow &&
    discriminationOk &&
    medianRtSec <= modeMeta.fluentThresholdSec &&
    state.theta >= params.thetaFloor

  return {
    eligible,
    dPrime,
    accuracy,
    medianRtSec,
    nonRecurrenceCount: count,
  }
}

export interface SelectionResult {
  category: CategoryState
  isFalseAlarmProbe: boolean
  isMaintenanceReview: boolean
}

/**
 * Select the next category among enabled modes according to ARTS + SDT rules.
 */
export function selectNextCategory(
  states: readonly CategoryState[],
  enabledModes: readonly ModeId[],
  rng: SeededRng,
  params: ArtsParams = DEFAULT_ARTS_PARAMS,
): SelectionResult {
  const modeSet = new Set(enabledModes)
  const pool = states.filter((s) => modeSet.has(s.mode))
  if (pool.length === 0) {
    throw new Error('No categories available for enabled modes')
  }

  const activePool = pool.filter((s) => s.status !== 'retired')

  // If every category in enabled modes is retired, fall back to maintenance review
  // picking the category closest to its next decay date (earliest retiredAt).
  if (activePool.length === 0) {
    const sortedRetired = [...pool].sort((a, b) => {
      const aDue = (a.retiredAt ?? 0) + STABILITY_INTERVAL_DAYS[Math.min(a.stabilityStep, 4)]! * MS_PER_DAY
      const bDue = (b.retiredAt ?? 0) + STABILITY_INTERVAL_DAYS[Math.min(b.stabilityStep, 4)]! * MS_PER_DAY
      return aDue - bDue
    })
    return {
      category: sortedRetired[0]!,
      isFalseAlarmProbe: false,
      isMaintenanceReview: true,
    }
  }

  // 1. Check due SDT false-alarm recurrence probes (recurs in 2-3 trials, never back-to-back)
  const dueFaProbes = activePool.filter(
    (s) => s.falseAlarmCountdown !== null && s.falseAlarmCountdown <= 0 && s.trialsSinceSeen >= 1,
  )
  if (dueFaProbes.length > 0) {
    // Pick the most overdue FA probe, breaking ties randomly
    dueFaProbes.sort((a, b) => (a.falseAlarmCountdown ?? 0) - (b.falseAlarmCountdown ?? 0))
    const bestCd = dueFaProbes[0]!.falseAlarmCountdown
    const tied = dueFaProbes.filter((s) => s.falseAlarmCountdown === bestCd)
    return {
      category: rng.pick(tied),
      isFalseAlarmProbe: true,
      isMaintenanceReview: false,
    }
  }

  // 2. Enforce minimum spacing delay D_i (unseen categories are immediately eligible)
  // Also defer categories awaiting a pending FA probe countdown (> 0) if other candidates exist
  const eligible = activePool.filter(
    (s) =>
      (s.status === 'unseen' || s.trialsSinceSeen >= s.enforcedDelay) &&
      (s.falseAlarmCountdown === null || s.falseAlarmCountdown <= 0),
  )

  const candidates =
    eligible.length > 0
      ? eligible
      : // Fallback when pool is smaller than D: pick the longest-unseen category
        (() => {
          const maxN = Math.max(...activePool.map((s) => s.trialsSinceSeen))
          return activePool.filter((s) => s.trialsSinceSeen === maxN)
        })()

  // 3. Recompute priority P_i and select argmax (ties broken randomly via PRNG)
  let bestScore = -Infinity
  let bestCandidates: CategoryState[] = []

  for (const cat of candidates) {
    const score = computeCategoryPriority(cat, params)
    if (score > bestScore + 1e-9) {
      bestScore = score
      bestCandidates = [cat]
    } else if (Math.abs(score - bestScore) <= 1e-9) {
      bestCandidates.push(cat)
    }
  }

  return {
    category: rng.pick(bestCandidates),
    isFalseAlarmProbe: false,
    isMaintenanceReview: false,
  }
}

export interface TrialUpdateInput {
  categoryId: string
  correct: boolean
  rtSec: number
  timedOut: boolean
  userResponseCategory?: string // for SDT false-alarm boosting in categorical modes
  isFalseAlarmProbe: boolean
  nowMs: number
}

/**
 * Update all category states after a completed trial:
 * - Increment N_j for other categories and tick down FA recurrence countdowns
 * - Update target category staircase, recentWindow, retirement check
 * - Apply SDT false-alarm boost to erroneously selected category B in Modes 1, 3, 5
 * - Recompute priority P_i for all categories
 */
export function recordTrialOutcome(
  states: readonly CategoryState[],
  input: TrialUpdateInput,
  rng: SeededRng,
  params: ArtsParams = DEFAULT_ARTS_PARAMS,
): {
  states: CategoryState[]
  retiredNow: boolean
  boostedFalseAlarmId: string | null
} {
  const target = states.find((s) => s.id === input.categoryId)
  if (!target) {
    throw new Error(`Unknown category id: ${input.categoryId}`)
  }

  const modeMeta = MODE_CATALOG[target.mode]
  let retiredNow = false
  let boostedFalseAlarmId: string | null = null

  const falseAlarmTargetId =
    !input.correct &&
    !input.timedOut &&
    modeMeta.usesSdt &&
    input.userResponseCategory &&
    input.userResponseCategory !== target.category
      ? `${target.mode}:${input.userResponseCategory}`
      : null

  const nextStates = states.map((s) => {
    // 1. Target category update
    if (s.id === target.id) {
      const staircase = updateDifficultyStaircase(
        s.theta,
        s.consecutiveFluent,
        input.correct,
        input.rtSec,
        modeMeta.fluentThresholdSec,
        input.timedOut,
      )

      // On lapse after decay reactivation, step stability down by 1
      let nextStabilityStep = s.stabilityStep
      if (!input.correct && s.reactivatedFromDecay) {
        nextStabilityStep = Math.max(0, s.stabilityStep - 1)
      }

      const nextWindow = [
        ...s.recentWindow,
        {
          correct: input.correct,
          rtSec: input.rtSec,
          isFalseAlarmProbe: input.isFalseAlarmProbe,
        },
      ].slice(-24)

      const jitteredDelay = Math.max(
        1,
        params.D + (rng.next() * 2 - 1) * params.dJitter,
      )

      let updated: CategoryState = {
        ...s,
        status: s.status === 'retired' ? 'retired' : 'active',
        theta: staircase.theta,
        consecutiveFluent: staircase.consecutiveFluent,
        trialsSinceSeen: 0,
        enforcedDelay: Math.round(jitteredDelay * 100) / 100,
        lastCorrect: input.correct && !input.timedOut,
        lastRtSec: input.rtSec,
        falseAlarmCountdown: null,
        stabilityStep: nextStabilityStep,
        recentWindow: nextWindow,
      }

      // Check fluency-gated retirement (only if currently active)
      if (updated.status === 'active') {
        const evalRes = evaluateRetirement(updated, params)
        if (evalRes.eligible) {
          retiredNow = true
          const advancedStep = updated.reactivatedFromDecay
            ? Math.min(STABILITY_INTERVAL_DAYS.length - 1, updated.stabilityStep + 1)
            : updated.stabilityStep
          updated = {
            ...updated,
            status: 'retired',
            retiredAt: input.nowMs,
            stabilityStep: advancedStep,
            reactivatedFromDecay: false,
            priority: -Infinity,
          }
        }
      }

      if (updated.status !== 'retired') {
        updated.priority = computeCategoryPriority(updated, params)
      }

      return updated
    }

    // 2. Non-target categories
    const nextTrialsSinceSeen = s.trialsSinceSeen + 1
    let nextCountdown =
      s.falseAlarmCountdown !== null ? s.falseAlarmCountdown - 1 : null
    let nextNoiseWindow = s.noiseWindow
    let nextStatus = s.status

    // Track noise trials (CR vs FA) for other categories in the same categorical SDT mode
    if (modeMeta.usesSdt && s.mode === target.mode) {
      const isFalseAlarm = s.id === falseAlarmTargetId
      nextNoiseWindow = [...s.noiseWindow, isFalseAlarm].slice(-32)

      if (isFalseAlarm) {
        boostedFalseAlarmId = s.id
        // Recur in 2-3 trials (+/- 1 jitter clamped to [2, 4])
        const baseDelay = rng.int(2, 3)
        nextCountdown = baseDelay
        if (nextStatus === 'retired') {
          // A false alarm on a retired category reactivates it for discrimination tightening
          nextStatus = 'active'
        }
      }
    }

    const updated: CategoryState = {
      ...s,
      status: nextStatus,
      trialsSinceSeen: nextTrialsSinceSeen,
      falseAlarmCountdown: nextCountdown,
      noiseWindow: nextNoiseWindow,
    }

    updated.priority = computeCategoryPriority(updated, params)
    return updated
  })

  return { states: nextStates, retiredNow, boostedFalseAlarmId }
}
