import { describe, expect, it } from 'vitest'
import {
  applyCrossSessionDecay,
  computeCategoryPriority,
  createInitialCategoryStates,
  DEFAULT_ARTS_PARAMS,
  recordTrialOutcome,
  selectNextCategory,
} from '../engine/artsScheduler'
import { SeededRng } from '../engine/prng'
import { MODE_CATALOG, type ModeId } from '../engine/types'

describe('ARTS + SDT Scheduler Simulation', () => {
  it('respects enforced minimum spacing delay D and boosts incorrect categories to top priority once N_i >= D', () => {
    const rng = new SeededRng(42)
    let states = createInitialCategoryStates()
    const enabledModes: ModeId[] = ['signal_null', 'causal_trap']
    let now = 1_700_000_000_000

    // Seed all categories once with fast correct responses so all are active
    for (let step = 0; step < 20; step++) {
      const sel = selectNextCategory(states, enabledModes, rng)
      // Verify enforced spacing delay D when eligible candidates existed
      if (sel.category.status === 'active' && !sel.isFalseAlarmProbe) {
        expect(sel.category.trialsSinceSeen).toBeGreaterThanOrEqual(sel.category.enforcedDelay)
      }
      const res = recordTrialOutcome(
        states,
        {
          categoryId: sel.category.id,
          correct: true,
          rtSec: 2.2,
          timedOut: false,
          isFalseAlarmProbe: sel.isFalseAlarmProbe,
          nowMs: now,
        },
        rng,
      )
      states = res.states
      now += 3000
    }

    // Force an error on a chosen category A
    const missedSelection = selectNextCategory(states, enabledModes, rng)
    const missedId = missedSelection.category.id
    states = recordTrialOutcome(
      states,
      {
        categoryId: missedId,
        correct: false,
        rtSec: 4.5,
        timedOut: false,
        isFalseAlarmProbe: false,
        nowMs: now,
      },
      rng,
    ).states

    // Advance until N_missed >= enforcedDelay; missedId should NOT be selected before D
    let sawBeforeDelay = false
    for (let t = 0; t < 4; t++) {
      const missedState = states.find((s) => s.id === missedId)!
      const sel = selectNextCategory(states, enabledModes, rng)
      if (missedState.trialsSinceSeen < missedState.enforcedDelay) {
        if (sel.category.id === missedId) sawBeforeDelay = true
      } else {
        // Once N_i >= D, error weight W=20 makes missedId strictly highest priority!
        const missedPriority = computeCategoryPriority(missedState, DEFAULT_ARTS_PARAMS)
        const othersMax = Math.max(
          ...states
            .filter(
              (s) =>
                enabledModes.includes(s.mode) &&
                s.id !== missedId &&
                s.status === 'active' &&
                s.trialsSinceSeen >= s.enforcedDelay,
            )
            .map((s) => computeCategoryPriority(s, DEFAULT_ARTS_PARAMS)),
        )
        expect(missedPriority).toBeGreaterThan(othersMax)
        expect(sel.category.id).toBe(missedId)
        break
      }
      states = recordTrialOutcome(
        states,
        {
          categoryId: sel.category.id,
          correct: true,
          rtSec: 2.1,
          timedOut: false,
          isFalseAlarmProbe: sel.isFalseAlarmProbe,
          nowMs: now + t * 2000,
        },
        rng,
      ).states
    }
    expect(sawBeforeDelay).toBe(false)
  })

  it('triggers SDT false-alarm recurrence within 2-4 trials and excludes FA probes from retirement counts', () => {
    const rng = new SeededRng(101)
    let states = createInitialCategoryStates()
    const enabledModes: ModeId[] = ['signal_null']
    let now = 1_700_000_000_000

    // Target = real_signal, User erroneously selects warped_axis
    const errRes = recordTrialOutcome(
      states,
      {
        categoryId: 'signal_null:real_signal',
        correct: false,
        rtSec: 3.1,
        timedOut: false,
        userResponseCategory: 'warped_axis',
        isFalseAlarmProbe: false,
        nowMs: now,
      },
      rng,
    )
    states = errRes.states
    expect(errRes.boostedFalseAlarmId).toBe('signal_null:warped_axis')

    let recurredAtStep = -1
    let wasMarkedFaProbe = false
    for (let step = 1; step <= 5; step++) {
      const sel = selectNextCategory(states, enabledModes, rng)
      if (sel.category.id === 'signal_null:warped_axis' && sel.isFalseAlarmProbe) {
        recurredAtStep = step
        wasMarkedFaProbe = sel.isFalseAlarmProbe
        const after = recordTrialOutcome(
          states,
          {
            categoryId: sel.category.id,
            correct: true,
            rtSec: 2.0,
            timedOut: false,
            isFalseAlarmProbe: true,
            nowMs: now + step * 2000,
          },
          rng,
        )
        states = after.states
        break
      }
      states = recordTrialOutcome(
        states,
        {
          categoryId: sel.category.id,
          correct: true,
          rtSec: 2.0,
          timedOut: false,
          isFalseAlarmProbe: sel.isFalseAlarmProbe,
          nowMs: now + step * 2000,
        },
        rng,
      ).states
    }

    expect(wasMarkedFaProbe).toBe(true)
    expect(recurredAtStep).toBeGreaterThanOrEqual(2)
    expect(recurredAtStep).toBeLessThanOrEqual(4)

    const warped = states.find((s) => s.id === 'signal_null:warped_axis')!
    const nonFaCount = warped.recentWindow.filter((e) => !e.isFalseAlarmProbe).length
    expect(nonFaCount).toBe(0)
  })

  it('does NOT retire categories for an accurate but slow user (RT > T_fluent)', () => {
    const rng = new SeededRng(2026)
    let states = createInitialCategoryStates()
    const enabledModes: ModeId[] = ['signal_null', 'causal_trap']
    let now = 1_700_000_000_000

    for (let trial = 0; trial < 200; trial++) {
      const sel = selectNextCategory(states, enabledModes, rng)
      const slowRt = MODE_CATALOG[sel.category.mode].fluentThresholdSec + 1.8
      states = recordTrialOutcome(
        states,
        {
          categoryId: sel.category.id,
          correct: true,
          rtSec: slowRt,
          timedOut: false,
          isFalseAlarmProbe: sel.isFalseAlarmProbe,
          nowMs: now,
        },
        rng,
      ).states
      now += 7000
    }

    const retired = states.filter((s) => enabledModes.includes(s.mode) && s.status === 'retired')
    expect(retired.length).toBe(0)
  })

  it('retires categories for a fast accurate user and re-activates them after cross-session decay interval', () => {
    const rng = new SeededRng(777)
    let states = createInitialCategoryStates()
    const enabledModes: ModeId[] = ['multi_rep']
    let now = 1_700_000_000_000

    // Simulate 200 fast accurate trials on Mode 2 (4 categories)
    for (let trial = 0; trial < 200; trial++) {
      const sel = selectNextCategory(states, enabledModes, rng)
      const res = recordTrialOutcome(
        states,
        {
          categoryId: sel.category.id,
          correct: true,
          rtSec: 2.8,
          timedOut: false,
          isFalseAlarmProbe: sel.isFalseAlarmProbe,
          nowMs: now,
        },
        rng,
      )
      states = res.states
      now += 3500
    }

    const retiredBeforeDecay = states.filter(
      (s) => s.mode === 'multi_rep' && s.status === 'retired',
    )
    expect(retiredBeforeDecay.length).toBe(4)
    for (const c of retiredBeforeDecay) {
      expect(c.theta).toBeGreaterThanOrEqual(0.6)
      expect(c.retiredAt).not.toBeNull()
    }

    // Advance simulated clock by 12 hours (< 1 day): should remain retired
    const halfDay = applyCrossSessionDecay(states, now + 12 * 3600 * 1000)
    expect(halfDay.reactivatedIds.length).toBe(0)

    // Advance simulated clock by 25 hours (> 1 day stability step 0): all 4 re-activate with P_0 = 1.5
    const afterOneDay = applyCrossSessionDecay(states, now + 25 * 3600 * 1000)
    expect(afterOneDay.reactivatedIds.length).toBe(4)
    for (const id of afterOneDay.reactivatedIds) {
      const reactivated = afterOneDay.states.find((s) => s.id === id)!
      expect(reactivated.status).toBe('active')
      expect(reactivated.priority).toBe(1.5)
      expect(reactivated.reactivatedFromDecay).toBe(true)
    }
  })
})
