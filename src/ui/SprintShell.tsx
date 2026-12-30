import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  MODE_CATALOG,
  type ActiveSessionState,
  type ModeId,
  type TrialRecord,
} from '../engine/types'
import { generateTrial, type AnyTrialSpec } from '../modes/registry'
import { SignalNullView } from '../modes/signalNull/SignalNullView'
import { MultiRepView } from '../modes/multiRep/MultiRepView'
import { CausalTrapView } from '../modes/causalTrap/CausalTrapView'
import { FastBayesView } from '../modes/fastBayes/FastBayesView'
import { StudyBiasView } from '../modes/studyBias/StudyBiasView'
import {
  formatProbPct,
  probToSlider,
  scoreBayesEstimate,
  SLIDER_MAX,
  SLIDER_MIN,
  sliderToProb,
} from '../modes/fastBayes/logOddsScale'

interface SprintShellProps {
  session: ActiveSessionState
  onRecordTrial: (
    trial: TrialRecord,
    userResponseCategory: string | undefined,
    nextElapsedMs: number,
  ) => void
  onPauseAndExit: (elapsedActiveMs: number) => void
  onFinishSession: (elapsedActiveMs: number) => void
}

interface FeedbackState {
  correct: boolean
  timedOut: boolean
  userResponse: string | number
  explanation: string
  rtSec: number
  isFluent: boolean
  lockedUntilMs: number
  userProb?: number
  trueProb?: number
}

const TILE_LETTERS = ['A', 'B', 'C', 'D']

