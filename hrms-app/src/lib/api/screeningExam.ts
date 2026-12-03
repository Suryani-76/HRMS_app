export const SCREENING_MAX_DURATION_MINS = 40
export const SCREENING_MAX_WORDS_PER_ANSWER = 100

export interface ScreeningWrittenQuestion {
  id: string
  question: string
  maxWords: number
}

export const SCREENING_WRITTEN_QUESTIONS: ScreeningWrittenQuestion[] = [
  {
    id: 'sq1',
    question:
      'You are assigned a task with a tight deadline, and you realize that completing it on time will be difficult. What would you do?',
    maxWords: SCREENING_MAX_WORDS_PER_ANSWER,
  },
  {
    id: 'sq2',
    question:
      "If you disagree with a team member's opinion during a project discussion, how would you handle the situation?",
    maxWords: SCREENING_MAX_WORDS_PER_ANSWER,
  },
  {
    id: 'sq3',
    question:
      'Your organization introduces a new technology or tool that you have never worked with before. What would you do?',
    maxWords: SCREENING_MAX_WORDS_PER_ANSWER,
  },
  {
    id: 'sq4',
    question:
      'During a meeting, your manager asks you to explain a task, but you are unsure about some requirements. What would you do?',
    maxWords: SCREENING_MAX_WORDS_PER_ANSWER,
  },
  {
    id: 'sq5',
    question: 'You discover a mistake in a task that you have already submitted. What would you do?',
    maxWords: SCREENING_MAX_WORDS_PER_ANSWER,
  },
]

export interface ScreeningWrittenResponseItem {
  id: string
  question: string
  answer: string
  wordCount: number
}

export interface ScreeningSubmissionPayload {
  version: 1
  startedAt: string
  completedAt: string
  durationLimitMins: number
  timeSpanSeconds: number
  timeSpanFormatted: string
  mcqAnswered: number
  mcqTotal: number
  mcqCorrect?: number
  writtenResponses: ScreeningWrittenResponseItem[]
}

export function countScreeningWords(text: string): number {
  const trimmed = (text || '').trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

/**
 * Truncates text at the nth whitespace-delimited word so users cannot exceed maxWords
 * via typing or pasting, while preserving natural whitespace inside valid text.
 */
export function clampToWordLimit(
  text: string,
  maxWords = SCREENING_MAX_WORDS_PER_ANSWER
): { text: string; wordCount: number; wasTruncated: boolean } {
  const raw = text || ''
  const matches = Array.from(raw.matchAll(/\S+/g))
  if (matches.length <= maxWords) {
    return { text: raw, wordCount: matches.length, wasTruncated: false }
  }
  const lastAllowed = matches[maxWords - 1]
  const cutoff = (lastAllowed.index ?? 0) + lastAllowed[0].length
  return {
    text: raw.slice(0, cutoff),
    wordCount: maxWords,
    wasTruncated: true,
  }
}

export function formatExamDurationSpan(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds))
  const hours = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  if (hours > 0) {
    return `${hours} hr ${mins} min ${secs} sec`
  }
  if (mins > 0) {
    return `${mins} min ${secs} sec`
  }
  return `${secs} sec`
}

export function computeExamSpanSeconds(startedAt?: string | null, completedAt?: string | null): number | null {
  if (!startedAt || !completedAt) return null
  const startMs = new Date(startedAt).getTime()
  const endMs = new Date(completedAt).getTime()
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return null
  return Math.max(1, Math.round((endMs - startMs) / 1000))
}

function encodeUtf8Base64(input: string): string {
  const bytes = new TextEncoder().encode(input)
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary)
}

function decodeUtf8Base64(b64: string): string {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}

const CONFIG_TAG_REGEX = /\[SCREENING_CONFIG_B64:([A-Za-z0-9+/=]+)\]/g
const SUBMISSION_TAG_REGEX = /\[SCREENING_SUBMISSION_B64:([A-Za-z0-9+/=]+)\]/g

export interface ScreeningConfigPayload {
  durationMins: number
  scheduledAt?: string | null
}

export function mergeScreeningConfigIntoNotes(
  existingNotes: string | null | undefined,
  config: ScreeningConfigPayload
): string {
  const cleaned = (existingNotes || '').replace(CONFIG_TAG_REGEX, '').trim()
  const clampedMins = Math.min(SCREENING_MAX_DURATION_MINS, Math.max(1, Math.round(Number(config.durationMins) || SCREENING_MAX_DURATION_MINS)))
  const encoded = encodeUtf8Base64(JSON.stringify({ ...config, durationMins: clampedMins }))
  const tag = `[SCREENING_CONFIG_B64:${encoded}]`
  return cleaned ? `${cleaned}\n${tag}` : tag
}

