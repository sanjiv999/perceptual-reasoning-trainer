import { SeededRng } from '../../engine/prng'
import type { ResolvedFraming } from '../../engine/types'
import type { BaseTrialSpec } from '../types'

export type MultiRepCategory =
  | 'sign_concavity'
  | 'regime_mismatch'
  | 'derivative_swap'
  | 'scale_asymptote'

export type TileModality = 'equation' | 'curve' | 'derivative' | 'table'

export interface MultiRepTile {
  index: number // 0..3 (A..D)
  modality: TileModality
  isImposter: boolean
  badge: string
  equationText?: string
  subLabel?: string
  domain: [number, number]
  yDomain?: [number, number]
  curvePoints?: Array<{ x: number; y: number }>
  tableRows?: Array<{ x: string; y: string }>
}

export interface MultiRepPayload {
  familyName: string
  imposterIndex: number
  tiles: MultiRepTile[]
  mismatchAnnotation: string
}

export type MultiRepTrial = BaseTrialSpec<MultiRepPayload, 'multi_rep'>

interface FunctionDef {
  id: string
  label: string
  clinicalLabel: string
  varX: string
  varY: string
  domain: [number, number]
  f: (x: number) => number
  df: (x: number) => number
  eq: string
  clinicalEq: string
  // Perturbed variants per category
  perturb: Record<
    MultiRepCategory,
    {
      f: (x: number) => number
      df: (x: number) => number
      eq: string
      clinicalEq: string
      note: string
      swapToLevelInDeriv?: boolean
    }
  >
}

