import { supabase } from '@/lib/supabase'
import { mergeScreeningConfigIntoNotes, SCREENING_MAX_DURATION_MINS } from '@/lib/api/screeningExam'
import type { PerformanceGoal, PerformanceReview, JobOpening, Candidate, Interview, Offer, AuditLog, MeetingHallBooking } from '@/lib/database.types'
import {
  sendCandidateApplicationEmail,
  sendCandidateStatusAlertEmail,
  sendInterviewScheduledAlertEmail,
  sendInterviewRescheduledAlertEmail,
  sendRoundClearedAlertEmail,
  sendDocsRequiredAlertEmail,
  sendDocsApprovedAlertEmail,
  sendOfferLetterReleasedAlertEmail,
  isFaceToFaceRoundOrMode,
} from '@/lib/api/email'

export type EmailDispatchResult = { success: boolean; message: string }

async function resolveJobTitleFromRelation(
  relJobRaw: unknown,
  jobOpeningId?: string | null
): Promise<string> {
  const relJob = Array.isArray(relJobRaw) ? relJobRaw[0] : relJobRaw
  const joinedTitle = (relJob as { title?: string } | null | undefined)?.title
  if (joinedTitle) return joinedTitle
  if (jobOpeningId) {
    const { data: jobRow } = await supabase
      .from('job_openings')
      .select('title')
      .eq('id', jobOpeningId)
      .maybeSingle()
    if (jobRow?.title) return jobRow.title
  }
  return 'Open Position'
}

async function resolveCandidateContact(candidateId: string, preferredJobOpeningId?: string | null) {
  const { data: cand } = await supabase
    .from('candidates')
    .select('name, email, reference_id, temp_id, date_of_birth, job_opening_id, job_opening:job_openings(title)')
    .eq('id', candidateId)
    .maybeSingle()

  if (!cand) return null

  const effectiveJobId = preferredJobOpeningId || (cand as any).job_opening_id
  const jobTitle = await resolveJobTitleFromRelation((cand as any).job_opening, effectiveJobId)

  return {
    name: (cand as any).name || 'Candidate',
    email: ((cand as any).email || '').trim(),
    referenceId: (cand as any).reference_id || (cand as any).temp_id || candidateId.slice(0, 8).toUpperCase(),
    dateOfBirth: (cand as any).date_of_birth || undefined,
    jobTitle,
  }
}

async function dispatchCandidateStageMail(params: {
  statusOrStage: string
  candidateName: string
  candidateEmail: string
  referenceId: string
  dateOfBirth?: string
  jobTitle: string
  feedback?: string
}): Promise<EmailDispatchResult> {
  const sLower = (params.statusOrStage || '').trim().toLowerCase()
  if (sLower === 'pass' || sLower.startsWith('pass (')) {
    return sendCandidateStatusAlertEmail({
      candidateName: params.candidateName,
      candidateEmail: params.candidateEmail,
      jobTitle: params.jobTitle,
      referenceId: params.referenceId,
      dateOfBirth: params.dateOfBirth,
      status: 'Shortlisted',
      feedback: params.feedback,
    })
  }
  if (sLower === 'document collection' || sLower.includes('collect doc')) {
    return sendDocsRequiredAlertEmail({
      candidateName: params.candidateName,
      candidateEmail: params.candidateEmail,
      referenceId: params.referenceId,
      jobTitle: params.jobTitle,
    })
  }
  if (sLower === 'documents verified' || sLower.includes('docs verified') || sLower.includes('docs approved')) {
    return sendDocsApprovedAlertEmail({
      candidateName: params.candidateName,
      candidateEmail: params.candidateEmail,
      referenceId: params.referenceId,
      jobTitle: params.jobTitle,
    })
  }
  if (sLower.includes('offer sent') || sLower.includes('offered')) {
    return sendOfferLetterReleasedAlertEmail({
      candidateName: params.candidateName,
      candidateEmail: params.candidateEmail,
      referenceId: params.referenceId,
      jobTitle: params.jobTitle,
    })
  }
  return sendCandidateStatusAlertEmail({
    candidateName: params.candidateName,
    candidateEmail: params.candidateEmail,
    jobTitle: params.jobTitle,
    referenceId: params.referenceId,
    dateOfBirth: params.dateOfBirth,
    status: params.statusOrStage,
    feedback: params.feedback,
  })
}

// ---------- Performance ----------
export async function fetchPerformanceGoals(employeeId?: string) {
  try {
    let query = supabase
      .from('performance_goals')
      .select('*, employee:employees(first_name, last_name, employee_code)')
      .order('created_at', { ascending: false })
    if (employeeId) query = query.eq('employee_id', employeeId)
    const { data, error } = await query
    if (!error && data) return data as PerformanceGoal[]
  } catch (err) {
    console.error('fetchPerformanceGoals error:', err)
  }
  return []
}

