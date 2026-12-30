import type { StudyBiasTrial } from './generator'

interface StudyBiasViewProps {
  trial: StudyBiasTrial
  showOverlay: boolean
}

const W = 360
const H = 250

export function StudyBiasView({ trial, showOverlay }: StudyBiasViewProps) {
  const { payload, category } = trial

  if (payload.template === 'cohort_timeline' && payload.tracks) {
    const x0 = 84
    const x1 = 336
    const tw = x1 - x0
    const tx = (t: number) => x0 + t * tw

    return (
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={payload.title}>
        <text x={16} y={20} fill="var(--ink)" fontSize="11.5" fontWeight="700" fontFamily="var(--font-sans)">
          {payload.title}
        </text>
        <text x={16} y={35} fill="var(--muted)" fontSize="9.2" fontFamily="var(--font-mono)">
          {payload.subtitle}
        </text>

        {/* Time axis */}
        <line x1={x0} y1={208} x2={x1} y2={208} stroke="var(--border-strong)" strokeWidth="1.2" />
        {[0, 0.25, 0.5, 0.75, 1].map((tick, idx) => (
          <g key={idx}>
            <line x1={tx(tick)} y1={208} x2={tx(tick)} y2={213} stroke="var(--border-strong)" strokeWidth="1" />
            <text
              x={tx(tick)}
              y={224}
              textAnchor="middle"
              fill="var(--muted)"
              fontSize="8.5"
              fontFamily="var(--font-mono)"
            >
              {idx === 0 ? 't₀' : `${idx * 25}%`}
            </text>
          </g>
        ))}
        <text
          x={(x0 + x1) / 2}
          y={241}
          textAnchor="middle"
          fill="var(--muted)"
          fontSize="9.2"
          fontFamily="var(--font-sans)"
        >
          {payload.timeAxisLabel}
        </text>

        {/* Vertical onset guide if screening timeline */}
        {payload.showOnsetLine && (
          <g>
            <line
              x1={tx(payload.tracks[0]!.onsetT)}
              y1={50}
              x2={tx(payload.tracks[0]!.onsetT)}
              y2={206}
              stroke="var(--border-strong)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <text
              x={tx(payload.tracks[0]!.onsetT)}
              y={47}
              textAnchor="middle"
              fill="var(--muted)"
              fontSize="8"
              fontFamily="var(--font-mono)"
            >
              Onset
            </text>
          </g>
        )}

        {/* Post-trial Lead-Time alignment guide */}
        {showOverlay && category === 'lead_length_bias' && payload.leadAlignT && (
          <g>
            <line
              x1={tx(payload.leadAlignT.death)}
              y1={50}
              x2={tx(payload.leadAlignT.death)}
              y2={206}
              stroke="var(--oi-vermilion)"
              strokeWidth="2.2"
              strokeDasharray="4 3"
            />
            <text
              x={tx(payload.leadAlignT.death) - 4}
              y={58}
              textAnchor="end"
              fill="var(--oi-vermilion)"
              fontSize="8.8"
              fontWeight="700"
              fontFamily="var(--font-mono)"
            >
              SAME DEATH TIME
            </text>
          </g>
        )}

        {/* Tracks */}
        {payload.tracks.map((tr, idx) => {
          const y = idx === 0 ? 96 : 162
          const mainColor =
            tr.barColor === 'teal'
              ? 'var(--oi-teal)'
              : tr.barColor === 'blue'
                ? 'var(--oi-blue)'
                : 'var(--muted)'
          const startX = tx(tr.onsetT)
          const rxX = tx(tr.rxOrDxT)
          const endX = tx(tr.endT)

          return (
            <g key={tr.label}>
              <text
                x={16}
                y={y + 4}
                fill="var(--ink)"
                fontSize="10"
                fontWeight="700"
                fontFamily="var(--font-sans)"
              >
                {tr.label}
              </text>

              {/* Pre-Rx/Pre-Dx segment */}
              {tr.rxOrDxT > tr.onsetT + 0.01 && (
                <g>
                  <rect
                    x={startX}
                    y={y - 11}
                    width={Math.max(2, rxX - startX)}
                    height={22}
                    rx={3}
                    fill={
                      showOverlay &&
                      category === 'immortal_time' &&
                      payload.immortalWindow?.trackIndex === idx
                        ? 'var(--oi-vermilion-soft)'
                        : tr.preWindowAttribution === 'treated'
                          ? 'var(--oi-blue)'
                          : 'var(--surface-subtle)'
                    }
                    stroke={
                      showOverlay &&
                      category === 'immortal_time' &&
                      payload.immortalWindow?.trackIndex === idx
                        ? 'var(--oi-vermilion)'
                        : tr.preWindowAttribution === 'control'
                          ? 'var(--oi-teal)'
                          : 'var(--border-strong)'
                    }
                    strokeWidth={
                      showOverlay && category === 'immortal_time' && idx === 0 ? '2' : '1.2'
                    }
                    strokeDasharray={tr.preWindowAttribution === 'control' ? '4 2' : undefined}
                    opacity={tr.preWindowAttribution === 'treated' && !showOverlay ? 0.85 : 1}
                  />
                  <text
                    x={(startX + rxX) / 2}
                    y={y + 3.5}
                    textAnchor="middle"
                    fill={
                      showOverlay && category === 'immortal_time' && idx === 0
                        ? 'var(--oi-vermilion)'
                        : tr.preWindowAttribution === 'treated'
                          ? '#FFFFFF'
                          : 'var(--muted)'
                    }
                    fontSize="7.6"
                    fontWeight="700"
                    fontFamily="var(--font-mono)"
                  >
                    {showOverlay && category === 'immortal_time' && idx === 0
                      ? 'IMMORTAL'
                      : tr.preWindowAttribution === 'control'
                        ? 'Control time'
                        : tr.preWindowAttribution === 'treated'
                          ? 'Labeled Rx'
                          : 'Pre-Dx'}
                  </text>
                </g>
              )}

              {/* Post-Rx / Post-Dx segment */}
              <rect
                x={rxX}
                y={y - 11}
                width={Math.max(4, endX - rxX)}
                height={22}
                rx={3}
                fill={mainColor}
                opacity={0.86}
              />

              {/* Marker at Rx / Dx */}
              {tr.rxOrDxT > tr.onsetT + 0.01 && (
                <g>
                  <line x1={rxX} y1={y - 18} x2={rxX} y2={y + 16} stroke="var(--ink)" strokeWidth="1.5" />
                  <text
                    x={rxX}
                    y={y - 22}
                    textAnchor="middle"
                    fill="var(--ink)"
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="var(--font-mono)"
                  >
                    {tr.rxLabel}
                  </text>
                </g>
              )}

              {/* Endpoint marker (Death X vs Censored |) */}
              {tr.eventType === 'death' ? (
                <g>
                  <circle cx={endX} cy={y} r={5.5} fill="var(--oi-vermilion)" />
                  <text
                    x={endX + 16}
                    y={y + 3.5}
                    textAnchor="start"
                    fill="var(--muted)"
                    fontSize="8"
                    fontFamily="var(--font-mono)"
                  >
                    Event
                  </text>
                </g>
              ) : (
                <g>
                  <line x1={endX} y1={y - 13} x2={endX} y2={y + 13} stroke="var(--ink)" strokeWidth="2.2" />
                  <text
                    x={endX}
                    y={y + 24}
                    textAnchor="middle"
                    fill="var(--muted)"
                    fontSize="8"
                    fontFamily="var(--font-mono)"
                  >
                    End
                  </text>
                </g>
              )}
            </g>
          )
        })}
      </svg>
    )
  }

  if (payload.template === 'prepost_trajectory' && payload.units) {
    const xPre = 96
    const xPost = 286
    const yTop = 52
    const yBot = 208
    const sy = (val: number) => yBot - ((val - 0) / 100) * (yBot - yTop)
    const meanY = sy(payload.popMean ?? 50)

    return (
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={payload.title}>
        <text x={16} y={20} fill="var(--ink)" fontSize="11.5" fontWeight="700" fontFamily="var(--font-sans)">
          {payload.title}
        </text>
        <text x={16} y={35} fill="var(--muted)" fontSize="9.2" fontFamily="var(--font-mono)">
          {payload.subtitle}
        </text>

        {/* Y axis ticks */}
        {[20, 50, 80].map((v) => (
          <g key={v}>
            <line x1={52} y1={sy(v)} x2={322} y2={sy(v)} stroke="var(--border)" strokeWidth="0.7" />
            <text x={46} y={sy(v) + 3.5} textAnchor="end" fill="var(--muted)" fontSize="8.8" fontFamily="var(--font-mono)">
              {v}
            </text>
          </g>
        ))}

        {/* Population Mean μ band */}
        <line
          x1={52}
          y1={meanY}
          x2={322}
          y2={meanY}
          stroke={showOverlay && category === 'regression_mean' ? 'var(--oi-vermilion)' : 'var(--oi-teal)'}
          strokeWidth={showOverlay && category === 'regression_mean' ? 2.2 : 1.3}
          strokeDasharray="5 3"
        />
        <text
          x={324}
          y={meanY + 3.5}
          fill={showOverlay && category === 'regression_mean' ? 'var(--oi-vermilion)' : 'var(--oi-teal)'}
          fontSize="9"
          fontWeight="700"
          fontFamily="var(--font-mono)"
        >
          μ
        </text>

        {/* Selection cutoff threshold (for RTM) */}
        {payload.selectionCutoff !== null && payload.selectionCutoff !== undefined && (
          <g>
            <line
              x1={56}
              y1={sy(payload.selectionCutoff)}
              x2={146}
              y2={sy(payload.selectionCutoff)}
              stroke="var(--oi-amber)"
              strokeWidth="1.8"
              strokeDasharray="3 2"
            />
            <text
              x={56}
              y={sy(payload.selectionCutoff) - 5}
              fill="var(--oi-amber)"
              fontSize="8.2"
              fontWeight="700"
              fontFamily="var(--font-mono)"
            >
              Enroll cutoff &gt; {payload.selectionCutoff}
            </text>
          </g>
        )}

        {/* Pre / Post vertical guides */}
        <line x1={xPre} y1={yTop} x2={xPre} y2={yBot} stroke="var(--border-strong)" strokeWidth="1" />
        <line x1={xPost} y1={yTop} x2={xPost} y2={yBot} stroke="var(--border-strong)" strokeWidth="1" />
        <text x={xPre} y={yBot + 16} textAnchor="middle" fill="var(--ink)" fontSize="10" fontWeight="700" fontFamily="var(--font-mono)">
          PRE
        </text>
        <text x={xPost} y={yBot + 16} textAnchor="middle" fill="var(--ink)" fontSize="10" fontWeight="700" fontFamily="var(--font-mono)">
          POST
        </text>

        {/* Unit trajectories */}
        {payload.units.map((u, idx) => {
          const isCtl = u.arm === 'control'
          const stroke = isCtl ? 'var(--muted)' : 'var(--oi-blue)'
          return (
            <g key={idx}>
              <line
                x1={xPre}
                y1={sy(u.pre)}
                x2={xPost}
                y2={sy(u.post)}
                stroke={stroke}
                strokeWidth={isCtl ? 1.4 : 1.9}
                strokeDasharray={isCtl ? '3 3' : undefined}
                opacity={isCtl ? 0.72 : 0.85}
              />
              <circle cx={xPre} cy={sy(u.pre)} r={3.2} fill={stroke} />
              <circle cx={xPost} cy={sy(u.post)} r={3.2} fill={stroke} />
            </g>
          )
        })}

        {/* Legend if control arm exists */}
        {payload.hasControlArm && (
          <g transform="translate(198, 22)">
            <line x1={0} y1={0} x2={14} y2={0} stroke="var(--oi-blue)" strokeWidth="2" />
            <text x={18} y={3} fill="var(--ink-secondary)" fontSize="8.5" fontFamily="var(--font-mono)">
              Intervention
            </text>
            <line x1={82} y1={0} x2={96} y2={0} stroke="var(--muted)" strokeWidth="1.6" strokeDasharray="3 2" />
            <text x={100} y={3} fill="var(--muted)" fontSize="8.5" fontFamily="var(--font-mono)">
              Control
            </text>
          </g>
        )}

        {showOverlay && category === 'regression_mean' && (
          <text
            x={191}
            y={238}
            textAnchor="middle"
            fill="var(--oi-vermilion)"
            fontSize="9"
            fontWeight="700"
            fontFamily="var(--font-mono)"
          >
            TAIL SELECTION → EXPECTED DRIFT TO μ
          </text>
        )}
      </svg>
    )
  }

  // Template C: safety_barrier
  const layers = payload.layers ?? []
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={payload.title}>
      <defs>
        <marker
          id="safety-arrow"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto"
        >
          <path d="M 0 1 L 9 5 L 0 9 z" fill="var(--oi-vermilion)" />
        </marker>
        <marker
          id="safety-ok-arrow"
          viewBox="0 0 10 10"
          refX="8.5"
          refY="5"
          markerWidth="6.5"
          markerHeight="6.5"
          orient="auto"
        >
          <path d="M 0 1 L 9 5 L 0 9 z" fill="var(--oi-teal)" />
        </marker>
      </defs>

      <text x={16} y={20} fill="var(--ink)" fontSize="11.5" fontWeight="700" fontFamily="var(--font-sans)">
        {payload.title}
      </text>
      <text x={16} y={35} fill="var(--muted)" fontSize="9.2" fontFamily="var(--font-mono)">
        {payload.subtitle}
      </text>

      {/* Hazard source on left */}
      <rect
        x={12}
        y={104}
        width={62}
        height={48}
        rx={6}
        fill="var(--oi-amber-soft)"
        stroke="var(--oi-amber)"
        strokeWidth="1.5"
      />
      <text x={43} y={124} textAnchor="middle" fill="var(--ink)" fontSize="8.2" fontWeight="700" fontFamily="var(--font-mono)">
        HAZARD
      </text>
      <text x={43} y={139} textAnchor="middle" fill="var(--ink-secondary)" fontSize="7.6" fontFamily="var(--font-sans)">
        {payload.hazardLabel}
      </text>

      {/* 3 Defense Layers */}
      {layers.map((layer, idx) => {
        const lx = 88 + idx * 66
        const isFault = showOverlay && category === 'latent_safety_trap' && layer.status === 'weak_link'
        const isSolid = showOverlay && category === 'valid_design'
        return (
          <g key={layer.name}>
            <rect
              x={lx}
              y={74}
              width={56}
              height={108}
              rx={6}
              fill={isFault ? 'var(--oi-vermilion-soft)' : isSolid ? 'var(--oi-teal-soft)' : 'var(--surface-subtle)'}
              stroke={isFault ? 'var(--oi-vermilion)' : isSolid ? 'var(--oi-teal)' : 'var(--border-strong)'}
              strokeWidth={isFault || isSolid ? 2 : 1.3}
            />
            <text
              x={lx + 28}
              y={91}
              textAnchor="middle"
              fill="var(--muted)"
              fontSize="7.5"
              fontWeight="700"
              fontFamily="var(--font-mono)"
            >
              LAYER {idx + 1}
            </text>
            <text
              x={lx + 28}
              y={114}
              textAnchor="middle"
              fill="var(--ink)"
              fontSize="8"
              fontWeight="700"
              fontFamily="var(--font-sans)"
            >
              {layer.name.split(' ').slice(0, 2).join(' ')}
            </text>
            <foreignObject x={lx + 3} y={124} width={50} height={52}>
              <div
                style={{
                  fontSize: '7.5px',
                  lineHeight: 1.25,
                  textAlign: 'center',
                  color: 'var(--ink-secondary)',
                  fontFamily: 'var(--font-mono)',
                }}
              >
                {layer.spec}
              </div>
            </foreignObject>
          </g>
        )
      })}

      {/* Outcome box on right */}
      <rect
        x={288}
        y={104}
        width={60}
        height={48}
        rx={6}
        fill="var(--surface-subtle)"
        stroke={showOverlay && category === 'latent_safety_trap' ? 'var(--oi-vermilion)' : 'var(--border-strong)'}
        strokeWidth="1.5"
      />
      <text x={318} y={124} textAnchor="middle" fill="var(--muted)" fontSize="7.8" fontWeight="700" fontFamily="var(--font-mono)">
        OUTCOME
      </text>
      <text x={318} y={139} textAnchor="middle" fill="var(--ink)" fontSize="7.8" fontWeight="600" fontFamily="var(--font-sans)">
        {payload.outcomeLabel}
      </text>

      {/* Shared upstream dependency bus (Common-mode failure) */}
      {payload.sharedSourceLabel && (
        <g>
          <rect
            x={106}
            y={202}
            width={154}
            height={26}
            rx={5}
            fill={showOverlay ? 'var(--oi-vermilion-soft)' : 'var(--surface-subtle)'}
            stroke={showOverlay ? 'var(--oi-vermilion)' : 'var(--border-strong)'}
            strokeWidth={showOverlay ? 2 : 1.2}
          />
          <text
            x={183}
            y={218}
            textAnchor="middle"
            fill={showOverlay ? 'var(--oi-vermilion)' : 'var(--ink)'}
            fontSize="8.6"
            fontWeight="700"
            fontFamily="var(--font-mono)"
          >
            {payload.sharedSourceLabel}
          </text>
          {[0, 1, 2].map((idx) => {
            const cx = 88 + idx * 66 + 28
            return (
              <line
                key={idx}
                x1={cx}
                y1={202}
                x2={cx}
                y2={182}
                stroke={showOverlay ? 'var(--oi-vermilion)' : 'var(--muted)'}
                strokeWidth={showOverlay ? 2 : 1.2}
                strokeDasharray="3 2"
              />
            )
          })}
        </g>
      )}

      {/* Post-trial trajectory arrow */}
      {showOverlay && category === 'latent_safety_trap' && (
        <line
          x1={74}
          y1={128}
          x2={284}
          y2={128}
          stroke="var(--oi-vermilion)"
          strokeWidth="3"
          strokeDasharray="6 3"
          markerEnd="url(#safety-arrow)"
        />
      )}
      {showOverlay && category === 'valid_design' && (
        <g>
          <line
            x1={74}
            y1={128}
            x2={108}
            y2={128}
            stroke="var(--oi-teal)"
            strokeWidth="3"
            markerEnd="url(#safety-ok-arrow)"
          />
          <text
            x={183}
            y={220}
            textAnchor="middle"
            fill="var(--oi-teal)"
            fontSize="9.2"
            fontWeight="700"
            fontFamily="var(--font-mono)"
          >
            INTERCEPTED BY INDEPENDENT BARRIERS
          </text>
        </g>
      )}
    </svg>
  )
}
