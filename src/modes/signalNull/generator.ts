import { SeededRng } from '../../engine/prng'
import type { ResolvedFraming } from '../../engine/types'
import type { BaseTrialSpec } from '../types'

export type SignalNullCategory =
  | 'real_signal'
  | 'pure_noise'
  | 'outlier_driven'
  | 'warped_axis'
  | 'simpsons_paradox'
  | 'denominator_trap'

export type ChartTemplate = 'scatter' | 'line' | 'bar'

export interface ScatterPoint {
  x: number
  y: number
  group: number
  isOutlier?: boolean
}

export interface LinePoint {
  x: number
  y: number
}

export interface BarItem {
  label: string
  value: number // displayed bar height (count or metric)
  n: number // sample size / denominator
  ratePct: number // true normalized rate/value for denominator overlay
}

export interface RegressionLine {
  slope: number
  intercept: number
  r: number
}

export interface SignalNullPayload {
  template: ChartTemplate
  title: string
  xLabel: string
  yLabel: string
  xDomain: [number, number]
  yDomain: [number, number]
  trueYDomain: [number, number] // used by warped_axis post-trial snap-to-zero
  points?: ScatterPoint[]
  series?: LinePoint[]
  bars?: BarItem[]
  showSubgroupShapes?: boolean // subtle high-theta Simpson coding
  subgroupLabels?: string[]
  // Post-trial analytical overlay metadata
  pooledReg?: RegressionLine
  bulkReg?: RegressionLine // outlier_driven without outliers
  subgroupRegs?: RegressionLine[]
  stepChangeIndex?: number
  nuisanceStats: {
    n: number
    xSpan: number
    slopeSign: number // -1, 0, or +1
  }
}

export type SignalNullTrial = BaseTrialSpec<SignalNullPayload, 'signal_null'>

function computeLinearRegression(pts: ReadonlyArray<{ x: number; y: number }>): RegressionLine {
  const n = pts.length
  if (n < 2) return { slope: 0, intercept: 0, r: 0 }
  let sx = 0
  let sy = 0
  for (const p of pts) {
    sx += p.x
    sy += p.y
  }
  const mx = sx / n
  const my = sy / n
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (const p of pts) {
    const dx = p.x - mx
    const dy = p.y - my
    sxx += dx * dx
    syy += dy * dy
    sxy += dx * dy
  }
  const slope = sxx > 1e-9 ? sxy / sxx : 0
  const intercept = my - slope * mx
  const denom = Math.sqrt(sxx * syy)
  const r = denom > 1e-9 ? sxy / denom : 0
  return { slope, intercept, r }
}

const CLINICAL_SCATTER_LABELS = [
  { title: 'Biomarker vs. ICU Stay', x: 'Initial Lactate', y: 'LOS (days)' },
  { title: 'Dose vs. Response Score', x: 'Dose (mg/kg)', y: 'Response' },
  { title: 'Delay vs. Complication Index', x: 'Time to Abx (h)', y: 'Severity Score' },
  { title: 'Staffing Ratio vs. Events', x: 'Nurse Load', y: 'Safety Index' },
]

const ABSTRACT_SCATTER_LABELS = [
  { title: 'Observed Y vs. Predictor X', x: 'X', y: 'Y' },
  { title: 'Series Response Distribution', x: 'Input X', y: 'Output Y' },
  { title: 'Paired Measurement Audit', x: 'Factor X', y: 'Metric Y' },
]

const CLINICAL_LINE_LABELS = [
  { title: 'Monthly CLABSI Index', x: 'Month', y: 'Rate' },
  { title: 'Unit Handoff Error Index', x: 'Week', y: 'Score' },
  { title: 'Sepsis Bundle Adherence', x: 'Period', y: 'Index' },
]

const ABSTRACT_LINE_LABELS = [
  { title: 'Sequential Process Metric', x: 'Step t', y: 'Value' },
  { title: 'Time-Series Monitor', x: 'Index t', y: 'Output' },
]

const CLINICAL_BAR_LABELS = [
  { title: 'Adverse Events by Unit', y: 'Events', groups: ['Unit A', 'Unit B'] },
  { title: 'Readmissions by Cohort', y: 'Cases', groups: ['Protocol A', 'Protocol B'] },
  { title: 'Diagnostic Positives by Site', y: 'Positives', groups: ['Site 1', 'Site 2'] },
]