export async function uploadGoalDocument(
  employeeId: string,
  file: File
): Promise<{ url: string; name: string; size: number }> {
  try {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
    const path = `goals/${employeeId}/${Date.now()}-${safeName}`
    const { data, error } = await supabase.storage.from('documents').upload(path, file)
    if (!error && data) {
      const { data: pubUrl } = supabase.storage.from('documents').getPublicUrl(path)
      return { url: pubUrl.publicUrl, name: file.name, size: file.size }
    }
  } catch (err) {
    console.warn('Storage bucket upload error, falling back to base64 Data URL:', err)
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      resolve({ url: reader.result as string, name: file.name, size: file.size })
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export async function createGoal(input: {
  employee_id: string
  title: string
  description?: string
  target?: string
  due_date?: string
  document_url?: string
  document_name?: string
}) {
  const { data: session } = await supabase.auth.getSession()

  let formattedDesc = input.description || ''
  if (input.document_url) {
    const docMeta = JSON.stringify({ url: input.document_url, name: input.document_name || 'Goal Document' })
    formattedDesc = `${formattedDesc} [DOC:${docMeta}]`.trim()
  }

  const payload: any = {
    employee_id: input.employee_id,
    title: input.title,
    description: formattedDesc || null,
    target: input.target || null,
    due_date: input.due_date || null,
    reviewer_id: session.session?.user.id ?? null,
    document_url: input.document_url || null,
    document_name: input.document_name || null,
  }

  let { data, error } = await supabase
    .from('performance_goals')
    .insert(payload)
    .select()
    .single()

  if (error) {
    delete payload.document_url
    delete payload.document_name
    const retryRes = await supabase
      .from('performance_goals')
      .insert(payload)
      .select()
      .single()
    if (retryRes.error) throw retryRes.error
    data = retryRes.data
  }

  return data as PerformanceGoal
}

export async function updateGoalDocument(id: string, document_url: string, document_name: string) {
  const { data: existing } = await supabase
    .from('performance_goals')
    .select('*')
    .eq('id', id)
    .maybeSingle()

  const docMeta = JSON.stringify({ url: document_url, name: document_name || 'Goal Document' })
  const cleanDesc = (existing?.description || '').replace(/\[DOC:(\{.*?\})\]/g, '').trim()
  const formattedDesc = `${cleanDesc} [DOC:${docMeta}]`.trim()

  const payload: any = {
    description: formattedDesc,
    document_url,
    document_name,
  }

  let { data, error } = await supabase
    .from('performance_goals')
    .update(payload)
    .eq('id', id)
    .select()
    .single()

  if (error) {
    delete payload.document_url
    delete payload.document_name
    const retryRes = await supabase
      .from('performance_goals')
      .update(payload)
      .eq('id', id)
      .select()
      .single()
    if (retryRes.error) throw retryRes.error
    data = retryRes.data
  }

  return data as PerformanceGoal
}

export async function updateGoalStatus(id: string, status: string) {
  const { data, error } = await supabase.from('performance_goals').update({ status }).eq('id', id).select().single()
  if (error) throw error
  return data as PerformanceGoal
}

export async function fetchPerformanceReviews(employeeId?: string) {
  try {
    let query = supabase
      .from('performance_reviews')
      .select('*, employee:employees(first_name, last_name, employee_code)')
      .order('created_at', { ascending: false })
    if (employeeId) query = query.eq('employee_id', employeeId)
    const { data, error } = await query
    if (!error && data) return data as PerformanceReview[]
  } catch (err) {
    console.error('fetchPerformanceReviews error:', err)
  }
  return []
}

export async function createReview(input: {
  employee_id: string
  period: string
  goals?: string
  rating?: number
  comments?: string
  cycle_level?: number
}) {
  const { data: session } = await supabase.auth.getSession()
  const nowIso = new Date().toISOString()
  const basePayload = {
    employee_id: input.employee_id,
    period: input.period,
    goals: input.goals || null,
    rating: input.rating || null,
    comments: input.comments || null,
    reviewer_id: session.session?.user.id ?? null,
    status: 'acknowledged',
    review_date: nowIso.slice(0, 10),
  }
  const fullPayload = {
    ...basePayload,
    cycle_level: input.cycle_level || 1,
  }

  let { data, error } = await supabase.from('performance_reviews').insert(fullPayload).select().single()
  if (error) {
    const fallbackPayload =
      error.code === '23503' || error.message?.includes('reviewer_id')
        ? { ...basePayload, reviewer_id: null }
        : basePayload
    const fallbackRes = await supabase.from('performance_reviews').insert(fallbackPayload).select().single()
    data = fallbackRes.data
    error = fallbackRes.error
  }
  if (error) throw error

  // Sync matching employee_assessments row so employee portal reflects HR review status immediately
  try {
    const ratingNum = Number(input.rating)
    const { data: existingAssessment } = await supabase
      .from('employee_assessments')
      .select('id')
      .eq('employee_id', input.employee_id)
      .eq('review_period', input.period)
      .maybeSingle()

    if (existingAssessment?.id) {
      await supabase
        .from('employee_assessments')
        .update({
          status: 'reviewed',
          ...(Number.isFinite(ratingNum) && ratingNum > 0
            ? {
                overall_score: ratingNum,
                overall_percentage: Math.min(100, Math.round((ratingNum / 5) * 100)),
              }
            : {}),
          reviewer_feedback: input.comments || null,
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', existingAssessment.id)
    }
  } catch (syncErr) {
    console.warn('employee_assessments review sync notice:', syncErr)
  }

  return data as PerformanceReview
}

// ---------- Recruitment ----------
export async function fetchJobOpenings(options?: { status?: string }) {
  try {
    let query = supabase
      .from('job_openings')
      .select('*, department:departments(*)')
      .order('created_at', { ascending: false })
    if (options?.status && options.status !== 'all') query = query.eq('status', options.status)
    const { data, error } = await query
    if (!error && data) return data as JobOpening[]
  } catch (err) {
    console.error('fetchJobOpenings error:', err)
  }
  return []
}

export async function createJobOpening(input: {
  title: string
  department_id?: string
  designation_id?: string
  openings_count: number
  location?: string
  job_type?: string
  experience_required?: string
  salary_range?: string
  description?: string
}) {
  const { data, error } = await supabase.from('job_openings').insert(input).select().single()
  if (error) throw error
  return data as JobOpening
}

export async function deleteJobOpening(id: string) {
  const { error } = await supabase.from('job_openings').delete().eq('id', id)
  if (error) throw error
}

export async function updateJobOpening(id: string, input: Partial<JobOpening>) {
  const { data, error } = await supabase.from('job_openings').update(input).eq('id', id).select().single()
  if (error) throw error
  return data as JobOpening
}

export const CANDIDATE_LIST_COLUMNS = [
  'id',
  'name',
  'email',
  'phone',
  'date_of_birth',
  'dob',
  'status',
  'stage',
  'category',
  'source',
  'temp_id',
  'reference_id',
  'ats_score',
  'applied_at',
  'updated_at',
  'notes',
  'job_opening_id',
  'exam_score',
  'exam_completed_at',
  'exam_started_at',
  'exam_feedback',
  'technical_interview_status',
  'technical_interview_feedback',
  'technical_interview_date',
  'hr_interview_status',
  'hr_interview_feedback',
  'hr_interview_date',
  'disqualified_at',
  'disqualified_reason',
  'converted_employee_id',
].join(', ')

export async function fetchCandidateResume(candidateId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from('candidates')
      .select('resume_url')
      .eq('id', candidateId)
      .maybeSingle()
    if (!error && data) {
      return data.resume_url || null
    }
  } catch (err) {
    console.warn('fetchCandidateResume error:', err)
  }
  return null
}

export async function fetchCandidates(jobOpeningId?: string): Promise<Candidate[]> {
  try {
    const candQuery = (async () => {
      let q = supabase
        .from('candidates')
        .select(CANDIDATE_LIST_COLUMNS)
        .limit(300)
      if (jobOpeningId) q = q.eq('job_opening_id', jobOpeningId)
      return q
    })()

    const jobsQuery = (async () => {
      return supabase.from('job_openings').select('id, title, department_id, location, job_type')
    })()

    const [candRes, jobsRes] = await Promise.all([candQuery, jobsQuery])

    if (!candRes.error && candRes.data) {
      const jobMap = new Map((jobsRes.data || []).map((j: any) => [j.id, j]))
      const cands = candRes.data.map((c: any) => ({
        ...c,
        job_opening: c.job_opening_id ? jobMap.get(c.job_opening_id) || null : null,
      })) as Candidate[]

      // Sort in memory by applied_at desc
      cands.sort((a, b) => {
        const timeA = new Date(a.applied_at || a.updated_at || 0).getTime()
        const timeB = new Date(b.applied_at || b.updated_at || 0).getTime()
        return timeB - timeA
      })

      return cands
    }

    if (candRes.error) {
      console.warn('fetchCandidates primary query warning, attempting fallback:', candRes.error.message)
      const fallback = await supabase.from('candidates').select('*').limit(50)
      if (!fallback.error && fallback.data) {
        return fallback.data as Candidate[]
      }
    }
  } catch (err) {
    console.error('fetchCandidates error:', err)
  }

  return []
}

export async function createCandidate(input: {
  name: string
  email: string
  phone?: string
  date_of_birth?: string
  dob?: string
  job_opening_id?: string
  status?: string
  resume_url?: string
  cover_letter?: string
  rating?: number
  source?: string
  reference_id?: string
  temp_id?: string
  ats_score?: number
  notes?: string
  skipEmail?: boolean
}) {
  const { skipEmail, ...candInput } = input
  const refId = candInput.reference_id || candInput.temp_id || `CAND-${Math.random().toString(36).substring(2, 8).toUpperCase()}`
  const atsScore = candInput.ats_score || Math.floor(Math.random() * 35) + 65
  const dobVal = candInput.date_of_birth || candInput.dob || '2000-01-01'

  const baseCandidate = {
    name: candInput.name,
    email: candInput.email,
    phone: candInput.phone || null,
    job_opening_id: candInput.job_opening_id || null,
    status: candInput.status || 'applied',
    stage: candInput.status || 'Applied',
    source: candInput.source || `HR Entry (ATS: ${atsScore}) | Ref: ${refId}`,
    resume_url: candInput.resume_url || null,
    cover_letter: candInput.cover_letter || null,
    date_of_birth: dobVal,
    dob: dobVal,
    notes: candInput.notes || null,
  }

  const fullCandidate = {
    ...baseCandidate,
    reference_id: refId,
    temp_id: refId,
    ats_score: atsScore,
    category: 'Fresher',
    password: dobVal,
  }

  let { data, error } = await supabase.from('candidates').insert(fullCandidate).select('*, job_opening:job_openings(title)').single()
  if (error) {
    const fallbackRes = await supabase.from('candidates').insert(baseCandidate).select('*, job_opening:job_openings(title)').single()
    data = fallbackRes.data
    error = fallbackRes.error
  }

  if (error) throw error

  // Dispatch application credentials email to the candidate unless handled by caller
  let emailResult: EmailDispatchResult | undefined
  if (!skipEmail) {
    try {
      if (data?.email) {
        const jobTitle = await resolveJobTitleFromRelation((data as any).job_opening, (data as any).job_opening_id || candInput.job_opening_id)
        const isDirectDocs = (data.status || '').toLowerCase() === 'document collection'
        emailResult = isDirectDocs
          ? await sendDocsRequiredAlertEmail({
              candidateName: data.name,
              candidateEmail: data.email,
              jobTitle,
              referenceId: refId,
            })
          : await sendCandidateApplicationEmail({
              candidateName: data.name,
              candidateEmail: data.email,
              jobTitle,
              referenceId: refId,
              dateOfBirth: dobVal,
            })
      }
    } catch (mailErr: any) {
      console.warn('Candidate application credentials email error:', mailErr)
      emailResult = { success: false, message: mailErr?.message || 'Failed to dispatch application credentials email' }
    }
  }

  return { ...(data as Candidate), emailResult } as Candidate & { emailResult?: EmailDispatchResult }
}

export async function updateCandidateStatus(
  id: string,
  status: string,
  notes?: string,
  skipEmail = false
): Promise<Candidate & { emailResult?: EmailDispatchResult }> {
  const payload: Record<string, unknown> = {
    status,
    stage: status,
    updated_at: new Date().toISOString(),
  }
  if (notes !== undefined) {
    payload.notes = notes
  }

  const { data, error } = await supabase
    .from('candidates')
    .update(payload)
    .eq('id', id)
    .select('*, job_opening:job_openings(title)')
    .single()
  if (error) throw error

  let emailResult: EmailDispatchResult | undefined
  if (!skipEmail && data?.email) {
    try {
      const refId = data.reference_id || data.temp_id || data.id.slice(0, 8).toUpperCase()
      const jobTitle = await resolveJobTitleFromRelation((data as any).job_opening, (data as any).job_opening_id)
      emailResult = await dispatchCandidateStageMail({
        statusOrStage: status,
        candidateName: data.name,
        candidateEmail: data.email,
        referenceId: refId,
        dateOfBirth: data.date_of_birth || undefined,
        jobTitle,
        feedback: notes || undefined,
      })
    } catch (emailErr: any) {
      console.warn('Status change email alert notice:', emailErr)
      emailResult = { success: false, message: emailErr?.message || 'Failed to dispatch status update email' }
    }
  }

  return { ...(data as Candidate), emailResult }
}

export async function updateCandidateStage(
  id: string,
  stage: string,
  rating?: number,
  notes?: string
): Promise<Candidate & { emailResult?: EmailDispatchResult }> {
  const { data, error } = await supabase
    .from('candidates')
    .update({ stage, status: stage, rating: rating ?? null, notes: notes ?? null, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*, job_opening:job_openings(title)')
    .single()
  if (error) throw error

  let emailResult: EmailDispatchResult | undefined
  if (data?.email) {
    try {
      const refId = data.reference_id || data.temp_id || data.id.slice(0, 8).toUpperCase()
      const jobTitle = await resolveJobTitleFromRelation((data as any).job_opening, (data as any).job_opening_id)
      emailResult = await dispatchCandidateStageMail({
        statusOrStage: stage,
        candidateName: data.name,
        candidateEmail: data.email,
        referenceId: refId,
        dateOfBirth: data.date_of_birth || undefined,
        jobTitle,
        feedback: notes || undefined,
      })
    } catch (err: any) {
      console.warn('updateCandidateStage email error:', err)
      emailResult = { success: false, message: err?.message || 'Failed to dispatch stage update email' }
    }
  }

  return { ...(data as Candidate), emailResult }
}

export async function deleteCandidate(id: string) {
  const { error } = await supabase.from('candidates').delete().eq('id', id)
  if (error) throw error
}

export function parseInterviewRecord(row: any): Interview {
  let reschedule_reason = row.reschedule_reason || null
  let reschedule_preferred_time = row.reschedule_preferred_time || null
  let reschedule_admin_note = row.reschedule_admin_note || null

  if (row.feedback && typeof row.feedback === 'string' && row.feedback.includes('[RESCHEDULE_REQ:')) {
    const match = row.feedback.match(/\[RESCHEDULE_REQ:\s*preferred=([^|]*)\|reason=([^\]]*)\]/)
    if (match) {
      if (!reschedule_preferred_time) reschedule_preferred_time = match[1]?.trim()
      if (!reschedule_reason) reschedule_reason = match[2]?.trim()
    }
  }

  return {
    ...row,
    reschedule_reason,
    reschedule_preferred_time,
    reschedule_admin_note,
  } as Interview
}

export async function fetchInterviews(): Promise<Interview[]> {
  try {
    const { data, error } = await supabase
      .from('interviews')
      .select('*, candidate:candidates(id, name, email, phone, notes, exam_started_at, exam_completed_at, temp_id, reference_id), job_opening:job_openings(title), interviewer:employees(first_name, last_name)')
      .order('scheduled_at', { ascending: false })
    if (!error && data !== null) {
      return data.map(parseInterviewRecord)
    }
  } catch (err) {
    console.error('fetchInterviews error:', err)
  }
  return []
}

export async function createInterview(input: {
  candidate_id: string
  job_opening_id?: string
  interviewer_id?: string
  round?: string
  scheduled_at: string
  mode?: string
  meeting_link?: string
  exam_link?: string
  screening_duration_mins?: number
  direct_docs?: boolean
  skipEmail?: boolean
}): Promise<Interview & { emailResult?: EmailDispatchResult }> {
  const { screening_duration_mins, direct_docs, skipEmail, ...dbInsertInput } = input
  const { data, error } = await supabase.from('interviews').insert(dbInsertInput).select().single()
  if (error) throw error

  const roundLower = (input.round || '').toLowerCase()
  const isF2f = isFaceToFaceRoundOrMode(input.mode, input.round)
  const isScreening = !isF2f && (roundLower.includes('screen') || roundLower.includes('exam') || roundLower.includes('round 1'))
  const isHrRound = !isF2f && roundLower.includes('hr')

  // Sync candidate record so Candidate Portal displays the scheduled interview & meeting link immediately
  try {
    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    }
    if (direct_docs) {
      const existingNotes = (await supabase.from('candidates').select('notes').eq('id', input.candidate_id).maybeSingle())?.data?.notes || ''
      let newNotes = existingNotes
      if (isF2f && !newNotes.includes('[FACE_TO_FACE: true]')) newNotes = `${newNotes}\n[FACE_TO_FACE: true]`.trim()
      if (!newNotes.includes('[DIRECT_DOCS: true]')) newNotes = `${newNotes}\n[DIRECT_DOCS: true]`.trim()
      if (!newNotes.includes('[DOCS_REQUESTED: true]')) newNotes = `${newNotes}\n[DOCS_REQUESTED: true]`.trim()
      updatePayload.status = 'Document Collection'
      updatePayload.stage = 'Document Collection'
      updatePayload.notes = newNotes
    } else if (isF2f) {
      updatePayload.status = 'Face-to-Face Scheduled'
      updatePayload.stage = 'Face-to-Face Scheduled'
      const existingNotes = (await supabase.from('candidates').select('notes').eq('id', input.candidate_id).maybeSingle())?.data?.notes || ''
      let newNotes = existingNotes
      if (!newNotes.includes('[FACE_TO_FACE: true]')) {
        newNotes = `${newNotes}\n[FACE_TO_FACE: true]`.trim()
      }
      updatePayload.notes = newNotes
    } else if (isScreening) {
      updatePayload.status = 'Screening'
      updatePayload.stage = 'Screening'
      const existingNotes = (await supabase.from('candidates').select('notes').eq('id', input.candidate_id).maybeSingle())?.data?.notes || ''
      const clampedMins = Math.min(SCREENING_MAX_DURATION_MINS, Math.max(1, Math.round(Number(screening_duration_mins) || SCREENING_MAX_DURATION_MINS)))
      updatePayload.notes = mergeScreeningConfigIntoNotes(existingNotes, {
        durationMins: clampedMins,
        scheduledAt: input.scheduled_at,
      })
    } else if (isHrRound) {
      updatePayload.status = 'HR Round'
      updatePayload.stage = 'HR Round'
    } else {
      updatePayload.status = 'Interview Scheduled'
      updatePayload.stage = 'Interview Scheduled'
    }
    await supabase.from('candidates').update(updatePayload).eq('id', input.candidate_id)
  } catch (syncErr) {
    console.warn('Candidate interview sync notice:', syncErr)
  }

  // Queue and await email invitation independently so candidate sync errors never drop emails
  let emailResult: EmailDispatchResult | undefined
  if (!skipEmail) {
    try {
      const cand = await resolveCandidateContact(input.candidate_id, input.job_opening_id)
      if (cand?.email) {
        emailResult = await sendInterviewScheduledAlertEmail({
          candidateName: cand.name,
          candidateEmail: cand.email,
          referenceId: cand.referenceId,
          dateOfBirth: cand.dateOfBirth,
          jobTitle: cand.jobTitle,
          roundName: input.round || (isF2f ? 'Face-to-Face Interview' : 'Technical'),
          scheduledAt: input.scheduled_at,
          mode: input.mode || (isF2f ? 'face_to_face' : 'online'),
          meetingLink: input.meeting_link || input.exam_link || undefined,
          directDocs: Boolean(direct_docs),
        })
      }
    } catch (mailErr: any) {
      console.warn('Interview scheduled email notice:', mailErr)
      emailResult = { success: false, message: mailErr?.message || 'Failed to dispatch scheduled interview email' }
    }
  }

  return { ...(data as Interview), emailResult }
}

export async function updateInterviewStatus(
  id: string,
  status: string,
  feedback?: string,
  rating?: number,
  metrics?: Record<string, number>,
  skipEmail = false
) {
  let combinedFeedback = feedback?.trim() || ''
  if (metrics && Object.keys(metrics).length > 0) {
    const metricSummary = `[Scorecard: Tech ${metrics.technical || 5}/5, Problem Solving ${metrics.problemSolving || 5}/5, Comm ${metrics.communication || 5}/5, Fit ${metrics.culturalFit || 5}/5]`
    combinedFeedback = combinedFeedback ? `${metricSummary} — ${combinedFeedback}` : metricSummary
  }

  const updateFields: Record<string, unknown> = {
    status,
    feedback: combinedFeedback || null,
    rating: rating ?? null,
    metrics: metrics ?? null,
  }

  const { data, error } = await supabase
    .from('interviews')
    .update(updateFields)
    .eq('id', id)
    .select()
    .single()
  if (error) throw error

  try {
    if (data?.candidate_id) {
      const roundLower = (data.round || '').toLowerCase()
      const statusLower = status.toLowerCase()
      const isDocCollection = statusLower === 'document collection' || statusLower.includes('document')
      const isPassed = statusLower === 'passed' || statusLower === 'completed' || isDocCollection
      const isFailed = statusLower === 'failed'
      let candStatus = 'In Review'

      const candUpdate: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
      }

      const modeLower = (data.mode || '').toLowerCase()
      const isF2f = modeLower.includes('face') || modeLower === 'face_to_face' || roundLower.includes('face') || roundLower.includes('in-person')

      if (isDocCollection) {
        candStatus = 'Document Collection'
        candUpdate.technical_interview_status = 'passed'
        candUpdate.hr_interview_status = 'passed'
        const existingNotes = (await supabase.from('candidates').select('notes').eq('id', data.candidate_id).maybeSingle())?.data?.notes || ''
        let newNotes = existingNotes
        if (isF2f && !newNotes.includes('[FACE_TO_FACE: true]')) newNotes = `${newNotes}\n[FACE_TO_FACE: true]`.trim()
        if (isF2f && !newNotes.includes('[F2F_PASSED: true]')) newNotes = `${newNotes}\n[F2F_PASSED: true]`.trim()
        if (!newNotes.includes('[DIRECT_DOCS: true]')) newNotes = `${newNotes}\n[DIRECT_DOCS: true]`.trim()
        if (!newNotes.includes('[DOCS_REQUESTED: true]')) newNotes = `${newNotes}\n[DOCS_REQUESTED: true]`.trim()
        candUpdate.notes = newNotes
      } else if (isF2f) {
        if (isPassed) {
          candStatus = 'Face-to-Face Cleared'
          candUpdate.technical_interview_status = 'passed'
          candUpdate.hr_interview_status = 'passed'
          candUpdate.technical_interview_feedback = combinedFeedback || 'Face-to-face round cleared.'
          candUpdate.hr_interview_feedback = combinedFeedback || 'Face-to-face round cleared.'
          const existingNotes = (await supabase.from('candidates').select('notes').eq('id', data.candidate_id).maybeSingle())?.data?.notes || ''
          let newNotes = existingNotes
          if (!newNotes.includes('[FACE_TO_FACE: true]')) newNotes = `${newNotes}\n[FACE_TO_FACE: true]`.trim()
          if (!newNotes.includes('[F2F_PASSED: true]')) newNotes = `${newNotes}\n[F2F_PASSED: true]`.trim()
          candUpdate.notes = newNotes
        } else if (isFailed) {
          candStatus = 'Rejected'
          candUpdate.technical_interview_status = 'failed'
          candUpdate.hr_interview_status = 'failed'
          candUpdate.technical_interview_feedback = combinedFeedback || 'Face-to-face round not cleared.'
        }
      } else if (roundLower.includes('screen') || roundLower.includes('exam') || roundLower.includes('round 1')) {
        if (isPassed) {
          candStatus = 'Shortlisted'
          candUpdate.exam_score = rating ? rating * 20 : 90
          candUpdate.exam_feedback = combinedFeedback || 'Screening round passed successfully.'
        } else if (isFailed) {
          candStatus = 'Rejected'
          candUpdate.exam_feedback = combinedFeedback || 'Screening round not cleared.'
        }
      } else if (roundLower.includes('hr') || roundLower.includes('round 3')) {
        if (isPassed) {
          candStatus = 'Document Collection'
          candUpdate.hr_interview_status = 'passed'
          candUpdate.hr_interview_feedback = combinedFeedback || 'HR round cleared successfully.'
          const existingNotes = (await supabase.from('candidates').select('notes').eq('id', data.candidate_id).maybeSingle())?.data?.notes || ''
          let newNotes = existingNotes
          if (!newNotes.includes('[DOCS_REQUESTED: true]')) newNotes = `${newNotes}\n[DOCS_REQUESTED: true]`.trim()
          candUpdate.notes = newNotes
        } else if (isFailed) {
          candStatus = 'Rejected'
          candUpdate.hr_interview_status = 'failed'
          candUpdate.hr_interview_feedback = combinedFeedback || 'HR round not cleared.'
        }
      } else {
        // Technical
        if (isPassed) {
          candStatus = 'HR Round'
          candUpdate.technical_interview_status = 'passed'
          candUpdate.technical_interview_feedback = combinedFeedback || 'Technical round cleared successfully.'
        } else if (isFailed) {
          candStatus = 'Rejected'
          candUpdate.technical_interview_status = 'failed'
          candUpdate.technical_interview_feedback = combinedFeedback || 'Technical round not cleared.'
        }
      }

      candUpdate.status = candStatus
      candUpdate.stage = candStatus

      await supabase.from('candidates').update(candUpdate).eq('id', data.candidate_id)
    }
  } catch (syncErr) {
    console.warn('Candidate status sync notice:', syncErr)
  }

  let emailResult: EmailDispatchResult | undefined
  if (!skipEmail && data?.candidate_id) {
    try {
      const roundLower = (data.round || '').toLowerCase()
      const statusLower = status.toLowerCase()
      const isDocCollection = statusLower === 'document collection' || statusLower.includes('document')
      const isPassed = statusLower === 'passed' || statusLower === 'completed' || isDocCollection
      const isFailed = statusLower === 'failed'
      const isCancelled = statusLower === 'cancelled'
      const isScheduled = statusLower === 'scheduled'
      const isF2f = isFaceToFaceRoundOrMode(data.mode, data.round)

      const cand = await resolveCandidateContact(data.candidate_id, data.job_opening_id)
      if (cand?.email) {
        if (isDocCollection || (!isF2f && isPassed && (roundLower.includes('hr') || roundLower.includes('round 3')))) {
          emailResult = await sendDocsRequiredAlertEmail({
            candidateName: cand.name,
            candidateEmail: cand.email,
            referenceId: cand.referenceId,
            jobTitle: cand.jobTitle,
          })
        } else if (isPassed) {
          const nextStep = isF2f
            ? 'Document Collection — Our HR team will send you the document collection request next to upload your verification documents in the Candidate Portal.'
            : roundLower.includes('screen') || roundLower.includes('exam')
            ? 'Technical Interview Round'
            : roundLower.includes('tech')
            ? 'HR Interview Round'
            : 'Document Collection'

          emailResult = await sendRoundClearedAlertEmail({
            candidateName: cand.name,
            candidateEmail: cand.email,
            referenceId: cand.referenceId,
            jobTitle: cand.jobTitle,
            roundName: data.round || (isF2f ? 'Face-to-Face Interview' : 'Evaluation Round'),
            nextStep,
            feedback: combinedFeedback || undefined,
          })
        } else if (isFailed) {
          emailResult = await sendCandidateStatusAlertEmail({
            candidateName: cand.name,
            candidateEmail: cand.email,
            referenceId: cand.referenceId,
            dateOfBirth: cand.dateOfBirth,
            jobTitle: cand.jobTitle,
            status: 'Rejected',
            feedback: combinedFeedback || undefined,
          })
        } else if (isCancelled) {
          emailResult = await sendCandidateStatusAlertEmail({
            candidateName: cand.name,
            candidateEmail: cand.email,
            referenceId: cand.referenceId,
            dateOfBirth: cand.dateOfBirth,
            jobTitle: cand.jobTitle,
            status: 'Interview Cancelled',
            reason: combinedFeedback || `Your ${data.round || 'scheduled'} interview has been cancelled. Our HR team will reach out with further updates.`,
          })
        } else if (isScheduled) {
          emailResult = await sendInterviewScheduledAlertEmail({
            candidateName: cand.name,
            candidateEmail: cand.email,
            referenceId: cand.referenceId,
            dateOfBirth: cand.dateOfBirth,
            jobTitle: cand.jobTitle,
            roundName: data.round || (isF2f ? 'Face-to-Face Interview' : 'Interview'),
            scheduledAt: data.scheduled_at,
            mode: data.mode || (isF2f ? 'face_to_face' : 'online'),
            meetingLink: data.meeting_link || undefined,
          })
        }
      }
    } catch (mailErr: any) {
      console.warn('Interview status email notice:', mailErr)
      emailResult = { success: false, message: mailErr?.message || 'Failed to dispatch interview status email' }
    }
  }

  return { ...(data as Interview), emailResult }
}

export async function rescheduleInterview(input: {
  id: string
  scheduled_at: string
  meeting_link?: string
  exam_link?: string
  admin_note?: string
  action: 'approve' | 'reschedule' | 'decline'
}): Promise<Interview & { emailResult?: EmailDispatchResult }> {
  const isDecline = input.action === 'decline'

  const { data: currentIv } = await supabase
    .from('interviews')
    .select('feedback')
    .eq('id', input.id)
    .maybeSingle()

  const cleanFb = (currentIv?.feedback || '').replace(/\[RESCHEDULE_REQ:[^\]]*\]/g, '').trim()
  const noteTag = input.admin_note ? `[HR Note: ${input.admin_note}]` : ''
  const finalFb = cleanFb ? (noteTag ? `${cleanFb} — ${noteTag}` : cleanFb) : (noteTag || null)

  const updateFields: Record<string, unknown> = {
    reschedule_requested: false,
    reschedule_status: isDecline ? 'rejected' : 'accepted',
    feedback: finalFb,
  }

  if (!isDecline) {
    updateFields.scheduled_at = input.scheduled_at
    if (input.meeting_link) updateFields.meeting_link = input.meeting_link
    if (input.exam_link) updateFields.exam_link = input.exam_link
    updateFields.status = 'scheduled'
  } else {
    updateFields.status = 'cancelled'
  }

  const { data, error } = await supabase
    .from('interviews')
    .update(updateFields)
    .eq('id', input.id)
    .select('*, candidate:candidates(name, email, reference_id, temp_id, phone), job_opening:job_openings(title)')
    .single()
  if (error) throw error

  // Sync candidate record notes & timestamp independently
  try {
    if (data?.candidate_id) {
      const { data: candRow } = await supabase.from('candidates').select('notes').eq('id', data.candidate_id).maybeSingle()
      const noteEntry = isDecline
        ? `[HR Declined Reschedule: ${data.round}]`
        : `[HR Approved Reschedule: ${data.round} to ${input.scheduled_at}]`
      const updatedNotes = candRow?.notes ? `${candRow.notes}\n${noteEntry}` : noteEntry

      const candPatch: Record<string, unknown> = {
        updated_at: new Date().toISOString(),
        notes: updatedNotes,
      }
      if (isDecline) {
        candPatch.status = 'Rejected'
        candPatch.stage = 'Rejected'
      }
      await supabase.from('candidates').update(candPatch).eq('id', data.candidate_id)
    }
  } catch (syncErr) {
    console.warn('Candidate reschedule sync error:', syncErr)
  }

  // Dispatch & await reschedule email alert to candidate reliably
  let emailResult: EmailDispatchResult | undefined
  try {
    const joinedCand = Array.isArray((data as any)?.candidate) ? (data as any).candidate[0] : (data as any)?.candidate
    const joinedJob = Array.isArray((data as any)?.job_opening) ? (data as any).job_opening[0] : (data as any)?.job_opening
    let candEmail = (joinedCand?.email || '').trim()
    let candName = joinedCand?.name || 'Candidate'
    let refId = joinedCand?.reference_id || joinedCand?.temp_id || ''
    let jobTitle = joinedJob?.title || ''

    if ((!candEmail || !jobTitle) && data?.candidate_id) {
      const fallback = await resolveCandidateContact(data.candidate_id, data.job_opening_id)
      if (fallback) {
        candEmail = candEmail || fallback.email
        candName = candName === 'Candidate' ? fallback.name : candName
        refId = refId || fallback.referenceId
        jobTitle = jobTitle || fallback.jobTitle
      }
    }

    if (candEmail) {
      if (!isDecline) {
        emailResult = await sendInterviewRescheduledAlertEmail({
          candidateName: candName,
          candidateEmail: candEmail,
          referenceId: refId,
          jobTitle: jobTitle || 'Open Position',
          roundName: data.round || 'Interview',
          scheduledAt: input.scheduled_at,
          mode: data.mode || (isFaceToFaceRoundOrMode(data.mode, data.round) ? 'face_to_face' : 'online'),
          meetingLink: input.meeting_link || data.meeting_link || undefined,
          adminNote: input.admin_note || undefined,
          isCandidateRequest: input.action === 'approve',
        })
      } else {
        emailResult = await sendCandidateStatusAlertEmail({
          candidateName: candName,
          candidateEmail: candEmail,
          referenceId: refId,
          jobTitle: jobTitle || 'Open Position',
          status: 'Rejected',
          reason: input.admin_note || 'Interview reschedule request could not be accommodated.',
        })
      }
    }
  } catch (mailErr: any) {
    console.warn('Reschedule email dispatch notice:', mailErr)
    emailResult = { success: false, message: mailErr?.message || 'Failed to dispatch reschedule email' }
  }

  return { ...parseInterviewRecord(data), emailResult }
}

export async function fetchOffers(): Promise<Offer[]> {
  try {
    const { data, error } = await supabase
      .from('offers')
      .select('*, candidate:candidates(id, name, email, reference_id, temp_id, phone, notes), job_opening:job_openings(title)')
      .order('created_at', { ascending: false })
    if (!error && data !== null) {
      return (data as any[]).map((o) => {
        let bondVal = 'No Bond'
        let relocVal = 'Yes'
        let pdfUrl: string | null = null
        let termsText: string | null = null

        if (o.offer_letter_url) {
          try {
            const parsed = JSON.parse(o.offer_letter_url)
            if (parsed.bond) bondVal = parsed.bond
            if (parsed.relocation) relocVal = parsed.relocation
            if (parsed.pdf_url) pdfUrl = parsed.pdf_url
            if (parsed.terms_conditions) termsText = parsed.terms_conditions
          } catch {
            if (o.offer_letter_url.startsWith('http') || o.offer_letter_url.startsWith('data:')) {
              pdfUrl = o.offer_letter_url
            } else if (o.offer_letter_url.includes('Bond:')) {
              const match = o.offer_letter_url.match(/Bond:\s*([^|,\n]+)/)
              if (match) bondVal = match[1].trim()
            }
          }
        } else if (o.candidate?.notes && o.candidate.notes.includes('Bond:')) {
          const match = o.candidate.notes.match(/Bond:\s*([^|,\n]+)/)
          if (match) bondVal = match[1].trim()
        }
        return {
          ...o,
          bond_terms: bondVal,
          bond_agreed: bondVal !== 'No' && bondVal !== 'No Bond',
          relocation_support: relocVal,
          relocation_agreed: relocVal !== 'No',
          pdf_url: pdfUrl,
          terms_conditions: termsText,
        } as Offer
      })
    }
  } catch (err) {
    console.error('fetchOffers error:', err)
  }
  return []
}

export async function createOffer(input: {
  candidate_id: string
  job_opening_id?: string
  salary_offered?: number
  joining_date?: string
  status?: string
  relocation_agreed?: boolean
  bond_agreed?: boolean
  bond?: string
  relocation?: string
  offer_pdf_url?: string
  terms_conditions?: string
}) {
  const { data: session } = await supabase.auth.getSession()
  const bondText = input.bond || (input.bond_agreed ? 'Bond Required' : 'No Bond')
  const relocText = input.relocation || (input.relocation_agreed === false ? 'No' : 'Yes')
  const letterMeta = JSON.stringify({
    bond: bondText,
    relocation: relocText,
    pdf_url: input.offer_pdf_url || null,
    terms_conditions: input.terms_conditions || null,
  })

  // Determine a valid employee id for issued_by to satisfy offers_issued_by_fkey
  let issuedBy: string | null = null
  const authUserId = session.session?.user?.id
  if (authUserId) {
    // Check if this id exists in employees table
    const { data: empMatch } = await supabase
      .from('employees')
      .select('id')
      .or(`id.eq.${authUserId},user_id.eq.${authUserId}`)
      .limit(1)
      .maybeSingle()

    if (empMatch?.id) {
      issuedBy = empMatch.id
    }
  }

  // If not found, try to find an admin or HR employee in employees table, or leave null
  if (!issuedBy) {
    const { data: fallbackEmp } = await supabase
      .from('employees')
      .select('id')
      .ilike('email', '%hr@%')
      .limit(1)
      .maybeSingle()
    if (fallbackEmp?.id) {
      issuedBy = fallbackEmp.id
    }
  }

  const payload: Record<string, unknown> = {
    candidate_id: input.candidate_id,
    job_opening_id: input.job_opening_id || null,
    salary_offered: input.salary_offered ?? null,
    joining_date: input.joining_date || null,
    status: input.status || 'issued',
    issued_by: issuedBy,
    offer_letter_url: letterMeta,
  }

  // Attempt insert with issued_by; if foreign key still complains, fall back to null
  let data: any = null
  const { data: insertedData, error } = await supabase
    .from('offers')
    .insert(payload)
    .select()
    .single()

  if (error) {
    if (error.message?.includes('offers_issued_by_fkey') || error.code === '23503') {
      const fallbackPayload = { ...payload, issued_by: null }
      const { data: retryData, error: retryError } = await supabase
        .from('offers')
        .insert(fallbackPayload)
        .select()
        .single()
      if (retryError) throw retryError
      data = retryData
    } else {
      throw error
    }
  } else {
    data = insertedData
  }

  try {
    const existingNotes = (await supabase.from('candidates').select('notes').eq('id', input.candidate_id).maybeSingle())?.data?.notes || ''
    const cleanNotes = existingNotes.replace(/\[Offer Terms\][^|\n]+(?:\|[^|\n]+)?/g, '').trim()
    const offerMetaNote = `[Offer Terms] Bond: ${bondText} | Relocation: ${relocText}`
    const updatedNotes = cleanNotes ? `${cleanNotes}\n${offerMetaNote}\n[OFFER_RELEASED: true]` : `${offerMetaNote}\n[OFFER_RELEASED: true]`

    await supabase.from('candidates').update({
      status: 'offered',
      stage: 'Offer Sent',
      notes: updatedNotes,
      updated_at: new Date().toISOString(),
    }).eq('id', input.candidate_id)
  } catch (candErr) {
    console.warn('Candidate offer sync notice:', candErr)
  }

  // Forward & await offer letter released email alert to candidate
  let emailResult: EmailDispatchResult | undefined
  try {
    const cand = await resolveCandidateContact(input.candidate_id, input.job_opening_id)
    if (cand?.email) {
      const bondMatch = bondText.match(/(\d+)/)
      const serviceBondYears = bondMatch ? Number(bondMatch[1]) : null
      emailResult = await sendOfferLetterReleasedAlertEmail({
        candidateName: cand.name,
        candidateEmail: cand.email,
        referenceId: cand.referenceId,
        jobTitle: cand.jobTitle,
        salaryOffered: input.salary_offered,
        joiningDate: input.joining_date,
        serviceBondYears,
      })
    }
  } catch (mailErr: any) {
    console.warn('Offer creation email dispatch notice:', mailErr)
    emailResult = { success: false, message: mailErr?.message || 'Failed to dispatch offer letter email' }
  }

  return {
    ...data,
    bond_terms: bondText,
    bond_agreed: bondText !== 'No' && bondText !== 'No Bond',
    relocation_support: relocText,
    relocation_agreed: relocText !== 'No',
    offer_letter_url: letterMeta,
    pdf_url: input.offer_pdf_url || null,
    terms_conditions: input.terms_conditions || null,
    emailResult,
  } as Offer & { emailResult?: EmailDispatchResult }
}

export async function updateOfferStatus(
  id: string,
  status: string
): Promise<Offer & { emailResult?: EmailDispatchResult }> {
  const { data, error } = await supabase
    .from('offers')
    .update({ status })
    .eq('id', id)
    .select('*, candidate:candidates(name, email, reference_id, temp_id, job_opening:job_openings(title))')
    .single()
  if (error) throw error

  let emailResult: EmailDispatchResult | undefined
  const statusNorm = (status || '').trim().toLowerCase()
  try {
    if (data?.candidate_id) {
      if (statusNorm === 'issued' || statusNorm === 'released') {
        await supabase
          .from('candidates')
          .update({ status: 'offered', stage: 'Offer Sent', updated_at: new Date().toISOString() })
          .eq('id', data.candidate_id)
      } else if (statusNorm === 'accepted') {
        await supabase
          .from('candidates')
          .update({ status: 'Hired', stage: 'Hired', updated_at: new Date().toISOString() })
          .eq('id', data.candidate_id)
      } else if (statusNorm === 'declined' || statusNorm === 'withdrawn') {
        const nextStage = statusNorm === 'declined' ? 'Offer Declined' : 'Offer Withdrawn'
        await supabase
          .from('candidates')
          .update({ status: nextStage, stage: nextStage, updated_at: new Date().toISOString() })
          .eq('id', data.candidate_id)
      }
    }
  } catch {}

  try {
    const candJoin = Array.isArray((data as any)?.candidate) ? (data as any).candidate[0] : (data as any)?.candidate
    const cand = candJoin?.email
      ? {
          name: candJoin.name || 'Candidate',
          email: candJoin.email.trim(),
          referenceId: candJoin.reference_id || candJoin.temp_id || '',
          jobTitle: candJoin.job_opening?.title || 'Open Position',
        }
      : data?.candidate_id
        ? await resolveCandidateContact(data.candidate_id, data.job_opening_id)
        : null

    if (cand?.email) {
      if (statusNorm === 'issued' || statusNorm === 'released') {
        emailResult = await sendOfferLetterReleasedAlertEmail({
          candidateName: cand.name,
          candidateEmail: cand.email,
          referenceId: cand.referenceId,
          jobTitle: cand.jobTitle,
          salaryOffered: data.salary_offered,
          joiningDate: data.joining_date,
        })
      } else if (statusNorm === 'accepted') {
        emailResult = await sendCandidateStatusAlertEmail({
          candidateName: cand.name,
          candidateEmail: cand.email,
          referenceId: cand.referenceId,
          jobTitle: cand.jobTitle,
          status: 'Hired',
        })
      } else if (statusNorm === 'declined' || statusNorm === 'withdrawn') {
        const label = statusNorm === 'declined' ? 'Offer Declined' : 'Offer Withdrawn'
        emailResult = await sendCandidateStatusAlertEmail({
          candidateName: cand.name,
          candidateEmail: cand.email,
          referenceId: cand.referenceId,
          jobTitle: cand.jobTitle,
          status: label,
          reason:
            statusNorm === 'withdrawn'
              ? 'The employment offer has been withdrawn by our hiring team.'
              : 'We have recorded that the employment offer was declined.',
        })
      } else {
        emailResult = await sendCandidateStatusAlertEmail({
          candidateName: cand.name,
          candidateEmail: cand.email,
          referenceId: cand.referenceId,
          jobTitle: cand.jobTitle,
          status: `Offer ${status}`,
        })
      }
    }
  } catch (mailErr: any) {
    console.warn('Offer status update email notice:', mailErr)
    emailResult = { success: false, message: mailErr?.message || 'Failed to dispatch offer status email' }
  }

  return { ...(data as Offer), emailResult }
}

// ---------- Audit ----------
export async function fetchAuditLogs() {
  try {
    const { data, error } = await supabase
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200)
    if (!error && data) return data as AuditLog[]
  } catch (err) {
    console.error('fetchAuditLogs error:', err)
  }
  return []
}

