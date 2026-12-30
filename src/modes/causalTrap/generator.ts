import {
  auditCausalIdentification,
  isAcyclic,
  type CausalAuditResult,
  type CausalCategory,
  type CausalDag,
} from '../../engine/causal/dsep'
import { SeededRng } from '../../engine/prng'
import type { ResolvedFraming } from '../../engine/types'
import type { BaseTrialSpec } from '../types'

export interface PositionedNode {
  id: string
  label: string
  x: number
  y: number
  role: 'exposure' | 'outcome' | 'other'
  conditioned: boolean
}

export interface CausalTrapPayload {
  dag: CausalDag
  xNode: string
  yNode: string
  conditioningSet: string[]
  nodes: PositionedNode[]
  estimandText: string
  adjustmentText: string
  audit: CausalAuditResult
}

export type CausalTrapTrial = BaseTrialSpec<CausalTrapPayload, 'causal_trap'>

const CLINICAL_TOKEN_SETS = [
  { x: 'Abx', y: 'Sepsis', rest: ['Severity', 'ICU', 'Lab'] },
  { x: 'Dose', y: 'Outcome', rest: ['Age', 'Biomarker', 'LOS'] },
  { x: 'Triage', y: 'Harm', rest: ['Acuity', 'Handoff', 'Alert'] },
  { x: 'Drug', y: 'Risk', rest: ['Comorb', 'Enzyme', 'Admit'] },
  { x: 'Screen', y: 'Survival', rest: ['Stage', 'Lead', 'Followup'] },
]

const ABSTRACT_TOKEN_SET = { x: 'X', y: 'Y', rest: ['Z', 'A', 'B'] }

interface Blueprint {
  nodes: string[]
  edges: Array<[string, string]>
  conditioning: string[]
}

function buildCandidateBlueprint(
  category: CausalCategory,
  theta: number,
  rng: SeededRng,
): Blueprint {
  // Determine node budget: 3 at theta < 0.35, 4 at 0.35..0.7, 5 at >= 0.7
  const targetNodes = theta < 0.35 ? 3 : theta < 0.7 ? 4 : 5
  const allNames = ['X', 'Y', 'Z', 'A', 'B']
  const nodes = allNames.slice(0, targetNodes)

  let edges: Array<[string, string]> = []
  let conditioning: string[] = []

  if (category === 'valid') {
    const variant = rng.int(0, targetNodes >= 5 && theta > 0.6 ? 4 : 3)
    if (variant === 0) {
      // Blocked confounder: Z -> X, Z -> Y, X -> Y, adjust for Z
      edges = [
        ['Z', 'X'],
        ['Z', 'Y'],
        ['X', 'Y'],
      ]
      conditioning = ['Z']
    } else if (variant === 1) {
      // Unconditioned collider: X -> Z <- Y, X -> Y, no adjustment
      edges = [
        ['X', 'Z'],
        ['Y', 'Z'],
        ['X', 'Y'],
      ]
      conditioning = []
    } else if (variant === 2) {
      // Unconditioned mediator: X -> Z -> Y, no adjustment
      edges = [
        ['X', 'Z'],
        ['Z', 'Y'],
      ]
      conditioning = []
    } else if (variant === 3) {
      // Instrument or predictor of Y adjusted: Z -> Y, X -> Y, adjust Z
      edges = [
        ['Z', 'Y'],
        ['X', 'Y'],
      ]
      conditioning = rng.chance(0.5) ? ['Z'] : []
    } else {
      // Classic unconditioned M-bias (valid because collider Z is NOT conditioned!)
      edges = [
        ['A', 'X'],
        ['A', 'Z'],
        ['B', 'Z'],
        ['B', 'Y'],
        ['X', 'Y'],
      ]
      conditioning = []
    }
  } else if (category === 'open_confounder') {
    const variant = rng.int(0, targetNodes >= 4 ? 2 : 1)
    if (variant === 0) {
      // Classic unadjusted fork Z -> X, Z -> Y, X -> Y
      edges = [
        ['Z', 'X'],
        ['Z', 'Y'],
        ['X', 'Y'],
      ]
      conditioning = []
    } else if (variant === 1 && targetNodes >= 4) {
      // Chain backdoor A -> Z -> Y and A -> X, adjusting for nothing or decoy
      edges = [
        ['A', 'X'],
        ['A', 'Z'],
        ['Z', 'Y'],
        ['X', 'Y'],
      ]
      conditioning = []
    } else {
      // Unadjusted fork with direct + mediated causal path
      edges = [
        ['Z', 'X'],
        ['Z', 'Y'],
        ['X', 'Y'],
      ]
      conditioning = []
    }
  } else if (category === 'collider_bias') {
    if (targetNodes >= 5 && theta >= 0.55 && rng.chance(0.55)) {
      // Classic 5-node M-bias: A -> X, A -> Z, B -> Z, B -> Y, X -> Y, adjust for Z
      edges = [
        ['A', 'X'],
        ['A', 'Z'],
        ['B', 'Z'],
        ['B', 'Y'],
        ['X', 'Y'],
      ]
      conditioning = ['Z']
    } else if (targetNodes >= 4 && rng.chance(0.5)) {
      // Collider descendant: X -> Z <- Y, Z -> A, X -> Y, adjust for A
      edges = [
        ['X', 'Z'],
        ['Y', 'Z'],
        ['Z', 'A'],
        ['X', 'Y'],
      ]
      conditioning = ['A']
    } else {
      // Direct collider: X -> Z <- Y, X -> Y, adjust for Z
      edges = [
        ['X', 'Z'],
        ['Y', 'Z'],
        ['X', 'Y'],
      ]
      conditioning = ['Z']
    }
  } else if (category === 'mediator_blocked') {
    if (targetNodes >= 4 && rng.chance(0.5)) {
      // 2-step mediation X -> Z -> A -> Y, adjust for Z or A
      edges = [
        ['X', 'Z'],
        ['Z', 'A'],
        ['A', 'Y'],
      ]
      conditioning = [rng.chance(0.5) ? 'Z' : 'A']
    } else {
      // Classic mediation X -> Z -> Y, adjust for Z
      edges = [
        ['X', 'Z'],
        ['Z', 'Y'],
      ]
      if (rng.chance(0.35)) edges.push(['X', 'Y'])
      conditioning = ['Z']
    }
  } else {
    // reverse_descendant
    if (rng.chance(0.52)) {
      // Reverse causation Y -> X (or Y -> Z -> X)
      if (targetNodes >= 4 && rng.chance(0.45)) {
        edges = [
          ['Y', 'Z'],
          ['Z', 'X'],
        ]
        conditioning = []
      } else {
        edges = [
          ['Y', 'X'],
          ['Z', 'Y'],
        ]
        conditioning = []
      }
    } else {
      // Conditioning on a pure descendant of Y: X -> Y -> Z, adjust for Z
      edges = [
        ['X', 'Y'],
        ['Y', 'Z'],
      ]
      conditioning = ['Z']
    }
  }

  // Add 1-2 causally irrelevant decoy edges for unused nodes (especially at theta > 0.4),
  // strictly keeping total edges <= 6 and never creating ambiguity!
  const usedInEdges = new Set<string>(edges.flat())
  const unused = nodes.filter((n) => !usedInEdges.has(n))
  for (const decoy of unused) {
    if (edges.length >= 6) break
    // Attach decoy safely as an exogenous parent or child of a non-triggering node
    const candidateEdges: Array<[string, string]> = rng.shuffle([
      [decoy, 'X'],
      [decoy, 'Y'],
      ['Z', decoy],
      [decoy, 'Z'],
    ])
    for (const [u, v] of candidateEdges) {
      if (u === v) continue
      if (edges.some(([a, b]) => (a === u && b === v) || (a === v && b === u))) continue
      const nextDag: CausalDag = { nodes, edges: [...edges, [u, v]] }
      if (!isAcyclic(nextDag)) continue
      const audit = auditCausalIdentification(nextDag, 'X', 'Y', conditioning)
      if (audit.classification === category && audit.isUnambiguous) {
        edges.push([u, v])
        break
      }
    }
  }

  return { nodes, edges, conditioning }
}

