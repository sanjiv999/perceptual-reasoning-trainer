import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  recordTrialOutcome,
  selectNextCategory,
} from './engine/artsScheduler'
import { makeRuntimeSeed, SeededRng } from './engine/prng'
import {
  MODE_CATALOG,
  SPRINT_DURATION_MS,
  type ActiveSessionState,
  type CategoryState,
  type FramingMode,
  type ModeId,
  type SessionFormat,
  type ThemeMode,
  type TrialRecord,
  type UserSettings,
} from './engine/types'
import { resolveFraming } from './modes/registry'
import {
  exportProgressJson,
  getDefaultSettings,
  importProgressJson,
  loadInitialAppData,
  resetAllProgress,
  saveActiveSession,
  saveCategories,
  saveSettings,
  saveTrialRecord,
} from './storage/db'
import { AnalyticsView } from './ui/AnalyticsView'
import { HomeView } from './ui/HomeView'
import { SprintShell } from './ui/SprintShell'
import { SummaryView } from './ui/SummaryView'

type AppScreen = 'home' | 'sprint' | 'summary' | 'analytics'

function applyThemeToDocument(theme: ThemeMode) {
  document.documentElement.dataset.theme = theme
  const meta = document.getElementById('theme-color-meta') as HTMLMetaElement | null
  if (meta) {
    meta.content = theme === 'amber' ? '#120D08' : theme === 'dark' ? '#121212' : '#F8F8F6'
  }
}

function buildPendingTrial(
  categories: readonly CategoryState[],
  enabledModes: readonly ModeId[],
  framing: FramingMode,
): NonNullable<ActiveSessionState['pendingTrial']> {
  const seed = makeRuntimeSeed()
  const rng = new SeededRng(seed)
  const selection = selectNextCategory(categories, enabledModes, rng)
  const trialSeed = makeRuntimeSeed()
  return {
    mode: selection.category.mode,
    category: selection.category.category,
    seed: trialSeed,
    theta: selection.category.theta,
    framing: resolveFraming(framing, trialSeed),
    isFalseAlarmProbe: selection.isFalseAlarmProbe,
  }
}

