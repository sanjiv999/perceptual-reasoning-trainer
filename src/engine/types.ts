export type ModeId =
  | 'signal_null'
  | 'multi_rep'
  | 'causal_trap'
  | 'fast_bayes'
  | 'study_bias'

export type FramingMode = 'mixed' | 'clinical' | 'abstract'
export type ResolvedFraming = 'clinical' | 'abstract'
export type ThemeMode = 'light' | 'dark' | 'amber'
export type SessionFormat = 'mixed_sprint' | 'single_sprint' | 'fluency_drill'

export interface RecentTrialEntry {
  correct: boolean
  rtSec: number
  isFalseAlarmProbe: boolean
}

export interface CategoryState {
  id: string // e.g., "causal_trap:collider_bias"
  mode: ModeId
  category: string
  status: 'unseen' | 'active' | 'retired'
  theta: number // [0.0, 1.0] continuous difficulty
  priority: number // current ARTS priority P_i
  trialsSinceSeen: number // N_i
  enforcedDelay: number // D_i (default 3 +/- 0.5 jitter)
  lastCorrect: boolean | null
  lastRtSec: number | null
  consecutiveFluent: number // for 3-up staircase
  stabilityStep: number // index into [1, 3, 7, 14, 30] days
  retiredAt: number | null // epoch ms
  reactivatedFromDecay?: boolean
  falseAlarmCountdown: number | null // if non-null, scheduled FA probe countdown
  recentWindow: RecentTrialEntry[] // rolling history (non-recurrence used for retirement)
  noiseWindow: boolean[] // for SDT categorical modes: true = FA on this category, false = CR
}

export interface TrialRecord {
  id: string
  sessionId: string
  timestamp: number // epoch ms
  mode: ModeId
  category: string
  seed: number // uint32 for exact replay
  theta: number
  framing: ResolvedFraming
  userResponse: string | number
  groundTruth: string | number
  correct: boolean
  rtMs: number
  timedOut: boolean
  isFalseAlarmProbe?: boolean
  brierScore?: number // Mode 4 only
  logitError?: number // Mode 4 only
}

export interface ActiveSessionState {
  sessionId: string
  format: SessionFormat
  enabledModes: ModeId[]
  framing: FramingMode
  startedAt: number
  updatedAt: number
  elapsedActiveMs: number // excludes paused/backgrounded time
  durationMs: number | null // 180_000 for 3-min sprints, null for untimed drill
  trialCount: number
  correctCount: number
  fluentCount: number
  trialIds: string[]
  categoryDeltas: Record<
    string,
    {
      startTheta: number
      endTheta: number
      startStatus: CategoryState['status']
      endStatus: CategoryState['status']
    }
  >
  pendingTrial?: {
    mode: ModeId
    category: string
    seed: number
    theta: number
    framing: ResolvedFraming
    isFalseAlarmProbe: boolean
  }
}

export interface UserSettings {
  id: 'user_settings'
  enabledModes: ModeId[]
  framing: FramingMode
  theme: ThemeMode
  lastSessionFormat: SessionFormat
  singleModeTarget: ModeId
}

export interface CategoryMeta {
  id: string
  mode: ModeId
  category: string
  label: string
  shortLabel: string
  hint: string
}

export interface ModeMeta {
  id: ModeId
  name: string
  shortTag: string
  description: string
  fluentThresholdSec: number
  hardTimeoutSec: number
  rtFloorSec: number
  usesSdt: boolean
  categories: CategoryMeta[]
}

export const STABILITY_INTERVAL_DAYS = [1, 3, 7, 14, 30] as const
export const SPRINT_DURATION_MS = 180_000