export function SprintShell({
  session,
  onRecordTrial,
  onPauseAndExit,
  onFinishSession,
}: SprintShellProps) {
  const pending = session.pendingTrial!
  const modeMeta = MODE_CATALOG[pending.mode]

  const trial: AnyTrialSpec = useMemo(
    () =>
      generateTrial(
        pending.mode,
        pending.category,
        pending.theta,
        pending.seed,
        pending.framing,
      ),
    [pending.mode, pending.category, pending.theta, pending.seed, pending.framing],
  )

  const [feedback, setFeedback] = useState<FeedbackState | null>(null)
  const [sliderPos, setSliderPos] = useState<number>(() =>
    trial.mode === 'fast_bayes' ? probToSlider(trial.payload.prior) : 500,
  )
  const [trialElapsedMs, setTrialElapsedMs] = useState<number>(0)
  const [sessionElapsedMs, setSessionElapsedMs] = useState<number>(session.elapsedActiveMs)

  const trialStartRef = useRef<number>(0)
  const tickBaseRef = useRef<number>(0)
  const elapsedAccumRef = useRef<number>(session.elapsedActiveMs)
  const sliderInputRef = useRef<HTMLInputElement | null>(null)
  const autoAdvanceTimerRef = useRef<number | null>(null)
  const submittedRef = useRef<boolean>(false)
  const pendingAdvanceRef = useRef<(() => void) | null>(null)

  // Initialize monotonic high-resolution timestamps on mount
  useEffect(() => {
    const now = performance.now()
    trialStartRef.current = now
    tickBaseRef.current = now
    elapsedAccumRef.current = session.elapsedActiveMs

    return () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current)
        autoAdvanceTimerRef.current = null
      }
    }
  }, [session.elapsedActiveMs])

  // Sync CSS custom properties for Modern Web Guidance compliant slider track fill
  useEffect(() => {
    const el = sliderInputRef.current
    if (!el) return
    el.style.setProperty('--attr-min', String(SLIDER_MIN))
    el.style.setProperty('--attr-max', String(SLIDER_MAX))
    el.style.setProperty('--control-value', String(sliderPos))
  }, [sliderPos, trial.mode])

  const getLiveSessionElapsed = useCallback(() => {
    if (feedback !== null) return elapsedAccumRef.current
    return elapsedAccumRef.current + (performance.now() - tickBaseRef.current)
  }, [feedback])

  const commitTrialAndAdvance = useCallback(
    (
      userResponse: string | number,
      correct: boolean,
      timedOut: boolean,
      rtMs: number,
      userResponseCategory?: string,
      brierScore?: number,
      logitError?: number,
    ) => {
      const totalElapsed = elapsedAccumRef.current + (performance.now() - tickBaseRef.current)
      elapsedAccumRef.current = totalElapsed
      setSessionElapsedMs(totalElapsed)

      const record: TrialRecord = {
        id: `${session.sessionId}_${Date.now()}_${pending.seed}`,
        sessionId: session.sessionId,
        timestamp: Date.now(),
        mode: pending.mode,
        category: pending.category,
        seed: pending.seed,
        theta: pending.theta,
        framing: pending.framing,
        userResponse,
        groundTruth: trial.groundTruth,
        correct,
        rtMs: Math.round(rtMs),
        timedOut,
        isFalseAlarmProbe: pending.isFalseAlarmProbe,
        ...(brierScore !== undefined ? { brierScore } : {}),
        ...(logitError !== undefined ? { logitError } : {}),
      }

      const advance = () => {
        if (autoAdvanceTimerRef.current !== null) {
          window.clearTimeout(autoAdvanceTimerRef.current)
          autoAdvanceTimerRef.current = null
        }
        pendingAdvanceRef.current = null
        onRecordTrial(record, userResponseCategory, totalElapsed)
      }

      pendingAdvanceRef.current = advance

      if (correct && !timedOut) {
        autoAdvanceTimerRef.current = window.setTimeout(() => {
          advance()
        }, 850)
      }
    },
    [onRecordTrial, pending, session.sessionId, trial.groundTruth],
  )

  const handleSubmitChoice = useCallback(
    (choice: string | number, timedOut = false) => {
      if (submittedRef.current) return
      submittedRef.current = true

      const rtMs = Math.max(50, performance.now() - trialStartRef.current)
      const rtSec = rtMs / 1000
      const isFluent = rtSec <= modeMeta.fluentThresholdSec

      if (trial.mode === 'fast_bayes') {
        const userProb = timedOut ? trial.payload.prior : sliderToProb(sliderPos)
        const scored = scoreBayesEstimate(userProb, trial.payload.truePosterior, trial.theta)
        const correct = !timedOut && scored.correct
        setFeedback({
          correct,
          timedOut,
          userResponse: userProb,
          explanation: trial.explanation,
          rtSec,
          isFluent,
          lockedUntilMs: performance.now() + (correct ? 0 : 400),
          userProb,
          trueProb: trial.payload.truePosterior,
        })
        commitTrialAndAdvance(
          userProb,
          correct,
          timedOut,
          rtMs,
          undefined,
          scored.brierScore,
          scored.logitError,
        )
        return
      }

      const correct = !timedOut && choice === trial.groundTruth
      setFeedback({
        correct,
        timedOut,
        userResponse: choice,
        explanation: trial.explanation,
        rtSec,
        isFluent,
        lockedUntilMs: performance.now() + (correct ? 0 : 400),
      })
      commitTrialAndAdvance(
        choice,
        correct,
        timedOut,
        rtMs,
        typeof choice === 'string' ? choice : undefined,
      )
    },
    [commitTrialAndAdvance, modeMeta.fluentThresholdSec, sliderPos, trial],
  )

  // Pacing timer & hard timeout + sprint expiration check
  useEffect(() => {
    if (feedback !== null) return
    const id = window.setInterval(() => {
      const now = performance.now()
      const tMs = now - trialStartRef.current
      setTrialElapsedMs(tMs)

      const liveSess = elapsedAccumRef.current + (now - tickBaseRef.current)
      setSessionElapsedMs(liveSess)

      // Hard timeout only applies during timed sprints (untimed drill records RT silently)
      if (session.durationMs !== null && tMs >= modeMeta.hardTimeoutSec * 1000) {
        handleSubmitChoice('__timeout__', true)
        return
      }

      // If 3-min sprint clock expires while between/during idle, finish once current trial resolves
      if (session.durationMs !== null && liveSess >= session.durationMs && !submittedRef.current) {
        onFinishSession(session.durationMs)
      }
    }, 80)

    return () => window.clearInterval(id)
  }, [feedback, handleSubmitChoice, modeMeta.hardTimeoutSec, onFinishSession, session.durationMs])

  // Auto-save active session on iOS Safari backgrounding / tab switch
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        const live = getLiveSessionElapsed()
        elapsedAccumRef.current = live
        tickBaseRef.current = performance.now()
        onPauseAndExit(live)
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [getLiveSessionElapsed, onPauseAndExit])

  const handleFeedbackTap = () => {
    if (!feedback || !pendingAdvanceRef.current) return
    if (performance.now() < feedback.lockedUntilMs) return
    pendingAdvanceRef.current()
  }

  const sessionPct =
    session.durationMs !== null
      ? Math.min(100, (sessionElapsedMs / session.durationMs) * 100)
      : 0

  const pacingMaxMs = modeMeta.hardTimeoutSec * 1000
  const pacingPct = Math.min(100, (trialElapsedMs / pacingMaxMs) * 100)
  const pacingClass =
    trialElapsedMs >= modeMeta.hardTimeoutSec * 820
      ? 'pacing-bar-fill is-urgent'
      : trialElapsedMs >= modeMeta.fluentThresholdSec * 1000
        ? 'pacing-bar-fill is-slow'
        : 'pacing-bar-fill'

  const renderCategoricalDock = (modeId: ModeId, gridClass: string) => {
    const cats = MODE_CATALOG[modeId].categories
    return (
      <div className={gridClass} role="group" aria-label="Classification choices">
        {cats.map((c) => {
          let cls = 'choice-btn'
          if (feedback) {
            if (c.category === trial.groundTruth) cls += ' is-correct-choice'
            else if (c.category === feedback.userResponse) cls += ' is-wrong-choice'
            else cls += ' is-dimmed'
          }
          return (
            <button
              key={c.id}
              type="button"
              className={cls}
              disabled={feedback !== null}
              onClick={() => handleSubmitChoice(c.category)}
            >
              <span>{c.shortLabel}</span>
            </button>
          )
        })}
      </div>
    )
  }

  const currentBayesProb = sliderToProb(sliderPos)

  return (
    <section
      className="sprint-shell"
      aria-label="Active training trial"
      onClick={feedback ? handleFeedbackTap : undefined}
    >
      {/* Top Bar */}
      <header className="sprint-topbar">
        <div className="clock-bars" aria-hidden="true">
          {session.durationMs !== null && (
            <div className="session-bar-track">
              <div className="session-bar-fill" style={{ width: `${sessionPct}%` }} />
            </div>
          )}
          <div className="pacing-bar-track">
            <div className={pacingClass} style={{ width: `${pacingPct}%` }} />
          </div>
        </div>

        <div className="topbar-row">
          <div className="mode-chip">
            <span className="mode-chip-dot" />
            <span>{modeMeta.shortTag}</span>
            <span style={{ opacity: 0.5 }}>·</span>
            <span style={{ opacity: 0.72 }}>{pending.framing === 'clinical' ? 'CLIN' : 'ABS'}</span>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={(e) => {
                e.stopPropagation()
                onPauseAndExit(getLiveSessionElapsed())
              }}
              aria-label="Pause and save session"
            >
              Pause
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={(e) => {
                e.stopPropagation()
                onFinishSession(getLiveSessionElapsed())
              }}
              aria-label="Finish session now"
            >
              End
            </button>
          </div>
        </div>
      </header>

      {/* Stimulus Canvas (52-58% height) */}
      <div className="stimulus-stage">
        <div
          className={`stimulus-card ${
            feedback ? (feedback.correct ? 'feedback-correct' : 'feedback-wrong') : ''
          }`}
        >
          {trial.mode === 'multi_rep' ? (
            <MultiRepView
              trial={trial}
              showOverlay={feedback !== null}
              selectedTile={typeof feedback?.userResponse === 'number' ? feedback.userResponse : null}
              onSelectTile={(idx) => handleSubmitChoice(idx)}
              disabled={feedback !== null}
            />
          ) : (
            <div className="stimulus-svg-wrap">
              {trial.mode === 'signal_null' && (
                <SignalNullView trial={trial} showOverlay={feedback !== null} />
              )}
              {trial.mode === 'causal_trap' && (
                <CausalTrapView trial={trial} showOverlay={feedback !== null} />
              )}
              {trial.mode === 'fast_bayes' && (
                <FastBayesView
                  trial={trial}
                  showOverlay={feedback !== null}
                  userProb={feedback?.userProb ?? null}
                />
              )}
              {trial.mode === 'study_bias' && (
                <StudyBiasView trial={trial} showOverlay={feedback !== null} />
              )}
            </div>
          )}
        </div>
      </div>

      {/* Reserved 1-line Feedback / Prompt Slot */}
      <div
        className={`feedback-slot ${
          !feedback ? 'is-idle' : feedback.correct ? 'is-correct' : 'is-wrong'
        }`}
        aria-live="polite"
      >
        {!feedback ? (
          <span>{trial.promptHeader}</span>
        ) : (
          <>
            <span className="feedback-verdict">
              {feedback.timedOut
                ? 'TIMEOUT'
                : feedback.correct
                  ? feedback.isFluent
                    ? 'FLUENT'
                    : 'CORRECT'
                  : 'MISSED'}
            </span>
            <span className="feedback-explain">{feedback.explanation}</span>
            <span className="feedback-tap-hint">
              {feedback.correct ? 'Next…' : 'Tap →'}
            </span>
          </>
        )}
      </div>

      {/* Response Dock (Bottom ~32-36% thumb zone) */}
      <div
        className="response-dock"
        onClick={(e) => {
          if (!feedback) e.stopPropagation()
        }}
      >
        {trial.mode === 'signal_null' && renderCategoricalDock('signal_null', 'choice-grid-6')}
        {trial.mode === 'causal_trap' && renderCategoricalDock('causal_trap', 'choice-grid-5')}
        {trial.mode === 'study_bias' && renderCategoricalDock('study_bias', 'choice-grid-5')}

        {trial.mode === 'multi_rep' && (
          <div className="choice-grid-6" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            {trial.payload.tiles.map((t) => {
              let cls = 'choice-btn'
              if (feedback) {
                if (t.isImposter) cls += ' is-correct-choice'
                else if (feedback.userResponse === t.index) cls += ' is-wrong-choice'
                else cls += ' is-dimmed'
              }
              return (
                <button
                  key={t.index}
                  type="button"
                  className={cls}
                  disabled={feedback !== null}
                  onClick={() => handleSubmitChoice(t.index)}
                >
                  <span>Tile {TILE_LETTERS[t.index]}</span>
                  <span className="choice-btn-sub">{t.badge}</span>
                </button>
              )
            })}
          </div>
        )}

        {trial.mode === 'fast_bayes' && (
          <div className="bayes-dock">
            <div className="bayes-readout-row">
              <span className="mono" style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>
                Posterior P(H | E)
              </span>
              <span className="bayes-estimate">{formatProbPct(currentBayesProb)}</span>
            </div>

            <div className="bayes-slider-wrap">
              <label htmlFor="bayes-log-odds-slider" className="sr-only">
                Estimated posterior probability
              </label>
              <input
                ref={sliderInputRef}
                id="bayes-log-odds-slider"
                type="range"
                className="log-odds-slider"
                min={SLIDER_MIN}
                max={SLIDER_MAX}
                step={1}
                value={sliderPos}
                disabled={feedback !== null}
                aria-valuetext={formatProbPct(currentBayesProb)}
                onChange={(e) => setSliderPos(Number(e.target.value))}
              />
              {feedback && feedback.trueProb !== undefined && feedback.userProb !== undefined && (
                <div className="bayes-marker-overlay" aria-hidden="true">
                  <span
                    className="bayes-marker bayes-marker-user"
                    style={{ left: `${(probToSlider(feedback.userProb) / SLIDER_MAX) * 100}%` }}
                  />
                  <span
                    className="bayes-marker bayes-marker-true"
                    style={{ left: `${(probToSlider(feedback.trueProb) / SLIDER_MAX) * 100}%` }}
                  />
                </div>
              )}
            </div>

            <div className="bayes-ticks" aria-hidden="true">
              <span>0.1%</span>
              <span>2%</span>
              <span>10%</span>
              <span>50%</span>
              <span>90%</span>
              <span>99.9%</span>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              disabled={feedback !== null}
              onClick={() => handleSubmitChoice(currentBayesProb)}
            >
              Lock {formatProbPct(currentBayesProb)}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}