function buildFunctionFamily(rng: SeededRng, theta: number): FunctionDef {
  const familyKey = rng.pick([
    'quadratic',
    'exp_decay',
    'exp_growth',
    'logistic',
    'logarithmic',
    'sinusoidal',
  ] as const)

  const scaleFactor = 1.65 - theta * 0.38 // larger scale error at low theta, subtler at high theta

  switch (familyKey) {
    case 'quadratic': {
      const a = rng.pick([0.5, 1])
      const s = rng.sign()
      const k = s * a
      const c = rng.int(1, 3)
      const f = (x: number) => k * x * x + c
      const df = (x: number) => 2 * k * x
      const sStr = k > 0 ? (a === 1 ? '' : '0.5') : a === 1 ? '−' : '−0.5'
      const invStr = k > 0 ? (a === 1 ? '−' : '−0.5') : a === 1 ? '' : '0.5'
      const cAlt = Math.round((c + 2.5 * scaleFactor) * 10) / 10
      return {
        id: 'quadratic',
        label: 'Quadratic',
        clinicalLabel: 'Dose-Toxicity Curve',
        varX: 'x',
        varY: 'y',
        domain: [-3, 3],
        f,
        df,
        eq: `f(x) = ${sStr}x² + ${c}`,
        clinicalEq: `R(d) = ${sStr}d² + ${c}`,
        perturb: {
          sign_concavity: {
            f: (x) => -k * x * x + c,
            df: (x) => -2 * k * x,
            eq: `f(x) = ${invStr}x² + ${c}`,
            clinicalEq: `R(d) = ${invStr}d² + ${c}`,
            note: k > 0 ? "f''(x) < 0 here, others > 0" : "f''(x) > 0 here, others < 0",
          },
          regime_mismatch: {
            f: (x) => (k > 0 ? 1 : -1) * Math.abs(x) * 1.4 + c,
            df: (x) => (k > 0 ? 1 : -1) * (x >= 0 ? 1.4 : -1.4),
            eq: `f(x) = ${k > 0 ? '' : '−'}1.4|x| + ${c}`,
            clinicalEq: `R(d) = ${k > 0 ? '' : '−'}1.4|d| + ${c}`,
            note: 'Piecewise linear V-shape, not smooth quadratic',
          },
          derivative_swap: {
            f: (x) => 2 * k * x,
            df: (x) => k * x * x + c,
            eq: `f(x) = ${2 * k > 0 ? '' : '−'}${Math.abs(2 * k)}x`,
            clinicalEq: `R(d) = ${2 * k > 0 ? '' : '−'}${Math.abs(2 * k)}d`,
            note: 'Swaps level f(x) and slope dy/dx',
            swapToLevelInDeriv: true,
          },
          scale_asymptote: {
            f: (x) => k * x * x + cAlt,
            df: (x) => 2 * k * x,
            eq: `f(x) = ${sStr}x² + ${cAlt.toFixed(1)}`,
            clinicalEq: `R(d) = ${sStr}d² + ${cAlt.toFixed(1)}`,
            note: `Vertical intercept shifted to ${cAlt.toFixed(1)} vs ${c}`,
          },
        },
      }
    }

    case 'exp_decay': {
      const A = rng.pick([4, 6, 8])
      const rate = rng.pick([0.5, 0.7])
      const f = (x: number) => A * Math.exp(-rate * x)
      const df = (x: number) => -A * rate * Math.exp(-rate * x)
      const altA = Math.round(A * (1 + 0.45 * scaleFactor))
      return {
        id: 'exp_decay',
        label: 'Exponential Decay',
        clinicalLabel: 'PK Drug Clearance',
        varX: 't',
        varY: 'C',
        domain: [0, 5],
        f,
        df,
        eq: `f(x) = ${A}e^(−${rate}x)`,
        clinicalEq: `C(t) = ${A}e^(−${rate}t)`,
        perturb: {
          sign_concavity: {
            f: (x) => A * Math.exp(rate * x * 0.45),
            df: (x) => A * rate * 0.45 * Math.exp(rate * x * 0.45),
            eq: `f(x) = ${A}e^(+${(rate * 0.45).toFixed(2)}x)`,
            clinicalEq: `C(t) = ${A}e^(+${(rate * 0.45).toFixed(2)}t)`,
            note: "Positive growth rate (f' > 0), others decay",
          },
          regime_mismatch: {
            f: (x) => Math.max(0.1, A * (1 - x / 5.5)),
            df: () => -A / 5.5,
            eq: `f(x) = ${A}(1 − x/5.5)`,
            clinicalEq: `C(t) = ${A}(1 − t/5.5)`,
            note: 'Constant zero-order linear drop, not exponential',
          },
          derivative_swap: {
            f: (x) => -A * rate * Math.exp(-rate * x),
            df: (x) => A * Math.exp(-rate * x),
            eq: `f(x) = −${(A * rate).toFixed(1)}e^(−${rate}x)`,
            clinicalEq: `C(t) = −${(A * rate).toFixed(1)}e^(−${rate}t)`,
            note: 'Positive curve shown for negative rate dy/dx',
            swapToLevelInDeriv: true,
          },
          scale_asymptote: {
            f: (x) => altA * Math.exp(-rate * x) + 1.8,
            df: (x) => -altA * rate * Math.exp(-rate * x),
            eq: `f(x) = ${altA}e^(−${rate}x) + 1.8`,
            clinicalEq: `C(t) = ${altA}e^(−${rate}t) + 1.8`,
            note: 'Non-zero asymptote (+1.8) & altered y-intercept',
          },
        },
      }
    }

    case 'exp_growth': {
      const rate = rng.pick([0.45, 0.6])
      const f = (x: number) => Math.exp(rate * x)
      const df = (x: number) => rate * Math.exp(rate * x)
      const altRate = Math.round((rate * (1 + 0.45 * scaleFactor)) * 100) / 100
      return {
        id: 'exp_growth',
        label: 'Exponential Growth',
        clinicalLabel: 'Outbreak Growth',
        varX: 't',
        varY: 'I',
        domain: [0, 4],
        f,
        df,
        eq: `f(x) = e^(${rate}x)`,
        clinicalEq: `I(t) = e^(${rate}t)`,
        perturb: {
          sign_concavity: {
            f: (x) => Math.exp(-rate * x) * 4,
            df: (x) => -4 * rate * Math.exp(-rate * x),
            eq: `f(x) = 4e^(−${rate}x)`,
            clinicalEq: `I(t) = 4e^(−${rate}t)`,
            note: "Decaying sign (f' < 0), others grow exponentially",
          },
          regime_mismatch: {
            f: (x) => 1 + 2.2 * Math.log(x + 1),
            df: (x) => 2.2 / (x + 1),
            eq: 'f(x) = 1 + 2.2 ln(x+1)',
            clinicalEq: 'I(t) = 1 + 2.2 ln(t+1)',
            note: "Concave-down logarithmic growth (f'' < 0)",
          },
          derivative_swap: {
            f: (x) => 1 + x * 1.4,
            df: () => 1.4,
            eq: 'f(x) = 1 + 1.4x',
            clinicalEq: 'I(t) = 1 + 1.4t',
            note: 'Constant derivative instead of accelerating slope',
          },
          scale_asymptote: {
            f: (x) => 2.6 * Math.exp(altRate * x),
            df: (x) => 2.6 * altRate * Math.exp(altRate * x),
            eq: `f(x) = 2.6e^(${altRate}x)`,
            clinicalEq: `I(t) = 2.6e^(${altRate}t)`,
            note: 'Initial intercept 2.6 vs 1.0 across other tiles',
          },
        },
      }
    }

    case 'logistic': {
      const L = rng.pick([8, 10])
      const k = 1.4
      const x0 = 3
      const f = (x: number) => L / (1 + Math.exp(-k * (x - x0)))
      const df = (x: number) => {
        const y = f(x)
        return (k * y * (L - y)) / L
      }
      const altL = Math.round(L * (0.55 + 0.1 * theta))
      return {
        id: 'logistic',
        label: 'Logistic / Sigmoid',
        clinicalLabel: 'Hill Dose-Response',
        varX: 'd',
        varY: 'E',
        domain: [0, 6],
        f,
        df,
        eq: `f(x) = ${L} / (1 + e^(−1.4(x−3)))`,
        clinicalEq: `E(d) = ${L} / (1 + e^(−1.4(d−3)))`,
        perturb: {
          sign_concavity: {
            f: (x) => L / (1 + Math.exp(k * (x - x0))),
            df: (x) => {
              const y = L / (1 + Math.exp(k * (x - x0)))
              return (-k * y * (L - y)) / L
            },
            eq: `f(x) = ${L} / (1 + e^(+1.4(x−3)))`,
            clinicalEq: `E(d) = ${L} / (1 + e^(+1.4(d−3)))`,
            note: 'Inverted sigmoid (decreasing), others increase',
          },
          regime_mismatch: {
            f: (x) => (L / 6) * x,
            df: () => L / 6,
            eq: `f(x) = ${(L / 6).toFixed(2)}x`,
            clinicalEq: `E(d) = ${(L / 6).toFixed(2)}d`,
            note: 'Unsaturated linear ramp, lacks sigmoid plateau',
          },
          derivative_swap: {
            f: (x) => df(x),
            df: (x) => f(x),
            eq: `f(x) = bell peak at x = 3`,
            clinicalEq: `E(d) = bell peak at d = 3`,
            note: 'Swaps bell-shaped dy/dx with S-shaped level',
            swapToLevelInDeriv: true,
          },
          scale_asymptote: {
            f: (x) => altL / (1 + Math.exp(-k * (x - x0))),
            df: (x) => {
              const y = altL / (1 + Math.exp(-k * (x - x0)))
              return (k * y * (altL - y)) / altL
            },
            eq: `f(x) = ${altL} / (1 + e^(−1.4(x−3)))`,
            clinicalEq: `E(d) = ${altL} / (1 + e^(−1.4(d−3)))`,
            note: `Upper plateau is ${altL}, others saturate at ${L}`,
          },
        },
      }
    }

    case 'logarithmic': {
      const A = rng.pick([2, 3])
      const f = (x: number) => A * Math.log(x + 1)
      const df = (x: number) => A / (x + 1)
      return {
        id: 'logarithmic',
        label: 'Logarithmic',
        clinicalLabel: 'Diminishing Marginal Gain',
        varX: 'x',
        varY: 'y',
        domain: [0, 6],
        f,
        df,
        eq: `f(x) = ${A} ln(x + 1)`,
        clinicalEq: `U(n) = ${A} ln(n + 1)`,
        perturb: {
          sign_concavity: {
            f: (x) => 0.14 * A * x * x,
            df: (x) => 0.28 * A * x,
            eq: `f(x) = ${(0.14 * A).toFixed(2)}x²`,
            clinicalEq: `U(n) = ${(0.14 * A).toFixed(2)}n²`,
            note: "Concave up (f'' > 0), others decelerate (f'' < 0)",
          },
          regime_mismatch: {
            f: (x) => (A * 1.9) / (1 + Math.exp(-1.5 * (x - 3))),
            df: (x) => {
              const L = A * 1.9
              const y = L / (1 + Math.exp(-1.5 * (x - 3)))
              return (1.5 * y * (L - y)) / L
            },
            eq: `f(x) = ${(A * 1.9).toFixed(1)}/(1+e^(−1.5(x−3)))`,
            clinicalEq: `U(n) = ${(A * 1.9).toFixed(1)}/(1+e^(−1.5(n−3)))`,
            note: 'S-curve inflection at x = 3, not concave log',
          },
          derivative_swap: {
            f: (x) => A / (x + 1),
            df: (x) => A * Math.log(x + 1),
            eq: `f(x) = ${A} / (x + 1)`,
            clinicalEq: `U(n) = ${A} / (n + 1)`,
            note: 'Shows decreasing rate A/(x+1) in place of level',
            swapToLevelInDeriv: true,
          },
          scale_asymptote: {
            f: (x) => A * Math.log(x + 1) + 2.5,
            df: (x) => A / (x + 1),
            eq: `f(x) = ${A} ln(x + 1) + 2.5`,
            clinicalEq: `U(n) = ${A} ln(n + 1) + 2.5`,
            note: 'Starts at y(0) = 2.5 instead of 0',
          },
        },
      }
    }

    case 'sinusoidal': {
      const A = rng.pick([2, 3])
      const w = 1
      const f = (x: number) => A * Math.sin(w * x)
      const df = (x: number) => A * w * Math.cos(w * x)
      const altW = theta > 0.6 ? 1.5 : 2.0
      return {
        id: 'sinusoidal',
        label: 'Sinusoidal',
        clinicalLabel: 'Circadian Rhythm',
        varX: 't',
        varY: 'y',
        domain: [0, 6.28],
        f,
        df,
        eq: `f(x) = ${A} sin(x)`,
        clinicalEq: `y(t) = ${A} sin(t)`,
        perturb: {
          sign_concavity: {
            f: (x) => -A * Math.sin(w * x),
            df: (x) => -A * w * Math.cos(w * x),
            eq: `f(x) = −${A} sin(x)`,
            clinicalEq: `y(t) = −${A} sin(t)`,
            note: 'Phase inverted (−sin); starts downward',
          },
          regime_mismatch: {
            f: (x) => A * Math.exp(-0.35 * x),
            df: (x) => -0.35 * A * Math.exp(-0.35 * x),
            eq: `f(x) = ${A}e^(−0.35x)`,
            clinicalEq: `y(t) = ${A}e^(−0.35t)`,
            note: 'Monotonic decay instead of periodic oscillation',
          },
          derivative_swap: {
            f: (x) => A * Math.cos(w * x),
            df: (x) => A * Math.sin(w * x),
            eq: `f(x) = ${A} cos(x)`,
            clinicalEq: `y(t) = ${A} cos(t)`,
            note: 'Cosine/sine swapped (starts at peak, not 0)',
            swapToLevelInDeriv: true,
          },
          scale_asymptote: {
            f: (x) => A * Math.sin(altW * x),
            df: (x) => A * altW * Math.cos(altW * x),
            eq: `f(x) = ${A} sin(${altW}x)`,
            clinicalEq: `y(t) = ${A} sin(${altW}t)`,
            note: `Frequency ${altW}× faster than the other 3 tiles`,
          },
        },
      }
    }
  }
}

