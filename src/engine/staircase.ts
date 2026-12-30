/**
 * Per-category continuous difficulty staircase (theta in [0.0, 1.0]).
 * - Initial theta = 0.25
 * - Step up (+0.08): after 3 consecutive trials that are BOTH correct AND fluent (RT <= T_fluent)
 * - Step down (-0.10): immediately on any incorrect trial or timeout
 * - Slow correct (correct && RT > T_fluent): resets streak without changing theta
 */

export const INITIAL_THETA = 0.25
export const THETA_STEP_UP = 0.08
export const THETA_STEP_DOWN = 0.10
export const FLUENT_STREAK_REQUIRED = 3

export interface StaircaseResult {
  theta: number
  consecutiveFluent: number
  stepped: 'up' | 'down' | 'none'
}

export function clampTheta(theta: number): number {
  return Math.max(0, Math.min(1, Math.round(theta * 1000) / 1000))
}

export function updateDifficultyStaircase(
  currentTheta: number,
  consecutiveFluent: number,
  correct: boolean,
  rtSec: number,
  fluentThresholdSec: number,
  timedOut = false,
): StaircaseResult {
  if (!correct || timedOut) {
    return {
      theta: clampTheta(currentTheta - THETA_STEP_DOWN),
      consecutiveFluent: 0,
      stepped: 'down',
    }
  }

  const isFluent = rtSec <= fluentThresholdSec
  if (!isFluent) {
    return {
      theta: clampTheta(currentTheta),
      consecutiveFluent: 0,
      stepped: 'none',
    }
  }

  const nextStreak = consecutiveFluent + 1
  if (nextStreak >= FLUENT_STREAK_REQUIRED) {
    return {
      theta: clampTheta(currentTheta + THETA_STEP_UP),
      consecutiveFluent: 0,
      stepped: 'up',
    }
  }

  return {
    theta: clampTheta(currentTheta),
    consecutiveFluent: nextStreak,
    stepped: 'none',
  }
}
