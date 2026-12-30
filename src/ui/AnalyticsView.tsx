import { useEffect, useMemo, useRef, useState } from 'react'
import { computeMedian } from '../engine/artsScheduler'
import {
  ALL_MODE_IDS,
  MODE_CATALOG,
  STABILITY_INTERVAL_DAYS,
  type CategoryState,
  type ModeId,
  type ThemeMode,
  type TrialRecord,
  type UserSettings,
} from '../engine/types'
import { logit } from '../modes/fastBayes/logOddsScale'

interface AnalyticsViewProps {
  categories: CategoryState[]
  trials: TrialRecord[]
  settings: UserSettings
  onChangeTheme: (theme: ThemeMode) => void
  onExportJson: () => Promise<void>
  onImportJson: (file: File) => Promise<string>
  onResetProgress: () => Promise<void>
  onBack: () => void
}

const MODE_COLORS: Record<ModeId, string> = {
  signal_null: 'var(--oi-blue)',
  multi_rep: 'var(--oi-amber)',
  causal_trap: 'var(--oi-teal)',
  fast_bayes: 'var(--oi-vermilion)',
  study_bias: 'var(--oi-purple)',
}

const CATEGORICAL_MODES: ModeId[] = ['signal_null', 'causal_trap', 'study_bias']

