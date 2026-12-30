import type { CausalTrapTrial } from './generator'

interface CausalTrapViewProps {
  trial: CausalTrapTrial
  showOverlay: boolean
}

const W = 360
const H = 250
const NODE_R = 24

export function CausalTrapView({ trial, showOverlay }: CausalTrapViewProps) {
  const { payload, category } = trial
  const nodeMap = new Map(payload.nodes.map((n) => [n.id, n]))

  // Build set of highlighted undirected edge keys from audit.primaryHighlightPath
  const highlightEdges = new Set<string>()
  const highlightPath = payload.audit.primaryHighlightPath
  if (showOverlay && highlightPath) {
    for (let i = 0; i < highlightPath.nodes.length - 1; i++) {
      const a = highlightPath.nodes[i]!
      const b = highlightPath.nodes[i + 1]!
      highlightEdges.add(`${a}->${b}`)
      highlightEdges.add(`${b}->${a}`)
    }
  }
  const colliderRingSet = new Set(showOverlay ? payload.audit.primaryColliderNodes : [])
  const highlightColor = category === 'valid' ? 'var(--oi-teal)' : 'var(--oi-vermilion)'

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={trial.promptHeader}>
      <defs>
        <marker
          id="dag-arrow"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="var(--ink-secondary)" />
        </marker>
        <marker
          id="dag-arrow-good"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="var(--oi-teal)" />
        </marker>
        <marker
          id="dag-arrow-bad"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="var(--oi-vermilion)" />
        </marker>
      </defs>

      {/* Estimand header bar inside SVG canvas */}
      <g>
        <rect
          x={10}
          y={6}
          width={W - 20}
          height={24}
          rx={6}
          fill="var(--surface-subtle)"
          stroke="var(--border)"
          strokeWidth="1"
        />
        <text
          x={20}
          y={21.5}
          fill="var(--ink)"
          fontSize="10.5"
          fontWeight="700"
          fontFamily="var(--font-mono)"
        >
          {payload.estimandText}
        </text>
        <text
          x={W - 20}
          y={21.5}
          textAnchor="end"
          fill={payload.conditioningSet.length > 0 ? 'var(--oi-amber)' : 'var(--muted)'}
          fontSize="10"
          fontWeight="700"
          fontFamily="var(--font-mono)"
        >
          {payload.adjustmentText}
        </text>
      </g>

      {/* Directed edges */}
      {payload.dag.edges.map(([u, v], idx) => {
        const a = nodeMap.get(u)
        const b = nodeMap.get(v)
        if (!a || !b) return null
        const dx = b.x - a.x
        const dy = b.y - a.y
        const dist = Math.hypot(dx, dy) || 1
        const ux = dx / dist
        const uy = dy / dist
        const x1 = a.x + ux * (NODE_R + 3)
        const y1 = a.y + uy * (NODE_R + 3)
        const x2 = b.x - ux * (NODE_R + 6)
        const y2 = b.y - uy * (NODE_R + 6)

        const isHighlighted = highlightEdges.has(`${u}->${v}`)
        const markerEnd = isHighlighted
          ? category === 'valid'
            ? 'url(#dag-arrow-good)'
            : 'url(#dag-arrow-bad)'
          : 'url(#dag-arrow)'

        return (
          <line
            key={`${u}-${v}-${idx}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={isHighlighted ? highlightColor : 'var(--ink-secondary)'}
            strokeWidth={isHighlighted ? 3 : 1.8}
            opacity={showOverlay && !isHighlighted ? 0.35 : 0.92}
            markerEnd={markerEnd}
          />
        )
      })}

      {/* Nodes */}
      {payload.nodes.map((node) => {
        const isExposure = node.role === 'exposure'
        const isOutcome = node.role === 'outcome'
        const isColliderRing = colliderRingSet.has(node.id)
        const strokeColor = isExposure
          ? 'var(--oi-blue)'
          : isOutcome
            ? 'var(--oi-teal)'
            : node.conditioned
              ? 'var(--oi-amber)'
              : 'var(--border-strong)'

        const fillColor = isExposure
          ? 'var(--oi-blue-soft)'
          : isOutcome
            ? 'var(--oi-teal-soft)'
            : 'var(--surface)'

        const fontSize = node.label.length > 6 ? 8.8 : node.label.length > 4 ? 9.8 : 11.5

        return (
          <g key={node.id}>
            {/* Box highlight for conditioned nodes (standard Pearl/epidemiology notation) */}
            {node.conditioned && (
              <rect
                x={node.x - NODE_R - 4}
                y={node.y - NODE_R - 4}
                width={(NODE_R + 4) * 2}
                height={(NODE_R + 4) * 2}
                rx={6}
                fill="var(--oi-amber-soft)"
                stroke="var(--oi-amber)"
                strokeWidth="2"
              />
            )}

            {/* Crimson ring on activated collider in post-trial overlay */}
            {isColliderRing && (
              <circle
                cx={node.x}
                cy={node.y}
                r={NODE_R + 8}
                fill="none"
                stroke="var(--oi-vermilion)"
                strokeWidth="2.5"
                strokeDasharray="4 3"
              />
            )}

            <circle
              cx={node.x}
              cy={node.y}
              r={NODE_R}
              fill={fillColor}
              stroke={strokeColor}
              strokeWidth={isExposure || isOutcome ? 2.4 : 1.7}
            />

            <text
              x={node.x}
              y={node.y + (isExposure || isOutcome ? -1 : 3.5)}
              textAnchor="middle"
              fill="var(--ink)"
              fontSize={fontSize}
              fontWeight="700"
              fontFamily="var(--font-mono)"
            >
              {node.label}
            </text>

            {(isExposure || isOutcome) && (
              <text
                x={node.x}
                y={node.y + 11}
                textAnchor="middle"
                fill={isExposure ? 'var(--oi-blue)' : 'var(--oi-teal)'}
                fontSize="7.2"
                fontWeight="700"
                fontFamily="var(--font-mono)"
              >
                {isExposure ? 'EXP' : 'OUT'}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}
