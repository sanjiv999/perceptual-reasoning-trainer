/**
 * Exact deterministic Bayes-Ball d-separation solver and causal identification classifier.
 * Implements Shachter (1998) Bayes-Ball + exact backdoor/collider/mediator/descendant auditing
 * for small structural DAGs (3-5 nodes).
 */

export interface CausalDag {
  nodes: string[]
  edges: Array<[string, string]> // [parent, child]
}

export type CausalCategory =
  | 'valid'
  | 'open_confounder'
  | 'collider_bias'
  | 'mediator_blocked'
  | 'reverse_descendant'

export interface PathEdge {
  from: string
  to: string
  dir: 'forward' | 'backward' // relative to traversal from X -> Y
}

export interface AuditedPath {
  nodes: string[]
  edges: PathEdge[]
  isDirectedForward: boolean // X -> ... -> Y
  isDirectedReverse: boolean // Y -> ... -> X
  isOpen: boolean
  colliders: string[]
  activatedColliders: string[]
}

export interface CausalAuditResult {
  classification: CausalCategory
  flaws: CausalCategory[]
  isUnambiguous: boolean
  isDSeparatedInGUnderX: boolean
  causalPaths: AuditedPath[]
  openBiasingPaths: AuditedPath[]
  blockedMediators: string[]
  descendantsOfYInS: string[]
  hasReverseCausalPath: boolean
  primaryHighlightPath: AuditedPath | null
  primaryColliderNodes: string[]
}

function buildAdjacency(dag: CausalDag): {
  children: Map<string, string[]>
  parents: Map<string, string[]>
} {
  const children = new Map<string, string[]>()
  const parents = new Map<string, string[]>()
  for (const n of dag.nodes) {
    children.set(n, [])
    parents.set(n, [])
  }
  for (const [u, v] of dag.edges) {
    children.get(u)?.push(v)
    parents.get(v)?.push(u)
  }
  return { children, parents }
}

/** Verify graph has no directed cycles via Kahn's algorithm */
export function isAcyclic(dag: CausalDag): boolean {
  const indeg = new Map<string, number>()
  const children = new Map<string, string[]>()
  for (const n of dag.nodes) {
    indeg.set(n, 0)
    children.set(n, [])
  }
  for (const [u, v] of dag.edges) {
    if (u === v) return false
    children.get(u)?.push(v)
    indeg.set(v, (indeg.get(v) ?? 0) + 1)
  }
  const queue: string[] = []
  for (const [n, d] of indeg) {
    if (d === 0) queue.push(n)
  }
  let visited = 0
  while (queue.length > 0) {
    const u = queue.shift()!
    visited++
    for (const v of children.get(u) ?? []) {
      const next = (indeg.get(v) ?? 0) - 1
      indeg.set(v, next)
      if (next === 0) queue.push(v)
    }
  }
  return visited === dag.nodes.length
}

/** Compute all ancestors of a node set (inclusive of the set itself) */
export function getAncestors(dag: CausalDag, targets: Iterable<string>): Set<string> {
  const { parents } = buildAdjacency(dag)
  const result = new Set<string>()
  const stack: string[] = []
  for (const t of targets) {
    if (!result.has(t)) {
      result.add(t)
      stack.push(t)
    }
  }
  while (stack.length > 0) {
    const u = stack.pop()!
    for (const p of parents.get(u) ?? []) {
      if (!result.has(p)) {
        result.add(p)
        stack.push(p)
      }
    }
  }
  return result
}

/** Compute all strict descendants of a single node */
export function getDescendants(dag: CausalDag, source: string): Set<string> {
  const { children } = buildAdjacency(dag)
  const result = new Set<string>()
  const stack = [...(children.get(source) ?? [])]
  while (stack.length > 0) {
    const u = stack.pop()!
    if (!result.has(u)) {
      result.add(u)
      for (const c of children.get(u) ?? []) {
        if (!result.has(c)) stack.push(c)
      }
    }
  }
  return result
}

/**
 * Bayes-Ball algorithm (Shachter, 1998).
 * Returns true if X and Y are d-separated given conditioning set S.
 */
