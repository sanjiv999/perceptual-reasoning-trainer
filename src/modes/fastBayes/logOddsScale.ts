/**
 * Piecewise log-odds slider mapping for Mode 4 (Fast Bayes).
 * Maps slider position in [0, 1000] across anchor knots:
 * 0.1%, 0.5%, 1%, 2%, 5%, 10%, 20%, 35%, 50%, 65%, 80%, 90%, 95%, 98%, 99%, 99.9%
 */

export const LOG_ODDS_KNOTS_PCT = [
  0.1, 0.5, 1, 2, 5, 10, 20, 35, 50, 65, 80, 90, 95, 98, 99, 99.9,
] as const

export const SLIDER_MIN = 0
export const SLIDER_MAX = 1000

export function logit(p: number): number {
  const clamped = Math.min(0.9999, Math.max(0.0001, p))
  return Math.log(clamped / (1 - clamped))
}

export function invLogit(l: number): number {
  return 1 / (1 + Math.exp(-l))
}

const KNOT_LOGITS = LOG_ODDS_KNOTS_PCT.map((pct) => logit(pct / 100))

/** Convert slider integer [0..1000] -> probability in [0.001, 0.999] */
export function sliderToProb(pos: number): number {
  const clamped = Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, pos))
  const segments = KNOT_LOGITS.length - 1
  const scaled = (clamped / SLIDER_MAX) * segments
  const idx = Math.min(segments - 1, Math.floor(scaled))
  const frac = scaled - idx
  const l = KNOT_LOGITS[idx]! + frac * (KNOT_LOGITS[idx + 1]! - KNOT_LOGITS[idx]!)
  return invLogit(l)
}

/** Inverse: probability in (0, 1) -> slider position [0..1000] */
export function probToSlider(p: number): number {
  const targetL = logit(Math.max(0.001, Math.min(0.999, p)))
  const segments = KNOT_LOGITS.length - 1
  if (targetL <= KNOT_LOGITS[0]!) return SLIDER_MIN
  if (targetL >= KNOT_LOGITS[segments]!) return SLIDER_MAX

  for (let i = 0; i < segments; i++) {
    const lo = KNOT_LOGITS[i]!
    const hi = KNOT_LOGDS_AT(i + 1)
    if (targetL >= lo && targetL <= hi) {
      const frac = (targetL - lo) / Math.max(1e-9, hi - lo)
      return Math.round(((i + frac) / segments) * SLIDER_MAX)
    }
  }
  return 500
}

function KNOT_LOGDS_AT(i: number): number {
  return KNOT_LOGITS[i]!
}

export function formatProbPct(p: number): string {
  const pct = p * 100
  if (pct < 1) return `${pct.toFixed(2)}%`
  if (pct < 10 || pct > 90) return `${pct.toFixed(1)}%`
  return `${Math.round(pct)}%`
}

/** Tolerance in log-odds units: tightens linearly from 0.80 at theta=0 to 0.30 at theta=1 */
export function bayesLogitTolerance(theta: number): number {
  return 0.80 - 0.50 * Math.max(0, Math.min(1, theta))
}

export function scoreBayesEstimate(
  userProb: number,
  trueProb: number,
  theta: number,
): {
  correct: boolean
  brierScore: number
  logitError: number
  tolerance: number
} {
  const brierScore = (userProb - trueProb) ** 2
  const logitError = Math.abs(logit(userProb) - logit(trueProb))
  const tolerance = bayesLogitTolerance(theta)
  return {
    correct: logitError <= tolerance,
    brierScore,
    logitError,
    tolerance,
  }
}
