// Real exam-attempt submission — persists the attempt through Supabase.
// Records timestamps, duration time span, and written screening responses without
// fabricating client-side scores; candidates remain awaiting HR evaluation.

import { supabase } from '@/lib/supabase'
import type { Candidate, Interview } from '@/lib/database.types'
import {
  SCREENING_MAX_DURATION_MINS,
  computeExamSpanSeconds,
  formatExamDurationSpan,
  mergeScreeningSubmissionIntoNotes,
  saveLocalScreeningSubmission,
  type ScreeningSubmissionPayload,
} from '@/lib/api/screeningExam'

export interface ExamSubmitResult {
  candidate: Candidate
  interview: Interview
  submission: ScreeningSubmissionPayload
}

export async function submitExamAttempt(
  candidateId: string,
  jobOpeningId: string | null | undefined,
  submissionInput?: Partial<ScreeningSubmissionPayload>
): Promise<ExamSubmitResult> {
  const now = new Date().toISOString()
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidateId)

  let existingNotes: string | null = null
  let candidateEmail: string | null = null
  let dbStartedAt: string | null = null

  if (isUuid) {
    try {
      const { data: existingCand } = await supabase
        .from('candidates')
        .select('notes, email, exam_started_at')
        .eq('id', candidateId)
        .maybeSingle()
      existingNotes = (existingCand as any)?.notes ?? null
      candidateEmail = (existingCand as any)?.email ?? null
      dbStartedAt = (existingCand as any)?.exam_started_at ?? null
    } catch {
      // ignore pre-read failure
    }
  }

  const effectiveStartedAt = submissionInput?.startedAt || dbStartedAt || now
  const effectiveCompletedAt = submissionInput?.completedAt || now
  const durationLimitMins = Math.min(
    SCREENING_MAX_DURATION_MINS,
    Math.max(1, Number(submissionInput?.durationLimitMins) || SCREENING_MAX_DURATION_MINS)
  )
  const rawSpanSecs =
    submissionInput?.timeSpanSeconds ??
    computeExamSpanSeconds(effectiveStartedAt, effectiveCompletedAt) ??
    1
  const timeSpanSeconds = Math.max(1, Math.round(rawSpanSecs))
  const finalSubmission: ScreeningSubmissionPayload = {
    version: 1,
    startedAt: effectiveStartedAt,
    completedAt: effectiveCompletedAt,
    durationLimitMins,
    timeSpanSeconds,
    timeSpanFormatted: submissionInput?.timeSpanFormatted || formatExamDurationSpan(timeSpanSeconds),
    mcqAnswered: submissionInput?.mcqAnswered ?? 0,
    mcqTotal: submissionInput?.mcqTotal ?? 0,
    mcqCorrect: submissionInput?.mcqCorrect,
    writtenResponses: submissionInput?.writtenResponses ?? [],
  }

  // Always mirror submission in localStorage for instant offline/mock & HR access
  saveLocalScreeningSubmission(candidateId, finalSubmission, candidateEmail)

  const mergedNotes = mergeScreeningSubmissionIntoNotes(existingNotes, finalSubmission)
  let updatedCand: Candidate | null = null
  let recordedInterview: Interview | null = null

  if (isUuid) {
    try {
      // 1. Persist screening status, start/end timestamps, and written answers tag on candidate
      const fullPayload = {
        status: 'Screening',
        stage: 'Screening',
        exam_started_at: effectiveStartedAt,
        exam_completed_at: effectiveCompletedAt,
        notes: mergedNotes,
        updated_at: now,
      }
      let { data: cand, error: cErr } = await supabase
        .from('candidates')
        .update(fullPayload)
        .eq('id', candidateId)
        .select()
        .maybeSingle()

      if (cErr) {
        console.warn('Candidate full update warning in submitExamAttempt, retrying essential fields:', cErr)
        const fallbackRes = await supabase
          .from('candidates')
          .update({
            status: 'Screening',
            notes: mergedNotes,
            updated_at: now,
          })
          .eq('id', candidateId)
          .select()
          .maybeSingle()
        cand = fallbackRes.data
        cErr = fallbackRes.error
      }

      if (!cErr && cand) {
        updatedCand = cand as Candidate
      }

      // 2. Attach screening submission summary & timestamps on the Screening interview row
      const { data: existingIvs } = await supabase
        .from('interviews')
        .select('*')
        .eq('candidate_id', candidateId)

      const screeningIv = existingIvs?.find((i) => {
        const r = (i.round || '').toLowerCase()
        return r.includes('screen') || r.includes('exam') || r.includes('round 1')
      })

      if (screeningIv) {
        const { data: updatedIv, error: uErr } = await supabase
          .from('interviews')
          .update({
            status: 'submitted',
            attended_at: screeningIv.attended_at || effectiveStartedAt,
          })
          .eq('id', screeningIv.id)
          .select()
          .maybeSingle()

        if (!uErr && updatedIv) {
          recordedInterview = updatedIv as Interview
        } else if (uErr) {
          console.warn('Interview update warning in submitExamAttempt:', uErr)
        }
      } else {
        const { data: newIv, error: iErr } = await supabase
          .from('interviews')
          .insert({
            candidate_id: candidateId,
            job_opening_id: jobOpeningId ?? null,
            round: 'Screening',
            scheduled_at: effectiveStartedAt,
            attended_at: effectiveStartedAt,
            mode: 'online',
            status: 'submitted',
          })
          .select()
          .maybeSingle()

        if (!iErr && newIv) {
          recordedInterview = newIv as Interview
        } else if (iErr) {
          console.warn('Interview insert warning in submitExamAttempt:', iErr)
        }
      }
    } catch (dbErr) {
      console.warn('Database error in submitExamAttempt, falling back gracefully:', dbErr)
    }
  }

  const finalCandidate: Candidate =
    updatedCand ||
    ({
      id: candidateId,
      job_opening_id: jobOpeningId ?? null,
      name: 'Candidate',
      email: candidateEmail || '',
      status: 'Screening',
      stage: 'Screening',
      exam_started_at: effectiveStartedAt,
      exam_completed_at: effectiveCompletedAt,
      notes: mergedNotes,
      applied_at: now,
      updated_at: now,
    } as Candidate)

  const finalInterview: Interview =
    recordedInterview ||
    ({
      id: 'iv-exam-' + Date.now(),
      candidate_id: candidateId,
      job_opening_id: jobOpeningId ?? null,
      round: 'Screening',
      scheduled_at: effectiveStartedAt,
      attended_at: effectiveStartedAt,
      mode: 'online',
      status: 'submitted',
      created_at: now,
    } as Interview)

  return { candidate: finalCandidate, interview: finalInterview, submission: finalSubmission }
}