// ---------- Meeting Hall Bookings ----------
export async function fetchMeetingHallBookings(): Promise<MeetingHallBooking[]> {
  try {
    const { data, error } = await supabase
      .from('meeting_hall_bookings')
      .select(`
        *,
        requester:employees(id, first_name, last_name, email, employee_code, department:departments!department_id(name))
      `)
      .order('start_time', { ascending: true })

    if (!error && data) {
      return data as MeetingHallBooking[]
    }

    // Direct table select fallback
    const res = await supabase.from('meeting_hall_bookings').select('*').order('start_time', { ascending: true })
    if (!res.error && res.data) return res.data as MeetingHallBooking[]
  } catch (err) {
    console.error('fetchMeetingHallBookings error:', err)
  }
  return []
}

export async function createMeetingHallBooking(input: {
  title: string
  description?: string
  start_time: string
  end_time: string
  requested_by: string
  status?: string
}): Promise<MeetingHallBooking> {
  let validRequestedBy = input.requested_by

  // Ensure requested_by references a valid employee row
  if (!validRequestedBy || validRequestedBy === '00000000-0000-0000-0000-000000000010') {
    const { data: session } = await supabase.auth.getSession()
    const email = session.session?.user?.email
    if (email) {
      const { data: emp } = await supabase.from('employees').select('id').ilike('email', email).maybeSingle()
      if (emp?.id) validRequestedBy = emp.id
    }
    if (!validRequestedBy || validRequestedBy === '00000000-0000-0000-0000-000000000010') {
      const { data: anyEmp } = await supabase.from('employees').select('id').limit(1).maybeSingle()
      if (anyEmp?.id) validRequestedBy = anyEmp.id
    }
  } else {
    const { data: exists } = await supabase.from('employees').select('id').eq('id', validRequestedBy).maybeSingle()
    if (!exists) {
      const { data: anyEmp } = await supabase.from('employees').select('id').limit(1).maybeSingle()
      if (anyEmp?.id) validRequestedBy = anyEmp.id
    }
  }

  const payload = {
    ...input,
    requested_by: validRequestedBy,
  }

  const { data, error } = await supabase
    .from('meeting_hall_bookings')
    .insert(payload)
    .select(`*, requester:employees(id, first_name, last_name, email, employee_code)`)
    .single()

  if (error) throw error

  const sDate = new Date(input.start_time)
  const eDate = new Date(input.end_time)
  const isSingle = sDate.toDateString() === eDate.toDateString()
  const dateStr = isSingle
    ? `on ${sDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
    : `from ${sDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} to ${eDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
  const timeStr = `${sDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} - ${eDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`

  // If approved immediately (Admin direct booking) -> broadcast to all users
  if (input.status === 'Approved') {
    try {
      await supabase.from('notifications').insert({
        type: 'info',
        title: `Meeting Hall Booked: ${input.title}`,
        message: `Meeting Hall reserved for "${input.title}" ${dateStr} (${timeStr}).`,
        link: '/meeting-hall',
        is_read: false,
      })
    } catch {}
  } else {
    // Notify Admin and HR management users specifically for approval
    try {
      const { data: managers } = await supabase
        .from('users')
        .select('id, role:roles!inner(name)')
        .in('role.name', ['Admin', 'HR'])

      if (managers && managers.length > 0) {
        const notifRows = managers.map((mgr) => ({
          user_id: mgr.id,
          type: 'info' as const,
          title: `Meeting Hall Booking Request: ${input.title}`,
          message: `New booking request for "${input.title}" ${dateStr} (${timeStr}). Please review and approve.`,
          link: '/meeting-hall',
          is_read: false,
        }))
        await supabase.from('notifications').insert(notifRows)
      } else {
        await supabase.from('notifications').insert({
          type: 'info',
          title: `Meeting Hall Booking Request: ${input.title}`,
          message: `New booking request for "${input.title}" ${dateStr} (${timeStr}). Please review and approve.`,
          link: '/meeting-hall',
          is_read: false,
        })
      }
    } catch {}
  }

  return data as MeetingHallBooking
}

export async function updateMeetingHallBookingStatus(
  id: string,
  status: 'Approved' | 'Rejected',
  adminComment?: string
): Promise<MeetingHallBooking> {
  const { data, error } = await supabase
    .from('meeting_hall_bookings')
    .update({
      status,
      admin_comment: adminComment ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .select(`*, requester:employees(id, first_name, last_name, email, employee_code)`)
    .single()

  if (error) throw error

  const sDate = data?.start_time ? new Date(data.start_time) : null
  const eDate = data?.end_time ? new Date(data.end_time) : null
  const isSingle = sDate && eDate ? sDate.toDateString() === eDate.toDateString() : true
  const dateStr = sDate
    ? isSingle
      ? `on ${sDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
      : `from ${sDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} to ${eDate?.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`
    : ''
  const timeStr = sDate && eDate
    ? `${sDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} - ${eDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : ''

  // Broadcast to all users if approved
  if (status === 'Approved' && data) {
    try {
      await supabase.from('notifications').insert({
        type: 'info',
        title: `Meeting Hall Booked: ${data.title}`,
        message: `Meeting Hall reserved for "${data.title}" ${dateStr} (${timeStr}).`,
        link: '/meeting-hall',
        is_read: false,
      })
    } catch {}
  }

  // Notify the requester
  if (data?.requested_by) {
    try {
      await supabase.from('notifications').insert({
        employee_id: data.requested_by,
        type: status === 'Approved' ? 'success' : 'warning',
        title: `Meeting Hall Booking ${status === 'Approved' ? 'Approved ✓' : 'Rejected ✕'}`,
        message: `Your booking request for "${data.title}" has been ${status.toLowerCase()} by the Admin.`,
        link: '/meeting-hall',
        is_read: false,
      })
    } catch {}
  }

  return data as MeetingHallBooking
}

export async function deleteMeetingHallBooking(id: string): Promise<void> {
  const { error } = await supabase.from('meeting_hall_bookings').delete().eq('id', id)
  if (error) throw error
}

