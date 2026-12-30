import { SeededRng } from '../../engine/prng'
import type { ResolvedFraming } from '../../engine/types'
import type { BaseTrialSpec } from '../types'

export type StudyBiasCategory =
  | 'valid_design'
  | 'immortal_time'
  | 'regression_mean'
  | 'lead_length_bias'
  | 'latent_safety_trap'

export type StudyTemplate = 'cohort_timeline' | 'prepost_trajectory' | 'safety_barrier'

export interface TimelineTrack {
  label: string
  onsetT: number // [0..1]
  rxOrDxT: number // [0..1]
  endT: number // [0..1]
  eventType: 'death' | 'censored'
  preWindowAttribution: 'control' | 'treated' | 'none'
  barColor: 'blue' | 'teal' | 'muted'
  rxLabel: string
}

export interface TrajectoryUnit {
  pre: number // [0..100]
  post: number // [0..100]
  arm: 'intervention' | 'control'
}

export interface SafetyLayer {
  name: string
  spec: string
  status: 'independent' | 'weak_link'
  sharedDependency?: boolean
}

export interface StudyBiasPayload {
  template: StudyTemplate
  title: string
  subtitle: string
  // Template A: cohort_timeline
  tracks?: TimelineTrack[]
  showOnsetLine?: boolean
  timeAxisLabel?: string
  immortalWindow?: { trackIndex: number; tStart: number; tEnd: number }
  leadAlignT?: { onset: number; death: number }
  // Template B: prepost_trajectory
  units?: TrajectoryUnit[]
  popMean?: number
  selectionCutoff?: number | null
  hasControlArm?: boolean
  metricLabel?: string
  // Template C: safety_barrier
  hazardLabel?: string
  outcomeLabel?: string
  layers?: SafetyLayer[]
  sharedSourceLabel?: string | null
  trapMechanism?: 'common_mode' | 'alert_fatigue' | 'non_independent_check' | 'none'
}

export type StudyBiasTrial = BaseTrialSpec<StudyBiasPayload, 'study_bias'>