export function parseScreeningConfigFromNotes(
  notes: string | null | undefined
): ScreeningConfigPayload | null {
  if (!notes || typeof notes !== 'string') return null
  const match = notes.match(/\[SCREENING_CONFIG_B64:([A-Za-z0-9+/=]+)\]/)
  if (!match?.[1]) return null
  try {
    const parsed = JSON.parse(decodeUtf8Base64(match[1]))
    if (parsed && typeof parsed === 'object' && typeof parsed.durationMins === 'number') {
      return {
        durationMins: Math.min(SCREENING_MAX_DURATION_MINS, Math.max(1, parsed.durationMins)),
        scheduledAt: parsed.scheduledAt ?? null,
      }
    }
  } catch {
    // ignore malformed tag
  }
  return null
}

export function mergeScreeningSubmissionIntoNotes(
  existingNotes: string | null | undefined,
  payload: ScreeningSubmissionPayload
): string {
  const cleaned = (existingNotes || '').replace(SUBMISSION_TAG_REGEX, '').trim()
  const encoded = encodeUtf8Base64(JSON.stringify(payload))
  const tag = `[SCREENING_SUBMISSION_B64:${encoded}]`
  return cleaned ? `${cleaned}\n${tag}` : tag
}

export function parseScreeningSubmissionFromNotes(
  notes: string | null | undefined
): ScreeningSubmissionPayload | null {
  if (!notes || typeof notes !== 'string') return null
  const match = notes.match(/\[SCREENING_SUBMISSION_B64:([A-Za-z0-9+/=]+)\]/)
  if (!match?.[1]) return null
  try {
    const parsed = JSON.parse(decodeUtf8Base64(match[1]))
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.writtenResponses)) {
      return parsed as ScreeningSubmissionPayload
    }
  } catch {
    // ignore malformed tag
  }
  return null
}

const LOCAL_SCREENING_SUBMISSIONS_KEY = 'hrms_screening_submissions_v1'

function readLocalScreeningMap(): Record<string, ScreeningSubmissionPayload> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(LOCAL_SCREENING_SUBMISSIONS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function saveLocalScreeningSubmission(
  candidateId: string,
  payload: ScreeningSubmissionPayload,
  candidateEmail?: string | null
) {
  if (typeof window === 'undefined') return
  try {
    const map = readLocalScreeningMap()
    if (candidateId) map[candidateId] = payload
    if (candidateEmail) map[`email:${candidateEmail.trim().toLowerCase()}`] = payload
    localStorage.setItem(LOCAL_SCREENING_SUBMISSIONS_KEY, JSON.stringify(map))
  } catch {
    // ignore storage errors
  }
}

export function getLocalScreeningSubmission(
  candidateId?: string | null,
  candidateEmail?: string | null
): ScreeningSubmissionPayload | null {
  const map = readLocalScreeningMap()
  if (candidateId && map[candidateId]) return map[candidateId]
  if (candidateEmail) {
    const emailKey = `email:${candidateEmail.trim().toLowerCase()}`
    if (map[emailKey]) return map[emailKey]
  }
  return null
}

/**
 * Resolves screening submission details from interview metrics, candidate notes,
 * local fallback store, or exam start/completion timestamps.
 */
export function resolveScreeningSubmission(opts: {
  candidateId?: string | null
  candidateEmail?: string | null
  candidateNotes?: string | null
  interviewMetrics?: Record<string, any> | null
  examStartedAt?: string | null
  examCompletedAt?: string | null
}): ScreeningSubmissionPayload | null {
  const fromMetrics = opts.interviewMetrics?.screening_submission
  if (fromMetrics && typeof fromMetrics === 'object' && Array.isArray(fromMetrics.writtenResponses)) {
    return fromMetrics as ScreeningSubmissionPayload
  }

  const fromNotes = parseScreeningSubmissionFromNotes(opts.candidateNotes)
  if (fromNotes) return fromNotes

  const fromLocal = getLocalScreeningSubmission(opts.candidateId, opts.candidateEmail)
  if (fromLocal) return fromLocal

  const spanSecs = computeExamSpanSeconds(opts.examStartedAt, opts.examCompletedAt)
  if (spanSecs != null && opts.examStartedAt && opts.examCompletedAt) {
    return {
      version: 1,
      startedAt: opts.examStartedAt,
      completedAt: opts.examCompletedAt,
      durationLimitMins: SCREENING_MAX_DURATION_MINS,
      timeSpanSeconds: spanSecs,
      timeSpanFormatted: formatExamDurationSpan(spanSecs),
      mcqAnswered: 0,
      mcqTotal: 0,
      writtenResponses: [],
    }
  }

  return null
}
