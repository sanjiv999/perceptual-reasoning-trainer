import { useMemo, useState } from 'react'
import { computeMedian } from '../engine/artsScheduler'
import {
  getCategoryMeta,
  MODE_CATALOG,
  type ActiveSessionState,
  type TrialRecord,
} from '../engine/types'
import { generateTrial } from '../modes/registry'
import { SignalNullView } from '../modes/signalNull/SignalNullView'
import { MultiRepView } from '../modes/multiRep/MultiRepView'
import { CausalTrapView } from '../modes/causalTrap/CausalTrapView'
import { FastBayesView } from '../modes/fastBayes/FastBayesView'
import { StudyBiasView } from '../modes/studyBias/StudyBiasView'
import { formatProbPct } from '../modes/fastBayes/logOddsScale'

interface SummaryViewProps {
  session: ActiveSessionState
  sessionTrials: TrialRecord[]
  onDone: () => void
  onStartAnother: () => void
}

export function SummaryView({
  session,
  sessionTrials,
  onDone,
  onStartAnother,
}: SummaryViewProps) {
  const [reviewIdx, setReviewIdx] = useState<number | null>(null)

  const missedTrials = useMemo(
    () => sessionTrials.filter((t) => !t.correct || t.timedOut),
    [sessionTrials],
  )

  const total = sessionTrials.length
  const correctCount = sessionTrials.filter((t) => t.correct && !t.timedOut).length
  const accuracyPct = total > 0 ? Math.round((correctCount / total) * 100) : 0
  const medianRtSec =
    total > 0 ? computeMedian(sessionTrials.map((t) => t.rtMs / 1000)) : 0
  const fluentCount = sessionTrials.filter(
    (t) => t.correct && !t.timedOut && t.rtMs / 1000 <= MODE_CATALOG[t.mode].fluentThresholdSec,
  ).length
  const fluentPct = total > 0 ? Math.round((fluentCount / total) * 100) : 0

  const changedDeltas = Object.entries(session.categoryDeltas).filter(
    ([, d]) => Math.abs(d.endTheta - d.startTheta) > 0.001 || d.endStatus !== d.startStatus,
  )

  // Exact Missed Trial Replay Mode
  if (reviewIdx !== null && missedTrials[reviewIdx]) {
    const rec = missedTrials[reviewIdx]!
    const replayed = generateTrial(rec.mode, rec.category, rec.theta, rec.seed, rec.framing)
    const modeMeta = MODE_CATALOG[rec.mode]
    const catMeta = getCategoryMeta(`${rec.mode}:${rec.category}`)
    const pickedMeta =
      typeof rec.userResponse === 'string'
        ? getCategoryMeta(`${rec.mode}:${rec.userResponse}`)
        : undefined

    return (
      <main className="app-page">
        <header className="page-header">
          <div className="brand-title">
            <h1>
              Missed Review ({reviewIdx + 1}/{missedTrials.length})
            </h1>
            <span className="brand-subtitle">
              {modeMeta.shortTag} · Seed #{rec.seed}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-compact btn-secondary"
            onClick={() => setReviewIdx(null)}
          >
            Summary
          </button>
        </header>

        <section className="surface-card" style={{ padding: 10 }}>
          <div style={{ minHeight: 240, display: 'flex', flexDirection: 'column' }}>
            {replayed.mode === 'signal_null' && (
              <SignalNullView trial={replayed} showOverlay={true} />
            )}
            {replayed.mode === 'multi_rep' && (
              <div style={{ height: 260 }}>
                <MultiRepView
                  trial={replayed}
                  showOverlay={true}
                  selectedTile={typeof rec.userResponse === 'number' ? rec.userResponse : null}
                  onSelectTile={() => {}}
                  disabled={true}
                />
              </div>
            )}
            {replayed.mode === 'causal_trap' && (
              <CausalTrapView trial={replayed} showOverlay={true} />
            )}
            {replayed.mode === 'fast_bayes' && (
              <FastBayesView
                trial={replayed}
                showOverlay={true}
                userProb={typeof rec.userResponse === 'number' ? rec.userResponse : null}
              />
            )}
            {replayed.mode === 'study_bias' && (
              <StudyBiasView trial={replayed} showOverlay={true} />
            )}
          </div>
        </section>

        <section className="surface-card">
          <div className="section-label">
            <span>Audit Explanation</span>
            <span className="mono">{(rec.rtMs / 1000).toFixed(1)}s</span>
          </div>
          <p style={{ fontWeight: 600, marginBottom: 8 }}>{replayed.explanation}</p>
          <div className="delta-row">
            <span style={{ color: 'var(--muted)' }}>Your answer</span>
            <span className="mono" style={{ color: 'var(--danger)', fontWeight: 700 }}>
              {rec.timedOut
                ? 'Timed Out'
                : rec.mode === 'fast_bayes' && typeof rec.userResponse === 'number'
                  ? formatProbPct(rec.userResponse)
                  : rec.mode === 'multi_rep' && typeof rec.userResponse === 'number'
                    ? `Tile ${['A', 'B', 'C', 'D'][rec.userResponse]}`
                    : pickedMeta?.label ?? String(rec.userResponse)}
            </span>
          </div>
          <div className="delta-row" style={{ marginTop: 6 }}>
            <span style={{ color: 'var(--muted)' }}>Ground truth</span>
            <span className="mono" style={{ color: 'var(--success)', fontWeight: 700 }}>
              {rec.mode === 'fast_bayes' && typeof rec.groundTruth === 'number'
                ? formatProbPct(rec.groundTruth)
                : rec.mode === 'multi_rep' && typeof rec.groundTruth === 'number'
                  ? `Tile ${['A', 'B', 'C', 'D'][rec.groundTruth]}`
                  : catMeta?.label ?? String(rec.groundTruth)}
            </span>
          </div>
        </section>

        <div className="cta-row">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={reviewIdx === 0}
            onClick={() => setReviewIdx((i) => (i !== null ? Math.max(0, i - 1) : 0))}
          >
            Previous
          </button>
          {reviewIdx < missedTrials.length - 1 ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setReviewIdx((i) => (i !== null ? i + 1 : 0))}
            >
              Next Missed
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => setReviewIdx(null)}>
              Finish Review
            </button>
          )}
        </div>
      </main>
    )
  }

  return (
    <main className="app-page">
      <header className="page-header">
        <div className="brand-title">
          <h1>Session Summary</h1>
          <span className="brand-subtitle">
            {session.format === 'fluency_drill' ? 'Untimed Fluency Drill' : '3-Minute Sprint'}
          </span>
        </div>
      </header>

      <section className="surface-card" aria-label="Session metrics">
        <div className="section-label">
          <span>Performance Snapshot</span>
        </div>
        <div className="readiness-grid">
          <div className="stat-cell">
            <span className="stat-value">{total}</span>
            <span className="stat-label">Trials</span>
          </div>
          <div className="stat-cell">
            <span className="stat-value" style={{ color: 'var(--oi-blue)' }}>
              {accuracyPct}%
            </span>
            <span className="stat-label">Accuracy</span>
          </div>
          <div className="stat-cell">
            <span className="stat-value">{total > 0 ? `${medianRtSec.toFixed(1)}s` : '—'}</span>
            <span className="stat-label">Med RT</span>
          </div>
          <div className="stat-cell">
            <span className="stat-value" style={{ color: 'var(--oi-teal)' }}>
              {fluentPct}%
            </span>
            <span className="stat-label">Fluent</span>
          </div>
        </div>
      </section>

      <section className="surface-card" aria-label="Category progression changes">
        <div className="section-label">
          <span>Difficulty & Mastery Shifts</span>
          <span className="mono">{changedDeltas.length}</span>
        </div>
        {changedDeltas.length === 0 ? (
          <p style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
            No difficulty tier or retirement transitions in this session.
          </p>
        ) : (
          <div className="delta-list">
            {changedDeltas.map(([catId, d]) => {
              const meta = getCategoryMeta(catId)
              const delta = d.endTheta - d.startTheta
              const retired = d.endStatus === 'retired' && d.startStatus !== 'retired'
              return (
                <div key={catId} className="delta-row">
                  <div>
                    <div style={{ fontWeight: 600 }}>{meta?.label ?? catId}</div>
                    <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--muted)' }}>
                      θ {d.startTheta.toFixed(2)} → {d.endTheta.toFixed(2)}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {retired && <span className="tag-pill is-good">FLUENT</span>}
                    {Math.abs(delta) > 0.001 && (
                      <span className={`tag-pill ${delta > 0 ? 'is-good' : 'is-warn'}`}>
                        {delta > 0 ? '+' : ''}
                        {delta.toFixed(2)}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="cta-stack">
        {missedTrials.length > 0 && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setReviewIdx(0)}
          >
            Review Missed Trials ({missedTrials.length})
          </button>
        )}
        <div className="cta-row">
          <button type="button" className="btn btn-secondary" onClick={onStartAnother}>
            New Session
          </button>
          <button
            type="button"
            className={missedTrials.length === 0 ? 'btn btn-primary' : 'btn btn-secondary'}
            onClick={onDone}
          >
            Done
          </button>
        </div>
      </section>
    </main>
  )
}
