import { describe, expect, it } from 'vitest'
import { auditCausalIdentification, isAcyclic } from '../engine/causal/dsep'
import { ALL_CATEGORIES, MODE_CATALOG } from '../engine/types'
import { generateTrial } from '../modes/registry'
import { probToSlider, sliderToProb } from '../modes/fastBayes/logOddsScale'
import type { SignalNullCategory } from '../modes/signalNull/generator'

function mean(arr: number[]): number {
  return arr.reduce((a, b) => a + b, 0) / arr.length
}

function std(arr: number[]): number {
  const m = mean(arr)
  return Math.sqrt(arr.reduce((a, v) => a + (v - m) ** 2, 0) / arr.length) || 1
}

describe('Procedural Generator Determinism, Validity & Anti-Leakage Audit', () => {
  it('guarantees byte-identical PRNG determinism across all 5 modes and 24 categories', () => {
    for (const cat of ALL_CATEGORIES) {
      for (const framing of ['clinical', 'abstract'] as const) {
        const seed = 123456789
        const theta = 0.55
        const t1 = generateTrial(cat.mode, cat.category, theta, seed, framing)
        const t2 = generateTrial(cat.mode, cat.category, theta, seed, framing)
        expect(JSON.stringify(t1)).toBe(JSON.stringify(t2))
      }
    }
  })

  it('passes Mode 1 (Signal vs. Null) 500-trial statistical anti-leakage audit (|mean diff| < 0.15 SD)', () => {
    const categories = MODE_CATALOG.signal_null.categories.map(
      (c) => c.category as SignalNullCategory,
    )
    const statsByCat: Record<
      string,
      { ns: number[]; xSpans: number[]; slopeSigns: number[] }
    > = {}

    for (const cat of categories) {
      const ns: number[] = []
      const xSpans: number[] = []
      const slopeSigns: number[] = []
      for (let i = 0; i < 500; i++) {
        const theta = (i % 10) / 10
        const trial = generateTrial('signal_null', cat, theta, 90000 + i * 17, i % 2 === 0 ? 'clinical' : 'abstract')
        expect(trial.mode).toBe('signal_null')
        if (trial.mode !== 'signal_null') continue

        // Validity invariants: no NaN/Infinity coordinates
        const p = trial.payload
        expect(Number.isFinite(p.xDomain[0]) && Number.isFinite(p.xDomain[1])).toBe(true)
        expect(Number.isFinite(p.yDomain[0]) && Number.isFinite(p.yDomain[1])).toBe(true)
        if (p.points) {
          for (const pt of p.points) {
            expect(Number.isFinite(pt.x) && Number.isFinite(pt.y)).toBe(true)
          }
        }
        if (p.series) {
          for (const pt of p.series) {
            expect(Number.isFinite(pt.x) && Number.isFinite(pt.y)).toBe(true)
          }
        }
        if (p.bars) {
          for (const b of p.bars) {
            expect(Number.isFinite(b.value) && b.n > 0).toBe(true)
          }
        }

        ns.push(p.nuisanceStats.n)
        xSpans.push(p.nuisanceStats.xSpan)
        slopeSigns.push(p.nuisanceStats.slopeSign)
      }
      statsByCat[cat] = { ns, xSpans, slopeSigns }
    }

    const base = statsByCat['real_signal']!
    const baseNSd = std(base.ns)
    const baseXSd = std(base.xSpans)
    const baseSignSd = std(base.slopeSigns)

    for (const trapCat of categories) {
      if (trapCat === 'real_signal') continue
      const trap = statsByCat[trapCat]!
      const diffN = Math.abs(mean(trap.ns) - mean(base.ns)) / baseNSd
      const diffX = Math.abs(mean(trap.xSpans) - mean(base.xSpans)) / baseXSd
      const diffSign = Math.abs(mean(trap.slopeSigns) - mean(base.slopeSigns)) / baseSignSd

      expect(diffN).toBeLessThan(0.15)
      expect(diffX).toBeLessThan(0.15)
      expect(diffSign).toBeLessThan(0.15)
    }
  })

  it('passes Mode 2 (Multi-Rep Imposter) modality-balance and numeric validity invariants', () => {
    for (const cat of MODE_CATALOG.multi_rep.categories) {
      for (let i = 0; i < 60; i++) {
        const trial = generateTrial('multi_rep', cat.category, (i % 10) / 10, 5000 + i * 31, i % 2 === 0 ? 'clinical' : 'abstract')
        if (trial.mode !== 'multi_rep') continue
        expect(trial.payload.tiles.length).toBe(4)
        expect(trial.payload.tiles.filter((t) => t.isImposter).length).toBe(1)

        // Modality counts must NEVER be 3+1 (anti-shortcut rule)
        const counts = new Map<string, number>()
        for (const tile of trial.payload.tiles) {
          counts.set(tile.modality, (counts.get(tile.modality) ?? 0) + 1)
          if (tile.curvePoints) {
            for (const pt of tile.curvePoints) {
              expect(Number.isFinite(pt.x) && Number.isFinite(pt.y)).toBe(true)
            }
          }
        }
        const countVals = [...counts.values()]
        expect(countVals).not.toContain(3)
      }
    }
  })

  it('passes Mode 3 (Causal Trap) exact Bayes-Ball verification, node bounds, and zero-overlap invariants', () => {
    for (const cat of MODE_CATALOG.causal_trap.categories) {
      for (let i = 0; i < 80; i++) {
        const theta = (i % 10) / 10
        const trial = generateTrial('causal_trap', cat.category, theta, 7000 + i * 19, i % 2 === 0 ? 'clinical' : 'abstract')
        if (trial.mode !== 'causal_trap') continue
        const { dag, conditioningSet, nodes } = trial.payload

        expect(dag.nodes.length).toBeGreaterThanOrEqual(3)
        expect(dag.nodes.length).toBeLessThanOrEqual(5)
        expect(dag.edges.length).toBeLessThanOrEqual(6)
        expect(isAcyclic(dag)).toBe(true)

        // Re-verify exact ground truth independently
        const verified = auditCausalIdentification(dag, 'X', 'Y', conditioningSet)
        expect(verified.classification).toBe(cat.category)
        expect(verified.isUnambiguous).toBe(true)

        // Verify zero overlapping nodes (>= 58px center-to-center for 24px radius nodes)
        for (let a = 0; a < nodes.length; a++) {
          for (let b = a + 1; b < nodes.length; b++) {
            const dist = Math.hypot(nodes[a]!.x - nodes[b]!.x, nodes[a]!.y - nodes[b]!.y)
            expect(dist).toBeGreaterThanOrEqual(58)
          }
        }
      }
    }
  })

  it('passes Mode 4 (Fast Bayes) probability bounds, mosaic conservation, and log-odds slider invertibility', () => {
    // Check slider invertibility across probability range
    for (const p of [0.002, 0.01, 0.05, 0.2, 0.5, 0.8, 0.95, 0.995]) {
      const pos = probToSlider(p)
      const roundTrip = sliderToProb(pos)
      expect(Math.abs(roundTrip - p)).toBeLessThan(0.015)
    }

    for (const cat of MODE_CATALOG.fast_bayes.categories) {
      for (let i = 0; i < 60; i++) {
        const trial = generateTrial('fast_bayes', cat.category, (i % 10) / 10, 3000 + i * 29, i % 2 === 0 ? 'clinical' : 'abstract')
        if (trial.mode !== 'fast_bayes') continue
        const { prior, truePosterior, mosaic } = trial.payload
        expect(prior).toBeGreaterThan(0)
        expect(prior).toBeLessThan(1)
        expect(truePosterior).toBeGreaterThan(0)
        expect(truePosterior).toBeLessThan(1)
        const totalArea = mosaic.tp + mosaic.fp + mosaic.fn + mosaic.tn
        expect(Math.abs(totalArea - 1)).toBeLessThan(1e-6)
        const posteriorFromMosaic = mosaic.tp / (mosaic.tp + mosaic.fp)
        expect(Math.abs(posteriorFromMosaic - truePosterior)).toBeLessThan(1e-6)
      }
    }
  })

  it('passes Mode 5 (Study & System Bias) validity invariants and shared-template anti-shortcut balance', () => {
    const validTemplates = new Set<string>()
    for (let i = 0; i < 60; i++) {
      const trial = generateTrial('study_bias', 'valid_design', (i % 10) / 10, 11000 + i * 13, i % 2 === 0 ? 'clinical' : 'abstract')
      if (trial.mode !== 'study_bias') continue
      validTemplates.add(trial.payload.template)
    }
    // Valid Design must appear across ALL 3 templates so visual layout never shortcuts the answer
    expect(validTemplates.has('cohort_timeline')).toBe(true)
    expect(validTemplates.has('prepost_trajectory')).toBe(true)
    expect(validTemplates.has('safety_barrier')).toBe(true)

    for (const cat of MODE_CATALOG.study_bias.categories) {
      for (let i = 0; i < 40; i++) {
        const trial = generateTrial('study_bias', cat.category, (i % 10) / 10, 15000 + i * 23, i % 2 === 0 ? 'clinical' : 'abstract')
        if (trial.mode !== 'study_bias') continue
        expect(trial.explanation.split(/\s+/).length).toBeLessThanOrEqual(16)
      }
    }
  })
})