export function isDSeparated(
  dag: CausalDag,
  x: string,
  y: string,
  conditioningSet: readonly string[],
): boolean {
  const conditioned = new Set(conditioningSet)
  if (conditioned.has(x) || conditioned.has(y)) {
    return true
  }
  const { children, parents } = buildAdjacency(dag)
  const ancestorsOfS = getAncestors(dag, conditioned)

  // Queue entries: [node, arrivalDir] where 'up' means coming from child, 'down' from parent
  const queue: Array<[string, 'up' | 'down']> = [[x, 'up']]
  const visited = new Set<string>()
  const reachable = new Set<string>()

  while (queue.length > 0) {
    const [u, dir] = queue.shift()!
    const key = `${u}:${dir}`
    if (visited.has(key)) continue
    visited.add(key)

    if (!conditioned.has(u)) {
      reachable.add(u)
    }

    if (dir === 'up' && !conditioned.has(u)) {
      for (const p of parents.get(u) ?? []) {
        if (!visited.has(`${p}:up`)) queue.push([p, 'up'])
      }
      for (const c of children.get(u) ?? []) {
        if (!visited.has(`${c}:down`)) queue.push([c, 'down'])
      }
    } else if (dir === 'down') {
      if (!conditioned.has(u)) {
        for (const c of children.get(u) ?? []) {
          if (!visited.has(`${c}:down`)) queue.push([c, 'down'])
        }
      }
      if (ancestorsOfS.has(u)) {
        for (const p of parents.get(u) ?? []) {
          if (!visited.has(`${p}:up`)) queue.push([p, 'up'])
        }
      }
    }
  }

  return !reachable.has(y)
}

/**
 * Enumerate all simple undirected paths between X and Y and evaluate d-separation
 * status of each path given conditioning set S.
 */
export function enumerateAuditedPaths(
  dag: CausalDag,
  x: string,
  y: string,
  conditioningSet: readonly string[],
): AuditedPath[] {
  const { children, parents } = buildAdjacency(dag)
  const conditioned = new Set(conditioningSet)
  const ancestorsOfS = getAncestors(dag, conditioned)
  const results: AuditedPath[] = []

  const dfs = (curr: string, pathNodes: string[], pathEdges: PathEdge[]) => {
    if (curr === y) {
      const isDirectedForward = pathEdges.every((e) => e.dir === 'forward')
      const isDirectedReverse = pathEdges.every((e) => e.dir === 'backward')
      const colliders: string[] = []
      const activatedColliders: string[] = []
      let isOpen = true

      for (let i = 1; i < pathNodes.length - 1; i++) {
        const node = pathNodes[i]!
        const incoming = pathEdges[i - 1]! // edge from pathNodes[i-1] to node
        const outgoing = pathEdges[i]! // edge from node to pathNodes[i+1]

        // Collider along path: pathNodes[i-1] -> node <- pathNodes[i+1]
        const isCollider = incoming.dir === 'forward' && outgoing.dir === 'backward'
        if (isCollider) {
          colliders.push(node)
          if (ancestorsOfS.has(node)) {
            activatedColliders.push(node)
          } else {
            isOpen = false
          }
        } else {
          // Non-collider (chain or fork): blocked iff conditioned
          if (conditioned.has(node)) {
            isOpen = false
          }
        }
      }

      results.push({
        nodes: [...pathNodes],
        edges: [...pathEdges],
        isDirectedForward,
        isDirectedReverse,
        isOpen,
        colliders,
        activatedColliders,
      })
      return
    }

    // Explore outgoing (forward) edges
    for (const next of children.get(curr) ?? []) {
      if (!pathNodes.includes(next)) {
        pathNodes.push(next)
        pathEdges.push({ from: curr, to: next, dir: 'forward' })
        dfs(next, pathNodes, pathEdges)
        pathEdges.pop()
        pathNodes.pop()
      }
    }

    // Explore incoming (backward) edges
    for (const prev of parents.get(curr) ?? []) {
      if (!pathNodes.includes(prev)) {
        pathNodes.push(prev)
        pathEdges.push({ from: curr, to: prev, dir: 'backward' })
        dfs(prev, pathNodes, pathEdges)
        pathEdges.pop()
        pathNodes.pop()
      }
    }
  }

  dfs(x, [x], [])
  return results
}

/**
 * Exact causal identification audit for the estimand "Effect of X -> Y"
 * given adjustment set S.
 * Returns all detected flaws so procedural generators can guarantee unambiguous
 * single-flaw ground truth.
 */