export default function App() {
  const [loaded, setLoaded] = useState(false)
  const [screen, setScreen] = useState<AppScreen>('home')
  const [categories, setCategories] = useState<CategoryState[]>([])
  const [trials, setTrials] = useState<TrialRecord[]>([])
  const [settings, setSettings] = useState<UserSettings>(getDefaultSettings)
  const [activeSession, setActiveSession] = useState<ActiveSessionState | null>(null)
  const [completedSession, setCompletedSession] = useState<ActiveSessionState | null>(null)
  const [reactivatedCount, setReactivatedCount] = useState(0)

  const hydrateFromDb = useCallback(async () => {
    const data = await loadInitialAppData(Date.now())
    setCategories(data.categories)
    setTrials(data.trials)
    setSettings(data.settings)
    setActiveSession(data.activeSession)
    setReactivatedCount(data.reactivatedIds.length)
    applyThemeToDocument(data.settings.theme)
    setLoaded(true)
  }, [])

  useEffect(() => {
    void hydrateFromDb()
  }, [hydrateFromDb])

  const updateSettings = useCallback((updater: (prev: UserSettings) => UserSettings) => {
    setSettings((prev) => {
      const next = updater(prev)
      applyThemeToDocument(next.theme)
      void saveSettings(next)
      return next
    })
  }, [])

  const handleToggleMode = useCallback(
    (modeId: ModeId) => {
      updateSettings((prev) => {
        const exists = prev.enabledModes.includes(modeId)
        if (exists && prev.enabledModes.length <= 1) {
          return prev // always keep at least one mode enabled
        }
        const nextModes = exists
          ? prev.enabledModes.filter((m) => m !== modeId)
          : [...prev.enabledModes, modeId]
        return { ...prev, enabledModes: nextModes }
      })
    },
    [updateSettings],
  )

  const handleStartSession = useCallback(
    (format: SessionFormat) => {
      if (settings.enabledModes.length === 0 || categories.length === 0) return
      const now = Date.now()
      const pendingTrial = buildPendingTrial(categories, settings.enabledModes, settings.framing)
      const session: ActiveSessionState = {
        sessionId: `sess_${now}_${makeRuntimeSeed()}`,
        format,
        enabledModes: [...settings.enabledModes],
        framing: settings.framing,
        startedAt: now,
        updatedAt: now,
        elapsedActiveMs: 0,
        durationMs: format === 'fluency_drill' ? null : SPRINT_DURATION_MS,
        trialCount: 0,
        correctCount: 0,
        fluentCount: 0,
        trialIds: [],
        categoryDeltas: {},
        pendingTrial,
      }
      setActiveSession(session)
      void saveActiveSession(session)
      updateSettings((prev) => ({ ...prev, lastSessionFormat: format }))
      setScreen('sprint')
    },
    [categories, settings.enabledModes, settings.framing, updateSettings],
  )

  const handleResumeSession = useCallback(() => {
    if (!activeSession) return
    if (!activeSession.pendingTrial) {
      const pendingTrial = buildPendingTrial(
        categories,
        activeSession.enabledModes,
        activeSession.framing,
      )
      const patched = { ...activeSession, pendingTrial, updatedAt: Date.now() }
      setActiveSession(patched)
      void saveActiveSession(patched)
    }
    setScreen('sprint')
  }, [activeSession, categories])

  const handleDiscardSession = useCallback(() => {
    setActiveSession(null)
    void saveActiveSession(null)
  }, [])

  const handleRecordTrial = useCallback(
    (
      trial: TrialRecord,
      userResponseCategory: string | undefined,
      nextElapsedMs: number,
    ) => {
      if (!activeSession) return

      const catId = `${trial.mode}:${trial.category}`
      const beforeCat = categories.find((c) => c.id === catId)
      const rng = new SeededRng(makeRuntimeSeed())

      const outcome = recordTrialOutcome(
        categories,
        {
          categoryId: catId,
          correct: trial.correct,
          rtSec: trial.rtMs / 1000,
          timedOut: trial.timedOut,
          userResponseCategory,
          isFalseAlarmProbe: Boolean(trial.isFalseAlarmProbe),
          nowMs: trial.timestamp,
        },
        rng,
      )

      const afterCat = outcome.states.find((c) => c.id === catId)
      const isFluent =
        trial.correct &&
        !trial.timedOut &&
        trial.rtMs / 1000 <= MODE_CATALOG[trial.mode].fluentThresholdSec

      const prevDelta = activeSession.categoryDeltas[catId]
      const nextDeltas = {
        ...activeSession.categoryDeltas,
        ...(beforeCat && afterCat
          ? {
              [catId]: {
                startTheta: prevDelta ? prevDelta.startTheta : beforeCat.theta,
                endTheta: afterCat.theta,
                startStatus: prevDelta ? prevDelta.startStatus : beforeCat.status,
                endStatus: afterCat.status,
              },
            }
          : {}),
      }

      const sprintFinished =
        activeSession.durationMs !== null && nextElapsedMs >= activeSession.durationMs

      const nextPending = sprintFinished
        ? undefined
        : buildPendingTrial(outcome.states, activeSession.enabledModes, activeSession.framing)

      const updatedSession: ActiveSessionState = {
        ...activeSession,
        updatedAt: Date.now(),
        elapsedActiveMs: nextElapsedMs,
        trialCount: activeSession.trialCount + 1,
        correctCount: activeSession.correctCount + (trial.correct && !trial.timedOut ? 1 : 0),
        fluentCount: activeSession.fluentCount + (isFluent ? 1 : 0),
        trialIds: [...activeSession.trialIds, trial.id],
        categoryDeltas: nextDeltas,
        pendingTrial: nextPending,
      }

      setCategories(outcome.states)
      setTrials((prev) => [...prev, trial])
      void saveCategories(outcome.states)
      void saveTrialRecord(trial)

      if (sprintFinished) {
        setCompletedSession(updatedSession)
        setActiveSession(null)
        void saveActiveSession(null)
        setScreen('summary')
      } else {
        setActiveSession(updatedSession)
        void saveActiveSession(updatedSession)
      }
    },
    [activeSession, categories],
  )

  const handlePauseAndExit = useCallback(
    (elapsedActiveMs: number) => {
      if (!activeSession) {
        setScreen('home')
        return
      }
      const saved: ActiveSessionState = {
        ...activeSession,
        elapsedActiveMs,
        updatedAt: Date.now(),
      }
      setActiveSession(saved)
      void saveActiveSession(saved)
      setScreen('home')
    },
    [activeSession],
  )

  const handleFinishSession = useCallback(
    (elapsedActiveMs: number) => {
      if (!activeSession) {
        setScreen('home')
        return
      }
      const finalSess: ActiveSessionState = {
        ...activeSession,
        elapsedActiveMs,
        updatedAt: Date.now(),
        pendingTrial: undefined,
      }
      setActiveSession(null)
      void saveActiveSession(null)
      if (finalSess.trialCount === 0) {
        setScreen('home')
        return
      }
      setCompletedSession(finalSess)
      setScreen('summary')
    },
    [activeSession],
  )

  const completedSessionTrials = useMemo(() => {
    if (!completedSession) return []
    const idSet = new Set(completedSession.trialIds)
    return trials.filter((t) => idSet.has(t.id))
  }, [completedSession, trials])

  const handleExportJson = useCallback(async () => {
    const json = await exportProgressJson()
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `palm-trainer-backup-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }, [])

  const handleImportJson = useCallback(
    async (file: File) => {
      const text = await file.text()
      const res = await importProgressJson(text)
      await hydrateFromDb()
      return `Imported ${res.trialsCount} trials across ${res.categoriesCount} categories.`
    },
    [hydrateFromDb],
  )

  const handleResetProgress = useCallback(async () => {
    await resetAllProgress()
    await hydrateFromDb()
  }, [hydrateFromDb])

  if (!loaded) {
    return (
      <main className="app-page" style={{ justifyContent: 'center', alignItems: 'center' }}>
        <span className="mono" style={{ color: 'var(--muted)' }}>
          Loading local state…
        </span>
      </main>
    )
  }

  if (screen === 'sprint' && activeSession && activeSession.pendingTrial) {
    const p = activeSession.pendingTrial
    return (
      <SprintShell
        key={`${activeSession.sessionId}:${p.mode}:${p.category}:${p.seed}`}
        session={activeSession}
        onRecordTrial={handleRecordTrial}
        onPauseAndExit={handlePauseAndExit}
        onFinishSession={handleFinishSession}
      />
    )
  }

  if (screen === 'summary' && completedSession) {
    return (
      <SummaryView
        session={completedSession}
        sessionTrials={completedSessionTrials}
        onDone={() => {
          setCompletedSession(null)
          setScreen('home')
        }}
        onStartAnother={() => {
          const fmt = completedSession.format
          setCompletedSession(null)
          handleStartSession(fmt)
        }}
      />
    )
  }

  if (screen === 'analytics') {
    return (
      <AnalyticsView
        categories={categories}
        trials={trials}
        settings={settings}
        onChangeTheme={(theme) => updateSettings((p) => ({ ...p, theme }))}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
        onResetProgress={handleResetProgress}
        onBack={() => setScreen('home')}
      />
    )
  }

  return (
    <HomeView
      categories={categories}
      totalTrials={trials.length}
      settings={settings}
      activeSession={activeSession}
      reactivatedCount={reactivatedCount}
      onToggleMode={handleToggleMode}
      onChangeFraming={(framing) => updateSettings((p) => ({ ...p, framing }))}
      onStartSession={handleStartSession}
      onResumeSession={handleResumeSession}
      onDiscardSession={handleDiscardSession}
      onOpenAnalytics={() => setScreen('analytics')}
    />
  )
}
