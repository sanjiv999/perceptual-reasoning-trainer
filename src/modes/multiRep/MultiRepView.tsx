import type { MultiRepTile, MultiRepTrial } from './generator'

interface MultiRepViewProps {
  trial: MultiRepTrial
  showOverlay: boolean
  selectedTile: number | null
  onSelectTile: (index: number) => void
  disabled: boolean
}

const TILE_LETTERS = ['A', 'B', 'C', 'D']

function renderMiniCurve(tile: MultiRepTile, isDeriv: boolean) {
  const pts = tile.curvePoints ?? []
  const [xMin, xMax] = tile.domain
  const [yMin, yMax] = tile.yDomain ?? [-1, 1]
  const W = 160
  const H = 104
  const P = { top: 20, right: 12, bottom: 18, left: 26 }
  const pw = W - P.left - P.right
  const ph = H - P.top - P.bottom

  const sx = (x: number) => P.left + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * pw
  const sy = (y: number) => P.top + ph - ((y - yMin) / Math.max(1e-9, yMax - yMin)) * ph

  const zeroY = yMin <= 0 && yMax >= 0 ? sy(0) : null
  const stroke = isDeriv ? 'var(--oi-amber)' : 'var(--oi-blue)'

  return (
    <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {/* Axes */}
      <line
        x1={P.left}
        y1={P.top}
        x2={P.left}
        y2={P.top + ph}
        stroke="var(--border-strong)"
        strokeWidth="1"
      />
      <line
        x1={P.left}
        y1={P.top + ph}
        x2={W - P.right}
        y2={P.top + ph}
        stroke="var(--border-strong)"
        strokeWidth="1"
      />
      {zeroY !== null && (
        <line
          x1={P.left}
          y1={zeroY}
          x2={W - P.right}
          y2={zeroY}
          stroke="var(--muted)"
          strokeWidth="0.9"
          strokeDasharray="3 2"
        />
      )}
      {/* Y min/max ticks */}
      <text
        x={P.left - 3}
        y={P.top + 5}
        textAnchor="end"
        fill="var(--muted)"
        fontSize="8"
        fontFamily="var(--font-mono)"
      >
        {yMax.toFixed(1)}
      </text>
      <text
        x={P.left - 3}
        y={P.top + ph}
        textAnchor="end"
        fill="var(--muted)"
        fontSize="8"
        fontFamily="var(--font-mono)"
      >
        {yMin.toFixed(1)}
      </text>
      {/* X min/max ticks */}
      <text
        x={P.left}
        y={H - 4}
        textAnchor="start"
        fill="var(--muted)"
        fontSize="8"
        fontFamily="var(--font-mono)"
      >
        {xMin}
      </text>
      <text
        x={W - P.right}
        y={H - 4}
        textAnchor="end"
        fill="var(--muted)"
        fontSize="8"
        fontFamily="var(--font-mono)"
      >
        {Math.round(xMax * 10) / 10}
      </text>
      {/* Curve */}
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')}
      />
    </svg>
  )
}

export function MultiRepView({
  trial,
  showOverlay,
  selectedTile,
  onSelectTile,
  disabled,
}: MultiRepViewProps) {
  const { payload } = trial

  return (
    <div className="multirep-grid" role="group" aria-label="Four representations; pick the imposter">
      {payload.tiles.map((tile) => {
        const isImp = tile.isImposter
        const isPicked = selectedTile === tile.index
        let cls = 'multirep-tile'
        if (showOverlay) {
          if (isImp) cls += ' is-imposter'
          else if (isPicked) cls += ' is-wrong-pick'
          else cls += ' is-dimmed'
        }

        return (
          <button
            key={tile.index}
            type="button"
            className={cls}
            disabled={disabled}
            onClick={() => onSelectTile(tile.index)}
            aria-label={`Tile ${TILE_LETTERS[tile.index]} ${tile.badge}`}
          >
            <span className="tile-tag">
              {TILE_LETTERS[tile.index]} · {tile.badge}
            </span>

            {tile.modality === 'equation' && (
              <div
                style={{
                  padding: '20px 6px 6px',
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <span
                  className="mono"
                  style={{
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    color: 'var(--ink)',
                    lineHeight: 1.25,
                  }}
                >
                  {tile.equationText}
                </span>
                <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>
                  {tile.subLabel}
                </span>
              </div>
            )}

            {(tile.modality === 'curve' || tile.modality === 'derivative') &&
              renderMiniCurve(tile, tile.modality === 'derivative')}

            {tile.modality === 'table' && tile.tableRows && (
              <div style={{ padding: '18px 8px 4px', width: '100%' }}>
                <table
                  className="mono"
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: '0.73rem',
                    textAlign: 'right',
                  }}
                >
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border-strong)', color: 'var(--muted)' }}>
                      <th style={{ textAlign: 'left', padding: '1px 4px' }}>x</th>
                      <th style={{ textAlign: 'right', padding: '1px 4px' }}>y</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tile.tableRows.map((row, rIdx) => (
                      <tr key={rIdx} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ textAlign: 'left', padding: '2px 4px', color: 'var(--muted)' }}>
                          {row.x}
                        </td>
                        <td style={{ textAlign: 'right', padding: '2px 4px', fontWeight: 600 }}>
                          {row.y}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </button>
        )
      })}
    </div>
  )
}