const ABSTRACT_BAR_LABELS = [
  { title: 'Outcome Comparison', y: 'Count', groups: ['Group A', 'Group B'] },
  { title: 'Cohort Totals', y: 'Total', groups: ['Arm 1', 'Arm 2'] },
]

function generateExactRScatter(
  rng: SeededRng,
  n: number,
  targetR: number,
  xMax: number,
  yCenter: number,
  ySpread: number,
): ScatterPoint[] {
  const xs: number[] = []
  const zs: number[] = []
  for (let i = 0; i < n; i++) {
    xs.push(rng.range(xMax * 0.08, xMax * 0.92))
    zs.push(rng.normal(0, 1))
  }
  const mx = xs.reduce((a, b) => a + b, 0) / n
  const sx = Math.sqrt(xs.reduce((a, b) => a + (b - mx) ** 2, 0) / n) || 1
  const xn = xs.map((v) => (v - mx) / sx)

  // Orthogonalize z against xn so correlation is tightly controlled
  const mz = zs.reduce((a, b) => a + b, 0) / n
  const zc = zs.map((v) => v - mz)
  const dot = zc.reduce((acc, v, i) => acc + v * xn[i]!, 0)
  const xnSq = xn.reduce((acc, v) => acc + v * v, 0) || 1
  const zOrth = zc.map((v, i) => v - (dot / xnSq) * xn[i]!)
  const sz = Math.sqrt(zOrth.reduce((a, b) => a + b * b, 0) / n) || 1
  const zn = zOrth.map((v) => v / sz)

  const rho = Math.max(-0.95, Math.min(0.95, targetR))
  const orthWeight = Math.sqrt(Math.max(0.001, 1 - rho * rho))

  return xs.map((x, i) => ({
    x,
    y: yCenter + ySpread * (rho * xn[i]! + orthWeight * zn[i]!),
    group: 0,
  }))
}

