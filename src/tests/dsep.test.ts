import { describe, expect, it } from 'vitest'
import {
  auditCausalIdentification,
  isAcyclic,
  isDSeparated,
  type CausalDag,
} from '../engine/causal/dsep'

describe('Bayes-Ball d-separation solver and causal identification auditor', () => {
  it('handles chain X -> Z -> Y unconditioned vs conditioned', () => {
    const dag: CausalDag = {
      nodes: ['X', 'Z', 'Y'],
      edges: [
        ['X', 'Z'],
        ['Z', 'Y'],
      ],
    }
    expect(isAcyclic(dag)).toBe(true)
    expect(isDSeparated(dag, 'X', 'Y', [])).toBe(false)
    expect(isDSeparated(dag, 'X', 'Y', ['Z'])).toBe(true)

    const unadj = auditCausalIdentification(dag, 'X', 'Y', [])
    expect(unadj.classification).toBe('valid')
    expect(unadj.isUnambiguous).toBe(true)

    const adj = auditCausalIdentification(dag, 'X', 'Y', ['Z'])
    expect(adj.classification).toBe('mediator_blocked')
    expect(adj.blockedMediators).toEqual(['Z'])
    expect(adj.isUnambiguous).toBe(true)
  })

  it('handles fork X <- Z -> Y (confounder) unconditioned vs conditioned', () => {
    const dag: CausalDag = {
      nodes: ['X', 'Z', 'Y'],
      edges: [
        ['Z', 'X'],
        ['Z', 'Y'],
        ['X', 'Y'],
      ],
    }
    // In fork without direct edge, test pure d-separation first
    const pureFork: CausalDag = {
      nodes: ['X', 'Z', 'Y'],
      edges: [
        ['Z', 'X'],
        ['Z', 'Y'],
      ],
    }
    expect(isDSeparated(pureFork, 'X', 'Y', [])).toBe(false)
    expect(isDSeparated(pureFork, 'X', 'Y', ['Z'])).toBe(true)

    const unadj = auditCausalIdentification(dag, 'X', 'Y', [])
    expect(unadj.classification).toBe('open_confounder')
    expect(unadj.isUnambiguous).toBe(true)

    const adj = auditCausalIdentification(dag, 'X', 'Y', ['Z'])
    expect(adj.classification).toBe('valid')
    expect(adj.isUnambiguous).toBe(true)
  })

  it('handles collider X -> Z <- Y unconditioned vs conditioned', () => {
    const pureCollider: CausalDag = {
      nodes: ['X', 'Z', 'Y'],
      edges: [
        ['X', 'Z'],
        ['Y', 'Z'],
      ],
    }
    expect(isDSeparated(pureCollider, 'X', 'Y', [])).toBe(true)
    expect(isDSeparated(pureCollider, 'X', 'Y', ['Z'])).toBe(false)

    const withEffect: CausalDag = {
      nodes: ['X', 'Z', 'Y'],
      edges: [
        ['X', 'Z'],
        ['Y', 'Z'],
        ['X', 'Y'],
      ],
    }
    expect(auditCausalIdentification(withEffect, 'X', 'Y', []).classification).toBe('valid')
    const biased = auditCausalIdentification(withEffect, 'X', 'Y', ['Z'])
    expect(biased.classification).toBe('collider_bias')
    expect(biased.primaryColliderNodes).toContain('Z')
    expect(biased.isUnambiguous).toBe(true)
  })

  it('handles collider-descendant bias when conditioning on child W of collider Z', () => {
    const dag: CausalDag = {
      nodes: ['X', 'Z', 'Y', 'W'],
      edges: [
        ['X', 'Z'],
        ['Y', 'Z'],
        ['Z', 'W'],
        ['X', 'Y'],
      ],
    }
    const pureDag: CausalDag = {
      nodes: ['X', 'Z', 'Y', 'W'],
      edges: [
        ['X', 'Z'],
        ['Y', 'Z'],
        ['Z', 'W'],
      ],
    }
    expect(isDSeparated(pureDag, 'X', 'Y', [])).toBe(true)
    expect(isDSeparated(pureDag, 'X', 'Y', ['W'])).toBe(false)

    const biased = auditCausalIdentification(dag, 'X', 'Y', ['W'])
    expect(biased.classification).toBe('collider_bias')
    expect(biased.primaryColliderNodes).toContain('Z')
    expect(biased.isUnambiguous).toBe(true)
  })

  it('handles classic 5-node M-bias across conditioned and unconditioned sets', () => {
    const mBiasPure: CausalDag = {
      nodes: ['A', 'B', 'X', 'Y', 'Z'],
      edges: [
        ['A', 'X'],
        ['A', 'Z'],
        ['B', 'Z'],
        ['B', 'Y'],
      ],
    }
    expect(isDSeparated(mBiasPure, 'X', 'Y', [])).toBe(true)
    expect(isDSeparated(mBiasPure, 'X', 'Y', ['Z'])).toBe(false)
    expect(isDSeparated(mBiasPure, 'X', 'Y', ['Z', 'A'])).toBe(true)

    const mBiasWithEffect: CausalDag = {
      nodes: ['A', 'B', 'X', 'Y', 'Z'],
      edges: [
        ['A', 'X'],
        ['A', 'Z'],
        ['B', 'Z'],
        ['B', 'Y'],
        ['X', 'Y'],
      ],
    }
    expect(auditCausalIdentification(mBiasWithEffect, 'X', 'Y', []).classification).toBe('valid')
    const adjZ = auditCausalIdentification(mBiasWithEffect, 'X', 'Y', ['Z'])
    expect(adjZ.classification).toBe('collider_bias')
    expect(adjZ.primaryColliderNodes).toContain('Z')
    expect(adjZ.isUnambiguous).toBe(true)
  })

  it('detects reverse causation and outcome descendants, and flags multi-flaw ambiguity', () => {
    const revDag: CausalDag = {
      nodes: ['X', 'Y', 'Z'],
      edges: [
        ['Y', 'X'],
        ['Z', 'Y'],
      ],
    }
    expect(auditCausalIdentification(revDag, 'X', 'Y', []).classification).toBe('reverse_descendant')

    const descDag: CausalDag = {
      nodes: ['X', 'Y', 'Z'],
      edges: [
        ['X', 'Y'],
        ['Y', 'Z'],
      ],
    }
    const descAudit = auditCausalIdentification(descDag, 'X', 'Y', ['Z'])
    expect(descAudit.classification).toBe('reverse_descendant')
    expect(descAudit.descendantsOfYInS).toEqual(['Z'])

    // Ambiguous graph: open confounder A AND blocked mediator Z simultaneously
    const multiFlaw: CausalDag = {
      nodes: ['X', 'Y', 'Z', 'A'],
      edges: [
        ['A', 'X'],
        ['A', 'Y'],
        ['X', 'Z'],
        ['Z', 'Y'],
      ],
    }
    const multiAudit = auditCausalIdentification(multiFlaw, 'X', 'Y', ['Z'])
    expect(multiAudit.flaws.length).toBe(2)
    expect(multiAudit.isUnambiguous).toBe(false)
  })
})