/**
 * Place 3-5 nodes in a randomized, collision-free jittered circular/polygonal layout
 * so X is NOT always left and Y is NOT always right.
 */
function layoutNodes(
  nodes: readonly string[],
  labelMap: Map<string, string>,
  conditioning: readonly string[],
  rng: SeededRng,
): PositionedNode[] {
  const cx = 180
  const cy = 128
  const rx = 112
  const ry = 76
  const n = nodes.length
  const baseAngle = rng.range(0, Math.PI * 2)
  const dir = rng.sign()
  const order = rng.shuffle(nodes)
  const condSet = new Set(conditioning)

  const placed: PositionedNode[] = order.map((id, idx) => {
    const angle = baseAngle + dir * ((2 * Math.PI * idx) / n) + rng.range(-0.18, 0.18)
    const rScale = rng.range(0.86, 1.02)
    return {
      id,
      label: labelMap.get(id) ?? id,
      x: Math.round((cx + Math.cos(angle) * rx * rScale) * 10) / 10,
      y: Math.round((cy + Math.sin(angle) * ry * rScale) * 10) / 10,
      role: id === 'X' ? 'exposure' : id === 'Y' ? 'outcome' : 'other',
      conditioned: condSet.has(id),
    }
  })

  // Lightweight deterministic repulsion pass guaranteeing >= 72px separation
  for (let iter = 0; iter < 14; iter++) {
    for (let i = 0; i < placed.length; i++) {
      for (let j = i + 1; j < placed.length; j++) {
        const a = placed[i]!
        const b = placed[j]!
        const dx = b.x - a.x
        const dy = b.y - a.y
        const dist = Math.hypot(dx, dy) || 0.01
        const minDist = 76
        if (dist < minDist) {
          const push = (minDist - dist) * 0.52
          const ux = dx / dist
          const uy = dy / dist
          a.x = Math.max(46, Math.min(314, a.x - ux * push))
          a.y = Math.max(46, Math.min(208, a.y - uy * push))
          b.x = Math.max(46, Math.min(314, b.x + ux * push))
          b.y = Math.max(46, Math.min(208, b.y + uy * push))
        }
      }
    }
  }

  return placed
}

