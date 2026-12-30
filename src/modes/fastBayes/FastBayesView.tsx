import type { FastBayesTrial } from './generator'
import { formatProbPct } from './logOddsScale'

interface FastBayesViewProps {
  trial: FastBayesTrial
  showOverlay: boolean
  userProb: number | null
}

const W = 360
const H = 250

export function FastBayesView({ trial, showOverlay, userProb }: FastBayesViewProps) {
  const { payload } = trial
  const priorBarW = 316
  const priorFillW = Math.max(3, Math.round(priorBarW * payload.prior))

  // Mosaic (Eikosogram) dimensions for post-trial overlay
  const mx = 22
  const my = 128
  const mw = 316
  const mh = 104
  const pE = payload.mosaic.tp + payload.mosaic.fp
  const tpShareOfE = pE > 1e-9 ? payload.mosaic.tp / pE : 0
  const fpShareOfE = 1 - tpShareOfE

  // Visualize the conditioned evidence column prominently on right + full population on left
  const popPriorW = Math.max(12, Math.min(mw - 12, mw * payload.prior))
  const pEGivenH = payload.prior > 1e-9 ? payload.mosaic.tp / payload.prior : 0
  const pEGivenNotH = 1 - payload.prior > 1e-9 ? payload.mosaic.fp / (1 - payload.prior) : 0

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Fast Bayes: ${payload.hypothesisLabel}`}>
      {/* Header: Hypothesis & Prior */}
      <text
        x={22}
        y={22}
        fill="var(--ink)"
        fontSize="12"
        fontWeight="700"
        fontFamily="var(--font-sans)"
      >
        {payload.hypothesisLabel}
      </text>
      <text
        x={338}
        y={22}
        textAnchor="end"
        fill="var(--oi-blue)"
        fontSize="12"
        fontWeight="700"
        fontFamily="var(--font-mono)"
      >
        Prior P(H) = {formatProbPct(payload.prior)}
      </text>

      {/* Proportional prior bar */}
      <rect
        x={22}
        y={31}
        width={priorBarW}
        height={14}
        rx={4}
        fill="var(--surface-subtle)"
        stroke="var(--border-strong)"
        strokeWidth="1"
      />
      <rect
        x={22}
        y={31}
        width={priorFillW}
        height={14}
        rx={4}
        fill="var(--oi-blue)"
      />

      {/* Evidence Cards */}
      {payload.steps.map((step, idx) => {
        const cardY = 56 + idx * 34
        const isPos = step.result === 'POSITIVE'
        const badgeColor = isPos ? 'var(--oi-vermilion)' : 'var(--oi-teal)'
        const badgeBg = isPos ? 'var(--oi-vermilion-soft)' : 'var(--oi-teal-soft)'
        const specLine =
          step.displayMode === 'lr'
            ? `${isPos ? 'LR+' : 'LR−'} = ${step.lrApplied.toFixed(2)}`
            : `Sens ${Math.round(step.sensitivity * 100)}%  |  Spec ${Math.round(step.specificity * 100)}%`

        return (
          <g key={idx}>
            <rect
              x={22}
              y={cardY}
              width={316}
              height={28}
              rx={6}
              fill="var(--surface-subtle)"
              stroke="var(--border)"
              strokeWidth="1"
            />
            <text
              x={31}
              y={cardY + 17.5}
              fill="var(--ink)"
              fontSize="10.2"
              fontWeight="600"
              fontFamily="var(--font-sans)"
            >
              {step.label}
            </text>
            <text
              x={236}
              y={cardY + 17.5}
              textAnchor="end"
              fill="var(--ink-secondary)"
              fontSize="9.8"
              fontWeight="600"
              fontFamily="var(--font-mono)"
            >
              {specLine}
            </text>
            <rect
              x={244}
              y={cardY + 4}
              width={86}
              height={20}
              rx={4}
              fill={badgeBg}
              stroke={badgeColor}
              strokeWidth="1"
            />
            <text
              x={287}
              y={cardY + 17.2}
              textAnchor="middle"
              fill={badgeColor}
              fontSize="9.2"
              fontWeight="700"
              fontFamily="var(--font-mono)"
            >
              {step.result}
            </text>
          </g>
        )
      })}

      {/* Lower Panel: Prior-vs-Likelihood cue before answer, exact 2x2 Eikosogram after answer */}
      {!showOverlay ? (
        <g>
          <rect
            x={22}
            y={132}
            width={316}
            height={102}
            rx={8}
            fill="var(--surface-subtle)"
            stroke="var(--border)"
            strokeDasharray="4 4"
          />
          <text
            x={180}
            y={174}
            textAnchor="middle"
            fill="var(--muted)"
            fontSize="11"
            fontWeight="600"
            fontFamily="var(--font-sans)"
          >
            Drag log-odds slider below & tap Lock
          </text>
          <text
            x={180}
            y={194}
            textAnchor="middle"
            fill="var(--muted)"
            fontSize="9.5"
            fontFamily="var(--font-mono)"
          >
            Posterior Eikosogram reveals TP vs FP area after lock
          </text>
        </g>
      ) : (
        <g>
          {/* Eikosogram title */}
          <text
            x={mx}
            y={my - 5}
            fill="var(--muted)"
            fontSize="8.8"
            fontWeight="700"
            fontFamily="var(--font-mono)"
          >
            EIKOSOGRAM (TP vs FP AREA)
          </text>
          <text
            x={mx + mw}
            y={my - 5}
            textAnchor="end"
            fill="var(--oi-teal)"
            fontSize="9.2"
            fontWeight="700"
            fontFamily="var(--font-mono)"
          >
            True {formatProbPct(payload.truePosterior)}
            {userProb !== null ? ` · You ${formatProbPct(userProb)}` : ''}
          </text>

          {/* Left 55%: Full 2x2 population mosaic */}
          <g>
            {/* H column (width = popPriorW * 0.52) */}
            {(() => {
              const boxW = 152
              const hW = Math.max(8, Math.min(boxW - 8, boxW * payload.prior))
              const notHW = boxW - hW
              const tpH = Math.max(3, mh * pEGivenH)
              const fpH = Math.max(3, mh * pEGivenNotH)
              return (
                <g>
                  {/* FN (H & ~E) */}
                  <rect
                    x={mx}
                    y={my}
                    width={hW}
                    height={mh - tpH}
                    fill="var(--oi-blue-soft)"
                    stroke="var(--border)"
                  />
                  {/* TP (H & E) */}
                  <rect
                    x={mx}
                    y={my + mh - tpH}
                    width={hW}
                    height={tpH}
                    fill="var(--oi-teal)"
                    opacity={0.9}
                  />
                  {/* TN (~H & ~E) */}
                  <rect
                    x={mx + hW}
                    y={my}
                    width={notHW}
                    height={mh - fpH}
                    fill="var(--surface-subtle)"
                    stroke="var(--border)"
                  />
                  {/* FP (~H & E) */}
                  <rect
                    x={mx + hW}
                    y={my + mh - fpH}
                    width={notHW}
                    height={fpH}
                    fill="var(--oi-vermilion)"
                    opacity={0.8}
                  />
                  <rect
                    x={mx}
                    y={my}
                    width={boxW}
                    height={mh}
                    fill="none"
                    stroke="var(--border-strong)"
                    strokeWidth="1.2"
                  />
                  <text
                    x={mx + boxW / 2}
                    y={my + mh + 12}
                    textAnchor="middle"
                    fill="var(--muted)"
                    fontSize="8.2"
                    fontFamily="var(--font-mono)"
                  >
                    Population (H vs ¬H)
                  </text>
                </g>
              )
            })()}

            {/* Right 45%: Conditioned on Evidence E -> TP / (TP + FP) bar */}
            {(() => {
              const rx = mx + 168
              const rw = mw - 168
              const tpW = Math.max(2, rw * tpShareOfE)
              const fpW = Math.max(2, rw * fpShareOfE)
              return (
                <g>
                  <rect
                    x={rx}
                    y={my + 18}
                    width={tpW}
                    height={46}
                    rx={3}
                    fill="var(--oi-teal)"
                    opacity={0.92}
                  />
                  <rect
                    x={rx + tpW}
                    y={my + 18}
                    width={fpW}
                    height={46}
                    rx={3}
                    fill="var(--oi-vermilion)"
                    opacity={0.82}
                  />
                  <rect
                    x={rx}
                    y={my + 18}
                    width={rw}
                    height={46}
                    rx={3}
                    fill="none"
                    stroke="var(--border-strong)"
                    strokeWidth="1.2"
                  />
                  <text
                    x={rx}
                    y={my + 12}
                    fill="var(--oi-teal)"
                    fontSize="8.8"
                    fontWeight="700"
                    fontFamily="var(--font-mono)"
                  >
                    TP {formatProbPct(tpShareOfE)}
                  </text>
                  <text
                    x={rx + rw}
                    y={my + 12}
                    textAnchor="end"
                    fill="var(--oi-vermilion)"
                    fontSize="8.8"
                    fontWeight="700"
                    fontFamily="var(--font-mono)"
                  >
                    FP {formatProbPct(fpShareOfE)}
                  </text>
                  <text
                    x={rx + rw / 2}
                    y={my + 82}
                    textAnchor="middle"
                    fill="var(--ink-secondary)"
                    fontSize="8.6"
                    fontFamily="var(--font-mono)"
                  >
                    Given E: TP / (TP + FP)
                  </text>
                  <text
                    x={rx + rw / 2}
                    y={my + mh + 12}
                    textAnchor="middle"
                    fill="var(--muted)"
                    fontSize="8.2"
                    fontFamily="var(--font-mono)"
                  >
                    Prior width = {Math.round(popPriorW / mw * 100)}%
                  </text>
                </g>
              )
            })()}
          </g>
        </g>
      )}
    </svg>
  )
}