export function auditCausalIdentification(
  dag: CausalDag,
  x: string,
  y: string,
  conditioningSet: readonly string[],
): CausalAuditResult {
  const conditioned = new Set(conditioningSet)
  const paths = enumerateAuditedPaths(dag, x, y, conditioningSet)

  const causalPaths = paths.filter((p) => p.isDirectedForward)
  const reversePaths = paths.filter((p) => p.isDirectedReverse)
  const nonCausalPaths = paths.filter((p) => !p.isDirectedForward)

  // 1. Backdoor / non-causal paths via Bayes-Ball on G_{\underline{X}} (graph removing outgoing edges from X)
  const gUnderX: CausalDag = {
    nodes: dag.nodes,
    edges: dag.edges.filter(([u]) => u !== x),
  }
  const isDSeparatedInGUnderX = isDSeparated(gUnderX, x, y, conditioningSet)

  // Classify open non-causal paths (excluding pure reverse paths)
  const openNonCausal = nonCausalPaths.filter((p) => p.isOpen && !p.isDirectedReverse)
  const openColliderPaths = openNonCausal.filter((p) => p.activatedColliders.length > 0)
  const openConfounderPaths = openNonCausal.filter((p) => p.activatedColliders.length === 0)

  // Collect all colliders and their descendants that activate an open collider path
  const colliderRelatedNodes = new Set<string>()
  for (const p of openColliderPaths) {
    for (const c of p.activatedColliders) {
      colliderRelatedNodes.add(c)
      for (const d of getDescendants(dag, c)) {
        colliderRelatedNodes.add(d)
      }
    }
  }

  // 2. Reverse causation (Y -> ... -> X) or conditioning on a pure descendant of Y
  // (excluding nodes that act as colliders / collider descendants between X and Y)
  const descendantsOfY = getDescendants(dag, y)
  const descendantsOfYInS = conditioningSet.filter(
    (z) => descendantsOfY.has(z) && !colliderRelatedNodes.has(z),
  )
  const hasReverseCausalPath = reversePaths.length > 0

  // 3. Mediator blocked: z in S lies on a directed path X -> ... -> z -> ... -> Y
  const mediatorSet = new Set<string>()
  for (const p of causalPaths) {
    for (let i = 1; i < p.nodes.length - 1; i++) {
      const m = p.nodes[i]!
      if (conditioned.has(m)) {
        mediatorSet.add(m)
      }
    }
  }
  const blockedMediators = [...mediatorSet]

  const flaws: CausalCategory[] = []
  if (hasReverseCausalPath || descendantsOfYInS.length > 0) {
    flaws.push('reverse_descendant')
  }
  if (blockedMediators.length > 0) {
    flaws.push('mediator_blocked')
  }
  if (openColliderPaths.length > 0) {
    flaws.push('collider_bias')
  }
  if (openConfounderPaths.length > 0) {
    flaws.push('open_confounder')
  }

  let classification: CausalCategory = 'valid'
  let primaryHighlightPath: AuditedPath | null = causalPaths[0] ?? null
  let primaryColliderNodes: string[] = []

  if (flaws.length > 0) {
    // Priority if multiple flaws exist (generator will reject multi-flaw graphs!)
    classification = flaws[0]!
    if (classification === 'reverse_descendant') {
      if (reversePaths.length > 0) {
        primaryHighlightPath = reversePaths[0]!
      } else if (descendantsOfYInS.length > 0) {
        const desc = descendantsOfYInS[0]!
        primaryHighlightPath = {
          nodes: [y, desc],
          edges: [{ from: y, to: desc, dir: 'forward' }],
          isDirectedForward: false,
          isDirectedReverse: false,
          isOpen: true,
          colliders: [],
          activatedColliders: [],
        }
      }
    } else if (classification === 'mediator_blocked') {
      primaryHighlightPath =
        causalPaths.find((p) => p.nodes.some((n) => mediatorSet.has(n))) ?? causalPaths[0] ?? null
    } else if (classification === 'collider_bias') {
      primaryHighlightPath = openColliderPaths[0] ?? null
      primaryColliderNodes = primaryHighlightPath?.activatedColliders ?? []
    } else if (classification === 'open_confounder') {
      primaryHighlightPath = openConfounderPaths[0] ?? null
    }
  }

  // Consistency guard: if valid, verify G_{\underline{X}} has no open backdoor paths
  const isUnambiguous =
    flaws.length === 0
      ? isDSeparatedInGUnderX && causalPaths.length > 0
      : flaws.length === 1

  return {
    classification,
    flaws,
    isUnambiguous,
    isDSeparatedInGUnderX,
    causalPaths,
    openBiasingPaths: [...openColliderPaths, ...openConfounderPaths],
    blockedMediators,
    descendantsOfYInS,
    hasReverseCausalPath,
    primaryHighlightPath,
    primaryColliderNodes,
  }
}