export function AnalyticsView({
  categories,
  trials,
  settings,
  onChangeTheme,
  onExportJson,
  onImportJson,
  onResetProgress,
  onBack,
}: AnalyticsViewProps) {
  const [cmMode, setCmMode] = useState<ModeId>('signal_null')
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const resetDialogRef = useRef<HTMLDialogElement | null>(null)

  // Handle native <dialog> close event (Modern Web Guidance compliant)
  useEffect(() => {
    const dialog = resetDialogRef.current
    if (!dialog) return
    const onClose = () => {
      const choice = dialog.returnValue
      dialog.returnValue = ''
      if (choice === 'confirm-reset') {
        void onResetProgress().then(() => {
          setStatusMsg('All progress and trial history reset.')
        })
      }
    }
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [onResetProgress])

  // 1. Fluency Scatterplot points (per category with >= 1 trial)
  const scatterPoints = useMemo(() => {
    const byCat = new Map<string, TrialRecord[]>()
    for (const t of trials) {
      const key = `${t.mode}:${t.category}`
      const arr = byCat.get(key)
      if (arr) arr.push(t)
      else byCat.set(key, [t])
    }
    return categories
      .map((c) => {
        const list = byCat.get(c.id) ?? []
        if (list.length === 0) return null
        const acc = list.filter((t) => t.correct && !t.timedOut).length / list.length
        const medRt = computeMedian(list.map((t) => t.rtMs / 1000))
        return {
          id: c.id,
          mode: c.mode,
          label: MODE_CATALOG[c.mode].categories.find((x) => x.id === c.id)?.shortLabel ?? c.category,
          acc,
          medRt,
          count: list.length,
          retired: c.status === 'retired',
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
  }, [categories, trials])

  // 2. Confusion Matrix for selected categorical mode
  const confusionData = useMemo(() => {
    const cats = MODE_CATALOG[cmMode].categories
    const idxMap = new Map(cats.map((c, i) => [c.category, i]))
    const grid = cats.map(() => cats.map(() => 0))
    let modeTrialCount = 0

    for (const t of trials) {
      if (t.mode !== cmMode || t.timedOut) continue
      const r = idxMap.get(t.category)
      const c = typeof t.userResponse === 'string' ? idxMap.get(t.userResponse) : undefined
      if (r !== undefined && c !== undefined) {
        grid[r]![c]! += 1
        modeTrialCount++
      }
    }
    return { cats, grid, modeTrialCount }
  }, [cmMode, trials])

  // 3. Fast Bayes Calibration Bins (log-odds space) + Rolling Brier Score
  const bayesStats = useMemo(() => {
    const bTrials = trials.filter(
      (t) =>
        t.mode === 'fast_bayes' &&
        !t.timedOut &&
        typeof t.userResponse === 'number' &&
        typeof t.groundTruth === 'number',
    )
    if (bTrials.length === 0) return { count: 0, meanBrier: null, bins: [] }
    const recent = bTrials.slice(-30)
    const meanBrier =
      recent.reduce((acc, t) => acc + (t.brierScore ?? 0), 0) / recent.length

    // 5 bins across logit [-4, +4]
    const edges = [-6, -2.2, -0.7, 0.7, 2.2, 6]
    const bins: Array<{ predLogit: number; trueLogit: number; n: number }> = []
    for (let i = 0; i < edges.length - 1; i++) {
      const subset = bTrials.filter((t) => {
        const l = logit(t.userResponse as number)
        return l >= edges[i]! && l < edges[i + 1]!
      })
      if (subset.length > 0) {
        const avgPred =
          subset.reduce((s, t) => s + logit(t.userResponse as number), 0) / subset.length
        const avgTrue =
          subset.reduce((s, t) => s + logit(t.groundTruth as number), 0) / subset.length
        bins.push({ predLogit: avgPred, trueLogit: avgTrue, n: subset.length })
      }
    }
    return { count: bTrials.length, meanBrier, bins }
  }, [trials])

  const handleImportChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const msg = await onImportJson(file)
      setStatusMsg(msg)
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to import JSON.')
    }
  }

  return (
    <main className="app-page">
      <header className="page-header">
        <div className="brand-title">
          <h1>Analytics & Data</h1>
          <span className="brand-subtitle">{trials.length} Logged Trials</span>
        </div>
        <button type="button" className="btn btn-compact btn-secondary" onClick={onBack}>
          Back
        </button>
      </header>

      {/* Theme Selector */}
      <section className="surface-card" aria-label="Appearance theme">
        <div className="section-label">
          <span>Display Theme</span>
          <span className="mono">{settings.theme}</span>
        </div>
        <div className="segmented" role="group" aria-label="Select color theme">
          {(
            [
              ['light', 'Light'],
              ['dark', 'Dark'],
              ['amber', 'Amber Night'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="seg-btn"
              aria-pressed={settings.theme === val}
              onClick={() => onChangeTheme(val)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Fluency Scatterplot (SVG) */}
      <section className="surface-card" aria-label="Fluency scatterplot">
        <div className="section-label">
          <span>Fluency Scatterplot</span>
          <span className="mono">Top-Right = Fluent</span>
        </div>
        <div className="analytics-svg-box">
          <svg viewBox="0 0 340 200" role="img" aria-label="Accuracy vs inverted median response time">
            {(() => {
              const P = { top: 14, right: 16, bottom: 32, left: 38 }
              const pw = 340 - P.left - P.right
              const ph = 200 - P.top - P.bottom
              // Inverted X-axis: 12s on left -> 0s on right (faster = further right)
              const sx = (rt: number) =>
                P.left + ((12 - Math.max(0, Math.min(12, rt))) / 12) * pw
              const sy = (acc: number) => P.top + ph - acc * ph

              const fluentX = sx(6.0)
              const fluentY = sy(0.85)
              return (
                <>
                  {/* Shaded Fluent target quadrant (RT <= 6s, Acc >= 85%) */}
                  <rect
                    x={fluentX}
                    y={P.top}
                    width={P.left + pw - fluentX}
                    height={fluentY - P.top}
                    fill="var(--oi-teal-soft)"
                  />
                  <text
                    x={P.left + pw - 4}
                    y={P.top + 11}
                    textAnchor="end"
                    fill="var(--oi-teal)"
                    fontSize="8.5"
                    fontWeight="700"
                    fontFamily="var(--font-mono)"
                  >
                    FLUENT ZONE
                  </text>

                  {/* Grid & Axes */}
                  {[0, 0.5, 0.85, 1].map((a) => (
                    <g key={a}>
                      <line
                        x1={P.left}
                        y1={sy(a)}
                        x2={P.left + pw}
                        y2={sy(a)}
                        stroke="var(--border)"
                        strokeWidth="0.8"
                      />
                      <text
                        x={P.left - 5}
                        y={sy(a) + 3}
                        textAnchor="end"
                        fill="var(--muted)"
                        fontSize="8.5"
                        fontFamily="var(--font-mono)"
                      >
                        {Math.round(a * 100)}%
                      </text>
                    </g>
                  ))}
                  {[12, 9, 6, 3, 0].map((rt) => (
                    <text
                      key={rt}
                      x={sx(rt)}
                      y={P.top + ph + 13}
                      textAnchor="middle"
                      fill="var(--muted)"
                      fontSize="8.5"
                      fontFamily="var(--font-mono)"
                    >
                      {rt}s
                    </text>
                  ))}
                  <text
                    x={P.left + pw / 2}
                    y={195}
                    textAnchor="middle"
                    fill="var(--muted)"
                    fontSize="8.5"
                    fontFamily="var(--font-sans)"
                  >
                    Median RT (faster →)
                  </text>

                  {scatterPoints.length === 0 ? (
                    <text
                      x={P.left + pw / 2}
                      y={P.top + ph / 2}
                      textAnchor="middle"
                      fill="var(--muted)"
                      fontSize="10"
                    >
                      Complete trials to populate fluency map
                    </text>
                  ) : (
                    scatterPoints.map((pt) => (
                      <g key={pt.id}>
                        <circle
                          cx={sx(pt.medRt)}
                          cy={sy(pt.acc)}
                          r={pt.retired ? 5.5 : 4.2}
                          fill={MODE_COLORS[pt.mode]}
                          stroke={pt.retired ? 'var(--ink)' : 'var(--surface)'}
                          strokeWidth={pt.retired ? 1.5 : 1}
                          opacity={0.9}
                        />
                        <title>
                          {pt.label}: {Math.round(pt.acc * 100)}% acc, {pt.medRt.toFixed(1)}s med RT ({pt.count} trials)
                        </title>
                      </g>
                    ))
                  )}
                </>
              )
            })()}
          </svg>
        </div>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px 12px',
            marginTop: 8,
            fontSize: '0.7rem',
            fontFamily: 'var(--font-mono)',
            color: 'var(--muted)',
          }}
        >
          {ALL_MODE_IDS.map((m) => (
            <span key={m} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span
                style={{
                  inlineSize: 8,
                  blockSize: 8,
                  borderRadius: '50%',
                  background: MODE_COLORS[m],
                }}
              />
              {MODE_CATALOG[m].shortTag}
            </span>
          ))}
        </div>
      </section>

      {/* Confusion Matrix (Categorical Modes 1, 3, 5) */}
      <section className="surface-card" aria-label="Confusion matrix">
        <div className="section-label">
          <span>Confusion Matrix</span>
          <span className="mono">{confusionData.modeTrialCount} trials</span>
        </div>
        <div className="segmented" style={{ marginBottom: 10 }}>
          {CATEGORICAL_MODES.map((m) => (
            <button
              key={m}
              type="button"
              className="seg-btn"
              aria-pressed={cmMode === m}
              onClick={() => setCmMode(m)}
            >
              {MODE_CATALOG[m].shortTag}
            </button>
          ))}
        </div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Mode confusion matrix">
          <table className="confusion-table">
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>True\Pick</th>
                {confusionData.cats.map((c) => (
                  <th key={c.id} title={c.label}>
                    {c.shortLabel.replace(/[^A-Za-z]/g, '').slice(0, 4)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {confusionData.cats.map((rowCat, r) => (
                <tr key={rowCat.id}>
                  <th style={{ textAlign: 'left' }} title={rowCat.label}>
                    {rowCat.shortLabel.slice(0, 8)}
                  </th>
                  {confusionData.grid[r]!.map((count, c) => {
                    const isDiag = r === c
                    const bg =
                      count === 0
                        ? 'transparent'
                        : isDiag
                          ? 'var(--oi-teal-soft)'
                          : 'var(--oi-vermilion-soft)'
                    return (
                      <td
                        key={c}
                        style={{
                          background: bg,
                          fontWeight: count > 0 ? 700 : 400,
                          color: count === 0 ? 'var(--muted)' : 'var(--ink)',
                        }}
                      >
                        {count}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Fast Bayes Calibration Plot */}
      <section className="surface-card" aria-label="Bayesian calibration">
        <div className="section-label">
          <span>Bayes Calibration (Log-Odds)</span>
          <span className="mono">
            {bayesStats.meanBrier !== null
              ? `Brier ${bayesStats.meanBrier.toFixed(3)}`
              : 'No Bayes trials'}
          </span>
        </div>
        <div className="analytics-svg-box">
          <svg viewBox="0 0 340 165" role="img" aria-label="Predicted vs true log-odds calibration">
            {(() => {
              const P = { top: 12, right: 16, bottom: 28, left: 40 }
              const pw = 340 - P.left - P.right
              const ph = 165 - P.top - P.bottom
              const sx = (l: number) => P.left + ((Math.max(-4, Math.min(4, l)) + 4) / 8) * pw
              const sy = (l: number) => P.top + ph - ((Math.max(-4, Math.min(4, l)) + 4) / 8) * ph
              return (
                <>
                  <line
                    x1={sx(-4)}
                    y1={sy(-4)}
                    x2={sx(4)}
                    y2={sy(4)}
                    stroke="var(--border-strong)"
                    strokeDasharray="4 3"
                    strokeWidth="1.2"
                  />
                  <line x1={P.left} y1={sy(0)} x2={P.left + pw} y2={sy(0)} stroke="var(--border)" />
                  <line x1={sx(0)} y1={P.top} x2={sx(0)} y2={P.top + ph} stroke="var(--border)" />
                  {[-4, 0, 4].map((v) => (
                    <g key={v}>
                      <text
                        x={v < 0 ? sx(v) + 10 : v > 0 ? sx(v) - 6 : sx(v)}
                        y={P.top + ph + 14}
                        textAnchor="middle"
                        fill="var(--muted)"
                        fontSize="8.5"
                        fontFamily="var(--font-mono)"
                      >
                        {v === 0 ? '50%' : v < 0 ? '2%' : '98%'}
                      </text>
                      <text
                        x={P.left - 6}
                        y={v < 0 ? sy(v) - 1 : sy(v) + 3}
                        textAnchor="end"
                        fill="var(--muted)"
                        fontSize="8.5"
                        fontFamily="var(--font-mono)"
                      >
                        {v === 0 ? '50%' : v < 0 ? '2%' : '98%'}
                      </text>
                    </g>
                  ))}
                  {bayesStats.bins.length === 0 ? (
                    <text x={P.left + pw / 2} y={P.top + ph / 2} textAnchor="middle" fill="var(--muted)" fontSize="10">
                      Complete Fast Bayes trials to plot calibration
                    </text>
                  ) : (
                    <>
                      <polyline
                        fill="none"
                        stroke="var(--oi-vermilion)"
                        strokeWidth="2"
                        points={bayesStats.bins
                          .map((b) => `${sx(b.predLogit).toFixed(1)},${sy(b.trueLogit).toFixed(1)}`)
                          .join(' ')}
                      />
                      {bayesStats.bins.map((b, i) => (
                        <circle
                          key={i}
                          cx={sx(b.predLogit)}
                          cy={sy(b.trueLogit)}
                          r={Math.min(7, 3 + b.n * 0.5)}
                          fill="var(--oi-vermilion)"
                        />
                      ))}
                    </>
                  )}
                </>
              )
            })()}
          </svg>
        </div>
      </section>

      {/* Mastery State Ledger */}
      <section className="surface-card" aria-label="Category mastery ledger">
        <div className="section-label">
          <span>Category Mastery Ledger</span>
          <span className="mono">{categories.length} units</span>
        </div>
        <div className="delta-list">
          {categories.map((c) => {
            const meta = MODE_CATALOG[c.mode].categories.find((x) => x.id === c.id)
            const interval = STABILITY_INTERVAL_DAYS[Math.min(c.stabilityStep, 4)]
            return (
              <div key={c.id} className="delta-row">
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.82rem' }}>{meta?.label ?? c.category}</div>
                  <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--muted)' }}>
                    {MODE_CATALOG[c.mode].shortTag} · θ {c.theta.toFixed(2)}
                    {c.status === 'retired' ? ` · review ${interval}d` : ''}
                  </div>
                </div>
                <span
                  className={`tag-pill ${
                    c.status === 'retired' ? 'is-good' : c.reactivatedFromDecay ? 'is-warn' : ''
                  }`}
                >
                  {c.status === 'retired'
                    ? 'FLUENT'
                    : c.reactivatedFromDecay
                      ? 'DUE'
                      : c.status.toUpperCase()}
                </span>
              </div>
            )
          })}
        </div>
      </section>

      {/* Local Data Controls */}
      <section className="surface-card" aria-label="Data backup and reset">
        <div className="section-label">
          <span>Local-First Data (IndexedDB)</span>
        </div>
        {statusMsg && (
          <p
            className="mono"
            style={{
              fontSize: '0.76rem',
              color: 'var(--oi-teal)',
              marginBottom: 10,
            }}
          >
            {statusMsg}
          </p>
        )}
        <div className="cta-stack">
          <div className="cta-row">
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => {
                void onExportJson().then(() => setStatusMsg('Exported JSON backup.'))
              }}
            >
              Export JSON
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-compact"
              onClick={() => fileInputRef.current?.click()}
            >
              Import JSON
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={handleImportChange}
          />
          <button
            type="button"
            className="btn btn-danger btn-compact"
            onClick={() => resetDialogRef.current?.showModal()}
          >
            Reset All Progress
          </button>
        </div>
      </section>

      {/* Native <dialog> confirmation modal (Modern Web Guidance compliant) */}
      <dialog
        ref={resetDialogRef}
        className="app-dialog"
        aria-labelledby="reset-dialog-title"
      >
        <h1 id="reset-dialog-title" className="dialog-title">
          Reset all training progress?
        </h1>
        <p className="dialog-body">
          This clears all IndexedDB trial history, mastery tiers, and saved sessions on this device.
          Export a JSON backup first if you want to preserve your history.
        </p>
        <form method="dialog" className="dialog-actions">
          <button type="submit" value="cancel" className="btn btn-secondary btn-compact" autoFocus>
            Cancel
          </button>
          <button type="submit" value="confirm-reset" className="btn btn-danger btn-compact">
            Reset Data
          </button>
        </form>
      </dialog>
    </main>
  )
}