function sampleCurve(fn: (x: number) => number, domain: [number, number], steps = 42) {
  const [x0, x1] = domain
  const pts: Array<{ x: number; y: number }> = []
  for (let i = 0; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps
    pts.push({ x, y: fn(x) })
  }
  return pts
}

function sampleTable(fn: (x: number) => number, domain: [number, number]) {
  const [x0, x1] = domain
  const xs = [0, 0.33, 0.67, 1].map((t) => x0 + t * (x1 - x0))
  return xs.map((x) => ({
    x: Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1),
    y: fn(x).toFixed(2),
  }))
}

export function generateMultiRepTrial(
  category: MultiRepCategory,
  theta: number,
  seed: number,
  framing: ResolvedFraming,
): MultiRepTrial {
  const rng = new SeededRng(seed)
  const fam = buildFunctionFamily(rng, theta)
  const pert = fam.perturb[category]

  // Anti-shortcut rule: NEVER 3 of one modality + 1 of another!
  // Always pick either 4 distinct modalities OR 2+2 matched pairs.
  const layoutChoice = rng.pick([
    ['equation', 'curve', 'derivative', 'table'] as TileModality[],
    ['equation', 'curve', 'derivative', 'table'] as TileModality[],
    ['curve', 'curve', 'equation', 'equation'] as TileModality[],
    ['curve', 'curve', 'derivative', 'derivative'] as TileModality[],
    ['curve', 'curve', 'table', 'table'] as TileModality[],
  ])

  const shuffledModalities = rng.shuffle(layoutChoice)

  // Choose imposter slot that makes perturbation clearly observable in its modality
  const validImposterSlots = shuffledModalities
    .map((m, idx) => ({ m, idx }))
    .filter(({ m }) => {
      if (category === 'scale_asymptote' && fam.id === 'quadratic' && m === 'derivative') {
        // Vertical shift disappears in derivative! Avoid placing vertical-shift imposter on derivative tile
        return false
      }
      if (category === 'scale_asymptote' && fam.id === 'logarithmic' && m === 'derivative') {
        return false
      }
      return true
    })

  const imposterIndex = rng.pick(validImposterSlots).idx

  const tiles: MultiRepTile[] = shuffledModalities.map((modality, idx) => {
    const isImp = idx === imposterIndex
    const fn = isImp ? pert.f : fam.f
    const dfn = isImp ? pert.df : fam.df
    const eqText = isImp
      ? framing === 'clinical'
        ? pert.clinicalEq
        : pert.eq
      : framing === 'clinical'
        ? fam.clinicalEq
        : fam.eq

    if (modality === 'equation') {
      return {
        index: idx,
        modality,
        isImposter: isImp,
        badge: 'EQUATION',
        equationText: eqText,
        subLabel: `${fam.varX} ∈ [${fam.domain[0]}, ${Math.round(fam.domain[1] * 10) / 10}]`,
        domain: fam.domain,
      }
    }

    if (modality === 'curve') {
      const pts = sampleCurve(fn, fam.domain)
      const ys = pts.map((p) => p.y)
      const lo = Math.min(...ys)
      const hi = Math.max(...ys)
      const pad = Math.max(0.5, (hi - lo) * 0.14)
      return {
        index: idx,
        modality,
        isImposter: isImp,
        badge: framing === 'clinical' ? `${fam.varY}(${fam.varX})` : 'f(x)',
        domain: fam.domain,
        yDomain: [lo - pad, hi + pad],
        curvePoints: pts,
      }
    }

    if (modality === 'derivative') {
      const pts = sampleCurve(dfn, fam.domain)
      const ys = pts.map((p) => p.y)
      const lo = Math.min(0, ...ys)
      const hi = Math.max(0, ...ys)
      const pad = Math.max(0.5, (hi - lo) * 0.16)
      return {
        index: idx,
        modality,
        isImposter: isImp,
        badge: framing === 'clinical' ? `d${fam.varY}/d${fam.varX}` : 'dy/dx',
        domain: fam.domain,
        yDomain: [lo - pad, hi + pad],
        curvePoints: pts,
      }
    }

    return {
      index: idx,
      modality: 'table',
      isImposter: isImp,
      badge: 'TABLE',
      domain: fam.domain,
      tableRows: sampleTable(fn, fam.domain),
    }
  })

  const slotLabels = ['A', 'B', 'C', 'D']

  return {
    mode: 'multi_rep',
    category,
    seed,
    theta,
    framing,
    promptHeader: 'Tap the 1 imposter representation',
    groundTruth: imposterIndex,
    explanation: `Tile ${slotLabels[imposterIndex]}: ${pert.note}.`,
    payload: {
      familyName: framing === 'clinical' ? fam.clinicalLabel : fam.label,
      imposterIndex,
      tiles,
      mismatchAnnotation: pert.note,
    },
  }
}
