import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { applyCrossSessionDecay, createInitialCategoryStates } from '../engine/artsScheduler'
import {
  ALL_MODE_IDS,
  type ActiveSessionState,
  type CategoryState,
  type ThemeMode,
  type TrialRecord,
  type UserSettings,
} from '../engine/types'

const DB_NAME = 'palm-perceptual-trainer-v1'
const DB_VERSION = 1

interface MetaRecord {
  key: 'settings' | 'active_session'
  value: UserSettings | ActiveSessionState | null
}

interface PalmDB extends DBSchema {
  categories: {
    key: string
    value: CategoryState
    indexes: { 'by-mode': string }
  }
  trials: {
    key: string
    value: TrialRecord
    indexes: { 'by-timestamp': number; 'by-session': string; 'by-mode': string }
  }
  meta: {
    key: string
    value: MetaRecord
  }
}

let dbPromise: Promise<IDBPDatabase<PalmDB>> | null = null

export function getDefaultSettings(): UserSettings {
  let theme: ThemeMode = 'light'
  try {
    const saved = localStorage.getItem('palm_theme')
    if (saved === 'light' || saved === 'dark' || saved === 'amber') {
      theme = saved
    } else if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ) {
      theme = 'dark'
    }
  } catch {
    // ignore storage errors
  }

  return {
    id: 'user_settings',
    enabledModes: [...ALL_MODE_IDS],
    framing: 'mixed',
    theme,
    lastSessionFormat: 'mixed_sprint',
    singleModeTarget: 'signal_null',
  }
}

async function getDb(): Promise<IDBPDatabase<PalmDB>> {
  if (!dbPromise) {
    dbPromise = openDB<PalmDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('categories')) {
          const catStore = db.createObjectStore('categories', { keyPath: 'id' })
          catStore.createIndex('by-mode', 'mode')
        }
        if (!db.objectStoreNames.contains('trials')) {
          const trialStore = db.createObjectStore('trials', { keyPath: 'id' })
          trialStore.createIndex('by-timestamp', 'timestamp')
          trialStore.createIndex('by-session', 'sessionId')
          trialStore.createIndex('by-mode', 'mode')
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' })
        }
      },
    })
  }
  return dbPromise
}

export async function loadInitialAppData(nowMs = Date.now()): Promise<{
  categories: CategoryState[]
  trials: TrialRecord[]
  settings: UserSettings
  activeSession: ActiveSessionState | null
  reactivatedIds: string[]
}> {
  const db = await getDb()
  const existingCats = await db.getAll('categories')
  const defaults = createInitialCategoryStates()
  const existingMap = new Map(existingCats.map((c) => [c.id, c]))

  // Merge missing categories forward-compatibly
  const merged = defaults.map((def) => {
    const saved = existingMap.get(def.id)
    if (!saved) return def
    return {
      ...def,
      ...saved,
      noiseWindow: Array.isArray(saved.noiseWindow) ? saved.noiseWindow : [],
      recentWindow: Array.isArray(saved.recentWindow) ? saved.recentWindow : [],
      enforcedDelay: typeof saved.enforcedDelay === 'number' ? saved.enforcedDelay : 3,
      falseAlarmCountdown:
        typeof saved.falseAlarmCountdown === 'number' ? saved.falseAlarmCountdown : null,
    }
  })

  // Apply cross-session decay to retired categories
  const { states: categories, reactivatedIds } = applyCrossSessionDecay(merged, nowMs)

  // Persist initial or decayed states
  const tx = db.transaction('categories', 'readwrite')
  for (const cat of categories) {
    await tx.store.put(cat)
  }
  await tx.done

  const trials = await db.getAllFromIndex('trials', 'by-timestamp')
  const settingsRec = await db.get('meta', 'settings')
  const activeRec = await db.get('meta', 'active_session')

  const settings: UserSettings =
    settingsRec && settingsRec.value
      ? { ...getDefaultSettings(), ...(settingsRec.value as UserSettings) }
      : getDefaultSettings()

  const activeSession =
    activeRec && activeRec.value ? (activeRec.value as ActiveSessionState) : null

  return { categories, trials, settings, activeSession, reactivatedIds }
}

export async function saveCategories(categories: readonly CategoryState[]): Promise<void> {
  const db = await getDb()
  const tx = db.transaction('categories', 'readwrite')
  for (const cat of categories) {
    await tx.store.put(cat)
  }
  await tx.done
}

export async function saveTrialRecord(trial: TrialRecord): Promise<void> {
  const db = await getDb()
  await db.put('trials', trial)
}

export async function saveSettings(settings: UserSettings): Promise<void> {
  const db = await getDb()
  await db.put('meta', { key: 'settings', value: settings })
  try {
    localStorage.setItem('palm_theme', settings.theme)
  } catch {
    // ignore
  }
}

export async function saveActiveSession(session: ActiveSessionState | null): Promise<void> {
  const db = await getDb()
  await db.put('meta', { key: 'active_session', value: session })
}

export interface ExportBundle {
  schemaVersion: 1
  exportedAt: number
  settings: UserSettings
  categories: CategoryState[]
  trials: TrialRecord[]
  activeSession: ActiveSessionState | null
}

export async function exportProgressJson(): Promise<string> {
  const data = await loadInitialAppData()
  const bundle: ExportBundle = {
    schemaVersion: 1,
    exportedAt: Date.now(),
    settings: data.settings,
    categories: data.categories,
    trials: data.trials,
    activeSession: data.activeSession,
  }
  return JSON.stringify(bundle, null, 2)
}

export async function importProgressJson(jsonText: string): Promise<{
  categoriesCount: number
  trialsCount: number
}> {
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw new Error('Invalid JSON file.')
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !Array.isArray((parsed as ExportBundle).categories) ||
    !Array.isArray((parsed as ExportBundle).trials)
  ) {
    throw new Error('Backup file is missing required categories or trials arrays.')
  }

  const bundle = parsed as ExportBundle
  const db = await getDb()
  const tx = db.transaction(['categories', 'trials', 'meta'], 'readwrite')

  await tx.objectStore('categories').clear()
  await tx.objectStore('trials').clear()

  const defaultCats = createInitialCategoryStates()
  const importedMap = new Map(bundle.categories.map((c) => [c.id, c]))
  for (const def of defaultCats) {
    const incoming = importedMap.get(def.id)
    await tx.objectStore('categories').put(incoming ? { ...def, ...incoming } : def)
  }

  for (const t of bundle.trials) {
    if (t && typeof t.id === 'string' && typeof t.seed === 'number') {
      await tx.objectStore('trials').put(t)
    }
  }

  if (bundle.settings) {
    const mergedSettings = { ...getDefaultSettings(), ...bundle.settings }
    await tx.objectStore('meta').put({ key: 'settings', value: mergedSettings })
    try {
      localStorage.setItem('palm_theme', mergedSettings.theme)
    } catch {
      // ignore
    }
  }

  await tx.objectStore('meta').put({
    key: 'active_session',
    value: bundle.activeSession ?? null,
  })

  await tx.done
  return {
    categoriesCount: bundle.categories.length,
    trialsCount: bundle.trials.length,
  }
}

export async function resetAllProgress(): Promise<void> {
  const db = await getDb()
  const tx = db.transaction(['categories', 'trials', 'meta'], 'readwrite')
  await tx.objectStore('categories').clear()
  await tx.objectStore('trials').clear()
  for (const cat of createInitialCategoryStates()) {
    await tx.objectStore('categories').put(cat)
  }
  await tx.objectStore('meta').put({ key: 'active_session', value: null })
  await tx.done
}
