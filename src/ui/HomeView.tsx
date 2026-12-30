import {
  ALL_MODE_IDS,
  MODE_CATALOG,
  type ActiveSessionState,
  type CategoryState,
  type FramingMode,
  type ModeId,
  type SessionFormat,
  type UserSettings,
} from '../engine/types'

interface HomeViewProps {
  categories: CategoryState[]
  totalTrials: number
  settings: UserSettings
  activeSession: ActiveSessionState | null
  reactivatedCount: number
  onToggleMode: (mode: ModeId) => void
  onChangeFraming: (framing: FramingMode) => void
  onStartSession: (format: SessionFormat) => void
  onResumeSession: () => void
  onDiscardSession: () => void
  onOpenAnalytics: () => void
}

function formatRemaining(session: ActiveSessionState): string {
  if (session.durationMs === null) return 'Untimed'
  const remMs = Math.max(0, session.durationMs - session.elapsedActiveMs)
  const totalSec = Math.ceil(remMs / 1000)
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${m}:${String(s).padStart(2, '0')} left`
}

export function HomeView({
  categories,
  totalTrials,
  settings,
  activeSession,
  reactivatedCount,
  onToggleMode,
  onChangeFraming,
  onStartSession,
  onResumeSession,
  onDiscardSession,
  onOpenAnalytics,
}: HomeViewProps) {
  const enabledSet = new Set(settings.enabledModes)

  const dueCount = categories.filter((c) => c.status === 'active' && c.reactivatedFromDecay).length
  const activeCount = categories.filter((c) => c.status === 'active' && !c.reactivatedFromDecay).length
  const fluentCount = categories.filter((c) => c.status === 'retired').length
  const unseenCount = categories.filter((c) => c.status === 'unseen').length

  const sprintFormat: SessionFormat =
    settings.enabledModes.length === 1 ? 'single_sprint' : 'mixed_sprint'
  const sprintLabel =
    settings.enabledModes.length === 1
      ? `Start 3-Min ${MODE_CATALOG[settings.enabledModes[0]!]!.shortTag} Sprint`
      : 'Start 3-Min Mixed Sprint'

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true)

  return (
    <main className="app-page">
      <header className="page-header">
        <div className="brand-title">
          <h1>PALM Reasoning</h1>
          <span className="brand-subtitle">Adaptive Perceptual Trainer</span>
        </div>
        <button
          type="button"
          className="btn btn-compact btn-secondary"
          onClick={onOpenAnalytics}
          aria-label="Open Analytics and Settings"
        >
          Analytics
          {totalTrials > 0 && <span className="mono" style={{ opacity: 0.75 }}>({totalTrials})</span>}
        </button>
      </header>

      {/* Instant Mid-Session Resume Card */}
      {activeSession && (
        <section className="resume-card" aria-label="Resume interrupted session">
          <div className="resume-row">
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>Continue Last Session</div>
              <div className="resume-meta">
                {activeSession.trialCount} trial{activeSession.trialCount === 1 ? '' : 's'} ·{' '}
                {formatRemaining(activeSession)} · {activeSession.enabledModes.length} mode
                {activeSession.enabledModes.length === 1 ? '' : 's'}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-compact"
              onClick={onDiscardSession}
              aria-label="Discard paused session"
            >
              Clear
            </button>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={onResumeSession}
            style={{ width: '100%' }}
          >
            Resume Where I Left Off
          </button>
        </section>
      )}

      {/* Mastery Readiness Strip */}
      <section className="surface-card" aria-label="Mastery readiness overview">
        <div className="section-label">
          <span>Readiness Queue</span>
          {reactivatedCount > 0 && (
            <span style={{ color: 'var(--oi-amber)' }}>
              {reactivatedCount} returned for review
            </span>
          )}
        </div>
        <div className="readiness-grid">
          <div className="stat-cell">
            <span className="stat-value" style={{ color: dueCount > 0 ? 'var(--oi-amber)' : 'var(--ink)' }}>
              {dueCount}
            </span>
            <span className="stat-label">Due</span>
          </div>
          <div className="stat-cell">
            <span className="stat-value" style={{ color: 'var(--oi-blue)' }}>
              {activeCount}
            </span>
            <span className="stat-label">Active</span>
          </div>
          <div className="stat-cell">
            <span className="stat-value" style={{ color: 'var(--oi-teal)' }}>
              {fluentCount}
            </span>
            <span className="stat-label">Fluent</span>
          </div>
          <div className="stat-cell">
            <span className="stat-value" style={{ color: 'var(--muted)' }}>
              {unseenCount}
            </span>
            <span className="stat-label">Unseen</span>
          </div>
        </div>
      </section>

      {/* Primary Launch Controls */}
      <section className="cta-stack" aria-label="Start training session">
        <button
          type="button"
          className="btn btn-primary"
          disabled={settings.enabledModes.length === 0}
          onClick={() => onStartSession(sprintFormat)}
        >
          {sprintLabel}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={settings.enabledModes.length === 0}
          onClick={() => onStartSession('fluency_drill')}
        >
          Untimed Fluency Drill
        </button>
      </section>

      {/* Framing Switcher (Clinical/Safety vs Mixed vs Abstract) */}
      <section className="surface-card" aria-label="Stimulus framing">
        <div className="section-label">
          <span>Domain Framing</span>
          <span className="mono">{settings.framing}</span>
        </div>
        <div className="segmented" role="group" aria-label="Select stimulus framing">
          {(
            [
              ['mixed', 'Mixed'],
              ['clinical', 'Clinical & Safety'],
              ['abstract', 'Abstract'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              className="seg-btn"
              aria-pressed={settings.framing === val}
              onClick={() => onChangeFraming(val)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Mode Toggles */}
      <section className="surface-card" aria-label="Training modes">
        <div className="section-label">
          <span>Enabled Modes</span>
          <span className="mono">
            {settings.enabledModes.length} / {ALL_MODE_IDS.length}
          </span>
        </div>
        <div className="mode-list">
          {ALL_MODE_IDS.map((modeId) => {
            const meta = MODE_CATALOG[modeId]
            const modeCats = categories.filter((c) => c.mode === modeId)
            const modeFluent = modeCats.filter((c) => c.status === 'retired').length
            const enabled = enabledSet.has(modeId)
            return (
              <button
                key={modeId}
                type="button"
                className="mode-pill"
                aria-pressed={enabled}
                onClick={() => onToggleMode(modeId)}
              >
                <div className="mode-pill-info">
                  <span className="mode-pill-name">{meta.name}</span>
                  <span className="mode-pill-desc">{meta.description}</span>
                </div>
                <div className="mode-pill-right">
                  <span className="mode-pill-badge">
                    {modeFluent}/{modeCats.length}
                  </span>
                  <span className="mode-check" aria-hidden="true">
                    {enabled ? '✓' : ''}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {!isStandalone && (
        <footer
          style={{
            textAlign: 'center',
            fontSize: '0.74rem',
            color: 'var(--muted)',
            paddingTop: 2,
          }}
        >
          iPhone tip: tap Share → Add to Home Screen for full-screen offline play.
        </footer>
      )}
    </main>
  )
}