export function generateSignalNullTrial(
  category: SignalNullCategory,
  theta: number,
  seed: number,
  framing: ResolvedFraming,
): SignalNullTrial {
  const rng = new SeededRng(seed)
  // Shared nuisance distributions across categories (prevents statistical leakage)
  const n = rng.int(28, 54)
  const xMax = rng.pick([10, 20, 50, 100])
  const sign = rng.sign()

  const scatterMeta = rng.pick(
    framing === 'clinical' ? CLINICAL_SCATTER_LABELS : ABSTRACT_SCATTER_LABELS,
  )
  const lineMeta = rng.pick(
    framing === 'clinical' ? CLINICAL_LINE_LABELS : ABSTRACT_LINE_LABELS,
  )
  const barMeta = rng.pick(
    framing === 'clinical' ? CLINICAL_BAR_LABELS : ABSTRACT_BAR_LABELS,
  )

  if (category === 'real_signal') {
    const templatePick = rng.next()
    // 55% scatter, 25% line step-change, 20% honest bar separation
    if (templatePick < 0.55) {
      const magR = rng.range(0.48 + (1 - theta) * 0.24, 0.58 + (1 - theta) * 0.26)
      const targetR = sign * Math.min(0.86, Math.max(0.46, magR))
      const points = generateExactRScatter(rng, n, targetR, xMax, 50, 14)
      const reg = computeLinearRegression(points)
      const ys = points.map((p) => p.y)
      const yMin = Math.min(0, Math.floor(Math.min(...ys) - 8))
      const yMax = Math.ceil(Math.max(...ys) + 8)
      return {
        mode: 'signal_null',
        category,
        seed,
        theta,
        framing,
        promptHeader: 'Classify the underlying data pattern',
        groundTruth: category,
        explanation: `Genuine monotonic trend (r = ${reg.r.toFixed(2)}) across all ${n} points.`,
        payload: {
          template: 'scatter',
          title: scatterMeta.title,
          xLabel: scatterMeta.x,
          yLabel: scatterMeta.y,
          xDomain: [0, xMax],
          yDomain: [yMin, yMax],
          trueYDomain: [yMin, yMax],
          points,
          pooledReg: reg,
          nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
        },
      }
    }

    if (templatePick < 0.80) {
      // Clean step change (>= 1.4 SD) on honest zero-anchored axis
      const stepIdx = rng.int(Math.floor(n * 0.38), Math.floor(n * 0.62))
      const base = rng.range(38, 62)
      const sd = 4.2
      const delta = sign * (1.85 - theta * 0.45) * sd * 2.1
      const series: LinePoint[] = []
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * xMax
        const mean = i < stepIdx ? base : base + delta
        series.push({ x, y: Math.max(4, mean + rng.normal(0, sd)) })
      }
      const maxVal = Math.max(...series.map((p) => p.y))
      const yDomain: [number, number] = [0, Math.ceil(maxVal * 1.18)]
      return {
        mode: 'signal_null',
        category,
        seed,
        theta,
        framing,
        promptHeader: 'Classify the underlying data pattern',
        groundTruth: category,
        explanation: `Sustained step shift (${sign > 0 ? '+' : '−'}${Math.abs(delta / sd).toFixed(1)} SD) on honest zero axis.`,
        payload: {
          template: 'line',
          title: lineMeta.title,
          xLabel: lineMeta.x,
          yLabel: lineMeta.y,
          xDomain: [0, xMax],
          yDomain,
          trueYDomain: yDomain,
          series,
          stepChangeIndex: stepIdx,
          nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
        },
      }
    }

    // Honest zero-anchored bar separation with displayed N (matches denominator_trap visually)
    const n1 = rng.int(160, 420)
    const n2 = Math.round(n1 * rng.range(0.85, 1.15))
    const rLow = rng.range(0.06, 0.12)
    const rHigh = rLow * rng.range(2.1 - theta * 0.45, 2.7 - theta * 0.45)
    const rateA = sign > 0 ? rHigh : rLow
    const rateB = sign > 0 ? rLow : rHigh
    const countA = Math.max(5, Math.round(n1 * rateA))
    const countB = Math.max(5, Math.round(n2 * rateB))
    const maxCount = Math.max(countA, countB)
    const yDomain: [number, number] = [0, Math.ceil(maxCount * 1.25)]
    return {
      mode: 'signal_null',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Classify the underlying data pattern',
      groundTruth: category,
      explanation: `Real rate gap (${((countA / n1) * 100).toFixed(1)}% vs ${((countB / n2) * 100).toFixed(1)}%) on honest zero axis.`,
      payload: {
        template: 'bar',
        title: barMeta.title,
        xLabel: '',
        yLabel: barMeta.y,
        xDomain: [0, 2],
        yDomain,
        trueYDomain: yDomain,
        bars: [
          { label: barMeta.groups[0]!, value: countA, n: n1, ratePct: (countA / n1) * 100 },
          { label: barMeta.groups[1]!, value: countB, n: n2, ratePct: (countB / n2) * 100 },
        ],
        nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
      },
    }
  }

  if (category === 'pure_noise') {
    const templatePick = rng.next()
    if (templatePick < 0.55) {
      const targetR = sign * rng.range(0.01, 0.14)
      const points = generateExactRScatter(rng, n, targetR, xMax, 50, 14)
      const reg = computeLinearRegression(points)
      const ys = points.map((p) => p.y)
      const yMin = Math.min(0, Math.floor(Math.min(...ys) - 8))
      const yMax = Math.ceil(Math.max(...ys) + 8)
      return {
        mode: 'signal_null',
        category,
        seed,
        theta,
        framing,
        promptHeader: 'Classify the underlying data pattern',
        groundTruth: category,
        explanation: `Zero-signal scatter cloud (r = ${reg.r.toFixed(2)}); no reliable trend.`,
        payload: {
          template: 'scatter',
          title: scatterMeta.title,
          xLabel: scatterMeta.x,
          yLabel: scatterMeta.y,
          xDomain: [0, xMax],
          yDomain: [yMin, yMax],
          trueYDomain: [yMin, yMax],
          points,
          pooledReg: reg,
          nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
        },
      }
    }

    if (templatePick < 0.82) {
      // Driftless random walk
      let y = 50
      const raw: number[] = [y]
      for (let i = 1; i < n; i++) {
        y += rng.normal(0, 3.2)
        raw.push(y)
      }
      // Detrend endpoint drift slightly so it stays genuinely driftless
      const drift = (raw[n - 1]! - raw[0]!) / (n - 1)
      const series: LinePoint[] = raw.map((val, i) => ({
        x: (i / (n - 1)) * xMax,
        y: Math.max(8, val - drift * i * 0.85),
      }))
      const maxVal = Math.max(...series.map((p) => p.y))
      const yDomain: [number, number] = [0, Math.ceil(maxVal * 1.2)]
      return {
        mode: 'signal_null',
        category,
        seed,
        theta,
        framing,
        promptHeader: 'Classify the underlying data pattern',
        groundTruth: category,
        explanation: 'Driftless random walk on honest axis; excursions are noise.',
        payload: {
          template: 'line',
          title: lineMeta.title,
          xLabel: lineMeta.x,
          yLabel: lineMeta.y,
          xDomain: [0, xMax],
          yDomain,
          trueYDomain: yDomain,
          series,
          nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
        },
      }
    }

    // Null bar comparison on honest zero-anchored axis
    const n1 = rng.int(180, 420)
    const n2 = Math.round(n1 * rng.range(0.92, 1.08))
    const baseRate = rng.range(0.11, 0.22)
    const countA = Math.round(n1 * baseRate)
    const countB = Math.round(n2 * baseRate * rng.range(0.95, 1.05))
    const maxCount = Math.max(countA, countB)
    const yDomain: [number, number] = [0, Math.ceil(maxCount * 1.28)]
    return {
      mode: 'signal_null',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Classify the underlying data pattern',
      groundTruth: category,
      explanation: `Null comparison (${((countA / n1) * 100).toFixed(1)}% vs ${((countB / n2) * 100).toFixed(1)}%) within sampling noise.`,
      payload: {
        template: 'bar',
        title: barMeta.title,
        xLabel: '',
        yLabel: barMeta.y,
        xDomain: [0, 2],
        yDomain,
        trueYDomain: yDomain,
        bars: [
          { label: barMeta.groups[0]!, value: countA, n: n1, ratePct: (countA / n1) * 100 },
          { label: barMeta.groups[1]!, value: countB, n: n2, ratePct: (countB / n2) * 100 },
        ],
        nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
      },
    }
  }

  if (category === 'outlier_driven') {
    const numOutliers = rng.chance(0.55) ? 1 : 2
    const bulkCount = n - numOutliers
    // Place bulk cloud on opposite side of outlier quadrant (randomized left vs right!)
    const outlierOnRight = rng.chance(0.5)
    const bulkXMin = outlierOnRight ? xMax * 0.08 : xMax * 0.42
    const bulkXMax = outlierOnRight ? xMax * 0.56 : xMax * 0.90

    const rawBulk = generateExactRScatter(
      rng,
      bulkCount,
      rng.range(-0.08, 0.08),
      bulkXMax - bulkXMin,
      50,
      7.5,
    )
    const bulkPoints: ScatterPoint[] = rawBulk.map((p) => ({
      x: p.x + bulkXMin,
      y: p.y,
      group: 0,
      isOutlier: false,
    }))

    // Higher theta moves outliers slightly closer to cloud while keeping |r_all| >= 0.50
    const leverageDist = 1.0 - theta * 0.28
    const outXBase = outlierOnRight
      ? xMax * (0.76 + 0.17 * leverageDist)
      : xMax * (0.06 + 0.16 * (1 - leverageDist))
    const outYDir = outlierOnRight ? sign : -sign
    const outYBase = 50 + outYDir * (28 + 14 * leverageDist)

    const outliers: ScatterPoint[] = []
    for (let k = 0; k < numOutliers; k++) {
      outliers.push({
        x: Math.max(xMax * 0.03, Math.min(xMax * 0.97, outXBase + rng.normal(0, xMax * 0.02))),
        y: outYBase + rng.normal(0, 2.2),
        group: 0,
        isOutlier: true,
      })
    }

    const allPoints = [...bulkPoints, ...outliers]
    const bulkReg = computeLinearRegression(bulkPoints)
    const pooledReg = computeLinearRegression(allPoints)
    const ys = allPoints.map((p) => p.y)
    const yMin = Math.floor(Math.min(...ys) - 7)
    const yMax = Math.ceil(Math.max(...ys) + 7)

    return {
      mode: 'signal_null',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Classify the underlying data pattern',
      groundTruth: category,
      explanation: `Bulk r = ${bulkReg.r.toFixed(2)}, but ${numOutliers} leverage point${numOutliers > 1 ? 's' : ''} inflate r to ${pooledReg.r.toFixed(2)}.`,
      payload: {
        template: 'scatter',
        title: scatterMeta.title,
        xLabel: scatterMeta.x,
        yLabel: scatterMeta.y,
        xDomain: [0, xMax],
        yDomain: [yMin, yMax],
        trueYDomain: [yMin, yMax],
        points: allPoints,
        pooledReg,
        bulkReg,
        nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
      },
    }
  }

  if (category === 'warped_axis') {
    const useBar = rng.chance(0.58)
    const baseline = rng.range(72, 94)
    // Negligible true relative change (< 6%)
    const relChange = rng.range(0.025, 0.055)
    const delta = baseline * relChange

    if (useBar) {
      const valA = sign > 0 ? baseline : baseline + delta
      const valB = sign > 0 ? baseline + delta : baseline
      const lo = Math.min(valA, valB)
      const hi = Math.max(valA, valB)
      // Truncated y-axis: higher theta starts slightly lower (still clearly truncated & misleading)
      const floorGap = delta * rng.range(0.35 + theta * 0.45, 0.65 + theta * 0.55)
      const yMin = Math.max(10, Math.round((lo - floorGap) * 10) / 10)
      const yMax = Math.round((hi + delta * 0.55) * 10) / 10
      const n1 = rng.int(220, 500)
      const n2 = Math.round(n1 * rng.range(0.92, 1.08))

      return {
        mode: 'signal_null',
        category,
        seed,
        theta,
        framing,
        promptHeader: 'Classify the underlying data pattern',
        groundTruth: category,
        explanation: `Truncated y-axis (${yMin.toFixed(0)}–${yMax.toFixed(0)}) inflates a ${(relChange * 100).toFixed(1)}% difference.`,
        payload: {
          template: 'bar',
          title: barMeta.title,
          xLabel: '',
          yLabel: framing === 'clinical' ? 'Score (%)' : 'Index',
          xDomain: [0, 2],
          yDomain: [yMin, yMax],
          trueYDomain: [0, Math.ceil(hi * 1.15)],
          bars: [
            { label: barMeta.groups[0]!, value: Math.round(valA * 10) / 10, n: n1, ratePct: valA },
            { label: barMeta.groups[1]!, value: Math.round(valB * 10) / 10, n: n2, ratePct: valB },
          ],
          nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
        },
      }
    }

    // Zoomed line chart around tiny relative fluctuation
    const series: LinePoint[] = []
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1)
      const trend = sign * delta * (t - 0.5) * 0.9
      const noise = rng.normal(0, delta * 0.18)
      series.push({ x: t * xMax, y: baseline + trend + noise })
    }
    const ys = series.map((p) => p.y)
    const minY = Math.min(...ys)
    const maxY = Math.max(...ys)
    const pad = (maxY - minY) * (0.18 + theta * 0.25)
    const yMin = Math.max(10, Math.floor((minY - pad) * 10) / 10)
    const yMax = Math.ceil((maxY + pad) * 10) / 10

    return {
      mode: 'signal_null',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Classify the underlying data pattern',
      groundTruth: category,
      explanation: `Zoomed y-axis (${yMin.toFixed(0)}–${yMax.toFixed(0)}) magnifies <${(relChange * 100 + 1).toFixed(0)}% jitter.`,
      payload: {
        template: 'line',
        title: lineMeta.title,
        xLabel: lineMeta.x,
        yLabel: lineMeta.y,
        xDomain: [0, xMax],
        yDomain: [yMin, yMax],
        trueYDomain: [0, Math.ceil(maxY * 1.15)],
        series,
        nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
      },
    }
  }

  if (category === 'simpsons_paradox') {
    const numGroups = rng.chance(0.55) ? 3 : 2
    const perGroup = Math.floor(n / numGroups)
    const remainder = n - perGroup * numGroups
    const pooledSign = sign
    const withinSign = -pooledSign

    const points: ScatterPoint[] = []
    const subgroupRegs: RegressionLine[] = []
    const xSpanGroup = xMax * (numGroups === 3 ? 0.36 : 0.44)
    const xShiftStep = (xMax * 0.84 - xSpanGroup) / Math.max(1, numGroups - 1)
    // Shift group y-centers strongly in pooledSign direction while each group slopes in withinSign
    const yShiftStep = pooledSign * (numGroups === 3 ? 20 : 28)

    for (let g = 0; g < numGroups; g++) {
      const count = perGroup + (g < remainder ? 1 : 0)
      const gxMin = xMax * 0.08 + g * xShiftStep
      const gyCenter = 50 + (g - (numGroups - 1) / 2) * yShiftStep
      const withinR = withinSign * rng.range(0.68 - theta * 0.14, 0.82 - theta * 0.14)
      const raw = generateExactRScatter(rng, count, withinR, xSpanGroup, gyCenter, 5.2)
      const gPts: ScatterPoint[] = raw.map((p) => ({
        x: p.x + gxMin,
        y: p.y,
        group: g,
      }))
      points.push(...gPts)
      subgroupRegs.push(computeLinearRegression(gPts))
    }

    const pooledReg = computeLinearRegression(points)
    const ys = points.map((p) => p.y)
    const yMin = Math.floor(Math.min(...ys) - 7)
    const yMax = Math.ceil(Math.max(...ys) + 7)
    const subgroupLabels =
      framing === 'clinical'
        ? ['NICU', 'PICU', 'CICU'].slice(0, numGroups)
        : ['Subgroup A', 'Subgroup B', 'Subgroup C'].slice(0, numGroups)

    return {
      mode: 'signal_null',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Classify the underlying data pattern',
      groundTruth: category,
      explanation: `Subgroups slope ${withinSign > 0 ? 'upward' : 'downward'}, reversing the ${pooledSign > 0 ? 'positive' : 'negative'} pooled trend.`,
      payload: {
        template: 'scatter',
        title: scatterMeta.title,
        xLabel: scatterMeta.x,
        yLabel: scatterMeta.y,
        xDomain: [0, xMax],
        yDomain: [yMin, yMax],
        trueYDomain: [yMin, yMax],
        points,
        showSubgroupShapes: theta >= 0.48,
        subgroupLabels,
        pooledReg,
        subgroupRegs,
        nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
      },
    }
  }

  // denominator_trap
  // Larger raw count has much larger N so true normalized rate reverses direction!
  const bigN = rng.int(550, 1200)
  const smallN = rng.int(90, 210)
  const lowRate = rng.range(0.025, 0.048)
  const highRate = rng.range(0.075 + (1 - theta) * 0.04, 0.115 + (1 - theta) * 0.05)

  const bigCount = Math.max(14, Math.round(bigN * lowRate))
  const smallCount = Math.max(7, Math.min(Math.floor(bigCount * 0.68), Math.round(smallN * highRate)))
  // Ensure strict reversal: bigCount > smallCount yet (bigCount/bigN) < (smallCount/smallN)
  const actualRateBig = (bigCount / bigN) * 100
  const actualRateSmall = (smallCount / smallN) * 100

  const barBig: BarItem = {
    label: barMeta.groups[0]!,
    value: bigCount,
    n: bigN,
    ratePct: actualRateBig,
  }
  const barSmall: BarItem = {
    label: barMeta.groups[1]!,
    value: smallCount,
    n: smallN,
    ratePct: actualRateSmall,
  }
  const bars = sign > 0 ? [barBig, barSmall] : [barSmall, barBig]
  if (sign < 0) {
    bars[0]!.label = barMeta.groups[0]!
    bars[1]!.label = barMeta.groups[1]!
  }
  const yDomain: [number, number] = [0, Math.ceil(Math.max(bigCount, smallCount) * 1.28)]

  return {
    mode: 'signal_null',
    category,
    seed,
    theta,
    framing,
    promptHeader: 'Classify the underlying data pattern',
    groundTruth: category,
    explanation: `Raw counts mislead: normalizing by N flips rates (${bars[0]!.ratePct.toFixed(1)}% vs ${bars[1]!.ratePct.toFixed(1)}%).`,
    payload: {
      template: 'bar',
      title: barMeta.title,
      xLabel: '',
      yLabel: barMeta.y,
      xDomain: [0, 2],
      yDomain,
      trueYDomain: yDomain,
      bars,
      nuisanceStats: { n, xSpan: xMax, slopeSign: sign },
    },
  }
}
