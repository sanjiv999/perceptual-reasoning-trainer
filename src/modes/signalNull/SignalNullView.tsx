import type { SignalNullTrial } from './generator'

interface SignalNullViewProps {
  trial: SignalNullTrial
  showOverlay: boolean
}

const W = 360
const H = 260
const PAD = { top: 28, right: 18, bottom: 44, left: 48 }
const PLOT_W = W - PAD.left - PAD.right
const PLOT_H = H - PAD.top - PAD.bottom

const GROUP_COLORS = ['var(--oi-blue)', 'var(--oi-teal)', 'var(--oi-amber)']

function fmtTick(v: number): string {
  if (Math.abs(v) >= 100 || Number.isInteger(v)) return String(Math.round(v))
  return v.toFixed(1)
}

export function SignalNullView({ trial, showOverlay }: SignalNullViewProps) {
  const { payload, category } = trial
  const activeYDomain =
    showOverlay && category === 'warped_axis' ? payload.trueYDomain : payload.yDomain

  const [xMin, xMax] = payload.xDomain
  const [yMin, yMax] = activeYDomain

  const sx = (x: number) => PAD.left + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * PLOT_W
  const sy = (y: number) => PAD.top + PLOT_H - ((y - yMin) / Math.max(1e-9, yMax - yMin)) * PLOT_H

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => yMin + t * (yMax - yMin))
  const xTicks = [0, 0.5, 1].map((t) => xMin + t * (xMax - xMin))

  const renderRegressionSegment = (
    slope: number,
    intercept: number,
    xStart: number,
    xEnd: number,
    stroke: string,
    dash?: string,
    width = 2,
  ) => {
    const y1 = slope * xStart + intercept
    const y2 = slope * xEnd + intercept
    return (
      <line
        x1={sx(xStart)}
        y1={Math.max(PAD.top, Math.min(PAD.top + PLOT_H, sy(y1)))}
        x2={sx(xEnd)}
        y2={Math.max(PAD.top, Math.min(PAD.top + PLOT_H, sy(y2)))}
        stroke={stroke}
        strokeWidth={width}
        strokeDasharray={dash}
        strokeLinecap="round"
      />
    )
  }

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={payload.title}>
      {/* Chart title */}
      <text
        x={PAD.left}
        y={16}
        fill="var(--ink)"
        fontSize="11.5"
        fontWeight="600"
        fontFamily="var(--font-sans)"
      >
        {payload.title}
      </text>

      {showOverlay && category === 'warped_axis' && (
        <text
          x={W - PAD.right}
          y={16}
          textAnchor="end"
          fill="var(--oi-teal)"
          fontSize="10"
          fontWeight="700"
          fontFamily="var(--font-mono)"
        >
          TRUE ZERO SCALE
        </text>
      )}

      {/* Horizontal gridlines + Y ticks */}
      {yTicks.map((tick, idx) => {
        const yPos = sy(tick)
        return (
          <g key={idx}>
            <line
              x1={PAD.left}
              y1={yPos}
              x2={W - PAD.right}
              y2={yPos}
              stroke="var(--border)"
              strokeWidth={idx === 0 ? 1.2 : 0.7}
              strokeDasharray={idx === 0 ? undefined : '2 3'}
            />
            <text
              x={PAD.left - 7}
              y={yPos + 3.5}
              textAnchor="end"
              fill={
                showOverlay && category === 'warped_axis' && idx === 0
                  ? 'var(--oi-teal)'
                  : 'var(--muted)'
              }
              fontWeight={showOverlay && category === 'warped_axis' && idx === 0 ? '700' : '500'}
              fontSize="9.5"
              fontFamily="var(--font-mono)"
            >
              {fmtTick(tick)}
            </text>
          </g>
        )
      })}

      {/* Y-axis spine */}
      <line
        x1={PAD.left}
        y1={PAD.top}
        x2={PAD.left}
        y2={PAD.top + PLOT_H}
        stroke="var(--border-strong)"
        strokeWidth="1.2"
      />

      {/* Y-axis label */}
      <text
        x={12}
        y={PAD.top + PLOT_H / 2}
        transform={`rotate(-90 12 ${PAD.top + PLOT_H / 2})`}
        textAnchor="middle"
        fill="var(--muted)"
        fontSize="9.5"
        fontFamily="var(--font-sans)"
      >
        {payload.yLabel}
      </text>

      {/* SCATTER TEMPLATE */}
      {payload.template === 'scatter' && payload.points && (
        <>
          {xTicks.map((tick, idx) => (
            <text
              key={idx}
              x={sx(tick)}
              y={PAD.top + PLOT_H + 15}
              textAnchor="middle"
              fill="var(--muted)"
              fontSize="9.5"
              fontFamily="var(--font-mono)"
            >
              {fmtTick(tick)}
            </text>
          ))}
          <text
            x={PAD.left + PLOT_W / 2}
            y={H - 8}
            textAnchor="middle"
            fill="var(--muted)"
            fontSize="10"
            fontFamily="var(--font-sans)"
          >
            {payload.xLabel}
          </text>

          {/* Points */}
          {payload.points.map((pt, i) => {
            const cx = sx(pt.x)
            const cy = sy(pt.y)
            const isSimp = category === 'simpsons_paradox'
            const color = isSimp
              ? payload.showSubgroupShapes && !showOverlay
                ? 'var(--oi-blue)'
                : GROUP_COLORS[pt.group % GROUP_COLORS.length]!
              : 'var(--oi-blue)'

            if (isSimp && payload.showSubgroupShapes) {
              if (pt.group === 1) {
                return (
                  <rect
                    key={i}
                    x={cx - 3.3}
                    y={cy - 3.3}
                    width={6.6}
                    height={6.6}
                    fill="none"
                    stroke={color}
                    strokeWidth="1.6"
                    opacity={0.85}
                  />
                )
              }
              if (pt.group === 2) {
                return (
                  <polygon
                    key={i}
                    points={`${cx},${cy - 4} ${cx + 3.8},${cy + 3.2} ${cx - 3.8},${cy + 3.2}`}
                    fill={color}
                    opacity={0.72}
                  />
                )
              }
            }

            return (
              <g key={i}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={3.5}
                  fill={showOverlay && pt.isOutlier ? 'var(--oi-vermilion)' : color}
                  opacity={showOverlay && pt.isOutlier ? 1 : 0.82}
                />
                {showOverlay && pt.isOutlier && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={9}
                    fill="none"
                    stroke="var(--oi-vermilion)"
                    strokeWidth="2"
                  />
                )}
              </g>
            )
          })}

          {/* Subgroup legend for Simpson's Paradox */}
          {category === 'simpsons_paradox' && payload.subgroupLabels && (
            <g transform={`translate(${W - PAD.right - payload.subgroupLabels.length * 52}, 6)`}>
              {payload.subgroupLabels.map((lbl, g) => {
                const col =
                  payload.showSubgroupShapes && !showOverlay
                    ? 'var(--oi-blue)'
                    : GROUP_COLORS[g % GROUP_COLORS.length]!
                return (
                  <g key={lbl} transform={`translate(${g * 52}, 0)`}>
                    {payload.showSubgroupShapes && g === 1 ? (
                      <rect
                        x={0}
                        y={2}
                        width={6}
                        height={6}
                        fill="none"
                        stroke={col}
                        strokeWidth="1.4"
                      />
                    ) : payload.showSubgroupShapes && g === 2 ? (
                      <polygon points="3,1 6.5,8 -0.5,8" fill={col} />
                    ) : (
                      <circle cx={3} cy={5} r={3} fill={col} />
                    )}
                    <text
                      x={10}
                      y={8.5}
                      fill="var(--muted)"
                      fontSize="8.5"
                      fontFamily="var(--font-mono)"
                    >
                      {lbl}
                    </text>
                  </g>
                )
              })}
            </g>
          )}

          {/* Post-trial regression overlays */}
          {showOverlay && category === 'outlier_driven' && payload.pooledReg && payload.bulkReg && (
            <>
              {renderRegressionSegment(
                payload.pooledReg.slope,
                payload.pooledReg.intercept,
                xMin + (xMax - xMin) * 0.05,
                xMax * 0.95,
                'var(--oi-vermilion)',
                '5 4',
                2,
              )}
              {renderRegressionSegment(
                payload.bulkReg.slope,
                payload.bulkReg.intercept,
                xMin + (xMax - xMin) * 0.05,
                xMax * 0.95,
                'var(--oi-teal)',
                undefined,
                2.2,
              )}
            </>
          )}

          {showOverlay && category === 'simpsons_paradox' && payload.pooledReg && payload.subgroupRegs && (
            <>
              {renderRegressionSegment(
                payload.pooledReg.slope,
                payload.pooledReg.intercept,
                xMin + (xMax - xMin) * 0.06,
                xMax * 0.94,
                'var(--oi-vermilion)',
                '5 4',
                2,
              )}
              {payload.subgroupRegs.map((reg, g) => {
                const gPts = payload.points!.filter((p) => p.group === g)
                const gxMin = Math.min(...gPts.map((p) => p.x))
                const gxMax = Math.max(...gPts.map((p) => p.x))
                return (
                  <g key={g}>
                    {renderRegressionSegment(
                      reg.slope,
                      reg.intercept,
                      gxMin,
                      gxMax,
                      GROUP_COLORS[g % GROUP_COLORS.length]!,
                      undefined,
                      2.4,
                    )}
                  </g>
                )
              })}
            </>
          )}

          {showOverlay &&
            (category === 'real_signal' || category === 'pure_noise') &&
            payload.pooledReg &&
            renderRegressionSegment(
              payload.pooledReg.slope,
              payload.pooledReg.intercept,
              xMin + (xMax - xMin) * 0.06,
              xMax * 0.94,
              category === 'real_signal' ? 'var(--oi-teal)' : 'var(--muted)',
              '4 3',
              2,
            )}
        </>
      )}

      {/* LINE TEMPLATE */}
      {payload.template === 'line' && payload.series && (
        <>
          {xTicks.map((tick, idx) => (
            <text
              key={idx}
              x={sx(tick)}
              y={PAD.top + PLOT_H + 15}
              textAnchor="middle"
              fill="var(--muted)"
              fontSize="9.5"
              fontFamily="var(--font-mono)"
            >
              {fmtTick(tick)}
            </text>
          ))}
          <text
            x={PAD.left + PLOT_W / 2}
            y={H - 8}
            textAnchor="middle"
            fill="var(--muted)"
            fontSize="10"
            fontFamily="var(--font-sans)"
          >
            {payload.xLabel}
          </text>

          <polyline
            fill="none"
            stroke={showOverlay && category === 'warped_axis' ? 'var(--oi-teal)' : 'var(--oi-blue)'}
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={payload.series.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')}
          />
          {payload.series.map((p, idx) => (
            <circle
              key={idx}
              cx={sx(p.x)}
              cy={sy(p.y)}
              r={2.2}
              fill={showOverlay && category === 'warped_axis' ? 'var(--oi-teal)' : 'var(--oi-blue)'}
            />
          ))}

          {showOverlay && category === 'real_signal' && payload.stepChangeIndex !== undefined && (
            <line
              x1={sx(payload.series[payload.stepChangeIndex]!.x)}
              y1={PAD.top}
              x2={sx(payload.series[payload.stepChangeIndex]!.x)}
              y2={PAD.top + PLOT_H}
              stroke="var(--oi-teal)"
              strokeWidth="1.6"
              strokeDasharray="4 3"
            />
          )}
        </>
      )}

      {/* BAR TEMPLATE */}
      {payload.template === 'bar' && payload.bars && (
        <>
          {payload.bars.map((bar, idx) => {
            const slotW = PLOT_W / payload.bars!.length
            const barW = Math.min(72, slotW * 0.48)
            const cx = PAD.left + slotW * (idx + 0.5)
            const barTop = sy(bar.value)
            const barHeight = Math.max(2, PAD.top + PLOT_H - barTop)
            const fillColor =
              idx === 0 ? 'var(--oi-blue)' : 'var(--oi-sky)'

            return (
              <g key={bar.label}>
                <rect
                  x={cx - barW / 2}
                  y={barTop}
                  width={barW}
                  height={barHeight}
                  rx={3}
                  fill={fillColor}
                  opacity={showOverlay && category === 'denominator_trap' ? 0.32 : 0.88}
                />
                {/* Value label above bar */}
                <text
                  x={cx}
                  y={barTop - 6}
                  textAnchor="middle"
                  fill="var(--ink)"
                  fontSize="10.5"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                >
                  {fmtTick(bar.value)}
                </text>

                {/* Group label & N denominator below x-axis */}
                <text
                  x={cx}
                  y={PAD.top + PLOT_H + 15}
                  textAnchor="middle"
                  fill="var(--ink)"
                  fontSize="10.5"
                  fontWeight="600"
                  fontFamily="var(--font-sans)"
                >
                  {bar.label}
                </text>
                <text
                  x={cx}
                  y={PAD.top + PLOT_H + 29}
                  textAnchor="middle"
                  fill={
                    showOverlay && category === 'denominator_trap'
                      ? 'var(--oi-vermilion)'
                      : 'var(--muted)'
                  }
                  fontWeight={showOverlay && category === 'denominator_trap' ? '700' : '500'}
                  fontSize="9.5"
                  fontFamily="var(--font-mono)"
                >
                  n = {bar.n}
                </text>

                {/* Denominator Trap Post-Trial Normalized Rate Overlay */}
                {showOverlay && category === 'denominator_trap' && (
                  <g>
                    <rect
                      x={cx - 32}
                      y={PAD.top + 10}
                      width={64}
                      height={22}
                      rx={5}
                      fill="var(--surface)"
                      stroke="var(--oi-teal)"
                      strokeWidth="1.5"
                    />
                    <text
                      x={cx}
                      y={PAD.top + 24.5}
                      textAnchor="middle"
                      fill="var(--oi-teal)"
                      fontSize="11"
                      fontWeight="700"
                      fontFamily="var(--font-mono)"
                    >
                      {bar.ratePct.toFixed(1)}%
                    </text>
                  </g>
                )}
              </g>
            )
          })}
        </>
      )}
    </svg>
  )
}