export function generateStudyBiasTrial(
  category: StudyBiasCategory,
  theta: number,
  seed: number,
  framing: ResolvedFraming,
): StudyBiasTrial {
  const rng = new SeededRng(seed)
  const clin = framing === 'clinical'

  // 1. VALID DESIGN — randomly uses ANY of the 3 templates so chart shape never leaks!
  if (category === 'valid_design') {
    const templatePick = rng.pick<StudyTemplate>([
      'cohort_timeline',
      'prepost_trajectory',
      'safety_barrier',
    ])

    if (templatePick === 'cohort_timeline') {
      const subVariant = rng.chance(0.55) ? 'time_varying' : 'true_survival_gain'
      if (subVariant === 'time_varying') {
        const rxT = rng.range(0.24, 0.42)
        return {
          mode: 'study_bias',
          category,
          seed,
          theta,
          framing,
          promptHeader: 'Audit the study or system design',
          groundTruth: category,
          explanation: 'Pre-treatment person-time is properly attributed to Control (time-varying exposure).',
          payload: {
            template: 'cohort_timeline',
            title: clin ? 'Target-Trial Cohort Audit' : 'Time-Varying Exposure Audit',
            subtitle: 'Pre-Rx window credited to Control arm',
            timeAxisLabel: clin ? 'Months from Eligibility (t₀)' : 'Time from t₀',
            tracks: [
              {
                label: clin ? 'Treated Arm' : 'Exposed Arm',
                onsetT: 0.05,
                rxOrDxT: rxT,
                endT: rng.range(0.82, 0.94),
                eventType: 'censored',
                preWindowAttribution: 'control',
                barColor: 'teal',
                rxLabel: clin ? 'Rx Start' : 'Switch',
              },
              {
                label: clin ? 'Control Arm' : 'Unexposed',
                onsetT: 0.05,
                rxOrDxT: 0.05,
                endT: rng.range(0.56, 0.7),
                eventType: 'death',
                preWindowAttribution: 'none',
                barColor: 'muted',
                rxLabel: 't₀',
              },
            ],
          },
        }
      }

      // True mortality extension (both earlier Dx AND genuinely later Death)
      const onset = 0.08
      return {
        mode: 'study_bias',
        category,
        seed,
        theta,
        framing,
        promptHeader: 'Audit the study or system design',
        groundTruth: category,
        explanation: 'Screened arm shifts mortality later beyond biological onset (true survival gain).',
        payload: {
          template: 'cohort_timeline',
          title: clin ? 'Screening Mortality Trial' : 'Early Detection Outcome Audit',
          subtitle: 'End-of-life timestamp extends +3.2 yrs',
          timeAxisLabel: clin ? 'Disease Timeline (Years)' : 'Process Timeline',
          showOnsetLine: true,
          tracks: [
            {
              label: clin ? 'Screened' : 'Early Detect',
              onsetT: onset,
              rxOrDxT: 0.28,
              endT: 0.92,
              eventType: 'death',
              preWindowAttribution: 'none',
              barColor: 'teal',
              rxLabel: 'Dx + Rx',
            },
            {
              label: clin ? 'Usual Care' : 'Baseline',
              onsetT: onset,
              rxOrDxT: 0.48,
              endT: 0.64,
              eventType: 'death',
              preWindowAttribution: 'none',
              barColor: 'muted',
              rxLabel: 'Symp Dx',
            },
          ],
        },
      }
    }

    if (templatePick === 'prepost_trajectory') {
      // Valid RCT / Controlled Pre-Post (Control stays near baseline, Intervention genuinely drops!)
      const popMean = 50
      const units: TrajectoryUnit[] = []
      const countPerArm = 7
      for (let i = 0; i < countPerArm; i++) {
        const preInt = rng.range(54, 78)
        const postInt = preInt - rng.range(18 - theta * 5, 26 - theta * 5) + rng.normal(0, 2.5)
        units.push({
          pre: Math.min(92, Math.max(20, preInt)),
          post: Math.min(90, Math.max(12, postInt)),
          arm: 'intervention',
        })
        const preCtl = rng.range(54, 78)
        const postCtl = preCtl + rng.normal(-2, 4)
        units.push({
          pre: Math.min(92, Math.max(20, preCtl)),
          post: Math.min(90, Math.max(15, postCtl)),
          arm: 'control',
        })
      }
      return {
        mode: 'study_bias',
        category,
        seed,
        theta,
        framing,
        promptHeader: 'Audit the study or system design',
        groundTruth: category,
        explanation: 'Randomized control arm stays flat while intervention diverges cleanly.',
        payload: {
          template: 'prepost_trajectory',
          title: clin ? 'Controlled Unit QI Trial' : 'Controlled Pre-Post Audit',
          subtitle: 'Matched control arm included · Full cohort',
          metricLabel: clin ? 'Error Rate / 1k' : 'Metric Value',
          popMean,
          selectionCutoff: null,
          hasControlArm: true,
          units,
        },
      }
    }

    // Valid orthogonal defense-in-depth safety architecture
    return {
      mode: 'study_bias',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Audit the study or system design',
      groundTruth: category,
      explanation: 'Orthogonal forcing function, independent check & high-PPV alert prevent bypass.',
      payload: {
        template: 'safety_barrier',
        title: clin ? 'Medication Safety Architecture' : 'Defense-in-Depth Audit',
        subtitle: 'Independent layers · Zero shared input',
        hazardLabel: clin ? '10× Dose Error' : 'Fault Input',
        outcomeLabel: clin ? 'Patient Harm' : 'System Failure',
        sharedSourceLabel: null,
        trapMechanism: 'none',
        layers: [
          {
            name: clin ? 'Hard Pump Limit' : 'Physical Lock',
            spec: 'Physical forcing function',
            status: 'independent',
          },
          {
            name: clin ? 'Indep. Pharmacist' : 'Blind Verifier',
            spec: 'Separate calc & source',
            status: 'independent',
          },
          {
            name: clin ? 'Smart Alert' : 'Monitor Gate',
            spec: '78% PPV · 12% override',
            status: 'independent',
          },
        ],
      },
    }
  }

  // 2. IMMORTAL TIME BIAS
  if (category === 'immortal_time') {
    // Higher theta makes the misattributed pre-Rx window slightly narrower (subtler)
    const rxT = rng.range(0.32 - theta * 0.1, 0.48 - theta * 0.12)
    return {
      mode: 'study_bias',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Audit the study or system design',
      groundTruth: category,
      explanation: 'Pre-Rx survival window was misclassified as Treated time (immortal time).',
      payload: {
        template: 'cohort_timeline',
        title: clin ? 'Observational Cohort Survival' : 'Treatment Assignment Timeline',
        subtitle: 'Entire follow-up from t₀ labeled "Treated"',
        timeAxisLabel: clin ? 'Months from Admission (t₀)' : 'Time from t₀',
        immortalWindow: { trackIndex: 0, tStart: 0.05, tEnd: rxT },
        tracks: [
          {
            label: clin ? 'Treated Arm' : 'Exposed Arm',
            onsetT: 0.05,
            rxOrDxT: rxT,
            endT: rng.range(0.84, 0.94),
            eventType: 'censored',
            preWindowAttribution: 'treated',
            barColor: 'blue',
            rxLabel: clin ? 'Rx Started' : 'Start Event',
          },
          {
            label: clin ? 'Untreated' : 'Control Arm',
            onsetT: 0.05,
            rxOrDxT: 0.05,
            endT: rng.range(0.48, 0.65),
            eventType: 'death',
            preWindowAttribution: 'none',
            barColor: 'muted',
            rxLabel: 't₀',
          },
        ],
      },
    }
  }

  // 3. REGRESSION TO THE MEAN
  if (category === 'regression_mean') {
    const popMean = rng.int(44, 54)
    const cutoff = Math.round(popMean + (22 - theta * 6))
    const units: TrajectoryUnit[] = []
    for (let i = 0; i < 9; i++) {
      const pre = rng.range(cutoff + 2, Math.min(94, cutoff + 22))
      // Natural reversion ~65% toward popMean
      const post = popMean + (pre - popMean) * rng.range(0.22, 0.45) + rng.normal(0, 3.5)
      units.push({
        pre,
        post: Math.max(15, Math.min(90, post)),
        arm: 'intervention',
      })
    }
    return {
      mode: 'study_bias',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Audit the study or system design',
      groundTruth: category,
      explanation: 'Extreme high-tail units enrolled without control naturally regress toward μ.',
      payload: {
        template: 'prepost_trajectory',
        title: clin ? 'Targeted High-Outlier QI Bundle' : 'Threshold-Selected Pre-Post',
        subtitle: clin ? 'Enrolled worst-quartile units · No control' : 'Top-tail selected · No control',
        metricLabel: clin ? 'Event Rate / 1k' : 'Metric Value',
        popMean,
        selectionCutoff: cutoff,
        hasControlArm: false,
        units,
      },
    }
  }

  // 4. LEAD / LENGTH BIAS
  if (category === 'lead_length_bias') {
    const onset = 0.08
    const death = rng.range(0.76, 0.86)
    const screenDx = rng.range(0.22 + theta * 0.06, 0.34 + theta * 0.08)
    const sympDx = rng.range(0.54, 0.64)
    return {
      mode: 'study_bias',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Audit the study or system design',
      groundTruth: category,
      explanation: 'Screening advances diagnosis earlier while biological death time stays unchanged.',
      payload: {
        template: 'cohort_timeline',
        title: clin ? 'Screening 5-Yr Survival Comparison' : 'Detection Window Comparison',
        subtitle: 'Reported post-Dx survival doubled',
        timeAxisLabel: clin ? 'Biological Disease Age (Years)' : 'System Lifecycle Time',
        showOnsetLine: true,
        leadAlignT: { onset, death },
        tracks: [
          {
            label: clin ? 'Screened' : 'Early Screen',
            onsetT: onset,
            rxOrDxT: screenDx,
            endT: death,
            eventType: 'death',
            preWindowAttribution: 'none',
            barColor: 'blue',
            rxLabel: 'Screen Dx',
          },
          {
            label: clin ? 'Unscreened' : 'Standard Dx',
            onsetT: onset,
            rxOrDxT: sympDx,
            endT: death,
            eventType: 'death',
            preWindowAttribution: 'none',
            barColor: 'muted',
            rxLabel: 'Symp Dx',
          },
        ],
      },
    }
  }

  // 5. LATENT SAFETY TRAP
  const trapMechanism = rng.pick<'common_mode' | 'alert_fatigue' | 'non_independent_check'>([
    'common_mode',
    'alert_fatigue',
    'non_independent_check',
  ])

  if (trapMechanism === 'common_mode') {
    return {
      mode: 'study_bias',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Audit the study or system design',
      groundTruth: category,
      explanation: 'Common-mode failure: all three barriers rely on one corrupted upstream value.',
      payload: {
        template: 'safety_barrier',
        title: clin ? 'Weight-Based Dosing Safeguards' : 'Redundant Check Architecture',
        subtitle: '3 automated barriers online',
        hazardLabel: clin ? 'lb Entered as kg' : 'Corrupt Input',
        outcomeLabel: clin ? '2.2× Overdose' : 'Cascade Fault',
        sharedSourceLabel: clin ? 'Single EHR Weight Field' : 'Shared Sensor Bus',
        trapMechanism,
        layers: [
          {
            name: clin ? 'CPOE Calculator' : 'Validator 1',
            spec: clin ? 'Reads EHR weight' : 'Reads shared bus',
            status: 'weak_link',
            sharedDependency: true,
          },
          {
            name: clin ? 'Pharm Dose Check' : 'Validator 2',
            spec: clin ? 'Reads EHR weight' : 'Reads shared bus',
            status: 'weak_link',
            sharedDependency: true,
          },
          {
            name: clin ? 'Smart Pump Limit' : 'Guard Rail 3',
            spec: clin ? 'Reads EHR weight' : 'Reads shared bus',
            status: 'weak_link',
            sharedDependency: true,
          },
        ],
      },
    }
  }

  if (trapMechanism === 'alert_fatigue') {
    const falseAlarmPct = rng.int(88 - Math.round(theta * 8), 96 - Math.round(theta * 6))
    const overridePct = rng.int(82 - Math.round(theta * 8), 93 - Math.round(theta * 6))
    return {
      mode: 'study_bias',
      category,
      seed,
      theta,
      framing,
      promptHeader: 'Audit the study or system design',
      groundTruth: category,
      explanation: `Alert fatigue (${falseAlarmPct}% false alarms, ${overridePct}% override) normalizes bypass.`,
      payload: {
        template: 'safety_barrier',
        title: clin ? 'CDS Interaction Escalation' : 'Automated Alarm Architecture',
        subtitle: 'Multi-stage warning workflow',
        hazardLabel: clin ? 'Severe Drug Clash' : 'Critical Anomaly',
        outcomeLabel: clin ? 'Adverse Event' : 'Missed Failure',
        sharedSourceLabel: null,
        trapMechanism,
        layers: [
          {
            name: clin ? 'Order Entry' : 'Input Gate',
            spec: 'Soft warning only',
            status: 'weak_link',
          },
          {
            name: clin ? 'Pop-Up Alert' : 'Monitor Alarm',
            spec: `${falseAlarmPct}% false · ${overridePct}% override`,
            status: 'weak_link',
          },
          {
            name: clin ? 'Admin Scan' : 'Final Sign-off',
            spec: '1-tap "Acknowledge all"',
            status: 'weak_link',
          },
        ],
      },
    }
  }

  // non_independent_check
  return {
    mode: 'study_bias',
    category,
    seed,
    theta,
    framing,
    promptHeader: 'Audit the study or system design',
    groundTruth: category,
    explanation: 'Non-independent double-check: verifier sees pre-filled value (confirmation bias).',
    payload: {
      template: 'safety_barrier',
      title: clin ? 'High-Alert Infusion Check' : 'Dual-Verification Pipeline',
      subtitle: 'Policy requires 2-person sign-off',
      hazardLabel: clin ? 'Wrong Rate Program' : 'Config Error',
      outcomeLabel: clin ? 'Infusion Harm' : 'Output Fault',
      sharedSourceLabel: null,
      trapMechanism,
      layers: [
        {
          name: clin ? 'Primary RN' : 'Operator A',
          spec: 'Manual entry (no hard stop)',
          status: 'weak_link',
        },
        {
          name: clin ? '"Double Check"' : 'Verifier B',
          spec: 'Reads A’s screen · pre-filled',
          status: 'weak_link',
        },
        {
          name: clin ? 'Bedside Start' : 'Execution',
          spec: 'No independent calc',
          status: 'weak_link',
        },
      ],
    },
  }
}