export const MODE_CATALOG: Record<ModeId, ModeMeta> = {
  signal_null: {
    id: 'signal_null',
    name: 'Signal vs. Null',
    shortTag: 'SIGNAL',
    description: 'Visual data literacy: real trends vs. noise, leverage, warped axes & Simpson traps',
    fluentThresholdSec: 5.0,
    hardTimeoutSec: 12.0,
    rtFloorSec: 1.5,
    usesSdt: true,
    categories: [
      { id: 'signal_null:real_signal', mode: 'signal_null', category: 'real_signal', label: 'Real Signal', shortLabel: 'Real Signal', hint: 'Genuine trend or separation' },
      { id: 'signal_null:pure_noise', mode: 'signal_null', category: 'pure_noise', label: 'Pure Noise', shortLabel: 'Pure Noise', hint: 'Null scatter or random walk' },
      { id: 'signal_null:outlier_driven', mode: 'signal_null', category: 'outlier_driven', label: 'Outlier-Driven', shortLabel: 'Outlier', hint: '1–2 leverage points drive r' },
      { id: 'signal_null:warped_axis', mode: 'signal_null', category: 'warped_axis', label: 'Warped Axis', shortLabel: 'Warped Axis', hint: 'Truncated y-axis exaggerates' },
      { id: 'signal_null:simpsons_paradox', mode: 'signal_null', category: 'simpsons_paradox', label: "Simpson's Paradox", shortLabel: "Simpson's", hint: 'Subgroup slopes reverse pooled' },
      { id: 'signal_null:denominator_trap', mode: 'signal_null', category: 'denominator_trap', label: 'Denominator Trap', shortLabel: 'Denominator', hint: 'Raw counts hide base rate N' },
    ],
  },
  multi_rep: {
    id: 'multi_rep',
    name: 'Multi-Rep Imposter',
    shortTag: 'MULTI-REP',
    description: 'Cross-representation fluency across equations, curves, rates & tables',
    fluentThresholdSec: 6.5,
    hardTimeoutSec: 15.0,
    rtFloorSec: 1.8,
    usesSdt: false,
    categories: [
      { id: 'multi_rep:sign_concavity', mode: 'multi_rep', category: 'sign_concavity', label: 'Sign / Concavity Flip', shortLabel: 'Sign/Concav', hint: 'Flipped slope or curvature' },
      { id: 'multi_rep:regime_mismatch', mode: 'multi_rep', category: 'regime_mismatch', label: 'Regime Mismatch', shortLabel: 'Regime', hint: 'Different growth family' },
      { id: 'multi_rep:derivative_swap', mode: 'multi_rep', category: 'derivative_swap', label: 'Derivative / Level Swap', shortLabel: 'Deriv Swap', hint: 'f(x) shown as dy/dx or shifted' },
      { id: 'multi_rep:scale_asymptote', mode: 'multi_rep', category: 'scale_asymptote', label: 'Scale / Asymptote Error', shortLabel: 'Scale/Asymp', hint: 'Altered asymptote, intercept, or freq' },
    ],
  },
  causal_trap: {
    id: 'causal_trap',
    name: 'Causal Trap',
    shortTag: 'CAUSAL',
    description: 'Structural DAG auditing with exact d-separation & backdoor verification',
    fluentThresholdSec: 6.0,
    hardTimeoutSec: 14.0,
    rtFloorSec: 1.6,
    usesSdt: true,
    categories: [
      { id: 'causal_trap:valid', mode: 'causal_trap', category: 'valid', label: 'Valid', shortLabel: 'Valid', hint: 'Effect X → Y identified' },
      { id: 'causal_trap:open_confounder', mode: 'causal_trap', category: 'open_confounder', label: 'Open Confounder', shortLabel: 'Confounder', hint: 'Unblocked backdoor path' },
      { id: 'causal_trap:collider_bias', mode: 'causal_trap', category: 'collider_bias', label: 'Collider Bias', shortLabel: 'Collider', hint: 'Conditioned collider / M-bias' },
      { id: 'causal_trap:mediator_blocked', mode: 'causal_trap', category: 'mediator_blocked', label: 'Mediator Blocked', shortLabel: 'Mediator', hint: 'Adjusted on causal path' },
      { id: 'causal_trap:reverse_descendant', mode: 'causal_trap', category: 'reverse_descendant', label: 'Reverse / Descendant', shortLabel: 'Rev / Desc', hint: 'Y → X or outcome descendant' },
    ],
  },
  fast_bayes: {
    id: 'fast_bayes',
    name: 'Fast Bayes',
    shortTag: 'BAYES',
    description: 'Rapid probabilistic calibration in log-odds space with Eikosogram feedback',
    fluentThresholdSec: 7.0,
    hardTimeoutSec: 16.0,
    rtFloorSec: 2.0,
    usesSdt: false,
    categories: [
      { id: 'fast_bayes:base_rate_trap', mode: 'fast_bayes', category: 'base_rate_trap', label: 'Base-Rate Trap', shortLabel: 'Base-Rate', hint: 'Rare prior + modest FP rate' },
      { id: 'fast_bayes:weak_evidence', mode: 'fast_bayes', category: 'weak_evidence', label: 'Weak Evidence', shortLabel: 'Weak LR', hint: 'Moderate prior + low LR' },
      { id: 'fast_bayes:negative_rule_out', mode: 'fast_bayes', category: 'negative_rule_out', label: 'Negative Rule-Out', shortLabel: 'Rule-Out', hint: 'High-sensitivity negative test' },
      { id: 'fast_bayes:sequential_update', mode: 'fast_bayes', category: 'sequential_update', label: 'Sequential Update', shortLabel: 'Sequential', hint: 'Two independent test updates' },
    ],
  },
  study_bias: {
    id: 'study_bias',
    name: 'Study & System Bias',
    shortTag: 'STUDY/SYS',
    description: 'Clinical study forensics & safety architectures: immortal time, RTM, lead-time & latent traps',
    fluentThresholdSec: 6.5,
    hardTimeoutSec: 15.0,
    rtFloorSec: 1.7,
    usesSdt: true,
    categories: [
      { id: 'study_bias:valid_design', mode: 'study_bias', category: 'valid_design', label: 'Valid Design', shortLabel: 'Valid', hint: 'Aligned t0, control, or orthogonal barriers' },
      { id: 'study_bias:immortal_time', mode: 'study_bias', category: 'immortal_time', label: 'Immortal Time', shortLabel: 'Immortal Time', hint: 'Pre-Rx survival misattributed' },
      { id: 'study_bias:regression_mean', mode: 'study_bias', category: 'regression_mean', label: 'Regression to Mean', shortLabel: 'Reg to Mean', hint: 'Extreme tail drifts to baseline' },
      { id: 'study_bias:lead_length_bias', mode: 'study_bias', category: 'lead_length_bias', label: 'Lead / Length Bias', shortLabel: 'Lead/Length', hint: 'Earlier Dx without later death' },
      { id: 'study_bias:latent_safety_trap', mode: 'study_bias', category: 'latent_safety_trap', label: 'Latent Safety Trap', shortLabel: 'Safety Trap', hint: 'Common-mode failure or alert fatigue' },
    ],
  },
}

export const ALL_MODE_IDS: ModeId[] = [
  'signal_null',
  'multi_rep',
  'causal_trap',
  'fast_bayes',
  'study_bias',
]

export const ALL_CATEGORIES: CategoryMeta[] = ALL_MODE_IDS.flatMap(
  (modeId) => MODE_CATALOG[modeId].categories,
)

export function getCategoryId(mode: ModeId, category: string): string {
  return `${mode}:${category}`
}

export function getCategoryMeta(id: string): CategoryMeta | undefined {
  return ALL_CATEGORIES.find((c) => c.id === id)
}