function buildExplanation(
  category: CausalCategory,
  audit: CausalAuditResult,
  labelMap: Map<string, string>,
): string {
  const lbl = (id: string) => labelMap.get(id) ?? id
  if (category === 'valid') {
    return `All backdoor paths blocked; effect ${lbl('X')} → ${lbl('Y')} is identified.`
  }
  if (category === 'open_confounder') {
    const path = audit.primaryHighlightPath?.nodes.map(lbl).join('–') ?? 'backdoor'
    return `Unblocked confounding path (${path}) biases ${lbl('X')} → ${lbl('Y')}.`
  }
  if (category === 'collider_bias') {
    const col = audit.primaryColliderNodes.map(lbl).join(', ') || 'collider'
    return `Conditioning opens collider ${col}, inducing spurious association.`
  }
  if (category === 'mediator_blocked') {
    const med = audit.blockedMediators.map(lbl).join(', ') || 'mediator'
    return `Adjusting for mediator ${med} blocks the causal effect.`
  }
  if (audit.hasReverseCausalPath) {
    return `Causal direction runs ${lbl('Y')} → ${lbl('X')} (reverse causation).`
  }
  const desc = audit.descendantsOfYInS.map(lbl).join(', ') || 'descendant'
  return `Conditioning on outcome descendant ${desc} induces selection bias.`
}

export function generateCausalTrapTrial(
  category: CausalCategory,
  theta: number,
  seed: number,
  framing: ResolvedFraming,
): CausalTrapTrial {
  const rng = new SeededRng(seed)

  // Generate and strictly verify against exact Bayes-Ball auditor
  let blueprint: Blueprint | null = null
  let audit: CausalAuditResult | null = null

  for (let attempt = 0; attempt < 24; attempt++) {
    const cand = buildCandidateBlueprint(category, theta, rng)
    const dag: CausalDag = { nodes: cand.nodes, edges: cand.edges }
    if (!isAcyclic(dag)) continue
    const res = auditCausalIdentification(dag, 'X', 'Y', cand.conditioning)
    if (res.classification === category && res.isUnambiguous) {
      blueprint = cand
      audit = res
      break
    }
  }

  // Deterministic fallback guaranteed unambiguous
  if (!blueprint || !audit) {
    const fallbackMap: Record<CausalCategory, Blueprint> = {
      valid: { nodes: ['X', 'Y', 'Z'], edges: [['Z', 'X'], ['Z', 'Y'], ['X', 'Y']], conditioning: ['Z'] },
      open_confounder: { nodes: ['X', 'Y', 'Z'], edges: [['Z', 'X'], ['Z', 'Y'], ['X', 'Y']], conditioning: [] },
      collider_bias: { nodes: ['X', 'Y', 'Z'], edges: [['X', 'Z'], ['Y', 'Z'], ['X', 'Y']], conditioning: ['Z'] },
      mediator_blocked: { nodes: ['X', 'Y', 'Z'], edges: [['X', 'Z'], ['Z', 'Y']], conditioning: ['Z'] },
      reverse_descendant: { nodes: ['X', 'Y', 'Z'], edges: [['X', 'Y'], ['Y', 'Z']], conditioning: ['Z'] },
    }
    blueprint = fallbackMap[category]
    audit = auditCausalIdentification(
      { nodes: blueprint.nodes, edges: blueprint.edges },
      'X',
      'Y',
      blueprint.conditioning,
    )
  }

  const tokens =
    framing === 'clinical' ? rng.pick(CLINICAL_TOKEN_SETS) : ABSTRACT_TOKEN_SET
  const labelMap = new Map<string, string>([
    ['X', tokens.x],
    ['Y', tokens.y],
    ['Z', tokens.rest[0]!],
    ['A', tokens.rest[1]!],
    ['B', tokens.rest[2]!],
  ])

  const positioned = layoutNodes(blueprint.nodes, labelMap, blueprint.conditioning, rng)
  const adjNames = blueprint.conditioning.map((id) => labelMap.get(id) ?? id)
  const estimandText = `Effect of ${labelMap.get('X')} → ${labelMap.get('Y')}`
  const adjustmentText =
    adjNames.length > 0 ? `Adjusting for [${adjNames.join(', ')}]` : 'No adjustment'

  return {
    mode: 'causal_trap',
    category,
    seed,
    theta,
    framing,
    promptHeader: `${estimandText} · ${adjustmentText}`,
    groundTruth: category,
    explanation: buildExplanation(category, audit, labelMap),
    payload: {
      dag: { nodes: blueprint.nodes, edges: blueprint.edges },
      xNode: 'X',
      yNode: 'Y',
      conditioningSet: blueprint.conditioning,
      nodes: positioned,
      estimandText,
      adjustmentText,
      audit,
    },
  }
}
